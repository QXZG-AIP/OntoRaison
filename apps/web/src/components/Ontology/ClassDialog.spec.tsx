import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ClassDialog from './ClassDialog';

vi.mock('~/data-provider', () => ({
  useGetDatasourcesQuery: () => ({
    data: { datasources: [{ id: 'warehouse', name: 'Warehouse', dbtype: 'postgresql' }] },
  }),
  useDatasourceColumnsMutation: () => ({
    mutate: vi.fn(),
  }),
  useDatasourceSchemaMutation: () => ({
    mutate: (_id: string, options: { onSuccess: (data: unknown) => void }) =>
      options.onSuccess({
        tables: [{
          name: 'products',
          columns: [
            { name: 'product_id', type: 'integer', primary: true },
            { name: 'product_name', type: 'varchar' },
            { name: 'country', type: 'String' },
          ],
        }, {
          name: 'categories',
          columns: [{ name: 'category_id', type: 'integer', primary: true }],
        }],
      }),
  }),
}));

function openProperties() {
  const onSave = vi.fn();
  render(<ClassDialog open error="" classes={[]} onSave={onSave} onClose={vi.fn()} />);
  const name = screen.getByRole('textbox', { name: 'ID' });
  expect(name).toHaveValue('');
  expect(name).toHaveAttribute('placeholder', 'ID');
  fireEvent.change(name, { target: { value: 'Product' } });
  fireEvent.click(screen.getByRole('tab', { name: 'Property' }));
  return onSave;
}

function stubPickerLayout() {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('ClassDialog aliases', () => {
  it('collects aliases on the basic tab and saves them with the class', () => {
    const onSave = vi.fn();
    render(<ClassDialog open error="" classes={[]} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), {
      target: { value: 'Employee' },
    });
    const aliases = screen.getByRole('textbox', { name: 'Aliases' });
    fireEvent.change(aliases, { target: { value: 'Staff' } });
    fireEvent.keyDown(aliases, { key: 'Enter' });
    // A draft still being typed is committed when the field loses focus.
    fireEvent.change(aliases, { target: { value: '员工' } });
    fireEvent.blur(aliases);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Employee', aliases: ['Staff', '员工'] }),
    );
  });

  it('saves an empty alias list by default', () => {
    const onSave = vi.fn();
    render(<ClassDialog open error="" classes={[]} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), {
      target: { value: 'Employee' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ aliases: [] }));
  });
});

describe('ClassDialog cross-tab save', () => {
  it('saves a manually entered property and selected import fields from another tab', () => {
    const onSave = openProperties();
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    fireEvent.change(screen.getByLabelText(/^ID/), { target: { value: 'remark' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Required property' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
    fireEvent.click(screen.getByRole('button', { name: /products.*3/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /product_name/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Function' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Product',
      properties: [
        expect.objectContaining({ name: 'remark', datatype: 'string', required: true }),
        expect.objectContaining({ name: 'productId', datatype: 'integer', required: true }),
        expect.objectContaining({ name: 'country', datatype: 'string', required: false }),
      ],
      binding: expect.objectContaining({
        mappings: [
          { property: 'productId', column: 'product_id' },
          { property: 'country', column: 'country' },
        ],
      }),
    }));
  });

  it('reopens the import preview collapsed and saves no fields from browsing the schema', () => {
    const onSave = openProperties();
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
    const summary = screen.getByText('Import preview');
    const disclosure = summary.closest('details');
    expect(disclosure).not.toHaveAttribute('open');
    fireEvent.click(summary);
    expect(disclosure).toHaveAttribute('open');

    fireEvent.click(screen.getByRole('tab', { name: 'Basics' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Property' }));
    expect(screen.getByText('Import preview').closest('details')).not.toHaveAttribute('open');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ properties: [], binding: null }));
  });

  it('filters tables by name without importing fields when choosing a result', () => {
    stubPickerLayout();
    const onSave = openProperties();
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
    const table = screen.getByRole('button', { name: 'Table' });
    expect(table).toHaveTextContent('products · 3');
    expect(screen.queryByRole('combobox', { name: 'Search tables by name' })).not.toBeInTheDocument();
    fireEvent.keyDown(table, { key: 'ArrowDown' });
    const search = screen.getByRole('combobox', { name: 'Search tables by name' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'missing' } });
    expect(screen.getByRole('status')).toHaveTextContent('No tables match your search.');
    fireEvent.change(search, { target: { value: ' TEGOR ' } });
    expect(screen.queryByRole('option', { name: 'products · 3' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'categories · 1' }));
    expect(table).toHaveTextContent('categories · 1');
    expect(screen.getByRole('button', { name: /categories.*1 fields selected/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Basics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ properties: [], binding: null }));
  });

  it('starts a new relationship without a target and searches entity names', () => {
    stubPickerLayout();
    const onSave = vi.fn();
    const classes = [{ name: 'Category', displayName: '分类' }, { name: 'Order', displayName: '订单' }];
    render(<ClassDialog open error="" classes={classes} onSave={onSave} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), { target: { value: 'Product' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Relationship' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add relationship' }));
    const target = screen.getByRole('button', { name: 'To' });
    expect(target).toHaveTextContent('Select target entity');
    fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), { target: { value: 'hasCategory' } });
    fireEvent.click(target);
    const search = screen.getByRole('combobox', { name: 'Search by entity name' });
    fireEvent.change(search, { target: { value: '分类' } });
    expect(screen.queryByRole('option', { name: '订单 · Order' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: '分类 · Category' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      relationships: [expect.objectContaining({ name: 'hasCategory', to: 'Category' })],
    }));
  });

  it('selects all table fields and imports them when saving from another tab', () => {
    const onSave = openProperties();
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
    fireEvent.click(screen.getByRole('button', { name: /products.*3/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: /0 \/ 3 fields selected/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 0 fields as properties' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByRole('button', { name: /3 \/ 3 fields selected/ })).toBeInTheDocument();
    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeChecked();
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Basics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      binding: expect.objectContaining({
        mappings: [
          { property: 'productId', column: 'product_id' },
          { property: 'productName', column: 'product_name' },
          { property: 'country', column: 'country' },
        ],
      }),
    }));
  });

  it('clears pending table imports while keeping manually entered properties', () => {
    const onSave = openProperties();
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    fireEvent.change(screen.getByLabelText(/^ID/), { target: { value: 'remark' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
    fireEvent.click(screen.getByRole('button', { name: /products.*3/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Function' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      properties: [expect.objectContaining({ name: 'remark' })],
      binding: null,
    }));
  });
});
