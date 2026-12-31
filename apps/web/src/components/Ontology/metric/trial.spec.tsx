import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '~/api/client';
import en from '~/locales/en/translation.json';
import type { OntologyDataProperty } from '../model';
import { MetricTrialRun, type MetricTrialTable } from './trial';

const tables: Record<string, MetricTrialTable> = {
  Inventory: { datasourceId: 'stock-db', table: 'entries', source: 'stock.tables.entries', primaryKeys: ['id'], mappings: { stock: 'stock' } },
  Sale: { datasourceId: 'sales-db', table: 'entries', source: 'sales.tables.entries', primaryKeys: ['sale_id'], mappings: { id: 'sale_id', amount: 'revenue' } },
};
const properties = [
  { owner: 'Inventory', name: 'stock', datatype: 'number' },
  { owner: 'Sale', name: 'id', datatype: 'integer' },
  { owner: 'Sale', name: 'notMapped', datatype: 'number' },
  { owner: 'Sale', name: 'amount', datatype: 'number' },
] as OntologyDataProperty[];

afterEach(() => vi.restoreAllMocks());

it('uses the active fact class for the destination and skips unrelated and unmapped measures and primary keys', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { rows: [{ sum: 900 }] } });
  const view = render(<MetricTrialRun
    metric={{ name: 'metric', facts: ['Inventory'], dimensions: [] }}
    properties={properties}
    tables={tables}
  />);
  view.rerender(<MetricTrialRun
    metric={{ name: 'metric', facts: ['Sale', 'Inventory'], dimensions: [] }}
    properties={properties}
    tables={tables}
  />);
  fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_metric_trial_action }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/datasources/sales-db/query', {
    sql: expect.stringContaining('SUM("revenue")'),
    limit: 20,
  }));
  expect(post).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('900')).toBeVisible();
});

it('groups the trial SQL by time dimensions', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { rows: [{ sum: 5 }] } });
  render(<MetricTrialRun
    metric={{ name: 'metric', facts: ['Sale'], dimensions: [], timeDimensions: ['Sale.soldAt'] }}
    properties={[...properties, { owner: 'Sale', name: 'soldAt', datatype: 'date' } as OntologyDataProperty]}
    tables={{ ...tables, Sale: { ...tables.Sale, mappings: { ...tables.Sale.mappings, soldAt: 'sold_at' } } }}
  />);
  fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_metric_trial_action }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/datasources/sales-db/query', {
    sql: expect.stringContaining('GROUP BY "sold_at"'),
    limit: 20,
  }));
});

it('does not substitute another fact source when the first bound fact has no registered connection', () => {
  const post = vi.spyOn(api, 'post');
  render(<MetricTrialRun
    metric={{ name: 'metric', facts: ['Sale', 'Inventory'], dimensions: [] }}
    properties={properties}
    tables={{ ...tables, Sale: { ...tables.Sale, datasourceId: null } }}
  />);
  expect(screen.getByText(en.com_ui_ontology_metric_trial_no_binding)).toBeVisible();
  expect(screen.queryByRole('button', { name: en.com_ui_ontology_metric_trial_action })).toBeNull();
  expect(post).not.toHaveBeenCalled();
});
