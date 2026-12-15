import { usePendingForm } from './pendingForms';
import { useEffect, useId, useState } from 'react';
import { Button, OGDialog, OGDialogTemplate, Spinner } from '@librechat/client';
import { useLocalize } from '~/hooks';

export type OntologyNameDialogProps = {
  open: boolean;
  title: string;
  label: string;
  initialValue: string;
  placeholder?: string;
  error?: string;
  confirmLabel?: string;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: (name: string) => void;
};

export default function OntologyNameDialog({
  open,
  title,
  label,
  initialValue,
  placeholder = label,
  error,
  confirmLabel,
  isLoading = false,
  onClose,
  onConfirm,
}: OntologyNameDialogProps) {
  const localize = useLocalize();
  const inputId = useId();
  const [value, setValue] = useState(initialValue);

  useEffect(() => {
    if (!open) {
      return;
    }
    setValue(initialValue);
  }, [initialValue, open]);

  usePendingForm(open && value !== initialValue);

  const trimmed = value.trim();
  const canSubmit = trimmed.length > 0 && !isLoading;

  return (
    <OGDialog open={open} onOpenChange={(nextOpen) => !nextOpen && !isLoading && onClose()}>
      <OGDialogTemplate
        title={title}
        className="w-11/12 max-w-md"
        main={
          <div className="space-y-2">
            <label htmlFor={inputId} className="block text-sm text-text-secondary">
              {label}
            </label>
            <input
              id={inputId}
              type="text"
              autoFocus
              value={value}
              placeholder={placeholder}
              disabled={isLoading}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && canSubmit) {
                  event.preventDefault();
                  onConfirm(trimmed);
                }
              }}
              className="h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            />
            {error && <p role="alert" className="text-xs text-text-destructive">{error}</p>}
          </div>
        }
        selection={
          <Button type="button" disabled={!canSubmit} onClick={() => onConfirm(trimmed)}>
            {isLoading ? <Spinner /> : (confirmLabel ?? localize('com_ui_confirm'))}
          </Button>
        }
      />
    </OGDialog>
  );
}
