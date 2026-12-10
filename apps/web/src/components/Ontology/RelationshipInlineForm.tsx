import { useState } from 'react';
import EntitySelect from './EntitySelect';
import { ONTOLOGY_CARDINALITIES } from '@ontology/shared';
import { HintTip } from './HintTip';
import { isValidOntologyIdentifier } from './issues';
import type { RelationshipDraft } from './RelationshipDialog';
import { useLocalize } from '~/hooks';

type ClassOption = { name: string; displayName: string };

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary';

function SidebarField({
  label,
  value,
  onChange,
  rows,
  mono = false,
  hint,
  identifier = false,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  mono?: boolean;
  hint?: string;
  identifier?: boolean;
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
          placeholder={label}
          rows={rows}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} resize-y py-2 leading-5 ${borderClass}`}
        />
      ) : (
        <input
          value={value}
          placeholder={label}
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

/**
 * New-relationship fields rendered directly in the selection sidebar, using the
 * same panel-level form layout as the add-property/add-function forms. The panel
 * header and Save/Cancel footer stay in the Inspector.
 */
export default function RelationshipInlineForm({
  formId,
  initialSource,
  classes,
  error,
  onDraftChange,
  onSubmit,
  onCancel,
}: {
  formId: string;
  initialSource: string;
  classes: ClassOption[];
  error: string;
  onDraftChange: (draft: RelationshipDraft | null) => void;
  onSubmit: (draft: RelationshipDraft) => void;
  onCancel: () => void;
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<RelationshipDraft>({
    name: '',
    displayName: '',
    from: initialSource,
    to: '',
    cardinality: '',
    description: '',
  });
  const [localError, setLocalError] = useState('');

  const update = <K extends keyof RelationshipDraft>(key: K, value: RelationshipDraft[K]) => {
    setLocalError('');
    const next = { ...draft, [key]: value };
    setDraft(next);
    onDraftChange(next.name || next.displayName || next.description || next.to || next.cardinality ||
      next.from !== initialSource ? next : null);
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
    onSubmit({ ...draft, name, from: draft.from.trim(), to: draft.to.trim() });
  };

  const shownError = localError || error;
  const options = [
    ...classes,
    ...Array.from(new Set([draft.from, draft.to]))
      .filter((name) => name && !classes.some((item) => item.name === name))
      .map((name) => ({ name, displayName: name })),
  ];

  return (
    <form
      id={formId}
      className="space-y-4"
      aria-label={localize('com_ui_ontology_relationship_create')}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <SidebarField
        label={localize('com_ui_ontology_internal_name')}
        value={draft.name}
        onChange={(value) => update('name', value)}
        mono
        identifier
        required
      />
      <SidebarField
        label={localize('com_ui_ontology_display_name')}
        value={draft.displayName}
        onChange={(value) => update('displayName', value)}
      />
      <EntitySelect
        entities={options}
        endpoint="from"
        value={draft.from}
        onValueChange={(value) => update('from', value)}
      />
      <EntitySelect
        entities={options}
        endpoint="to"
        value={draft.to}
        onValueChange={(value) => update('to', value)}
      />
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
      <SidebarField
        label={localize('com_ui_description')}
        hint={localize('com_ui_ontology_description_hint')}
        value={draft.description}
        onChange={(value) => update('description', value)}
        rows={5}
      />
      {shownError && (
        <p
          role="alert"
          className="rounded-lg border border-border-destructive bg-surface-destructive/10 p-3 text-xs leading-5 text-text-destructive"
        >
          {shownError}
        </p>
      )}
    </form>
  );
}
