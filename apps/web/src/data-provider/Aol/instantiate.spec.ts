import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { vi, type Mock } from 'vitest';
import { aolApi } from '~/api/client';
import {
  AolJobTimeoutError,
  pollAolJob,
  requestAolInstantiate,
  summarizeAolJobProgress,
  type AolJob,
} from './instantiate';

type Reply = { status: number; data: unknown };

function stubTransport(replies: Reply[]): Mock {
  const queue = [...replies];
  const adapter = vi.fn(async (config: AxiosRequestConfig): Promise<AxiosResponse> => {
    const next = queue.shift();
    if (!next) {
      throw new Error(`unexpected request ${config.method} ${config.url}`);
    }
    return {
      status: next.status,
      statusText: '',
      headers: {},
      config: config as AxiosResponse['config'],
      data: next.data,
    };
  });
  aolApi.defaults.adapter = adapter as unknown as typeof aolApi.defaults.adapter;
  return adapter;
}

function envelope<T>(data: T): { status: string; data: T } {
  return { status: 'success', data };
}

function job(status: AolJob['status'], steps: AolJob['steps'] = []): AolJob {
  return { status, steps };
}

describe('requestAolInstantiate', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_GATEWAY_BASE_URL', 'http://gateway.example.com');
  });

  afterEach(() => {
    aolApi.defaults.adapter = undefined;
    vi.unstubAllEnvs();
  });

  it('treats 200 skipped as finished without a job', async () => {
    const adapter = stubTransport([
      { status: 200, data: envelope({ status: 'skipped', reason: 'all_unchanged' }) },
    ]);

    await expect(requestAolInstantiate('o1')).resolves.toEqual({
      kind: 'skipped',
      reason: 'all_unchanged',
    });
    const sent = adapter.mock.calls[0][0] as AxiosRequestConfig;
    expect(sent.baseURL).toBe('http://gateway.example.com/safe-db-hub');
    expect(sent.url).toBe('/v1/aol/instantiate');
    expect(JSON.parse(sent.data as string)).toEqual({
      ontologyId: 'o1',
      bindingIds: null,
      force: false,
    });
  });

  it('skips without calling an external service when no AOL endpoint is configured', async () => {
    vi.stubEnv('VITE_API_GATEWAY_BASE_URL', '');
    const adapter = stubTransport([]);

    await expect(requestAolInstantiate('o1')).resolves.toEqual({
      kind: 'skipped',
      reason: 'aol_instantiate_not_configured',
    });
    expect(adapter).not.toHaveBeenCalled();
  });

  it('returns the jobId for 202 queued', async () => {
    stubTransport([{ status: 202, data: envelope({ jobId: 'j1', status: 'queued' }) }]);

    await expect(requestAolInstantiate('o1')).resolves.toEqual({ kind: 'queued', jobId: 'j1' });
  });

  it('throws on an unexpected envelope', async () => {
    stubTransport([{ status: 200, data: envelope({}) }]);

    await expect(requestAolInstantiate('o1')).rejects.toThrow('Unexpected AOL instantiate');
  });
});

describe('pollAolJob', () => {
  afterEach(() => {
    aolApi.defaults.adapter = undefined;
    vi.useRealTimers();
  });

  it('polls queued and running until succeeded', async () => {
    vi.useFakeTimers();
    stubTransport([
      { status: 200, data: envelope(job('queued')) },
      { status: 200, data: envelope(job('running', [{ kind: 'tbox', status: 'running' }])) },
      { status: 200, data: envelope(job('succeeded', [{ kind: 'tbox', status: 'succeeded' }])) },
    ]);
    const updates: AolJob['status'][] = [];

    const pending = pollAolJob('j1', { onUpdate: (next) => updates.push(next.status) });
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(pending).resolves.toMatchObject({ status: 'succeeded' });
    expect(updates).toEqual(['queued', 'running', 'succeeded']);
  });

  it('stops immediately on failed', async () => {
    const adapter = stubTransport([
      {
        status: 200,
        data: envelope(job('failed', [{ kind: 'abox', status: 'failed', error: 'boom' }])),
      },
    ]);

    await expect(pollAolJob('j1')).resolves.toMatchObject({ status: 'failed' });
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it('encodes the job id in the path', async () => {
    const adapter = stubTransport([{ status: 200, data: envelope(job('succeeded')) }]);

    await pollAolJob('a/b');

    const sent = adapter.mock.calls[0][0] as AxiosRequestConfig;
    expect(sent.baseURL).toBe('/api/aol');
    expect(sent.url).toBe('/v1/aol/jobs/a%2Fb');
  });

  it('throws a timeout error when the deadline passes while still running', async () => {
    stubTransport([{ status: 200, data: envelope(job('queued')) }]);

    await expect(pollAolJob('j1', { timeoutMs: 0 })).rejects.toBeInstanceOf(AolJobTimeoutError);
  });

  it('rejects when aborted during the wait', async () => {
    vi.useFakeTimers();
    stubTransport([{ status: 200, data: envelope(job('queued')) }]);
    const controller = new AbortController();

    const pending = pollAolJob('j1', { signal: controller.signal });
    const settled = pending.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();

    await expect(settled).resolves.toMatchObject({ name: 'AbortError' });
  });
});

describe('summarizeAolJobProgress', () => {
  it('counts finished steps against the total', () => {
    expect(
      summarizeAolJobProgress(
        job('running', [
          { kind: 'tbox', status: 'succeeded' },
          { kind: 'abox', status: 'skipped' },
          { kind: 'abox', status: 'running' },
          { kind: 'abox', status: 'queued' },
        ]),
      ),
    ).toEqual({ completed: 2, total: 4 });
  });
});
