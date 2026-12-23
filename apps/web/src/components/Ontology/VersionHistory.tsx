import { useId, useState, type Ref } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown } from 'lucide-react';
import { usePortalContainer } from '@librechat/client';
import type { TOntologyVersionListItem } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

const sourceKeys = {
  manual: 'com_ui_ontology_version_source_manual',
  agent: 'com_ui_ontology_version_source_agent',
  import: 'com_ui_ontology_version_source_import',
};

function VersionNote({ text }: { text: string }) {
  const localize = useLocalize();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const canExpand = text.length > 120 || text.split('\n').length > 3;
  return (
    <div className="px-3 pb-3">
      <p id={id} className={`whitespace-pre-wrap text-sm leading-relaxed text-text-primary [overflow-wrap:anywhere] ${canExpand && !expanded ? 'line-clamp-3' : ''}`}>
        {text}
      </p>
      {canExpand && (
        <button type="button" aria-expanded={expanded} aria-controls={id}
          className="mt-1 rounded text-sm text-primary hover:underline focus-visible:outline-primary"
          onClick={() => setExpanded(!expanded)}>
          {localize(expanded ? 'com_ui_ontology_collapse_note' : 'com_ui_ontology_expand_note')}
        </button>
      )}
    </div>
  );
}

export default function VersionHistory({ versions, activeVersion, currentLabel, selectedLabel, selectedVersion, disabled, onOpen, onSelect, onCompare, triggerRef }: {
  versions: TOntologyVersionListItem[];
  activeVersion: number | null;
  currentLabel: string;
  selectedLabel: string;
  selectedVersion: number | null;
  disabled: boolean;
  onOpen: () => void;
  triggerRef?: Ref<HTMLButtonElement>;
  onSelect: (value: string) => void;
  /** When omitted the version picker does not offer the comparison action. */
  onCompare?: (version: number, against: number) => void;
}) {
  const localize = useLocalize();
  const container = usePortalContainer();
  const [open, setOpen] = useState(false);
  const [picks, setPicks] = useState<number[]>([]);
  const labelId = useId();
  const select = (value: string) => {
    setOpen(false);
    onSelect(value);
  };
  /** At most two rows stay checked; a third pick replaces the oldest one. */
  const togglePick = (versionNumber: number) => {
    setPicks((current) => current.includes(versionNumber)
      ? current.filter((item) => item !== versionNumber)
      : [...current, versionNumber].slice(-2));
  };
  const rowClass = 'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-hover focus-visible:outline-primary';

  return (
    <Popover.Root open={open} onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (nextOpen) onOpen();
    }}>
      <Popover.Trigger ref={triggerRef} disabled={disabled} aria-label={localize('com_ui_ontology_version_history')} aria-describedby={labelId}
        className="flex h-10 w-32 shrink-0 items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-primary disabled:opacity-50 lg:w-44">
        <span id={labelId} className="truncate">{selectedVersion == null ? currentLabel : selectedLabel}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-text-secondary" />
      </Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content align="start" sideOffset={6} collisionPadding={8} aria-label={localize('com_ui_ontology_version_history')}
          className="pointer-events-auto z-[200] flex max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[min(26rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg border border-border-light bg-surface-primary text-text-primary shadow-lg">
          <h2 className="border-b border-border-light px-3 py-2 text-sm font-semibold">{localize('com_ui_ontology_version_history')}</h2>
          {onCompare && versions.length > 1 && (
            <div className="border-b border-border-light px-3 py-2">
              <button
                type="button"
                disabled={picks.length !== 2}
                onClick={() => {
                  onCompare(Math.max(...picks), Math.min(...picks));
                  setOpen(false);
                }}
                className="min-h-8 w-full rounded-md bg-surface-secondary px-3 text-sm text-text-primary hover:bg-surface-hover focus-visible:outline-primary disabled:opacity-50"
              >
                {localize('com_ui_ontology_version_compare')}
              </button>
            </div>
          )}
          <div className="min-h-0 overflow-y-auto overscroll-contain p-1">
            <button type="button" className={rowClass} aria-current={selectedVersion == null || undefined} onClick={() => select('draft')}>
              {currentLabel}
              {selectedVersion == null && <Check aria-hidden="true" className="ml-auto size-4 text-primary" />}
            </button>
            <ul>
              {versions.map((version) => {
                const date = new Date(version.createdAt);
                return (
                  <li key={version.versionNumber} className="border-t border-border-light">
                    <div className="flex items-center gap-2 px-3">
                      {onCompare && (
                        <input
                          type="checkbox"
                          className="size-4 shrink-0"
                          checked={picks.includes(version.versionNumber)}
                          onChange={() => togglePick(version.versionNumber)}
                          aria-label={localize('com_ui_ontology_version_compare_pick', { version: version.versionNumber })}
                        />
                      )}
                      <button type="button" className={rowClass} onClick={() => select(String(version.versionNumber))}
                        aria-current={version.versionNumber === selectedVersion || undefined}>
                        <span className="break-all font-semibold">{version.yamlVersion || localize('com_ui_ontology_version_unspecified')}</span>
                        {version.versionNumber === activeVersion && (
                          <span className="shrink-0 rounded-full bg-morandi-sage-100 px-2 py-0.5 text-xs font-medium text-morandi-sage-700 dark:bg-morandi-sage-700 dark:text-morandi-sage-50">
                            {localize('com_ui_ontology_version_active')}
                          </span>
                        )}
                        <span className="text-xs text-text-secondary">{localize(sourceKeys[version.source])}</span>
                        <time dateTime={version.createdAt} className="ml-auto text-right text-xs text-text-secondary">
                          {Number.isNaN(date.getTime()) ? version.createdAt : date.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}
                        </time>
                        {version.versionNumber === selectedVersion && <Check aria-hidden="true" className="size-4 text-primary" />}
                      </button>
                    </div>
                    {version.changeDescription && <VersionNote text={version.changeDescription} />}
                  </li>
                );
              })}
            </ul>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
