import { useCallback, useEffect, useRef, useState } from 'react';
import {
  firstFailedStepError,
  pollAolJob,
  requestAolInstantiate,
  type AolJob,
} from './instantiate';

export type InstantiatePhase = 'idle' | 'running' | 'succeeded' | 'failed';

export interface InstantiateRunState {
  phase: InstantiatePhase;
  job?: AolJob;
}

export type InstantiateOutcome =
  | { status: 'succeeded' }
  | { status: 'skipped'; reason: string }
  | { status: 'jobFailed'; detail?: string }
  | { status: 'requestFailed'; error: unknown }
  | { status: 'cancelled' };

/**
 * Runs instantiate after an apply: skipped (200) finishes immediately; queued (202) polls the job
 * until `succeeded` or `failed`. Starting a new run cancels the previous one; unmount cancels too.
 */
export function useInstantiateRun(): {
  state: InstantiateRunState;
  start: (ontologyId: string) => Promise<InstantiateOutcome>;
} {
  const [state, setState] = useState<InstantiateRunState>({ phase: 'idle' });
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
    },
    [],
  );

  const start = useCallback(async (ontologyId: string): Promise<InstantiateOutcome> => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ phase: 'running' });

    try {
      const accepted = await requestAolInstantiate(ontologyId);
      if (accepted.kind === 'skipped') {
        setState({ phase: 'idle' });
        return { status: 'skipped', reason: accepted.reason };
      }
      const job = await pollAolJob(accepted.jobId, {
        signal: controller.signal,
        onUpdate: (next) => setState({ phase: 'running', job: next }),
      });
      if (job.status === 'succeeded') {
        setState({ phase: 'succeeded', job });
        return { status: 'succeeded' };
      }
      setState({ phase: 'failed', job });
      return { status: 'jobFailed', detail: firstFailedStepError(job) };
    } catch (error) {
      if (controller.signal.aborted) {
        return { status: 'cancelled' };
      }
      setState({ phase: 'failed' });
      return { status: 'requestFailed', error };
    }
  }, []);

  return { state, start };
}
