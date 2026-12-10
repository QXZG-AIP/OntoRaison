import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { DiffEditor } from '@monaco-editor/react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { formatBindingYaml } from './binding/model';
import { formatOntologyYaml } from './model';

export type ConflictDialogProps = {
  open: boolean;
  retrySave: boolean;
  remote: {
    content: string;
    bindingContent: string | null;
    revision: number;
    bindingRevision: number;
  };
  local: { content: string; bindingContent: string | null };
  onUseRemote: () => void;
  onUseCache: () => void;
};

function normalizeOntology(source: string): string {
  try {
    return formatOntologyYaml(source);
  } catch {
    return source;
  }
}

function normalizeBinding(source: string): string {
  try {
    return formatBindingYaml(source);
  } catch {
    return source;
  }
}

export default function OntologyConflictDialog({
  open,
  retrySave,
  remote,
  local,
  onUseRemote,
  onUseCache,
}: ConflictDialogProps) {
  const localize = useLocalize();
  const [tab, setTab] = useState<'ontology' | 'binding'>('ontology');
  const remoteContent =
    tab === 'ontology'
      ? normalizeOntology(remote.content)
      : normalizeBinding(remote.bindingContent ?? '');
  const localContent =
    tab === 'ontology'
      ? normalizeOntology(local.content)
      : normalizeBinding(local.bindingContent ?? '');
  const unchanged = remoteContent === localContent;

  return (
    <Dialog.Root open={open} onOpenChange={() => undefined}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          role="dialog"
          className="fixed left-1/2 top-1/2 z-50 flex h-[80vh] w-[min(1100px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-xl"
        >
          <div className="border-b border-border-light px-4 py-3">
            <Dialog.Title className="text-base font-semibold">
              {localize('com_ui_ontology_conflict_title')}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs text-text-secondary">
              {localize(retrySave ? 'com_ui_ontology_conflict_retry_hint' : 'com_ui_ontology_conflict_hint', {
                revision: remote.revision,
                bindingRevision: remote.bindingRevision,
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
            <span>{localize('com_ui_ontology_conflict_side_remote')}</span>
            <span>{localize('com_ui_ontology_conflict_side_cache')}</span>
          </div>
          <div className="min-h-0 flex-1">
            {unchanged ? (
              <div className="flex h-full items-center justify-center text-sm text-text-secondary">
                {localize('com_ui_ontology_conflict_no_changes')}
              </div>
            ) : (
              <DiffEditor
                original={remoteContent}
                modified={localContent}
                language="yaml"
                theme="vs"
                options={{ readOnly: true, renderSideBySide: true, minimap: { enabled: false } }}
                height="100%"
              />
            )}
          </div>
          <div className="flex justify-end gap-2 border-t border-border-light px-4 py-3">
            <button
              type="button"
              onClick={onUseRemote}
              className="min-h-9 cursor-pointer rounded-md border border-border-light px-4 text-sm"
            >
              {localize('com_ui_ontology_conflict_use_remote')}
            </button>
            <button
              type="button"
              onClick={onUseCache}
              className="min-h-9 cursor-pointer rounded-md bg-primary px-4 text-sm text-primary-foreground"
            >
              {localize(retrySave ? 'com_ui_ontology_conflict_overwrite_save' : 'com_ui_ontology_conflict_use_cache')}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
