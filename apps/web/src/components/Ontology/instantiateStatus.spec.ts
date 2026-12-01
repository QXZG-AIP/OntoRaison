import {
  instantiateOutcomeToast,
  instantiateStatusLabel,
  isInstantiateIntermediate,
} from './instantiateStatus';
import type { AolJob } from '~/data-provider';

const localize = (key: string, options?: Record<string, string | number>): string =>
  options ? `${key}:${JSON.stringify(options)}` : key;

function job(status: AolJob['status'], steps: AolJob['steps'] = []): AolJob {
  return { status, steps };
}

describe('instantiateOutcomeToast', () => {
  it('reports success and job failure details', () => {
    expect(instantiateOutcomeToast(localize, { status: 'succeeded' })).toEqual({
      status: 'success',
      message: 'com_ui_ontology_instantiate_ok',
    });
    expect(
      instantiateOutcomeToast(localize, { status: 'jobFailed', detail: 'bad binding' }),
    ).toEqual({
      status: 'error',
      message: 'com_ui_ontology_instantiate_job_failed:{"detail":"bad binding"}',
    });
  });

  it('stays silent when cancelled or the service is not configured', () => {
    expect(instantiateOutcomeToast(localize, { status: 'cancelled' })).toBeUndefined();
    expect(
      instantiateOutcomeToast(localize, { status: 'skipped', reason: 'not_configured' }),
    ).toBeUndefined();
  });
});

describe('instantiateStatusLabel', () => {
  it('hides the label while idle', () => {
    expect(instantiateStatusLabel(localize, { phase: 'idle' })).toBeUndefined();
  });

  it('describes submitting, queued and running progress', () => {
    expect(instantiateStatusLabel(localize, { phase: 'running' })).toBe(
      'com_ui_ontology_instantiate_submitting',
    );
    expect(instantiateStatusLabel(localize, { phase: 'running', job: job('queued') })).toBe(
      'com_ui_ontology_instantiate_queued',
    );
    expect(
      instantiateStatusLabel(localize, {
        phase: 'running',
        job: job('running', [
          { kind: 'tbox', status: 'succeeded' },
          { kind: 'abox', status: 'running' },
        ]),
      }),
    ).toBe('com_ui_ontology_instantiate_running:{"completed":1,"total":2}');
  });

  it('shows terminal phases', () => {
    expect(instantiateStatusLabel(localize, { phase: 'succeeded' })).toBe(
      'com_ui_ontology_instantiate_ok',
    );
    expect(instantiateStatusLabel(localize, { phase: 'failed' })).toBe(
      'com_ui_ontology_instantiate_error',
    );
  });
});

describe('isInstantiateIntermediate', () => {
  it('is true only while the run has not reached a terminal phase', () => {
    expect(isInstantiateIntermediate({ phase: 'running' })).toBe(true);
    expect(isInstantiateIntermediate({ phase: 'running', job: job('queued') })).toBe(true);
    expect(isInstantiateIntermediate({ phase: 'running', job: job('running') })).toBe(true);
    expect(isInstantiateIntermediate({ phase: 'idle' })).toBe(false);
    expect(isInstantiateIntermediate({ phase: 'succeeded' })).toBe(false);
    expect(isInstantiateIntermediate({ phase: 'failed', job: job('failed') })).toBe(false);
  });
});
