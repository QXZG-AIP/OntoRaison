import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import AnalysisList from './AnalysisList';
import en from '~/locales/en/translation.json';

const { getMock, rerunMock, deleteMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  rerunMock: vi.fn<() => Promise<unknown>>(),
  deleteMock: vi.fn(),
}));

vi.mock('~/data-provider', () => ({
  useGetOntologyAnalysesQuery: (_id: string | null, enabled: boolean) => ({
    isLoading: enabled ? getMock().isLoading : false,
    isError: enabled ? getMock().isError : false,
    data: getMock().data,
  }),
  useRerunAnalysisMutation: () => ({
    isLoading: false,
    mutate: (_vars: unknown, opts: { onSuccess: (d: unknown) => void; onError: () => void }) => {
      rerunMock().then(opts.onSuccess, opts.onError);
    },
  }),
  useDeleteAnalysisMutation: () => ({
    isLoading: false,
    mutate: deleteMock,
  }),
}));

vi.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: Record<string, unknown>) => (
    <button type="button" {...props}>{children as React.ReactNode}</button>
  ),
  useToastContext: () => ({ showToast: vi.fn() }),
}));

function renderList() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <AnalysisList ontologyId="ont_1" active />
    </QueryClientProvider>,
  );
}

const archived = {
  analyses: [
    {
      id: 'an_1',
      ontologyId: 'ont_1',
      title: '渠道月报',
      question: '哪个渠道没达标',
      ontologyVersionNumber: 3,
      bindingId: null,
      datasourceName: 'ecom',
      statementCount: 1,
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  ],
};

const rerunDelta = {
  current: { statements: [{ sql: 'SELECT 1', rowCount: 5, columns: ['gmv'], sample: [{ gmv: 99 }] }] },
  previous: { statements: [{ sql: 'SELECT 1', rowCount: 5, columns: ['gmv'], sample: [{ gmv: 120 }] }] },
  delta: [
    { index: 0, rowCountDelta: 0, changedCells: ['row 1 gmv: 120 -> 99'] },
  ],
};

describe('AnalysisList rerun', () => {
  beforeEach(() => {
    getMock.mockReset();
    rerunMock.mockReset();
    getMock.mockReturnValue({ isLoading: false, isError: false, data: archived });
  });

  it('shows the archive inventory with version and statement count', () => {
    renderList();
    expect(screen.getByText('渠道月报')).toBeInTheDocument();
    // The header joins version, statements and a `·` separator into one span.
    const meta = screen.getByText(/ontology v3 · 1 SQL/);
    expect(meta).toBeInTheDocument();
  });

  it('renders per-cell deltas after a re-run with differences', async () => {
    rerunMock.mockResolvedValue(rerunDelta);
    renderList();

    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_analyses_rerun }));
    await waitFor(() => expect(screen.getByRole('region')).toBeInTheDocument());

    expect(screen.getByText(en.com_ui_ontology_analyses_rerun_title.replace('{{title}}', '渠道月报'))).toBeInTheDocument();
    expect(screen.getByText('row 1 gmv: 120 -> 99')).toBeInTheDocument();
    // The archive itself stays listed — a re-run never replaces it.
    expect(screen.getByText('渠道月报')).toBeInTheDocument();
  });

  it('says "unchanged" when the delta is empty', async () => {
    rerunMock.mockResolvedValue({
      current: rerunDelta.current,
      previous: rerunDelta.current,
      delta: [],
      comparisonComplete: true,
      ontologyVersionChanged: false,
    });
    renderList();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_analyses_rerun }));

    expect(await screen.findByText(en.com_ui_ontology_analyses_rerun_unchanged)).toBeInTheDocument();
  });

  it('warns when the archive comparison scope is truncated even though delta is empty', async () => {
    rerunMock.mockResolvedValue({
      current: rerunDelta.current,
      previous: rerunDelta.current,
      delta: [],
      comparisonComplete: false,
      ontologyVersionChanged: false,
    });
    renderList();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_analyses_rerun }));

    expect(
      await screen.findByText(en.com_ui_ontology_analyses_rerun_incomplete),
    ).toBeInTheDocument();
    // The plain "identical" wording must not appear in this state.
    expect(screen.queryByText(en.com_ui_ontology_analyses_rerun_unchanged)).not.toBeInTheDocument();
  });

  it('renders column-set changes from a re-run', async () => {
    rerunMock.mockResolvedValue({
      current: rerunDelta.current,
      previous: rerunDelta.current,
      delta: [{ index: 0, rowCountDelta: 0, changedCells: [], columnChanges: ['+ note'] }],
      comparisonComplete: true,
      ontologyVersionChanged: false,
    });
    renderList();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_analyses_rerun }));

    expect(await screen.findByText('+ note')).toBeInTheDocument();
  });

  it('warns when the ontology head moved past the archived version', async () => {
    rerunMock.mockResolvedValue({
      current: rerunDelta.current,
      previous: rerunDelta.current,
      delta: [],
      comparisonComplete: true,
      ontologyVersionChanged: true,
    });
    renderList();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_analyses_rerun }));

    expect(
      await screen.findByText(en.com_ui_ontology_analyses_rerun_version_changed),
    ).toBeInTheDocument();
  });
});