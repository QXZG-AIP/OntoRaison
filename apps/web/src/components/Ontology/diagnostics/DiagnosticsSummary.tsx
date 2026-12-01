import { useLocalize } from '~/hooks';
import { formatLocatedIssue } from '../issues';
import type { LocatedIssue } from './types';

export function uniqueIssues(issues: LocatedIssue[]): LocatedIssue[] {
  const pathKey = (issue: LocatedIssue) => JSON.stringify([issue.document, issue.diagnostic?.path]);
  const nameDetails = new Set(issues.filter(({ diagnostic }) =>
    diagnostic?.keyword === 'pattern' || diagnostic?.keyword === 'not').map(pathKey));
  const seen = new Set<string>();
  return issues.filter((issue) => {
    if (issue.diagnostic?.keyword === 'propertyNames' && nameDetails.has(pathKey(issue))) return false;
    const key = JSON.stringify([
      issue.document, issue.severity, issue.ruleId, issue.diagnostic?.path,
      issue.diagnostic?.keyword, issue.diagnostic?.params, issue.context,
      issue.diagnostic ? null : issue.message,
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function DiagnosticList({
  issues, canNavigate, onNavigate,
}: {
  issues: LocatedIssue[];
  canNavigate?: (issue: LocatedIssue) => boolean;
  onNavigate?: (issue: LocatedIssue) => void;
}) {
  const localize = useLocalize();
  if (issues.length === 0) return null;
  return (
    <ul className="max-h-48 list-none space-y-1 overflow-y-auto py-1">
      {uniqueIssues(issues).map((issue, index) => {
        const message = formatLocatedIssue(localize, issue, { includeTarget: true });
        return (
          <li key={index} className="break-words">
            <strong>{localize(issue.severity === 'error'
              ? 'com_ui_ontology_diagnostic_error' : 'com_ui_ontology_diagnostic_warning')}: </strong>
            {onNavigate && canNavigate?.(issue)
              ? <button type="button" className="text-left underline" onClick={() => onNavigate(issue)}>{message}</button>
              : message}
          </li>
        );
      })}
    </ul>
  );
}

export default function DiagnosticsSummary(props: Parameters<typeof DiagnosticList>[0]) {
  const localize = useLocalize();
  const issues = uniqueIssues(props.issues);
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return (
    <details>
      <summary className="cursor-pointer font-medium">
        <span role="status">{localize('com_ui_ontology_diagnostic_summary', {
          errors, warnings: issues.length - errors,
        })}</span>
      </summary>
      <DiagnosticList {...props} issues={issues} />
    </details>
  );
}
