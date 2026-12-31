import { usePendingForm } from '../pendingForms';
import { useEffect, useRef, useState } from 'react';
import { OGDialog, OGDialogTemplate } from '@librechat/client';
import type { OntologyDataProperty, OntologyMetric, OntologyMetricReferenceField, OntologyModel } from '../model';
import AliasInput from '../AliasInput';
import { MetricReferenceEditor } from './editor';
import { HintTip } from '../HintTip';
import { MentionTextarea } from '../mention';
import { isValidOntologyIdentifier } from '../issues';
import { useLocalize } from '~/hooks';
import { MetricTrialRun, type MetricTrialTable } from './trial';

export type MetricDraft = Pick<
  OntologyMetric,
  | 'name'
  | 'displayName'
  | 'aliases'
  | 'description'
  | 'guidance'
  | 'facts'
  | 'dimensions'
  | 'timeDimensions'
  | 'derivedFrom'
  | 'judgedBy'
>;

type TextFieldKey = 'name' | 'displayName' | 'description' | 'guidance';

const INPUT =
  'w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary';

function toDraft(metric: OntologyMetric, isNew: boolean): MetricDraft {
  return {
    name: isNew ? '' : metric.name,
    displayName: isNew ? '' : metric.displayName,
    aliases: isNew ? [] : [...(metric.aliases ?? [])],
    description: isNew ? '' : metric.description,
    guidance: isNew ? '' : metric.guidance,
    facts: metric.facts,
    dimensions: metric.dimensions,
    timeDimensions: metric.timeDimensions,
    derivedFrom: metric.derivedFrom,
    judgedBy: metric.judgedBy,
  };
}

function TextField({
  label,
  value,
  onChange,
  rows,
  mono = false,
  large = false,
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
  large?: boolean;
  hint?: string;
  identifier?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  const localize = useLocalize();
  const invalid = identifier && value.trim().length > 0 && !isValidOntologyIdentifier(value);
  const borderClass = invalid ? 'border-border-destructive focus:border-border-destructive' : '';
  return (
    <label
      className={`block space-y-1.5 text-xs font-medium text-text-secondary ${
        large ? 'flex min-h-0 flex-1 flex-col' : ''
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
          placeholder={placeholder ?? label}
          onChange={(event) => onChange(event.target.value)}
          aria-required={required || undefined}
          className={`${INPUT} py-2 leading-5 ${large ? 'min-h-72 flex-1 resize-y' : 'resize-y'} ${borderClass}`}
        />
      ) : (
        <input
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

/** Large editor for a top-level metric; edits stay local until saved. */
export function MetricDialog({
  open,
  isNew,
  metric,
  model,
  error,
  onClose,
  onSave,
  onErrorClear,
  /** Physical table bindings + the datasource to run the trial against. */
  trialTables,
  trialProperties,
}: {
  open: boolean;
  isNew: boolean;
  metric: OntologyMetric | null;
  model: OntologyModel;
  error: string;
  onClose: () => void;
  onSave: (draft: MetricDraft) => void;
  onErrorClear?: () => void;
  trialTables?: Record<string, MetricTrialTable>;
  trialProperties?: OntologyDataProperty[];
}) {
  const localize = useLocalize();
  const [draft, setDraft] = useState<MetricDraft | null>(metric ? toDraft(metric, isNew) : null);
  const [formError, setFormError] = useState('');
  const [touched, setTouched] = useState<Record<TextFieldKey, boolean>>({
    name: false,
    displayName: false,
    description: false,
    guidance: false,
  });
  const metricRef = useRef(metric);
  metricRef.current = metric;
  const metricName = metric?.name;

  useEffect(() => {
    const current = metricRef.current;
    if (open && current) {
      setDraft(toDraft(current, isNew));
      setFormError('');
      setTouched({ name: false, displayName: false, description: false, guidance: false });
    }
  }, [open, metricName, isNew]);

  usePendingForm(Boolean(open && draft && metric && JSON.stringify(draft) !== JSON.stringify(toDraft(metric, isNew))));

  if (!metric || !draft) {
    return null;
  }

  const update = <K extends keyof MetricDraft>(key: K, value: MetricDraft[K]) => {
    setFormError('');
    onErrorClear?.();
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    if (
      key === 'name' ||
      key === 'displayName' ||
      key === 'description' ||
      key === 'guidance'
    ) {
      const touchedKey = key as TextFieldKey;
      setTouched((current) => (current[touchedKey] ? current : { ...current, [touchedKey]: true }));
    }
  };
  const valueFor = (key: TextFieldKey): string => (isNew && !touched[key] ? '' : draft[key]);
  const referenceMetric: OntologyMetric = { ...metric, ...draft, name: draft.name || metric.name };

  return (
    <OGDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <OGDialogTemplate
        title={localize(isNew ? 'com_ui_ontology_metric_create' : 'com_ui_ontology_metric_edit')}
        className="w-11/12 max-w-5xl"
        main={
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={localize('com_ui_ontology_internal_name')}
                value={valueFor('name')}
                onChange={(value) => update('name', value)}
                mono
                identifier
                required
                placeholder={localize('com_ui_ontology_internal_name_placeholder')}
              />
              <TextField
                label={localize('com_ui_ontology_display_name')}
                value={valueFor('displayName')}
                onChange={(value) => update('displayName', value)}
                required
                placeholder={localize('com_ui_ontology_metric_display_name_placeholder')}
              />
            </div>
            <AliasInput
              label={localize('com_ui_ontology_aliases')}
              hint={localize('com_ui_ontology_aliases_hint')}
              placeholder={localize('com_ui_ontology_aliases_placeholder')}
              value={draft.aliases ?? []}
              onChange={(aliases) => update('aliases', aliases)}
            />
            <MentionTextarea
              label={localize('com_ui_description')}
              hint={localize('com_ui_ontology_description_hint')}
              value={valueFor('description')}
              onChange={(value) => update('description', value)}
              model={model}
              exclude={isNew ? undefined : { kind: 'metric', name: metric.name }}
              rows={2}
              placeholder={localize('com_ui_ontology_metric_description_placeholder')}
            />
            <MentionTextarea
              label={localize('com_ui_ontology_guidance')}
              value={valueFor('guidance')}
              onChange={(value) => update('guidance', value)}
              model={model}
              exclude={isNew ? undefined : { kind: 'metric', name: metric.name }}
              rows={12}
              large
              placeholder={localize('com_ui_ontology_metric_guidance_placeholder')}
            />
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-text-secondary">
                {localize('com_ui_ontology_metric_trial_heading')}
                <span className="ml-1.5 font-normal text-text-tertiary">
                  {localize('com_ui_ontology_metric_trial_hint')}
                </span>
              </p>
              <MetricTrialRun
                key={JSON.stringify([referenceMetric.facts, referenceMetric.dimensions, referenceMetric.timeDimensions])}
                metric={{ name: referenceMetric.name, facts: referenceMetric.facts, dimensions: referenceMetric.dimensions, timeDimensions: referenceMetric.timeDimensions }}
                properties={trialProperties ?? []}
                tables={trialTables ?? {}}
              />
            </div>
            <MetricReferenceEditor
              metric={referenceMetric}
              model={model}
              disabled={false}
              compact
              onChange={(field: OntologyMetricReferenceField, values: string[]) =>
                update(field, values)
              }
              onSelectClass={() => undefined}
              onSelectMetric={() => undefined}
              onSelectStandard={() => undefined}
            />
            {(formError || error) && (
              <p className="bg-surface-destructive/10 rounded-lg border border-border-destructive p-3 text-xs leading-5 text-text-destructive">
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
