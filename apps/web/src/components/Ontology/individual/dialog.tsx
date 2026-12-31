import { usePendingForm } from '../pendingForms';
import { useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { OntologyIndividual } from '../model';
import { HintTip } from '../HintTip';
import { isValidOntologyIdentifier } from '../issues';
import SearchableSelect from '../SearchableSelect';
import { useLocalize } from '~/hooks';

export type IndividualDraft = Pick<
  OntologyIndividual,
  'name' | 'displayName' | 'description' | 'typeRef'
>;

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-primary focus:ring-1 focus:ring-primary';

function toDraft(individual: OntologyIndividual, isNew: boolean): IndividualDraft {
  return {
    name: isNew ? '' : individual.name,
    displayName: isNew ? '' : individual.displayName,
    description: isNew ? '' : individual.description,
    typeRef: individual.typeRef,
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
  required?: boolean;
}) {
  const localize = useLocalize();
  const invalid = identifier && value.trim().length > 0 && !isValidOntologyIdentifier(value);
  const borderClass = invalid ? 'border-border-destructive focus:border-border-destructive' : '';
  return (
    <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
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
          className={`${INPUT} resize-none py-2 leading-5 ${borderClass}`}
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

/** Editor for a top-level named individual; edits stay local until saved. */
export function IndividualDialog({
  open,
  isNew,
  individual,
  classes,
  error,
  onClose,
  onSave,
  onErrorClear,
}: {
  open: boolean;
  isNew: boolean;
  individual: OntologyIndividual | null;
  classes: Array<{ name: string; displayName: string }>;
  error: string;
  onClose: () => void;
  onSave: (draft: IndividualDraft) => void;
  onErrorClear?: () => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<IndividualDraft | null>(null);
  const [session, setSession] = useState('');
  const [formError, setFormError] = useState('');
  const sessionKey = open && individual ? individual.name : '';
  if (session !== sessionKey) {
    setSession(sessionKey);
    setDraft(sessionKey && individual ? toDraft(individual, isNew) : null);
    setFormError('');
  }

  usePendingForm(
    Boolean(open && draft && individual && JSON.stringify(draft) !== JSON.stringify(toDraft(individual, isNew))),
  );

  if (!individual || !draft) {
    return null;
  }

  const update = <K extends keyof IndividualDraft>(key: K, value: IndividualDraft[K]) => {
    setFormError('');
    onErrorClear?.();
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };

  const typeOptions = classes.map((item) => ({
    value: item.name,
    label: item.displayName && item.displayName !== item.name ? `${item.displayName} (${item.name})` : item.name,
  }));
  if (draft.typeRef && !typeOptions.some((item) => item.value === draft.typeRef)) {
    typeOptions.unshift({ value: draft.typeRef, label: draft.typeRef });
  }

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize(
          isNew ? 'com_ui_ontology_individual_create' : 'com_ui_ontology_individual_edit',
        )}
        className="h-[min(34rem,90vh)] w-[calc(100%_-_2rem)] max-w-[calc(100%_-_2rem)] sm:w-[38rem]"
        main={
          <div className="flex min-h-0 flex-col gap-3">
            <TextField
              label={localize('com_ui_ontology_internal_name')}
              value={draft.name}
              placeholder={isNew ? individual.name : undefined}
              onChange={(value) => update('name', value)}
              mono
              identifier
              required
            />
            <TextField
              label={localize('com_ui_ontology_display_name')}
              value={draft.displayName}
              placeholder={isNew ? individual.displayName : undefined}
              onChange={(value) => update('displayName', value)}
            />
            <div className="space-y-1.5 text-xs font-medium text-text-secondary">
              <span>{localize('com_ui_ontology_individual_type')}</span>
              <SearchableSelect
                value={draft.typeRef}
                options={typeOptions}
                label={localize('com_ui_ontology_individual_type')}
                placeholder={localize('com_ui_select')}
                searchPlaceholder={localize('com_ui_ontology_search_options')}
                noResults={localize('com_ui_ontology_no_matching_options')}
                onValueChange={(value) => update('typeRef', value)}
                required
              />
            </div>
            <TextField
              label={localize('com_ui_description')}
              hint={localize('com_ui_ontology_description_hint')}
              value={draft.description}
              placeholder={isNew ? individual.description : undefined}
              onChange={(value) => update('description', value)}
              rows={6}
            />
            {(formError || error) && (
              <p className="shrink-0 rounded-lg border border-border-destructive bg-surface-destructive/10 p-3 text-xs leading-5 text-text-destructive">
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
            if (!draft.typeRef.trim()) {
              setFormError(localize('com_ui_ontology_individual_needs_type'));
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
