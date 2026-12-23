import { useLocalize } from '~/hooks';
import {
  HEALTH_DOMAIN_FIX_KEYS,
  HEALTH_DOMAIN_LABELS,
  HEALTH_DOMAIN_MESSAGE_KEYS,
  type HealthDomain,
  type HealthItem,
  type HealthReport,
} from './health';
import { formatLocatedIssue } from '../issues';
import type { LocatedIssue } from './types';

const DOMAIN_ORDER: HealthDomain[] = [
  'bindingCoverage',
  'metricCompleteness',
  'caliberConfirmation',
  'namingAndOrphans',
  'versionState',
];

/**
 * Aggregated ontology health report.
 *
 * Every row names the target that needs attention and where the fix lives; the
 * question "how far is this from usable" is answered by the score, the detail by
 * the list. Read-only: no row mutates anything.
 */
export function HealthDialog({
  report, onClose, onNavigate,
}: {
  report: HealthReport;
  onClose: () => void;
  onNavigate: (item: HealthItem) => void;
}) {
  const localize = useLocalize();
  const byDomain = new Map<HealthDomain, number>();
  for (const item of report.items) {
    byDomain.set(item.domain, (byDomain.get(item.domain) ?? 0) + 1);
  }

  if (report.items.length === 0) {
    return (
      <section className="space-y-3" aria-label={localize('com_ui_ontology_health_title')}>
        <p className="text-sm font-medium text-text-primary">
          {localize('com_ui_ontology_health_score', { score: report.score })}
        </p>
        <p className="text-sm text-text-secondary">{localize('com_ui_ontology_health_clean')}</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-8 rounded-md px-3 text-sm text-text-primary hover:bg-surface-hover focus-visible:outline-primary"
        >
          {localize('com_ui_ontology_health_close')}
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-label={localize('com_ui_ontology_health_title')}>
      <p className="text-sm font-medium text-text-primary">
        {localize('com_ui_ontology_health_score', { score: report.score })}
      </p>
      <p className="text-sm text-text-secondary">{localize('com_ui_ontology_health_intro')}</p>
      <ul className="space-y-2">
        {DOMAIN_ORDER.filter((domain) => byDomain.has(domain)).map((domain) => (
          <li key={domain} className="rounded-md border border-border-light p-3">
            <h3 className="text-sm font-medium text-text-primary">
              {HEALTH_DOMAIN_LABELS[domain]} · {byDomain.get(domain)}
            </h3>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize(HEALTH_DOMAIN_MESSAGE_KEYS[domain], { count: byDomain.get(domain) ?? 0 })}
            </p>
            <ul className="mt-2 space-y-1">
              {report.items
                .filter((item) => item.domain === domain)
                .map((item) => (
                  <li key={item.id} className="text-xs text-text-secondary">
                    <button
                      type="button"
                      onClick={() => onNavigate(item)}
                      className="break-all text-left text-primary underline"
                    >
                      <code>{item.target || localize(HEALTH_DOMAIN_MESSAGE_KEYS[item.domain], { count: 1 })}</code>
                    </button>
                  </li>
                ))}
            </ul>
            <p className="mt-2 text-xs text-text-secondary">
              → {localize(HEALTH_DOMAIN_FIX_KEYS[domain])}
            </p>
          </li>
        ))}
      </ul>
      {report.issues.length > 0 && (
        <details className="text-xs text-text-secondary">
          <summary className="cursor-pointer">{localize('com_ui_ontology_health_warnings')}</summary>
          <ul className="mt-1 space-y-1">
            {report.issues.map((issue: LocatedIssue, index: number) => (
              <li key={index} className="break-words">
                {formatLocatedIssue(localize, issue, { includeTarget: true })}
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        type="button"
        onClick={onClose}
        className="min-h-8 rounded-md px-3 text-sm text-text-primary hover:bg-surface-hover focus-visible:outline-primary"
      >
        {localize('com_ui_ontology_health_close')}
      </button>
    </section>
  );
}

export default HealthDialog;