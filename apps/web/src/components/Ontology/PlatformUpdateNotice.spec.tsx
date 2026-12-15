import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastProvider } from '@librechat/client';
import PlatformUpdateNotice from './PlatformUpdateNotice';

const release = { tag_name: 'v0.10.0', prerelease: false, draft: false };
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function renderNotice(response: Response, collapsed = false) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PlatformUpdateNotice currentVersion="0.9.0" collapsed={collapsed} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return client;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

it('copies an in-place upgrade prompt only after clicking a newer release', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  renderNotice(Response.json(release));
  const button = await screen.findByRole('button', { name: '平台升级到 v0.10.0' });
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await screen.findByText(/升级提示词已复制/)).toBeVisible();
  const prompt = writeText.mock.calls[0][0];
  expect(prompt).toContain('v0.10.0');
  expect(prompt).toContain('https://github.com/QXZG-AIP/OntoRaison');
  expect(prompt).toContain('同步更新我使用的智能体技能');
});

it('offers selectable text when copying from the collapsed sidebar is denied', async () => {
  const writeText = vi.fn().mockRejectedValue(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const tag = '0.10.0+build.2';
  renderNotice(Response.json({ ...release, tag_name: tag }), true);
  fireEvent.click(await screen.findByRole('button', { name: `平台升级到 ${tag}` }));
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: '发给智能体的指令' });
  expect(field.readOnly).toBe(true);
  expect(field.value).toBe(writeText.mock.calls[0][0]);
  expect(field.value).toContain(tag);
  expect(screen.queryByText(/升级提示词已复制/)).not.toBeInTheDocument();
});

it.each([
  ['same version', { ...release, tag_name: 'v0.9.0' }],
  ['older version', { ...release, tag_name: 'v0.8.9' }],
  ['draft', { ...release, draft: true }],
  ['prerelease', { ...release, prerelease: true }],
  ['prerelease tag', { ...release, tag_name: 'v0.10.0-rc.1' }],
  ['invalid tag', { ...release, tag_name: 'main' }],
  ['unavailable endpoint', null],
] as const)('shows no update for %s', async (_case, data) => {
  const client = renderNotice(data ? Response.json(data) : new Response(null, { status: 503 }));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
