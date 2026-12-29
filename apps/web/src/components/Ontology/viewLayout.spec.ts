import { describe, expect, it } from 'vitest';
import type { OntologyVisualLink, OntologyVisualNode } from './layout';
import {
  BOX_TITLE_HEIGHT,
  aggregateViewBoxLinks,
  estimateTextWidth,
  hugViewBoxes,
  isViewBoxLinkId,
  layoutGroupedGraph,
  linkedViewBoxes,
  placeViewBoxTitles,
  viewBoxId,
  viewBoxThumbnail,
  viewGroupIdFromCellId,
  viewGroupSignature,
} from './viewLayout';
import type { OntologyViewBox, OntologyViewGroup, ViewBoxLabel } from './viewLayout';

function classNode(id: string): OntologyVisualNode {
  return { id, label: id, width: 88, height: 88 };
}

function link(source: string, target: string): OntologyVisualLink {
  return { id: `${source}-${target}`, kind: 'relationship', source, target };
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

function intersection(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  };
}

function inside(rect: Rect, point: { x: number; y: number }, size = 88): boolean {
  return (
    point.x >= rect.x &&
    point.x + size <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y + size <= rect.y + rect.height
  );
}

function bboxOfRects(rects: Rect[]): Rect {
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function centerOf(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function distanceToSegment(
  point: { x: number; y: number },
  from: { x: number; y: number },
  to: { x: number; y: number },
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return distance(point, from);
  }
  const t = Math.max(
    0,
    Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq),
  );
  return distance(point, { x: from.x + t * dx, y: from.y + t * dy });
}

const names = ['a', 'b', 'c', 'd'];
const nodes = names.map(classNode);
const links = [link('a', 'b'), link('c', 'd')];

describe('layoutGroupedGraph', () => {
  it('lays out disjoint views in non-overlapping boxes and keeps every node', () => {
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd'] },
    ];
    const layout = layoutGroupedGraph(nodes, links, groups, {});

    expect(layout.positions.size).toBe(nodes.length);
    expect(layout.boxes).toHaveLength(2);

    const [first, second] = layout.boxes;
    expect(overlaps(first, second)).toBe(false);
    expect(inside(first, layout.positions.get('a')!)).toBe(true);
    expect(inside(first, layout.positions.get('b')!)).toBe(true);
    expect(inside(second, layout.positions.get('c')!)).toBe(true);
    expect(inside(second, layout.positions.get('d')!)).toBe(true);
    expect(first.sharedIds).toHaveLength(0);
    expect(second.sharedIds).toHaveLength(0);
  });

  it('overlaps the boxes of two views that share a class and puts it in the intersection', () => {
    const mixed = ['a', 'b', 'c', 'd', 'e'].map(classNode);
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b', 'c'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd', 'e'] },
    ];
    const layout = layoutGroupedGraph(mixed, links, groups, {});

    expect(layout.positions.size).toBe(mixed.length);
    expect(layout.boxes).toHaveLength(2);

    const [first, second] = layout.boxes;
    expect(overlaps(first, second)).toBe(true);

    const shared = intersection(first, second);
    expect(shared.width).toBeGreaterThan(0);
    expect(shared.height).toBeGreaterThan(0);
    expect(inside(shared, layout.positions.get('c')!)).toBe(true);

    for (const box of layout.boxes) {
      expect(box.sharedIds).toContain('c');
      expect(box.memberIds).toContain('c');
      expect(box.id).toBe(viewBoxId(box.groupId));
    }
  });

  it('keeps settled positions when the grouping is unchanged', () => {
    const previous = new Map(names.map((name) => [name, { x: 400, y: 400 }]));
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd'] },
    ];
    const layout = layoutGroupedGraph(nodes, links, groups, { previous });
    for (const name of names) {
      expect(layout.positions.get(name)).toEqual({ x: 400, y: 400 });
    }
    expect(layout.boxes).toHaveLength(2);
  });

  it('changes the fingerprint when membership changes but not when a title changes', () => {
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b'] },
    ];
    const renamed: OntologyViewGroup[] = [
      { id: 'v1', title: 'Renamed', memberIds: ['a', 'b'] },
    ];
    const regrouped: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b', 'c'] },
    ];
    expect(viewGroupSignature(renamed, nodes)).toBe(viewGroupSignature(groups, nodes));
    expect(viewGroupSignature(regrouped, nodes)).not.toBe(viewGroupSignature(groups, nodes));
  });

  it('keeps two independent clusters of overlapping views apart', () => {
    const mixed = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(classNode);
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b', 'c'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd'] },
      { id: 'v3', title: 'View 3', memberIds: ['e', 'f', 'g'] },
      { id: 'v4', title: 'View 4', memberIds: ['g', 'h'] },
    ];
    const layout = layoutGroupedGraph(mixed, [link('c', 'd'), link('g', 'h')], groups, {});

    expect(layout.positions.size).toBe(mixed.length);
    expect(layout.boxes).toHaveLength(4);

    const clusterOf = (ids: string[]) =>
      bboxOfRects(layout.boxes.filter((box) => ids.includes(box.groupId)));
    expect(overlaps(clusterOf(['v1', 'v2']), clusterOf(['v3', 'v4']))).toBe(false);
  });

  it('threads a loose class that bridges two views between their frames', () => {
    const mixed = ['a', 'b', 'c', 'd', 'e'].map(classNode);
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b'] },
      { id: 'v2', title: 'View 2', memberIds: ['d', 'e'] },
    ];
    const layout = layoutGroupedGraph(mixed, [link('b', 'c'), link('c', 'd')], groups, {});

    expect(layout.positions.size).toBe(mixed.length);
    // The loose class is its own entity: it gets no frame of its own.
    expect(layout.boxes).toHaveLength(2);

    const [first, second] = layout.boxes;
    const loose = layout.positions.get('c')!;
    const looseRect = { x: loose.x, y: loose.y, width: 88, height: 88 };
    for (const box of layout.boxes) {
      expect(inside(box, loose)).toBe(false);
    }
    const from = centerOf(first);
    const to = centerOf(second);
    const span = distance(from, to);
    expect(distanceToSegment(centerOf(looseRect), from, to)).toBeLessThan(span / 2);
  });
});

describe('viewGroupIdFromCellId', () => {
  it('recovers the view id from a box cell id and rejects everything else', () => {
    expect(viewGroupIdFromCellId(viewBoxId('view-1'))).toBe('view-1');
    expect(viewGroupIdFromCellId(viewBoxId('视图 二'))).toBe('视图 二');
    expect(viewGroupIdFromCellId('ontology-view-link:shared|a|b|')).toBeNull();
    expect(viewGroupIdFromCellId('ontology-class:Order')).toBeNull();
  });
});

describe('linkedViewBoxes', () => {
  const box = (groupId: string, memberIds: string[]): OntologyViewBox => ({
    id: viewBoxId(groupId),
    groupId,
    title: groupId,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    memberIds,
    sharedIds: [],
    colorIndex: 0,
  });

  it('collects the transitive boxes that share a class with the dragged one', () => {
    const boxes = [box('v1', ['a', 'b', 'c']), box('v2', ['c', 'd']), box('v3', ['d', 'e']), box('v4', ['f'])];
    expect(
      linkedViewBoxes(boxes, viewBoxId('v1'))
        .map((item) => item.groupId)
        .sort(),
    ).toEqual(['v1', 'v2', 'v3']);
    expect(linkedViewBoxes(boxes, viewBoxId('v4')).map((item) => item.groupId)).toEqual(['v4']);
  });

  it('links exactly the boxes that the layout made overlap', () => {
    const mixed = ['a', 'b', 'c', 'd', 'e'].map(classNode);
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b', 'c'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd', 'e'] },
    ];
    const layout = layoutGroupedGraph(mixed, links, groups, {});
    const linked = linkedViewBoxes(layout.boxes, layout.boxes[0].id);
    expect(linked).toHaveLength(2);
    expect(overlaps(linked[0], linked[1])).toBe(true);
  });
});

describe('hugViewBoxes', () => {
  it('wraps a class that was dragged past the edge of its box', () => {
    const groups: OntologyViewGroup[] = [{ id: 'v1', title: 'View 1', memberIds: ['a', 'b'] }];
    const dragged = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 600, y: 0 }],
    ]);
    const boxes = hugViewBoxes(nodes, groups, dragged);
    expect(boxes).toHaveLength(1);
    expect(inside(boxes[0], dragged.get('a')!)).toBe(true);
    expect(inside(boxes[0], dragged.get('b')!)).toBe(true);
  });

  it('grows every box that owns the dragged shared class', () => {
    const mixed = ['a', 'b', 'c', 'd', 'e'].map(classNode);
    const groups: OntologyViewGroup[] = [
      { id: 'v1', title: 'View 1', memberIds: ['a', 'b', 'c'] },
      { id: 'v2', title: 'View 2', memberIds: ['c', 'd', 'e'] },
    ];
    const dragged = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 0, y: 100 }],
      ['c', { x: 900, y: 400 }],
      ['d', { x: 120, y: 100 }],
      ['e', { x: 240, y: 100 }],
    ]);
    const boxes = hugViewBoxes(mixed, groups, dragged);
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(inside(box, dragged.get('c')!)).toBe(true);
      expect(box.sharedIds).toContain('c');
    }
  });

  it('keeps a settled box unchanged when nothing moved', () => {
    const groups: OntologyViewGroup[] = [{ id: 'v1', title: 'View 1', memberIds: ['a', 'b'] }];
    const settled = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 100, y: 0 }],
    ]);
    expect(hugViewBoxes(nodes, groups, settled)).toEqual(hugViewBoxes(nodes, groups, settled));
    expect(hugViewBoxes(nodes, groups, settled)[0].sharedIds).toHaveLength(0);
  });
});

describe('aggregateViewBoxLinks', () => {
  const box = (groupId: string, memberIds: string[]): OntologyViewBox => ({
    id: viewBoxId(groupId),
    groupId,
    title: groupId,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    memberIds,
    sharedIds: [],
    colorIndex: 0,
  });
  const boxes = [box('v1', ['a', 'b', 'c']), box('v2', ['c', 'd', 'e'])];

  it('connects every pair of views that owns the same class', () => {
    const result = aggregateViewBoxLinks([], boxes);
    expect(result).toHaveLength(1);
    expect(result[0].kind).toBe('shared');
    expect(result[0].count).toBe(1);
    expect([result[0].source, result[0].target].sort()).toEqual(
      [viewBoxId('v1'), viewBoxId('v2')].sort(),
    );
    expect(result.every((item) => isViewBoxLinkId(item.id))).toBe(true);
  });

  it('folds class links onto the owning boxes and counts the duplicates', () => {
    const source = [
      { id: 'a-d', kind: 'relationship', source: 'a', target: 'd', label: 'uses' },
      { id: 'b-e', kind: 'relationship', source: 'b', target: 'e', label: 'uses' },
      { id: 'a-f', kind: 'relationship', source: 'a', target: 'f', label: 'owns' },
    ] as OntologyVisualLink[];
    const result = aggregateViewBoxLinks(source, boxes);
    const v1 = viewBoxId('v1');
    const v2 = viewBoxId('v2');

    const merged = result.find(
      (item) => item.source === v1 && item.target === v2 && item.kind === 'relationship',
    );
    expect(merged?.label).toBe('uses');
    expect(merged?.count).toBe(2);

    // A class outside every view keeps standing for itself.
    const dangling = result.find((item) => item.target === 'f');
    expect(dangling?.source).toBe(v1);
    expect(dangling?.count).toBe(1);
  });

  it('drops class links that stay inside a single view', () => {
    const source = [
      { id: 'a-b', kind: 'relationship', source: 'a', target: 'b', label: 'uses' },
    ] as OntologyVisualLink[];
    const result = aggregateViewBoxLinks(source, boxes);
    // Only the shared-entity link between v1 and v2 survives.
    expect(result.map((item) => item.kind)).toEqual(['shared']);
  });
});

describe('viewBoxThumbnail', () => {
  const positions = new Map([
    ['a', { x: 0, y: 0 }],
    ['b', { x: 100, y: 0 }],
    ['c', { x: 0, y: 300 }],
  ]);

  it('normalizes the members into the unit square and marks the shared ones', () => {
    const thumb = viewBoxThumbnail(['a', 'b'], ['b'], [], positions, 88);
    expect(thumb).not.toBeNull();
    expect(thumb!.nodes).toHaveLength(2);
    for (const node of thumb!.nodes) {
      expect(node.cx).toBeGreaterThanOrEqual(0);
      expect(node.cx).toBeLessThanOrEqual(1);
      expect(node.cy).toBeGreaterThanOrEqual(0);
      expect(node.cy).toBeLessThanOrEqual(1);
    }
    expect(thumb!.nodes.find((node) => node.id === 'b')?.shared).toBe(true);
    expect(thumb!.nodes.find((node) => node.id === 'a')?.shared).toBe(false);
  });

  it('keeps only the links between members', () => {
    const source = [
      { id: 'a-b', kind: 'relationship', source: 'a', target: 'b' },
      { id: 'a-c', kind: 'inheritance', source: 'a', target: 'c' },
    ] as OntologyVisualLink[];
    const thumb = viewBoxThumbnail(['a', 'b'], [], source, positions, 88);
    expect(thumb!.lines).toHaveLength(1);
    expect(thumb!.lines[0].inheritance).toBe(false);
  });

  it('returns null while the members have no settled position', () => {
    expect(viewBoxThumbnail(['z'], [], [], positions, 88)).toBeNull();
  });
});

describe('estimateTextWidth', () => {
  it('counts CJK glyphs as one em and Latin letters as a fraction', () => {
    expect(estimateTextWidth('', 13)).toBe(0);
    expect(estimateTextWidth('ab', 13)).toBeGreaterThan(0);
    expect(estimateTextWidth('域', 13)).toBeGreaterThan(estimateTextWidth('a', 13));
    expect(estimateTextWidth('域域', 13)).toBeCloseTo(estimateTextWidth('域', 13) * 2);
  });
});

describe('placeViewBoxTitles', () => {
  const label = (
    id: string,
    x: number,
    y: number,
    extra: Partial<ViewBoxLabel> = {},
  ): ViewBoxLabel => ({
    id,
    x,
    y,
    width: 200,
    height: 160,
    title: id,
    ...extra,
  });

  it('keeps a lone title in the top-left corner of its box', () => {
    const placement = placeViewBoxTitles([label('a', 0, 0)]).get('a')!;
    expect(placement.slot).toBe('top-left');
    expect(placement.textAnchor).toBe('start');
    expect(placement.titleY).toBe(BOX_TITLE_HEIGHT / 2 + 1);
    expect(placement.summaryY).toBeNull();
  });

  it('moves a title off a box drawn right on top of the first one', () => {
    const placements = placeViewBoxTitles([label('a', 0, 0), label('b', 0, 0)]);
    const a = placements.get('a')!;
    const b = placements.get('b')!;
    expect(a.slot).toBe('top-left');
    expect(b.slot).toBe('top-right');
    expect(b.textAnchor).toBe('end');
    expect(b.textX).toBe(200 - 14);
    expect(overlaps(a, b)).toBe(false);
  });

  it('keeps every pair of titles apart when boxes pile up', () => {
    const labels = [label('a', 0, 0), label('b', 4, 6), label('c', -8, 3), label('d', 10, -5)];
    const placements = placeViewBoxTitles(labels);
    const chips = labels.map((item) => {
      const placement = placements.get(item.id)!;
      return {
        x: item.x + placement.x,
        y: item.y + placement.y,
        width: placement.width,
        height: placement.height,
      };
    });
    expect(chips).toHaveLength(4);
    for (let i = 0; i < chips.length; i += 1) {
      for (let j = i + 1; j < chips.length; j += 1) {
        expect(overlaps(chips[i], chips[j])).toBe(false);
      }
    }
  });

  it('moves the title off a header band covered by a node', () => {
    const placement = placeViewBoxTitles(
      [label('a', 0, 0)],
      [{ x: 0, y: 0, width: 200, height: 40 }],
    ).get('a')!;
    expect(placement.slot).toBe('above');
  });

  it('grows the chip and adds a summary line for a collapsed box', () => {
    const placement = placeViewBoxTitles([
      label('a', 0, 0, { summary: '3 个实体 · 2 条关系' }),
    ]).get('a')!;
    expect(placement.summaryY).not.toBeNull();
    expect(placement.summaryY!).toBeGreaterThan(placement.titleY);
    expect(placement.height).toBeGreaterThan(26);
  });
});
