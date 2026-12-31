import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import EntitySelect from './EntitySelect';
import AliasInput from './AliasInput';
import SearchableSelect from './SearchableSelect';
import { ChevronLeft, CircleCheck, CircleHelp, Plus, Trash2, X } from 'lucide-react';
import { useToastContext } from '@librechat/client';
import { ONTOLOGY_PRIMITIVE_TYPES } from 'librechat-data-provider';
import { hasUnsavedInspectorChanges, type InspectorFormValues, type PendingInspectorEdit } from './inspectorChanges';
import { HintTip } from './HintTip';
import {
  formatLocatedIssue,
  isValidOntologyIdentifier,
  isValidOntologyModuleName,
  localizeOntologyMutationError,
} from './issues';
import type { DiagnosticsIndex, IssueSeverity, LocatedIssue } from './diagnostics';
import {
  confirmationBadgeVisual,
  CONFIRMATION_BADGE_TRACK_COLOR,
  CONFIRMATION_CONFIRMED_COLOR,
  CONFIRMATION_PENDING_COLOR,
  classAggregateRefs,
  metricAggregateRefs,
  relationshipRefsByModel,
  type ConfirmationIndex,
  type TAnchorProgress,
  type TConfirmationSlot,
  type TConfirmationState,
} from './confirmations';
import type { TCaliberAnchor, TCaliberAnchorKind, TOntologyConfirmation } from '@ontology/shared';
import { isInlineClassTabIssue } from './diagnostics';
import { DIAGNOSTIC_ERROR_STROKE, DIAGNOSTIC_WARNING_STROKE } from './diagnostics/style';
import type { OntologyEntityTarget } from './graphTypes';
import type {
  OntologyClass,
  OntologyDataProperty,
  OntologyFunction,
  OntologyMetadata,
  OntologyIndividual,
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
  deleteOntologyIndividual,
  updateOntologyClass,
  updateOntologyDataProperty,
  updateOntologyFunction,
  updateOntologyMetadata,
  updateOntologyMetric,
  updateOntologyRelationship,
  updateOntologyStandard,
  updateOntologyIndividual,
} from './model';
import { isSameEntityTarget } from './entities';
import { buildDomains, domainMemberCount, DOMAIN_DOT_COLORS } from './domain';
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
import { individualValueMapPaths, planOntologyDeletion } from './deletionCascade';
import { useLocalize } from '~/hooks';

export type GraphSelection =
  | { kind: 'ontology'; value: OntologyMetadata }
  | { kind: 'class'; value: OntologyClass; initialTab?: ClassTab }
  | { kind: 'property'; value: OntologyDataProperty }
  | { kind: 'relationship'; value: OntologyRelationship }
  | { kind: 'function'; value: OntologyFunction }
  | { kind: 'metric'; value: OntologyMetric }
  | { kind: 'standard'; value: OntologyStandard }
  | { kind: 'individual'; value: OntologyIndividual };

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
  individual: 'com_ui_ontology_individual_details',
} as const;

/** Links the panel footer Add button to the relationship form in the body. */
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
  individual: {
    title: 'com_ui_ontology_delete_individual',
    description: 'com_ui_ontology_delete_individual_confirm',
  },
} as const;

interface InspectorProps {
  selection: GraphSelection;
  model: OntologyModel;
  source: string;
  /** Apply a draft edit and optionally include the paired binding in the undo history. */
  onChange: (source: string, nextTarget?: OntologyEntityTarget | null, binding?: string) => void;
  onPendingEdit?: (edit: PendingInspectorEdit | null) => void;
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
  bindingDirty?: boolean;
  relationshipCreationDisabled?: boolean;
  /** Viewing a published version: render the details greyed out and non-editable. */
  readOnly?: boolean;
  onBindingContentChange?: (content: string) => void;
  onBindingCancel?: () => void;
  /** Structured validation markers for tabs and list rows. */
  diagnostics?: DiagnosticsIndex | null;
  /** 当前选中项的确认完成比例，展示在标题旁。 */
  confirmationProgress?: TAnchorProgress | null;
  /** 确认索引；用于把核验控件贴到对应字段旁。 */
  confirmationIndex?: ConfirmationIndex | null;
  /** 是否展示核验控件（沿用画布上的「显示核验情况」开关）。 */
  showConfirmations?: boolean;
  /** 手动切换核验状态：待核验→确认，已核验→撤销。 */
  onToggleConfirmation?: (unitIds: string[], nextConfirmed: boolean) => void;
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

/** 标题旁的核验进度环（空环=0%、绿弧按比例、整圈=100%），悬停提示完成比例。 */
function TitleConfirmationRing({
  progress,
  onJump,
}: {
  progress: TAnchorProgress | null | undefined;
  /** 有待核项时点击跳转到其中一个未核验内容位置。 */
  onJump?: () => void;
}) {
  const localize = useLocalize();
  const size = 14;
  const center = size / 2;
  const strokeWidth = 2;
  const radius = center - strokeWidth / 2;
  const visual = confirmationBadgeVisual(progress, center, center, radius);
  if (!visual) {
    return null;
  }
  const label = localize('com_ui_ontology_confirmation_progress', {
    confirmed: progress!.confirmed,
    total: progress!.total,
  });
  const body = (
    <>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={CONFIRMATION_BADGE_TRACK_COLOR}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        {visual.full ? (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={CONFIRMATION_CONFIRMED_COLOR}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        ) : visual.arcPath ? (
          <path
            d={visual.arcPath}
            fill="none"
            stroke={CONFIRMATION_CONFIRMED_COLOR}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        ) : null}
        {visual.checkPath ? (
          <path
            d={visual.checkPath}
            fill="none"
            stroke={CONFIRMATION_CONFIRMED_COLOR}
            strokeWidth={strokeWidth * 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
      </svg>
      {`${progress!.confirmed}/${progress!.total}`}
    </>
  );
  const baseClass = 'inline-flex shrink-0 items-center gap-1 text-xs font-normal text-text-secondary';
  if (onJump && progress!.pending > 0) {
    const jumpLabel = localize('com_ui_ontology_confirmation_jump_pending');
    return (
      <button
        type="button"
        onClick={onJump}
        data-testid="confirmation-ring-jump"
        className={`${baseClass} cursor-pointer rounded-md px-1 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
        aria-label={label}
        title={jumpLabel}
      >
        {body}
      </button>
    );
  }
  return (
    <span className={baseClass} role="img" aria-label={label} title={label}>
      {body}
    </span>
  );
}

/**
 * 口径核验状态图标：已确认 → 对勾圆，存疑 → 问号圆；悬浮显示状态说明，只读展示。
 */
function ConfirmationStatusIcon({ confirmed, testId }: { confirmed: boolean; testId: string }) {
  const localize = useLocalize();
  const color = confirmed ? CONFIRMATION_CONFIRMED_COLOR : CONFIRMATION_PENDING_COLOR;
  const label = localize(
    confirmed
      ? 'com_ui_ontology_confirmation_status_confirmed'
      : 'com_ui_ontology_confirmation_status_pending',
  );
  return (
    <HintTip text={label}>
      <span
        role="img"
        aria-label={label}
        data-testid={testId}
        className="inline-flex size-[18px] items-center justify-center rounded-full"
        style={{ color, backgroundColor: `${color}1f` }}
      >
        {confirmed ? <CircleCheck className="size-3.5" /> : <CircleHelp className="size-3.5" />}
      </span>
    </HintTip>
  );
}

/**
 * 贴在「含义说明」字段旁的核验按钮：按钮上的图标表示当前口径状态（? 未确认 / ✓ 已确认），
 * 点击一次在两态间手动切换；悬浮说明只讲当前状态。
 */
function ConfirmationToggle({
  units,
  disabled = false,
  onToggle,
}: {
  units: TOntologyConfirmation[];
  disabled?: boolean;
  onToggle: (unitIds: string[], nextConfirmed: boolean) => void;
}) {
  const localize = useLocalize();
  if (units.length === 0) {
    return null;
  }
  const allConfirmed = units.every((unit) => unit.status === 'confirmed');
  const ids = units.map((unit) => unit.unitId);
  const color = allConfirmed ? CONFIRMATION_CONFIRMED_COLOR : CONFIRMATION_PENDING_COLOR;
  const statusLabel = localize(
    allConfirmed
      ? 'com_ui_ontology_confirmation_status_confirmed'
      : 'com_ui_ontology_confirmation_status_pending',
  );
  return (
    <span className="ml-auto inline-flex shrink-0 items-center">
      <HintTip text={statusLabel}>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={allConfirmed}
          aria-label={statusLabel}
          data-testid="confirmation-toggle"
          onClick={() => onToggle(ids, !allConfirmed)}
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-border-light transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          style={{ color, backgroundColor: `${color}1f` }}
        >
          {allConfirmed ? <CircleCheck className="size-3.5" /> : <CircleHelp className="size-3.5" />}
        </button>
      </HintTip>
    </span>
  );
}

/** 只读的口径核验状态标记，供列表行显示「是否核验」。 */
function ConfirmationMark({ state }: { state: TConfirmationState | null }) {
  if (!state) {
    return null;
  }
  const confirmed = state === 'confirmed';
  return (
    <ConfirmationStatusIcon
      confirmed={confirmed}
      testId={confirmed ? 'confirmation-mark-confirmed' : 'confirmation-mark-pending'}
    />
  );
}

/**
 * 对象自身含义说明（无 field 锚点）在面板里落哪个槽位：标准落在「定义」，其余落在
 * 「描述」。`confirmationAnchorFor`（槽位 → 锚点）与 `selfAnchorSlot`（锚点 → 槽位）
 * 共用这一条规则，避免两处各写一遍导致不一致。
 */
function selfDescriptionSlot(kind: string): TConfirmationSlot {
  return kind === 'standard' ? 'definition' : 'description';
}

/**
 * 选中项某个字段上的口径锚点（槽位 → 锚点）：
 * - `description` 对象/条目自身的含义说明（标准没有描述口径，返回 null）；
 * - `definition` 方法定义（带 field=definition）与标准定义（沿用无 field 的历史锚点）；
 * - `guidance` / `dimensions` / `timeDimensions` 指标的计算方法与约束 / 维度 / 时间维度（带对应 field）。
 */
function confirmationAnchorFor(
  selection: GraphSelection,
  model: OntologyModel,
  index: ConfirmationIndex,
  slot: TConfirmationSlot,
): TCaliberAnchor | null {
  if (slot === 'guidance') {
    return selection.kind === 'metric'
      ? { kind: 'metric', ref: selection.value.name, field: 'guidance' }
      : null;
  }
  if (slot === 'dimensions') {
    return selection.kind === 'metric'
      ? { kind: 'metric', ref: selection.value.name, field: 'dimensions' }
      : null;
  }
  if (slot === 'timeDimensions') {
    return selection.kind === 'metric'
      ? { kind: 'metric', ref: selection.value.name, field: 'timeDimensions' }
      : null;
  }
  if (slot === 'definition' && selection.kind === 'function') {
    return {
      kind: 'class',
      ref: selection.value.owner,
      item: selection.value.name,
      itemKind: 'function',
      field: 'definition',
    };
  }
  // 走到这里只剩「对象自身的含义说明」：描述或标准的定义，两槽共用同一条选择规则。
  if (selfDescriptionSlot(selection.kind) !== slot) {
    return null;
  }
  switch (selection.kind) {
    case 'class':
      return { kind: 'class', ref: selection.value.name };
    case 'metric':
      return { kind: 'metric', ref: selection.value.name };
    case 'standard':
      return { kind: 'standard', ref: selection.value.name };
    case 'property':
    case 'function':
      return { kind: 'class', ref: selection.value.owner, item: selection.value.name };
    case 'relationship': {
      const refs = relationshipRefsByModel(model).get(selection.value.id) ?? [];
      const ref = refs.find((candidate) => index.unitsFor('relationship', candidate).length > 0);
      return { kind: 'relationship', ref: ref ?? selection.value.name };
    }
    default:
      return null;
  }
}

/** 选中项的核验进度：类/指标把名下关系/标准的说明一并计入，与画布角标口径一致。 */
export function selectionConfirmationProgress(
  selection: GraphSelection,
  index: ConfirmationIndex,
  model: OntologyModel,
): TAnchorProgress | null {
  switch (selection.kind) {
    case 'class':
      return index.progressFor(
        'class',
        selection.value.name,
        classAggregateRefs(model).get(selection.value.name),
      );
    case 'metric':
      return index.progressFor(
        'metric',
        selection.value.name,
        metricAggregateRefs(model).get(selection.value.name),
      );
    case 'standard':
      return index.progressFor('standard', selection.value.name);
    case 'property':
    case 'function':
      return index.progressForItem('class', selection.value.owner, selection.value.name);
    case 'relationship': {
      for (const ref of relationshipRefsByModel(model).get(selection.value.id) ?? []) {
        const progress = index.progressFor('relationship', ref);
        if (progress) {
          return progress;
        }
      }
      return null;
    }
    default:
      return null;
  }
}

/** 当前选中项的未核单元（与进度圈同口径），按稳定顺序，供点击进度圈依次跳转。 */
export function selectionPendingUnits(
  selection: GraphSelection,
  index: ConfirmationIndex,
  model: OntologyModel,
): TOntologyConfirmation[] {
  switch (selection.kind) {
    case 'class':
      return index.pendingUnits('class', selection.value.name, {
        extraRefs: classAggregateRefs(model).get(selection.value.name),
      });
    case 'metric':
      return index.pendingUnits('metric', selection.value.name, {
        extraRefs: metricAggregateRefs(model).get(selection.value.name),
      });
    case 'standard':
      return index.pendingUnits('standard', selection.value.name);
    case 'property':
    case 'function':
      return index.pendingUnits('class', selection.value.owner, { item: selection.value.name });
    case 'relationship': {
      const seen = new Set<string>();
      const out: TOntologyConfirmation[] = [];
      for (const ref of relationshipRefsByModel(model).get(selection.value.id) ?? []) {
        for (const unit of index.pendingUnits('relationship', ref)) {
          if (!seen.has(unit.id)) {
            seen.add(unit.id);
            out.push(unit);
          }
        }
      }
      return out;
    }
    default:
      return [];
  }
}

/** 点击进度圈后要跳去的位置：本面板内的字段，或某个子对象的详情面板。 */
export type TConfirmationJump =
  | { kind: 'field'; field: TConfirmationSlot }
  | { kind: 'select'; target: OntologyEntityTarget };

/** 选中项的稳定标识，用于在同一次停留内轮转待核项。 */
function selectionScopeKey(selection: GraphSelection): string {
  switch (selection.kind) {
    case 'class':
      return `class:${selection.value.name}`;
    case 'metric':
      return `metric:${selection.value.name}`;
    case 'standard':
      return `standard:${selection.value.name}`;
    case 'property':
      return `property:${selection.value.owner}:${selection.value.name}`;
    case 'function':
      return `function:${selection.value.owner}:${selection.value.name}`;
    case 'relationship':
      return `relationship:${selection.value.id}`;
    default:
      return 'ontology';
  }
}

/** 实体目标的稳定标识，与 selectionScopeKey 同构，供跳转到子对象后维持高亮。 */
function targetScopeKey(target: OntologyEntityTarget): string {
  switch (target.kind) {
    case 'class':
      return `class:${target.name}`;
    case 'metric':
      return `metric:${target.name}`;
    case 'standard':
      return `standard:${target.name}`;
    case 'property':
      return `property:${target.owner}:${target.name}`;
    case 'function':
      return `function:${target.owner}:${target.name}`;
    case 'relationship':
      return `relationship:${target.id}`;
    default:
      return 'ontology';
  }
}

/** 某口径锚点是否就是当前选中项自身的「含义说明」。 */
function isSelectionSelfAnchor(
  selection: GraphSelection,
  anchor: TCaliberAnchor,
  model: OntologyModel,
): boolean {
  const item = anchor.item?.trim() || null;
  switch (selection.kind) {
    case 'class':
      return anchor.kind === 'class' && anchor.ref === selection.value.name && item == null;
    case 'metric':
      return anchor.kind === 'metric' && anchor.ref === selection.value.name && item == null;
    case 'standard':
      return anchor.kind === 'standard' && anchor.ref === selection.value.name && item == null;
    case 'property':
    case 'function':
      return (
        anchor.kind === 'class' &&
        anchor.ref === selection.value.owner &&
        item === selection.value.name
      );
    case 'relationship':
      return (
        anchor.kind === 'relationship' &&
        item == null &&
        (relationshipRefsByModel(model).get(selection.value.id) ?? []).includes(anchor.ref)
      );
    default:
      return false;
  }
}

/** 自身锚点落在面板内的哪个字段：带 field 的按下沉字段，其余按自身含义说明的槽位规则。 */
function selfAnchorSlot(selection: GraphSelection, anchor: TCaliberAnchor): TConfirmationSlot {
  if (
    anchor.field === 'definition' ||
    anchor.field === 'guidance' ||
    anchor.field === 'dimensions' ||
    anchor.field === 'timeDimensions'
  ) {
    return anchor.field;
  }
  return selfDescriptionSlot(selection.kind);
}

/** 把一条未核单元解析成跳转目标：自身说明 → 面板内字段；子对象 → 选中该对象。 */
export function resolveConfirmationJump(
  selection: GraphSelection,
  model: OntologyModel,
  unit: TOntologyConfirmation,
): TConfirmationJump | null {
  const anchor = unit.anchor;
  if (isSelectionSelfAnchor(selection, anchor, model)) {
    return { kind: 'field', field: selfAnchorSlot(selection, anchor) };
  }
  const item = anchor.item?.trim() || null;
  if (anchor.kind === 'class' && item) {
    const isFunction =
      anchor.itemKind === 'function' ||
      model.functions.some((fn) => fn.owner === anchor.ref && fn.name === item);
    if (!isFunction) {
      return { kind: 'select', target: { kind: 'property', owner: anchor.ref, name: item } };
    }
    // 方法自己的定义字段在方法详情里，直接落在方法上、由目标面板自己决定高亮字段。
    return { kind: 'select', target: { kind: 'function', owner: anchor.ref, name: item } };
  }
  if (anchor.kind === 'relationship') {
    for (const [id, refs] of relationshipRefsByModel(model)) {
      if (refs.includes(anchor.ref)) {
        return { kind: 'select', target: { kind: 'relationship', id } };
      }
    }
    return null;
  }
  if (anchor.kind === 'standard') {
    return { kind: 'select', target: { kind: 'standard', name: anchor.ref } };
  }
  if (anchor.kind === 'metric') {
    return { kind: 'select', target: { kind: 'metric', name: anchor.ref } };
  }
  return null;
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


type ClassTab = 'basic' | 'properties' | 'functions' | 'metrics' | 'relationships' | 'binding' | 'domain';

const CLASS_TAB_KEYS = {
  basic: 'com_ui_ontology_class_entity_tab',
  properties: 'com_ui_ontology_property_section',
  metrics: 'com_ui_ontology_metric_section',
  relationships: 'com_ui_ontology_relationship_section',
  binding: 'com_ui_ontology_binding_tab',
  functions: 'com_ui_ontology_function_section',
  domain: 'com_ui_ontology_domains_tab',
} as const;

/** Metric detail tabs: the basic form plus one tab per outbound reference group. */
type MetricTab = 'metric' | 'facts' | 'dimensions' | 'timeDimensions' | 'judgedBy' | 'domain';

const METRIC_TAB_KEYS = {
  metric: 'com_ui_ontology_metric_section',
  facts: 'com_ui_ontology_metric_facts',
  dimensions: 'com_ui_ontology_metric_dimensions',
  timeDimensions: 'com_ui_ontology_metric_time_dimensions',
  judgedBy: 'com_ui_ontology_standard_section',
  domain: 'com_ui_ontology_domains_tab',
} as const;

/** Standard detail tabs: the basic form plus its reverse reference list. */
type StandardTab = 'standard' | 'references' | 'domain';

const STANDARD_TAB_KEYS = {
  standard: 'com_ui_ontology_standard_section',
  references: 'com_ui_ontology_standard_metrics',
  domain: 'com_ui_ontology_domains_tab',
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

/**
 * 「业务域视图」页签：上面两行操作——新建域（输入框 + 新建按钮）和添加已有域（下拉框 + 添加域按钮），
 * 下方单列表格列出所属域。一个术语可以属于多个域，所以每个域单独一行、可移出；新增只写 YAML 的 labels。
 */
function DomainTabContent({
  model,
  labels,
  disabled,
  onChangeLabels,
}: {
  model: OntologyModel;
  labels: string[];
  disabled: boolean;
  onChangeLabels: (value: string[]) => void;
}) {
  const localize = useLocalize();
  const domains = useMemo(() => buildDomains(model), [model]);
  const labelSet = new Set(labels);
  const myDomains = domains.filter((domain) => labelSet.has(domain.name));
  const otherDomains = domains.filter((domain) => !labelSet.has(domain.name));
  const colorByName = useMemo(() => {
    const map = new Map<string, string>();
    domains.forEach((domain, index) => {
      map.set(domain.name, DOMAIN_DOT_COLORS[index % DOMAIN_DOT_COLORS.length]);
    });
    return map;
  }, [domains]);
  const [draftName, setDraftName] = useState('');
  const [picked, setPicked] = useState('');
  /** A picked domain that has since been joined elsewhere must not stay selected. */
  const pickedDomain = otherDomains.some((domain) => domain.name === picked) ? picked : '';

  const trimmed = draftName.trim();
  /** An existing domain is never created twice; it is added from the dropdown instead. */
  const exists = trimmed.length > 0 && domains.some((domain) => domain.name === trimmed);
  const canCreate = !disabled && trimmed.length > 0 && !exists;

  const join = (name: string) => {
    if (disabled || labels.includes(name)) {
      return;
    }
    onChangeLabels([...labels, name]);
  };
  const leave = (name: string) => {
    if (disabled) {
      return;
    }
    onChangeLabels(labels.filter((label) => label !== name));
  };
  const create = () => {
    if (!canCreate) {
      return;
    }
    onChangeLabels([...labels, trimmed]);
    setDraftName('');
  };
  /** Both rows share one button look and width, so the two boxes line up. */
  const actionButtonClass =
    'h-8 w-full rounded-md border border-border-light px-2 text-xs text-text-primary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40';

  const addPicked = () => {
    if (!pickedDomain) {
      return;
    }
    join(pickedDomain);
    setPicked('');
  };

  return (
    <div className="space-y-3">
      {!disabled && (
        <div className="space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2">
            <div className="relative min-w-0">
              <input
                value={draftName}
                placeholder={localize('com_ui_ontology_domain_new_placeholder')}
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    create();
                  }
                }}
                className="h-8 w-full min-w-0 rounded-md border border-border-light bg-presentation px-2 text-xs text-text-primary outline-none focus:border-primary"
              />
              {exists && (
                <p
                  role="alert"
                  className="pointer-events-none absolute bottom-full left-0 z-20 mb-1 whitespace-nowrap rounded-md border border-border-light bg-surface-primary px-2 py-1 text-[11px] text-text-secondary shadow-md"
                >
                  {localize('com_ui_ontology_domain_exists', { name: trimmed })}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={create}
              disabled={!canCreate}
              className={actionButtonClass}
            >
              {localize('com_ui_ontology_domain_create_button')}
            </button>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-2">
            <select
              value={pickedDomain}
              onChange={(event) => setPicked(event.target.value)}
              disabled={otherDomains.length === 0}
              aria-label={localize('com_ui_ontology_domain_join')}
              className="h-8 w-full min-w-0 rounded-md border border-border-light bg-presentation px-2 text-xs text-text-primary outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">
                {otherDomains.length === 0
                  ? localize('com_ui_ontology_domain_no_joinable')
                  : localize('com_ui_ontology_domain_pick_placeholder')}
              </option>
              {otherDomains.map((domain) => (
                <option key={domain.name} value={domain.name}>
                  {domain.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={addPicked}
              disabled={!pickedDomain}
              className={actionButtonClass}
            >
              {localize('com_ui_ontology_domain_add')}
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1">
        <p className="text-xs font-medium text-text-secondary">
          {localize('com_ui_ontology_domain_mine')}
        </p>
        {myDomains.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border-light px-3 py-3 text-xs text-text-tertiary">
            {localize('com_ui_ontology_domain_empty')}
          </p>
        ) : (
          <table className="w-full overflow-hidden rounded-lg border border-border-light">
            <tbody>
              {myDomains.map((domain) => (
                <tr key={domain.name} className="border-b border-border-light last:border-b-0">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: colorByName.get(domain.name) }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate text-xs text-text-primary">
                        {domain.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                        {localize('com_ui_ontology_domain_member_count', {
                          count: domainMemberCount(domain),
                        })}
                      </span>
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => leave(domain.name)}
                          className="shrink-0 rounded-md px-1.5 py-1 text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                        >
                          {localize('com_ui_ontology_domain_leave')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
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
  return selection.kind === 'class' || selection.kind === 'metric' || selection.kind === 'individual'
    ? [...(selection.value.aliases ?? [])]
    : [];
}

function selectionLabels(selection: GraphSelection): string[] {
  return selection.kind === 'class' ||
    selection.kind === 'relationship' ||
    selection.kind === 'metric' ||
    selection.kind === 'standard' ||
    selection.kind === 'individual'
    ? [...(selection.value.labels ?? [])]
    : [];
}

function formForSelection(target: GraphSelection): InspectorFormValues {
  return {
    name: selectionName(target),
    displayName: selectionDisplayName(target),
    aliases: selectionAliases(target),
    labels: selectionLabels(target),
    description: target.value.description,
    version: target.kind === 'ontology' ? target.value.version : '',
    abstract: target.kind === 'class' && target.value.abstract,
    instantiable: target.kind !== 'class' || target.value.instantiable,
    cardinality: target.kind === 'relationship' ? target.value.cardinality : '',
    from: target.kind === 'relationship' ? target.value.from : '',
    to: target.kind === 'relationship' ? target.value.to : '',
    datatype: target.kind === 'property' ? target.value.datatype : '',
    values: target.kind === 'property' ? target.value.values.join('\n') : '',
    required: target.kind === 'property' && target.value.required,
    definition: target.kind === 'function' || target.kind === 'standard' ? target.value.definition : '',
    guidance: target.kind === 'metric' ? target.value.guidance : '',
    typeRef: target.kind === 'individual' ? target.value.typeRef : '',
    properties: target.kind === 'individual' ? { ...target.value.properties } : {},
  };
}

function individualPropertyText(value: unknown): string {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

function coerceIndividualProperty(raw: string, datatype: string | undefined): unknown {
  const type = (datatype ?? 'string').trim().toLowerCase();
  if (type === 'integer' || type === 'float' || type === 'double' || type === 'number') {
    const trimmed = raw.trim();
    // "1." is a typing intermediate; coercing it snaps the field back and swallows the next digit.
    if (trimmed.endsWith('.')) {
      return raw;
    }
    const parsed = Number(raw);
    return trimmed !== '' && Number.isFinite(parsed) ? parsed : raw;
  }
  if (type === 'boolean') {
    if (raw === 'true') {
      return true;
    }
    if (raw === 'false') {
      return false;
    }
    return raw;
  }
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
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
    case 'individual':
      return { kind: 'individual', name: selection.value.name };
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
  confirmationSlot,
  highlightField,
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
  /** 贴在标签旁的核验控件（口径确认状态 + 手动切换）。 */
  confirmationSlot?: ReactNode;
  /** 进度圈点击定位时高亮的字段（供滚动定位与视觉提示）。 */
  highlightField?: TConfirmationSlot;
}) {
  const localize = useLocalize();
  const issueId = useId();
  const fieldId = useId();
  const identifierRule = moduleName ? isValidOntologyModuleName : isValidOntologyIdentifier;
  const invalid = identifier && value.trim().length > 0 && !identifierRule(value);
  const borderClass = invalid ? ' border-border-destructive focus:border-border-destructive' : '';
  const className = `w-full rounded-lg border border-border-light bg-presentation px-3 text-sm text-text-primary outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${mono ? 'font-mono' : ''}${borderClass}`;
  return (
    <div
      className="block space-y-1.5 text-xs font-medium text-text-secondary"
      data-confirmation-highlight={highlightField}
      style={
        highlightField
          ? {
              outline: `2px solid ${CONFIRMATION_PENDING_COLOR}`,
              outlineOffset: '2px',
              borderRadius: '0.5rem',
            }
          : undefined
      }
    >
      <div className="flex items-center gap-1">
        <label htmlFor={fieldId} className="inline-flex items-center gap-1">
          {label}
          {required && (
            <span className="text-text-destructive" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {hint && <HintTip text={hint} />}
        {confirmationSlot}
      </div>
      {multiline ? (
        <textarea
          id={fieldId}
          value={value}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          rows={5}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={invalid}
          aria-describedby={invalid ? issueId : undefined}
          className={`${className} resize-y py-2 leading-5`}
        />
      ) : (
        <input
          id={fieldId}
          value={value}
          placeholder={label}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={invalid}
          aria-describedby={invalid ? issueId : undefined}
          className={`${className} h-10`}
        />
      )}
      {invalid && (
        <span id={issueId} className="block font-normal leading-5 text-text-destructive">
          {localize(moduleName ? 'com_ui_ontology_module_name_invalid' : 'com_ui_ontology_identifier_invalid')}
        </span>
      )}
    </div>
  );
}

export default function OntologyInspector({
  selection,
  model,
  source,
  onChange,
  onPendingEdit,
  onSelectTarget,
  onClose,
  variant = 'overlay',
  ontologyId,
  bindingContent = null,
  historicalBindingContent,
  bindingReadOnly = false,
  bindingSaving = false,
  bindingDirty = false,
  relationshipCreationDisabled = false,
  readOnly = false,
  onBindingContentChange,
  onBindingCancel,
  diagnostics = null,
  confirmationProgress = null,
  confirmationIndex = null,
  showConfirmations = true,
  onToggleConfirmation,
}: InspectorProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [newRelationshipSource, setNewRelationshipSource] = useState<string | null>(null);
  const [relationshipDraft, setRelationshipDraft] = useState<RelationshipDraft | null>(null);
  const [newRelationshipError, setNewRelationshipError] = useState('');
  const [form, setForm] = useState(() => formForSelection(selection));
  const { name, displayName, aliases, labels, description, version, instantiable, cardinality,
    from, to, datatype, values, required, definition, guidance, typeRef, properties } = form;
  const [error, setError] = useState('');
  const [fieldBlocked, setFieldBlocked] = useState(false);
  // Preserve raw input (including trailing spaces) across our own YAML updates.
  // Keeping the edit origin also restores the exact original YAML when a user reverts a field.
  const fieldEdit = useRef<{
    originalSource: string; originalSelection: GraphSelection;
    source: string; target: OntologyEntityTarget;
  } | null>(null);
  const [classTab, setClassTab] = useState<ClassTab>('basic');
  const [metricTab, setMetricTab] = useState<MetricTab>('metric');
  const [standardTab, setStandardTab] = useState<StandardTab>('standard');
  const [bindingTabRelationship, setBindingTabRelationship] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTitle, setDeleteTitle] = useState('');
  const [deleteDescription, setDeleteDescription] = useState<ReactNode>('');
  const deleteConfirmRef = useRef<(() => void) | null>(null);
  const [newChild, setNewChild] = useState<ChildKind | null>(null);
  /** 进度圈点击后要高亮/滚动的字段，连同其作用域，作用域变化时自动失效。 */
  const [confirmationJump, setConfirmationJump] = useState<{
    field: TConfirmationSlot;
    scope: string;
  } | null>(null);
  /** 同一次停留内的待核项轮转位置。 */
  const confirmationJumpCycleRef = useRef(0);
  const confirmationJumpScopeRef = useRef<string | null>(null);
  const confirmationJumpScrollRef = useRef(false);
  const confirmationJumpContainerRef = useRef<HTMLDivElement>(null);
  const returnClassTabRef = useRef<ClassTab | null>(null);
  const lastClassNameRef = useRef<string | null>(null);
  const lastTabRequest = useRef<GraphSelection | null>(null);
  const lastMetricNameRef = useRef<string | null>(null);
  const lastStandardNameRef = useRef<string | null>(null);
  /** Keep the owner of a new child fixed while browsing the graph. */
  const creatingTargetRef = useRef<OntologyEntityTarget | null>(null);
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

  /** 核验控件是否可用：开关打开、有索引、能写回时才渲染。 */
  const confirmationsVisible = Boolean(showConfirmations && confirmationIndex && onToggleConfirmation);

  /**
   * 选中项某个字段上的口径控件：既显示核验状态，也可点一下手动切换。
   * 没有锚点、或该字段没有「值得核」单元时不渲染。
   */
  const renderConfirmationSlot = (slot: TConfirmationSlot): ReactNode => {
    if (!confirmationsVisible || !confirmationIndex || !onToggleConfirmation) {
      return null;
    }
    const anchor = confirmationAnchorFor(selection, model, confirmationIndex, slot);
    if (!anchor) {
      return null;
    }
    const units = confirmationIndex.unitsFor(anchor.kind, anchor.ref, anchor.item, anchor.field);
    if (units.length === 0) {
      return null;
    }
    return (
      <ConfirmationToggle
        units={units}
        disabled={readOnly}
        onToggle={(unitIds, nextConfirmed) => onToggleConfirmation(unitIds, nextConfirmed)}
      />
    );
  };

  /** 当前仍需高亮的字段：作用域与选中项一致时才生效，切换对象后自动失效。 */
  const activeConfirmationJumpField =
    confirmationJump && confirmationJump.scope === selectionScopeKey(selection)
      ? confirmationJump.field
      : undefined;

  /** 点击标题进度圈：定位到当前选中项的下一个未核验内容位置，走完回到第一个。 */
  const jumpToPendingConfirmation = useCallback(() => {
    if (!confirmationIndex) {
      return;
    }
    const scope = selectionScopeKey(selection);
    if (confirmationJumpScopeRef.current !== scope) {
      confirmationJumpScopeRef.current = scope;
      confirmationJumpCycleRef.current = 0;
    }
    const pending = selectionPendingUnits(selection, confirmationIndex, model);
    if (pending.length === 0) {
      return;
    }
    const unit = pending[confirmationJumpCycleRef.current % pending.length];
    confirmationJumpCycleRef.current = (confirmationJumpCycleRef.current + 1) % pending.length;
    const jump = resolveConfirmationJump(selection, model, unit);
    if (!jump) {
      return;
    }
    if (jump.kind === 'select') {
      // 落到子对象后要核的字段：优先用单元自己的下沉字段（如方法定义），
      // 否则按自身含义说明的槽位规则（标准的含义说明即其定义、其余为描述）。
      const field: TConfirmationSlot =
        unit.anchor.field ?? selfDescriptionSlot(jump.target.kind);
      setConfirmationJump({ field, scope: targetScopeKey(jump.target) });
      confirmationJumpScrollRef.current = true;
      onSelectTarget(jump.target);
      return;
    }
    if (selection.kind === 'class') {
      setClassTab('basic');
    } else if (selection.kind === 'metric') {
      // 指标维度 / 时间维度在独立页签里，其余下沉字段（计算方法 & 约束）落在基本表单。
      setMetricTab(
        jump.field === 'dimensions' || jump.field === 'timeDimensions' ? jump.field : 'metric',
      );
    } else if (selection.kind === 'standard') {
      setStandardTab('standard');
    }
    setConfirmationJump({ field: jump.field, scope });
    confirmationJumpScrollRef.current = true;
  }, [confirmationIndex, model, onSelectTarget, selection]);

  useEffect(() => {
    if (!confirmationJumpScrollRef.current) {
      return;
    }
    confirmationJumpScrollRef.current = false;
    if (!confirmationJump || confirmationJump.scope !== selectionScopeKey(selection)) {
      return;
    }
    const container = confirmationJumpContainerRef.current;
    const target = container?.querySelector<HTMLElement>(
      `[data-confirmation-highlight="${confirmationJump.field}"]`,
    );
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center' });
    }
  }, [confirmationJump, selection]);

  /** Loads the selected entity's fields into the form; also discards a staged child. */
  const loadFormFromSelection = useCallback((target: GraphSelection) => {
    setForm(formForSelection(target));
    setFieldBlocked(false);
    fieldEdit.current = null;
  }, []);

  useEffect(() => {
    // A staged new entry keeps the user's input while they browse the graph: the
    // form stays put and targets the entity that opened it.
    if (newChild != null) {
      return;
    }
    const edit = fieldEdit.current;
    if (edit && edit.source === source && isSameEntityTarget(edit.target, targetForSelection(selection))) {
      return;
    }
    loadFormFromSelection(selection);
    setError('');
    setDeleteOpen(false);
    setNewRelationshipSource(null);
    setRelationshipDraft(null);
    setNewRelationshipError('');

    if (selection.kind === 'class') {
      const sameClass = lastClassNameRef.current === selection.value.name;
      if (selection.initialTab && lastTabRequest.current !== selection) {
        lastTabRequest.current = selection;
        setClassTab(selection.initialTab);
        returnClassTabRef.current = null;
      } else if (returnClassTabRef.current) {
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
  }, [selection, source, loadFormFromSelection, newChild, diagnostics]);

  const classItem = selection.kind === 'class' ? selection.value : null;
  const classTabSeverities = classItem ? diagnostics?.tabsForClass(classItem.name) ?? {} : {};
  const property = selection.kind === 'property' ? selection.value : null;
  const relationship = selection.kind === 'relationship' ? selection.value : null;
  const functionItem = selection.kind === 'function' ? selection.value : null;
  const metric = selection.kind === 'metric' ? selection.value : null;
  const standard = selection.kind === 'standard' ? selection.value : null;
  const individual = selection.kind === 'individual' ? selection.value : null;
  const individualValueMaps = individual
    ? individualValueMapPaths(bindingContent ?? '', individual.name)
    : [];
  const legacyLocked = needsMetricMigration(model);
  const canEdit =
    !readOnly &&
    !legacyLocked &&
    !classItem?.external &&
    relationship?.kind !== 'inheritance';
  const newRelationshipOpen = canEdit && !relationshipCreationDisabled &&
    newRelationshipSource != null && newRelationshipSource === classItem?.name;
  // The relationship creator occupies the whole panel, like the add-property and
  // add-function forms, so the tab strip and class lists step aside while it is open.
  const panelFormOpen = newChild != null || newRelationshipOpen;
  const closeNewRelationship = () => {
    setNewRelationshipSource(null);
    setRelationshipDraft(null);
    setNewRelationshipError('');
  };
  const saveNewRelationship = (next: RelationshipDraft) => {
    try {
      const created = addOntologyRelationship(source, next.from, next.to);
      const updated = updateOntologyRelationship(created.source, created.name, next);
      onChange(updated.source, { kind: 'class', name: newRelationshipSource ?? next.from });
      setNewRelationshipSource(null);
      setRelationshipDraft(null);
      return updated.source;
    } catch (cause) {
      setNewRelationshipError(localizeOntologyMutationError(localize, cause));
      return null;
    }
  };
  const canRemove =
    !readOnly &&
    !legacyLocked &&
    selection.kind !== 'ontology' &&
    !classItem?.external;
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
  const creating = newChild != null;
  // Properties need only an identifier; every other child also needs a display name.
  const canCreateChild = isValidOntologyIdentifier(name) &&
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

  /** Removes an item directly from the class property list without opening its detail form. */
  const removeClassProperty = (item: OntologyDataProperty) => {
    if (!classItem || !canEdit) {
      return;
    }
    try {
      const plan = planOntologyDeletion(source, bindingContent ?? '', {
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
          onChange(nextOntology, { kind: 'class', name: classItem.name }, nextBinding);
          setError('');
        };
        setDeleteOpen(true);
        return;
      }
    } catch (mutationError) {
      setError(localizeOntologyMutationError(localize, mutationError));
    }
  };

  function editField<K extends keyof InspectorFormValues>(key: K, value: InspectorFormValues[K]) {
    const next = { ...form, [key]: value };
    setForm(next);
    setError('');
    if (newChild || !canEdit) return;

    const previous = fieldEdit.current;
    const origin = previous?.source === source && isSameEntityTarget(previous.target, targetForSelection(selection)) ? previous : {
      originalSource: source, originalSelection: selection, source, target: targetForSelection(selection),
    };
    fieldEdit.current = origin;
    const original = origin.originalSelection;
    const base = origin.originalSource;
    let target = targetForSelection(original);
    let edited = base;
    try {
      if (hasUnsavedInspectorChanges(original, next)) {
        const validId = original.kind === 'ontology'
          ? isValidOntologyModuleName(next.name)
          : isValidOntologyIdentifier(next.name);
        const needsLabel = original.kind === 'function' || original.kind === 'metric' || original.kind === 'standard';
        if (!validId || (needsLabel && !next.displayName.trim())) {
          if (!next.name.trim() || (needsLabel && !next.displayName.trim())) {
            setError(localize('com_ui_ontology_name_required'));
          }
          setFieldBlocked(true);
          return;
        }
        switch (original.kind) {
          case 'ontology':
            edited = updateOntologyMetadata(base, { ...next, ontology: next.name });
            break;
          case 'class': {
            const result = updateOntologyClass(base, original.value.name, next);
            edited = result.source;
            target = { kind: 'class', name: result.name };
            break;
          }
          case 'property': {
            const { owner, name } = original.value;
            const result = updateOntologyDataProperty(base, owner, name, {
              ...next, values: next.values.split(/[\n,]/).map((item) => item.trim()).filter(Boolean),
            });
            edited = result.source;
            target = { kind: 'property', owner, name: result.name };
            break;
          }
          case 'function': {
            const { owner, name } = original.value;
            const result = updateOntologyFunction(base, owner, name, next);
            edited = result.source;
            target = { kind: 'function', owner, name: result.name };
            break;
          }
          case 'relationship': {
            const { definitionName, id } = original.value;
            const result = updateOntologyRelationship(base, definitionName, next);
            edited = result.source;
            target = { kind: 'relationship', id: id.replace(`relationship:${definitionName}:`, `relationship:${result.name}:`) };
            break;
          }
          case 'metric': {
            const result = updateOntologyMetric(base, original.value.name, next);
            edited = result.source;
            target = { kind: 'metric', name: result.name };
            break;
          }
          case 'standard': {
            const result = updateOntologyStandard(base, original.value.name, next);
            edited = result.source;
            target = { kind: 'standard', name: result.name };
            break;
          }
          case 'individual': {
            const result = updateOntologyIndividual(base, original.value.name, {
              name: next.name,
              displayName: next.displayName,
              typeRef: next.typeRef,
              description: next.description,
              aliases: next.aliases,
              labels: next.labels,
              properties: next.properties,
            });
            edited = result.source;
            target = { kind: 'individual', name: result.name };
            break;
          }
        }
      }
      fieldEdit.current = { ...origin, source: edited, target };
      setFieldBlocked(false);
      if (edited !== source) onChange(edited, target);
    } catch (cause) {
      setFieldBlocked(true);
      setError(localizeOntologyMutationError(localize, cause));
    }
  }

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
    } else if (individual) {
      nextSource = deleteOntologyIndividual(source, individual.name);
    }
    onChange(nextSource);
    onClose();
  };

  const openDeleteSelection = () => {
    if (selection.kind === 'class' || selection.kind === 'property' || selection.kind === 'individual') {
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
    setForm({ ...formForSelection(selection), name: '', displayName: '', aliases: [], description: '',
      datatype: kind === 'property' ? 'string' : '', values: '', required: false, definition: '', guidance: '' });
    creatingTargetRef.current = targetForSelection(selection);
    setNewChild(kind);
  };

  /**
   * Builds the pending child from the sidebar form and only then writes it to the
   * draft. The identifier and labels are user-authored, so a half-filled entry
   * never reaches the YAML. The toolbar handles version validation and persistence.
   */
  const createNewChild = (): string | null => {
    if (!newChild || !canCreateChild) {
      return null;
    }
    const childName = name.trim();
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
        return null;
      }
    } catch (cause) {
      setError(localizeOntologyMutationError(localize, cause));
      return null;
    }
    const canonicalSource = formatOntologyYaml(nextSource);
    creatingTargetRef.current = null;
    onChange(canonicalSource, nextTarget);
    setNewChild(null);
    return canonicalSource;
  };

  const childDirty = creating && Boolean(name || displayName || description || definition || guidance ||
    aliases.length || values || required || (newChild === 'property' && datatype !== 'string'));
  useLayoutEffect(() => {
    let edit: PendingInspectorEdit | null = null;
    if (childDirty) edit = { apply: canCreateChild ? createNewChild : null };
    else if (newRelationshipOpen && relationshipDraft) {
      edit = { apply: isValidOntologyIdentifier(relationshipDraft.name) && relationshipDraft.from && relationshipDraft.to
        ? () => saveNewRelationship(relationshipDraft) : null };
    } else if (fieldBlocked) edit = { apply: null };
    onPendingEdit?.(edit);
  });
  useLayoutEffect(() => () => onPendingEdit?.(null), [onPendingEdit]);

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
        {!newRelationshipOpen && !newChild && (
          <TitleConfirmationRing
            progress={confirmationProgress}
            onJump={showConfirmations && confirmationIndex ? jumpToPendingConfirmation : undefined}
          />
        )}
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
        ref={confirmationJumpContainerRef}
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
                editField('name', value);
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
                onChange={(value) => editField('displayName', value)}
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
                onChange={(value) => editField('aliases', value)}
                disabled={!canEdit}
              />
            )}
            {newChild === 'property' && (
              <>
                <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                  <span>{localize('com_ui_ontology_datatype')}</span>
                  <select
                    value={datatype}
                    onChange={(event) => editField('datatype', event.target.value)}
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
                    onChange={(value) => editField('values', value)}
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
                onChange={(value) => editField('description', value)}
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
                onChange={(value) => editField('description', value)}
                multiline
                disabled={!canEdit}
              />
            )}
            {newChild === 'function' && (
              <MentionTextarea
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={(value) => editField('definition', value)}
                model={model}
                exclude={name.trim() ? { kind: 'function', name: name.trim() } : undefined}
                disabled={!canEdit}
              />
            )}
            {newChild === 'standard' && (
              <Field
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={(value) => editField('definition', value)}
                multiline
                disabled={!canEdit}
              />
            )}
            {newChild === 'metric' && (
              <MentionTextarea
                label={localize('com_ui_ontology_guidance')}
                value={guidance}
                onChange={(value) => editField('guidance', value)}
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
                  onChange={(event) => editField('required', event.target.checked)}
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
            onDraftChange={setRelationshipDraft}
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
          historicalBindingContent === undefined && onBindingContentChange && onBindingCancel ? (
            <RelationshipBindingEditor
              key={`${ontologyId}:${relationship.id}`}
              ontologyId={ontologyId}
              ontologyContent={source}
              content={bindingContent}
              metadata={model.metadata}
              relationship={relationship}
              disabled={bindingReadOnly || !canEdit}
              saving={bindingSaving}
              dirty={bindingDirty}
              onChange={onBindingContentChange}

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
                onClick={() => setClassTab(tab)}
                aria-pressed={classTab === tab}
                className={`inline-flex min-h-9 shrink-0 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                  classTab === tab
                    ? 'bg-surface-active-alt text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                }`}
              >
                {localize(CLASS_TAB_KEYS[tab])}
                <SeverityDot severity={tab === 'domain' ? null : classTabSeverities[tab]} />
              </button>
            ))}
          </div>
        )}

        {!creating && metric && (
          <DetailTabBar
            tabs={METRIC_TABS}
            labels={METRIC_TAB_KEYS}
            active={metricTab}
            onSelect={setMetricTab}
          />
        )}

        {!creating && standard && (
          <DetailTabBar
            tabs={STANDARD_TABS}
            labels={STANDARD_TAB_KEYS}
            active={standardTab}
            onSelect={setStandardTab}
          />
        )}

        {!creating && classItem && classTab !== 'domain' && diagnostics?.severityForClass(classItem.name) ? (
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
                editField('name', value);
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
                onChange={(value) => editField('version', value)}
                disabled={!canEdit}
              />
            )}
            {!property && (
              <Field
                label={localize('com_ui_ontology_display_name')}
                value={displayName}
                onChange={(value) => editField('displayName', value)}
                disabled={!canEdit}
                required={Boolean(functionItem || metric || standard)}
              />
            )}
            {(classItem || metric || individual) && (
              <AliasInput
                label={localize('com_ui_ontology_aliases')}
                hint={localize('com_ui_ontology_aliases_hint')}
                placeholder={localize('com_ui_ontology_aliases_placeholder')}
                value={aliases}
                onChange={(value) => editField('aliases', value)}
                disabled={!canEdit}
              />
            )}
            {relationship && (
              <DomainTabContent
                model={model}
                labels={labels}
                disabled={!canEdit}
                onChangeLabels={(value) => editField('labels', value)}
              />
            )}
            {individual && (
              <AliasInput
                label={localize('com_ui_ontology_labels')}
                value={labels}
                onChange={(value) => editField('labels', value)}
                disabled={!canEdit}
              />
            )}
            {individual && (
              <div className="space-y-1.5 text-xs font-medium text-text-secondary">
                <span>{localize('com_ui_ontology_individual_type')}</span>
                <SearchableSelect
                  value={typeRef}
                  options={[
                    ...model.classes
                      .filter((item) => !item.external)
                      .map((item) => ({
                        value: item.name,
                        label:
                          item.displayName && item.displayName !== item.name
                            ? `${item.displayName} (${item.name})`
                            : item.name,
                      })),
                    ...(typeRef &&
                    !model.classes.some((item) => item.name === typeRef)
                      ? [{ value: typeRef, label: typeRef }]
                      : []),
                  ]}
                  label={localize('com_ui_ontology_individual_type')}
                  placeholder={localize('com_ui_select')}
                  searchPlaceholder={localize('com_ui_ontology_search_options')}
                  noResults={localize('com_ui_ontology_no_matching_options')}
                  onValueChange={(value) => editField('typeRef', value)}
                  disabled={!canEdit}
                  required
                />
              </div>
            )}
            {individual &&
              [
                ...new Set([
                  ...model.properties
                    .filter((item) => item.owner === typeRef)
                    .map((item) => item.name),
                  ...Object.keys(properties),
                ]),
              ].map((propertyName) => {
                const datatype = model.properties.find(
                  (item) => item.owner === typeRef && item.name === propertyName,
                )?.datatype;
                return (
                  <Field
                    key={propertyName}
                    label={propertyName}
                    value={individualPropertyText(properties[propertyName])}
                    onChange={(value) =>
                      editField('properties', {
                        ...properties,
                        [propertyName]: coerceIndividualProperty(value, datatype),
                      })
                    }
                    disabled={!canEdit}
                  />
                );
              })}
            {individual && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-text-secondary">
                  {localize('com_ui_ontology_individual_value_maps')}
                </p>
                {individualValueMaps.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border-medium p-3 text-xs text-text-secondary">
                    {localize('com_ui_ontology_individual_value_maps_empty')}
                  </p>
                ) : (
                  individualValueMaps.map((path) => (
                    <p key={path} className="font-mono text-xs text-text-primary">
                      {path}
                    </p>
                  ))
                )}
              </div>
            )}
            {property && (
              <>
                <label className="block space-y-1.5 text-xs font-medium text-text-secondary">
                  <span>{localize('com_ui_ontology_datatype')}</span>
                  <select
                    value={datatype}
                    onChange={(event) => editField('datatype', event.target.value)}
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
                    onChange={(value) => editField('values', value)}
                    multiline
                    disabled={!canEdit}
                  />
                )}
              </>
            )}
            {relationship && (
              <div className="grid grid-cols-2 gap-3">
                <EntitySelect entities={relationshipEntities} endpoint="from" value={from} onValueChange={(value) => editField('from', value)} disabled={!canEdit} />
                <EntitySelect entities={relationshipEntities} endpoint="to" value={to} onValueChange={(value) => editField('to', value)} disabled={!canEdit} />
              </div>
            )}
            {functionItem || metric ? (
              <MentionTextarea
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={(value) => editField('description', value)}
                model={model}
                exclude={
                  functionItem
                    ? { kind: 'function', name: functionItem.name }
                    : metric
                      ? { kind: 'metric', name: metric.name }
                      : undefined
                }
                disabled={!canEdit}
                confirmationSlot={renderConfirmationSlot('description')}
                highlightField={
                  activeConfirmationJumpField === 'description' ? 'description' : undefined
                }
              />
            ) : (
              <Field
                label={localize('com_ui_description')}
                hint={localize('com_ui_ontology_description_hint')}
                value={description}
                onChange={(value) => editField('description', value)}
                multiline
                disabled={!canEdit}
                confirmationSlot={renderConfirmationSlot('description')}
                highlightField={
                  activeConfirmationJumpField === 'description' ? 'description' : undefined
                }
              />
            )}
            {functionItem && (
              <MentionTextarea
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={(value) => editField('definition', value)}
                model={model}
                exclude={{ kind: 'function', name: functionItem.name }}
                disabled={!canEdit}
                confirmationSlot={renderConfirmationSlot('definition')}
                highlightField={
                  activeConfirmationJumpField === 'definition' ? 'definition' : undefined
                }
              />
            )}
            {standard && (
              <Field
                label={localize('com_ui_ontology_definition')}
                value={definition}
                onChange={(value) => editField('definition', value)}
                multiline
                disabled={!canEdit}
                confirmationSlot={renderConfirmationSlot('definition')}
                highlightField={
                  activeConfirmationJumpField === 'definition' ? 'definition' : undefined
                }
              />
            )}
            {metric && (
              <>
                <MentionTextarea
                  label={localize('com_ui_ontology_guidance')}
                  value={guidance}
                  onChange={(value) => editField('guidance', value)}
                  model={model}
                  exclude={{ kind: 'metric', name: metric.name }}
                  disabled={!canEdit}
                  confirmationSlot={renderConfirmationSlot('guidance')}
                  highlightField={
                    activeConfirmationJumpField === 'guidance' ? 'guidance' : undefined
                  }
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
                  onChange={(event) => editField('instantiable', event.target.checked)}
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
                    onChange={(event) => editField('required', event.target.checked)}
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
                  onChange={(event) => editField('cardinality', event.target.value)}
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

        {!creating && metric && metricTab !== 'metric' && metricTab !== 'domain' && (
          <div
            className="space-y-3"
            data-confirmation-highlight={
              activeConfirmationJumpField === metricTab ? metricTab : undefined
            }
            style={
              activeConfirmationJumpField === metricTab
                ? {
                    outline: `2px solid ${CONFIRMATION_PENDING_COLOR}`,
                    outlineOffset: '2px',
                    borderRadius: '0.5rem',
                  }
                : undefined
            }
          >
            <MetricReferenceEditor
              metric={metric}
              model={model}
              disabled={!canEdit}
              fields={[metricTab]}
              fieldSlots={{
                dimensions: renderConfirmationSlot('dimensions'),
                timeDimensions: renderConfirmationSlot('timeDimensions'),
              }}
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

        {!creating &&
          (classItem
            ? classTab === 'domain'
            : metric
              ? metricTab === 'domain'
              : standard
                ? standardTab === 'domain'
                : false) && (
            <DomainTabContent
              model={model}
              labels={labels}
              disabled={!canEdit}
              onChangeLabels={(value) => editField('labels', value)}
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
              const propertyConfirmation =
                showConfirmations && confirmationIndex
                  ? confirmationIndex.stateForItem('class', item.owner, item.name)
                  : null;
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
                      onSelectTarget({ kind: 'property', owner: item.owner, name: item.name })
                    }
                    className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-sm text-text-primary">
                      {item.name}
                    </span>
                    <span className="shrink-0 text-xs text-text-tertiary">{item.datatype}</span>
                    <ConfirmationMark state={propertyConfirmation} />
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
              {localize('com_ui_ontology_class_add_property')}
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
                    onSelectTarget({ kind: 'function', owner: item.owner, name: item.name })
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
              {localize('com_ui_ontology_class_add_function')}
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
                  onClick={() => onSelectTarget({ kind: 'metric', name: item.name })}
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
                  onClick={() => onSelectTarget({ kind: 'relationship', id: item.id })}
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

        {classItem && classTab === 'binding' && historicalBindingContent === undefined && onBindingContentChange && onBindingCancel && (
          <ClassBindingEditor
            content={bindingContent}
            metadata={model.metadata}
            className={classItem.name}
            properties={classProperties}
            relationships={model.relationships}
            readOnly={bindingReadOnly || !canEdit}
            saving={bindingSaving}
            dirty={bindingDirty}
            onChange={onBindingContentChange}
            onReplace={(nextBinding) => onChange(source, { kind: 'class', name: classItem.name }, nextBinding)}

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

      {!panelFormOpen && canRemove && !relationshipBindingTab && (
        <div className="flex items-center gap-2 border-t border-border-light p-3">
          <button
            type="button"
            onClick={openDeleteSelection}
            className="flex size-11 items-center justify-center rounded-lg border border-border-light text-text-destructive hover:bg-surface-hover"
            aria-label={localize('com_ui_delete')}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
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
            onClick={createNewChild}
            disabled={!canCreateChild}
            className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_ontology_canvas_add')}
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
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_ontology_canvas_add')}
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
