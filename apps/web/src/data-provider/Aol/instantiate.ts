import { aolApi, getResolvedAolApiRoutes, hasConfiguredAolApiBase } from '~/api/client';

export type AolJobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface AolJobStep {
  kind: 'tbox' | 'abox';
  status: string;
  error?: string | null;
  skipReason?: string | null;
  bindingKey?: string | null;
}

export interface AolJob {
  jobId?: string;
  status: AolJobStatus;
  attempt?: number;
  steps: AolJobStep[];
  startedAt?: string | null;
  finishedAt?: string | null;
}

export type AolInstantiateResult =
  | { kind: 'skipped'; reason: string }
  | { kind: 'queued'; jobId: string };

interface AolEnvelope<T> {
  status: string;
  data: T;
  errors?: Array<{ code?: string; message?: string }>;
}

interface AolInstantiateData {
  status?: string;
  jobId?: string;
  reason?: string;
}

export const AOL_JOB_TIMEOUT_MS = 45 * 60 * 1000;
const POLL_INTERVAL_MS: Record<'queued' | 'running', number> = { queued: 5000, running: 3000 };
const DEFAULT_POLL_INTERVAL_MS = 5000;
const FINISHED_STEP_STATUSES = new Set(['succeeded', 'skipped', 'failed']);

export class AolJobTimeoutError extends Error {
  constructor(jobId: string) {
    super(`AOL job ${jobId} did not finish in time.`);
    this.name = 'AolJobTimeoutError';
  }
}

export function isTerminalAolJob(job: AolJob): boolean {
  return job.status === 'succeeded' || job.status === 'failed';
}

export function firstFailedStepError(job: AolJob): string | undefined {
  const failed = job.steps.find((step) => step.status === 'failed' && step.error);
  return failed?.error ?? undefined;
}

export function summarizeAolJobProgress(job: AolJob): { completed: number; total: number } {
  const completed = job.steps.filter((step) => FINISHED_STEP_STATUSES.has(step.status)).length;
  return { completed, total: job.steps.length };
}

export async function requestAolInstantiate(
  ontologyId: string,
  force = false,
): Promise<AolInstantiateResult> {
  if (!hasConfiguredAolApiBase()) {
    return { kind: 'skipped', reason: 'aol_instantiate_not_configured' };
  }
  const routes = getResolvedAolApiRoutes();
  const response = await aolApi.post<AolEnvelope<AolInstantiateData>>(
    routes.instantiatePath,
    {
      ontologyId,
      bindingIds: null,
      force,
    },
  );
  const data = response.data.data;
  if (data.status === 'skipped') {
    return { kind: 'skipped', reason: data.reason ?? '' };
  }
  if (data.jobId) {
    return { kind: 'queued', jobId: data.jobId };
  }
  throw new Error('Unexpected AOL instantiate response.');
}

export async function fetchAolJob(jobId: string, signal?: AbortSignal): Promise<AolJob> {
  const routes = getResolvedAolApiRoutes();
  const response = await aolApi.get<AolEnvelope<AolJob>>(routes.jobPath(jobId), { signal });
  return response.data.data;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface PollAolJobOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  onUpdate?: (job: AolJob) => void;
}

/** Polls until the parent job reaches `succeeded` or `failed`; `queued`/`running` keep polling. */
export async function pollAolJob(jobId: string, options: PollAolJobOptions = {}): Promise<AolJob> {
  const deadline = Date.now() + (options.timeoutMs ?? AOL_JOB_TIMEOUT_MS);
  for (;;) {
    const job = await fetchAolJob(jobId, options.signal);
    options.onUpdate?.(job);
    if (isTerminalAolJob(job)) {
      return job;
    }
    if (Date.now() >= deadline) {
      throw new AolJobTimeoutError(jobId);
    }
    const interval =
      job.status === 'queued' || job.status === 'running'
        ? POLL_INTERVAL_MS[job.status]
        : DEFAULT_POLL_INTERVAL_MS;
    await delay(interval, options.signal);
  }
}
