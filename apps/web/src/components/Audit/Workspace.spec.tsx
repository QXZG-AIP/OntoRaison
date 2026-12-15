import { StrictMode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi, describe, it, beforeEach, expect } from 'vitest';
import example from '../../../../api/src/modules/audit/example.json';
import AuditWorkspace from './Workspace';
import { api } from '../../api/client';

vi.mock('../../api/client', () => ({ api: { get: vi.fn(), post: vi.fn() } }));
const id = 'a'.repeat(64);
const saved = { id, title: '最近生成的记录', source: 'generated', bundle: example };
function Location() {
  return <output>{useLocation().search}</output>;
}
beforeEach(() => {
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
    if (path === '/audits/example') return { data: { ...saved, id: 'example', source: 'example' } };
    if (path === '/audits/' + id) return { data: saved };
    throw new Error('missing');
  });
});
describe('numeric audit workspace', () => {
  it('opens an interactive example with no upload or generation', async () => {
    render(
      <MemoryRouter>
        <AuditWorkspace />
      </MemoryRouter>,
    );
    expect(await screen.findByText('示例数据')).toBeInTheDocument();
    const graph = screen.getByRole('group', { name: '计算依赖图' });
    fireEvent.click(within(graph).getByRole('button', { name: /运行设备台数/ }));
    expect(screen.getByRole('heading', { name: /运行设备台数/ })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('resolves the clicked answer only once under StrictMode and preserves other URL state', async () => {
    const run = vi.fn(async () => id);
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/?tab=audit&ontology=o1']}>
          <Location />
          <AuditWorkspace launch={{ target: '75%', run }} />
        </MemoryRouter>
      </StrictMode>,
    );
    expect(await screen.findByText('自动生成')).toBeInTheDocument();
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
    const run = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(id);
    render(
      <MemoryRouter>
        <AuditWorkspace launch={{ run }} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByText('重试'));
    expect(await screen.findByText('自动生成')).toBeInTheDocument();
    expect(run).toHaveBeenCalledTimes(2);
    expect(api.get).not.toHaveBeenCalledWith('/audits/example');
  });
});
