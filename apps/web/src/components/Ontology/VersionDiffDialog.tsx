import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { DiffEditor } from '@monaco-editor/react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { TOntologyVersionDiff } from 'librechat-data-provider';

export type VersionDiffDialogProps = {
  open: boolean;
  diff: TOntologyVersionDiff;
  onClose: () => void;
};

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

/**
 * Read-only comparison of two saved ontology versions.
 *
 * The API already normalized both bodies, so this component only renders them —
 * deliberately modelled on `OntologyConflictDialog` so the two diffs in the
 * product read the same way. Tabs switch between the ontology and the binding
 * snapshot that shipped with each version; an empty binding side is reported
 * rather than rendered as an empty editor.
 */
export default function VersionDiffDialog({ open, diff, onClose }: VersionDiffDialogProps) {
  const localize = useLocalize();
  const [tab, setTab] = useState<'ontology' | 'binding'>('ontology');

  const version = tab === 'ontology' ? diff.ontology.version : diff.binding.version;
  const against = tab === 'ontology' ? diff.ontology.against : diff.binding.against;
  const missingBinding = tab === 'binding' && (version === '' || against === '');
  const unchanged = !missingBinding && version === against;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          role="dialog"
          className="fixed left-1/2 top-1/2 z-50 flex h-[80vh] w-[min(1100px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-xl"
        >
          <div className="border-b border-border-light px-4 py-3">
            <Dialog.Title className="text-base font-semibold">
              {localize('com_ui_ontology_diff_title', { version: diff.version.versionNumber })}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs text-text-secondary">
              {localize('com_ui_ontology_diff_description', {
                version: diff.version.versionNumber,
                against: diff.against.versionNumber,
              })}
            </Dialog.Description>
          </div>
          <div className="flex gap-1 border-b border-border-light px-3 py-2" role="tablist">
            {(['ontology', 'binding'] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={tab === item}
                onClick={() => setTab(item)}
                className={cn(
                  'min-h-8 rounded-md px-3 text-sm',
                  tab === item ? 'bg-surface-secondary text-text-primary' : 'text-text-secondary',
                )}
              >
                {item === 'ontology' ? 'aol.yaml' : 'binding.yaml'}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 border-b border-border-light px-4 py-2 text-xs text-text-secondary">
            <span>
              {localize('com_ui_ontology_diff_side_against', { against: diff.against.versionNumber })}
              {diff.against.changeDescription
                ? ` · ${diff.against.changeDescription}`
                : ''}
              {` · ${formatDate(diff.against.createdAt)}`}
            </span>
            <span>
              {localize('com_ui_ontology_diff_side_version', { version: diff.version.versionNumber })}
              {diff.version.changeDescription
                ? ` · ${diff.version.changeDescription}`
                : ''}
              {` · ${formatDate(diff.version.createdAt)}`}
            </span>
          </div>
          <div className="min-h-0 flex-1">
            {missingBinding ? (
              <div className="flex h-full items-center justify-center px-6 text-center text-sm text-text-secondary">
                {localize('com_ui_ontology_diff_binding_missing')}
              </div>
            ) : unchanged ? (
              <div className="flex h-full items-center justify-center text-sm text-text-secondary">
                {localize('com_ui_ontology_diff_no_changes')}
              </div>
            ) : (
              <DiffEditor
                keepCurrentOriginalModel
                keepCurrentModifiedModel
                onMount={(editor) => {
                  const model = editor.getModel();
                  editor.onDidDispose(() => {
                    // Dispose the models after Monaco has detached both inner editors.
                    queueMicrotask(() => {
                      model?.original.dispose();
                      model?.modified.dispose();
                    });
                  });
                }}
                original={against}
                modified={version}
                language="yaml"
                theme="vs"
                options={{ readOnly: true, renderSideBySide: true, automaticLayout: true, minimap: { enabled: false } }}
                height="100%"
              />
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-border-light px-4 py-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-8 rounded-md px-3 text-sm text-text-primary hover:bg-surface-hover focus-visible:outline-primary"
            >
              {localize('com_ui_ontology_diff_close')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}