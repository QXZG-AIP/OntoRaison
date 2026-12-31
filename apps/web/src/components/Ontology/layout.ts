import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force';
import type { SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';

export type OntologyVisualLinkKind = 'relationship' | 'inheritance';

export interface OntologyVisualNode {
  id: string;
  label: string;
  width: number;
  height: number;
  /** Overview layer only: how many views already include this entity. */
  viewCount?: number;
}

export interface OntologyVisualLink {
  id: string;
  kind: OntologyVisualLinkKind;
  source: string;
  target: string;
  terminal?: boolean;
  label?: string;
}

export interface OntologyVisualPosition {
  x: number;
  y: number;
}

interface ForceNode extends OntologyVisualNode, SimulationNodeDatum {}

interface ForceLink extends SimulationLinkDatum<ForceNode> {
  kind: OntologyVisualLinkKind;
}

const LAYOUT_PADDING = 72;
/** Same order of magnitude as WebVOWL's class link distance. */
const CLASS_DISTANCE = 200;
/** WebVOWL parks a new node one radius plus this gap from its anchor. */
const ANCHOR_GAP = 110;
/** Lower-left first, matching WebVOWL's datatype drop direction. */
const SLOT_DEGREES = [135, 180, 90, 225, 45, 315, 0, 270];

function initialPosition(index: number, count: number): OntologyVisualPosition {
  const angle = (Math.PI * 2 * index) / Math.max(count, 1);
  const radius = Math.max(180, count * 14);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function bboxOf(positions: Iterable<OntologyVisualPosition>): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerY: number;
} | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (const position of positions) {
    count += 1;
    minX = Math.min(minX, position.x);
    maxX = Math.max(maxX, position.x);
    minY = Math.min(minY, position.y);
    maxY = Math.max(maxY, position.y);
  }
  if (count === 0) {
    return null;
  }
  return { minX, maxX, minY, maxY, centerY: (minY + maxY) / 2 };
}

function slotOnRing(
  anchor: OntologyVisualPosition,
  occupied: readonly OntologyVisualPosition[],
  distance: number,
): { point: OntologyVisualPosition; clearance: number } {
  let best: OntologyVisualPosition = anchor;
  let bestClearance = -1;
  for (const degree of SLOT_DEGREES) {
    const angle = (degree * Math.PI) / 180;
    const candidate = {
      x: anchor.x + distance * Math.cos(angle),
      y: anchor.y + distance * Math.sin(angle),
    };
    let clearance = Number.POSITIVE_INFINITY;
    for (const other of occupied) {
      const gap = Math.hypot(other.x - candidate.x, other.y - candidate.y);
      if (gap < clearance) {
        clearance = gap;
      }
    }
    if (clearance > bestClearance) {
      bestClearance = clearance;
      best = candidate;
    }
  }
  return { point: best, clearance: bestClearance };
}

/**
 * Pick the emptiest of eight slots around an anchor. Coordinates are centers.
 * Ties keep the earlier direction, so the first choice is the lower left.
 * When every slot is tighter than `minClearance`, the search steps outward.
 */
export function freeSlotNear(
  anchor: OntologyVisualPosition,
  occupied: Iterable<OntologyVisualPosition>,
  distance: number,
  minClearance = 0,
): OntologyVisualPosition {
  const others = [...occupied];
  let ring = distance;
  let chosen = anchor;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const slot = slotOnRing(anchor, others, ring);
    chosen = slot.point;
    if (slot.clearance >= minClearance) {
      break;
    }
    ring += Math.max(minClearance, 48);
  }
  return chosen;
}

/** Top-left position for a node sitting in a free slot beside an existing node. */
export function placeBeside(
  anchorTopLeft: OntologyVisualPosition,
  anchorSize: { width: number; height: number },
  nodeSize: { width: number; height: number },
  occupiedCenters: OntologyVisualPosition[],
): { position: OntologyVisualPosition; center: OntologyVisualPosition } {
  const anchorCenter = {
    x: anchorTopLeft.x + anchorSize.width / 2,
    y: anchorTopLeft.y + anchorSize.height / 2,
  };
  const anchorRadius = Math.max(anchorSize.width, anchorSize.height) / 2;
  const nodeRadius = Math.max(nodeSize.width, nodeSize.height) / 2;
  const distance = Math.max(anchorRadius + ANCHOR_GAP, anchorRadius + nodeRadius + 36);
  const center = freeSlotNear(anchorCenter, occupiedCenters, distance, nodeRadius * 2 * 0.9);
  return {
    center,
    position: {
      x: center.x - nodeSize.width / 2,
      y: center.y - nodeSize.height / 2,
    },
  };
}

/**
 * Names of individuals whose type class changed since the last layout. Their
 * cached position must be dropped so they re-place beside the new class instead
 * of staying beside the old one. New individuals (no previous type) are not
 * stale — they have no cached position to drop.
 */
export function staleIndividualIds(
  previousTypeRefs: ReadonlyMap<string, string>,
  individuals: readonly { name: string; typeRef: string }[],
): Set<string> {
  const stale = new Set<string>();
  for (const individual of individuals) {
    const previous = previousTypeRefs.get(individual.name);
    if (previous !== undefined && previous !== individual.typeRef) {
      stale.add(individual.name);
    }
  }
  return stale;
}

/**
 * Keep existing node positions. A new node sits in a free slot beside a
 * neighbor that is already placed, instead of joining a vertical stack.
 */
function layoutIncremental(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  previousPositions: ReadonlyMap<string, OntologyVisualPosition>,
): Map<string, OntologyVisualPosition> {
  const result = new Map<string, OntologyVisualPosition>();
  const newcomers: OntologyVisualNode[] = [];
  const centers: OntologyVisualPosition[] = [];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  for (const node of nodes) {
    const previous = previousPositions.get(node.id);
    if (!previous) {
      newcomers.push(node);
      continue;
    }
    result.set(node.id, { x: previous.x, y: previous.y });
    centers.push({
      x: previous.x + node.width / 2,
      y: previous.y + node.height / 2,
    });
  }

  const neighbors = new Map<string, string[]>();
  for (const link of links) {
    neighbors.set(link.source, [...(neighbors.get(link.source) ?? []), link.target]);
    neighbors.set(link.target, [...(neighbors.get(link.target) ?? []), link.source]);
  }

  const box = bboxOf(result.values());
  for (const node of newcomers) {
    const neighborId = (neighbors.get(node.id) ?? []).find((id) => result.has(id));
    const neighbor = neighborId ? nodeById.get(neighborId) : undefined;
    const neighborPosition = neighborId ? result.get(neighborId) : undefined;
    const placed = neighbor && neighborPosition
      ? placeBeside(neighborPosition, neighbor, node, centers)
      : placeBeside(
          {
            x: box ? (box.minX + box.maxX) / 2 : LAYOUT_PADDING,
            y: box ? box.centerY : LAYOUT_PADDING,
          },
          { width: 0, height: 0 },
          node,
          centers,
        );
    result.set(node.id, placed.position);
    centers.push(placed.center);
  }

  return result;
}

function layoutForce(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  previousPositions: ReadonlyMap<string, OntologyVisualPosition>,
  seed = 0,
): Map<string, OntologyVisualPosition> {
  const forceNodes: ForceNode[] = nodes.map((node, index) => {
    const previous = previousPositions.get(node.id);
    const initial = initialPosition((index * (seed * 2 + 1) + seed) % nodes.length, nodes.length);
    if (seed > 0) {
      initial.x += Math.sin(index * 17 + seed * 31) * 100;
      initial.y += Math.cos(index * 23 + seed * 13) * 100;
    }
    return {
      ...node,
      x: previous ? previous.x + node.width / 2 : initial.x,
      y: previous ? previous.y + node.height / 2 : initial.y,
    };
  });
  const pairs = new Set<string>();
  const forceLinks: ForceLink[] = links.filter((link) => {
    const key = JSON.stringify([link.source, link.target].sort());
    if (link.source === link.target || pairs.has(key)) {
      return false;
    }
    pairs.add(key);
    return true;
  }).map((link) => ({
    source: link.source,
    target: link.target,
    kind: link.kind,
  }));

  const simulation = forceSimulation(forceNodes)
    .force(
      'link',
      forceLink<ForceNode, ForceLink>(forceLinks)
        .id((node) => node.id)
        .distance(CLASS_DISTANCE)
        .strength((link) => (link.kind === 'inheritance' ? 0.75 : 0.9)),
    )
    .force('charge', forceManyBody<ForceNode>().strength(-500))
    .force(
      'collision',
      forceCollide<ForceNode>().radius((node) => Math.max(node.width, node.height) / 2 + 24),
    )
    .force('center', forceCenter(0, 0))
    .stop();

  for (let index = 0; index < 260; index++) {
    simulation.tick();
  }
  simulation.stop();

  const minX = Math.min(...forceNodes.map((node) => (node.x ?? 0) - node.width / 2));
  const minY = Math.min(...forceNodes.map((node) => (node.y ?? 0) - node.height / 2));
  return new Map(
    forceNodes.map((node) => [
      node.id,
      {
        x: (node.x ?? 0) - node.width / 2 - minX + LAYOUT_PADDING,
        y: (node.y ?? 0) - node.height / 2 - minY + LAYOUT_PADDING,
      },
    ]),
  );
}

function cross(a: OntologyVisualPosition, b: OntologyVisualPosition, c: OntologyVisualPosition) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** 交叉优先，同时给节点、关系文字和外围支路留出阅读空间。 */
function layoutScore(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  positions: ReadonlyMap<string, OntologyVisualPosition>,
): number {
  const centers = new Map(nodes.map((node) => {
    const position = positions.get(node.id)!;
    return [node.id, { x: position.x + node.width / 2, y: position.y + node.height / 2 }];
  }));
  const pairs = new Set<string>();
  links = links.filter((link) => {
    const key = JSON.stringify([link.source, link.target].sort());
    if (link.source === link.target || pairs.has(key)) {
      return false;
    }
    pairs.add(key);
    return true;
  });
  const labels = links.map((link) => {
    const a = centers.get(link.source)!;
    const b = centers.get(link.target)!;
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      width: Math.max(72, (link.label?.length ?? 8) * 10 + 20),
      height: 32,
    };
  });
  let score = 0;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const a = centers.get(link.source)!;
    const b = centers.get(link.target)!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    score += length / CLASS_DISTANCE;
    if (length === 0) {
      continue;
    }
    for (const node of nodes) {
      if (node.id === link.source || node.id === link.target) {
        continue;
      }
      const point = centers.get(node.id)!;
      const label = labels[i];
      const labelGapX = (label.width + node.width) / 2 + 16 - Math.abs(point.x - label.x);
      const labelGapY = (label.height + node.height) / 2 + 16 - Math.abs(point.y - label.y);
      if (labelGapX > 0 && labelGapY > 0) {
        score += 80 * Math.min(labelGapX / label.width, labelGapY / label.height);
      }
      const t = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length ** 2;
      if (t > 0 && t < 1) {
        const dx = Math.abs(point.x - (a.x + t * (b.x - a.x)));
        const dy = Math.abs(point.y - (a.y + t * (b.y - a.y)));
        if (dx < node.width / 2 + 12 && dy < node.height / 2 + 12) {
          score += 1000;
        }
      }
    }
    for (let j = i + 1; j < links.length; j++) {
      const other = links[j];
      const firstLabel = labels[i];
      const otherLabel = labels[j];
      const gapX = (firstLabel.width + otherLabel.width) / 2 + 16 - Math.abs(firstLabel.x - otherLabel.x);
      const gapY = (firstLabel.height + otherLabel.height) / 2 + 16 - Math.abs(firstLabel.y - otherLabel.y);
      if (gapX > 0 && gapY > 0) {
        score += 80 * Math.min(gapX / firstLabel.width, gapY / firstLabel.height);
      }
      if ([other.source, other.target].some((id) => id === link.source || id === link.target)) {
        continue;
      }
      const c = centers.get(other.source)!;
      const d = centers.get(other.target)!;
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) {
        score += 10000;
      }
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = centers.get(nodes[i].id)!;
      const b = centers.get(nodes[j].id)!;
      const comfortableDistance = (Math.max(nodes[i].width, nodes[i].height) +
        Math.max(nodes[j].width, nodes[j].height)) / 2 + 100;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      score += 30 * Math.max(0, 1 - distance / comfortableDistance) ** 2;
      if (Math.abs(a.x - b.x) < (nodes[i].width + nodes[j].width) / 2 + 24 &&
          Math.abs(a.y - b.y) < (nodes[i].height + nodes[j].height) / 2 + 24) {
        score += 100000;
      }
    }
  }
  // 二度节点折回主图会挤占其他支路；优先让这种链条向外展开。
  const neighbors = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  for (const link of links) {
    neighbors.get(link.source)!.add(link.target);
    neighbors.get(link.target)!.add(link.source);
  }
  for (const node of nodes) {
    const adjacent = [...neighbors.get(node.id)!];
    if (adjacent.length !== 2) {
      continue;
    }
    const center = centers.get(node.id)!;
    const a = centers.get(adjacent[0])!;
    const b = centers.get(adjacent[1])!;
    const product = Math.hypot(a.x - center.x, a.y - center.y) *
      Math.hypot(b.x - center.x, b.y - center.y);
    if (product > 0) {
      const cosine = ((a.x - center.x) * (b.x - center.x) +
        (a.y - center.y) * (b.y - center.y)) / product;
      score += 12 * Math.max(0, cosine + 0.5) ** 2;
    }
  }
  return score;
}

function layoutComponents(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
): Map<string, OntologyVisualPosition> {
  const neighbors = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  const validLinks = links.filter((link) => neighbors.has(link.source) && neighbors.has(link.target));
  for (const link of validLinks) {
    neighbors.get(link.source)!.add(link.target);
    neighbors.get(link.target)!.add(link.source);
  }
  const visited = new Set<string>();
  const components: OntologyVisualNode[][] = [];
  for (const node of nodes) {
    if (visited.has(node.id)) {
      continue;
    }
    const ids = new Set<string>();
    const queue = [node.id];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (visited.has(id)) {
        continue;
      }
      visited.add(id);
      ids.add(id);
      queue.push(...neighbors.get(id)!);
    }
    components.push(nodes.filter((item) => ids.has(item.id)));
  }
  components.sort((a, b) => b.length - a.length);
  const result = new Map<string, OntologyVisualPosition>();
  let x = LAYOUT_PADDING;
  let y = LAYOUT_PADDING;
  let rowHeight = 0;
  let rowWidth = Infinity;
  for (const component of components) {
    const ids = new Set(component.map((node) => node.id));
    const edges = validLinks.filter((link) => ids.has(link.source) && ids.has(link.target));
    let best = component.length === 1
      ? new Map([[component[0].id, { x: LAYOUT_PADDING, y: LAYOUT_PADDING }]])
      : layoutForce(component, edges, new Map());
    let bestScore = component.length <= 100 ? layoutScore(component, edges, best) : Infinity;
    const ordered: OntologyVisualNode[] = [];
    const orderedIds = new Set<string>();
    const visit = (id: string) => {
      if (orderedIds.has(id)) {
        return;
      }
      orderedIds.add(id);
      ordered.push(component.find((node) => node.id === id)!);
      for (const neighbor of neighbors.get(id)!) {
        visit(neighbor);
      }
    };
    if (component.length <= 100) {
      visit(component[0].id);
    }
    // 小图多尝试几个确定性初始位置；大图限制次数，避免阻塞画布。
    const attempts = component.length <= 40 ? 12 : component.length <= 100 ? 4 : 1;
    for (let seed = 1; seed < attempts; seed++) {
      const candidate = layoutForce(seed % 2 === 1 && ordered.length ? ordered : component,
        edges, new Map(), Math.floor(seed / 2));
      const score = layoutScore(component, edges, candidate);
      if (score < bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (component.length > 1 && component.length <= 40) {
      // 围绕邻居重心尝试移动，修正力导向布局陷入的局部交叉。
      for (let pass = 0; pass < 4; pass++) {
        let improved = false;
        for (const node of component) {
          const adjacent = [...neighbors.get(node.id)!].filter((id) => id !== node.id);
          if (adjacent.length === 0) {
            continue;
          }
          const center = adjacent.reduce((sum, id) => {
            const neighbor = component.find((item) => item.id === id)!;
            const position = best.get(id)!;
            return { x: sum.x + position.x + neighbor.width / 2,
              y: sum.y + position.y + neighbor.height / 2 };
          }, { x: 0, y: 0 });
          center.x /= adjacent.length;
          center.y /= adjacent.length;
          const current = best.get(node.id)!;
          const searches = [
            { center, radius: CLASS_DISTANCE },
            { center, radius: CLASS_DISTANCE * 1.5 },
            { center: { x: current.x + node.width / 2, y: current.y + node.height / 2 }, radius: 32 },
            { center: { x: current.x + node.width / 2, y: current.y + node.height / 2 }, radius: 64 },
          ];
          for (const search of searches) {
            for (let slot = 0; slot < 16; slot++) {
              const previous = best.get(node.id)!;
              const angle = slot * Math.PI / 8;
              best.set(node.id, {
                x: search.center.x + search.radius * Math.cos(angle) - node.width / 2,
                y: search.center.y + search.radius * Math.sin(angle) - node.height / 2,
              });
              const score = layoutScore(component, edges, best);
              if (score + 0.01 < bestScore) {
                bestScore = score;
                improved = true;
              } else {
                best.set(node.id, previous);
              }
            }
          }
        }
        if (!improved) {
          break;
        }
      }
      const minX = Math.min(...component.map((node) => best.get(node.id)!.x));
      const minY = Math.min(...component.map((node) => best.get(node.id)!.y));
      for (const position of best.values()) {
        position.x += LAYOUT_PADDING - minX;
        position.y += LAYOUT_PADDING - minY;
      }
    }
    const width = Math.max(...component.map((node) => best.get(node.id)!.x + node.width)) - LAYOUT_PADDING;
    const height = Math.max(...component.map((node) => best.get(node.id)!.y + node.height)) - LAYOUT_PADDING;
    if (result.size === 0) {
      rowWidth = Math.max(width, 480);
    } else if (x + width > LAYOUT_PADDING + rowWidth) {
      x = LAYOUT_PADDING;
      y += rowHeight + 60;
      rowHeight = 0;
    }
    for (const node of component) {
      const position = best.get(node.id)!;
      result.set(node.id, {
        x: position.x - LAYOUT_PADDING + x,
        y: position.y - LAYOUT_PADDING + y,
      });
    }
    x += width + 60;
    rowHeight = Math.max(rowHeight, height);
  }
  return result;
}

export function layoutOntologyGraph(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  previousPositions: ReadonlyMap<string, OntologyVisualPosition>,
): Map<string, OntologyVisualPosition> {
  if (nodes.length === 0) {
    return new Map();
  }

  const knownCount = nodes.reduce(
    (count, node) => count + (previousPositions.has(node.id) ? 1 : 0),
    0,
  );

  // Incremental edits: keep settled positions; only park brand-new nodes nearby.
  if (knownCount > 0 && knownCount === nodes.length) {
    return new Map(
      nodes.map((node) => {
        const previous = previousPositions.get(node.id) as OntologyVisualPosition;
        return [node.id, { x: previous.x, y: previous.y }];
      }),
    );
  }
  if (knownCount > 0 && knownCount < nodes.length) {
    return layoutIncremental(nodes, links, previousPositions);
  }

  return layoutComponents(nodes, links);
}
