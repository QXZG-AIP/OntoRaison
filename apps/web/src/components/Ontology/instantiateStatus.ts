import { localizeOntologyApiError } from './issues';
import {
  summarizeAolJobProgress,
  type InstantiateOutcome,
  type InstantiateRunState,
} from '~/data-provider';

type Localize = (key: string, options?: Record<string, string | number>) => string;

export interface InstantiateToast {
  status: 'success' | 'error';
  message: string;
}

/** Toast copy for the end of an instantiate run; `cancelled` stays silent. */
export function instantiateOutcomeToast(
  localize: Localize,
  outcome: InstantiateOutcome,
): InstantiateToast | undefined {
  switch (outcome.status) {
    case 'succeeded':
      return { status: 'success', message: localize('com_ui_ontology_instantiate_ok') };
    case 'skipped':
      return undefined;
    case 'jobFailed':
      return {
        status: 'error',
        message: localize('com_ui_ontology_instantiate_job_failed', {
          detail: outcome.detail ?? '',
        }),
      };
    case 'requestFailed':
      return {
        status: 'error',
        message: localizeOntologyApiError(
          localize,
          outcome.error,
          'com_ui_ontology_instantiate_error',
        ),
      };
    case 'cancelled':
      return undefined;
  }
}

/** True while instantiate is in flight: submitting, queued, or running. */
export function isInstantiateIntermediate(state: InstantiateRunState): boolean {
  return state.phase === 'running';
}

/** Short inline status next to the apply button; `undefined` when there is nothing to show. */
export function instantiateStatusLabel(
  localize: Localize,
  state: InstantiateRunState,
): string | undefined {
  if (state.phase === 'idle') {
    return undefined;
  }
  if (state.phase === 'succeeded') {
    return localize('com_ui_ontology_instantiate_ok');
  }
  if (state.phase === 'failed') {
    return localize('com_ui_ontology_instantiate_error');
  }
  if (!state.job) {
    return localize('com_ui_ontology_instantiate_submitting');
  }
  if (state.job.status === 'queued') {
    return localize('com_ui_ontology_instantiate_queued');
  }
  const { completed, total } = summarizeAolJobProgress(state.job);
  return localize('com_ui_ontology_instantiate_running', { completed, total });
}
