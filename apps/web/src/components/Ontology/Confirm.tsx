import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { ReactNode } from 'react';
import { useLocalize } from '~/hooks';

export type OntologyConfirmProps = {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export default function OntologyConfirm({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  isLoading = false,
  onClose,
  onConfirm,
}: OntologyConfirmProps) {
  const localize = useLocalize();

  return (
    <OGDialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <OGDialogTemplate
        title={title}
        className="w-11/12 max-w-md"
        focusCancel={destructive}
        main={
          <div className="max-h-60 overflow-y-auto pr-1 text-sm text-text-primary [overflow-wrap:anywhere]">
            {typeof description === 'string' ? (
              <p className="whitespace-pre-wrap break-words">{description}</p>
            ) : (
              description
            )}
          </div>
        }
        selection={{
          selectHandler: onConfirm,
          selectText: confirmLabel ?? localize('com_ui_confirm'),
          isLoading,
          selectClasses: destructive
            ? 'bg-morandi-rose-500 text-white hover:bg-morandi-rose-700 dark:hover:bg-morandi-rose-700'
            : undefined,
        }}
      />
    </OGDialog>
  );
}
