import { useEffect, useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { usePendingForm } from '../pendingForms';
import { useLocalize } from '~/hooks';

type DomainCreateDialogProps = {
  open: boolean;
  entityNames: string[];
  onClose: () => void;
  onCreated: (name: string) => void;
};

/**
 * Names a new domain for the entities picked on the canvas. The domain itself
 * is nothing but a label, so confirming only hands the name back: the caller
 * writes `labels` into the ontology YAML for every picked class.
 */
export default function DomainCreateDialog({
  open,
  entityNames,
  onClose,
  onCreated,
}: DomainCreateDialogProps) {
  const localize = useLocalize();
  const [name, setName] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }
    setName('');
  }, [open]);

  usePendingForm(open && Boolean(name));

  const apply = () => {
    const trimmed = name.trim();
    if (!trimmed || entityNames.length === 0) {
      return;
    }
    onCreated(trimmed);
    onClose();
  };

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_ontology_domain_create_title')}
        className="w-11/12 max-w-md"
        main={
          <div className="space-y-4 text-sm">
            <label className="block space-y-1.5">
              <span className="text-text-secondary">{localize('com_ui_ontology_domain_name')}</span>
              <input
                value={name}
                placeholder={localize('com_ui_ontology_domain_name_placeholder')}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    apply();
                  }
                }}
                className="min-h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-text-primary"
              />
            </label>
            <div className="rounded-lg bg-surface-secondary p-3 text-xs">
              <p className="text-text-tertiary">{localize('com_ui_ontology_stat_entities')}</p>
              <p className="text-base font-semibold tabular-nums">{entityNames.length}</p>
            </div>
            <p className="text-xs text-text-secondary">
              {localize('com_ui_ontology_domain_create_hint')}
            </p>
          </div>
        }
        selection={{
          selectHandler: apply,
          selectText: localize('com_ui_ontology_domain_create_confirm'),
        }}
      />
    </OGDialog>
  );
}
