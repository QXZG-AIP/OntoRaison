import { StrictMode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi, describe, it, beforeEach, afterEach, expect } from 'vitest';
import example from '../../../../api/src/modules/audit/example.json';
import AuditWorkspace from './Workspace';
import { api } from '../../api/client';

vi.mock('../../api/client', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
const id = 'a'.repeat(64);
const saved = {
  id,
  title: '最近生成的记录',
  source: 'generated',
  count: example.audits.length,
  bundle: example,
};
function Location() {
  return <output>{useLocation().search}</output>;
}
beforeEach(() => {
  // jsdom doesn't implement scrolling the node details pane.
  HTMLElement.prototype.scrollTo ??= () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.clearAllMocks();
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/audits/capabilities') return { data: { generate: false, status: 'community' } };
    if (path === '/audits') return { data: [] };
    if (path === '/audits/example') {
      return {
        data: { ...saved, id: 'example', source: 'example', title: example.provenance.title },
      };
    }
    if (path === '/audits/' + id) return { data: saved };
    throw new Error('missing');
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('numeric audit workspace', () => {
  it('opens an interactive example with no upload or generation', async () => {
    render(
      <MemoryRouter>
        <AuditWorkspace />
      </MemoryRouter>,
    );
    expect(await screen.findByText('示例数据')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '审计记录' })).toHaveDisplayValue(
      `示例 · ${example.provenance.title}`,
    );
    const graph = screen.getByRole('group', { name: '数据来源图' });
    const { nodes, rootNodeId } = example.audits[0].graph;
    const detail = nodes.find((node) => node.nodeId !== rootNodeId)!;
    fireEvent.click(within(graph).getByText(detail.title));
    expect(screen.getByRole('heading', { name: detail.title })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('switches values and exports all audits in the record to one Word document', async () => {
    const create = vi.fn((_blob: Blob) => 'blob:audit');
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = create;
        static revokeObjectURL = vi.fn();
      },
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(
      <MemoryRouter>
        <AuditWorkspace />
      </MemoryRouter>,
    );
    const picker = await screen.findByRole('navigation', { name: '切换审计数值' });
    const buttons = within(picker).getAllByRole('button');
    expect(buttons).toHaveLength(example.audits.length);
    fireEvent.click(buttons[1]);
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', { name: example.audits[1].target.description }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '导出为 Word 文档' }));
    expect(download).toHaveBeenCalledOnce();
    expect(download.mock.instances[0]).toHaveProperty('download', expect.stringMatching(/\.doc$/));
    expect(create).toHaveBeenCalledOnce();
    const [blob] = create.mock.calls[0];
    expect(blob.type).toContain('application/msword');
    const html = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const { target } of example.audits) {
      expect(doc.body.textContent).toContain(target.description);
      expect(doc.body.textContent).toContain(target.value.display);
    }
  });
  it('resolves the clicked answer only once under StrictMode and preserves other URL state', async () => {
    const run = vi.fn(async () => id);
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/?tab=audit&ontology=o1']}>
          <Location />
          <AuditWorkspace launch={{ target: example.audits[1].target.value.display, run }} />
        </MemoryRouter>
      </StrictMode>,
    );
    expect(await screen.findByText('自动生成')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: example.audits[1].target.description }),
    ).toBeVisible();
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.getByText('?tab=audit&ontology=o1&auditId=' + id)).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/audits/example');
  });
  it('uses the saved record on a direct link without invoking the host generator', async () => {
    const run = vi.fn();
    render(
      <MemoryRouter initialEntries={['/?tab=audit&auditId=' + id]}>
        <AuditWorkspace launch={{ run }} />
      </MemoryRouter>,
    );
    expect(await screen.findByText('自动生成')).toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
  });
  it('does not substitute an example on failure, and retries the same request', async () => {
    const run = vi.fn().mockRejectedValueOnce(new SyntaxError()).mockResolvedValueOnce(id);
    render(
      <MemoryRouter>
        <AuditWorkspace launch={{ run }} />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('请检查连接或重新选择记录');
    fireEvent.click(screen.getByText('重试'));
    expect(await screen.findByText('自动生成')).toBeInTheDocument();
    expect(run).toHaveBeenCalledTimes(2);
    expect(api.get).not.toHaveBeenCalledWith('/audits/example');
  });
});
