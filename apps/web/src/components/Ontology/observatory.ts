import type { Model } from '@antv/x6';
import type { GraphSelection } from './Inspector';

export interface SceneNode {
  id: string;
  name: string;
  label: string;
  description: string;
  kind: 'class' | 'metric' | 'standard' | 'view';
  x: number;
  y: number;
}

export interface SceneData {
  nodes: SceneNode[];
  links: { source: string; target: string; label: string; directed: boolean }[];
  selected: string | null;
}

// Read the rendered slice, including the metric/standard layers and collapsed
// view links. No X6 cells or mutable draft objects escape into the viewer.
export function snapshotGraph(
  graph: Pick<Model, 'getNodes' | 'getEdges'>,
  selections: Map<string, GraphSelection>,
  selected: string | null,
  collapsed: boolean,
): SceneData {
  const nodes: SceneNode[] = [];
  for (const node of graph.getNodes()) {
    if (!node.isVisible()) continue;
    const id = node.id;
    const { x, y } = node.getBBox().getCenter();
    const item = selections.get(id);
    if (item && (item.kind === 'class' || item.kind === 'metric' || item.kind === 'standard')) {
      const { name, displayName, description } = item.value;
      nodes.push({ id, name, label: displayName || name, description, kind: item.kind, x, y });
    } else if (collapsed && node.getData()?.viewDecoration) {
      const name = String(node.attr('title/text'));
      nodes.push({ id, name, label: name, description: String(node.attr('summary/text') ?? ''), kind: 'view', x, y });
    }
  }
  const ids = new Set(nodes.map(n => n.id));
  const links: SceneData['links'] = [];
  for (const edge of graph.getEdges()) {
    const source = edge.getSourceCellId();
    const target = edge.getTargetCellId();
    if (!edge.isVisible() || !ids.has(source) || !ids.has(target)) continue;
    const label = String(edge.getLabels()[0]?.attrs?.label?.text ?? '');
    links.push({ source, target, label, directed: !!edge.attr('line/targetMarker') });
  }
  return { nodes, links, selected: selected && ids.has(selected) ? selected : null };
}

interface Candidate {
  id: string;
  priority: number;
  x: number;
  y: number;
  width: number;
  radius: number;
}

/** Screen-space centers. The canvas itself excludes the inspector and header. */
export function placeLabels(candidates: Candidate[], width: number, height: number) {
  const placed: Candidate[] = [];
  const limit = Math.min(80, Math.ceil(width * height / 8000));
  // Bucket projected nodes by row to avoid scanning the full graph per label.
  const rows = new Map<number, Candidate[]>();
  const row = (y: number) => Math.floor(y / 32);
  const visible = candidates.filter(c => c.x >= 0 && c.x <= width && c.y >= 0 && c.y <= height);
  for (const c of visible) {
    for (let i = row(c.y - c.radius - 12); i <= row(c.y + c.radius + 12); i++) {
      const bucket = rows.get(i);
      if (bucket) bucket.push(c);
      else rows.set(i, [c]);
    }
  }
  for (const item of visible.sort((a, b) => b.priority - a.priority)) {
    if (placed.length >= limit && item.priority < 2) break;
    const { x, y, radius: r, width: w } = item;
    let fallback: Candidate | undefined;
    for (const [cx, cy] of [[x, y + r + 16], [x, y - r - 16], [x + r + w/2 + 6, y], [x - r - w/2 - 6, y]]) {
      if (cx < w/2 || cx > width - w/2 || cy < 13 || cy > height - 13) continue;
      if (placed.some(p => Math.abs(cx - p.x) < (w + p.width)/2 + 4 && Math.abs(cy - p.y) < 26)) continue;
      if (rows.get(row(cy))?.some(n => Math.abs(cx - n.x) < w/2 + n.radius && Math.abs(cy - n.y) < n.radius + 12)) {
        if (item.priority >= 2) fallback ??= { ...item, x: cx, y: cy };
        continue;
      }
      placed.push({ ...item, x: cx, y: cy });
      fallback = undefined;
      break;
    }
    if (fallback) placed.push(fallback);
  }
  return placed;
}
