import { usePendingForm } from '../pendingForms';
import { useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { OntologyStandard } from '../model';
import { HintTip } from '../HintTip';
import { isValidOntologyIdentifier } from '../issues';
import { useLocalize } from '~/hooks';

export type StandardDraft = Pick<
  OntologyStandard,
  'name' | 'displayName' | 'description' | 'definition'
>;

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-primary focus:ring-1 focus:ring-primary';

function toDraft(standard: OntologyStandard, isNew: boolean): StandardDraft {
  return {
    name: isNew ? '' : standard.name,
    displayName: isNew ? '' : standard.displayName,
    description: isNew ? '' : standard.description,
    definition: isNew ? '' : standard.definition,
  };
}

function TextField({
  label,
  value,
  onChange,
  rows,
  mono = false,
  hint,
  identifier = false,
  placeholder,
  fill = false,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  mono?: boolean;
  hint?: string;
  identifier?: boolean;
  placeholder?: string;
  fill?: boolean;
  required?: boolean;
}) {
  const localize = useLocalize();
  const invalid = identifier && value.trim().length > 0 && !isValidOntologyIdentifier(value);
  const borderClass = invalid ? 'border-border-destructive focus:border-border-destructive' : '';
  return (
    <label
      className={`block space-y-1.5 text-xs font-medium text-text-secondary ${
        fill ? 'md:flex md:min-h-0 md:flex-1 md:flex-col' : ''
      }`}
    >
      <span className="flex items-center gap-1">
        {label}
        {required && (
          <span className="text-text-destructive" aria-hidden="true">
            *
          </span>
        )}
        {hint && <HintTip text={hint} />}
      </span>
      {rows ? (
        <textarea
          value={value}
          rows={rows}
          placeholder={placeholder || label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} resize-none py-2 leading-5 ${fill ? 'md:min-h-24 md:flex-1' : ''} ${borderClass}`}
        />
      ) : (
        <input
          value={value}
          placeholder={placeholder || label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} h-10 ${mono ? 'font-mono' : ''} ${borderClass}`}
        />
      )}
      {invalid && (
        <span className="block font-normal leading-5 text-text-destructive">
          {localize('com_ui_ontology_identifier_invalid')}
        </span>
      )}
    </label>
  );
}

/** Large editor for a top-level standard; edits stay local until saved. */
export function StandardDialog({
  open,
  isNew,
  standard,
  error,
  onClose,
  onSave,
  onErrorClear,
}: {
  open: boolean;
  isNew: boolean;
  standard: OntologyStandard | null;
  error: string;
  onClose: () => void;
  onSave: (draft: StandardDraft) => void;
  onErrorClear?: () => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<StandardDraft | null>(null);
  const [session, setSession] = useState('');
  const [formError, setFormError] = useState('');
  const sessionKey = open && standard ? standard.name : '';
  if (session !== sessionKey) {
    setSession(sessionKey);
    setDraft(sessionKey && standard ? toDraft(standard, isNew) : null);
    setFormError('');
  }

  usePendingForm(Boolean(open && draft && standard && JSON.stringify(draft) !== JSON.stringify(toDraft(standard, isNew))));

  if (!standard || !draft) {
    return null;
  }

  const update = <K extends keyof StandardDraft>(key: K, value: StandardDraft[K]) => {
    setFormError('');
    onErrorClear?.();
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };


  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize(
          isNew ? 'com_ui_ontology_standard_create' : 'com_ui_ontology_standard_edit',
        )}
        className="h-[min(34rem,90vh)] w-[calc(100%_-_2rem)] max-w-[calc(100%_-_2rem)] sm:w-[38rem] md:w-[46rem] lg:w-[56rem]"
        main={
          <div className="flex min-h-0 flex-col gap-3 md:h-full">
            <div className="grid min-h-0 gap-5 md:flex-1 md:grid-cols-2">
              <div className="flex min-h-0 flex-col gap-3">
                <TextField
                  label={localize('com_ui_ontology_internal_name')}
                  value={draft.name}
                  placeholder={isNew ? standard.name : undefined}
                  onChange={(value) => update('name', value)}
                  mono
                  identifier
                  required
                />
                <TextField
                  label={localize('com_ui_ontology_display_name')}
                  value={draft.displayName}
                  placeholder={isNew ? standard.displayName : undefined}
                  onChange={(value) => update('displayName', value)}
                  required
                />
                <TextField
                  label={localize('com_ui_description')}
                  hint={localize('com_ui_ontology_description_hint')}
                  value={draft.description}
                  placeholder={isNew ? standard.description : undefined}
                  onChange={(value) => update('description', value)}
                  rows={8}
                  fill
                />
              </div>
              <div className="flex min-h-0 flex-col gap-3">
                <TextField
                  label={localize('com_ui_ontology_definition')}
                  value={draft.definition}
                  placeholder={isNew ? standard.definition : undefined}
                  onChange={(value) => update('definition', value)}
                  rows={14}
                  fill
                />
              </div>
            </div>
            {(formError || error) && (
              <p className="shrink-0 bg-surface-destructive/10 rounded-lg border border-border-destructive p-3 text-xs leading-5 text-text-destructive">
                {formError || error}
              </p>
            )}
          </div>
        }
        selection={{
          selectHandler: () => {
            if (!draft.name.trim()) {
              setFormError(localize('com_ui_ontology_name_required'));
              return;
            }
            if (!isValidOntologyIdentifier(draft.name)) {
              setFormError(localize('com_ui_ontology_identifier_invalid'));
              return;
            }
            if (!draft.displayName.trim()) {
              setFormError(localize('com_ui_ontology_display_name_required'));
              return;
            }
            onSave({ ...draft, name: draft.name.trim() });
          },
          selectText: localize('com_ui_confirm'),
        }}
      />
    </OGDialog>
  );
}
