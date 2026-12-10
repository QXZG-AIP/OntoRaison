import { usePendingForm } from '../pendingForms';
import { useEffect, useMemo, useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { TOntologyProduct } from 'librechat-data-provider';
import { createOntologyProductGroup } from './create';
import { relationsAmong } from './subgraph';
import { useLocalize } from '~/hooks';

type ProductGroupDialogProps = {
  open: boolean;
  entityNames: string[];
  source: string;
  onClose: () => void;
  onCreated: (product: TOntologyProduct) => void;
};

export default function ProductGroupDialog({
  open,
  entityNames,
  source,
  onClose,
  onCreated,
}: ProductGroupDialogProps) {
  const localize = useLocalize();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');

  useEffect(() => {
    if (!open) {
      return;
    }
    setCode('');
    setName('');
  }, [open]);

  usePendingForm(open && Boolean(code || name));

  const relationCount = useMemo(
    () => relationsAmong(source, entityNames).length,
    [entityNames, source],
  );

  const apply = () => {
    if (entityNames.length === 0) {
      return;
    }
    const productCode = code.trim() || `P-${String(Date.now()).slice(-4)}`;
    const product = createOntologyProductGroup({
      code: productCode,
      name: name.trim() || `${productCode} ${localize('com_ui_ontology_product_default_suffix')}`,
      entityNames,
    });
    onCreated(product);
    onClose();
  };

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize('com_ui_ontology_product_create_title')}
        className="w-11/12 max-w-md"
        main={
          <div className="space-y-4 text-sm">
            <label className="block space-y-1.5">
              <span className="text-text-secondary">{localize('com_ui_ontology_product_code')}</span>
              <input
                value={code}
                placeholder="P-0001"
                onChange={(event) => setCode(event.target.value)}
                className="min-h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-text-primary"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-text-secondary">{localize('com_ui_ontology_product_name')}</span>
              <input
                value={name}
                placeholder={localize('com_ui_ontology_product_name')}
                onChange={(event) => setName(event.target.value)}
                className="min-h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-text-primary"
              />
            </label>
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-surface-secondary p-3 text-xs">
              <div>
                <p className="text-text-tertiary">{localize('com_ui_ontology_stat_entities')}</p>
                <p className="text-base font-semibold tabular-nums">{entityNames.length}</p>
              </div>
              <div>
                <p className="text-text-tertiary">
                  {localize('com_ui_ontology_stat_relationships')}
                </p>
                <p className="text-base font-semibold tabular-nums">{relationCount}</p>
              </div>
            </div>
            <p className="text-xs text-text-secondary">{localize('com_ui_ontology_product_create_hint')}</p>
          </div>
        }
        selection={{
          selectHandler: apply,
          selectText: localize('com_ui_ontology_product_create_confirm'),
        }}
      />
    </OGDialog>
  );
}
