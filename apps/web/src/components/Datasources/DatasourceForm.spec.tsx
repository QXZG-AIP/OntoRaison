import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DatasourceForm from './DatasourceForm';

const update = vi.fn();
const create = vi.fn();

vi.mock('~/data-provider', () => ({
  useCreateDatasourceMutation: () => ({ mutate: create, isLoading: false }),
  useTestDatasourceMutation: () => ({ mutate: vi.fn(), isLoading: false }),
  useUpdateDatasourceMutation: () => ({ mutate: update, isLoading: false }),
}));

vi.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

vi.mock('@librechat/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useToastContext: () => ({ showToast: vi.fn() }) };
});

describe('DatasourceForm MongoDB fields', () => {
  it('submits replicaSet and tls for a structured MongoDB connection', () => {
    render(
      <DatasourceForm
        initial={{
          id: 'data-source-001',
          name: 'mongo',
          dbtype: 'mongodb',
          connection: {
            host: 'db',
            port: '27017',
            database: 'app',
            authSource: 'admin',
          },
        }}
        onBack={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('com_ui_datasource_replica_set'), {
      target: { value: 'rs0' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'com_ui_datasource_tls' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_save' }));

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'data-source-001',
        dbtype: 'mongodb',
        connection: expect.objectContaining({
          replicaSet: 'rs0',
          tls: true,
          authSource: 'admin',
        }),
      }),
      expect.anything(),
    );
  });
});
