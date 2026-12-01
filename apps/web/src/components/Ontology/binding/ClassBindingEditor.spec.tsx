import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClassBindingEditor from './ClassBindingEditor';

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
}));

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('ClassBindingEditor table picker', () => {
  it('filters binding tables by name', () => {
    render(
      <ClassBindingEditor
        content={null}
        metadata={{ ontology: 'shop', version: '1.0.0', displayName: 'Shop', description: '' }}
        className="Product"
        properties={[]}
        relationships={[]}
        onChange={vi.fn()}
        onReplace={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));

    const table = screen.getByRole('button', { name: 'Table' });
    expect(table).toHaveTextContent('products · 2');
    fireEvent.keyDown(table, { key: 'ArrowDown' });

    const search = screen.getByRole('combobox', { name: 'Search tables by name' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByRole('status')).toHaveTextContent('No tables match your search.');
    fireEvent.change(search, { target: { value: 'categ' } });
    expect(screen.queryByRole('option', { name: 'products · 2' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'categories · 1' }));
    expect(table).toHaveTextContent('categories · 1');
  });
});
