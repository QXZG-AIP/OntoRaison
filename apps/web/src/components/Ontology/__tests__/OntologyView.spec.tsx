import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '~/api/client';
import en from '~/locales/en/translation.json';
import OntologyView from '../OntologyView';

function emptyStateRoot(heading: HTMLElement): HTMLElement {
  const root = heading.closest('.max-w-md');
  if (!root) {
    throw new Error('ontology empty state root not found');
  }
  return root as HTMLElement;
}

function renderRoute(initialEntry: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/ontology" element={<OntologyView />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('OntologyView', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [] } };
      if (path === '/datasources') return { data: { datasources: [] } };
      if (/^\/ontologies\/[^/]+\/confirmations$/.test(path))
        return { data: { confirmations: [], summary: { total: 0, confirmed: 0, pending: 0, byAnchor: [] } } };
      throw new Error(`Unexpected request to ${path}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders the shared OntologyEditor without auth chrome', async () => {
    renderRoute('/ontology');
    expect(await screen.findByText(en.com_ui_ontology_empty_title)).toBeVisible();
    expect(screen.queryByRole('button', { name: /log out|sign out/i })).not.toBeInTheDocument();
  });

  it('opens with an onboarding empty state and no binding error banner', async () => {
    renderRoute('/ontology');
    const heading = await screen.findByRole('heading', { name: en.com_ui_ontology_empty_title });
    expect(heading).toBeVisible();
    const emptyState = within(emptyStateRoot(heading));
    expect(emptyState.getByText(en.com_ui_ontology_empty_body)).toBeVisible();
    expect(emptyState.getByText(en.com_ui_ontology_empty_step1_title)).toBeVisible();
    expect(emptyState.getByText(en.com_ui_ontology_empty_step2_title)).toBeVisible();
    expect(emptyState.getByText(en.com_ui_ontology_empty_step3_title)).toBeVisible();
    expect(emptyState.getByRole('button', { name: en.com_ui_ontology_case_guide })).toBeVisible();
    expect(emptyState.getByRole('button', { name: en.com_ui_ontology_new_document })).toBeVisible();
    expect(emptyState.getByRole('button', { name: en.com_ui_ontology_import_file })).toBeVisible();
    expect(screen.queryByText(en.com_ui_ontology_binding_missing)).not.toBeInTheDocument();
    expect(screen.queryByText(en.com_ui_ontology_products_mode)).not.toBeInTheDocument();
  });

  it('switches the right pane without replacing or collapsing the sidebar', async () => {
    renderRoute('/ontology');
    await screen.findByText(en.com_ui_ontology_empty_title);
    const sidebar = within(screen.getByRole('complementary'));
    const ontologyTab = sidebar.getByRole('tab', { name: en.com_ui_ontology_tab_ontology });
    const datasourcesTab = sidebar.getByRole('tab', { name: en.com_nav_setting_datasources });
    const search = sidebar.getByRole('searchbox');
    const collapse = sidebar.getByRole('button', { name: en.com_ui_collapse });
    fireEvent.change(search, { target: { value: 'asset' } });

    fireEvent.click(datasourcesTab);
    const panel = screen.getByRole('tabpanel', { name: en.com_nav_setting_datasources });
    expect(await within(panel).findByRole('heading', { name: en.com_ui_datasource_list_title })).toBeVisible();
    expect(screen.queryByText(en.com_ui_ontology_empty_title)).not.toBeInTheDocument();
    expect(sidebar.getByRole('searchbox')).toBe(search);
    expect(search).toHaveValue('asset');
    expect(collapse).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(ontologyTab);
    expect(screen.getByText(en.com_ui_ontology_empty_title)).toBeVisible();
    expect(sidebar.getByRole('searchbox')).toBe(search);

    fireEvent.click(collapse);
    fireEvent.click(datasourcesTab);
    expect(sidebar.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(sidebar.getByRole('button', { name: en.com_ui_expand })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the sidebar open when loading the data source tab directly', async () => {
    renderRoute('/ontology?tab=datasources');
    expect(await screen.findByRole('heading', { name: en.com_ui_datasource_list_title })).toBeVisible();
    expect(within(screen.getByRole('complementary')).getByRole('searchbox')).toBeVisible();
  });
  it('keeps the analysis tab active after navigation through the editor shell', async () => {
    renderRoute('/ontology');
    await screen.findByText(en.com_ui_ontology_empty_title);
    const tab = screen.getByRole('tab', { name: en.com_ui_ontology_tab_analyses });
    fireEvent.click(tab);
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: en.com_ui_ontology_tab_analyses })).toBeVisible();
    expect(screen.queryByText(en.com_ui_ontology_empty_title)).not.toBeInTheDocument();
  });

  it('sends the generated binding with the ontology when confirming a reverse draft', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === '/ontologies') return { data: { ontologies: [] } };
      if (url === '/datasources') return { data: { datasources: [{ id: 'source', name: 'orders', dbtype: 'sqlite' }] } };
      throw new Error(`Unexpected request to ${url}`);
    });
    const draft = {
      ontology: { content: 'ontology: orders', suggestedName: 'Orders' },
      binding: { content: 'binding: orders', datasourceAlias: 'orders' },
      coverage: { tables: 1, matched: 1, unmatchedTables: [], ambiguousClasses: [] },
      warnings: ['Confirm the primary key'],
    };
    const post = vi.spyOn(api, 'post').mockImplementation(async (url) => url === '/ontologies/generate/draft'
      ? { data: { draft } } : { data: { ontology: { id: 'orders' } } });
    renderRoute('/ontology');
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_reverse_action }));
    const picker = await screen.findByLabelText(en.com_ui_ontology_reverse_pick);
    await within(picker).findByRole('option', { name: 'orders (sqlite)' });
    fireEvent.change(picker, { target: { value: 'source' } });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_reverse_generate }));
    expect(await screen.findByText(draft.warnings[0])).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_reverse_confirm }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/ontologies', expect.objectContaining({
      content: draft.ontology.content,
      bindingContent: draft.binding.content,
    })));
  });

});
