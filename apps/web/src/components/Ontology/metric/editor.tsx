import { useMemo, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type {
  OntologyMetric,
  OntologyMetricReferenceField,
  OntologyModel,
  OntologyStandard,
} from '../model';
import {
  declaredDimensionReferences,
  declaredTimeDimensionReferences,
  dimensionClassName,
  metricsJudgedBy,
} from './refs';
import { useLocalize } from '~/hooks';
import SearchableSelect from '../SearchableSelect';

type Localize = ReturnType<typeof useLocalize>;

const CHIP =
  'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px]';

function optionLabel(value: string, displayName?: string): string {
  return displayName && displayName !== value ? `${displayName} (${value})` : value;
}

function ReferenceChips({
  field,
  values,
  navigable,
  colorClass,
  dashed,
  disabled,
  compact = false,
  label,
  hint,
  headingSlot,
  onOpen,
  onRemove,
  localize,
}: {
  field: OntologyMetricReferenceField;
  values: string[];
  navigable: ReadonlySet<string>;
  colorClass: string;
  dashed?: boolean;
  disabled: boolean;
  compact?: boolean;
  /** Overrides the per-field heading, e.g. a standard's reverse reference list. */
  label?: string;
  /** Overrides the per-field hint; an empty string drops it. */
  hint?: string;
  /** 贴在标题旁的核验控件（口径确认状态 + 手动切换）。 */
  headingSlot?: ReactNode;
  onOpen: (value: string) => void;
  onRemove: (value: string) => void;
  localize: Localize;
}) {
  const labels = {
    facts: localize('com_ui_ontology_metric_facts'),
    dimensions: localize('com_ui_ontology_metric_dimensions'),
    timeDimensions: localize('com_ui_ontology_metric_time_dimensions'),
    derivedFrom: localize('com_ui_ontology_metric_derived'),
    judgedBy: localize('com_ui_ontology_metric_judged_by'),
  };
  const hints = {
    facts: localize('com_ui_ontology_metric_facts_hint'),
    dimensions: localize('com_ui_ontology_metric_dimensions_hint'),
    timeDimensions: localize('com_ui_ontology_metric_time_dimensions_hint'),
    derivedFrom: localize('com_ui_ontology_metric_derived_hint'),
    judgedBy: localize('com_ui_ontology_metric_judged_by_hint'),
  };
  const heading = label ?? labels[field];
  const hintText = hint ?? hints[field];
  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className="flex items-center gap-1">
        <p
          className={
            compact
              ? 'text-[11px] font-medium text-text-secondary'
              : 'text-xs font-medium text-text-secondary'
          }
        >
          {heading}
          {hintText ? (
            <span className="ml-1.5 font-normal text-text-tertiary">{hintText}</span>
          ) : null}
        </p>
        {headingSlot}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {values.map((value) => {
          const valid = navigable.has(value);
          const status = value.includes(':')
            ? 'com_ui_ontology_metric_cross_module_ref'
            : 'com_ui_ontology_metric_undefined_ref';
          return (
            <span
              key={value}
              className={`${CHIP} ${valid ? colorClass : 'border-border-light text-text-secondary'} ${dashed ? 'border-dashed' : ''}`}
            >
              {valid ? (
                <button
                  type="button"
                  onClick={() => onOpen(value)}
                  className="min-w-0 truncate hover:underline"
                >
                  {value}
                </button>
              ) : (
                <>
                  <span className="min-w-0 break-all">{value}</span>
                  <span className="shrink-0">{localize(status)}</span>
                </>
              )}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onRemove(value)}
                  aria-label={localize('com_ui_ontology_metric_remove_ref', { reference: value })}
                  className="rounded-full p-0.5 hover:bg-surface-hover"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Editable reference lists for a top-level metric (facts / dimensions / timeDimensions / derivedFrom / judgedBy). */
export function MetricReferenceEditor({
  metric,
  model,
  disabled,
  compact = false,
  fields: visibleFields,
  fieldSlots,
  onChange,
  onSelectClass,
  onSelectMetric,
  onSelectStandard,
}: {
  metric: OntologyMetric;
  model: OntologyModel;
  disabled: boolean;
  /** Tighter reference blocks for the metric dialog. */
  compact?: boolean;
  /** Limit which reference groups render; defaults to all five. */
  fields?: OntologyMetricReferenceField[];
  /** 按引用组挂核验控件，渲染在标题旁（如指标维度的口径）。 */
  fieldSlots?: Partial<Record<OntologyMetricReferenceField, ReactNode>>;
  onChange: (field: OntologyMetricReferenceField, values: string[]) => void;
  onSelectClass: (name: string) => void;
  onSelectMetric: (name: string) => void;
  onSelectStandard: (name: string) => void;
}) {
  const localize = useLocalize();
  const classes = useMemo(
    () => model.classes.filter((item) => !item.external),
    [model.classes],
  );
  const dimensionOptions = useMemo(() => {
    const time = declaredTimeDimensionReferences(model);
    return [...declaredDimensionReferences(model)].filter((ref) => !time.has(ref));
  }, [model]);
  const timeDimensionOptions = useMemo(
    () => [...declaredTimeDimensionReferences(model)],
    [model],
  );
  const metricOptions = model.metrics
    .filter((item) => item.name !== metric.name)
    .map((item) => item.name);
  const standardOptions = model.standards.map((item) => item.name);

  const add = (field: OntologyMetricReferenceField, value: string) => {
    const next = value.trim();
    if (!next || metric[field].includes(next)) {
      return;
    }
    onChange(field, [...metric[field], next]);
  };

  const fields: Array<{
    field: OntologyMetricReferenceField;
    values: string[];
    options: Array<{ value: string; label: string }>;
    colorClass: string;
    dashed?: boolean;
    label: string;
    onOpen: (value: string) => void;
  }> = [
    {
      field: 'facts',
      values: metric.facts,
      colorClass: 'border-morandi-clay-500 text-text-primary',
      label: localize('com_ui_ontology_metric_facts'),
      onOpen: onSelectClass,
      options: classes.map((item) => ({
        value: item.name,
        label: optionLabel(item.name, item.displayName),
      })),
    },
    {
      field: 'dimensions',
      values: metric.dimensions,
      colorClass: 'border-morandi-clay-500 text-text-primary',
      dashed: true,
      label: localize('com_ui_ontology_metric_dimensions'),
      onOpen: (value) => onSelectClass(dimensionClassName(value)),
      options: dimensionOptions.map((item) => ({ value: item, label: item })),
    },
    {
      field: 'timeDimensions',
      values: metric.timeDimensions,
      colorClass: 'border-morandi-clay-500 text-text-primary',
      dashed: true,
      label: localize('com_ui_ontology_metric_time_dimensions'),
      onOpen: (value) => onSelectClass(dimensionClassName(value)),
      options: timeDimensionOptions.map((item) => ({ value: item, label: item })),
    },
    {
      field: 'derivedFrom',
      values: metric.derivedFrom,
      colorClass: 'border-morandi-clay-500 text-text-primary',
      label: localize('com_ui_ontology_metric_derived'),
      onOpen: onSelectMetric,
      options: metricOptions.map((name) => ({ value: name, label: name })),
    },
    {
      field: 'judgedBy',
      values: metric.judgedBy,
      colorClass: 'border-morandi-sage-500 text-text-primary',
      label: localize('com_ui_ontology_metric_judged_by'),
      onOpen: onSelectStandard,
      options: standardOptions.map((name) => ({ value: name, label: name })),
    },
  ];

  const visible = visibleFields
    ? fields.filter((item) => visibleFields.includes(item.field))
    : fields;

  return (
    <div className={compact ? 'grid gap-2 sm:grid-cols-2' : 'space-y-3'}>
      {visible.map((item) => (
        <div key={item.field} className={compact ? 'space-y-1' : 'space-y-3'}>
          <ReferenceChips
            field={item.field}
            values={item.values}
            navigable={new Set(item.options.map((option) => option.value))}
            colorClass={item.colorClass}
            dashed={item.dashed}
            disabled={disabled}
            compact={compact}
            headingSlot={fieldSlots?.[item.field]}
            onOpen={item.onOpen}
            onRemove={(value) =>
              onChange(
                item.field,
                item.values.filter((current) => current !== value),
              )
            }
            localize={localize}
          />
          {!disabled && (
            <SearchableSelect
              value=""
              options={item.options.filter((option) => !item.values.includes(option.value))}
              label={item.label}
              placeholder={localize('com_ui_ontology_metric_add_ref')}
              searchPlaceholder={localize('com_ui_ontology_search_options')}
              noResults={localize('com_ui_ontology_no_matching_options')}
              onValueChange={(value) => add(item.field, value)}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Editable list of the metrics judged by a top-level standard: the reverse view of
 * `metric.judgedBy`, so a standard's panel can add and drop referencing metrics.
 */
export function StandardMetricReferences({
  standard,
  model,
  disabled,
  onChange,
  onSelectMetric,
}: {
  standard: OntologyStandard;
  model: OntologyModel;
  disabled: boolean;
  /** Receives the full set of metric names that should reference this standard. */
  onChange: (metricNames: string[]) => void;
  onSelectMetric: (name: string) => void;
}) {
  const localize = useLocalize();
  const referencing = useMemo(
    () => metricsJudgedBy(model, standard.name).map((item) => item.name),
    [model, standard.name],
  );
  const options = model.metrics
    .filter((item) => !referencing.includes(item.name))
    .map((item) => ({ value: item.name, label: optionLabel(item.name, item.displayName) }));
  const label = localize('com_ui_ontology_standard_metrics');

  return (
    <div className="space-y-3">
      <ReferenceChips
        field="judgedBy"
        values={referencing}
        navigable={new Set(model.metrics.map((item) => item.name))}
        colorClass="border-morandi-sage-500 text-text-primary"
        disabled={disabled}
        label={label}
        hint={localize('com_ui_ontology_standard_metrics_hint')}
        onOpen={onSelectMetric}
        onRemove={(value) => onChange(referencing.filter((name) => name !== value))}
        localize={localize}
      />
      {!disabled && (
        <SearchableSelect
          value=""
          options={options}
          label={label}
          placeholder={localize('com_ui_ontology_metric_add_ref')}
          searchPlaceholder={localize('com_ui_ontology_search_options')}
          noResults={localize('com_ui_ontology_no_matching_options')}
          onValueChange={(value) => onChange([...referencing, value])}
        />
      )}
    </div>
  );
}
