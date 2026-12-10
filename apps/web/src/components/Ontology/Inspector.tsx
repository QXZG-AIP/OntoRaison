import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import EntitySelect from './EntitySelect';
import AliasInput from './AliasInput';
import { Check, ChevronLeft, Plus, Save, Trash2, X } from 'lucide-react';
import { Spinner, useToastContext } from '@librechat/client';
import { ONTOLOGY_PRIMITIVE_TYPES } from 'librechat-data-provider';
import { hasUnsavedInspectorChanges } from './inspectorChanges';
import { HintTip } from './HintTip';
import {
  formatLocatedIssue,
  isValidOntologyIdentifier,
  isValidOntologyModuleName,
  localizeOntologyMutationError,
} from './issues';
import type { DiagnosticsIndex, IssueSeverity, LocatedIssue } from './diagnostics';
import { isInlineClassTabIssue } from './diagnostics';
import { DIAGNOSTIC_ERROR_STROKE, DIAGNOSTIC_WARNING_STROKE } from './diagnostics/style';
import type { OntologyEntityTarget } from './graphTypes';
import type {
  OntologyClass,
  OntologyDataProperty,
  OntologyFunction,
  OntologyMetadata,
  OntologyMetric,
  OntologyMetricReferenceField,
  OntologyModel,
  OntologyRelationship,
  OntologyStandard,
} from './model';
import {
  addOntologyDataProperty,
  addOntologyFunction,
  addOntologyMetric,
  addOntologyRelationship,
  addOntologyStandard,
  setOntologyMetricReferences,
  setOntologyStandardMetrics,
  formatOntologyYaml,
  deleteOntologyClass,
  deleteOntologyDataProperty,
  deleteOntologyFunction,
  deleteOntologyMetric,
  deleteOntologyRelationship,
  deleteOntologyStandard,
  updateOntologyClass,
  updateOntologyDataProperty,
  updateOntologyFunction,
  updateOntologyMetadata,
  updateOntologyMetric,
  updateOntologyRelationship,
  updateOntologyStandard,
} from './model';
import { evaluateOntologyGate } from './validationGate';
import { ClassBindingPanel } from './binding';
import { MentionTextarea } from './mention';
import ClassBindingEditor from './binding/ClassBindingEditor';
import RelationshipBindingEditor from './binding/RelationshipBindingEditor';
import PropertyDatasourceSync from './binding/PropertyDatasourceSync';
import RelationshipInlineForm from './RelationshipInlineForm';
import type { RelationshipDraft } from './RelationshipDialog';
import {
  MetricReferenceEditor,
  StandardMetricReferences,
  metricsReferencingClass,
  needsMetricMigration,
} from './metric';
import OntologyConfirm from './Confirm';
import OntologyDeletionDescription from './DeletionDescription';
import { planOntologyDeletion } from './deletionCascade';
import { useLocalize } from '~/hooks';

export type GraphSelection =
  | { kind: 'ontology'; value: OntologyMetadata }
  | { kind: 'class'; value: OntologyClass }
  | { kind: 'property'; value: OntologyDataProperty }
  | { kind: 'relationship'; value: OntologyRelationship }
  | { kind: 'function'; value: OntologyFunction }
  | { kind: 'metric'; value: OntologyMetric }
  | { kind: 'standard'; value: OntologyStandard };

const NEW_CHILD_TITLE_KEYS = {
  property: 'com_ui_ontology_class_add_property',
  function: 'com_ui_ontology_class_add_function',
  metric: 'com_ui_ontology_metric_create',
  standard: 'com_ui_ontology_standard_create',
} as const;

type ChildKind = keyof typeof NEW_CHILD_TITLE_KEYS;

const TITLE_KEYS = {
  ontology: 'com_ui_ontology_metadata_details',
  class: 'com_ui_ontology_class_details',
  property: 'com_ui_ontology_property_details',
  relationship: 'com_ui_ontology_relationship_details',
  function: 'com_ui_ontology_function_details',
  metric: 'com_ui_ontology_metric_details',
  standard: 'com_ui_ontology_standard_details',
} as const;

/** Links the panel footer Save button to the relationship form in the body. */
const NEW_RELATIONSHIP_FORM_ID = 'ontology-relationship-create-form';

/** Delete-confirmation copy per selection kind, so each dialog names the item. */
export const DELETE_CONFIRM_KEYS = {
  ontology: { title: 'com_ui_delete', description: 'com_ui_ontology_delete_item_confirm' },
  class: { title: 'com_ui_ontology_delete_class', description: 'com_ui_ontology_delete_class_confirm' },
  property: {
    title: 'com_ui_ontology_delete_property',
    description: 'com_ui_ontology_delete_property_confirm',
  },
  relationship: {
    title: 'com_ui_ontology_delete_relationship',
    description: 'com_ui_ontology_delete_relationship_confirm',
  },
  function: {
    title: 'com_ui_ontology_delete_function',
    description: 'com_ui_ontology_delete_function_confirm',
  },
  metric: { title: 'com_ui_ontology_delete_metric', description: 'com_ui_ontology_delete_metric_confirm' },
  standard: {
    title: 'com_ui_ontology_delete_standard',
    description: 'com_ui_ontology_delete_standard_confirm',
  },
} as const;

interface InspectorProps {
  selection: GraphSelection;
  model: OntologyModel;
  source: string;
  /** Apply a draft edit and optionally include the paired binding in the undo history. */
  onChange: (source: string, nextTarget?: OntologyEntityTarget | null, binding?: string) => void;
  /**
   * Persist the applied source before the save is reported as successful. When
   * omitted the edit only lands in the local draft and succeeds immediately.
   */
  onPersistChange?: (source: string) => Promise<boolean | string | null>;
  /**
   * Called before a newly created child lands in the draft, so the caller can
   * skip the autosave debounce that creation would otherwise trigger.
   */
  onDeferAutoSave?: () => void;
  onSelectTarget: (target: OntologyEntityTarget) => void;
  onClose: () => void;
  /** overlay: floating drawer; panel: fill a parent sidebar */
  variant?: 'overlay' | 'panel';
  /** Persisted ontology id; enables the class data-binding tab. */
  ontologyId?: string | null;
  bindingContent?: string | null;
  historicalBindingContent?: string | null;
  bindingReadOnly?: boolean;
  bindingSaving?: boolean;
  bindingCanSave?: boolean;
  bindingDirty?: boolean;
  relationshipCreationDisabled?: boolean;
  /** Viewing a published version: render the details greyed out and non-editable. */
  readOnly?: boolean;
  onBindingContentChange?: (content: string) => void;
  onBindingSave?: () => void;
  onBindingCancel?: () => void;
  /** Structured validation markers for tabs and list rows. */
  diagnostics?: DiagnosticsIndex | null;
}

function severityDotColor(severity: IssueSeverity | null | undefined): string | null {
  if (severity === 'error') {
    return DIAGNOSTIC_ERROR_STROKE;
  }
  if (severity === 'warning') {
    return DIAGNOSTIC_WARNING_STROKE;
  }
  return null;
}

function SeverityDot({ severity }: { severity: IssueSeverity | null | undefined }) {
  const color = severityDotColor(severity);
  if (!color) {
    return null;
  }
  return (
    <span
      className="ml-1 inline-block size-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

function InlineIssueList({
  issues,
  localize,
}: {
  issues: LocatedIssue[];
  localize: (key: string, options?: Record<string, string | number>) => string;
}) {
  if (issues.length === 0) {
    return null;
  }
  return (
    <ul className="w-full space-y-0.5 px-3 pb-2">
      {issues.map((issue) => (
        <li
          key={`${issue.ruleId ?? ''}:${issue.targetKind}:${issue.targetName}:${issue.message}`}
          className="text-xs text-text-destructive"
        >
          {formatLocatedIssue(localize, issue, { includeTarget: false })}
        </li>
      ))}
    </ul>
  );
}


type ClassTab = 'basic' | 'properties' | 'functions' | 'metrics' | 'relationships' | 'binding';

const CLASS_TAB_KEYS = {
  basic: 'com_ui_ontology_class_entity_tab',
  properties: 'com_ui_ontology_property_section',
  metrics: 'com_ui_ontology_metric_section',
  relationships: 'com_ui_ontology_relationship_section',
  binding: 'com_ui_ontology_binding_tab',
  functions: 'com_ui_ontology_function_section',
} as const;

/** Metric detail tabs: the basic form plus one tab per outbound reference group. */
type MetricTab = 'metric' | 'facts' | 'dimensions' | 'judgedBy';

const METRIC_TAB_KEYS = {
  metric: 'com_ui_ontology_metric_section',
  facts: 'com_ui_ontology_metric_facts',
  dimensions: 'com_ui_ontology_metric_dimensions',
  judgedBy: 'com_ui_ontology_standard_section',
} as const;

/** Standard detail tabs: the basic form plus its reverse reference list. */
type StandardTab = 'standard' | 'references';

const STANDARD_TAB_KEYS = {
  standard: 'com_ui_ontology_standard_section',
  references: 'com_ui_ontology_standard_metrics',
} as const;

const METRIC_TABS = Object.keys(METRIC_TAB_KEYS) as MetricTab[];
const STANDARD_TABS = Object.keys(STANDARD_TAB_KEYS) as StandardTab[];

/**
 * 指标 / 标准的子标签栏：结构与样式完全一致，只有标签与数据源不同。
 */
function DetailTabBar<T extends string>({
  tabs,
  labels,
  active,
  onSelect,
}: {
  tabs: readonly T[];
  labels: Record<T, string>;
  active: T;
  onSelect: (tab: T) => void;
}) {
  const localize = useLocalize();
  return (
    <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-border-light px-1 pb-2">
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          onClick={() => onSelect(tab)}
          aria-pressed={active === tab}
          className={`inline-flex min-h-9 shrink-0 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
            active === tab
              ? 'bg-surface-active-alt text-text-primary'
              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
          }`}
        >
          {localize(labels[tab])}
        </button>
      ))}
    </div>
  );
}

function selectionName(selection: GraphSelection): string {
  return selection.kind === 'ontology' ? selection.value.ontology : selection.value.name;
}

function selectionDisplayName(selection: GraphSelection): string {
  return selection.kind === 'property' ? '' : selection.value.displayName;
}

function selectionAliases(selection: GraphSelection): string[] {
  return selection.kind === 'class' || selection.kind === 'metric'
    ? [...(selection.value.aliases ?? [])]
    : [];
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** The graph target that points back at a panel selection. */
function targetForSelection(selection: GraphSelection): OntologyEntityTarget {
  switch (selection.kind) {
    case 'ontology':
      return { kind: 'ontology' };
    case 'class':
      return { kind: 'class', name: selection.value.name };
    case 'property':
      return { kind: 'property', owner: selection.value.owner, name: selection.value.name };
    case 'relationship':
      return { kind: 'relationship', id: selection.value.id };
    case 'function':
      return { kind: 'function', owner: selection.value.owner, name: selection.value.name };
    case 'metric':
      return { kind: 'metric', name: selection.value.name };
    case 'standard':
      return { kind: 'standard', name: selection.value.name };
  }
}

function Field({
  label,
  value,
  onChange,
  multiline = false,
  mono = false,
  disabled = false,
  hint,
  identifier = false,
  moduleName = false,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  mono?: boolean;
  disabled?: boolean;
  hint?: string;
  identifier?: boolean;
  /** Ontology ids follow the looser module-name rule (dots allowed). */
  moduleName?: boolean;
  required?: boolean;
}) {
  const localize = useLocalize();
  const identifierRule = moduleName ? isValidOntologyModuleName : isValidOntologyIdentifier;
  const invalid = identifier && value.trim().length > 0 && !identifierRule(value);
  const borderClass = invalid ? ' border-border-destructive focus:border-border-destructive' : '';
  const className = `w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${mono ? 'font-mono' : ''}${borderClass}`;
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
      {multiline ? (
        <textarea
          value={value}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          rows={5}
          disabled={disabled}
          aria-required={required || undefined}
          className={`${className} resize-y py-2 leading-5`}
        />
      ) : (
        <input
          value={value}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          aria-required={required || undefined}
          className={`${className} h-10`}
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

export default function OntologyInspector({
  selection,
  model,
  source,
  onChange,
  onPersistChange,
  onDeferAutoSave,
  onSelectTarget,
  onClose,
  variant = 'overlay',
  ontologyId,
  bindingContent = null,
  historicalBindingContent,
  bindingReadOnly = false,
  bindingSaving = false,
  bindingCanSave = false,
  bindingDirty = false,
  relationshipCreationDisabled = false,
  readOnly = false,
  onBindingContentChange,
  onBindingSave,
  onBindingCancel,
  diagnostics = null,
}: InspectorProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [newRelationshipSource, setNewRelationshipSource] = useState<string | null>(null);
  const [newRelationshipError, setNewRelationshipError] = useState('');
  const [name, setName] = useState(selectionName(selection));
  const [displayName, setDisplayName] = useState(selectionDisplayName(selection));
  const [aliases, setAliases] = useState<string[]>(selectionAliases(selection));
  const [description, setDescription] = useState(selection.value.description);
  const [version, setVersion] = useState(
    selection.kind === 'ontology' ? selection.value.version : '',
  );
  const [abstract, setAbstract] = useState(
    selection.kind === 'class' ? selection.value.abstract : false,
  );
  const [instantiable, setInstantiable] = useState(
    selection.kind === 'class' ? selection.value.instantiable : true,
  );
  const [cardinality, setCardinality] = useState(
    selection.kind === 'relationship' ? selection.value.cardinality : '',
  );
  const [from, setFrom] = useState(selection.kind === 'relationship' ? selection.value.from : '');
  const [to, setTo] = useState(selection.kind === 'relationship' ? selection.value.to : '');
  const [datatype, setDatatype] = useState(
    selection.kind === 'property' ? selection.value.datatype : '',
  );
  const [values, setValues] = useState(
    selection.kind === 'property' ? selection.value.values.join('\n') : '',
  );
  const [required, setRequired] = useState(
    selection.kind === 'property' ? selection.value.required : false,
  );
  const [definition, setDefinition] = useState(
    selection.kind === 'function' || selection.kind === 'standard'
      ? selection.value.definition
      : '',
  );
  const [guidance, setGuidance] = useState(
    selection.kind === 'metric' ? selection.value.guidance : '',
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [classTab, setClassTab] = useState<ClassTab>('basic');
  const [metricTab, setMetricTab] = useState<MetricTab>('metric');
  const [standardTab, setStandardTab] = useState<StandardTab>('standard');
  const [bindingTabRelationship, setBindingTabRelationship] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTitle, setDeleteTitle] = useState('');
  const [deleteDescription, setDeleteDescription] = useState<ReactNode>('');
  const deleteConfirmRef = useRef<(() => void) | null>(null);
  const [newChild, setNewChild] = useState<ChildKind | null>(null);
  const returnClassTabRef = useRef<ClassTab | null>(null);
  const lastClassNameRef = useRef<string | null>(null);
  const lastMetricNameRef = useRef<string | null>(null);
  const lastStandardNameRef = useRef<string | null>(null);
  /** The entity that opened the staged new-entry form; Save targets this owner. */
  const creatingTargetRef = useRef<OntologyEntityTarget | null>(null);
  const selectionKey = `${selection.kind}:${selectionName(selection)}`;
  const lastSelectionKeyRef = useRef(selectionKey);

  useEffect(() => {
    if (lastSelectionKeyRef.current === selectionKey) {
      return;
    }
    lastSelectionKeyRef.current = selectionKey;
    setLastSavedAt(null);
  }, [selectionKey]);

  useEffect(() => {
    // The saved hint is a transient confirmation: the toast that used to carry it
    // sat on top of the footer's save button, so this panel reports the result in place.
    if (lastSavedAt == null) {
      return;
    }
    const timer = window.setTimeout(() => setLastSavedAt(null), 2000);
    return () => window.clearTimeout(timer);
  }, [lastSavedAt]);

  const datatypeOptions = useMemo(() => {
    const primitives = [...ONTOLOGY_PRIMITIVE_TYPES];
    const classes = model.classes
      .filter((item) => !item.external)
      .map((item) => item.name)
      .sort((left, right) => left.localeCompare(right));
    const known = new Set<string>([...primitives, ...classes]);
    const current = datatype.trim() && !known.has(datatype) ? datatype : '';
    return { primitives, classes, current };
  }, [datatype, model.classes]);

  /** Loads the selected entity's fields into the form; also discards a staged child. */
  const loadFormFromSelection = useCallback((target: GraphSelection) => {
    setName(selectionName(target));
    setDisplayName(selectionDisplayName(target));
    setAliases(selectionAliases(target));
    setDescription(target.value.description);
    setVersion(target.kind === 'ontology' ? target.value.version : '');
    setAbstract(target.kind === 'class' ? target.value.abstract : false);
    setInstantiable(target.kind === 'class' ? target.value.instantiable : true);
    setCardinality(target.kind === 'relationship' ? target.value.cardinality : '');
    setFrom(target.kind === 'relationship' ? target.value.from : '');
    setTo(target.kind === 'relationship' ? target.value.to : '');
    setDatatype(target.kind === 'property' ? target.value.datatype : '');
    setValues(target.kind === 'property' ? target.value.values.join('\n') : '');
    setRequired(target.kind === 'property' ? target.value.required : false);
    setDefinition(
      target.kind === 'function' || target.kind === 'standard' ? target.value.definition : '',
    );
    setGuidance(target.kind === 'metric' ? target.value.guidance : '');
  }, []);

  useEffect(() => {
    // A staged new entry keeps the user's input while they browse the graph: the
    // blank form stays put and Save still targets the entity that opened it.
    if (newChild != null) {
      return;
    }
    loadFormFromSelection(selection);
    setError('');
    setDeleteOpen(false);
    setNewRelationshipSource(null);
    setNewRelationshipError('');

    if (selection.kind === 'class') {
      const sameClass = lastClassNameRef.current === selection.value.name;
      if (returnClassTabRef.current) {
        setClassTab(returnClassTabRef.current);
        returnClassTabRef.current = null;
      } else if (!sameClass) {
        const autoTab = diagnostics?.firstClassTab(selection.value.name);
        setClassTab(autoTab ?? 'basic');
      }
      lastClassNameRef.current = selection.value.name;
      return;
    }

    if (selection.kind === 'property') {
      returnClassTabRef.current = 'properties';
      lastClassNameRef.current = selection.value.owner;
      return;
    }
    if (selection.kind === 'function') {
      returnClassTabRef.current = 'functions';
      lastClassNameRef.current = selection.value.owner;
      return;
    }
    if (selection.kind === 'metric') {
      if (lastMetricNameRef.current !== selection.value.name) {
        lastMetricNameRef.current = selection.value.name;
        setMetricTab('metric');
      }
      return;
    }
    if (selection.kind === 'standard') {
      if (lastStandardNameRef.current !== selection.value.name) {
        lastStandardNameRef.current = selection.value.name;
        setStandardTab('standard');
      }
      return;
    }
    if (selection.kind === 'relationship') {
      const owner = lastClassNameRef.current;
      if (owner && (selection.value.from === owner || selection.value.to === owner)) {
        returnClassTabRef.current = 'relationships';
      } else {
        returnClassTabRef.current = null;
        lastClassNameRef.current = null;
      }
      return;
    }

    returnClassTabRef.current = null;
    lastClassNameRef.current = null;
  }, [selection, loadFormFromSelection, newChild, diagnostics]);

  const classItem = selection.kind === 'class' ? selection.value : null;
  const classTabSeverities = classItem ? diagnostics?.tabsForClass(classItem.name) ?? {} : {};
  const property = selection.kind === 'property' ? selection.value : null;
  const relationship = selection.kind === 'relationship' ? selection.value : null;
  const functionItem = selection.kind === 'function' ? selection.value : null;
  const metric = selection.kind === 'metric' ? selection.value : null;
  const standard = selection.kind === 'standard' ? selection.value : null;
  const legacyLocked = needsMetricMigration(model);
  const canEdit =
    !readOnly && !legacyLocked && !classItem?.external && relationship?.kind !== 'inheritance';
  const dirty = hasUnsavedInspectorChanges(selection, {
    name,
    displayName,
    aliases,
    description,
    version,
    abstract,
    instantiable,
    cardinality,
    from,
    to,
    datatype,
    values,
    required,
    definition,
    guidance,
  });
  const newRelationshipOpen = canEdit && !relationshipCreationDisabled &&
    newRelationshipSource != null && newRelationshipSource === classItem?.name;
  // The relationship creator occupies the whole panel, like the add-property and
  // add-function forms, so the tab strip and class lists step aside while it is open.
  const panelFormOpen = newChild != null || newRelationshipOpen;
  const closeNewRelationship = () => {
    setNewRelationshipSource(null);
    setNewRelationshipError('');
  };
  const saveNewRelationship = (next: RelationshipDraft) => {
    try {
      const created = addOntologyRelationship(source, next.from, next.to);
      const updated = updateOntologyRelationship(created.source, created.name, next);
      onChange(updated.source, { kind: 'class', name: newRelationshipSource ?? next.from });
      setNewRelationshipSource(null);
    } catch (cause) {
      setNewRelationshipError(localizeOntologyMutationError(localize, cause));
    }
  };
  const canRemove =
    !readOnly && !legacyLocked && selection.kind !== 'ontology' && !classItem?.external;
  const relationshipEntities = relationship
    ? model.classes.filter((item) => !item.external || item.name === from || item.name === to)
    : [];
  const relationshipBindingTab = relationship?.kind === 'relationship' &&
    Boolean(ontologyId) && bindingTabRelationship === relationship.id;
  const editingForm = classItem
    ? classTab === 'basic'
    : metric
      ? metricTab === 'metric'
      : standard
        ? standardTab === 'standard'
        : !relationshipBindingTab;
  // While a child is being created the sidebar shows a blank form for it instead
  // of the selected entity, and nothing reaches the YAML until Save.
  const creating = newChild != null;
  // Properties need only an identifier; every other child also needs a display name.
  const canCreateChild = name.trim().length > 0 &&
    (newChild === 'property' || displayName.trim().length > 0);
  const classProperties = classItem
    ? model.properties.filter((item) => item.owner === classItem.name)
    : [];
  const classFunctions = classItem
    ? model.functions.filter((item) => item.owner === classItem.name)
    : [];
  const classMetrics = classItem
    ? [
        ...new Map(
          metricsReferencingClass(model, classItem.name)
            .filter(({ role }) => role === 'fact')
            .map(({ metric }) => [metric.id, metric]),
        ).values(),
      ]
    : [];
  const classRelationships = classItem
    ? model.relationships.filter(
        (item) => item.from === classItem.name || item.to === classItem.name,
      )
    : [];

  /** Commit unsaved class basic fields into YAML before leaving the basic tab. */
  const flushClassBasic = (): { source: string; className: string } => {
    if (!classItem || !canEdit) {
      return { source, className: classItem?.name ?? '' };
    }
    const nextName = name.trim();
    const dirty =
      nextName !== classItem.name ||
      (displayName || '') !== (classItem.displayName || '') ||
      !sameList(aliases, classItem.aliases ?? []) ||
      (description || '') !== (classItem.description || '') ||
      abstract !== classItem.abstract ||
      instantiable !== classItem.instantiable;
    if (!dirty) {
      return { source, className: classItem.name };
    }
    const updated = updateOntologyClass(source, classItem.name, {
      name: nextName || classItem.name,
      displayName,
      aliases,
      description,
      abstract,
      instantiable,
    });
    return { source: updated.source, className: updated.name };
  };

  /** Commit unsaved metric basic fields into YAML before leaving the 指标 tab. */
  const flushMetricBasic = (): { source: string; metricName: string } => {
    if (!metric || !canEdit || !dirty) {
      return { source, metricName: metric?.name ?? '' };
    }
    const updated = updateOntologyMetric(source, metric.name, {
      name: name.trim() || metric.name,
      displayName,
      aliases,
      description,
      guidance,
    });
    return { source: updated.source, metricName: updated.name };
  };

  const selectMetricTab = (tab: MetricTab) => {
    if (!metric || metricTab === tab) {
      setMetricTab(tab);
      return;
    }
    if (metricTab !== 'metric') {
      setMetricTab(tab);
      return;
    }
    try {
      const flushed = flushMetricBasic();
      if (flushed.source !== source) {
        // Sync the tab guard so a rename does not bounce back to the 指标 tab.
        lastMetricNameRef.current = flushed.metricName;
        onChange(flushed.source, { kind: 'metric', name: flushed.metricName });
      }
      setMetricTab(tab);
      setError('');
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  /** Commit unsaved standard basic fields into YAML before leaving the 标准 tab. */
  const flushStandardBasic = (): { source: string; standardName: string } => {
    if (!standard || !canEdit || !dirty) {
      return { source, standardName: standard?.name ?? '' };
    }
    const updated = updateOntologyStandard(source, standard.name, {
      name: name.trim() || standard.name,
      displayName,
      description,
      definition,
    });
    return { source: updated.source, standardName: updated.name };
  };

  const selectStandardTab = (tab: StandardTab) => {
    if (!standard || standardTab === tab) {
      setStandardTab(tab);
      return;
    }
    if (standardTab !== 'standard') {
      setStandardTab(tab);
      return;
    }
    try {
      const flushed = flushStandardBasic();
      if (flushed.source !== source) {
        // Sync the tab guard so a rename does not bounce back to the 标准 tab.
        lastStandardNameRef.current = flushed.standardName;
        onChange(flushed.source, { kind: 'standard', name: flushed.standardName });
      }
      setStandardTab(tab);
      setError('');
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  const selectClassTab = (tab: ClassTab) => {
    if (!classItem || classTab === tab) {
      setClassTab(tab);
      return;
    }
    if (classTab !== 'basic') {
      setClassTab(tab);
      return;
    }
    try {
      const flushed = flushClassBasic();
      if (flushed.source !== source) {
        onChange(flushed.source, { kind: 'class', name: flushed.className });
      }
      setClassTab(tab);
      setError('');
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  const openClassChild = (target: OntologyEntityTarget) => {
    if (!classItem) {
      onSelectTarget(target);
      return;
    }
    try {
      const flushed = flushClassBasic();
      const remapOwner = (value: OntologyEntityTarget): OntologyEntityTarget => {
        if (flushed.className === classItem.name) {
          return value;
        }
        if (value.kind === 'property' || value.kind === 'function') {
          return { ...value, owner: flushed.className };
        }
        return value;
      };
      const nextTarget = remapOwner(target);
      if (flushed.source !== source) {
        onChange(flushed.source, nextTarget);
        return;
      }
      onSelectTarget(nextTarget);
      setError('');
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  /** Removes an item directly from the class property list without opening its detail form. */
  const removeClassProperty = (item: OntologyDataProperty) => {
    if (!classItem || !canEdit) {
      return;
    }
    try {
      const flushed = flushClassBasic();
      const plan = planOntologyDeletion(flushed.source, bindingContent ?? '', {
        kind: 'property',
        value: item,
      });
      if (plan.kind === 'blocked') {
        showToast({ status: 'error', message: localize(plan.messageKey) });
        return;
      }
      if (plan.kind === 'confirm') {
        setDeleteTitle(localize(plan.titleKey));
        setDeleteDescription(<OntologyDeletionDescription plan={plan} localize={localize} />);
        deleteConfirmRef.current = () => {
          const { nextOntology, nextBinding } = plan.apply();
          onChange(nextOntology, { kind: 'class', name: flushed.className }, nextBinding);
          setError('');
        };
        setDeleteOpen(true);
        return;
      }
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  const applyChange = async () => {
    if (readOnly || saving) {
      return;
    }
    // The ontology field follows the AOL module-name rule (dots allowed); every
    // other identifier, including property names, must match the stricter term-name pattern.
    const identifierValid =
      selection.kind === 'ontology'
        ? isValidOntologyModuleName(name)
        : isValidOntologyIdentifier(name);
    if (!identifierValid) {
      // The identifier Field already shows the rule under the input; skip the
      // duplicate banner above Save.
      return;
    }
    // AOL requires a non-empty displayName on functions/metrics/standards, but
    // clearing the field is a no-op rather than an error: the model keeps the
    // current value (setDisplayName), so other edits still save and the YAML
    // never lands the `""`/missing shapes the schema rejects.
    let nextSource = source;
    let nextTarget: OntologyEntityTarget | null = null;
    try {
      if (selection.kind === 'ontology') {
        nextSource = updateOntologyMetadata(source, {
          ontology: name,
          version,
          displayName,
          description,
        });
        nextTarget = { kind: 'ontology' };
      } else if (classItem) {
        nextSource = updateOntologyClass(source, classItem.name, {
          name,
          displayName,
          aliases,
          description,
          abstract,
          instantiable,
        }).source;
        nextTarget = { kind: 'class', name };
      } else if (property) {
        nextSource = updateOntologyDataProperty(source, property.owner, property.name, {
          name,
          datatype,
          values: values
            .split(/[\n,]/)
            .map((value) => value.trim())
            .filter(Boolean),
          description,
          required,
        }).source;
        returnClassTabRef.current = 'properties';
        nextTarget = { kind: 'class', name: property.owner };
      } else if (relationship) {
        const updated = updateOntologyRelationship(source, relationship.definitionName, {
          name,
          displayName,
          from,
          to,
          description,
          cardinality,
        });
        nextSource = updated.source;
        if (lastClassNameRef.current) {
          returnClassTabRef.current = 'relationships';
          nextTarget = { kind: 'class', name: lastClassNameRef.current };
        } else {
          nextTarget = {
            kind: 'relationship',
            id: relationship.id.replace(
              `relationship:${relationship.definitionName}:`,
              `relationship:${updated.name}:`,
            ),
          };
        }
      } else if (functionItem) {
        nextSource = updateOntologyFunction(source, functionItem.owner, functionItem.name, {
          name,
          displayName,
          description,
          definition,
        }).source;
        returnClassTabRef.current = 'functions';
        nextTarget = { kind: 'class', name: functionItem.owner };
      } else if (metric) {
        nextSource = updateOntologyMetric(source, metric.name, {
          name,
          displayName,
          aliases,
          description,
          guidance,
        }).source;
        nextTarget = { kind: 'metric', name };
      } else if (standard) {
        nextSource = updateOntologyStandard(source, standard.name, {
          name,
          displayName,
          description,
          definition,
        }).source;
        nextTarget = { kind: 'standard', name };
      }
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
      return;
    }
    const gate = evaluateOntologyGate(nextSource);
    if (gate.blocked) {
      setError(gate.issues?.filter((issue) => issue.severity === 'error')
        .map((issue) => formatLocatedIssue(localize, issue, { includeTarget: true })).join('\n') ||
        localize('com_ui_ontology_save_error'));
      return;
    }
    setSaving(true);
    try {
      onChange(nextSource, nextTarget);
      if (onPersistChange) {
        const persisted = await onPersistChange(nextSource);
        if (!persisted) {
          return;
        }
      }
      setLastSavedAt(Date.now());
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    } finally {
      setSaving(false);
    }
  };

  const removeSelectionLegacy = () => {
    let nextSource = source;
    if (classItem) {
      nextSource = deleteOntologyClass(source, classItem.name);
    } else if (property) {
      nextSource = deleteOntologyDataProperty(source, property.owner, property.name);
    } else if (relationship) {
      nextSource = deleteOntologyRelationship(source, relationship);
    } else if (functionItem) {
      nextSource = deleteOntologyFunction(source, functionItem.owner, functionItem.name);
    } else if (metric) {
      nextSource = deleteOntologyMetric(source, metric.name);
    } else if (standard) {
      nextSource = deleteOntologyStandard(source, standard.name);
    }
    onChange(nextSource);
    onClose();
  };

  const openDeleteSelection = () => {
    if (selection.kind === 'class' || selection.kind === 'property') {
      const plan = planOntologyDeletion(source, bindingContent ?? '', selection);
      if (plan.kind === 'blocked') {
        showToast({ status: 'error', message: localize(plan.messageKey) });
        return;
      }
      if (plan.kind === 'confirm') {
        setDeleteTitle(localize(plan.titleKey));
        setDeleteDescription(<OntologyDeletionDescription plan={plan} localize={localize} />);
        deleteConfirmRef.current = () => {
          try {
            const { nextOntology, nextBinding } = plan.apply();
            const nextTarget =
              selection.kind === 'property'
                ? { kind: 'class' as const, name: selection.value.owner }
                : undefined;
            onChange(nextOntology, nextTarget, nextBinding);
            onClose();
          } catch (mutationError) {
            setError(localizeOntologyMutationError(localize, mutationError));
          }
        };
        setDeleteOpen(true);
        return;
      }
    }
    const deleteCopyKeys = DELETE_CONFIRM_KEYS[selection.kind];
    setDeleteTitle(localize(deleteCopyKeys.title));
    setDeleteDescription(localize(deleteCopyKeys.description));
    deleteConfirmRef.current = () => {
      try {
        removeSelectionLegacy();
      } catch (mutationError) {
        setError(localizeOntologyMutationError(localize, mutationError));
      }
    };
    setDeleteOpen(true);
  };

  const confirmDeleteSelection = () => {
    setDeleteOpen(false);
    try {
      deleteConfirmRef.current?.();
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    } finally {
      deleteConfirmRef.current = null;
    }
  };

  /** Entry point for the "add" buttons: shows a blank form instead of a dialog. */
  const addChild = (kind: ChildKind) => {
    setError('');
    setName('');
    setDisplayName('');
    setAliases([]);
    setDescription('');
    setDatatype(kind === 'property' ? 'string' : '');
    setValues('');
    setRequired(false);
    setDefinition('');
    setGuidance('');
    creatingTargetRef.current = targetForSelection(selection);
    setNewChild(kind);
  };

  /**
   * Builds the pending child from the sidebar form and only then writes it to the
   * draft. The identifier and labels are user-authored, so a half-filled entry
   * never reaches the YAML; Save persists it through the usual schema gate.
   */
  const createNewChild = async () => {
    if (!newChild || saving) {
      return;
    }
    const childName = name.trim();
    if (!isValidOntologyIdentifier(childName)) {
      // Same copy already appears under the identifier Field.
      return;
    }
    let nextSource = source;
    let nextTarget: OntologyEntityTarget | null = null;
    // Freeze the owner when the form opened, so browsing the graph mid-entry cannot
    // silently retarget the new item at another entity.
    const frozen = creatingTargetRef.current;
    const owner = frozen?.kind === 'class' ? frozen.name : classItem?.name ?? '';
    const judgedBy = frozen?.kind === 'metric' ? frozen.name : metric?.name ?? '';
    try {
      if (owner && newChild !== 'standard') {
        if (newChild === 'property') {
          const created = addOntologyDataProperty(source, owner);
          const updated = updateOntologyDataProperty(created.source, owner, created.name, {
            name: childName,
            datatype: datatype || 'string',
            values: values
              .split(/[\n,]/)
              .map((value) => value.trim())
              .filter(Boolean),
            description,
            required,
          });
          nextSource = updated.source;
          nextTarget = { kind: 'property', owner, name: updated.name };
        } else if (newChild === 'function') {
          const created = addOntologyFunction(source, owner);
          const updated = updateOntologyFunction(created.source, owner, created.name, {
            name: childName,
            displayName,
            description,
            definition,
          });
          nextSource = updated.source;
          nextTarget = { kind: 'function', owner, name: updated.name };
        } else {
          const created = addOntologyMetric(source, { fact: owner });
          const updated = updateOntologyMetric(created.source, created.name, {
            name: childName,
            displayName,
            aliases,
            description,
            guidance,
          });
          nextSource = updated.source;
          nextTarget = { kind: 'metric', name: updated.name };
        }
      } else if (judgedBy && newChild === 'standard') {
        const created = addOntologyStandard(source, { judgedByMetric: judgedBy });
        const updated = updateOntologyStandard(created.source, created.name, {
          name: childName,
          displayName,
          description,
          definition,
        });
        nextSource = updated.source;
        nextTarget = { kind: 'standard', name: updated.name };
      }
      if (!nextTarget) {
        setError(localize('com_ui_ontology_graph_change_error'));
        return;
      }
    } catch (cause) {
      setError(localizeOntologyMutationError(localize, cause));
      return;
    }
    setSaving(true);
    try {
      // Persist the exact canonical form the save gate stores, so the draft and the
      // persisted content cannot drift (the edit path gets this for free).
      let canonicalSource = formatOntologyYaml(nextSource);
      // Persist before touching the draft: a schema-invalid entry is rejected by
      // the save gate, so surface the same issues inline and keep the form open.
      if (onPersistChange) {
        const persisted = await onPersistChange(canonicalSource);
        if (persisted === null) return;
        if (!persisted) {
          const gate = evaluateOntologyGate(canonicalSource);
          setError(
            gate.blocked
              ? gate.issues?.filter((issue) => issue.severity === 'error')
                  .map((issue) => formatLocatedIssue(localize, issue, { includeTarget: true })).join('\n') ||
                localize('com_ui_ontology_save_error')
              : localize('com_ui_ontology_save_error'),
          );
          return;
        }
        if (typeof persisted === 'string') canonicalSource = persisted;
      }
      onDeferAutoSave?.();
      creatingTargetRef.current = null;
      onChange(canonicalSource, nextTarget);
      setNewChild(null);
    } catch (cause) {
      setError(localizeOntologyMutationError(localize, cause));
    } finally {
      setSaving(false);
    }
  };

  const applyMetricReferences = (field: OntologyMetricReferenceField, values: string[]) => {
    if (!metric) {
      return;
    }
    try {
      onChange(setOntologyMetricReferences(source, metric.name, field, values), {
        kind: 'metric',
        name: metric.name,
      });
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  /** Sets which metrics are judged by this standard, writing through to `judgedBy`. */
  const applyStandardReferences = (nextMetricNames: string[]) => {
    if (!standard) {
      return;
    }
    try {
      onChange(setOntologyStandardMetrics(source, standard.name, nextMetricNames), {
        kind: 'standard',
        name: standard.name,
      });
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  return (
    <aside
      className={
        variant === 'panel'
          ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface-primary'
          : 'absolute inset-y-3 right-3 z-10 flex w-[min(23rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border border-border-medium bg-surface-primary shadow-lg'
      }
    >
      <div className="flex min-h-12 items-center gap-2 border-b border-border-light px-3">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">
          {localize(
            newRelationshipOpen
              ? 'com_ui_ontology_add_relationship'
              : newChild
                ? NEW_CHILD_TITLE_KEYS[newChild]
                : TITLE_KEYS[selection.kind],
          )}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={localize('com_ui_close')}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div
        className={`min-h-0 flex-1 space-y-4 overflow-y-auto p-3${readOnly ? ' opacity-60' : ''}`}
        aria-readonly={readOnly || undefined}
      >
        {creating && (
          <>
            <Field
              label={localize('com_ui_ontology_internal_name')}
              value={name}
              onChange={(value) => {
                setError('');
                setName(value);
              }}
              mono
              identifier
              disabled={!canEdit}
              required
            />
            {newChild !== 'property' && (
              <Field
                label={localize('com_ui_ontology_display_name')}
                value={displayName}
                onChange={setDisplayName}
                disabled={!canEdit}
                required
              />
            )}
            {newChild === 'metric' && (
              <AliasInput
                label={localize('com_ui_ontology_aliases')}
                hint={localize('com_ui_ontology_aliases_hint')}
                placeholder={localize('com_ui_ontology_aliases_placeholder')}
                value={aliases}
                onChange={setAliases}
                disabled={!canEdit}
              />
            )}
            {newChild === 'property' && (
              <>
                <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                  <span>{localize('com_ui_ontology_datatype')}</span>
                  <select
                    value={datatype}
                    onChange={(event) => setDatatype(event.target.value)}
                    disabled={!canEdit}
                    className="h-10 w-full rounded-lg border border-border-light bg-presentation px-3 font-mono text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                    aria-label={localize('com_ui_ontology_datatype')}
                  >
                    {!datatype && <option value="">{localize('com_ui_select')}</option>}
                    <optgroup label={localize('com_ui_ontology_datatype_primitives')}>
                      {datatypeOptions.primitives.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </optgroup>
                    {datatypeOptions.classes.length > 0 && (
                      <optgroup label={localize('com_ui_ontology_datatype_classes')}>
                        {datatypeOptions.classes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                {datatype === 'enum' && (
                  <Field
                    label={localize('com_ui_ontology_enum_values')}
                    value={values}
                    onChange={setValues}
                    multiline
                    disabled={!canEdit}
                  />
                )}
              </>
            )}
            {newChild === 'function' || newChild === 'metric' ? (
              <MentionTextarea
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={setDescription}
                model={model}
                exclude={
                  name.trim()
                    ? {
                        kind: newChild === 'function' ? 'function' : 'metric',
                        name: name.trim(),
                      }
                    : undefined
                }
                disabled={!canEdit}
              />
            ) : (
              <Field
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={setDescription}
                multiline
                disabled={!canEdit}
              />
            )}
            {newChild === 'function' && (
              <MentionTextarea
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={setDefinition}
                model={model}
                exclude={name.trim() ? { kind: 'function', name: name.trim() } : undefined}
                disabled={!canEdit}
              />
            )}
            {newChild === 'standard' && (
              <Field
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={setDefinition}
                multiline
                disabled={!canEdit}
              />
            )}
            {newChild === 'metric' && (
              <MentionTextarea
                label={localize('com_ui_ontology_guidance')}
                value={guidance}
                onChange={setGuidance}
                model={model}
                exclude={name.trim() ? { kind: 'metric', name: name.trim() } : undefined}
                disabled={!canEdit}
              />
            )}
            {newChild === 'property' && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border-light px-3 text-sm text-text-primary">
                <input
                  type="checkbox"
                  checked={required}
                  onChange={(event) => setRequired(event.target.checked)}
                  disabled={!canEdit}
                  className="size-4 accent-primary"
                />
                <span>{localize('com_ui_ontology_required_property')}</span>
              </label>
            )}
          </>
        )}
        {newRelationshipOpen && classItem && (
          <RelationshipInlineForm
            formId={NEW_RELATIONSHIP_FORM_ID}
            initialSource={classItem.name}
            classes={model.classes.filter((item) => !item.external)}
            error={newRelationshipError}
            onSubmit={saveNewRelationship}
            onCancel={closeNewRelationship}
          />
        )}
        {!creating && (property || functionItem) && (
          <button
            type="button"
            onClick={() =>
              onSelectTarget({
                kind: 'class',
                name: property?.owner ?? functionItem?.owner ?? '',
              })
            }
            className="flex w-full items-center gap-1.5 rounded-lg bg-surface-secondary px-3 py-2.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          >
            <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">
              <span className="text-text-tertiary">{localize('com_ui_back')}</span>
              <span className="mx-1.5 text-text-tertiary">/</span>
              <span className="font-medium text-text-primary">
                {property?.owner ?? functionItem?.owner}
              </span>
            </span>
          </button>
        )}
        {!creating && classItem?.external && (
          <p className="rounded-lg bg-surface-secondary p-3 text-xs leading-5 text-text-secondary">
            {localize('com_ui_ontology_external_class')}
          </p>
        )}
        {!creating && relationship?.kind === 'inheritance' && (
          <p className="rounded-lg bg-surface-secondary p-3 text-xs leading-5 text-text-secondary">
            {localize('com_ui_ontology_inheritance_hint')}
          </p>
        )}
        {!creating && relationship?.kind === 'relationship' && ontologyId && (
          <div className="-mx-1 flex gap-1 border-b border-border-light px-1 pb-2">
            {[false, true].map((binding) => (
              <button
                key={String(binding)}
                type="button"
                aria-pressed={relationshipBindingTab === binding}
                onClick={() => setBindingTabRelationship(binding ? relationship.id : null)}
                className={`min-h-9 rounded-md px-2.5 text-xs font-medium ${relationshipBindingTab === binding
                  ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary hover:bg-surface-hover'}`}
              >
                {localize(binding ? 'com_ui_ontology_binding_tab' : 'com_ui_ontology_basic_information')}
              </button>
            ))}
          </div>
        )}
        {!creating && relationshipBindingTab && relationship && ontologyId && (
          historicalBindingContent === undefined && onBindingContentChange && onBindingSave && onBindingCancel ? (
            <RelationshipBindingEditor
              key={`${ontologyId}:${relationship.id}`}
              ontologyId={ontologyId}
              ontologyContent={source}
              content={bindingContent}
              metadata={model.metadata}
              relationship={relationship}
              disabled={bindingReadOnly || !canEdit}
              saving={bindingSaving}
              canSave={bindingCanSave}
              dirty={bindingDirty}
              onChange={onBindingContentChange}
              onSave={onBindingSave}
              onCancel={onBindingCancel}
            />
          ) : (
            <ClassBindingPanel
              ontologyId={ontologyId}
              model={model}
              relationship={relationship}
              historicalContent={historicalBindingContent}
              onSelectRelationship={(id) => onSelectTarget({ kind: 'relationship', id })}
            />
          )
        )}

        {!panelFormOpen && classItem && !classItem.external && (
          <div className="-mx-1 flex gap-1 overflow-x-auto border-b border-border-light px-1 pb-2">
            {(Object.keys(CLASS_TAB_KEYS) as ClassTab[])
              .filter((tab) => tab !== 'binding' || Boolean(ontologyId))
              .map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => selectClassTab(tab)}
                aria-pressed={classTab === tab}
                className={`inline-flex min-h-9 shrink-0 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                  classTab === tab
                    ? 'bg-surface-active-alt text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                }`}
              >
                {localize(CLASS_TAB_KEYS[tab])}
                <SeverityDot severity={classTabSeverities[tab]} />
              </button>
            ))}
          </div>
        )}

        {!creating && metric && (
          <DetailTabBar
            tabs={METRIC_TABS}
            labels={METRIC_TAB_KEYS}
            active={metricTab}
            onSelect={selectMetricTab}
          />
        )}

        {!creating && standard && (
          <DetailTabBar
            tabs={STANDARD_TABS}
            labels={STANDARD_TAB_KEYS}
            active={standardTab}
            onSelect={selectStandardTab}
          />
        )}

        {!creating && classItem && diagnostics?.severityForClass(classItem.name) ? (
          (() => {
            // The inline relationship form fills the panel, so its summary steps aside.
            if (panelFormOpen) {
              return null;
            }
            const summaryIssues = diagnostics.issues.filter((issue) => {
              if (issue.targetKind === 'ontology') {
                return false;
              }
              if (isInlineClassTabIssue(issue, classItem.name, classTab)) {
                return false;
              }
              if (issue.targetKind === 'class') {
                return (
                  issue.targetName === classItem.name && (issue.classTab ?? 'basic') === classTab
                );
              }
              if (issue.classTab && issue.classTab !== classTab) {
                return false;
              }
              if (issue.ownerClass === classItem.name) {
                return true;
              }
              return false;
            });
            if (summaryIssues.length === 0) {
              return null;
            }
            return (
              <ul className="space-y-1 rounded-lg border border-border-destructive/60 bg-surface-destructive/5 p-2 text-xs text-text-destructive">
                {summaryIssues.map((issue) => (
                  <li
                    key={`${issue.ruleId ?? ''}:${issue.targetKind}:${issue.targetName}:${issue.message}`}
                  >
                    {formatLocatedIssue(localize, issue, { includeTarget: true })}
                  </li>
                ))}
              </ul>
            );
          })()
        ) : null}

        {!creating && editingForm && relationship?.kind !== 'inheritance' && (
          <>
            <Field
              label={
                selection.kind === 'ontology'
                  ? localize('com_ui_ontology_identifier')
                  : localize('com_ui_ontology_internal_name')
              }
              value={name}
              onChange={(value) => {
                setError('');
                setName(value);
              }}
              mono
              disabled={!canEdit}
              identifier
              moduleName={selection.kind === 'ontology'}
              required
            />
            {selection.kind === 'ontology' && (
              <Field
                label={localize('com_ui_ontology_version')}
                value={version}
                onChange={setVersion}
                disabled={!canEdit}
              />
            )}
            {!property && (
              <Field
                label={localize('com_ui_ontology_display_name')}
                value={displayName}
                onChange={setDisplayName}
                disabled={!canEdit}
                required={Boolean(functionItem || metric || standard)}
              />
            )}
            {(classItem || metric) && (
              <AliasInput
                label={localize('com_ui_ontology_aliases')}
                hint={localize('com_ui_ontology_aliases_hint')}
                placeholder={localize('com_ui_ontology_aliases_placeholder')}
                value={aliases}
                onChange={setAliases}
                disabled={!canEdit}
              />
            )}
            {property && (
              <>
                <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                  <span>{localize('com_ui_ontology_datatype')}</span>
                  <select
                    value={datatype}
                    onChange={(event) => setDatatype(event.target.value)}
                    disabled={!canEdit}
                    className="h-10 w-full rounded-lg border border-border-light bg-presentation px-3 font-mono text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
                    aria-label={localize('com_ui_ontology_datatype')}
                  >
                    {!datatype && <option value="">{localize('com_ui_select')}</option>}
                    {datatypeOptions.current && (
                      <optgroup label={localize('com_ui_ontology_datatype_current')}>
                        <option value={datatypeOptions.current}>{datatypeOptions.current}</option>
                      </optgroup>
                    )}
                    <optgroup label={localize('com_ui_ontology_datatype_primitives')}>
                      {datatypeOptions.primitives.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </optgroup>
                    {datatypeOptions.classes.length > 0 && (
                      <optgroup label={localize('com_ui_ontology_datatype_classes')}>
                        {datatypeOptions.classes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>
                {datatype === 'enum' && (
                  <Field
                    label={localize('com_ui_ontology_enum_values')}
                    value={values}
                    onChange={setValues}
                    multiline
                    disabled={!canEdit}
                  />
                )}
              </>
            )}
            {relationship && (
              <div className="grid grid-cols-2 gap-3">
                <EntitySelect entities={relationshipEntities} endpoint="from" value={from} onValueChange={setFrom} disabled={!canEdit} />
                <EntitySelect entities={relationshipEntities} endpoint="to" value={to} onValueChange={setTo} disabled={!canEdit} />
              </div>
            )}
            {functionItem || metric ? (
              <MentionTextarea
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={setDescription}
                model={model}
                exclude={
                  functionItem
                    ? { kind: 'function', name: functionItem.name }
                    : metric
                      ? { kind: 'metric', name: metric.name }
                      : undefined
                }
                disabled={!canEdit}
              />
            ) : (
              <Field
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={setDescription}
                multiline
                disabled={!canEdit}
              />
            )}
            {functionItem && (
              <MentionTextarea
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={setDefinition}
                model={model}
                exclude={{ kind: 'function', name: functionItem.name }}
                disabled={!canEdit}
              />
            )}
            {standard && (
              <Field
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={setDefinition}
                multiline
                disabled={!canEdit}
              />
            )}
            {metric && (
              <>
                <MentionTextarea
                  label={localize('com_ui_ontology_guidance')}
                  value={guidance}
                  onChange={setGuidance}
                  model={model}
                  exclude={{ kind: 'metric', name: metric.name }}
                  disabled={!canEdit}
                />
                <MetricReferenceEditor
                  metric={metric}
                  model={model}
                  disabled={!canEdit}
                  fields={['derivedFrom']}
                  onChange={applyMetricReferences}
                  onSelectClass={(className) => onSelectTarget({ kind: 'class', name: className })}
                  onSelectMetric={(metricName) =>
                    onSelectTarget({ kind: 'metric', name: metricName })
                  }
                  onSelectStandard={(standardName) =>
                    onSelectTarget({ kind: 'standard', name: standardName })
                  }
                />
              </>
            )}
            {classItem && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border-light px-3 text-sm text-text-primary">
                <input
                  type="checkbox"
                  checked={instantiable}
                  onChange={(event) => setInstantiable(event.target.checked)}
                  disabled={!canEdit}
                  className="size-4 accent-primary"
                />
                <span>{localize('com_ui_ontology_instantiable')}</span>
              </label>
            )}
            {property && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border-light px-3 text-sm text-text-primary">
                <input
                  type="checkbox"
                    checked={required}
                    onChange={(event) => setRequired(event.target.checked)}
                    disabled={!canEdit}
                    className="size-4 accent-primary"
                />
                <span>{localize('com_ui_ontology_required_property')}</span>
              </label>
            )}
            {relationship && (
              <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                <span>{localize('com_ui_ontology_cardinality')}</span>
                <select
                  value={cardinality}
                  onChange={(event) => setCardinality(event.target.value)}
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">{localize('com_ui_none')}</option>
                  {['one-to-one', 'one-to-many', 'many-to-one', 'many-to-many'].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}

        {!creating && metric && metricTab !== 'metric' && (
          <div className="space-y-3">
            <MetricReferenceEditor
              metric={metric}
              model={model}
              disabled={!canEdit}
              fields={[metricTab]}
              onChange={applyMetricReferences}
              onSelectClass={(className) => onSelectTarget({ kind: 'class', name: className })}
              onSelectMetric={(metricName) => onSelectTarget({ kind: 'metric', name: metricName })}
              onSelectStandard={(standardName) =>
                onSelectTarget({ kind: 'standard', name: standardName })
              }
            />
            {metricTab === 'judgedBy' && canEdit && (
              <button
                type="button"
                onClick={() => addChild('standard')}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-border-light px-3 text-sm text-text-primary hover:bg-surface-hover"
              >
                {localize('com_ui_ontology_add_standard')}
              </button>
            )}
          </div>
        )}

        {!creating && standard && standardTab === 'references' && (
          <StandardMetricReferences
            standard={standard}
            model={model}
            disabled={!canEdit}
            onChange={applyStandardReferences}
            onSelectMetric={(metricName) => onSelectTarget({ kind: 'metric', name: metricName })}
          />
        )}

        {!creating && classItem && classTab === 'properties' && (
          <div className="space-y-2">
            {onBindingContentChange && (
              <PropertyDatasourceSync
                source={source}
                bindingContent={bindingContent}
                metadata={model.metadata}
                className={classItem.name}
                properties={classProperties}
                relationships={model.relationships}
                disabled={bindingReadOnly || !canEdit}
                onApply={(nextOntology, nextBinding) => {
                  onChange(nextOntology, { kind: 'class', name: classItem.name }, nextBinding);
                }}
              />
            )}
            {classProperties.map((item) => {
              const propertySeverity =
                diagnostics?.severityForProperty(item.owner, item.name) ?? null;
              const propertyIssues =
                diagnostics?.issuesForProperty(item.owner, item.name) ?? [];
              const borderColor = severityDotColor(propertySeverity);
              return (
              <div
                key={item.id}
                className="flex w-full flex-col rounded-lg border border-border-light hover:bg-surface-hover"
                style={borderColor ? { borderLeftWidth: 3, borderLeftColor: borderColor } : undefined}
              >
                <div className="flex min-h-11 w-full items-center gap-1 pl-3 pr-1">
                  <button
                    type="button"
                    onClick={() =>
                      openClassChild({ kind: 'property', owner: item.owner, name: item.name })
                    }
                    className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-sm text-text-primary">
                      {item.name}
                    </span>
                    <span className="shrink-0 text-xs text-text-tertiary">{item.datatype}</span>
                    <SeverityDot severity={propertySeverity} />
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => removeClassProperty(item)}
                      className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-tertiary hover:bg-surface-destructive/10 hover:text-text-destructive"
                      aria-label={`${localize('com_ui_delete')} ${item.name}`}
                      title={localize('com_ui_delete')}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <InlineIssueList issues={propertyIssues} localize={localize} />
              </div>
              );
            })}
            <button
              type="button"
              onClick={() => addChild('property')}
              disabled={!canEdit}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-medium text-sm text-text-secondary hover:bg-surface-hover disabled:opacity-40"
            >
              <Plus className="size-4" />
              {localize('com_ui_ontology_add_property')}
            </button>
          </div>
        )}

        {!creating && classItem && classTab === 'functions' && (
          <div className="space-y-2">
            {classFunctions.map((item) => {
              const functionSeverity =
                diagnostics?.severityForFunction(item.owner, item.name) ?? null;
              const functionIssues =
                diagnostics?.issuesForFunction(item.owner, item.name) ?? [];
              const borderColor = severityDotColor(functionSeverity);
              return (
              <div
                key={item.id}
                className="flex w-full flex-col rounded-lg border border-border-light hover:bg-surface-hover"
                style={borderColor ? { borderLeftWidth: 3, borderLeftColor: borderColor } : undefined}
              >
                <button
                  type="button"
                  onClick={() =>
                    openClassChild({ kind: 'function', owner: item.owner, name: item.name })
                  }
                  className="flex min-h-11 w-full flex-col justify-center px-3 text-left"
                >
                  <span className="flex w-full items-center gap-2 truncate text-sm text-text-primary">
                    <span className="min-w-0 flex-1 truncate">
                      {item.displayName || item.name}
                    </span>
                    <SeverityDot severity={functionSeverity} />
                  </span>
                  <span className="w-full truncate font-mono text-[10px] text-text-tertiary">
                    {item.name}
                  </span>
                </button>
                <InlineIssueList issues={functionIssues} localize={localize} />
              </div>
              );
            })}
            <button
              type="button"
              onClick={() => addChild('function')}
              disabled={!canEdit}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-medium text-sm text-text-secondary hover:bg-surface-hover disabled:opacity-40"
            >
              <Plus className="size-4" />
              {localize('com_ui_ontology_add_function')}
            </button>
          </div>
        )}

        {!creating && classItem && classTab === 'metrics' && (
          <div className="space-y-2">
            {classMetrics.length === 0 && (
              <p className="rounded-lg border border-dashed border-border-medium p-3 text-xs text-text-secondary">
                {localize('com_ui_ontology_metric_lookup_empty')}
              </p>
            )}
            {classMetrics.map((item) => {
              const metricSeverity = diagnostics?.severityForMetric(item.name) ?? null;
              const metricIssues = diagnostics?.issuesForMetric(item.name) ?? [];
              const borderColor = severityDotColor(metricSeverity);
              return (
              <div
                key={item.id}
                className="flex w-full flex-col rounded-lg border border-border-light hover:bg-surface-hover"
                style={borderColor ? { borderLeftWidth: 3, borderLeftColor: borderColor } : undefined}
              >
                <button
                  type="button"
                  onClick={() => openClassChild({ kind: 'metric', name: item.name })}
                  className="flex min-h-11 w-full items-center gap-3 px-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-text-primary">
                      {item.displayName || item.name}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-text-tertiary">
                      {item.name}
                    </span>
                  </span>
                  <SeverityDot severity={metricSeverity} />
                </button>
                <InlineIssueList issues={metricIssues} localize={localize} />
              </div>
              );
            })}
            <button
              type="button"
              onClick={() => addChild('metric')}
              disabled={legacyLocked}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-medium text-sm text-text-secondary hover:bg-surface-hover disabled:opacity-40"
            >
              <Plus className="size-4" />
              {localize('com_ui_ontology_metric_create_from_class')}
            </button>
          </div>
        )}

        {classItem && classTab === 'relationships' && !newRelationshipOpen && (
          <div className="space-y-2">
            {classRelationships.map((item) => {
              const relationshipKey = item.definitionName || item.name;
              const relationshipSeverity =
                diagnostics?.severityForRelationship(relationshipKey) ??
                diagnostics?.severityForRelationship(item.name) ??
                null;
              const relationshipIssues = [
                ...(diagnostics?.issuesForRelationship(relationshipKey) ?? []),
                ...(relationshipKey !== item.name
                  ? (diagnostics?.issuesForRelationship(item.name) ?? [])
                  : []),
              ];
              const borderColor = severityDotColor(relationshipSeverity);
              return (
              <div
                key={item.id}
                className="flex w-full flex-col rounded-lg border border-border-light hover:bg-surface-hover"
                style={borderColor ? { borderLeftWidth: 3, borderLeftColor: borderColor } : undefined}
              >
                <button
                  type="button"
                  onClick={() => openClassChild({ kind: 'relationship', id: item.id })}
                  className="flex min-h-11 w-full flex-col justify-center px-3 text-left"
                >
                  <span className="flex w-full items-center gap-2 truncate text-sm text-text-primary">
                    <span className="min-w-0 flex-1 truncate">
                      {item.displayName || item.name}
                    </span>
                    <SeverityDot severity={relationshipSeverity} />
                  </span>
                  <span className="w-full truncate font-mono text-[10px] text-text-tertiary">
                    {item.from} → {item.to}
                  </span>
                </button>
                <InlineIssueList issues={relationshipIssues} localize={localize} />
              </div>
              );
            })}
            {canEdit && !relationshipCreationDisabled && (
              <button
                type="button"
                onClick={() => {
                  setNewRelationshipError('');
                  setNewRelationshipSource(classItem.name);
                }}
                className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-medium text-sm text-text-secondary hover:bg-surface-hover"
              >
                <Plus className="size-4" aria-hidden="true" />
                {localize('com_ui_ontology_add_relationship')}
              </button>
            )}
          </div>
        )}

        {classItem && classTab === 'binding' && historicalBindingContent === undefined && onBindingContentChange && onBindingSave && onBindingCancel && (
          <ClassBindingEditor
            content={bindingContent}
            metadata={model.metadata}
            className={classItem.name}
            properties={classProperties}
            relationships={model.relationships}
            readOnly={bindingReadOnly || !canEdit}
            saving={bindingSaving}
            canSave={bindingCanSave}
            onChange={onBindingContentChange}
            onReplace={(nextBinding) => onChange(source, { kind: 'class', name: classItem.name }, nextBinding)}
            onSave={onBindingSave}
            onCancel={onBindingCancel}
          />
        )}
        {classItem && classTab === 'binding' && (historicalBindingContent !== undefined || !onBindingContentChange) && (
          <ClassBindingPanel
            ontologyId={ontologyId}
            model={model}
            className={classItem.name}
            historicalContent={historicalBindingContent}
            onSelectRelationship={(id) => onSelectTarget({ kind: 'relationship', id })}
          />
        )}

        {error &&
          error !== localize('com_ui_ontology_identifier_invalid') &&
          error !== localize('com_ui_ontology_module_name_invalid') && (
          <p className="bg-surface-destructive/10 rounded-lg border border-border-destructive p-3 text-xs leading-5 text-text-destructive">
            {error}
          </p>
        )}
      </div>

      {!panelFormOpen && (canRemove || canEdit) && !relationshipBindingTab && (
        <div className="flex items-center gap-2 border-t border-border-light p-3">
          {canRemove && (
            <button
              type="button"
              onClick={() => openDeleteSelection()}
              className="flex size-11 items-center justify-center rounded-lg border border-border-light text-text-destructive hover:bg-surface-hover"
              aria-label={localize('com_ui_delete')}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          )}
          {canEdit && editingForm && (
            <>
              <button
                type="button"
                onClick={() => {
                  void applyChange();
                }}
                disabled={readOnly || !dirty || saving}
                aria-busy={saving}
                title={saving || dirty ? undefined : localize('com_ui_ontology_no_unsaved_changes')}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? (
                  <Spinner className="size-4 text-primary-foreground" />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                {localize(saving ? 'com_ui_ontology_saving' : 'com_ui_save')}
              </button>
              {lastSavedAt != null && !dirty && !saving && (
                <span
                  className="flex shrink-0 items-center gap-1 text-xs text-morandi-sage-600"
                  data-testid="inspector-last-saved"
                >
                  <Check className="size-3.5" aria-hidden="true" />
                  {localize('com_ui_ontology_saved_state')}
                </span>
              )}
            </>
          )}
        </div>
      )}

      {creating && (
        <div className="flex items-center gap-2 border-t border-border-light p-3">
          <button
            type="button"
            onClick={() => {
              creatingTargetRef.current = null;
              setNewChild(null);
              setError('');
              loadFormFromSelection(selection);
            }}
            className="flex min-h-11 items-center justify-center rounded-lg border border-border-light px-3 text-sm text-text-primary hover:bg-surface-hover"
          >
            {localize('com_ui_cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              void createNewChild();
            }}
            disabled={!canCreateChild || saving}
            aria-busy={saving}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? (
              <Spinner className="size-4 text-primary-foreground" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            {localize(saving ? 'com_ui_ontology_saving' : 'com_ui_save')}
          </button>
        </div>
      )}

      {newRelationshipOpen && (
        <div className="flex items-center gap-2 border-t border-border-light p-3">
          <button
            type="button"
            onClick={closeNewRelationship}
            className="flex min-h-11 items-center justify-center rounded-lg border border-border-light px-3 text-sm text-text-primary hover:bg-surface-hover"
          >
            {localize('com_ui_cancel')}
          </button>
          <button
            type="submit"
            form={NEW_RELATIONSHIP_FORM_ID}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            <Save className="size-4" aria-hidden="true" />
            {localize('com_ui_save')}
          </button>
        </div>
      )}

      <OntologyConfirm
        open={deleteOpen}
        title={deleteTitle}
        description={deleteDescription}
        confirmLabel={localize('com_ui_delete')}
        destructive
        onClose={() => {
          setDeleteOpen(false);
          deleteConfirmRef.current = null;
        }}
        onConfirm={confirmDeleteSelection}
      />
    </aside>
  );
}
