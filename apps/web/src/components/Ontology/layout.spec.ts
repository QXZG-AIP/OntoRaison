import { describe, expect, it } from 'vitest';
import { freeSlotNear, layoutOntologyGraph, placeBeside, staleIndividualIds } from './layout';

function classNode(id: string) {
  return { id, label: id, width: 88, height: 88 };
}

describe('staleIndividualIds', () => {
  it('flags individuals whose type class changed', () => {
    const prev = new Map([
      ['Created', 'OrderStatus'],
      ['Paid', 'OrderStatus'],
    ]);
    const individuals = [
      { name: 'Created', typeRef: 'Order' },
      { name: 'Paid', typeRef: 'OrderStatus' },
    ];
    expect([...staleIndividualIds(prev, individuals)]).toEqual(['Created']);
  });

  it('does not flag unchanged or newly added individuals', () => {
    const prev = new Map([['Paid', 'OrderStatus']]);
    const individuals = [
      { name: 'Paid', typeRef: 'OrderStatus' },
      { name: 'Fresh', typeRef: 'Order' },
    ];
    expect(staleIndividualIds(prev, individuals).size).toBe(0);
  });
});
describe('freeSlotNear', () => {
  it('starts at the lower left when nothing else is placed', () => {
    const slot = freeSlotNear({ x: 0, y: 0 }, [], 100);
    expect(slot.x).toBeCloseTo(100 * Math.cos((135 * Math.PI) / 180));
    expect(slot.y).toBeCloseTo(100 * Math.sin((135 * Math.PI) / 180));
  });

  it('leaves an occupied lower-left slot for the next direction', () => {
    const blocked = freeSlotNear({ x: 0, y: 0 }, [], 100);
    const slot = freeSlotNear({ x: 0, y: 0 }, [blocked], 100, 40);
    expect(Math.hypot(slot.x - blocked.x, slot.y - blocked.y)).toBeGreaterThan(40);
  });
});

describe('placeBeside', () => {
  it('puts a wide node in a different slot from the one already taken', () => {
    const anchor = { x: 200, y: 200 };
    const size = { width: 148, height: 32 };
    const occupied: { x: number; y: number }[] = [{ x: 244, y: 244 }];
    const first = placeBeside(anchor, { width: 88, height: 88 }, size, occupied);
    occupied.push(first.center);
    const second = placeBeside(anchor, { width: 88, height: 88 }, size, occupied);
    expect(Math.hypot(first.center.x - second.center.x, first.center.y - second.center.y)).toBeGreaterThan(
      80,
    );
  });
});

describe('layoutOntologyGraph', () => {
  const productionNodes = [
    'InstallationBase', 'Plant', 'Area', 'Line', 'Station', 'Asset', 'Group',
    'Action', 'Shift', 'ProductModel', 'ProductPart', 'Cycle', 'Window',
  ].map(classNode);
  const productionLinks = [
    ['InstallationBase', 'Plant'], ['Plant', 'Area'], ['Area', 'Line'],
    ['Line', 'Station'], ['Station', 'Asset'], ['Asset', 'Group'], ['Group', 'Action'],
    ['Line', 'Station'], ['Station', 'Asset'], ['Area', 'Shift'], ['Station', 'Station'],
    ['ProductPart', 'ProductModel'], ['Cycle', 'ProductPart'], ['Cycle', 'Asset'], ['Cycle', 'Shift'],
  ].map(([source, target], index) => ({
    id: String(index), kind: 'relationship' as const, source, target,
    label: [
      '包含车间', '包含区域', '包含产线', '包含工位', '包含设备',
      '包含动作组', '包含动作', '产线计件工位', '工位计件设备', '排班依据',
      '下一工位', '是…的实例', '产出', '由…生产', '在…生产',
    ][index],
  }));

  it('keeps the disconnected time window close to the production diagram', () => {
    const positions = layoutOntologyGraph(productionNodes, productionLinks, new Map());
    const window = positions.get('Window')!;
    const connected = productionNodes.filter((node) => node.id !== 'Window');
    const bottom = Math.max(...connected.map((node) => positions.get(node.id)!.y + node.height));
    expect(window.y - bottom).toBeCloseTo(60);
    expect(window.x).toBe(72);
  });

  it('avoids independent edge crossings in the production diagram and is deterministic', () => {
    const positions = layoutOntologyGraph(productionNodes, productionLinks, new Map());
    const cross = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (let i = 0; i < productionLinks.length; i++) {
      const first = productionLinks[i];
      for (const second of productionLinks.slice(i + 1)) {
        if ([second.source, second.target].some((id) => id === first.source || id === first.target)) {
          continue;
        }
        const a = positions.get(first.source)!;
        const b = positions.get(first.target)!;
        const c = positions.get(second.source)!;
        const d = positions.get(second.target)!;
        expect(cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0).toBe(false);
      }
    }
    expect(layoutOntologyGraph(productionNodes, productionLinks, new Map())).toEqual(positions);
  });

  it('preserves manual positions when all nodes are known', () => {
    const previous = new Map([['a', { x: 12, y: 34 }], ['b', { x: 234, y: 56 }]]);
    expect(layoutOntologyGraph(['a', 'b'].map(classNode), [], previous)).toEqual(previous);
  });

  it('unfolds the action branch and gives the station room instead of folding them together', () => {
    const positions = layoutOntologyGraph(productionNodes, productionLinks, new Map());
    const angleAt = (id: string, first: string, second: string) => {
      const center = positions.get(id)!;
      const a = positions.get(first)!;
      const b = positions.get(second)!;
      const cosine = ((a.x - center.x) * (b.x - center.x) +
        (a.y - center.y) * (b.y - center.y)) /
        (Math.hypot(a.x - center.x, a.y - center.y) * Math.hypot(b.x - center.x, b.y - center.y));
      return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
    };
    expect(angleAt('Group', 'Asset', 'Action')).toBeGreaterThan(120);
    expect(angleAt('Station', 'Line', 'Asset')).toBeGreaterThan(100);
    const action = positions.get('Action')!;
    const station = positions.get('Station')!;
    expect(Math.hypot(action.x - station.x, action.y - station.y)).toBeGreaterThan(180);
  });

  it('keeps production nodes clear of unrelated straight edges', () => {
    const positions = layoutOntologyGraph(productionNodes, productionLinks, new Map());
    for (const link of productionLinks) {
      const a = positions.get(link.source)!;
      const b = positions.get(link.target)!;
      const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      if (lengthSquared === 0) {
        continue;
      }
      for (const node of productionNodes) {
        if (node.id === link.source || node.id === link.target) {
          continue;
        }
        const p = positions.get(node.id)!;
        const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / lengthSquared;
        if (t > 0 && t < 1) {
          const distance = Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y));
          expect(distance).toBeGreaterThan(44);
        }
      }
    }
  });

  it('lays out a non-planar graph without requiring zero crossings or overlapping nodes', () => {
    const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map(classNode);
    const links = ['a', 'b', 'c'].flatMap((source) => ['d', 'e', 'f'].map((target) => ({
      id: `${source}-${target}`, source, target, kind: 'relationship' as const,
    })));
    const positions = layoutOntologyGraph(nodes, links, new Map());
    expect(positions.size).toBe(nodes.length);
    for (let i = 0; i < nodes.length; i++) {
      const a = positions.get(nodes[i].id)!;
      expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
      for (const other of nodes.slice(i + 1)) {
        const b = positions.get(other.id)!;
        expect(Math.abs(a.x - b.x) >= 88 || Math.abs(a.y - b.y) >= 88).toBe(true);
      }
    }
  });

  it('packs disconnected nodes without overlaps', () => {
    const nodes = Array.from({ length: 20 }, (_, index) => classNode(String(index)));
    const positions = layoutOntologyGraph(nodes, [], new Map());
    for (let i = 0; i < nodes.length; i++) {
      for (const other of nodes.slice(i + 1)) {
        const a = positions.get(nodes[i].id)!;
        const b = positions.get(other.id)!;
        expect(Math.abs(a.x - b.x) >= 88 || Math.abs(a.y - b.y) >= 88).toBe(true);
      }
    }
  });

  it('parks new classes around a neighbor instead of stacking them on one x', () => {
    const nodes = ['a', 'b', 'c', 'd'].map(classNode);
    const links = ['b', 'c', 'd'].map((id) => ({
      id,
      kind: 'relationship' as const,
      source: 'a',
      target: id,
    }));
    const laid = layoutOntologyGraph(nodes, links, new Map([['a', { x: 200, y: 200 }]]));
    expect(laid.get('a')).toEqual({ x: 200, y: 200 });
    const placed = ['b', 'c', 'd'].map((id) => laid.get(id)!);
    const xs = placed.map((position) => Math.round(position.x));
    expect(new Set(xs).size).toBeGreaterThan(1);
    for (const position of placed) {
      const gap = Math.hypot(position.x - 200, position.y - 200);
      expect(gap).toBeGreaterThan(40);
      expect(gap).toBeLessThan(420);
    }
  });
});
