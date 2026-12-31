import { describe, expect, it } from 'vitest';
import { copyOntologyClass, pasteOntologyClipboard } from './clipboard';
import { parseOntology, validateOntology } from './model';

const donor = `ontology: donor
version: 1.0.0
classes:
  Person:
    displayName: 个人
    properties:
      name:
        type: string
        required: true
`;

describe('ontology clipboard', () => {
  it('pastes a copied class into an ontology without a classes section', () => {
    const clipboard = copyOntologyClass(donor, 'Person');
    const target =
      'ontology: fresh\nversion: 0.1.0\ndisplayName: Fresh\ndescription: ""\n';

    const pasted = pasteOntologyClipboard(target, clipboard);
    const model = parseOntology(pasted.source);

    expect(model.error).toBeNull();
    expect(pasted.target).toEqual({ kind: 'class', name: 'Person' });
    expect(model.classes).toEqual([
      expect.objectContaining({ name: 'Person', displayName: '个人', propertyCount: 1 }),
    ]);
    expect(model.properties).toEqual([
      expect.objectContaining({ owner: 'Person', name: 'name', datatype: 'string', required: true }),
    ]);
    expect(validateOntology(pasted.source)).toEqual([]);
  });

  it('does not mint a pasted class name that an individual already uses', () => {
    const clipboard = copyOntologyClass(donor, 'Person');
    const target = `ontology: fresh
version: 0.1.0
displayName: Fresh
classes:
  OrderStatus:
    displayName: Order status
individuals:
  Person:
    type: OrderStatus
`;

    const pasted = pasteOntologyClipboard(target, clipboard);
    expect(pasted.target).toEqual({ kind: 'class', name: 'Person2' });
    expect(parseOntology(pasted.source).classes.map((item) => item.name)).toContain('Person2');
  });
});
