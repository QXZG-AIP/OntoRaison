import { runOntologyDiagnostics } from './run';
import type { DiagnosticsIndex } from './indexIssues';
import type { LocatedIssue } from './types';

export type DiagnosticsSession = {
  markersActive: boolean;
  bannerVisible: boolean;
  index: DiagnosticsIndex | null;
  issues: LocatedIssue[];
};

export function createDiagnosticsSession(): DiagnosticsSession {
  return {
    markersActive: false,
    bannerVisible: false,
    index: null,
    issues: [],
  };
}

export function activateDiagnosticsFromContent(
  _state: DiagnosticsSession,
  content: string,
): DiagnosticsSession {
  return activateDiagnostics(runOntologyDiagnostics(content));
}

export function activateDiagnostics(
  { issues, index }: { issues: LocatedIssue[]; index?: DiagnosticsIndex },
): DiagnosticsSession {
  const hasIssues = issues.length > 0;
  return {
    markersActive: hasIssues,
    bannerVisible: hasIssues,
    index: hasIssues ? index ?? null : null,
    issues,
  };
}

/** Hide the banner only; keep graph/tab markers. */
export function dismissDiagnosticsBanner(state: DiagnosticsSession): DiagnosticsSession {
  return { ...state, bannerVisible: false };
}

export function recomputeDiagnostics(
  state: DiagnosticsSession,
  content: string,
): DiagnosticsSession {
  if (!state.markersActive) {
    return state;
  }
  const { issues, index } = runOntologyDiagnostics(content);
  if (issues.length === 0) {
    return createDiagnosticsSession();
  }
  return {
    markersActive: true,
    bannerVisible: state.bannerVisible,
    index,
    issues,
  };
}

export function resetDiagnostics(): DiagnosticsSession {
  return createDiagnosticsSession();
}
