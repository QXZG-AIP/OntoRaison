import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RelationshipBindingEditor from './RelationshipBindingEditor';

const validateBinding = vi.fn();

vi.mock('~/data-provider', () => ({
  useGetDatasourcesQuery: () => ({
    data: { datasources: [{ id: 'warehouse', name: 'Warehouse', dbtype: 'postgresql' }] },
  }),
  useDatasourceSchemaMutation: () => ({
    isLoading: false,
    mutate: (_id: string, options: { onSuccess: (data: unknown) => void }) =>
      options.onSuccess({
        tables: [
          {
            name: 'products',
            columns: [
              { name: 'id', type: 'integer', primary: true },
              { name: 'category_id', type: 'integer' },
            ],
          },
          { name: 'categories', columns: [{ name: 'id', type: 'integer', primary: true }] },
          { name: 'orders', columns: [{ name: 'id', type: 'integer', primary: true }] },
        ],
      }),
  }),
  useValidateOntologyBindingMutation: () => ({ mutate: validateBinding }),
}));

const content = `
datasources:
  warehouse:
    connection: Warehouse
    type: rdbms
    tables:
      products:
        keys: { primary: [id] }
        columns: { id: integer, category_id: integer }
      categories:
        keys: { primary: [id] }
        columns: { id: integer }
relationshipBindings:
  categorized:
    source:
      class: Product
      datasource: warehouse.tables.products
      keys: [id]
      joinOn: [category_id]
    target:
      class: Category
      datasource: warehouse.tables.categories
      keys: [id]
      joinOn: [id]
`;

const ontologyContent = `ontology: shop
version: "1"
displayName: Shop
classes:
  Product:
    displayName: Product
  Category:
    displayName: Category
relationships:
  categorized:
    from: Product
    to: Category
    cardinality: many-to-one
`;

function renderEditor() {
  render(
    <RelationshipBindingEditor
      ontologyId="ontology"
      ontologyContent={ontologyContent}
      content={content}
      metadata={{ ontology: 'shop', version: '1.0.0', displayName: 'Shop', description: '' }}
      relationship={{
        id: 'categorized',
        name: 'categorized',
        definitionName: 'categorized',
        displayName: 'Categorized',
        from: 'Product',
        to: 'Category',
        cardinality: 'many-to-one',
        description: '',
        kind: 'relationship',
      }}
      disabled={false}
      saving={false}
      canSave
      dirty={false}
      onChange={vi.fn()}
      onSave={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('RelationshipBindingEditor pair precheck', () => {
  it('shows local pair errors after debounce and does not call bindings validate', async () => {
    vi.useFakeTimers();
    try {
      validateBinding.mockClear();
      renderEditor();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(validateBinding).not.toHaveBeenCalled();
      expect(screen.getByText(/boundOntology: This field is required/)).toBeInTheDocument();
      expect(screen.getAllByText(/boundOntology: This field is required/)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RelationshipBindingEditor table picker', () => {
  it('filters relationship endpoint tables by name', () => {
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Edit relationship binding' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Read table schema' })[0]);

    const table = screen.getAllByRole('button', { name: / · Table$/ })[0];
    expect(table).toHaveTextContent('products · 2');
    fireEvent.keyDown(table, { key: 'ArrowDown' });

    const search = screen.getAllByRole('combobox', { name: 'Search tables by name' })[0];
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByRole('status')).toHaveTextContent('No tables match your search.');
    fireEvent.change(search, { target: { value: ' TEGOR ' } });
    expect(screen.queryByRole('option', { name: 'products · 2' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'categories · 1' }));
    expect(table).toHaveTextContent('categories · 1');
  });
});
