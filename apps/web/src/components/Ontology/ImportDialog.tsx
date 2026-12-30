import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { useLocalize } from '~/hooks';

type ImportDialogProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export default function ImportDialog({ open, onClose, onConfirm }: ImportDialogProps) {
  const localize = useLocalize();

  return (
    <OGDialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <OGDialogTemplate
        className="w-11/12 max-w-lg"
        title={localize('com_ui_ontology_import_strategy_title')}
        main={
          <div className="space-y-3 text-sm text-text-primary">
            <div className="rounded-lg border border-border-light p-3">
              <span className="block font-medium">
                {localize('com_ui_ontology_import_overwrite')}
              </span>
              <span className="mt-1 block text-xs text-text-secondary">
                {localize('com_ui_ontology_import_overwrite_hint')}
              </span>
            </div>
          </div>
        }
        selection={{
          selectHandler: onConfirm,
          selectClasses: 'bg-primary text-primary-foreground hover:opacity-90',
          selectText: localize('com_ui_ontology_import_apply'),
        }}
      />
    </OGDialog>
  );
}
