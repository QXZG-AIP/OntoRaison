import { describe, expect, it } from 'vitest';
import { hasUnsavedInspectorChanges } from './inspectorChanges';
import type { InspectorFormValues, InspectorSelection } from './inspectorChanges';

const cleanForm: InspectorFormValues = {
  name: '',
  displayName: '',
  aliases: [],
  labels: [],
  description: '',
  version: '',
  abstract: false,
  instantiable: false,
  cardinality: '',
  from: '',
  to: '',
  datatype: '',
  values: '',
  required: false,
  definition: '',
  guidance: '',
  typeRef: '',
  properties: {},
};

function form(overrides: Partial<InspectorFormValues>): InspectorFormValues {
  return { ...cleanForm, ...overrides };
}

describe('hasUnsavedInspectorChanges', () => {
  it('treats the untouched class form as clean', () => {
    const selection: InspectorSelection = {
      kind: 'class',
      value: {
        name: 'Product',
        displayName: 'Product',
        description: 'A product',
        abstract: false,
        instantiable: true,
      },
    };
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({
          name: 'Product',
          displayName: 'Product',
          description: 'A product',
          instantiable: true,
        }),
      ),
    ).toBe(false);
  });

  it('detects every editable class field change', () => {
    const selection: InspectorSelection = {
      kind: 'class',
      value: {
        name: 'Product',
        displayName: 'Product',
        description: '',
        abstract: false,
        instantiable: true,
      },
    };
    const clean = form({ name: 'Product', displayName: 'Product', instantiable: true });
    expect(hasUnsavedInspectorChanges(selection, { ...clean, name: 'Goods' })).toBe(true);
    expect(hasUnsavedInspectorChanges(selection, { ...clean, displayName: 'Goods' })).toBe(true);
    expect(hasUnsavedInspectorChanges(selection, { ...clean, description: 'new' })).toBe(true);
    expect(hasUnsavedInspectorChanges(selection, { ...clean, abstract: true })).toBe(true);
    expect(hasUnsavedInspectorChanges(selection, { ...clean, instantiable: false })).toBe(true);
  });

  it('treats an alias change as an unsaved class edit', () => {
    const selection: InspectorSelection = {
      kind: 'class',
      value: {
        name: 'Product',
        displayName: 'Product',
        aliases: ['Goods'],
        description: '',
        abstract: false,
        instantiable: true,
      },
    };
    const clean = form({
      name: 'Product',
      displayName: 'Product',
      aliases: ['Goods'],
      instantiable: true,
    });
    expect(hasUnsavedInspectorChanges(selection, clean)).toBe(false);
    expect(
      hasUnsavedInspectorChanges(selection, { ...clean, aliases: ['Goods', 'Item'] }),
    ).toBe(true);
    expect(
      hasUnsavedInspectorChanges(selection, { ...clean, aliases: [] }),
    ).toBe(true);
  });

  it('compares enum values line by line for properties', () => {
    const selection: InspectorSelection = {
      kind: 'property',
      value: {
        name: 'status',
        datatype: 'enum',
        values: ['active', 'retired'],
        description: '',
        required: false,
      },
    };
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({ name: 'status', datatype: 'enum', values: 'active\nretired' }),
      ),
    ).toBe(false);
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({ name: 'status', datatype: 'enum', values: 'active\nretired\nnew' }),
      ),
    ).toBe(true);
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({ name: 'status', datatype: 'string', values: 'active\nretired' }),
      ),
    ).toBe(true);
  });

  it('keeps the ontology identifier and version in the comparison', () => {
    const selection: InspectorSelection = {
      kind: 'ontology',
      value: {
        ontology: 'factory',
        version: '1.0.0',
        displayName: 'Factory',
        description: '',
      },
    };
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({ name: 'factory', version: '1.0.0', displayName: 'Factory' }),
      ),
    ).toBe(false);
    expect(
      hasUnsavedInspectorChanges(
        selection,
        form({ name: 'factory', version: '1.0.1', displayName: 'Factory' }),
      ),
    ).toBe(true);
  });

  it('treats metric guidance and standard definitions as editable fields', () => {
    const metric: InspectorSelection = {
      kind: 'metric',
      value: { name: 'output', displayName: 'Output', description: '', guidance: 'old' },
    };
    expect(
      hasUnsavedInspectorChanges(
        metric,
        form({ name: 'output', displayName: 'Output', guidance: 'old' }),
      ),
    ).toBe(false);
    expect(
      hasUnsavedInspectorChanges(
        metric,
        form({ name: 'output', displayName: 'Output', guidance: 'new' }),
      ),
    ).toBe(true);

    const standard: InspectorSelection = {
      kind: 'standard',
      value: { name: 'grade', displayName: 'Grade', description: '', definition: 'old' },
    };
    expect(
      hasUnsavedInspectorChanges(
        standard,
        form({ name: 'grade', displayName: 'Grade', definition: 'new' }),
      ),
    ).toBe(true);
  });

  it('treats an alias change as an unsaved metric edit', () => {
    const metric: InspectorSelection = {
      kind: 'metric',
      value: {
        name: 'output',
        displayName: 'Output',
        aliases: ['Yield'],
        description: '',
        guidance: '',
      },
    };
    expect(
      hasUnsavedInspectorChanges(
        metric,
        form({ name: 'output', displayName: 'Output', aliases: ['Yield'] }),
      ),
    ).toBe(false);
    expect(
      hasUnsavedInspectorChanges(
        metric,
        form({ name: 'output', displayName: 'Output', aliases: ['Yield', 'Throughput'] }),
      ),
    ).toBe(true);
  });

  it('treats individual type, labels and property values as editable fields', () => {
    const individual: InspectorSelection = {
      kind: 'individual',
      value: {
        name: 'Pending',
        displayName: 'Pending',
        aliases: ['Wait'],
        description: 'Waiting',
        typeRef: 'OrderStatus',
        labels: ['ops'],
        properties: { code: 'pending' },
      },
    };
    const clean = form({
      name: 'Pending',
      displayName: 'Pending',
      aliases: ['Wait'],
      description: 'Waiting',
      typeRef: 'OrderStatus',
      labels: ['ops'],
      properties: { code: 'pending' },
    });
    expect(hasUnsavedInspectorChanges(individual, clean)).toBe(false);
    expect(hasUnsavedInspectorChanges(individual, { ...clean, typeRef: 'Shipment' })).toBe(true);
    expect(hasUnsavedInspectorChanges(individual, { ...clean, labels: ['ops', 'qa'] })).toBe(true);
    expect(
      hasUnsavedInspectorChanges(individual, { ...clean, properties: { code: 'wait' } }),
    ).toBe(true);
  });
});
