import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ClassDialog from './ClassDialog';

const columnsMutate = vi.hoisted(() => vi.fn());

vi.mock('~/data-provider', () => ({
  useGetDatasourcesQuery: () => ({
    data: { datasources: [{ id: 'mongo', name: 'Mongo', dbtype: 'mongodb' }] },
  }),
  useDatasourceSchemaMutation: () => ({
    mutate: (_id: string, options: { onSuccess: (data: unknown) => void }) =>
      options.onSuccess({
        tables: [
          { name: 'orders', columns: [] },
          { name: 'customers', columns: [] },
        ],
      }),
  }),
  useDatasourceColumnsMutation: () => ({ mutate: columnsMutate }),
}));

type ColumnRequest = {
  args: { id: string; table: string };
  options: {
    onSuccess: (data: unknown) => void;
    onError: (error: unknown) => void;
  };
};

function stubPickerLayout() {
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
}

function openProperties() {
  render(<ClassDialog open error="" classes={[]} onSave={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'ID' }), {
    target: { value: 'Order' },
  });
  fireEvent.click(screen.getByRole('tab', { name: 'Property' }));
  fireEvent.click(screen.getByRole('button', { name: 'Read table schema' }));
}

afterEach(() => {
  columnsMutate.mockReset();
  vi.unstubAllGlobals();
});

describe('ClassDialog MongoDB lazy columns', () => {
  it('loads columns only for the selected collection', async () => {
    columnsMutate.mockImplementation((_args: ColumnRequest['args'], options: ColumnRequest['options']) => {
      act(() => options.onSuccess({ columns: [{ name: '_id', type: 'string', primary: true }] }));
    });

    openProperties();

    await waitFor(() => {
      expect(columnsMutate).toHaveBeenCalledWith(
        { id: 'mongo', table: 'orders' },
        expect.anything(),
      );
    });
    expect(columnsMutate.mock.calls.map(([request]) => request.table)).toEqual(['orders']);
    expect(await screen.findByText(/1 \/ 1 fields selected/)).toBeInTheDocument();
  });

  it('keeps the collection list and shows an error when columns fail', async () => {
    columnsMutate.mockImplementation((_args: ColumnRequest['args'], options: ColumnRequest['options']) => {
      act(() => options.onError(new Error('boom')));
    });

    openProperties();

    expect(await screen.findByText('Could not read the datasource schema.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Table' })).toHaveTextContent('orders · 0');
  });

  it('ignores a stale columns response after switching collections', async () => {
    stubPickerLayout();
    const calls: ColumnRequest[] = [];
    columnsMutate.mockImplementation((args: ColumnRequest['args'], options: ColumnRequest['options']) => {
      calls.push({ args, options });
    });

    openProperties();

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.args.table).toBe('orders');

    const table = screen.getByRole('button', { name: 'Table' });
    fireEvent.keyDown(table, { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'customers · 0' }));

    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.args.table).toBe('customers');

    act(() => {
      calls[1]?.options.onSuccess({
        columns: [{ name: 'customer_id', type: 'string', primary: true }],
      });
    });
    act(() => {
      calls[0]?.options.onSuccess({
        columns: [{ name: 'order_id', type: 'string', primary: true }],
      });
    });

    const fields = await screen.findByRole('button', { name: /customers.*1 \/ 1 fields selected/ });
    fireEvent.click(fields);
    expect(await screen.findByText('customer_id')).toBeInTheDocument();
    expect(screen.queryByText('order_id')).not.toBeInTheDocument();
  });
});
