import { useEffect, useMemo, useState } from 'react';
import { Button, OGDialog, OGDialogTemplate } from '@librechat/client';
import type {
  ConflictResolution,
  ConflictResolutionMap,
  ImportStrategy,
  OntologyNameConflict,
} from './transfer';
import { conflictKey } from './transfer';
import { useLocalize } from '~/hooks';

type ImportDialogProps = {
  open: boolean;
  conflicts: OntologyNameConflict[];
  onClose: () => void;
  onConfirm: (strategy: ImportStrategy, resolutions: ConflictResolutionMap) => void;
};

export default function ImportDialog({ open, conflicts, onClose, onConfirm }: ImportDialogProps) {
  const localize = useLocalize();
  const [step, setStep] = useState<'strategy' | 'conflicts'>('strategy');
  const [strategy, setStrategy] = useState<ImportStrategy>('overwrite');
  const [resolutions, setResolutions] = useState<ConflictResolutionMap>({});

  const defaults = useMemo(() => {
    const next: ConflictResolutionMap = {};
    for (const conflict of conflicts) {
      next[conflictKey(conflict.kind, conflict.name)] = 'rename';
    }
    return next;
  }, [conflicts]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setStep('strategy');
    setStrategy('overwrite');
    setResolutions({});
  }, [open]);

  const activeResolutions = Object.keys(resolutions).length > 0 ? resolutions : defaults;

  const applyStrategy = () => {
    if (strategy === 'merge' && conflicts.length > 0) {
      setResolutions(defaults);
      setStep('conflicts');
      return;
    }
    onConfirm(strategy, {});
  };

  const applyConflicts = () => {
    onConfirm('merge', activeResolutions);
  };

  const setAll = (resolution: ConflictResolution) => {
    const next: ConflictResolutionMap = {};
    for (const conflict of conflicts) {
      next[conflictKey(conflict.kind, conflict.name)] = resolution;
    }
    setResolutions(next);
  };

  return (
    <OGDialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <OGDialogTemplate
        className="w-11/12 max-w-lg"
        title={
          step === 'strategy'
            ? localize('com_ui_ontology_import_strategy_title')
            : localize('com_ui_ontology_import_conflict_title')
        }
        main={
          step === 'strategy' ? (
            <div className="space-y-3 text-sm text-text-primary">
              <p className="text-text-secondary">{localize('com_ui_ontology_import_strategy_hint')}</p>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border-light p-3 hover:bg-surface-hover">
                <input
                  type="radio"
                  name="ontology-import-strategy"
                  className="mt-1"
                  checked={strategy === 'overwrite'}
                  onChange={() => setStrategy('overwrite')}
                />
                <span>
                  <span className="block font-medium">
                    {localize('com_ui_ontology_import_overwrite')}
                  </span>
                  <span className="mt-1 block text-xs text-text-secondary">
                    {localize('com_ui_ontology_import_overwrite_hint')}
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border-light p-3 hover:bg-surface-hover">
                <input
                  type="radio"
                  name="ontology-import-strategy"
                  className="mt-1"
                  checked={strategy === 'merge'}
                  onChange={() => setStrategy('merge')}
                />
                <span>
                  <span className="block font-medium">
                    {localize('com_ui_ontology_import_merge')}
                  </span>
                  <span className="mt-1 block text-xs text-text-secondary">
                    {localize('com_ui_ontology_import_merge_hint')}
                  </span>
                </span>
              </label>
            </div>
          ) : (
            <div className="space-y-3 text-sm text-text-primary">
              <p className="text-text-secondary">{localize('com_ui_ontology_import_conflict_hint')}</p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAll('replace')}>
                  {localize('com_ui_ontology_import_replace_all')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setAll('rename')}>
                  {localize('com_ui_ontology_import_rename_all')}
                </Button>
              </div>
              <ul className="max-h-64 space-y-2 overflow-y-auto">
                {conflicts.map((conflict) => {
                  const key = conflictKey(conflict.kind, conflict.name);
                  const value = activeResolutions[key] ?? 'rename';
                  return (
                    <li
                      key={key}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-border-light px-3 py-2"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-xs">
                        {conflict.kind === 'class'
                          ? localize('com_ui_ontology_import_conflict_class', {
                              name: conflict.name,
                            })
                          : localize('com_ui_ontology_import_conflict_relationship', {
                              name: conflict.name,
                            })}
                      </span>
                      <select
                        className="rounded-md border border-border-light bg-presentation px-2 py-1 text-xs"
                        value={value}
                        onChange={(event) =>
                          setResolutions((current) => ({
                            ...current,
                            [key]: event.target.value as ConflictResolution,
                          }))
                        }
                        aria-label={localize('com_ui_ontology_import_conflict_action', {
                          name: conflict.name,
                        })}
                      >
                        <option value="replace">{localize('com_ui_ontology_import_replace')}</option>
                        <option value="rename">{localize('com_ui_ontology_import_rename')}</option>
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        }
        leftButtons={
          step === 'conflicts' ? (
            <Button type="button" variant="outline" onClick={() => setStep('strategy')}>
              {localize('com_ui_back')}
            </Button>
          ) : undefined
        }
        selection={{
          selectHandler: step === 'strategy' ? applyStrategy : applyConflicts,
          selectClasses: 'bg-primary text-primary-foreground hover:opacity-90',
          selectText:
            step === 'strategy'
              ? localize('com_ui_continue')
              : localize('com_ui_ontology_import_apply'),
        }}
      />
    </OGDialog>
  );
}
