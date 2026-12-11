import { describe, expect, it, vi } from 'vitest';

type MockDiagnosticsResult = {
  issues: { severity: string; targetKind: string; targetName: string; classTab: string; message: string }[];
  index: Record<string, unknown>;
  model: { metrics: unknown[]; classes: unknown[]; relationships: unknown[] };
};

vi.mock('./run', () => ({
  runOntologyDiagnostics: vi.fn((content: string): MockDiagnosticsResult => {
    const bad = content.includes('MissingClass');
    if (!bad) {
      return {
        issues: [],
        index: {
          orphans: [],
          issues: [],
          severityForClass: () => null,
          severityForMetric: () => null,
          severityForStandard: () => null,
          severityForRelationship: () => null,
          severityForProperty: () => null,
          issuesForProperty: () => [],
          issuesForFunction: () => [],
          issuesForMetric: () => [],
          issuesForRelationship: () => [],
          severityForFunction: () => null,
          tabsForClass: () => ({}),
          firstClassTab: () => null,
          severityForView: () => null,
        },
        model: { metrics: [], classes: [], relationships: [] },
      };
    }
    return {
      issues: [
        {
          severity: 'error',
          targetKind: 'metric',
          targetName: 'BadMetric',
          classTab: 'metrics',
          message: 'bad',
        },
      ],
      index: {
        orphans: [],
        issues: [],
        severityForClass: (name: string) => (name === 'Order' ? 'error' : null),
        severityForMetric: () => 'error',
        severityForStandard: () => null,
        severityForRelationship: () => null,
        severityForProperty: () => null,
        severityForFunction: () => null,
        issuesForProperty: () => [],
        issuesForFunction: () => [],
        issuesForMetric: () => [],
        issuesForRelationship: () => [],
        tabsForClass: () => ({ metrics: 'error' }),
        firstClassTab: () => 'metrics',
        severityForView: () => null,
      },
      model: { metrics: [], classes: [], relationships: [] },
    };
  }),
}));

import {
  activateDiagnosticsFromContent,
  createDiagnosticsSession,
  dismissDiagnosticsBanner,
  recomputeDiagnostics,
} from './session';
import { runOntologyDiagnostics } from './run';

describe('diagnostics session', () => {
  it('keeps the index after dismissing the banner', () => {
    const active = activateDiagnosticsFromContent(createDiagnosticsSession(), 'MissingClass');
    expect(active.bannerVisible).toBe(true);
    expect(active.markersActive).toBe(true);
    const dismissed = dismissDiagnosticsBanner(active);
    expect(dismissed.bannerVisible).toBe(false);
    expect(dismissed.markersActive).toBe(true);
    expect(dismissed.index?.severityForClass('Order')).toBe('error');
  });

  it('clears markers when recompute finds no issues', () => {
    const active = activateDiagnosticsFromContent(createDiagnosticsSession(), 'MissingClass');
    const cleared = recomputeDiagnostics(active, 'ontology: ok');
    expect(cleared.markersActive).toBe(false);
    expect(cleared.index).toBeNull();
  });

  it('does not run the engine when markers are inactive', () => {
    vi.mocked(runOntologyDiagnostics).mockClear();
    const idle = createDiagnosticsSession();
    const next = recomputeDiagnostics(idle, 'MissingClass');
    expect(runOntologyDiagnostics).not.toHaveBeenCalled();
    expect(next).toEqual(idle);
  });
});
