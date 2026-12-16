import { Model } from '@antv/x6';
import { expect, it } from 'vitest';
import type { GraphSelection } from './Inspector';
import { parseOntology } from './model';
import { placeLabels, snapshotGraph } from './observatory';

it('takes the visible draft, directed links and selection without changing the editor', () => {
  const graph = new Model();
  const model = parseOntology(`ontology: store
classes:
  Cart:
    displayName: 未保存的购物车
  Item:
    description: 商品
`);
  const selections = new Map<string, GraphSelection>();
  model.classes.forEach((value, index) => {
    graph.addNode({ id: value.name, x: 20 + index * 80, y: 10 });
    selections.set(value.name, { kind: 'class', value });
  });
  graph.addNode({ id: 'box', data: { viewDecoration: true }, attrs: { title: { text: 'Store' } } });
  graph.addEdge({ source: 'Cart', target: 'Item', labels: [{ attrs: { label: { text: '包含' } } }] });
  const data = snapshotGraph(graph, selections, 'Cart', false);
  expect(data.nodes.map(n => n.id)).toEqual(['Cart', 'Item']);
  expect(data.nodes[0].label).toBe('未保存的购物车');
  expect(data.selected).toBe('Cart');
  expect(data.links).toMatchObject([{ source: 'Cart', target: 'Item', label: '包含' }]);
  graph.getCell('Cart').hide();
  const overview = snapshotGraph(graph, selections, 'Cart', true);
  expect(overview.nodes.map(n => n.label)).toEqual(['Item', 'Store']);
  expect(overview.selected).toBeNull();
  expect(overview.links).toHaveLength(0);
  expect(data.nodes).toHaveLength(2);
});

it('reserves space for selected and hovered labels before hiding collisions or offscreen text', () => {
  const candidates = ['low', 'hover', 'selected'].map((id, priority) =>
    ({ id, priority, x: 50, y: 60, width: 80, radius: 12 }));
  const labels = placeLabels([...candidates, { ...candidates[0], x: -200 }], 100, 120);
  expect(labels.map(l => l.id)).toEqual(['selected', 'hover']);
  expect(Math.abs(labels[0].y - labels[1].y)).toBeGreaterThanOrEqual(24);
  expect(placeLabels(candidates, 20, 20)).toEqual([]);
});

it('moves a label off a neighboring crystal and rejects labels for hidden nodes', () => {
  const crystal = { id: 'selected', priority: 3, x: 80, y: 60, width: 100, radius: 12 };
  const labels = placeLabels([crystal, { ...crystal, id: 'next', y: 88, priority: 0 },
    { ...crystal, id: 'outside', x: -1 }], 160, 140);
  expect(labels[0].y).toBeLessThan(60);
  expect(labels.some(l => l.id === 'outside')).toBe(false);
});
