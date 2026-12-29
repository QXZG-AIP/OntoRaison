import { layoutOntologyGraph } from './layout';
import type {
  OntologyVisualLink,
  OntologyVisualNode,
  OntologyVisualPosition,
} from './layout';

/** Prefix of the cell id of a view (product) group box. */
export const VIEW_BOX_PREFIX = 'ontology-view:';

const LAYOUT_PADDING = 72;
const BOX_PAD_X = 30;
/** Frame title bar height; shared with the box skin drawn in Graph.tsx. */
export const BOX_TITLE_HEIGHT = 34;
const BOX_PAD_BOTTOM = 26;
/** Minimum gap kept between two boxes that do not share a class. */
const BOX_GAP = 88;
/** Gap kept between two independent clusters of overlapping views. */
const CLUSTER_GAP = 140;
const MIN_CONTENT_WIDTH = 88;
const MIN_CONTENT_HEIGHT = 88;
const SEPARATION_ITERATIONS = 160;

export interface OntologyViewGroup {
  id: string;
  title: string;
  /** Class-node ids that belong to this view. */
  memberIds: string[];
}

export interface OntologyViewBox {
  id: string;
  groupId: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Classes owned by this view (shared ones included). */
  memberIds: string[];
  /** Members this view shares with at least one other view. */
  sharedIds: string[];
  colorIndex: number;
}

export interface OntologyGroupedLayout {
  positions: Map<string, OntologyVisualPosition>;
  boxes: OntologyViewBox[];
}

export function viewBoxId(groupId: string): string {
  return `${VIEW_BOX_PREFIX}${encodeURIComponent(groupId)}`;
}

export function isViewDecorationId(cellId: string): boolean {
  return cellId.startsWith(VIEW_BOX_PREFIX);
}

/** The view id a box cell stands for. Inverse of {@link viewBoxId}. */
export function viewGroupIdFromCellId(cellId: string): string | null {
  if (!isViewDecorationId(cellId)) {
    return null;
  }
  return decodeURIComponent(cellId.slice(VIEW_BOX_PREFIX.length));
}

/**
 * The boxes that have to move together with `boxId`: the dragged box plus every
 * box reachable through a shared class, so dragging one intersecting view drags
 * the whole group.
 */
export function linkedViewBoxes(
  boxes: OntologyViewBox[],
  boxId: string,
): OntologyViewBox[] {
  const owners = new Map<string, string[]>();
  for (const box of boxes) {
    for (const id of box.memberIds) {
      owners.set(id, [...(owners.get(id) ?? []), box.id]);
    }
  }
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const seen = new Set<string>([boxId]);
  const queue = [boxId];
  // Index cursor instead of `shift()` keeps the traversal O(1) per dequeue;
  // this runs on every drag frame.
  for (let head = 0; head < queue.length; head += 1) {
    const box = byId.get(queue[head]);
    if (!box) {
      continue;
    }
    for (const id of box.memberIds) {
      for (const owner of owners.get(id) ?? []) {
        if (!seen.has(owner)) {
          seen.add(owner);
          queue.push(owner);
        }
      }
    }
  }
  return boxes.filter((box) => seen.has(box.id));
}

/**
 * A stable fingerprint of the grouping structure. Titles are deliberately left
 * out so renaming a view only refreshes its label instead of forcing a full
 * re-layout.
 */
export function viewGroupSignature(
  groups: OntologyViewGroup[],
  nodes: OntologyVisualNode[],
): string {
  return JSON.stringify({
    groups: groups.map((group) => [group.id, [...group.memberIds].sort()]),
    nodes: nodes.map((node) => node.id).sort(),
  });
}

interface Block {
  positions: Map<string, OntologyVisualPosition>;
  width: number;
  height: number;
}

interface Aabb {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Lay out a subgraph with the shared force/component engine, normalized to origin. */
function layoutSubgraph(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
): Block {
  if (nodes.length === 0) {
    return { positions: new Map(), width: 0, height: 0 };
  }
  const raw = layoutOntologyGraph(nodes, links, new Map());
  let minX = Infinity;
  let minY = Infinity;
  for (const node of nodes) {
    const position = raw.get(node.id);
    if (position) {
      minX = Math.min(minX, position.x);
      minY = Math.min(minY, position.y);
    }
  }
  const positions = new Map<string, OntologyVisualPosition>();
  let maxX = 0;
  let maxY = 0;
  for (const node of nodes) {
    const position = raw.get(node.id) ?? { x: 0, y: 0 };
    const normalized = { x: position.x - minX, y: position.y - minY };
    positions.set(node.id, normalized);
    maxX = Math.max(maxX, normalized.x + node.width);
    maxY = Math.max(maxY, normalized.y + node.height);
  }
  return {
    positions,
    width: Math.max(maxX, MIN_CONTENT_WIDTH),
    height: Math.max(maxY, MIN_CONTENT_HEIGHT),
  };
}

function bboxOf(boxes: Aabb[]): Aabb | null {
  if (boxes.length === 0) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Push axis-aligned blocks apart along the axis of least penetration until none
 * overlap. Pinned blocks (the shared core) stay put; their neighbours give way.
 */
function separateBoxes(boxes: Aabb[], pinned: boolean[], gap: number): void {
  for (let iteration = 0; iteration < SEPARATION_ITERATIONS; iteration += 1) {
    let moved = false;
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        if (pinned[i] && pinned[j]) {
          continue;
        }
        const a = boxes[i];
        const b = boxes[j];
        const overlapX =
          (a.width + b.width) / 2 + gap - Math.abs(a.x + a.width / 2 - (b.x + b.width / 2));
        const overlapY =
          (a.height + b.height) / 2 + gap - Math.abs(a.y + a.height / 2 - (b.y + b.height / 2));
        if (overlapX <= 0 || overlapY <= 0) {
          continue;
        }
        moved = true;
        if (overlapX < overlapY) {
          const direction = Math.sign(a.x + a.width / 2 - (b.x + b.width / 2)) || 1;
          if (pinned[i]) {
            b.x -= direction * overlapX;
          } else if (pinned[j]) {
            a.x += direction * overlapX;
          } else {
            a.x += (direction * overlapX) / 2;
            b.x -= (direction * overlapX) / 2;
          }
        } else {
          const direction = Math.sign(a.y + a.height / 2 - (b.y + b.height / 2)) || 1;
          if (pinned[i]) {
            b.y -= direction * overlapY;
          } else if (pinned[j]) {
            a.y += direction * overlapY;
          } else {
            a.y += (direction * overlapY) / 2;
            b.y -= (direction * overlapY) / 2;
          }
        }
      }
    }
    if (!moved) {
      break;
    }
  }
}

/**
 * Views that share at least one class are regrouped into one cluster: inside a
 * cluster the boxes are laid out so they intersect, and the shared classes live
 * in the intersection. Clusters never overlap each other.
 */
function clusterGroups(
  groups: OntologyViewGroup[],
  memberIdsByGroup: Map<string, string[]>,
): OntologyViewGroup[][] {
  const parent = new Map<string, string>();
  for (const group of groups) {
    parent.set(group.id, group.id);
  }
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) {
      root = parent.get(root) as string;
    }
    // Path compression: keeps repeated lookups near O(1) on large view sets.
    let node = id;
    while (parent.get(node) !== root) {
      const next = parent.get(node) as string;
      parent.set(node, root);
      node = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent.set(rootA, rootB);
    }
  };

  const owners = new Map<string, string[]>();
  for (const group of groups) {
    for (const id of memberIdsByGroup.get(group.id) ?? []) {
      owners.set(id, [...(owners.get(id) ?? []), group.id]);
    }
  }
  for (const ids of owners.values()) {
    for (let index = 1; index < ids.length; index += 1) {
      union(ids[0], ids[index]);
    }
  }

  const byRoot = new Map<string, OntologyViewGroup[]>();
  for (const group of groups) {
    const root = find(group.id);
    byRoot.set(root, [...(byRoot.get(root) ?? []), group]);
  }
  return [...byRoot.values()];
}

interface GroupPlan {
  group: OntologyViewGroup;
  local: string[];
  shared: string[];
  block: Block;
  x: number;
  y: number;
}

interface ClusterLayout {
  positions: Map<string, OntologyVisualPosition>;
  boxes: OntologyViewBox[];
  width: number;
  height: number;
}

/**
 * Lay out one cluster: the shared core sits at the origin, each view's own
 * classes are pushed outward, and every view box is grown to cover the shared
 * core so the boxes overlap exactly where the shared classes are drawn.
 */
function layoutCluster(
  cluster: OntologyViewGroup[],
  colorIndexById: Map<string, number>,
  memberIdsByGroup: Map<string, string[]>,
  sharedIds: Set<string>,
  nodeById: Map<string, OntologyVisualNode>,
  links: OntologyVisualLink[],
): ClusterLayout {
  const plans: GroupPlan[] = cluster.map((group) => {
    const members = memberIdsByGroup.get(group.id) ?? [];
    const shared = members.filter((id) => sharedIds.has(id));
    const local = members.filter((id) => !sharedIds.has(id));
    const localSet = new Set(local);
    const block = layoutSubgraph(
      local.map((id) => nodeById.get(id) as OntologyVisualNode),
      links.filter((link) => localSet.has(link.source) && localSet.has(link.target)),
    );
    return { group, local, shared, block, x: 0, y: 0 };
  });

  const sharedSet = new Set(cluster.flatMap((group) => memberIdsByGroup.get(group.id) ?? []).filter(
    (id) => sharedIds.has(id),
  ));
  const sharedNodeIds = [...sharedSet];
  const sharedBlock =
    sharedNodeIds.length > 0
      ? layoutSubgraph(
          sharedNodeIds.map((id) => nodeById.get(id) as OntologyVisualNode),
          links.filter((link) => sharedSet.has(link.source) && sharedSet.has(link.target)),
        )
      : null;
  // Keep the shared core centred on the origin; the view boxes grow around it.
  const sharedOriginX = sharedBlock ? -sharedBlock.width / 2 : 0;
  const sharedOriginY = sharedBlock ? -sharedBlock.height / 2 : 0;

  const placed = plans.filter((plan) => plan.local.length > 0);
  plans.forEach((plan) => {
    if (plan.local.length === 0) {
      plan.x = sharedOriginX;
      plan.y = sharedOriginY;
    }
  });

  if (sharedBlock) {
    const clear = Math.max(sharedBlock.width, sharedBlock.height) / 2 + BOX_GAP;
    placed.forEach((plan, index) => {
      const angle = (index * 2 * Math.PI) / Math.max(placed.length, 1);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const half = (Math.abs(cos) * plan.block.width + Math.abs(sin) * plan.block.height) / 2;
      const distance = clear + half;
      plan.x = cos * distance - plan.block.width / 2;
      plan.y = sin * distance - plan.block.height / 2;
    });
  } else {
    placed.forEach((plan) => {
      plan.x = 0;
      plan.y = 0;
    });
  }

  const blockAabbs: Aabb[] = [];
  const pinned: boolean[] = [];
  if (sharedBlock) {
    blockAabbs.push({
      x: sharedOriginX,
      y: sharedOriginY,
      width: sharedBlock.width,
      height: sharedBlock.height,
    });
    pinned.push(true);
  }
  for (const plan of placed) {
    blockAabbs.push({ x: plan.x, y: plan.y, width: plan.block.width, height: plan.block.height });
    pinned.push(false);
  }
  separateBoxes(blockAabbs, pinned, BOX_GAP);

  const offset = sharedBlock ? 1 : 0;
  placed.forEach((plan, index) => {
    plan.x = blockAabbs[offset + index].x;
    plan.y = blockAabbs[offset + index].y;
  });

  const positions = new Map<string, OntologyVisualPosition>();
  if (sharedBlock) {
    for (const id of sharedNodeIds) {
      const inner = sharedBlock.positions.get(id);
      if (inner) {
        positions.set(id, { x: sharedOriginX + inner.x, y: sharedOriginY + inner.y });
      }
    }
  }
  for (const plan of plans) {
    for (const id of plan.local) {
      const inner = plan.block.positions.get(id);
      if (inner) {
        positions.set(id, { x: plan.x + inner.x, y: plan.y + inner.y });
      }
    }
  }

  const nodeBBox = (ids: string[]): Aabb | null => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const id of ids) {
      const node = nodeById.get(id);
      const position = positions.get(id);
      if (!node || !position) {
        continue;
      }
      count += 1;
      minX = Math.min(minX, position.x);
      minY = Math.min(minY, position.y);
      maxX = Math.max(maxX, position.x + node.width);
      maxY = Math.max(maxY, position.y + node.height);
    }
    return count > 0 ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null;
  };

  const boxes: OntologyViewBox[] = [];
  for (const plan of plans) {
    // The box spans the view's own classes and the shared classes it takes part
    // in, so intersecting views overlap exactly on the shared region.
    const anchor = nodeBBox([...plan.local, ...plan.shared]);
    if (!anchor) {
      continue;
    }
    boxes.push({
      id: viewBoxId(plan.group.id),
      groupId: plan.group.id,
      title: plan.group.title,
      x: anchor.x - BOX_PAD_X,
      y: anchor.y - BOX_TITLE_HEIGHT,
      width: anchor.width + BOX_PAD_X * 2,
      height: anchor.height + BOX_TITLE_HEIGHT + BOX_PAD_BOTTOM,
      memberIds: [...plan.local, ...plan.shared],
      sharedIds: plan.shared,
      colorIndex: colorIndexById.get(plan.group.id) ?? 0,
    });
  }

  const overall = bboxOf(boxes);
  const shiftX = LAYOUT_PADDING - (overall ? overall.x : 0);
  const shiftY = LAYOUT_PADDING - (overall ? overall.y : 0);
  for (const position of positions.values()) {
    position.x += shiftX;
    position.y += shiftY;
  }
  for (const box of boxes) {
    box.x += shiftX;
    box.y += shiftY;
  }

  const normalized = bboxOf(boxes);
  return {
    positions,
    boxes,
    width: normalized ? normalized.width : 0,
    height: normalized ? normalized.height : 0,
  };
}

/** Membership and sharing facts shared by every box builder. */
function resolveMembership(
  groups: OntologyViewGroup[],
  nodeById: Map<string, OntologyVisualNode>,
): { memberIdsByGroup: Map<string, string[]>; sharedIds: Set<string> } {
  const memberIdsByGroup = new Map<string, string[]>();
  const counts = new Map<string, number>();
  for (const group of groups) {
    const unique = [...new Set(group.memberIds)].filter((id) => nodeById.has(id));
    memberIdsByGroup.set(group.id, unique);
    for (const id of unique) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  const sharedIds = new Set<string>();
  for (const [id, count] of counts) {
    if (count > 1) {
      sharedIds.add(id);
    }
  }
  return { memberIdsByGroup, sharedIds };
}

/** Tight box around a view's own classes, grown by the box paddings. */
function boxesAround(
  groups: OntologyViewGroup[],
  memberIdsByGroup: Map<string, string[]>,
  sharedIds: Set<string>,
  positions: ReadonlyMap<string, OntologyVisualPosition>,
  nodeById: Map<string, OntologyVisualNode>,
): OntologyViewBox[] {
  const boxes: OntologyViewBox[] = [];
  groups.forEach((group, index) => {
    const members = memberIdsByGroup.get(group.id) ?? [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const id of members) {
      const node = nodeById.get(id);
      const position = positions.get(id);
      if (!node || !position) {
        continue;
      }
      count += 1;
      minX = Math.min(minX, position.x);
      minY = Math.min(minY, position.y);
      maxX = Math.max(maxX, position.x + node.width);
      maxY = Math.max(maxY, position.y + node.height);
    }
    if (count === 0) {
      return;
    }
    boxes.push({
      id: viewBoxId(group.id),
      groupId: group.id,
      title: group.title,
      x: minX - BOX_PAD_X,
      y: minY - BOX_TITLE_HEIGHT,
      width: maxX - minX + BOX_PAD_X * 2,
      height: maxY - minY + BOX_TITLE_HEIGHT + BOX_PAD_BOTTOM,
      memberIds: members,
      sharedIds: members.filter((id) => sharedIds.has(id)),
      colorIndex: index,
    });
  });
  return boxes;
}

/**
 * Re-hugging runs on every drag frame, so the two inputs that only change with
 * the model — the node index and the group membership — are memoized per array
 * identity instead of being rebuilt on each call.
 */
const nodeIndexCache = new WeakMap<
  readonly OntologyVisualNode[],
  Map<string, OntologyVisualNode>
>();
const membershipCache = new WeakMap<
  readonly OntologyViewGroup[],
  {
    nodes: readonly OntologyVisualNode[];
    memberIdsByGroup: Map<string, string[]>;
    sharedIds: Set<string>;
  }
>();

function indexNodes(nodes: OntologyVisualNode[]): Map<string, OntologyVisualNode> {
  const cached = nodeIndexCache.get(nodes);
  if (cached) {
    return cached;
  }
  const index = new Map(nodes.map((node) => [node.id, node]));
  nodeIndexCache.set(nodes, index);
  return index;
}

function cachedMembership(
  groups: OntologyViewGroup[],
  nodes: OntologyVisualNode[],
  nodeById: Map<string, OntologyVisualNode>,
): { memberIdsByGroup: Map<string, string[]>; sharedIds: Set<string> } {
  const cached = membershipCache.get(groups);
  if (cached && cached.nodes === nodes) {
    return cached;
  }
  const resolved = resolveMembership(groups, nodeById);
  membershipCache.set(groups, { nodes, ...resolved });
  return resolved;
}

/**
 * Boxes drawn around a settled set of node positions, so a class dragged out of
 * its frame always ends up wrapped by the frame again.
 */
export function hugViewBoxes(
  nodes: OntologyVisualNode[],
  groups: OntologyViewGroup[],
  positions: ReadonlyMap<string, OntologyVisualPosition>,
): OntologyViewBox[] {
  const nodeById = indexNodes(nodes);
  const { memberIdsByGroup, sharedIds } = cachedMembership(groups, nodes, nodeById);
  return boxesAround(groups, memberIdsByGroup, sharedIds, positions, nodeById);
}

/**
 * Preserve the settled positions (including manual drags) and simply redraw the
 * boxes around them. Used on every rebuild that does not change the grouping.
 */
function hugLayout(
  nodes: OntologyVisualNode[],
  groups: OntologyViewGroup[],
  memberIdsByGroup: Map<string, string[]>,
  sharedIds: Set<string>,
  previous: ReadonlyMap<string, OntologyVisualPosition>,
): OntologyGroupedLayout {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const positions = new Map<string, OntologyVisualPosition>();
  for (const node of nodes) {
    const position = previous.get(node.id);
    if (position) {
      positions.set(node.id, { x: position.x, y: position.y });
    }
  }

  return {
    positions,
    boxes: boxesAround(groups, memberIdsByGroup, sharedIds, positions, nodeById),
  };
}

/** Prefix of the contracted node that stands for a whole cluster of views. */
const CLUSTER_NODE_PREFIX = 'ontology-cluster:';

/**
 * Anchor a cluster layout at the origin so it can be dropped wherever its
 * contracted node lands. Positions and boxes share one origin, so moving both
 * by the same offset keeps the classes inside their frames.
 */
function moveToOrigin(layout: ClusterLayout): ClusterLayout {
  const positions = new Map<string, OntologyVisualPosition>();
  for (const [id, position] of layout.positions) {
    positions.set(id, { x: position.x - LAYOUT_PADDING, y: position.y - LAYOUT_PADDING });
  }
  return {
    positions,
    boxes: layout.boxes.map((box) => ({
      ...box,
      x: box.x - LAYOUT_PADDING,
      y: box.y - LAYOUT_PADDING,
    })),
    width: layout.width,
    height: layout.height,
  };
}

/**
 * Lay out a grouped overview in two passes:
 *
 * 1. contract every cluster of overlapping views into a single entity, keep the
 *    classes that belong to no view as entities of their own, and run the
 *    regular auto layout over that abstract graph — so views that are related
 *    end up side by side and loose classes sit next to what they link to;
 * 2. drop each view's classes, and the boxes drawn around them, wherever its
 *    contracted entity landed.
 *
 * The abstract pass only knows box-sized entities, so one separation pass keeps
 * whole clusters and loose classes from cutting into each other afterwards.
 */
export function layoutGroupedGraph(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  groups: OntologyViewGroup[],
  options: { previous?: ReadonlyMap<string, OntologyVisualPosition> | null },
): OntologyGroupedLayout {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const { memberIdsByGroup, sharedIds } = resolveMembership(groups, nodeById);

  const reuse =
    options.previous != null &&
    nodes.length > 0 &&
    nodes.every((node) => options.previous?.has(node.id));
  if (reuse) {
    return hugLayout(
      nodes,
      groups,
      memberIdsByGroup,
      sharedIds,
      options.previous as ReadonlyMap<string, OntologyVisualPosition>,
    );
  }

  const colorIndexById = new Map(groups.map((group, index) => [group.id, index]));
  const clusters = clusterGroups(groups, memberIdsByGroup);
  const clusterNodeId = (index: number) => `${CLUSTER_NODE_PREFIX}${index}`;
  const plans = clusters.map((cluster) =>
    moveToOrigin(
      layoutCluster(cluster, colorIndexById, memberIdsByGroup, sharedIds, nodeById, links),
    ),
  );

  const grouped = new Set<string>();
  for (const members of memberIdsByGroup.values()) {
    for (const id of members) {
      grouped.add(id);
    }
  }
  const ungrouped = nodes.filter((node) => !grouped.has(node.id));

  // Pass 1: the contracted graph — one entity per cluster, one per loose class.
  const clusterOfClass = new Map<string, string>();
  clusters.forEach((cluster, index) => {
    for (const group of cluster) {
      for (const id of memberIdsByGroup.get(group.id) ?? []) {
        clusterOfClass.set(id, clusterNodeId(index));
      }
    }
  });
  // The abstract entity of a cluster is exactly as big as the cluster's frames,
  // so the layout engine and the separation pass reason about the same sizes.
  const clusterSize = (plan: ClusterLayout) => ({
    width: Math.max(plan.width, MIN_CONTENT_WIDTH),
    height: Math.max(plan.height, MIN_CONTENT_HEIGHT),
  });
  const abstractNodes: OntologyVisualNode[] = [
    ...plans.map((plan, index) => ({
      id: clusterNodeId(index),
      label: '',
      ...clusterSize(plan),
    })),
    ...ungrouped,
  ];
  const seenPairs = new Set<string>();
  const abstractLinks: OntologyVisualLink[] = [];
  for (const link of links) {
    const source = clusterOfClass.get(link.source) ?? link.source;
    const target = clusterOfClass.get(link.target) ?? link.target;
    if (source === target) {
      continue;
    }
    const key = source < target ? `${source}\u0000${target}` : `${target}\u0000${source}`;
    if (seenPairs.has(key)) {
      continue;
    }
    seenPairs.add(key);
    abstractLinks.push({ id: key, kind: link.kind, source, target });
  }
  const abstract = layoutOntologyGraph(abstractNodes, abstractLinks, new Map());

  const blocks: Aabb[] = [
    ...plans.map((plan, index) => {
      const at = abstract.get(clusterNodeId(index)) ?? { x: 0, y: 0 };
      return { x: at.x, y: at.y, ...clusterSize(plan) };
    }),
    ...ungrouped.map((node) => {
      const at = abstract.get(node.id) ?? { x: 0, y: 0 };
      return { x: at.x, y: at.y, width: node.width, height: node.height };
    }),
  ];
  separateBoxes(blocks, blocks.map(() => false), CLUSTER_GAP);

  // Pass 2: drop every cluster's own classes and frames where it landed.
  const positions = new Map<string, OntologyVisualPosition>();
  const boxes: OntologyViewBox[] = [];
  plans.forEach((plan, index) => {
    const block = blocks[index];
    for (const [id, position] of plan.positions) {
      positions.set(id, { x: position.x + block.x, y: position.y + block.y });
    }
    for (const box of plan.boxes) {
      boxes.push({ ...box, x: box.x + block.x, y: box.y + block.y });
    }
  });
  ungrouped.forEach((node, index) => {
    const block = blocks[plans.length + index];
    positions.set(node.id, { x: block.x, y: block.y });
  });

  return { positions, boxes };
}

/** Prefix of an aggregated link drawn between two collapsed view boxes. */
const BOX_LINK_PREFIX = 'ontology-view-link:';

/** A box-to-box link shown once the view boxes are collapsed. */
export interface OntologyViewBoxLink {
  id: string;
  /** Box cell id, or a class node id for a class that belongs to no view. */
  source: string;
  target: string;
  kind: 'shared' | 'relationship' | 'inheritance';
  /** Relationship label; empty for the shared-entity link. */
  label: string;
  /** How many class-level links collapsed into this one. */
  count: number;
}

export function isViewBoxLinkId(cellId: string): boolean {
  return cellId.startsWith(BOX_LINK_PREFIX);
}

/**
 * Collapse class-level links into box-level links: a class inside a box stands
 * for its boxes, a class outside every box stands for itself. Two boxes sharing
 * at least one class also get a dedicated shared-entity link.
 */
export function aggregateViewBoxLinks(
  links: OntologyVisualLink[],
  boxes: OntologyViewBox[],
): OntologyViewBoxLink[] {
  const owners = new Map<string, string[]>();
  for (const box of boxes) {
    for (const id of box.memberIds) {
      owners.set(id, [...(owners.get(id) ?? []), box.id]);
    }
  }

  const merged = new Map<string, OntologyViewBoxLink>();
  const add = (
    source: string,
    target: string,
    kind: OntologyViewBoxLink['kind'],
    label: string,
  ) => {
    const key = `${kind}|${source}|${target}|${label}`;
    const existing = merged.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    merged.set(key, { id: `${BOX_LINK_PREFIX}${key}`, source, target, kind, label, count: 1 });
  };

  // Shared entities: one link per pair of views owning the same class.
  const pairs = new Map<string, number>();
  for (const list of owners.values()) {
    if (list.length < 2) {
      continue;
    }
    const sorted = [...list].sort();
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const key = `${sorted[i]}|${sorted[j]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
    }
  }
  for (const [key, count] of pairs) {
    const [source, target] = key.split('|');
    const id = `${BOX_LINK_PREFIX}shared|${key}|`;
    merged.set(id, { id, source, target, kind: 'shared', label: '', count });
  }

  // Relationships: only those with at least one end inside a view are collapsed.
  for (const link of links) {
    const sources = owners.get(link.source);
    const targets = owners.get(link.target);
    if (!sources && !targets) {
      continue;
    }
    for (const source of sources ?? [link.source]) {
      for (const target of targets ?? [link.target]) {
        if (source !== target) {
          add(source, target, link.kind, link.label ?? '');
        }
      }
    }
  }

  return [...merged.values()];
}

/** A group's internal classes and links, normalized into the unit square. */
export interface ViewBoxThumb {
  nodes: { id: string; cx: number; cy: number; shared: boolean }[];
  lines: { x1: number; y1: number; x2: number; y2: number; inheritance: boolean }[];
}

/**
 * Mini map of what is inside a view: the member classes and the links between
 * them, normalized to a unit square with the aspect ratio preserved. Returns
 * null while the members have no settled positions yet.
 */
export function viewBoxThumbnail(
  memberIds: string[],
  sharedIds: string[],
  links: OntologyVisualLink[],
  positions: ReadonlyMap<string, OntologyVisualPosition>,
  nodeSize: number,
): ViewBoxThumb | null {
  const members: string[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of memberIds) {
    const position = positions.get(id);
    if (!position) {
      continue;
    }
    members.push(id);
    minX = Math.min(minX, position.x);
    minY = Math.min(minY, position.y);
    maxX = Math.max(maxX, position.x + nodeSize);
    maxY = Math.max(maxY, position.y + nodeSize);
  }
  if (members.length === 0) {
    return null;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const span = Math.max(spanX, spanY) || 1;
  const offsetX = (1 - spanX / span) / 2;
  const offsetY = (1 - spanY / span) / 2;
  const center = (id: string) => {
    const position = positions.get(id) ?? { x: minX, y: minY };
    return {
      cx: offsetX + (position.x + nodeSize / 2 - minX) / span,
      cy: offsetY + (position.y + nodeSize / 2 - minY) / span,
    };
  };

  const shared = new Set(sharedIds);
  const inside = new Set(members);
  const lines: ViewBoxThumb['lines'] = [];
  for (const link of links) {
    if (!inside.has(link.source) || !inside.has(link.target)) {
      continue;
    }
    const from = center(link.source);
    const to = center(link.target);
    lines.push({
      x1: from.cx,
      y1: from.cy,
      x2: to.cx,
      y2: to.cy,
      inheritance: link.kind === 'inheritance',
    });
  }
  return {
    nodes: members.map((id) => ({ id, ...center(id), shared: shared.has(id) })),
    lines,
  };
}

/** Font size of a box title; shared with the skin drawn in Graph.tsx. */
export const BOX_TITLE_FONT_SIZE = 13;
/** Font size of the summary line under a collapsed box's title. */
export const BOX_SUMMARY_FONT_SIZE = 11;
/** Inset of a title chip from the box edge, and the padding around its text. */
const TITLE_CHIP_INSET = 6;
const TITLE_CHIP_PAD_X = 8;
const TITLE_CHIP_PAD_Y = 4;
const TITLE_LINE_HEIGHT = 18;
const SUMMARY_LINE_HEIGHT = 15;
const SUMMARY_LINE_GAP = 2;
/** Free space kept between two title chips, and between a chip and a node. */
const TITLE_CHIP_GAP = 6;

export type ViewBoxTitleSlot = 'top-left' | 'top-right' | 'above' | 'below';

/** A rectangle a title chip must not cover. */
export interface ViewBoxChipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a box title has to say, plus the box it belongs to. */
export interface ViewBoxLabel {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  /** Second line of a collapsed box; empty or absent when expanded. */
  summary?: string;
}

export interface ViewBoxTitlePlacement {
  slot: ViewBoxTitleSlot;
  /** Chip rectangle in box-local coordinates; negative when drawn outside. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Text origin x inside the box, and the anchor the text grows from. */
  textX: number;
  textAnchor: 'start' | 'end';
  /** Vertical middle of the title line, box-local. */
  titleY: number;
  /** Vertical middle of the summary line, or null when there is none. */
  summaryY: number | null;
}

function chipRectsOverlap(a: ViewBoxChipRect, b: ViewBoxChipRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Rough advance width of `text` at `fontSize`: CJK and full-width glyphs count
 * as one em, Latin letters a little over half. Only used to keep title chips
 * apart, so a small safety margin is included.
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  let ems = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      ems += 1;
    } else if (char === ' ') {
      ems += 0.3;
    } else if (code >= 0x30 && code <= 0x39) {
      ems += 0.58;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      ems += 0.62;
    } else {
      ems += 0.4;
    }
  }
  return ems * fontSize * 1.06;
}

/**
 * Where each box title goes. Boxes of one cluster overlap on purpose, so titles
 * drawn at every box's top-left corner can land on top of each other. The first
 * box keeps the corner; every other box takes the first slot whose chip touches
 * neither an already placed chip nor one of `obstacles` (the class nodes).
 * Labels are placed in array order, so the result is stable.
 */
export function placeViewBoxTitles(
  labels: ViewBoxLabel[],
  obstacles: ViewBoxChipRect[] = [],
): Map<string, ViewBoxTitlePlacement> {
  const placed: ViewBoxChipRect[] = [];
  const placements = new Map<string, ViewBoxTitlePlacement>();
  for (const label of labels) {
    const summary = label.summary ?? '';
    const width =
      Math.max(
        estimateTextWidth(label.title, BOX_TITLE_FONT_SIZE),
        summary ? estimateTextWidth(summary, BOX_SUMMARY_FONT_SIZE) : 0,
      ) +
      TITLE_CHIP_PAD_X * 2;
    const height =
      TITLE_CHIP_PAD_Y * 2 +
      TITLE_LINE_HEIGHT +
      (summary ? SUMMARY_LINE_GAP + SUMMARY_LINE_HEIGHT : 0);
    const topY = BOX_TITLE_HEIGHT / 2 + 1 - TITLE_CHIP_PAD_Y - TITLE_LINE_HEIGHT / 2;
    const textX = TITLE_CHIP_INSET + TITLE_CHIP_PAD_X;
    const slots: Record<
      ViewBoxTitleSlot,
      { x: number; y: number; textX: number; textAnchor: 'start' | 'end' }
    > = {
      'top-left': { x: TITLE_CHIP_INSET, y: topY, textX, textAnchor: 'start' },
      'top-right': {
        x: label.width - TITLE_CHIP_INSET - width,
        y: topY,
        textX: label.width - textX,
        textAnchor: 'end',
      },
      above: { x: TITLE_CHIP_INSET, y: -height - TITLE_CHIP_GAP, textX, textAnchor: 'start' },
      below: { x: TITLE_CHIP_INSET, y: label.height + TITLE_CHIP_GAP, textX, textAnchor: 'start' },
    };
    const order: ViewBoxTitleSlot[] = ['top-left', 'top-right', 'above', 'below'];
    let slot: ViewBoxTitleSlot = order[0];
    for (const candidate of order) {
      const at = slots[candidate];
      const rect: ViewBoxChipRect = {
        x: label.x + at.x - TITLE_CHIP_GAP,
        y: label.y + at.y - TITLE_CHIP_GAP,
        width: width + TITLE_CHIP_GAP * 2,
        height: height + TITLE_CHIP_GAP * 2,
      };
      const free =
        !placed.some((other) => chipRectsOverlap(other, rect)) &&
        !obstacles.some((other) => chipRectsOverlap(other, rect));
      if (free) {
        slot = candidate;
        break;
      }
    }
    const at = slots[slot];
    placed.push({ x: label.x + at.x, y: label.y + at.y, width, height });
    placements.set(label.id, {
      slot,
      x: at.x,
      y: at.y,
      width,
      height,
      textX: at.textX,
      textAnchor: at.textAnchor,
      titleY: at.y + TITLE_CHIP_PAD_Y + TITLE_LINE_HEIGHT / 2,
      summaryY: summary
        ? at.y + TITLE_CHIP_PAD_Y + TITLE_LINE_HEIGHT + SUMMARY_LINE_GAP + SUMMARY_LINE_HEIGHT / 2
        : null,
    });
  }
  return placements;
}
