import { createOntologyProductGroup, removeOntologyProduct } from '../index';

describe('ontology product helpers', () => {
  it('creates a product group from the selected entities', () => {
    const product = createOntologyProductGroup({
      code: 'P-100',
      name: 'Plant Line',
      entityNames: ['Plant', 'Line'],
    });
    expect(product.code).toBe('P-100');
    expect(product.entityNames).toEqual(['Plant', 'Line']);
  });

  it('removes a product group by id', () => {
    const keep = createOntologyProductGroup({
      code: 'P-1',
      name: 'Keep',
      entityNames: ['Plant'],
    });
    const drop = createOntologyProductGroup({
      code: 'P-2',
      name: 'Drop',
      entityNames: ['Line'],
    });
    expect(removeOntologyProduct([keep, drop], drop.id)).toEqual([keep]);
  });
});
