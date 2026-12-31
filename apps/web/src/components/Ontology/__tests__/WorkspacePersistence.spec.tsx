import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@librechat/client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '~/locales/en/translation.json';
import { api } from '~/api/client';
import { QueryKeys } from '~/shims/data-provider';
import { parseOntology } from '../model';
import { migrateTimeDimensions } from '../metric';
import type { GraphSelection } from '../Inspector';
import { parseBinding } from '../binding/model';
import Workspace from '../Workspace';
import { readDraft } from '../draftStore';
import {
  loadWorkspaceView,
  saveSidebarCollapsed,
  saveWorkspaceView,
} from '../workspaceViewStore';

const graphSources = vi.hoisted(() => [] as string[]);

vi.mock('../Graph', () => ({
  __esModule: true,
  default: ({ onChange, onSelectionChange, source }: {
    onChange: (next: string) => void; onSelectionChange: (selection: GraphSelection) => void; source: string;
  }) => {
    graphSources.push(source);
    return (
      <>
        <div data-testid="graph-source">{source}</div>
        <button type="button" onClick={() => onSelectionChange({ kind: 'class', value: parseOntology(source).classes[0] })}>
          inspect-class
        </button>
        <button type="button" onClick={() => onChange(`${source}# local\n`)}>
          mock-graph-edit
        </button>
      </>
    );
  },
}));
vi.mock('../Editor', () => ({
  __esModule: true,
  default: ({ value, onChange }: { value: string; onChange: (next: string) => void }) => (
    <textarea aria-label="yaml" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock('@monaco-editor/react', () => ({
  DiffEditor: ({ original, modified }: { original: string; modified: string }) => (
    <div data-testid="diff">{`${original}||${modified}`}</div>
  ),
}));

type TestProduct = {
  id: string;
  name: string;
  code: string;
  entityNames: string[];
  createdAt: string;
  updatedAt: string;
};

function createDeferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

const id = 'o1';
const content = 'ontology: test\ndisplayName: Test\nversion: 1.0.0\nclasses:\n  Thing:\n    displayName: Thing\n    description: Test\n';
const product: TestProduct = {
  id: 'p1',
  name: 'P1',
  code: 'P1',
  entityNames: ['Thing'],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
const detail = {
  id,
  slug: 'test',
  displayName: 'Test',
  ontologyKey: 'test',
  version: '1.0.0',
  description: '',
  content,
  contentBytes: content.length,
  revision: 1,
  appliedVersionNumber: null,
  stats: { classCount: 1, relationshipCount: 0 },
  source: 'manual' as const,
  products: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const twoContent =
  'ontology: two\nversion: 1.0.0\nclasses:\n  Other:\n    description: Two\n';
const legacyTimeDimensionContent =
  'ontology: test\nversion: 1.0.0\nclasses:\n  Order:\n    properties:\n      orderDate: { type: date }\nmetrics:\n  sales:\n    displayName: s\n    description: d\n    guidance: g\n    facts: [Order]\n    dimensions: [Order, Order.orderDate]\n';
const detailTwo = {
  ...detail,
  id: 'o2',
  slug: 'two',
  displayName: 'Two',
  ontologyKey: 'two',
  content: twoContent,
};

function SwitchHarness() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate('/ontology?ontology=o2')}>
        switch-ontology
      </button>
      <Workspace />
    </>
  );
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function SwitchHarnessBoth() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(`/ontology?ontology=o1`)}>
        open-one
      </button>
      <button type="button" onClick={() => navigate(`/ontology?ontology=o2`)}>
        open-two
      </button>
      <Workspace />
    </>
  );
}

function renderWorkspace(strict = false, withToast = false) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const workspace = (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/ontology?ontology=${id}`]}>
        <Workspace />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const tree = withToast ? <ToastProvider>{workspace}</ToastProvider> : workspace;
  const result = render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  return { ...result, queryClient };
}

async function openSaveDialog() {
  const button = await screen.findByRole('button', { name: en.com_ui_ontology_publish });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return within(await screen.findByRole('dialog', { name: en.com_ui_ontology_save_version }));
}

async function clickPublish(description?: string) {
  const dialog = await openSaveDialog();
  if (description) fireEvent.change(dialog.getByRole('textbox'), { target: { value: description } });
  fireEvent.click(dialog.getByRole('button', { name: en.com_ui_ontology_confirm_save }));
}

function seedDraft(over: Record<string, unknown> = {}) {
  localStorage.setItem(
    `ontology_draft:v1:${id}`,
    JSON.stringify({
      schema: 1,
      ontologyId: id,
      content: `${content}# cached\n`,
      products: [],
      savedContent: content,
      savedProducts: [],
      savedRevision: 1,
      binding: null,
      updatedAt: Date.now(),
      ...over,
    }),
  );
}

function mockApi(options?: {
  revision?: number;
  bindingRevision?: number;
  binding?: { id: string; revision: number; content: string } | null;
  bindings?: Array<{ id: string; revision: number; content: string }>;
  ontologyContent?: string;
  detailRevision?: () => number;
  headContent?: () => string;
  headBinding?: string;
  products?: TestProduct[];
  versions?: Array<{
    versionNumber: number;
    source: 'manual' | 'agent' | 'import';
    createdAt: string;
    changeDescription?: string;
    content?: string;
  }>;
}) {
  const revision = options?.revision ?? 1;
  const bindingRevision = options?.bindingRevision ?? 0;
  const binding = options?.binding ?? null;
  const bindingList = options?.bindings ?? (binding ? [binding] : []);
  const products = options?.products ?? detail.products;
  return vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/ontologies') {
      return { data: { ontologies: [{ ...detail, products }] } };
    }
    if (path === `/ontologies/${id}`) {
      const nextRevision = options?.detailRevision?.() ?? revision;
      return {
        data: {
          ontology: {
            ...detail,
            revision: nextRevision,
            content: options?.ontologyContent ?? content,
            products,
          },
        },
      };
    }
    if (path === `/ontologies/${id}/revision`) {
      return { data: { id, revision, bindingRevision } };
    }
    if (path === `/ontologies/${id}/bindings`) {
      return { data: { bindings: bindingList } };
    }
    if (path === `/ontologies/${id}/versions`) {
      const versions = (options?.versions ?? []).map((item) => ({
        ...item, yamlVersion: parseOntology(item.content ?? content).metadata.version,
      }));
      const latest = versions[0];
      return { data: { versions, head: latest || options?.headContent ? {
        content: options?.headContent?.() ?? latest?.content ?? content,
        yamlVersion: parseOntology(options?.headContent?.() ?? latest?.content ?? content).metadata.version,
        products, versionNumber: latest?.versionNumber ?? 1,
        bindingSnapshot: options?.headBinding ? { bindingKey: 'test.binding', content: options.headBinding } : null,
      } : null } };
    }
    const versionMatch = path.match(new RegExp(`^/ontologies/${id}/versions/(\\d+)$`));
    if (versionMatch) {
      const versionNumber = Number(versionMatch[1]);
      const item = (options?.versions ?? []).find((entry) => entry.versionNumber === versionNumber);
      if (item) {
        return {
          data: {
            version: {
              versionNumber: item.versionNumber,
              yamlVersion: parseOntology(item.content ?? content).metadata.version,
              source: item.source,
              createdAt: item.createdAt,
              content: item.content ?? content,
              products,
              bindingSnapshot: null,
            },
          },
        };
      }
    }
    if (path === '/datasources') {
      return { data: { datasources: [] } };
    }
    if (/^\/ontologies\/[^/]+\/confirmations$/.test(path)) {
      return { data: { confirmations: [], summary: { total: 0, confirmed: 0, pending: 0, byAnchor: [] } } };
    }
    throw new Error(`Unexpected request to ${path}`);
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Workspace draft persistence', () => {
  it('keeps an unchanged saved version clean even when its binding contains an obsolete mapping', async () => {
    const binding = 'binding: test.binding\nboundOntology: test\nboundOntologyVersion: 1.0.0\nclassBindings: { Removed: { source: db.tables.removed } }\n';
    mockApi({ headContent: () => content, headBinding: binding, binding: { id: 'b1', revision: 1, content: binding } });
    renderWorkspace();
    const versionLabel = await screen.findByRole('button', { name: en.com_ui_ontology_version_history });
    await waitFor(() => expect(versionLabel).toHaveTextContent('Current · 1.0.0'));
    expect(screen.getByRole('button', { name: en.com_ui_save })).toBeDisabled();
    expect(screen.queryByText(en.com_ui_ontology_unsaved)).not.toBeInTheDocument();
  });

  it('clears the pending state when the editor matches the active snapshot again', async () => {
    const baseline = content + '# imported separately\n';
    mockApi({ ontologyContent: baseline, headContent: () => content });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    const trigger = screen.getByRole('button', { name: en.com_ui_ontology_version_history });
    const save = screen.getByRole('button', { name: en.com_ui_save });
    await waitFor(() => expect(save).toBeEnabled());
    expect(trigger).toHaveTextContent(en.com_ui_ontology_version_current);
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_collapse }));
    fireEvent.click(screen.getByRole('tab', { name: en.com_ui_ontology_tab_ontology }));
    fireEvent.change(await screen.findByLabelText('yaml'), { target: { value: content } });
    expect(trigger).toHaveTextContent('Current · 1.0.0');
    expect(save).toBeDisabled();
    expect(screen.queryByText(en.com_ui_ontology_unsaved)).not.toBeInTheDocument();
  });

  it('keeps the YAML version on the first save', async () => {
    const initial = content.replace('1.0.0', '3.4.5');
    mockApi({ ontologyContent: initial });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {
      ontology: { ...detail, content: initial, version: '3.4.5', revision: 2 },
      version: { versionNumber: 1, yamlVersion: '3.4.5' }, binding: null,
    } });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    expect(screen.getByRole('button', { name: en.com_ui_ontology_version_history })).toHaveTextContent(en.com_ui_ontology_version_current);
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalled());
    const body = post.mock.calls[0][1] as { content: string };
    expect(parseOntology(body.content).metadata.version).toBe('3.4.5');
  });

  it('marks a typed YAML version as an edit until it is saved', async () => {
    mockApi({ headContent: () => content });
    const edited = content.replace('1.0.0', '0.9.0-preview.1');
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {
      ontology: { ...detail, content: edited, version: '0.9.0-preview.1', revision: 2 },
      version: { versionNumber: 2, yamlVersion: '0.9.0-preview.1' }, binding: null,
    } });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_collapse }));
    fireEvent.click(screen.getByRole('tab', { name: en.com_ui_ontology_tab_ontology }));
    fireEvent.change(await screen.findByLabelText('yaml'), { target: { value: edited } });
    expect(screen.getByRole('button', { name: en.com_ui_ontology_version_history })).toHaveTextContent(en.com_ui_ontology_version_current);
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalled());
    const body = post.mock.calls[0][1] as { content: string };
    expect(parseOntology(body.content).metadata.version).toBe('0.9.0-preview.1');
  });

  it('uses one visible Save, retains sidebar edits on close, and writes one version after confirmation', async () => {
    let head = content;
    mockApi({ headContent: () => head });
    const post = vi.spyOn(api, 'post').mockImplementation(async (_path, data) => {
      head = (data as { content: string }).content;
      return { data: { ontology: { ...detail, content: head, revision: 2 },
        version: { versionNumber: 2, content: head, products: [], bindingSnapshot: null }, binding: null } };
    });
    renderWorkspace();
    fireEvent.click(await screen.findByRole('button', { name: 'inspect-class' }));
    const save = screen.getByRole('button', { name: en.com_ui_save });
    const versionLabel = screen.getByRole('button', { name: en.com_ui_ontology_version_history });
    const currentSaved = en.com_ui_ontology_version_current_saved.replace('{{version}}', '1.0.0');
    expect(save).toBeDisabled();
    expect(versionLabel).toHaveTextContent(currentSaved);
    const field = screen.getByLabelText(en.com_ui_ontology_display_name);
    fireEvent.change(field, { target: { value: 'Equipment' } });
    expect(versionLabel).toHaveTextContent(en.com_ui_ontology_version_current);
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_unsaved);
    fireEvent.change(field, { target: { value: 'Thing' } });
    expect(save).toBeDisabled();
    expect(versionLabel).toHaveTextContent(currentSaved);
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_saved_state);
    fireEvent.change(field, { target: { value: 'Equipment' } });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_close }));
    expect(screen.queryByLabelText(en.com_ui_ontology_display_name)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'inspect-class' }));
    expect(screen.getByLabelText(en.com_ui_ontology_display_name)).toHaveValue('Equipment');
    const dialog = await openSaveDialog();
    fireEvent.click(dialog.getByRole('button', { name: en.com_ui_cancel }));
    expect(save).toBeEnabled();
    expect(post).not.toHaveBeenCalled();
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(parseOntology(head).classes[0].displayName).toBe('Equipment');
    await waitFor(() => expect(save).toBeDisabled());
    expect(versionLabel).toHaveTextContent(parseOntology(head).metadata.version);
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_saved_state);
  });

  it('includes the unfinished sidebar form when saving directly from the toolbar', async () => {
    mockApi({ headContent: () => content });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { ontology: detail, binding: null } });
    renderWorkspace();
    fireEvent.click(await screen.findByRole('button', { name: 'inspect-class' }));
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_property_section }));
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_class_add_property }));
    const field = screen.getByPlaceholderText(en.com_ui_ontology_internal_name);
    const save = screen.getByRole('button', { name: en.com_ui_save });
    fireEvent.change(field, { target: { value: '42' } });
    expect(save).toBeDisabled();
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_unsaved);
    fireEvent.change(field, { target: { value: 'sku' } });
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ content: expect.stringContaining('sku:') });
  });

  it('writes a local draft and never writes the server after the old autosave delay', async () => {
    mockApi();
    const put = vi.spyOn(api, 'put');
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    fireEvent.click(screen.getByRole('button', { name: 'mock-graph-edit' }));
    await waitFor(
      () => expect(localStorage.getItem(`ontology_draft:v1:${id}`)).toContain('# local'),
      { timeout: 2000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(put).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('restores a dirty cache silently when the remote is unchanged', async () => {
    seedDraft();
    mockApi();
    renderWorkspace();
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# cached'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('restores a dirty cache silently when the loaded baseline migrated its timeDimensions', async () => {
    const legacy = legacyTimeDimensionContent;
    const migrated = migrateTimeDimensions(legacy).source;
    seedDraft({
      content: `${migrated}# cached\n`,
      savedContent: migrated,
    });
    mockApi({ ontologyContent: legacy });
    renderWorkspace();
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# cached'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('migrates both cached draft and saved baseline when restoring a legacy timeDimensions cache', async () => {
    const legacy = legacyTimeDimensionContent;
    seedDraft({
      content: legacy.replace('description: d', 'description: cached'),
      savedContent: legacy,
    });
    mockApi({ ontologyContent: legacy });
    renderWorkspace(false, true);
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain(
        'timeDimensions: [ Order.orderDate ]',
      ),
    );
    const draftSource = screen.getByTestId('graph-source').textContent ?? '';
    expect(draftSource).toContain('description: cached');
    expect(draftSource).not.toContain('dimensions: [ Order, Order.orderDate ]');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const toastText = en.com_ui_ontology_time_dimensions_migrated.replace('{{count}}', '1');
    await waitFor(() => expect(screen.getAllByText(toastText)).toHaveLength(1));
  });

  it('keeps a clean legacy timeDimensions cache clean after migration', async () => {
    const legacy = legacyTimeDimensionContent;
    seedDraft({ content: legacy, savedContent: legacy });
    mockApi({
      ontologyContent: legacy,
      headContent: () => migrateTimeDimensions(legacy).source,
    });
    renderWorkspace(false, true);
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain(
        'timeDimensions: [ Order.orderDate ]',
      ),
    );
    const draftSource = screen.getByTestId('graph-source').textContent ?? '';
    expect(draftSource).not.toContain('dimensions: [ Order, Order.orderDate ]');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(en.com_ui_ontology_unsaved)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: en.com_ui_save })).toBeDisabled(),
    );
    await waitFor(() =>
      expect(localStorage.getItem(`ontology_draft:v1:${id}`)).toBeNull(),
    );
    const toastText = en.com_ui_ontology_time_dimensions_migrated.replace('{{count}}', '1');
    await waitFor(() => expect(screen.getAllByText(toastText)).toHaveLength(1));
  });

  it('opens a conflict when the remote changed and uses the remote side', async () => {
    seedDraft();
    mockApi({ revision: 2, ontologyContent: `${content}# remote\n` });
    renderWorkspace();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_remote }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# remote'),
    );
    expect(localStorage.getItem(`ontology_draft:v1:${id}`)).toBeNull();
  });

  it('opens the metric layer by default', async () => {
    mockApi();
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    expect(
      screen.getByRole('button', { name: en.com_ui_ontology_layer_metrics_hide }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('restores mode, layer and sidebar collapsed per ontology', async () => {
    saveWorkspaceView(id, {
      mode: 'products',
      textTab: 'ontology',
      graphLayer: 'product',
      activeProductId: 'p1',
      activeDomain: null,
      metricLayer: false,
    });
    saveSidebarCollapsed(true);
    mockApi({ products: [product] });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    expect(screen.getByRole('button', { name: en.com_ui_expand })).toBeInTheDocument();
    expect(loadWorkspaceView(id)).toMatchObject({ mode: 'products', activeProductId: 'p1' });
  });

  it('falls back to the full graph when selecting an individual outside the active view', async () => {
    const ontologyContent = `${content}  Other:
    displayName: Other
    description: Out of view
individuals:
  Outsider:
    type: Other
    displayName: Outsider
`;
    saveWorkspaceView(id, {
      mode: 'products',
      textTab: 'ontology',
      graphLayer: 'product',
      activeProductId: 'p1',
      activeDomain: null,
      metricLayer: false,
    });
    mockApi({ products: [product], ontologyContent });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });

    const classRow = await waitFor(() => {
      const row = document.querySelector('[data-entity-key="class:Other"]');
      expect(row).toBeTruthy();
      return row as HTMLElement;
    });
    fireEvent.click(
      within(classRow.closest('section') as HTMLElement).getByRole('button', {
        name: en.com_ui_expand,
      }),
    );
    fireEvent.click(
      await waitFor(() => {
        const row = document.querySelector('[data-entity-key="individual:Outsider"]');
        expect(row).toBeTruthy();
        return row as HTMLElement;
      }),
    );

    await waitFor(() =>
      expect(loadWorkspaceView(id)).toMatchObject({
        mode: 'graph',
        graphLayer: 'full',
        activeProductId: null,
      }),
    );
  });

  it('expands the canvas add actions inline in the toolbar', async () => {
    mockApi();
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });

    const toggle = screen.getByRole('button', { name: en.com_ui_ontology_canvas_add });
    fireEvent.click(toggle);

    const panel = await screen.findByRole('group', { name: en.com_ui_ontology_canvas_add });
    // Inline in the toolbar row, not an absolutely positioned overlay.
    expect(panel.className).not.toContain('absolute');
    expect(
      within(panel).getByRole('button', { name: en.com_ui_ontology_add_class }),
    ).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: en.com_ui_ontology_add_individual }),
    ).toBeInTheDocument();
    expect(within(panel).getAllByRole('button')).toHaveLength(4);

    fireEvent.click(toggle);
    expect(
      screen.queryByRole('group', { name: en.com_ui_ontology_canvas_add }),
    ).not.toBeInTheDocument();
  });

  it('keeps the canvas view controls enabled while reviewing a saved version', async () => {
    const note = 'First line\nSecond line\nThird line\nFourth line';
    mockApi({
      versions: [
        { versionNumber: 2, source: 'manual', createdAt: new Date().toISOString(), changeDescription: note, content: content.replace('1.0.0', '2.7.0-beta.1') },
      ],
    });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });

    const trigger = screen.getByRole('button', { name: en.com_ui_ontology_version_history });
    fireEvent.click(trigger);
    const history = within(await screen.findByRole('dialog', { name: en.com_ui_ontology_version_history }));
    const expand = history.getByRole('button', { name: en.com_ui_ontology_expand_note });
    fireEvent.click(expand);
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(expand.getAttribute('aria-controls')!)?.textContent).toBe(note);
    expect(trigger).not.toHaveTextContent('First line');
    fireEvent.click(history.getByRole('button', { name: /^2\.7\.0-beta\.1/ }));

    const viewing = await screen.findByText(
      en.com_ui_ontology_version_viewing.replace('{{version}}', '2.7.0-beta.1'),
    );
    expect(trigger).toHaveTextContent(/^2\.7\.0-beta\.1$/);
    const banner = viewing.closest('div');
    expect(banner?.className).toContain('absolute');
    expect(banner?.className).toContain('top-0');
    expect(screen.getByRole('button', { name: en.com_ui_ontology_auto_layout })).toBeEnabled();
    expect(screen.getByRole('button', { name: en.com_ui_ontology_fit_canvas })).toBeEnabled();
    expect(screen.getByRole('button', { name: en.com_ui_ontology_zoom_in })).toBeEnabled();
    expect(screen.getByRole('button', { name: en.com_ui_ontology_zoom_out })).toBeEnabled();
  });

  it('marks the latest saved version while editing and while viewing an older version', async () => {
    const createdAt = new Date().toISOString();
    const versions = [
      { versionNumber: 2, source: 'manual' as const, createdAt, content: content.replace('1.0.0', '1.4.0') },
      { versionNumber: 1, source: 'manual' as const, createdAt, content },
    ];
    mockApi({ versions });
    renderWorkspace();
    fireEvent.click(await screen.findByRole('button', { name: 'mock-graph-edit' }));
    const trigger = screen.getByRole('button', { name: en.com_ui_ontology_version_history });
    const openHistory = async () => {
      fireEvent.click(trigger);
      return within(await screen.findByRole('dialog', { name: en.com_ui_ontology_version_history }));
    };
    const editing = await openHistory();
    expect(editing.getByRole('button', { name: en.com_ui_ontology_version_current })).toHaveAttribute('aria-current', 'true');
    expect(editing.getByText(en.com_ui_ontology_version_active).closest('button'))
      .toBe(editing.getByRole('button', { name: /^1\.4\.0/ }));
    expect(editing.getByRole('button', { name: /^1\.4\.0/ })).toHaveTextContent(en.com_ui_ontology_version_source_manual);
    fireEvent.click(editing.getByRole('button', { name: /^1\.0\.0/ }));
    await waitFor(() => expect(trigger).toHaveTextContent(/^1\.0\.0$/));

    // A new version can be saved elsewhere while the historical view stays open.
    versions.unshift({ versionNumber: 3, source: 'manual', createdAt, content: content.replace('1.0.0', '1.4.0') });
    const reviewing = await openHistory();
    expect(reviewing.getByRole('button', { name: en.com_ui_ontology_version_current })).not.toHaveAttribute('aria-current');
    await waitFor(() => expect(reviewing.getAllByRole('button', { name: /^1\.4\.0/ })).toHaveLength(2));
    const latest = reviewing.getAllByRole('button', { name: /^1\.4\.0/ })[0];
    expect(reviewing.getByText(en.com_ui_ontology_version_active).closest('button')).toBe(latest);
    expect(reviewing.getByRole('button', { name: /^1\.0\.0/ })).toHaveAttribute('aria-current', 'true');
  });

  it('reopens the conflict dialog on publish 409 and retries once with the fresh revision', async () => {
    let detailReads = 0;
    mockApi({
      detailRevision: () => {
        detailReads += 1;
        return detailReads > 1 ? 2 : 1;
      },
    });
    const post = vi
      .spyOn(api, 'post')
      .mockRejectedValueOnce({
        response: { status: 409, data: { code: 'REVISION_CONFLICT' } },
      })
      .mockResolvedValueOnce({ data: { ontology: { ...detail, revision: 3 } } });
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    await clickPublish('Keep this note');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleDescription(en.com_ui_ontology_conflict_retry_hint);
    fireEvent.click(within(dialog).getByRole('button', { name: en.com_ui_ontology_conflict_overwrite_save }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toMatchObject({ expectedRevision: 2, changeDescription: 'Keep this note' });
  });

  it('shows a binding diff on a binding-only remote change with local binding edits', async () => {
    seedDraft({
      binding: {
        id: 'b1',
        revision: 1,
        content: 'binding: local\n',
        saved: 'binding: remote v1\n',
      },
    });
    mockApi({
      revision: 1,
      bindingRevision: 2,
      binding: { id: 'b1', revision: 2, content: 'binding: remote v2\n' },
    });
    renderWorkspace();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'binding.yaml' }));
    expect(screen.getByTestId('diff')).toHaveTextContent(/binding: remote v2\s*\|\|binding: local/);
  });

  it('keeps local content and rebases publish to the remote revision', async () => {
    seedDraft();
    mockApi({ revision: 2, ontologyContent: `${content}# remote\n` });
    const post = vi
      .spyOn(api, 'post')
      .mockResolvedValue({ data: { ontology: { ...detail, revision: 3 } } });
    renderWorkspace();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleDescription(en.com_ui_ontology_conflict_hint);
    fireEvent.click(within(dialog).getByRole('button', { name: en.com_ui_ontology_conflict_use_cache }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# cached'),
    );
    expect(post).not.toHaveBeenCalled();
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ expectedRevision: 2 });
  });

  it('keeps the cache when the editor unmounts during restore', async () => {
    seedDraft();
    const gate = createDeferred();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === `/ontologies/${id}/versions`) return { data: { versions: [], head: null } };
      if (path === `/ontologies/${id}/bindings`) {
        await gate.promise;
        return { data: { bindings: [] } };
      }
      if (path === `/ontologies/${id}/revision`) {
        return { data: { id, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      throw new Error(`Unexpected ${path}`);
    });
    const { unmount } = renderWorkspace();
    // 恢复期间画布保持关闭，用绑定的请求作为恢复已开始的信号。
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(`/ontologies/${id}/bindings`));
    unmount();
    gate.resolve();
    await Promise.resolve();
    expect(localStorage.getItem(`ontology_draft:v1:${id}`)).not.toBeNull();
  });

  it('caches invalid YAML locally and disables publish', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    // 源码入口合并到「本体」tab：先收起侧栏，再点已激活的「本体」切到源码。
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_collapse }));
    fireEvent.click(screen.getByRole('tab', { name: en.com_ui_ontology_tab_ontology }));
    const editor = await screen.findByLabelText('yaml');
    fireEvent.change(editor, { target: { value: 'ontology: [' } });
    await waitFor(() =>
      expect(localStorage.getItem(`ontology_draft:v1:${id}`)).toContain('ontology: ['),
    );
    const save = screen.getByRole('button', { name: en.com_ui_save });
    expect(save).toBeDisabled();
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_unsaved);
    expect(post).not.toHaveBeenCalled();
  });

  it('restores once under StrictMode without a dialog', async () => {
    seedDraft();
    mockApi();
    renderWorkspace(true);
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# cached'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores a pending restore when the user switches ontology', async () => {
    seedDraft();
    const gate = createDeferred();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail, detailTwo] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === '/ontologies/o2') return { data: { ontology: detailTwo } };
      if (path === `/ontologies/${id}/versions` || path === '/ontologies/o2/versions') {
        return { data: { versions: [], head: null } };
      }
      if (path === `/ontologies/${id}/bindings`) {
        await gate.promise;
        return { data: { bindings: [] } };
      }
      if (path === '/ontologies/o2/bindings') return { data: { bindings: [] } };
      if (path.endsWith('/revision')) {
        const ontologyId = path.split('/')[2];
        return { data: { id: ontologyId, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      throw new Error(`Unexpected ${path}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/ontology?ontology=${id}`]}>
          <SwitchHarness />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: 'switch-ontology' });
    fireEvent.click(screen.getByRole('button', { name: 'switch-ontology' }));
    gate.resolve();
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
  });

  it('keeps the canvas closed until the switched ontology content is loaded', async () => {
    const gate = createDeferred();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail, detailTwo] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === '/ontologies/o2') return { data: { ontology: detailTwo } };
      if (path === `/ontologies/${id}/versions` || path === '/ontologies/o2/versions') {
        return { data: { versions: [], head: null } };
      }
      if (path === `/ontologies/${id}/bindings`) return { data: { bindings: [] } };
      if (path === '/ontologies/o2/bindings') {
        await gate.promise;
        return { data: { bindings: [] } };
      }
      if (path.endsWith('/revision')) {
        const ontologyId = path.split('/')[2];
        return { data: { id: ontologyId, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      throw new Error(`Unexpected ${path}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/ontology?ontology=${id}`]}>
          <SwitchHarness />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: test'),
    );

    graphSources.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'switch-ontology' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ontologies/o2/bindings'));
    // 目标本体内容还没恢复时不能把清空后的 draft 交给画布，否则画布会先渲染 YAML 格式错误。
    expect(screen.queryByTestId('graph-source')).not.toBeInTheDocument();

    gate.resolve();
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
    // The canvas must never mount with the cleared draft while switching.
    expect(graphSources).not.toContain('');
    expect(graphSources.every((source) => parseOntology(source).error == null)).toBe(true);
  });

  it('honors an explicit ontology deep link even when the list has not caught up yet', async () => {
    localStorage.setItem('ontology_editor_selected_id', id);
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === '/ontologies/o2') return { data: { ontology: detailTwo } };
      if (path === `/ontologies/${id}/versions` || path === '/ontologies/o2/versions') {
        return { data: { versions: [], head: null } };
      }
      if (path === `/ontologies/${id}/bindings` || path === '/ontologies/o2/bindings') {
        return { data: { bindings: [] } };
      }
      if (path.endsWith('/revision')) {
        const ontologyId = path.split('/')[2];
        return { data: { id: ontologyId, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      if (/^\/ontologies\/[^/]+\/confirmations$/.test(path)) {
        return { data: { confirmations: [], summary: { total: 0, confirmed: 0, pending: 0, byAnchor: [] } } };
      }
      throw new Error(`Unexpected ${path}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/ontology?ontology=o2']}>
          <Workspace />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
    expect(screen.getByTestId('location').textContent).toBe('/ontology?ontology=o2');
    expect(localStorage.getItem('ontology_editor_selected_id')).toBe('o2');
  });

  function mockMissingDeepLink(getOntologies: () => Promise<Array<typeof detail | typeof detailTwo>>, available: () => boolean) {
    return vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: await getOntologies() } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === '/ontologies/o2') {
        if (!available()) {
          const error = Object.assign(new Error('Ontology not found.'), {
            response: { status: 404, data: { code: 'NOT_FOUND', message: 'Ontology not found.' } },
          });
          throw error;
        }
        return { data: { ontology: detailTwo } };
      }
      if (path === `/ontologies/${id}/versions` || path === '/ontologies/o2/versions') {
        return { data: { versions: [], head: null } };
      }
      if (path === `/ontologies/${id}/bindings` || path === '/ontologies/o2/bindings') {
        return { data: { bindings: [] } };
      }
      if (path.endsWith('/revision')) {
        const ontologyId = path.split('/')[2];
        return { data: { id: ontologyId, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      if (/^\/ontologies\/[^/]+\/confirmations$/.test(path)) {
        return { data: { confirmations: [], summary: { total: 0, confirmed: 0, pending: 0, byAnchor: [] } } };
      }
      throw new Error(`Unexpected ${path}`);
    });
  }

  function renderDeepLink(ontologyId: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/ontology?ontology=${ontologyId}`]}>
          <Workspace />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows an actionable error for a missing deep link and preserves the previous selection', async () => {
    localStorage.setItem('ontology_editor_selected_id', id);
    let available = false;
    mockMissingDeepLink(async () => [detail], () => available);
    renderDeepLink('o2');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(en.com_ui_ontology_open_failed_title);
    expect(alert).toHaveTextContent('o2');
    expect(within(alert).getByRole('button', { name: en.com_ui_retry })).toBeVisible();
    expect(screen.queryByTestId('graph-source')).not.toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('/ontology?ontology=o2');
    expect(localStorage.getItem('ontology_editor_selected_id')).toBe(id);

    available = true;
    fireEvent.click(within(alert).getByRole('button', { name: en.com_ui_retry }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
    expect(localStorage.getItem('ontology_editor_selected_id')).toBe('o2');
  });

  it('identifies a missing deep link instead of showing the empty workspace onboarding', async () => {
    localStorage.setItem('ontology_editor_selected_id', id);
    mockMissingDeepLink(async () => [], () => false);
    renderDeepLink('o2');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(en.com_ui_ontology_open_failed_title);
    expect(screen.queryByText(en.com_ui_ontology_empty_title)).not.toBeInTheDocument();
    expect(screen.getByTestId('location').textContent).toBe('/ontology?ontology=o2');
    expect(localStorage.getItem('ontology_editor_selected_id')).toBe(id);
  });

  it('recovers automatically when the requested ontology appears in a later list refresh', async () => {
    localStorage.setItem('ontology_editor_selected_id', id);
    let listReads = 0;
    let available = false;
    mockMissingDeepLink(async () => {
      listReads += 1;
      return listReads === 1 ? [detail] : [detail, detailTwo];
    }, () => available);
    renderDeepLink('o2');

    await screen.findByText(en.com_ui_ontology_open_failed_title);
    available = true;
    await waitFor(
      () => expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
      { timeout: 6000 },
    );
    expect(screen.getByTestId('location').textContent).toBe('/ontology?ontology=o2');
    expect(localStorage.getItem('ontology_editor_selected_id')).toBe('o2');
  });

  it('drops the cached draft when the user discards unsaved edits on a switch', async () => {
    seedDraft();
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail, detailTwo] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === '/ontologies/o2') return { data: { ontology: detailTwo } };
      if (path === `/ontologies/${id}/versions` || path === '/ontologies/o2/versions') {
        return { data: { versions: [], head: null } };
      }
      if (path === `/ontologies/${id}/bindings` || path === '/ontologies/o2/bindings') {
        return { data: { bindings: [] } };
      }
      if (path.endsWith('/revision')) {
        const ontologyId = path.split('/')[2];
        return { data: { id: ontologyId, revision: 1, bindingRevision: 0 } };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      throw new Error(`Unexpected ${path}`);
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/ontology?ontology=${id}`]}>
          <SwitchHarnessBoth />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('# cached'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'open-two' }));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: en.com_ui_confirm }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
    expect(readDraft(id)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'open-one' }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).not.toContain('# cached'),
    );
    expect(screen.getByTestId('graph-source').textContent).toContain('description: Test');

    fireEvent.click(screen.getByRole('button', { name: 'open-two' }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('ontology: two'),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reuses the conflict dialog for a binding save 409 and retries with the fresh revision', async () => {
    const bindingV1 =
      'binding: test.binding\nboundOntology: test\nboundOntologyVersion: 1.0.0\ndatasources: {}\nclassBindings: {}\nrelationshipBindings: {}\n';
    const bindingLocal = `${bindingV1}# local\n`;
    seedDraft({
      content,
      savedContent: content,
      binding: { id: 'b1', revision: 1, content: bindingLocal, saved: bindingV1 },
    });
    saveWorkspaceView(id, {
      mode: 'text',
      textTab: 'binding',
      graphLayer: 'full',
      activeProductId: null,
      activeDomain: null,
      metricLayer: false,
    });
    let bindingReads = 0;
    vi.spyOn(api, 'get').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontologies: [detail] } };
      if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
      if (path === `/ontologies/${id}/versions`) return { data: { versions: [], head: null } };
      if (path === `/ontologies/${id}/bindings`) {
        bindingReads += 1;
        const revision = bindingReads > 1 ? 2 : 1;
        return {
          data: {
            bindings: [
              {
                id: 'b1',
                revision,
                content: revision > 1 ? `${bindingV1}# remote\n` : bindingV1,
              },
            ],
          },
        };
      }
      if (path === `/ontologies/${id}/revision`) {
        return {
          data: { id, revision: 1, bindingRevision: bindingReads > 1 ? 2 : 1 },
        };
      }
      if (path === '/datasources') return { data: { datasources: [] } };
      throw new Error(`Unexpected ${path}`);
    });
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce({
      response: { status: 409, data: { code: 'REVISION_CONFLICT' } },
    });
    post.mockResolvedValueOnce({
      data: {
        ontology: detail,
        binding: {
          id: 'b1',
          ontologyId: id,
          bindingKey: 'test.binding',
          boundOntology: 'test',
          boundOntologyVersion: '1.0.0',
          description: '',
          revision: 3,
          content: bindingLocal,
        },
      },
    });
    renderWorkspace();
    const editor = await screen.findByLabelText('yaml');
    expect(editor).toHaveValue(bindingLocal);
    const save = await screen.findByRole('button', { name: en.com_ui_save });
    expect(within(save.parentElement!).getByRole('status')).toHaveTextContent(en.com_ui_ontology_unsaved);
    expect(save).toBeEnabled();
    fireEvent.click(save);
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_overwrite_save }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toMatchObject({ binding: { expectedRevision: 2 } });
  });

  it('refreshes the ontology cache when a publish conflict uses the remote side', async () => {
    let detailReads = 0;
    mockApi({
      detailRevision: () => {
        detailReads += 1;
        return detailReads > 1 ? 2 : 1;
      },
    });
    vi.spyOn(api, 'post').mockRejectedValueOnce({
      response: { status: 409, data: { code: 'REVISION_CONFLICT' } },
    });
    const { queryClient } = renderWorkspace();
    await screen.findByRole('button', { name: 'mock-graph-edit' });
    await clickPublish();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_remote }));
    await waitFor(() =>
      expect(queryClient.getQueryData([QueryKeys.ontology, id])).toMatchObject({
        ontology: { revision: 2 },
      }),
    );
  });

  it('saves an optional version description with a manual edit', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: detail, version: { versionNumber: 1 }, binding: null },
    });
    renderWorkspace();
    const dialog = await openSaveDialog();
    const input = dialog.getByRole('textbox', { name: en.com_ui_ontology_change_description });
    expect(input.tagName).toBe('TEXTAREA');
    fireEvent.change(input, { target: { value: '  Exclude refunds\nUse net sales  ' } });
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/ontologies/${id}/versions`, expect.objectContaining({
      source: 'manual', changeDescription: 'Exclude refunds\nUse net sales',
    })));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('discards a cancelled note and can confirm a new version with a blank note', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: detail, version: { versionNumber: 1 }, binding: null },
    });
    renderWorkspace();
    const dialog = await openSaveDialog();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Cancelled note' } });
    fireEvent.click(dialog.getByRole('button', { name: en.com_ui_cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    const reopened = await openSaveDialog();
    expect(reopened.getByRole('textbox')).toHaveValue('');
    fireEvent.click(reopened.getByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ source: 'manual' });
    expect((post.mock.calls[0][1] as { changeDescription?: string }).changeDescription).toBeUndefined();
  });

  it('keeps sibling bindings in the cache when choosing the remote version', async () => {
    seedDraft();
    const b1 = { id: 'b1', revision: 1, content: 'binding: remote\n' };
    const b2 = { id: 'b2', revision: 9, content: 'binding: other\n' };
    mockApi({ revision: 2, ontologyContent: `${content}# remote\n`, bindings: [b1, b2] });
    const { queryClient } = renderWorkspace();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_remote }));
    await waitFor(() => {
      const entries = queryClient.getQueriesData<{
        bindings: Array<{ id: string }>;
      }>([QueryKeys.ontologyBindings, id]);
      const ids = entries.flatMap(([, data]) => data?.bindings.map((item) => item.id) ?? []);
      expect(ids.sort()).toEqual(['b1', 'b2']);
    });
  });

  it('publishes the browser draft above the remote version and syncs the binding version', async () => {
    const localContent =
      'ontology: test\ndisplayName: Test\nversion: 0.1.3\nclasses:\n  Thing:\n    displayName: Thing\n    description: Test\n';
    const remoteContent = localContent.replace('0.1.3', '0.1.4');
    const localBinding = [
      'binding: test.binding',
      'boundOntology: test',
      'boundOntologyVersion: 0.1.3',
      'datasources: {}',
      'classBindings: {}',
      'relationshipBindings: {}',
      '',
    ].join('\n');
    const remoteBinding = localBinding.replace('0.1.3', '0.1.4');
    seedDraft({
      content: localContent,
      savedContent: localContent,
      savedRevision: 1,
      binding: { id: 'b1', revision: 1, content: localBinding, saved: remoteBinding },
    });
    mockApi({
      revision: 2,
      ontologyContent: remoteContent,
      bindingRevision: 2,
      binding: { id: 'b1', revision: 2, content: remoteBinding },
    });
    const post = vi.spyOn(api, 'post').mockImplementation(async (_path, payload) => {
      const body = payload as { content: string; binding: { content: string } };
      return {
        data: {
          ontology: { ...detail, revision: 3, content: body.content, products: [] },
          binding: {
            id: 'b1',
            ontologyId: id,
            revision: 3,
            content: body.binding.content,
          },
          version: { versionNumber: 1 },
        },
      };
    });
    renderWorkspace();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_conflict_use_cache }));
    await waitFor(() =>
      expect(screen.getByTestId('graph-source').textContent).toContain('version: 0.1.3'),
    );
    await clickPublish();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const body = post.mock.calls[0][1] as {
      content: string;
      binding: { content: string };
    };
    expect(parseOntology(body.content).metadata.version).toBe('0.1.5');
    expect(parseBinding(body.binding.content).metadata.boundOntologyVersion).toBe('0.1.5');
  });
});
