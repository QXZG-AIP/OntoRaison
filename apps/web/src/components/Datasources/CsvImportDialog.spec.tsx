import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import CsvImportDialog from './CsvImportDialog';

const { postMock } = vi.hoisted(() => ({ postMock: vi.fn() }));

vi.mock('~/api/client', () => ({
  api: { post: postMock },
}));

vi.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) => (
    <button type="button" {...props}>{children as React.ReactNode}</button>
  ),
  useToastContext: () => ({ showToast: vi.fn() }),
}));

function renderDialog() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CsvImportDialog onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

/** Drives the dialog's real upload path through a fake File picked by the input. */
function pickFile(name: string) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['id,name\n1,a\n'], name, { type: 'text/csv' });
  // jsdom allows setting files via DataTransfer shim.
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

describe('CsvImportDialog', () => {
  beforeEach(() => {
    postMock.mockReset();
  });

  it('explains the flow and starts from a file picker', () => {
    renderDialog();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/csv/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /choose a file|选择文件/i })).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('reports the row and column counts after a successful import', async () => {
    postMock.mockResolvedValue({
      data: {
        datasource: { id: 'data-source-9', name: '销售明细' },
        table: '销售明细',
        rowCount: 120,
        columnCount: 6,
        skippedRows: 2,
      },
    });
    renderDialog();
    pickFile('销售明细.csv');

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock.mock.calls[0][0]).toBe('/datasources/import');
    // File name rides the x-file-name header.
    const headers = postMock.mock.calls[0][2]?.headers as Record<string, string>;
    expect(headers['x-file-name']).toBe(encodeURIComponent('销售明细.csv'));

    expect(await screen.findByText(/120/)).toBeInTheDocument();
    expect(screen.getByText(/skipped|跳过/i)).toBeInTheDocument();
  });

  it('surfaces the API error message verbatim', async () => {
    postMock.mockRejectedValue({
      response: { data: { error: 'Only .csv / .txt files are supported', code: 'CSV_UNSUPPORTED_EXTENSION' } },
    });
    renderDialog();
    pickFile('sheet.xlsx');

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alert')).toHaveTextContent('Only .csv / .txt files are supported');
  });
});