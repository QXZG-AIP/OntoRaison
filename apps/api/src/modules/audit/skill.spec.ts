import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { loadSkill } from './skill.js';

it('sends no business data, checks updates, and keeps the last verified release', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'audit-test-'));
  const env = {
    ONTO_AUDIT_SERVICE_URL: 'https://skills.example.org',
    ONTO_AUDIT_SUBSCRIPTION: 'subscriber',
    ONTO_AUDIT_CACHE_DIR: cache,
  };
  const instructions = 'numeric instructions';
  const digest = createHash('sha256').update(instructions).digest('hex');
  const release = { name: 'numeric-audit', version: '1.0.0', instructions, digest };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ error: 'EXPIRED' }, { status: 403 }))
    .mockResolvedValueOnce(Response.json(release))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
    .mockResolvedValueOnce(Response.json({ ...release, instructions: 'damaged' }))
    .mockResolvedValueOnce(Response.json({ error: 'EXPIRED' }, { status: 403 }))
    .mockRejectedValueOnce(new Error('network'));
  vi.stubGlobal('fetch', fetcher);
  try {
    expect(await loadSkill(env)).toEqual({ status: 'expired' });
    expect(await loadSkill(env)).toEqual({ status: 'licensed', skill: release });
    expect(await loadSkill(env)).toEqual({ status: 'licensed', skill: release });
    const [url, opts] = fetcher.mock.calls[2];
    expect(url).toBe('https://skills.example.org/v1/skills/numeric-audit');
    expect(opts.body).toBeUndefined();
    expect(opts.headers).toEqual({
      Authorization: 'Bearer subscriber',
      'If-None-Match': '"' + digest + '"',
    });
    for (let i = 0; i < 3; i++)
      expect(await loadSkill(env)).toEqual({ status: 'cached', skill: release });
    expect(
      await loadSkill({ ...env, ONTO_AUDIT_SERVICE_URL: 'http://public.example.org' }),
    ).toEqual({ status: 'invalid' });
    expect(fetcher).toHaveBeenCalledTimes(6);
  } finally {
    vi.unstubAllGlobals();
    await rm(cache, { recursive: true, force: true });
  }
});
