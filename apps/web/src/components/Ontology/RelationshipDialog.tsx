import { usePendingForm } from './pendingForms';
import { useState } from 'react';
import EntitySelect from './EntitySelect';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import { ONTOLOGY_CARDINALITIES } from '@ontology/shared';
import type { OntologyRelationship } from './model';
import { HintTip } from './HintTip';
import { isValidOntologyIdentifier } from './issues';
import { useLocalize } from '~/hooks';

export type RelationshipDraft = {
  name: string;
  displayName: string;
  from: string;
  to: string;
  cardinality: string;
  description: string;
};

type ClassOption = { name: string; displayName: string };

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary';

function toDraft(relationship: OntologyRelationship, isNew: boolean): RelationshipDraft {
  return {
    name: isNew ? '' : relationship.name,
    displayName: isNew ? '' : relationship.displayName,
    from: relationship.from,
    to: relationship.to,
    cardinality: relationship.cardinality,
    description: relationship.description,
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
  autoFocus = false,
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
  autoFocus?: boolean;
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
          placeholder={placeholder ?? label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} resize-y py-2 leading-5 ${borderClass}`}
        />
      ) : (
        <input
          autoFocus={autoFocus}
          value={value}
          placeholder={placeholder}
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

/** Editor opened as soon as two classes are connected. Edits stay local until saved. */
export default function RelationshipDialog({
  open,
  isNew,
  relationship,
  initialSource,
  classes,
  error,
  onClose,
  onSave,
  onErrorClear,
}: {
  open: boolean;
  isNew: boolean;
  relationship: OntologyRelationship | null;
  initialSource?: string;
  classes: ClassOption[];
  error: string;
  onClose: () => void;
  onSave: (draft: RelationshipDraft) => void;
  onErrorClear?: () => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<RelationshipDraft | null>(null);
  const [localError, setLocalError] = useState('');
  const [session, setSession] = useState('');
  const sessionKey = !open ? '' : relationship ? `${relationship.definitionName}:${relationship.id}` : initialSource ? `new:${initialSource}` : '';
  const initialDraft = !sessionKey ? null : relationship ? toDraft(relationship, isNew) : {
      name: '', displayName: '', from: initialSource ?? '', to: '', cardinality: '', description: '',
    };
  if (session !== sessionKey) {
    setSession(sessionKey);
    setDraft(initialDraft);
    setLocalError('');
  }

  usePendingForm(Boolean(open && draft && JSON.stringify(draft) !== JSON.stringify(initialDraft)));

  if (!draft) {
    return null;
  }

  const update = <K extends keyof RelationshipDraft>(key: K, value: RelationshipDraft[K]) => {
    setLocalError('');
    onErrorClear?.();
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  };

  const submit = () => {
    const name = draft.name.trim();
    if (!name || !draft.from.trim() || !draft.to.trim()) {
      setLocalError(localize('com_ui_ontology_name_required'));
      return;
    }
    if (!isValidOntologyIdentifier(name)) {
      setLocalError(localize('com_ui_ontology_identifier_invalid'));
      return;
    }
    setLocalError('');
    onSave({ ...draft, name, from: draft.from.trim(), to: draft.to.trim() });
  };

  const shownError = localError || error;
  const options = [
    ...classes,
    ...Array.from(new Set([draft.from, draft.to]))
      .filter((name) => name && !classes.some((item) => item.name === name))
      .map((name) => ({ name, displayName: name })),
  ];

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize(
          isNew ? 'com_ui_ontology_relationship_create' : 'com_ui_ontology_relationship_edit',
        )}
        className="w-11/12 max-w-xl"
        main={
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={localize('com_ui_ontology_internal_name')}
                value={draft.name}
                onChange={(value) => update('name', value)}
                mono
                identifier
                required
                placeholder={localize('com_ui_ontology_internal_name_placeholder')}
                autoFocus={Boolean(initialSource)}
              />
              <TextField
                label={localize('com_ui_ontology_display_name')}
                value={draft.displayName}
                onChange={(value) => update('displayName', value)}
                placeholder={localize('com_ui_ontology_relationship_display_name_placeholder')}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <EntitySelect entities={options} endpoint="from" value={draft.from} required onValueChange={(value) => update('from', value)} />
              <EntitySelect entities={options} endpoint="to" value={draft.to} required onValueChange={(value) => update('to', value)} />
            </div>
            <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
              <span>{localize('com_ui_ontology_cardinality')}</span>
              <select
                value={draft.cardinality}
                onChange={(event) => update('cardinality', event.target.value)}
                className={`${INPUT} h-10`}
              >
                <option value="">{localize('com_ui_none')}</option>
                {ONTOLOGY_CARDINALITIES.map((item) => (
                  <option key={item} value={item}>
                    {localize(`com_ui_ontology_cardinality_${item.replaceAll('-', '_')}`)}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              label={localize('com_ui_description')}
              hint={localize('com_ui_ontology_description_hint')}
              value={draft.description}
              onChange={(value) => update('description', value)}
              rows={3}
              placeholder={localize('com_ui_ontology_relationship_description_placeholder')}
            />
            {shownError && (
              <p className="rounded-lg border border-border-destructive bg-surface-destructive/10 p-3 text-xs leading-5 text-text-destructive">
                {shownError}
              </p>
            )}
          </div>
        }
        selection={{
          selectHandler: submit,
          selectText: localize('com_ui_confirm'),
        }}
      />
    </OGDialog>
  );
}
