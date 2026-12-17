import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@librechat/client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TOntologyVersionDetail } from '@ontology/shared';
import en from '~/locales/en/translation.json';
import { aolApi, api } from '~/api/client';
import { OntologyRuntimeProvider } from '~/runtime';
import Workspace from '../Workspace';

vi.mock('../Graph', () => ({
  __esModule: true,
  default: () => <div data-testid="graph-source" />,
}));
vi.mock('../Editor', () => ({
  __esModule: true,
  default: ({ value, onChange }: { value: string; onChange: (next: string) => void }) => (
    <textarea aria-label="yaml" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock('@monaco-editor/react', () => ({
  DiffEditor: () => <div data-testid="diff" />,
}));

const id = 'o1';
const content = 'ontology: test\ndisplayName: Test\nversion: 1.0.0\nclasses:\n  Thing:\n    displayName: Thing\n    description: Test\n    properties:\n      id: { type: string }\n';
const importedSource = content.replace('ontology: test', 'ontology: qxzg.device').replace('displayName: Test', 'displayName: Device');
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

const emptyFacts = `ontology: test
displayName: Test
version: 1.0.0
classes:
  Thing:
    displayName: Thing
    description: Test
metrics:
  EmptyFacts:
    displayName: Empty
    description: none
    guidance: none
    facts: []
`;

const warningOnly = `ontology: test
displayName: Test
version: 1.0.0
classes:
  Thing:
    displayName: Thing
    description: Test
    properties:
      tags:
        type: array
`;

function renderWorkspace(existing = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[existing ? `/ontology?ontology=${id}` : '/ontology']}>
          <Workspace />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function renderApplyWorkspace() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <OntologyRuntimeProvider value={{ apiBaseUrl: '/api', aolApiBaseUrl: '/api/aol', showApply: true }}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <MemoryRouter initialEntries={[`/ontology?ontology=${id}`]}>
            <Workspace />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </OntologyRuntimeProvider>,
  );
}

function mockApi(existing = true, options: {
  head?: TOntologyVersionDetail;
  binding?: { id: string; revision: number; content: string };
} = {}) {
  const { head, binding } = options;
  return vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/ontologies') return { data: { ontologies: existing ? [detail] : [] } };
    if (path === `/ontologies/${id}`) return { data: { ontology: detail } };
    if (path === `/ontologies/${id}/revision`) return { data: { id, revision: 1, bindingRevision: 0 } };
    if (path === `/ontologies/${id}/bindings`) return { data: { bindings: binding ? [binding] : [] } };
    if (path === `/ontologies/${id}/versions`) return { data: { versions: head ? [head] : [], head: head ?? null } };
    if (path === '/datasources') return { data: { datasources: [] } };
    if (/^\/ontologies\/[^/]+\/confirmations$/.test(path))
      return { data: { confirmations: [], summary: { total: 0, confirmed: 0, pending: 0, byAnchor: [] } } };
    throw new Error(`Unexpected request to ${path}`);
  });
}

async function openYamlEditor() {
  await screen.findByTestId('graph-source');
  // 源码入口合并到「本体」tab：先收起侧栏，再点已激活的「本体」切到源码。
  fireEvent.click(screen.getByRole('button', { name: en.com_ui_collapse }));
  fireEvent.click(screen.getByRole('tab', { name: en.com_ui_ontology_tab_ontology }));
  return screen.findByLabelText('yaml');
}

function bundleFile({ source = content, invalid = false, ontologyKey = 'test' }: { source?: string; invalid?: boolean; ontologyKey?: string } = {}) {
  const version = source.match(/^version: ([^\n]+)/m)?.[1];
  const binding = `boundOntology: ${ontologyKey}
boundOntologyVersion: ${version}
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      things:
        keys: { primary: [id] }
        columns:
          id: { type: string }
`;
  const validMappings = 'classBindings:\n  Thing:\n    source: db.tables.things\n    mappings: { id: id }\n';
  const bytes = Uint8Array.from(zipSync({
    'test.aol.yaml': strToU8(source),
    'valid.aol.binding.yaml': strToU8(`binding: test.valid\n${binding}${validMappings}`),
    'second.aol.binding.yaml': strToU8(`binding: test.second\n${binding}${invalid
      ? validMappings.replace('Thing:', 'Missing:') : validMappings}`),
  }));
  return Object.assign(new File([bytes], 'test.zip'), { arrayBuffer: async () => bytes.buffer });
}

function selectFile(file: File) {
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Workspace local validator gates', () => {
  it('names the binding target and selected ontology and explains how to retry', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    const patch = vi.spyOn(api, 'patch');
    renderWorkspace();
    await screen.findByTestId('graph-source', {}, { timeout: 5_000 });
    const name = 'qxzg.device.mysql.aol.binding.yaml';
    const source = 'binding: qxzg.device.mysql\nboundOntology: qxzg.device\nboundOntologyVersion: 0.1.1\ndatasources: {}\nclassBindings: {}\n';
    selectFile(Object.assign(new File([source], name), { text: async () => source }));
    const dialog = await screen.findByRole('dialog', { name: 'Binding import failed' });
    expect(dialog).toHaveTextContent(/qxzg\.device\.mysql\.aol\.binding\.yaml.*“qxzg\.device”.*“test”/);
    expect(dialog).toHaveTextContent(/Select “qxzg\.device”/);
    expect(dialog).toHaveTextContent(/Nothing was written/);
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const choose = vi.spyOn(input, 'click');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose another file' }));
    expect(choose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing was written/)).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('shows malformed binding.yaml in the import dialog with a repair instruction', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    const source = 'binding: [';
    selectFile(Object.assign(new File([source], 'binding.yaml'), { text: async () => source }));
    const dialog = await screen.findByRole('dialog', { name: 'Binding import failed' });
    expect(dialog).toHaveTextContent(/binding\.yaml/);
    expect(dialog).toHaveTextContent(/Fix the YAML/);
    expect(post).not.toHaveBeenCalled();
  });

  it('opens the shared failure dialog for malformed ontology YAML', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source', {}, { timeout: 5_000 });
    const source = 'ontology: [';
    selectFile(Object.assign(new File([source], 'aol.yaml'), { text: async () => source }));
    const dialog = await screen.findByRole('dialog', { name: 'Ontology import failed' });
    expect(dialog).toHaveTextContent('aol.yaml');
    expect(dialog).toHaveTextContent('Nothing was written.');
    expect(within(dialog).getByRole('button', { name: 'Choose another file' })).toBeInTheDocument();
    expect(screen.queryByText('Nothing was written.', { selector: 'section p' })).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('shows Chinese repair guidance and folds additional binding diagnostics', async () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN');
    mockApi();
    renderWorkspace();
    await screen.findByTestId('graph-source');
    const source = 'binding: test.binding\nboundOntology: test\n';
    selectFile(Object.assign(new File([source], 'binding.yaml'), { text: async () => source }));
    const dialog = await screen.findByRole('dialog', { name: '绑定导入失败' });
    expect(dialog).toHaveTextContent('请按提示修正 YAML');
    expect(within(dialog).getByText('查看详情').closest('details')).not.toHaveAttribute('open');
  });

  it('shows how to recover from an unreadable ZIP in Chinese', async () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('zh-CN');
    mockApi();
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(Object.assign(new File([], 'broken.zip'), {
      stream: undefined,
      arrayBuffer: async () => { throw new Error('File could not be read'); },
    }));
    const dialog = await screen.findByRole('dialog', { name: 'ZIP 导入失败' });
    expect(dialog).toHaveTextContent('broken.zip');
    expect(dialog).toHaveTextContent('从源工作区重新导出 ZIP');
    expect(within(dialog).getByText(/ZIP 无法读取/)).toHaveClass('text-text-destructive');
  });

  it('asks the user to verify data binding before retrying an unconfirmed write', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('Connection lost'));
    renderWorkspace();
    await screen.findByTestId('graph-source');
    const source = `binding: test.binding
boundOntology: test
boundOntologyVersion: 1.0.0
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      things:
        keys: { primary: [id] }
        columns:
          id: { type: string }
classBindings:
  Thing:
    source: db.tables.things
    mappings: { id: id }
`;
    selectFile(Object.assign(new File([source], 'binding.yaml'), { text: async () => source }));
    const dialog = await screen.findByRole('dialog', { name: 'Binding import failed' });
    expect(post).toHaveBeenCalledOnce();
    expect(dialog).toHaveTextContent(/could not be confirmed.*check Data Binding/);
    expect(dialog).not.toHaveTextContent('Nothing was written');
    expect(within(dialog).queryByRole('button', { name: 'Choose another file' })).not.toBeInTheDocument();
  });

  it('asks before creating a separate ontology for a ZIP and writes nothing on cancel', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    const patch = vi.spyOn(api, 'patch');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(bundleFile({ source: importedSource, ontologyKey: 'qxzg.device' }));
    expect(await screen.findByRole('dialog', { name: 'Create a new ontology?' })).toBeInTheDocument();
    expect(screen.getByText(/test\.zip.*qxzg\.device.*test.*will not be overwritten/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it.each(['zip', 'yaml'] as const)('creates a separate ontology after confirming a %s import', async (format) => {
    mockApi();
    const created = { ...detail, id: 'new-ontology', content: importedSource, ontologyKey: 'qxzg.device' };
    const post = vi.spyOn(api, 'post').mockImplementation(async (path) => ({
      data: path === '/ontologies' ? { ontology: created } : { binding: { bindingKey: 'test.binding' } },
    }));
    const patch = vi.spyOn(api, 'patch');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(format === 'zip'
      ? bundleFile({ source: importedSource, ontologyKey: 'qxzg.device' })
      : Object.assign(new File([importedSource], 'aol.yaml'), { text: async () => importedSource }));
    const confirm = await screen.findByRole('button', { name: 'Create and import' });
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(post.mock.calls.map(([path]) => path)).toEqual(
      format === 'zip' ? ['/ontologies', '/ontologies/new-ontology/bindings', '/ontologies/new-ontology/bindings'] : ['/ontologies'],
    ));
    expect(post.mock.calls[0]?.[1]).toEqual({ content: importedSource });
    expect(patch).not.toHaveBeenCalled();
  });

  it('does not offer to create a new ontology from a ZIP with invalid bindings', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(bundleFile({ source: importedSource, ontologyKey: 'qxzg.device', invalid: true }));
    const dialog = await screen.findByRole('dialog', { name: 'ZIP import failed' });
    expect(within(dialog).getByText('second.aol.binding.yaml')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps the current draft open when creating a separate ontology with unsaved edits', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: { ...detail, id: 'new-ontology', content: importedSource, ontologyKey: 'qxzg.device' } },
    });
    renderWorkspace();
    const editor = await openYamlEditor();
    const draft = content.replace('description: Test', 'description: Unsaved edits');
    fireEvent.change(editor, { target: { value: draft } });
    selectFile(Object.assign(new File([importedSource], 'aol.yaml'), { text: async () => importedSource }));
    const confirm = await screen.findByRole('button', { name: 'Create and import' });
    expect(screen.getByText(/Your current ontology will stay open because it has unsaved changes/)).toBeInTheDocument();
    fireEvent.click(confirm);
    expect(await screen.findByText(/Ontology YAML imported successfully/)).toBeInTheDocument();
    expect(screen.getByLabelText('yaml')).toHaveValue(draft);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('blocks all bundle writes with an invalid second binding (existing=%s)', async (existing) => {
    mockApi(existing);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { ontology: detail } });
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ data: { ontology: detail } });
    renderWorkspace(existing);
    if (existing) await screen.findByTestId('graph-source');
    else await screen.findByText(en.com_ui_ontology_empty_title);
    await waitFor(() => expect(document.querySelector('input[type=file]')).not.toBeNull());
    selectFile(bundleFile({ invalid: true, source: content.replace('displayName: Test', 'displayName: Imported') }));
    if (existing) {
      fireEvent.click(await screen.findByRole('button', { name: en.com_ui_continue }));
    }
    const dialog = await screen.findByRole('dialog', { name: 'ZIP import failed' });
    expect(dialog).toHaveTextContent('Nothing was written.');
    expect(dialog).toHaveTextContent('second.aol.binding.yaml');
    expect(screen.queryByText('valid.aol.binding.yaml')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('asks for one replacement confirmation and makes no writes when cancelled', async () => {
    mockApi();
    const patch = vi.spyOn(api, 'patch');
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(bundleFile({ source: content.replace('displayName: Test', 'displayName: Imported') }));
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_continue }));
    expect(await screen.findByText(/replaces the saved ontology/)).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('checks the version of the final merged ontology, not the original imported ontology', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    const patch = vi.spyOn(api, 'patch');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    selectFile(bundleFile({ source: content.replace('version: 1.0.0', 'version: 2.0.0') }));
    fireEvent.click(await screen.findByRole('radio', { name: /Merge/ }));
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_continue }));
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_import_apply }));
    const dialog = await screen.findByRole('dialog', { name: 'ZIP import failed' });
    expect(dialog).toHaveTextContent('Nothing was written.');
    const details = within(dialog).getByText('View details').closest('details');
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent('second.aol.binding.yaml');
    expect(within(dialog).getAllByText(/boundOntologyVersion:.*2\.0\.0/)).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it('runs a valid new bundle without asking for confirmation and reports a partial write', async () => {
    mockApi(false);
    const post = vi.spyOn(api, 'post').mockImplementation(async (path) => {
      if (path === '/ontologies') return { data: { ontology: detail } };
      if (post.mock.calls.length === 2) return { data: { binding: { bindingKey: 'test.binding' } } };
      throw new Error('binding request failed');
    });
    renderWorkspace(false);
    await screen.findByText(en.com_ui_ontology_empty_title);
    selectFile(bundleFile());
    const dialog = await screen.findByRole('dialog', { name: 'ZIP import failed' });
    expect(dialog).toHaveTextContent('The ontology was saved. Confirmed bindings: test.binding.');
    expect(dialog).toHaveTextContent('Unconfirmed bindings: second.aol.binding.yaml');
    expect(dialog).not.toHaveTextContent('Nothing was written.');
    expect(within(dialog).queryByRole('button', { name: 'Choose another file' })).not.toBeInTheDocument();
    expect(post.mock.calls.map(([path]) => path)).toEqual([
      '/ontologies', `/ontologies/${id}/bindings`, `/ontologies/${id}/bindings`,
    ]);
  });

  it('lists both fields in one persistent validation summary', async () => {
    mockApi();
    renderWorkspace();
    const editor = await openYamlEditor();
    fireEvent.change(editor, { target: { value: `${content}      price: { type: decimal }\n      count: { type: int }\n` } });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_validate }));
    fireEvent.click(await screen.findByText(/2 errors, 0 warnings/));
    expect(screen.getAllByText(/classes\.Thing\.properties\.price\.type/)).toHaveLength(1);
    expect(screen.getAllByText(/classes\.Thing\.properties\.count\.type/)).toHaveLength(1);
  });

  it('validates in the browser and does not POST /ontologies/validate', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_validate }));
    expect(await screen.findByText(en.com_ui_ontology_validate_ok)).toBeInTheDocument();
    expect(post.mock.calls.map((call) => String(call[0]))).not.toEqual(
      expect.arrayContaining([expect.stringContaining('/validate')]),
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('activates diagnostics for local errors and resets them after a clean validate', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    const editor = await openYamlEditor();
    fireEvent.change(editor, { target: { value: 'ontology: [' } });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_validate }));
    expect(await screen.findByText(/1 errors, 0 warnings/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_validate }));
    expect(await screen.findByText(/1 errors, 0 warnings/)).toBeInTheDocument();
    expect(post.mock.calls.map((call) => String(call[0])).join(' ')).not.toContain('/validate');

    fireEvent.change(editor, { target: { value: content } });
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_ontology_validate }));
    expect(await screen.findByText(en.com_ui_ontology_validate_ok)).toBeInTheDocument();
    expect(screen.queryByText(/1 errors, 0 warnings/)).not.toBeInTheDocument();
  });

  it('does not publish when local validation reports an error', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: { ...detail, revision: 2 }, binding: null, version: null },
    });
    renderWorkspace();
    const editor = await openYamlEditor();
    fireEvent.change(editor, { target: { value: emptyFacts } });
    const publish = screen.getByRole('button', { name: en.com_ui_ontology_publish });
    await waitFor(() => expect(publish).toBeEnabled());
    fireEvent.click(publish);
    expect(await screen.findByText(/1 errors, 0 warnings/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('publishes a warning-only draft', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: { ...detail, revision: 2, content: warningOnly }, binding: null, version: null },
    });
    renderWorkspace();
    const editor = await openYamlEditor();
    fireEvent.change(editor, { target: { value: warningOnly } });
    const publish = screen.getByRole('button', { name: en.com_ui_ontology_publish });
    await waitFor(() => expect(publish).toBeEnabled());
    fireEvent.click(publish);
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(String(post.mock.calls[0][0])).toContain('/versions');
    expect(post.mock.calls.map((call) => String(call[0])).join(' ')).not.toContain('/validate');
  });

  it('prechecks an imported binding locally and does not POST bindings/validate', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post');
    renderWorkspace();
    await screen.findByTestId('graph-source');
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('import input missing');
    }
    const binding = `binding: shop.pg
boundOntology: test
boundOntologyVersion: 1.0.0
datasources:
  db:
    type: rdbms
    connection: db
    tables:
      products:
        columns:
          id: { type: string }
classBindings:
  Missing:
    source: db.tables.products
    mappings:
      name: id
`;
    const file = Object.assign(new File([binding], 'shop.aol.binding.yaml', { type: 'text/yaml' }), {
      text: async () => binding,
    });
    fireEvent.change(input, { target: { files: [file] } });
    const dialog = await screen.findByRole('dialog', { name: 'Binding import failed' });
    expect(dialog).toHaveTextContent('Missing');
    expect(post.mock.calls.map((call) => String(call[0])).join(' ')).not.toContain('/validate');
    expect(post).not.toHaveBeenCalled();
  });
});

describe('Workspace Apply', () => {
  const binding = {
    id: 'b1', revision: 1,
    content: 'binding: test.binding\nboundOntology: test\nboundOntologyVersion: 1.0.0\nclassBindings: { Thing: { source: db.tables.things } }\n',
  };
  const head: TOntologyVersionDetail = {
    versionNumber: 1, yamlVersion: detail.version, content, products: [], source: 'manual',
    createdAt: detail.createdAt, bindingSnapshot: { bindingKey: 'test.binding', content: binding.content },
  };
  const versionsPath = `/ontologies/${id}/versions`;
  const applyPath = `/ontologies/${id}/apply`;

  async function clickApply() {
    const button = await screen.findByRole('button', { name: en.com_ui_ontology_apply });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
  }

  function mockInstantiate() {
    return vi.spyOn(aolApi, 'post').mockResolvedValue({ data: { data: { status: 'skipped' } } });
  }

  it('applies a clean snapshot and starts instantiation without asking for a new version', async () => {
    mockApi(true, { head, binding });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { ontology: detail } });
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await clickApply();
    await waitFor(() => expect(instantiate).toHaveBeenCalledOnce());
    expect(post.mock.calls).toEqual([[applyPath, { content, products: [], expectedRevision: 1 }]]);
    expect(instantiate).toHaveBeenCalledWith('/v1/aol/instantiate', expect.objectContaining({ ontologyId: id }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['ontology', 'binding'])('saves a changed %s and applies the returned snapshot before instantiation', async (change) => {
    const draft = change === 'ontology' ? content.replace('description: Test', 'description: Updated') : content;
    mockApi(true, { head: change === 'binding' ? { ...head, bindingSnapshot: null } : head, binding });
    const ontology = { ...detail, content: draft.replace('1.0.0', '1.0.1'), version: '1.0.1', revision: 2 };
    const version = { ...head, content: ontology.content, yamlVersion: ontology.version, versionNumber: 2 };
    const post = vi.spyOn(api, 'post')
      .mockResolvedValueOnce({ data: { ontology, version, binding } })
      .mockResolvedValueOnce({ data: { ontology } });
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    if (change === 'ontology') {
      fireEvent.change(await openYamlEditor(), { target: { value: draft } });
    }
    await clickApply();
    const dialog = within(await screen.findByRole('dialog', { name: en.com_ui_ontology_save_version }));
    expect(post).not.toHaveBeenCalled();
    expect(instantiate).not.toHaveBeenCalled();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: '  New mapping  ' } });
    fireEvent.click(dialog.getByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await waitFor(() => expect(instantiate).toHaveBeenCalledOnce());
    expect(post.mock.calls).toEqual([
      [versionsPath, expect.objectContaining({
        changeDescription: 'New mapping', expectedRevision: 1, binding: expect.objectContaining({ id: binding.id }),
      })],
      [applyPath, { content: ontology.content, products: [], expectedRevision: 2 }],
    ]);
    expect(post.mock.invocationCallOrder[1]).toBeLessThan(instantiate.mock.invocationCallOrder[0]);
  });

  it('drops the apply request on cancellation and leaves a subsequent regular save independent', async () => {
    mockApi(true, { binding });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { ontology: detail, version: head, binding } });
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await clickApply();
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_cancel }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: en.com_ui_save }));
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await screen.findByText(en.com_ui_ontology_version_saved.replace('{{version}}', detail.version));
    expect(post.mock.calls.map(([path]) => path)).toEqual([versionsPath]);
    expect(instantiate).not.toHaveBeenCalled();
  });

  it('stops before applying when saving fails', async () => {
    mockApi(true, { binding });
    const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('Save failed'));
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await clickApply();
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));
    await screen.findByText(en.com_ui_ontology_save_error);
    expect(post.mock.calls.map(([path]) => path)).toEqual([versionsPath]);
    expect(instantiate).not.toHaveBeenCalled();
  });

  it('continues after the user confirms a save retry, but never instantiates a failed apply', async () => {
    mockApi(true, { binding });
    const post = vi.spyOn(api, 'post')
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'REVISION_CONFLICT' } } })
      .mockResolvedValueOnce({ data: { ontology: { ...detail, revision: 2 }, version: head, binding } })
      .mockRejectedValueOnce(new Error('Apply failed'));
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await clickApply();
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));
    const retry = await screen.findByRole('button', { name: en.com_ui_ontology_conflict_overwrite_save });
    expect(post).toHaveBeenCalledOnce();
    fireEvent.click(retry);
    await screen.findByText(en.com_ui_ontology_apply_error);
    expect(post.mock.calls.map(([path]) => path)).toEqual([versionsPath, versionsPath, applyPath]);
    expect(instantiate).not.toHaveBeenCalled();
  });

  it('keeps an unchanged version without a binding intact', async () => {
    mockApi(true, { head: { ...head, bindingSnapshot: null } });
    const post = vi.spyOn(api, 'post');
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await clickApply();
    expect(await screen.findByText(en.com_ui_ontology_binding_missing)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    expect(instantiate).not.toHaveBeenCalled();
  });

  it('asks for a data binding only after saving a first version without one', async () => {
    mockApi();
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { ontology: detail, version: { ...head, bindingSnapshot: null }, binding: null },
    });
    const instantiate = mockInstantiate();
    renderApplyWorkspace();
    await screen.findByTestId('graph-source', {}, { timeout: 5_000 });
    expect(screen.queryByText(en.com_ui_ontology_binding_missing)).not.toBeInTheDocument();

    await clickApply();
    fireEvent.click(await screen.findByRole('button', { name: en.com_ui_ontology_confirm_save }));

    expect(await screen.findByText(en.com_ui_ontology_binding_missing)).toBeVisible();
    expect(post.mock.calls.map(([path]) => path)).toEqual([versionsPath]);
    expect(instantiate).not.toHaveBeenCalled();
    expect(screen.getByText(en.com_ui_ontology_binding_missing_hint)).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: en.com_ui_ontology_binding_missing_action }),
    );
    expect(screen.getByRole('tab', { name: en.com_ui_ontology_binding_tab })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
