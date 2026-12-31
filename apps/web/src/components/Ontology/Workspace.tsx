import { parse as parseYaml } from 'yaml';
import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { resolveSelectedOntologyId, searchParamsWithOntology } from './selection';
import { useQueryClient } from '@tanstack/react-query';
import logoUrl from '~/assets/logo.svg';
import {
  AlignLeft,
  BookOpen,
  CirclePlus,
  Database,
  Download,
  Eye,
  FileQuestion,
  Github,
  Globe,
  ListChecks,
  Maximize2,
  Minus,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  TriangleAlert,
  Upload,
  X,

  Archive,} from 'lucide-react';
import {
  Spinner,
  useToastContext,
} from '@librechat/client';
import type {
  TOntologyBinding,
  TOntologyDetail,
  TOntologyProduct,
} from 'librechat-data-provider';
import {
  fetchOntologyBindingsOnce,
  fetchOntologyVersion,
  useApplyOntologyMutation,
  useCreateOntologyBindingMutation,
  useCreateOntologyMutation,
  useDeleteOntologyMutation,
  useGetOntologiesQuery,
  useGetOntologyBindingsQuery,
  useGetOntologyConfirmationsQuery,
  useGetOntologyQuery,
  useGetOntologyVersionsQuery,
  useInstantiateRun,
  summarizeAolJobProgress,
  useUpdateOntologyBindingMutation,
  useUpdateOntologyMutation,
  useSaveOntologyVersionMutation,
  useToggleCaliberConfirmationMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { api } from '~/api/client';
import { QueryKeys } from '~/shims/data-provider';
import { useOntologyRuntime } from '~/runtime';
import { buildEntityGroups, countEntityGroups, isSameEntityTarget } from './entities';
import EntitySidebar, { DOT_CLASS, DOT_STANDARD } from './EntitySidebar';
import { FloatingTip } from './FloatingTip';
import { GITHUB_HOST, GITHUB_URL, OFFICIAL_SITE_HOST, OFFICIAL_SITE_URL } from './links';
import { useOntologyRemoteSync } from './remoteSync';
import OntologyConflictDialog from './OntologyConflictDialog';
import { clearDraft, decideDraftRestore, readDraft, writeDraft, type StoredDraft } from './draftStore';
import {
  loadSidebarCollapsed,
  loadWorkspaceView,
  saveSidebarCollapsed,
  saveWorkspaceView,
  type WorkspaceViewState,
} from './workspaceViewStore';
import ImportDialog from './ImportDialog';
import CaseGuideDialog from './CaseGuideDialog';
import PlatformUpdateNotice from './PlatformUpdateNotice';
import OntologyConfirm from './Confirm';
import ImportErrorDialog, { type ImportFailure, type ImportFile } from './BindingImportErrorDialog';
import { DELETE_CONFIRM_KEYS, type GraphSelection } from './Inspector';
import type {
  OntologyCanvasPoint,
  OntologyEntityTarget,
  OntologyGraphControls,
  ReuseSelectionSnapshot,
} from './graphTypes';
import { PendingFormContext, useWorkspaceForms } from './pendingForms';
import type { PendingInspectorEdit } from './inspectorChanges';
import { selectionForTarget } from './selection';
import FirstVisitHint from './FirstVisitHint';
import OntologyNameDialog from './NameDialog';
import VersionHistory from './VersionHistory';
import VersionDiffDialog from './VersionDiffDialog';
import HealthDialog from './diagnostics/HealthDialog';
import AnalysisList from './AnalysisList';
import ReverseDraftDialog from './ReverseDraftDialog';
import { runOntologyHealthCheck, type HealthItem } from './diagnostics/health';
import { useGetOntologyVersionDiffQuery } from '~/data-provider';
import { useGetDatasourcesQuery } from '~/data-provider';
import type { MetricTrialTable } from './metric/trial';
import { useVersionSaveDialog } from './VersionSaveDialog';
import ClassDialog from './ClassDialog';
import type { ClassDraft } from './ClassDialog';
import {
  copyOntologyClass,
  copyOntologyRelationship,
  cutOntologyClass,
  cutOntologyRelationship,
  pasteOntologyClipboard,
} from './clipboard';
import type { OntologyClipboard } from './clipboard';
import {
  formatOntologyIssues,
  isRevisionConflictError,
  localizeOntologyApiError,
  localizeOntologyMutationError,
} from './issues';
import {
  createDiagnosticsSession,
  dismissDiagnosticsBanner,
  recomputeDiagnostics,
  resetDiagnostics,
  type DiagnosticsSession,
} from './diagnostics';
import DiagnosticsSummary, { DiagnosticList } from './diagnostics/DiagnosticsSummary';
import { precheckImport } from './importPrecheck';
import { activateDiagnostics } from './diagnostics/session';
import type { LocatedIssue } from './diagnostics/types';
import {
  createValidationSession,
  evaluateOntologyGate,
  pairPrecheck,
  runGuardedOntologyGate,
} from './validationGate';
import {
  instantiateOutcomeToast,
  instantiateStatusLabel,
  isInstantiateIntermediate,
} from './instantiateStatus';
import type { OntologyGraphLayer } from './product';
import { ProductGroupDialog, removeOntologyProduct } from './product';
import { buildDomains } from './domain';
import DomainCreateDialog from './domain/DomainCreateDialog';
import SelectionInspectorRail from './SelectionInspectorRail';
import OntologyDeletionDescription from './DeletionDescription';
import { planOntologyDeletion } from './deletionCascade';
import { DEFAULT_COLLAPSED_WIDTH, PanelResizer, useResizableWidth } from './PanelResizer';
import {
  formatOntologyYaml,
  addOntologyClassNamed,
  addOntologyDataProperty,
  addOntologyFunction,
  addOntologyLabelToClasses,
  addOntologyMetric,
  addOntologyRelationship,
  addOntologyStandard,
  addOntologyIndividual,
  deleteOntologyClass,
  deleteOntologyDataProperty,
  deleteOntologyFunction,
  deleteOntologyMetric,
  deleteOntologyRelationship,
  deleteOntologyStandard,
  deleteOntologyIndividual,
  ONTOLOGY_METRIC_REFERENCE_FIELDS,
  OntologyModelError,
  parseOntology,
  setOntologyMetricReferences,
  updateOntologyDataProperty,
  updateOntologyFunction,
  nextPublishVersion,
  setOntologyVersion,
  updateOntologyMetadata,
  updateOntologyMetric,
  updateOntologyRelationship,
  updateOntologyStandard,
  updateOntologyIndividual,
} from './model';
import type { MetricDraft } from './metric';
import { MetricDialog, migrateLegacyMetrics, migrateTimeDimensions, needsMetricMigration } from './metric';
import { metricsWithinClasses } from './metric/refs';
import type { StandardDraft } from './standard/dialog';
import { StandardDialog } from './standard/dialog';
import type { IndividualDraft } from './individual/dialog';
import { IndividualDialog } from './individual/dialog';
import type { RelationshipDraft } from './RelationshipDialog';
import RelationshipDialog from './RelationshipDialog';
import type { ImportParseResult } from './transfer';
import {
  buildOntologyExportFileName,
  countOntologyImportStats,
  downloadOntologyZip,
  hasOntologyDraftContent,
  readOntologyImportFile,
} from './transfer';
import type { OntologyBindingTransfer, OntologyViewTransfer } from './transfer';
import {
  deletedOntologyBindings,
  editOntologyBindings,
  mergeClassBindingFromTable,
  orphanedOntologyBindings,
  parseBinding,
  replayBindingDraftChange,
  setBindingOntologyVersion,
  type BindingRemovals,
  resolveSource,
} from './binding/model';
import BindingCreatePanel from './binding/CreatePanel';
import { cn } from '~/utils';

const OntologyYamlEditor = lazy(() => import('./Editor'));
const OntologyGraph = lazy(() => import('./Graph'));

type EditorMode = WorkspaceViewState['mode'];

type DraftHistoryEntry = {
  source: string;
  deletedBindings?: { removals: BindingRemovals; content: string };
  bindingChange?: { before: string; after: string };
};
type TextFileTab = WorkspaceViewState['textTab'];

type BindingEditorState = {
  ontologyId: string;
  bindingId: string | null;
  revision: number;
  saved: string;
  draft: string;
};

type RestoreState = 'idle' | 'loading' | 'ready';

type ConflictIntent =
  | { kind: 'restore' }
  | { kind: 'save'; description: string; contentOverride?: string };

type ConflictState = {
  remote: { ontology: TOntologyDetail; binding: TOntologyBinding | null };
  local: StoredDraft;
  intent: ConflictIntent;
};

export type OntologyPageTab = 'ontology' | 'datasources' | 'analyses';

type OntologyWorkspaceProps = {
  pageTab?: OntologyPageTab;
  onPageTabChange?: (tab: OntologyPageTab) => void;
  datasourcesPanel?: ReactNode;
};

const SIDEBAR_MIN_WIDTH = 208;
const SIDEBAR_MAX_WIDTH = 480;
/** 收起态轨道宽度，与侧栏 `w-12` 一致；数值与面板默认收起宽度同源。 */
const SIDEBAR_COLLAPSED_WIDTH = DEFAULT_COLLAPSED_WIDTH;

const TOOL_BUTTON =
  'flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border-light px-3 text-sm text-text-primary transition-colors duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40';

const ICON_BUTTON =
  'flex size-10 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40';

const ACTION_TOOLTIP_SURFACE =
  'pointer-events-none whitespace-nowrap rounded-md border border-border-light bg-surface-primary px-2.5 py-1.5 text-xs text-text-primary shadow-md';

const TOOLBAR_ACTION_TOOLTIP = cn(
  ACTION_TOOLTIP_SURFACE,
  // `focus-visible` rather than `focus-within`: a mouse click leaves the button
  // focused, which used to keep the label on screen long after the click.
  'invisible absolute top-full z-50 mt-1 group-hover:visible peer-focus-visible:visible',
);

const FILE_ACTION_TOOLTIP = cn(TOOLBAR_ACTION_TOOLTIP, 'right-0');

/** 指标沿用画布节点的「椭圆（胶囊）」外形与配色，高度与相邻两类圆点对齐，仅在横向略扁成椭圆。 */
const ADD_METRIC_ELLIPSE =
  'h-2.5 w-4 shrink-0 rounded-full border border-[#A05D45] bg-[#FDE8DF]';

/** 工具栏行的 `gap-2`，量算可用宽度时按同一间距扣减。 */
const TOOLBAR_GAP = 8;
/** 图标按钮的自然宽度（`size-10`）。 */
const TOOLBAR_ICON_WIDTH = 40;

/** 工具栏右侧低优先级动作的展示顺序（从左到右依次渲染）。 */
const LOW_PRIORITY_ACTIONS = ['import', 'export', 'format', 'validate'] as const;
type LowPriorityAction = (typeof LOW_PRIORITY_ACTIONS)[number];

/**
 * 收起顺序：越靠前越先让位。导入/导出这类文件操作最先收，格式化/校验留到最后；
 * 只有真的放不下时才收。
 */
const LOW_PRIORITY_DROP_ORDER: readonly LowPriorityAction[] = [
  'import',
  'export',
  'format',
  'validate',
];

function CanvasFloatingButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="group relative shrink-0">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className="peer flex size-8 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
      >
        {children}
      </button>
      <span
        aria-hidden="true"
        className={cn(
          ACTION_TOOLTIP_SURFACE,
          'invisible absolute bottom-full left-1/2 z-50 mb-1 -translate-x-1/2 group-hover:visible peer-focus-visible:visible',
        )}
      >
        {label}
      </span>
    </div>
  );
}

const SIDE_ICON_BUTTON =
  'flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40';

function productsEqual(left: TOntologyProduct[], right: TOntologyProduct[]): boolean {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((product, index) => {
        const other = right[index];
        return (
          other != null &&
          product.id === other.id &&
          product.name === other.name &&
          product.code === other.code &&
          product.thumbnail === other.thumbnail &&
          product.createdAt === other.createdAt &&
          product.updatedAt === other.updatedAt &&
          product.entityNames.length === other.entityNames.length &&
          product.entityNames.every((name, entityIndex) => name === other.entityNames[entityIndex])
        );
      }))
  );
}

/** Imported views as products, keeping only the members the target ontology defines. */
function importedProducts(views: OntologyViewTransfer[], source: string): TOntologyProduct[] {
  const defined = new Set(
    parseOntology(source).classes.filter((item) => !item.external).map((item) => item.name),
  );
  const now = new Date().toISOString();
  return views.map((view) => ({
    id: view.id,
    name: view.name,
    code: view.code,
    entityNames: view.entityNames.filter((name) => defined.has(name)),
    createdAt: view.createdAt || now,
    updatedAt: view.updatedAt || now,
  }));
}

function deleteConfirmCopy(
  selection: GraphSelection,
  localize: (phrase: string) => string,
): { title: string; description: string } {
  const keys = DELETE_CONFIRM_KEYS[selection.kind];
  return { title: localize(keys.title), description: localize(keys.description) };
}

function deleteSelectedEntity(source: string, selection: GraphSelection): string | null {
  if (selection.kind === 'class') {
    if (selection.value.external) {
      return null;
    }
    return deleteOntologyClass(source, selection.value.name);
  }
  if (selection.kind === 'property') {
    return deleteOntologyDataProperty(source, selection.value.owner, selection.value.name);
  }
  if (selection.kind === 'relationship') {
    return deleteOntologyRelationship(source, selection.value);
  }
  if (selection.kind === 'function') {
    return deleteOntologyFunction(source, selection.value.owner, selection.value.name);
  }
  if (selection.kind === 'metric') {
    return deleteOntologyMetric(source, selection.value.name);
  }
  if (selection.kind === 'standard') {
    return deleteOntologyStandard(source, selection.value.name);
  }
  if (selection.kind === 'individual') {
    return deleteOntologyIndividual(source, selection.value.name);
  }
  return null;
}

const PAGE_TABS = [
  { id: 'ontology' as const, labelKey: 'com_ui_ontology_tab_ontology', icon: Network },
  { id: 'datasources' as const, labelKey: 'com_nav_setting_datasources', icon: Database },
  { id: 'analyses' as const, labelKey: 'com_ui_ontology_tab_analyses', icon: Archive },
] as const;

const SELECTED_ONTOLOGY_KEY = 'ontology_editor_selected_id';

function readSelectedOntologyId(): string | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  const value = localStorage.getItem(SELECTED_ONTOLOGY_KEY)?.trim();
  return value ? value : null;
}

function rememberSelectedOntologyId(id: string | null): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  if (!id) {
    localStorage.removeItem(SELECTED_ONTOLOGY_KEY);
    return;
  }
  localStorage.setItem(SELECTED_ONTOLOGY_KEY, id);
}

/**
 * Standalone ontology editing workspace backed by MongoDB documents.
 * Import still only updates the local draft until the user saves.
 */
/** Owns the diff query so the workspace only tracks which pair was picked. */
function VersionDiffHost({ ontologyId, pair, onClose }: {
  ontologyId: string | null;
  pair: { version: number; against: number };
  onClose: () => void;
}) {
  const localize = useLocalize();
  const diffQuery = useGetOntologyVersionDiffQuery(
    ontologyId,
    pair.version,
    pair.against,
  );
  if (diffQuery.isError) {
    return (
      <div
        role="alert"
        className="fixed bottom-4 right-4 z-[300] rounded-md border border-border-light bg-surface-primary px-4 py-3 text-sm text-text-primary shadow-lg"
      >
        <div className="flex items-center gap-3">
          <span>{localize('com_ui_ontology_diff_failed')}</span>
          <button
            type="button"
            className="min-h-7 rounded px-2 text-sm text-primary hover:underline focus-visible:outline-primary"
            onClick={() => void diffQuery.refetch()}
          >
            {localize('com_ui_retry')}
          </button>
          <button
            type="button"
            className="min-h-7 rounded px-2 text-sm text-text-secondary hover:underline focus-visible:outline-primary"
            onClick={onClose}
          >
            {localize('com_ui_ontology_diff_close')}
          </button>
        </div>
      </div>
    );
  }
  if (!diffQuery.data) {
    return null;
  }
  return <VersionDiffDialog open diff={diffQuery.data.diff} onClose={onClose} />;
}

export default function OntologyWorkspace({
  pageTab = 'ontology',
  onPageTabChange,
  datasourcesPanel,
}: OntologyWorkspaceProps) {
  const localize = useLocalize();
  const pageTabId = useId();
  const hasDatasources = datasourcesPanel != null;
  const showOntologyWorkspace = pageTab === 'ontology' || !hasDatasources;
  const { onActiveOntologyChange, showApply } = useOntologyRuntime();
  const { showToast } = useToastContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const requested = searchParams.get('ontology')?.trim();
    return requested || readSelectedOntologyId();
  });
  const [mode, setMode] = useState<EditorMode>('graph');
  const [textTab, setTextTab] = useState<TextFileTab>('ontology');
  const [bindingEditor, setBindingEditor] = useState<BindingEditorState | null>(null);
  const [bindingLoadFailed, setBindingLoadFailed] = useState(false);
  const [draft, setDraft] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [savedRevision, setSavedRevision] = useState(0);
  const [products, setProducts] = useState<TOntologyProduct[]>([]);
  const [savedProducts, setSavedProducts] = useState<TOntologyProduct[]>([]);
  const [graphLayer, setGraphLayer] = useState<OntologyGraphLayer>('full');
  const [metricLayer, setMetricLayer] = useState<false | 'related' | 'all'>('related');
  /** 是否在画布/详情显示口径核验情况（角标与比例），默认显示。 */
  const [showConfirmations, setShowConfirmations] = useState(true);
  /** Overview only: collapse every view box into a single entity. */
  const [blackBox, setBlackBox] = useState(false);
  /** Domain overview only: collapse every domain box into a single entity. */
  const [domainBlackBox, setDomainBlackBox] = useState(false);
  const [addPanelOpen, setAddPanelOpen] = useState(false);
  const addPanelRef = useRef<HTMLDivElement>(null);
  const addToggleRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarActionsRef = useRef<HTMLDivElement>(null);
  const toolbarLowPriorityRef = useRef<HTMLDivElement>(null);
  /** 按收起顺序需要让位的低优先级动作数量，由工具栏真实宽度算出。 */
  const [lowPriorityDropped, setLowPriorityDropped] = useState(0);
  const [metricDialog, setMetricDialog] = useState<{
    name: string;
    isNew: boolean;
    error: string;
  } | null>(null);
  const [standardDialog, setStandardDialog] = useState<{
    name: string;
    isNew: boolean;
    error: string;
  } | null>(null);
  const [individualDialog, setIndividualDialog] = useState<{
    name: string;
    isNew: boolean;
    error: string;
  } | null>(null);
  const [relationshipDialog, setRelationshipDialog] = useState<{
    name: string;
    isNew: boolean;
    error: string;
  } | null>(null);
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [classDialogError, setClassDialogError] = useState('');
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  /** Selected domain label; null means the all-domains overview. */
  const [activeDomain, setActiveDomain] = useState<string | null>(null);
  /** A new domain is being assembled from entities picked on the canvas. */
  const [domainCreating, setDomainCreating] = useState(false);
  const [domainDialogOpen, setDomainDialogOpen] = useState(false);
  const [reuseMode, setReuseMode] = useState(false);
  const [reuseSnapshot, setReuseSnapshot] = useState<ReuseSelectionSnapshot>({
    entities: [],
    relationCount: 0,
  });
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [activeEntity, setActiveEntity] = useState<OntologyEntityTarget | null>(null);
  const forms = useWorkspaceForms();
  const pendingInspectorEdit = useRef<PendingInspectorEdit | null>(null);
  const [inspectorEditState, setInspectorEditState] = useState<'clean' | 'ready' | 'incomplete'>('clean');
  const reportInspectorEdit = useCallback((edit: PendingInspectorEdit | null) => {
    pendingInspectorEdit.current = edit;
    setInspectorEditState(edit == null ? 'clean' : edit.apply ? 'ready' : 'incomplete');
  }, []);
  const hasPendingForm = forms.dirty || inspectorEditState !== 'clean';
  const [inspectorSelection, setInspectorSelection] = useState<GraphSelection | null>(null);
  const [sidebarCollapsed, setNavCollapsed] = useState(() => loadSidebarCollapsed());
  const [viewHydratedId, setViewHydratedId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [restoreState, setRestoreState] = useState<RestoreState>('idle');
  /**
   * Ontology whose content is currently loaded into `draft`. Cleared on a switch so the
   * canvas waits for the new content instead of parsing the emptied draft as a YAML error.
   */
  const [contentOntologyId, setContentOntologyId] = useState<string | null>(null);
  /** Bumps Monaco model identity after import so the text view remounts with new content. */
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [diagnosticsSession, setDiagnosticsSession] = useState<DiagnosticsSession>(() =>
    createDiagnosticsSession(),
  );
  const [importBusy, setImportBusy] = useState(false);
  const [importFailure, setImportFailure] = useState<ImportFailure | null>(null);
  const pendingImportName = useRef<string | undefined>(undefined);
  const pendingImportFile = useRef<ImportFile | null>(null);
  const importTicket = useRef(0);
  const pendingImportTarget = useRef<string | null>(null);
  const pendingImportTicket = useRef(0);
  /** Custom views the pending import carried; undefined when it carried none. */
  const pendingImportViews = useRef<OntologyViewTransfer[] | undefined>(undefined);
  const [yamlFocus, setYamlFocus] = useState<{ line: number; column: number } | null>(null);
  const [bindingFeedback, setBindingFeedback] = useState<{
    ontologyId: string; source: string; binding: string; issues: LocatedIssue[];
  } | null>(null);
  const { ask: askForDescription, clearDescription, dialog: versionSaveDialog } = useVersionSaveDialog(selectedId);
  const [caseGuideOpen, setCaseGuideOpen] = useState(false);
  const [diffPair, setDiffPair] = useState<{ version: number; against: number } | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const versionHistoryTrigger = useRef<HTMLButtonElement>(null);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [pendingImportSource, setPendingImportSource] = useState<string | null>(null);
  const [pendingImportBindings, setPendingImportBindings] = useState<OntologyBindingTransfer[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: ReactNode;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
    onCancel?: () => void;
  } | null>(null);
  const [nameDialog, setNameDialog] = useState<{
    mode: 'create' | 'rename';
    initialValue: string;
  } | null>(null);
  const graphControls = useRef<OntologyGraphControls | null>(null);
  const preserveViewportRef = useRef(false);
  const activeEntityRef = useRef<OntologyEntityTarget | null>(null);
  const loadedVersionRef = useRef('');
  /** YAML version last loaded or explicitly saved. A manual edit differs from this. */
  const committedYamlVersionRef = useRef<string | null>(null);
  /** Head version number last observed in the version list. */
  const seenHeadVersionRef = useRef<number | null>(null);
  /** A remote apply is waiting for the refreshed version list to show a new version. */
  const remoteVersionPendingRef = useRef(false);
  /** Version to advance past after keeping local edits in a save conflict. */
  const remoteVersionFloorRef = useRef<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const listQuery = useGetOntologiesQuery();
  const ontologies = useMemo(
    () => listQuery.data?.ontologies ?? [],
    [listQuery.data?.ontologies],
  );

  const selectedMeta = useMemo(
    () => ontologies.find((item) => item.id === selectedId) ?? null,
    [ontologies, selectedId],
  );

  useEffect(() => {
    if (!onActiveOntologyChange) {
      return;
    }
    if (!selectedMeta) {
      onActiveOntologyChange(null);
      return;
    }
    const displayName =
      selectedMeta.displayName?.trim() || selectedMeta.slug?.trim() || '';
    onActiveOntologyChange({
      id: selectedMeta.id,
      displayName,
    });
  }, [onActiveOntologyChange, selectedMeta]);

  const editable = selectedId != null;
  const [historyVersion, setHistoryVersion] = useState<number | null>(null);
  const [historyBindingContent, setHistoryBindingContent] = useState<string | null>(null);
  const historyRequestRef = useRef(0);
  const selectedOntologyRef = useRef(selectedId);
  selectedOntologyRef.current = selectedId;
  const validationSessionRef = useRef(createValidationSession());
  useEffect(() => {
    validationSessionRef.current.invalidate();
  }, [selectedId]);
  const workingDraftRef = useRef('');
  const workingProductsRef = useRef<TOntologyProduct[]>([]);
  const savedRevisionRef = useRef(0);
  const historyVersionRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const productsRef = useRef(products);
  const savedContentRef = useRef('');
  const savedProductsRef = useRef<TOntologyProduct[]>([]);
  const bindingEditorRef = useRef<BindingEditorState | null>(null);
  const cacheFailedRef = useRef(false);
  const cacheDraftRef = useRef<(() => void) | null>(null);
  const saveVersionRef = useRef<
    ((contentOverride?: string, description?: string, cleanupConfirmed?: boolean) => Promise<boolean | null>) | null
  >(null);
  const restoreRequestRef = useRef(0);
  const restoredForRef = useRef<string | null>(null);
  const detailQuery = useGetOntologyQuery(selectedId);
  const versionsQuery = useGetOntologyVersionsQuery(selectedId);
  // 口径核对（确认）记录；只读呈现，保存/发布流程不改写它。
  const confirmationsQuery = useGetOntologyConfirmationsQuery(selectedId);
  const toggleConfirmationMutation = useToggleCaliberConfirmationMutation();
  const updateMutation = useUpdateOntologyMutation();
  const publishMutation = useSaveOntologyVersionMutation();
  const publishingRef = useRef(false);
  const createBindingMutation = useCreateOntologyBindingMutation();
  const updateBindingMutation = useUpdateOntologyBindingMutation();
  const createMutation = useCreateOntologyMutation();
  const deleteMutation = useDeleteOntologyMutation();
  const applyMutation = useApplyOntologyMutation();
  const { state: instantiateState, start: startInstantiate } = useInstantiateRun();
  const queryClient = useQueryClient();
  /** Ontology id → version that was confirmed to have at least one data binding. */
  const [bindingPromptId, setBindingPromptId] = useState<string | null>(null);

  const model = useMemo(() => parseOntology(draft), [draft]);
  const workingContent = historyVersion == null ? draft : workingDraftRef.current;
  const workingProducts = historyVersion == null ? products : workingProductsRef.current;
  const workingYamlVersion = historyVersion == null ? model.metadata.version : parseOntology(workingDraftRef.current).metadata.version;
  const bindingsQuery = useGetOntologyBindingsQuery(selectedId, workingYamlVersion || '');
  const bindingDirty = bindingEditor != null && bindingEditor.draft !== bindingEditor.saved;
  const bindingParseError = bindingEditor ? parseBinding(bindingEditor.draft).error : null;
  // Coalesce rapid edits. The deferred draft carries the ontology it belongs to,
  // so a switch cannot lay out the previous nodes under the new id or mount the
  // canvas with the cleared draft while the new content is still in flight.
  const draftSnapshot = useMemo(
    () => ({ ontologyId: contentOntologyId, source: draft }),
    [contentOntologyId, draft],
  );
  const deferredDraft = useDeferredValue(draftSnapshot);
  const graphSource = deferredDraft.ontologyId === selectedId ? deferredDraft.source : draft;
  const graphModel = useMemo(
    () => (graphSource === draft ? model : parseOntology(graphSource)),
    [draft, graphSource, model],
  );
  const yamlError = editable && draft.length > 0 ? model.error : null;
  /** The canvas may only render once `draft` holds the content of the selected ontology. */
  const contentReady = selectedId != null && contentOntologyId === selectedId;
  const sidebarOntologies = useMemo(() => {
    const displayName = model.metadata.displayName.trim();
    if (!contentReady || historyVersion != null || !displayName || selectedMeta?.displayName === displayName) return ontologies;
    return ontologies.map((item) => item.id === selectedId ? { ...item, displayName } : item);
  }, [contentReady, historyVersion, model.metadata.displayName, ontologies, selectedId, selectedMeta?.displayName]);
  const productsDirty = useMemo(
    () => !productsEqual(products, savedProducts),
    [products, savedProducts],
  );
  const dirty = editable && historyVersion == null && (draft !== savedContent || productsDirty);
  const versionHead = versionsQuery.data?.head ?? null;
  const versionDirty = versionHead == null
    ? workingContent.trim().length > 0
    : workingContent !== versionHead.content || !productsEqual(workingProducts, versionHead.products);
  savedRevisionRef.current = savedRevision;
  savedContentRef.current = savedContent;
  savedProductsRef.current = savedProducts;
  bindingEditorRef.current = bindingEditor;
  const activeProduct = useMemo(
    () => products.find((item) => item.id === activeProductId) ?? null,
    [activeProductId, products],
  );
  const graphCanvasLayer: OntologyGraphLayer =
    mode === 'products'
      ? graphLayer === 'product' && activeProductId
        ? 'product'
        : products.length > 0
          ? 'overview'
          : 'full'
      : mode === 'graph'
        ? graphLayer
        : 'full';

  const groups = useMemo(() => buildEntityGroups(model), [model]);
  const counts = useMemo(() => countEntityGroups(groups), [groups]);
  /** Labels aggregated from the ontology file, sorted by domain name. */
  const domains = useMemo(() => buildDomains(model), [model]);
  /** Whether the domain overview layer (all domains, no single selection) is active. */
  const allDomainsActive = mode === 'graph' && graphLayer === 'domainOverview';

  const syncGateRef = useRef({ dirty: false, saving: false, history: false });
  syncGateRef.current.dirty = dirty || bindingDirty || hasPendingForm;
  syncGateRef.current.saving =
    updateMutation.isLoading || applyMutation.isLoading || publishMutation.isLoading;
  syncGateRef.current.history = historyVersion != null;

  const loadContent = useCallback((ontology: TOntologyDetail) => {
    const { source: content, moved } = migrateTimeDimensions(ontology.content);
    if (moved.length > 0) {
      showToast({
        status: 'success',
        message: localize('com_ui_ontology_time_dimensions_migrated', { count: moved.length }),
      });
    }
    loadedVersionRef.current = `${ontology.id}:${ontology.revision}`;
    const loadedVersion = parseOntology(content).metadata.version;
    committedYamlVersionRef.current = loadedVersion;
    remoteVersionFloorRef.current = null;
    const nextProducts = Array.isArray(ontology.products) ? ontology.products : [];
    draftRef.current = content;
    productsRef.current = nextProducts;
    savedContentRef.current = content;
    savedProductsRef.current = nextProducts;
    savedRevisionRef.current = ontology.revision;
    setDraft(content);
    setContentOntologyId(ontology.id);
    setSavedContent(content);
    setSavedRevision(ontology.revision);
    setProducts(nextProducts);
    setSavedProducts(nextProducts);
    setDiagnosticsSession(resetDiagnostics());
    setActiveProductId((current) =>
      current && nextProducts.some((item) => item.id === current) ? current : null,
    );
    if (nextProducts.length === 0) {
      setGraphLayer((layer) => (layer === 'overview' || layer === 'product' ? 'full' : layer));
    }
  }, [localize, showToast]);

  const applyRemoteBinding = useCallback(
    (binding: TOntologyBinding | null) => {
      if (!selectedId) {
        return;
      }
      const next = binding
        ? {
            ontologyId: selectedId,
            bindingId: binding.id,
            revision: binding.revision,
            saved: binding.content,
            draft: binding.content,
          }
        : null;
      bindingEditorRef.current = next;
      setBindingEditor(next);
      queryClient.setQueriesData<{ bindings: TOntologyBinding[] }>(
        [QueryKeys.ontologyBindings, selectedId],
        (current) => {
          if (!current) {
            return current;
          }
          if (!binding) {
            return { ...current, bindings: [] };
          }
          const others = current.bindings.filter((item) => item.id !== binding.id);
          return { ...current, bindings: [binding, ...others] };
        },
      );
    },
    [queryClient, selectedId],
  );

  const applyRemote = useCallback(
    (ontology: TOntologyDetail, binding: TOntologyBinding | null) => {
      loadContent(ontology);
      applyRemoteBinding(binding);
      remoteVersionPendingRef.current = true;
      setRestoreState('ready');
    },
    [applyRemoteBinding, loadContent],
  );

  const currentDraftSnapshot = useCallback((): StoredDraft | null => {
    if (!selectedId) {
      return null;
    }
    const editor = bindingEditorRef.current;
    return {
      schema: 1,
      ontologyId: selectedId,
      content: draftRef.current,
      products: productsRef.current,
      savedContent: savedContentRef.current,
      savedProducts: savedProductsRef.current,
      savedRevision: savedRevisionRef.current,
      binding:
        editor && editor.ontologyId === selectedId
          ? {
              id: editor.bindingId,
              revision: editor.revision,
              content: editor.draft,
              saved: editor.saved,
            }
          : null,
      updatedAt: Date.now(),
    };
  }, [selectedId]);

  useEffect(() => {
    setViewHydratedId(null);
    setRestoreState('idle');
    setConflict(null);
    restoredForRef.current = null;
    restoreRequestRef.current += 1;
    setBindingEditor(null);
    setYamlFocus(null);
    importTicket.current += 1;
    remoteVersionFloorRef.current = null;
    seenHeadVersionRef.current = null;
    remoteVersionPendingRef.current = false;
    if (!selectedId) {
      return;
    }
    const stored = loadWorkspaceView(selectedId);
    setMode(stored?.mode ?? 'graph');
    setTextTab(stored?.textTab ?? 'ontology');
    setGraphLayer(stored?.graphLayer ?? 'full');
    setActiveProductId(stored?.activeProductId ?? null);
    setActiveDomain(stored?.activeDomain ?? null);
    setMetricLayer(stored?.metricLayer ?? 'related');
    setViewHydratedId(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId || viewHydratedId !== selectedId) {
      return;
    }
    saveWorkspaceView(selectedId, {
      mode,
      textTab,
      graphLayer,
      activeProductId,
      activeDomain,
      metricLayer,
    });
  }, [activeDomain, activeProductId, graphLayer, metricLayer, mode, selectedId, textTab, viewHydratedId]);

  useEffect(() => {
    saveSidebarCollapsed(sidebarCollapsed);
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!activeProductId) {
      return;
    }
    if (products.some((product) => product.id === activeProductId)) {
      return;
    }
    if (products.length === 0 && restoreState !== 'ready') {
      return;
    }
    setActiveProductId(null);
    setGraphLayer(products.length > 0 ? 'overview' : 'full');
  }, [activeProductId, products, restoreState]);

  useEffect(() => {
    const ontology = detailQuery.data?.ontology;
    if (!ontology || ontology.id !== selectedId) {
      return;
    }
    if (restoreState !== 'ready' || conflict != null) {
      return;
    }
    const gate = syncGateRef.current;
    if (gate.history || gate.dirty || gate.saving) {
      return;
    }
    if (ontology.revision < savedRevisionRef.current) {
      return;
    }
    const version = `${ontology.id}:${ontology.revision}`;
    if (version !== loadedVersionRef.current) {
      loadContent(ontology);
    }
  }, [conflict, detailQuery.data, loadContent, restoreState, selectedId]);

  useEffect(() => {
    const ontology = detailQuery.data?.ontology;
    if (!selectedId || !ontology || ontology.id !== selectedId) {
      return;
    }
    if (restoredForRef.current === selectedId) {
      return;
    }
    const requestId = ++restoreRequestRef.current;
    const cached = readDraft(selectedId);
    setRestoreState('loading');
    let disposed = false;

    void (async () => {
      const version = parseOntology(ontology.content).metadata.version;
      let binding: TOntologyBinding | null = null;
      try {
        const result = await fetchOntologyBindingsOnce(queryClient, selectedId, version, {
          refresh: true,
        });
        binding = result.bindings[0] ?? null;
      } catch {
        // Keep the ontology restore path usable; polling retries the binding.
      }
      if (
        disposed ||
        requestId !== restoreRequestRef.current ||
        selectedOntologyRef.current !== selectedId
      ) {
        return;
      }

      const remote = {
        revision: ontology.revision,
        content: migrateTimeDimensions(ontology.content).source,
        products: Array.isArray(ontology.products) ? ontology.products : [],
        bindingRevision: binding?.revision ?? 0,
        bindingContent: binding?.content ?? null,
      };
      const contentMigration = cached ? migrateTimeDimensions(cached.content) : null;
      const savedMigration = cached ? migrateTimeDimensions(cached.savedContent) : null;
      const localDraft =
        cached && contentMigration && savedMigration
          ? {
              ...cached,
              content: contentMigration.source,
              savedContent: savedMigration.source,
            }
          : null;
      const decision = decideDraftRestore(localDraft, remote);

      if (decision === 'silent-remote' || !localDraft || !contentMigration) {
        restoredForRef.current = selectedId;
        clearDraft(selectedId);
        loadContent(ontology);
        applyRemoteBinding(binding);
        setRestoreState('ready');
        return;
      }

      if (contentMigration.moved.length > 0) {
        showToast({
          status: 'success',
          message: localize('com_ui_ontology_time_dimensions_migrated', {
            count: contentMigration.moved.length,
          }),
        });
      }

      const nextBinding = localDraft.binding
        ? {
            ontologyId: selectedId,
            bindingId: localDraft.binding.id,
            revision: localDraft.binding.revision,
            saved: localDraft.binding.saved,
            draft: localDraft.binding.content,
          }
        : binding
          ? {
              ontologyId: selectedId,
              bindingId: binding.id,
              revision: binding.revision,
              saved: binding.content,
              draft: binding.content,
            }
          : null;

      setDraft(localDraft.content);
      committedYamlVersionRef.current = parseOntology(localDraft.savedContent).metadata.version;
      setContentOntologyId(selectedId);
      setSavedContent(localDraft.savedContent);
      setSavedRevision(localDraft.savedRevision);
      setProducts(localDraft.products);
      setSavedProducts(localDraft.savedProducts);
      bindingEditorRef.current = nextBinding;
      setBindingEditor(nextBinding);

      if (decision === 'restore-cache') {
        restoredForRef.current = selectedId;
        setRestoreState('ready');
        return;
      }

      restoredForRef.current = selectedId;
      setConflict({
        remote: { ontology, binding },
        local: localDraft,
        intent: { kind: 'restore' },
      });
    })();

    return () => {
      disposed = true;
    };
  }, [applyRemoteBinding, detailQuery.data, loadContent, localize, queryClient, selectedId, showToast]);

  const savedBindingRevision =
    bindingEditor?.revision ?? bindingsQuery.data?.bindings[0]?.revision ?? 0;

  useOntologyRemoteSync({
    ontologyId: selectedId,
    enabled:
      pageTab === 'ontology' &&
      historyVersion == null &&
      restoreState === 'ready' &&
      !hasPendingForm && conflict == null,
    dirty,
    bindingDirty,
    saving: updateMutation.isLoading || applyMutation.isLoading || publishMutation.isLoading,
    savedRevision,
    savedBindingRevision,
    currentOntology: detailQuery.data?.ontology ?? null,
    applyRemote,
    onRemoteChange: (payload) => {
      const local = currentDraftSnapshot();
      if (!local) {
        return;
      }
      setRestoreState('loading');
      setConflict({
        remote: { ontology: payload.ontology, binding: payload.binding },
        local,
        intent: { kind: 'restore' },
      });
    },
    onBeforeApply: () => {
      preserveViewportRef.current = true;
      setEditorEpoch((current) => current + 1);
      // The remote copy may drop the selected entity, and undo would rewind to a stale draft.
      undoStackRef.current = [];
      redoStackRef.current = [];
      clearSelection();
    },
    onDetailError: (error) => {
      showToast({
        status: 'error',
        message: localizeOntologyApiError(
          localize,
          error,
          'com_ui_ontology_remote_sync_error',
        ),
      });
    },
  });

  /**
   * An agent publish shows up as a higher head version once the refreshed list
   * lands. The pending flag stays set across the stale tick that follows the
   * apply, and is cleared by a local publish or apply so a later local version
   * is never reported as an agent's.
   */
  useEffect(() => {
    const headVersion = versionHead?.versionNumber ?? null;
    const previous = seenHeadVersionRef.current;
    seenHeadVersionRef.current = headVersion;
    if (headVersion == null || !remoteVersionPendingRef.current) {
      return;
    }
    if (previous != null && headVersion > previous) {
      remoteVersionPendingRef.current = false;
      showToast({
        status: 'success',
        message: localize('com_ui_ontology_remote_published', {
          version: versionHead?.yamlVersion || localize('com_ui_ontology_version_unspecified'),
        }),
      });
    }
  }, [localize, showToast, versionHead]);

  useEffect(() => {
    if (historyVersion != null || !selectedId || detailQuery.data?.ontology.id !== selectedId || draft.length === 0) {
      return;
    }
    const version = model.metadata.version || '';
    let cancelled = false;
    setBindingLoadFailed(false);
    void fetchOntologyBindingsOnce(queryClient, selectedId, version).catch((error: unknown) => {
      if (cancelled) {
        return;
      }
      setBindingLoadFailed(true);
      showToast({
        status: 'error',
        message: localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_load_error'),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [
    detailQuery.data?.ontology.id,
    draft.length > 0,
    historyVersion,
    localize,
    model.metadata.version,
    queryClient,
    selectedId,
    showToast,
  ]);

  useEffect(() => {
    if (!selectedId || bindingsQuery.data == null) {
      return;
    }
    const paired = bindingsQuery.data.bindings[0] ?? null;
    setBindingEditor((current) => {
      const sameOntology = current?.ontologyId === selectedId ? current : null;
      if (sameOntology && sameOntology.draft !== sameOntology.saved) {
        if (paired && sameOntology.draft === paired.content) {
          return {
            ontologyId: selectedId,
            bindingId: paired.id,
            revision: paired.revision,
            saved: paired.content,
            draft: paired.content,
          };
        }
        return sameOntology;
      }
      if (!paired) {
        return null;
      }
      if (
        sameOntology?.bindingId === paired.id &&
        sameOntology.revision === paired.revision &&
        sameOntology.saved === paired.content
      ) {
        return sameOntology;
      }
      return {
        ontologyId: selectedId,
        bindingId: paired.id,
        revision: paired.revision,
        saved: paired.content,
        draft: paired.content,
      };
    });
  }, [bindingsQuery.data, selectedId]);

  useEffect(() => {
    activeEntityRef.current = activeEntity;
  }, [activeEntity]);

  useEffect(() => {
    const preventUnload = (event: BeforeUnloadEvent) => {
      if (!pendingInspectorEdit.current && !forms.dirty && (!cacheFailedRef.current || (!dirty && !bindingDirty))) {
        return;
      }
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventUnload);
    return () => window.removeEventListener('beforeunload', preventUnload);
  }, [bindingDirty, dirty, forms.dirty]);

  /** Address id the user refused to open while this editor still has unsaved edits. */
  const refusedOntologyIdRef = useRef<string | null>(null);
  /** Set only for the discard prompt opened because the address names another ontology. */
  const addressPromptOntologyIdRef = useRef<string | null>(null);

  const requestedOntologyId = searchParams.get('ontology')?.trim() || null;

  const writeOntologyParam = useCallback(
    (ontologyId: string | null) => {
      const next = searchParamsWithOntology(searchParams, ontologyId);
      if (next.toString() === searchParams.toString()) {
        return;
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const runWithDiscardCheck = useCallback(
    (action: () => void) => {
      if (!dirty && !bindingDirty && !pendingInspectorEdit.current && !forms.dirty) {
        addressPromptOntologyIdRef.current = null;
        action();
        return;
      }
      const addressOntologyId = addressPromptOntologyIdRef.current;
      addressPromptOntologyIdRef.current = null;
      setConfirmState({
        title: localize('com_ui_confirm_change'),
        description: localize('com_ui_ontology_discard_changes_confirm'),
        confirmLabel: localize('com_ui_confirm'),
        onConfirm: action,
        onCancel: addressOntologyId
          ? () => {
              refusedOntologyIdRef.current = addressOntologyId;
              if (selectedId) {
                writeOntologyParam(selectedId);
              }
            }
          : undefined,
      });
    },
    [bindingDirty, dirty, forms.dirty, localize, selectedId, writeOntologyParam],
  );

  const updateMutationResetRef = useRef(updateMutation.reset);
  updateMutationResetRef.current = updateMutation.reset;
  const deletedOntologyIdRef = useRef<string | null>(null);

  const commitOntologySelection = useCallback((id: string) => {
    const previousId = selectedOntologyRef.current;
    if (previousId && previousId !== id) {
      // Leaving an ontology discards its edits: drop the cached draft so it is not restored as dirty.
      clearDraft(previousId);
    }
    loadedVersionRef.current = '';
    setActiveEntity(null);
    setInspectorSelection(null);
    setSelectedId(id);
    setDraft('');
    setContentOntologyId(null);
    setSavedContent('');
    setSavedRevision(0);
    setProducts([]);
    setSavedProducts([]);
    setReuseMode(false);
    setReuseSnapshot({ entities: [], relationCount: 0 });
    setQuery('');
    setDiagnosticsSession(resetDiagnostics());
    setBindingPromptId(null);
    setHistoryVersion(null);
    updateMutationResetRef.current();
    writeOntologyParam(id);
  }, [writeOntologyParam]);

  const selectOntology = useCallback(
    (id: string) => {
      if (id === selectedId) {
        addressPromptOntologyIdRef.current = null;
        return;
      }
      runWithDiscardCheck(() => {
        commitOntologySelection(id);
      });
    },
    [commitOntologySelection, runWithDiscardCheck, selectedId],
  );

  useEffect(() => {
    if (listQuery.isLoading) {
      return;
    }
    if (
      selectedId &&
      requestedOntologyId === selectedId &&
      !ontologies.some((item) => item.id === selectedId) &&
      listQuery.isFetching
    ) {
      return;
    }
    if (listQuery.isError) {
      return;
    }
    if (
      deletedOntologyIdRef.current &&
      !ontologies.some((item) => item.id === deletedOntologyIdRef.current)
    ) {
      deletedOntologyIdRef.current = null;
    }
    if (
      refusedOntologyIdRef.current &&
      requestedOntologyId !== refusedOntologyIdRef.current
    ) {
      refusedOntologyIdRef.current = null;
    }
    const deletedId = deletedOntologyIdRef.current;
    const next = resolveSelectedOntologyId(
      deletedId
        ? ontologies.map((item) => item.id).filter((id) => id !== deletedId)
        : ontologies.map((item) => item.id),
      readSelectedOntologyId(),
      requestedOntologyId,
    );
    if (!next) {
      if (selectedId !== null) {
        setSelectedId(null);
      }
      rememberSelectedOntologyId(null);
      writeOntologyParam(null);
      return;
    }
    if (next === selectedId) {
      writeOntologyParam(next);
      return;
    }
    if (dirty || bindingDirty || pendingInspectorEdit.current || forms.dirty) {
      if (next === refusedOntologyIdRef.current) {
        if (selectedId) {
          writeOntologyParam(selectedId);
        }
        return;
      }
      addressPromptOntologyIdRef.current = next;
      selectOntology(next);
      return;
    }
    commitOntologySelection(next);
  }, [
    bindingDirty,
    commitOntologySelection,
    dirty,
    forms.dirty,
    listQuery.isError,
    listQuery.isFetching,
    listQuery.isLoading,
    ontologies,
    requestedOntologyId,
    selectOntology,
    selectedId,
    writeOntologyParam,
  ]);

  /**
   * Only persist an ontology once its detail actually resolved. A broken
   * `?ontology=` link must keep the previous valid selection intact so going
   * back (or reopening the root URL) still lands on the last working ontology.
   */
  useEffect(() => {
    if (selectedId && detailQuery.data?.ontology.id === selectedId) {
      rememberSelectedOntologyId(selectedId);
    }
  }, [detailQuery.data, selectedId]);

  /**
   * The list polls every few seconds. If the requested document 404'd while
   * an agent was still publishing it, retry the detail query as soon as the
   * refreshed list confirms the id exists.
   */
  const autoRetriedDetailRef = useRef<{ id: string; list: typeof ontologies } | null>(null);
  useEffect(() => {
    if (!selectedId || !detailQuery.isError) {
      return;
    }
    if (detailQuery.data?.ontology.id === selectedId) {
      return;
    }
    if (!ontologies.some((item) => item.id === selectedId)) {
      return;
    }
    const retried = autoRetriedDetailRef.current;
    if (retried?.id === selectedId && retried.list === ontologies) {
      return;
    }
    autoRetriedDetailRef.current = { id: selectedId, list: ontologies };
    void detailQuery.refetch();
  }, [detailQuery, ontologies, selectedId]);

  const openCreateOntologyDialog = useCallback(() => {
    runWithDiscardCheck(() => {
      setNameDialog({
        mode: 'create',
        initialValue: '',
      });
    });
  }, [runWithDiscardCheck]);

  const openRenameOntologyDialog = useCallback(() => {
    if (!selectedId || Boolean(yamlError)) {
      return;
    }
    setNameDialog({
      mode: 'rename',
      initialValue:
        model.metadata.displayName ||
        selectedMeta?.displayName ||
        localize('com_ui_ontology_new_document_default_name'),
    });
  }, [localize, model.metadata.displayName, selectedId, selectedMeta?.displayName, yamlError]);

  const undoStackRef = useRef<DraftHistoryEntry[]>([]);
  const redoStackRef = useRef<DraftHistoryEntry[]>([]);
  const editClipboardRef = useRef<OntologyClipboard | null>(null);
  const applyingHistoryRef = useRef(false);
  historyVersionRef.current = historyVersion;
  draftRef.current = draft;
  productsRef.current = products;

  const clearEditHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    editClipboardRef.current = null;
  }, []);

  useEffect(() => {
    clearEditHistory();
  }, [clearEditHistory, selectedId]);

  const updateBindingDraft = useCallback(
    (content: string) => {
      if (!selectedId) return;
      setBindingEditor((current) => {
        if (current && current.ontologyId === selectedId) {
          return { ...current, draft: content };
        }
        const paired = bindingsQuery.data?.bindings[0];
        return {
          ontologyId: selectedId,
          bindingId: paired?.id ?? null,
          revision: paired?.revision ?? 0,
          saved: paired?.content ?? '',
          draft: content,
        };
      });
    },
    [bindingsQuery.data, selectedId],
  );
  const activeBindingContent = (bindingEditor?.ontologyId === selectedId
    ? bindingEditor?.draft
    : bindingsQuery.data?.bindings[0]?.content) ?? '';
  const activeBindingModel = useMemo(
    () => activeBindingContent.trim() ? parseBinding(activeBindingContent) : null,
    [activeBindingContent],
  );
  // Metric trial-run inputs: physical table names per bound class + datasource id.
  const datasourcesListQuery = useGetDatasourcesQuery();
  const metricTrialTables = useMemo(() => {
    const tables: Record<string, MetricTrialTable> = Object.create(null);
    const binding = activeBindingModel;
    if (!binding || binding.error) return tables;
    const data = datasourcesListQuery.data as { datasources?: { name: string; id: string }[] } | undefined;
    const list = Array.isArray(data?.datasources) ? data.datasources : [];
    const nameToId = new Map(list.map(({ name, id }) => [name, id]));
    const aliasToId = new Map(binding.datasources.map(({ alias, connection }) => [alias, nameToId.get(connection)]));
    for (const [className, classBinding] of binding.classBindings) {
      const source = resolveSource(binding, classBinding.source);
      if (!source || source.kind !== 'tables') continue;
      const datasourceId = aliasToId.get(source.datasource) ?? null;
      tables[className] = {
        datasourceId,
        primaryKeys: classBinding.primaryKeys.length ? classBinding.primaryKeys : source.primaryKeys,
        source: classBinding.source,
        table: source.name,
        mappings: Object.fromEntries(classBinding.mappings.map(({ property, column }) => [property, column])),
      };
    }
    return tables;
  }, [activeBindingModel, datasourcesListQuery.data]);

  const changeDraft = useCallback((nextSource: string, removeBindings = false, nextBinding?: string) => {
    if (historyVersionRef.current != null) {
      return;
    }
    const current = draftRef.current;
    const bindingChanged = nextBinding !== undefined && nextBinding !== activeBindingContent;
    if (!applyingHistoryRef.current && (current !== nextSource || bindingChanged)) {
      const entry: DraftHistoryEntry = { source: current };
      if (bindingChanged) {
        entry.bindingChange = { before: activeBindingContent, after: nextBinding };
        updateBindingDraft(nextBinding);
      } else if (removeBindings) {
        if (bindingsQuery.data == null && !activeBindingContent) {
          throw new OntologyModelError(localize('com_ui_ontology_binding_load_error'));
        }
        const removals = deletedOntologyBindings(activeBindingContent, parseOntology(current), parseOntology(nextSource));
        if (removals) {
          updateBindingDraft(editOntologyBindings(activeBindingContent, removals));
          entry.deletedBindings = { removals, content: activeBindingContent };
        }
      }
      undoStackRef.current.push(entry);
      if (undoStackRef.current.length > 50) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
    }
    draftRef.current = nextSource;
    setDraft(nextSource);
    // Views keep their members by class name, so any edit that removes an entity
    // (delete, cut, undo, import) has to drop the dangling name as well.
    setProducts((current) => {
      if (current.length === 0) {
        return current;
      }
      let classNames: Set<string>;
      try {
        classNames = new Set(parseOntology(nextSource).classes.map((item) => item.name));
      } catch {
        return current;
      }
      let dropped = false;
      const next = current.map((product) => {
        if (product.entityNames.every((name) => classNames.has(name))) {
          return product;
        }
        dropped = true;
        return {
          ...product,
          entityNames: product.entityNames.filter((name) => classNames.has(name)),
        };
      });
      return dropped ? next : current;
    });
  }, [activeBindingContent, bindingsQuery.data, localize, updateBindingDraft]);

  const migrateMetrics = useCallback(() => {
    try {
      const result = migrateLegacyMetrics(draft);
      changeDraft(result.source);
      const facts = result.report.needsFacts.length;
      showToast({
        status: facts > 0 ? 'warning' : 'success',
        message: localize('com_ui_ontology_legacy_migrated', {
          metrics: result.report.metrics.length,
          standards: result.report.standards.length,
          facts,
        }),
      });
    } catch (error) {
      showToast({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [changeDraft, draft, localize, showToast]);

  const pendingGraphTargetRef = useRef<{ target: OntologyEntityTarget; center: boolean } | null>(
    null,
  );
  const canvasDropRef = useRef<OntologyCanvasPoint | null>(null);
  const canvasPlacedKindRef = useRef<'metric' | 'standard' | 'individual' | null>(null);
  const classDropSavingRef = useRef(false);
  const quietNewStandardRef = useRef(false);
  const quietNewIndividualRef = useRef(false);
  const standardDialogRef = useRef(standardDialog);
  standardDialogRef.current = standardDialog;
  const individualDialogRef = useRef(individualDialog);
  individualDialogRef.current = individualDialog;
  /** A new edge is edited in the dialog; graph selection must not open the inspector. */
  const suppressNewRelationshipInspectorRef = useRef(false);
  const relationshipDialogRef = useRef(relationshipDialog);
  relationshipDialogRef.current = relationshipDialog;

  const focusTarget = useCallback(
    (target: OntologyEntityTarget, nextSource: string, center = true) => {
      setActiveEntity(target);
      setInspectorSelection(selectionForTarget(target, parseOntology(nextSource)));
      if (mode === 'graph' || mode === 'products') {
        pendingGraphTargetRef.current = { target, center };
      }
    },
    [mode],
  );

  const createTopLevelTerm = useCallback(
    (kind: 'metric' | 'standard' | 'individual', at?: OntologyCanvasPoint) => {
      try {
        if (kind === 'individual') {
          const typeRef =
            activeEntity?.kind === 'class'
              ? activeEntity.name
              : activeEntity?.kind === 'individual'
                ? model.individuals.find((item) => item.name === activeEntity.name)?.typeRef
                : model.classes.find((item) => !item.external)?.name;
          if (!typeRef) {
            showToast({
              status: 'error',
              message: localize('com_ui_ontology_individual_needs_type'),
            });
            return;
          }
          const created = addOntologyIndividual(draft, typeRef);
          if (at) {
            graphControls.current?.pinEntity('individual', created.name, at);
            preserveViewportRef.current = true;
            canvasPlacedKindRef.current = 'individual';
          }
          changeDraft(created.source);
          setActiveEntity({ kind: 'individual', name: created.name });
          setInspectorSelection(null);
          if (mode === 'graph' || mode === 'products') {
            pendingGraphTargetRef.current = {
              target: { kind: 'individual', name: created.name },
              center: !at,
            };
          }
          setIndividualDialog({ name: created.name, isNew: true, error: '' });
          return;
        }
        if (kind === 'standard') {
          const judgedByMetric = activeEntity?.kind === 'metric' ? activeEntity.name : undefined;
          const created = addOntologyStandard(draft, { judgedByMetric });
          if (at) {
            graphControls.current?.pinEntity('standard', created.name, at);
            preserveViewportRef.current = true;
            canvasPlacedKindRef.current = 'standard';
          }

          changeDraft(created.source);
          setMetricLayer((current) => current || 'related');
          setActiveEntity({ kind: 'standard', name: created.name });
          setInspectorSelection(null);
          if (mode === 'graph' || mode === 'products') {
            pendingGraphTargetRef.current = {
              target: { kind: 'standard', name: created.name },
              center: !at,
            };
          }
          setStandardDialog({ name: created.name, isNew: true, error: '' });
          return;
        }
        const fact =
          activeEntity?.kind === 'class'
            ? activeEntity.name
            : model.classes.find((item) => !item.external)?.name;
        if (!fact) {
          showToast({
            status: 'error',
            message: localize('com_ui_ontology_metric_needs_fact'),
          });
          return;
        }
        const created = addOntologyMetric(draft, { fact });
        if (at) {
          graphControls.current?.pinEntity('metric', created.name, at);
          preserveViewportRef.current = true;
          canvasPlacedKindRef.current = 'metric';
        }

        changeDraft(created.source);
        setMetricLayer((current) => current || 'related');
        focusTarget({ kind: 'metric', name: created.name }, created.source, !at);
        setMetricDialog({ name: created.name, isNew: true, error: '' });
      } catch (error) {
        showToast({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [activeEntity, changeDraft, draft, focusTarget, localize, mode, model, showToast],
  );

  const openMetricDialog = useCallback(
    (name: string) => setMetricDialog({ name, isNew: false, error: '' }),
    [],
  );

  const openStandardDialog = useCallback(
    (name: string) => setStandardDialog({ name, isNew: false, error: '' }),
    [],
  );

  const openIndividualDialog = useCallback(
    (name: string) => setIndividualDialog({ name, isNew: false, error: '' }),
    [],
  );

  const openClassDialog = useCallback((at?: OntologyCanvasPoint) => {
    canvasDropRef.current = at ?? null;
    if (at) {
      preserveViewportRef.current = true;
    }
    setClassDialogError('');
    setClassDialogOpen(true);
    setActiveEntity(null);
    setInspectorSelection(null);
    graphControls.current?.selectEntity(null);
  }, []);

  const saveClassDialog = useCallback(
    (next: ClassDraft) => {
      try {
        let source = addOntologyClassNamed(draft, next.name, {
          displayName: next.displayName,
          aliases: next.aliases,
          description: next.description,
        }).source;
        const owner = next.name.trim();
        for (const property of next.properties) {
          const created = addOntologyDataProperty(source, owner);
          const values =
            property.datatype === 'enum'
              ? property.values
                  .split(/[\n,]/)
                  .map((value) => value.trim())
                  .filter(Boolean)
              : [];
          source = updateOntologyDataProperty(created.source, owner, created.name, {
            name: property.name,
            datatype: property.datatype,
            values,
            description: property.description,
            required: property.required,
          }).source;
        }
        for (const item of next.functions) {
          const created = addOntologyFunction(source, owner);
          source = updateOntologyFunction(created.source, owner, created.name, {
            name: item.name,
            displayName: item.displayName,
            description: item.description,
            definition: item.definition,
          }).source;
        }
        for (const item of next.relationships) {
          const created = addOntologyRelationship(source, owner, item.to);
          source = updateOntologyRelationship(created.source, created.name, {
            name: item.name,
            displayName: item.displayName,
            from: owner,
            to: item.to,
            description: item.description,
            cardinality: item.cardinality,
          }).source;
        }
        if (next.binding) {
          const metadata = parseOntology(source).metadata;
          const bindingSource = bindingEditor?.ontologyId === selectedId
            ? bindingEditor.draft
            : (bindingsQuery.data?.bindings[0]?.content ?? '');
          const nextBinding = mergeClassBindingFromTable(
            bindingSource,
            metadata,
            owner,
            next.binding.datasource,
            next.binding.table,
            next.binding.mappings,
          );
          setBindingEditor((current) => {
            if (current && current.ontologyId === selectedId) {
              return { ...current, draft: nextBinding };
            }
            const paired = bindingsQuery.data?.bindings[0];
            return {
              ontologyId: selectedId as string,
              bindingId: paired?.id ?? null,
              revision: paired?.revision ?? 0,
              saved: paired?.content ?? '',
              draft: nextBinding,
            };
          });
        }
        const drop = canvasDropRef.current;
        if (drop) {
          graphControls.current?.pinEntity('class', owner, drop);
          preserveViewportRef.current = true;
          classDropSavingRef.current = true;
          canvasDropRef.current = null;
        }
        // A view is a filtered slice of the same master model, so an entity created
        // while the view is open belongs to that view as well as to the global model.
        const owningProductId = graphCanvasLayer === 'product' ? activeProductId : null;
        if (owningProductId) {
          setProducts((current) =>
            current.map((product) =>
              product.id === owningProductId && !product.entityNames.includes(owner)
                ? { ...product, entityNames: [...product.entityNames, owner] }
                : product,
            ),
          );
        }
        changeDraft(source);
        setClassDialogOpen(false);
        setClassDialogError('');
        focusTarget({ kind: 'class', name: owner }, source, !drop);
      } catch (error) {
        setClassDialogError(localizeOntologyMutationError(localize, error));
      }
    },
    [
      activeProductId,
      bindingEditor,
      bindingsQuery.data,
      changeDraft,
      draft,
      focusTarget,
      graphCanvasLayer,
      localize,
      selectedId,
    ],
  );

  const cancelMetricDialog = useCallback(() => {
    if (canvasPlacedKindRef.current === 'metric') {
      preserveViewportRef.current = true;
      canvasPlacedKindRef.current = null;
    }
    if (metricDialog?.isNew) {
      try {
        changeDraft(deleteOntologyMetric(draft, metricDialog.name));
        setActiveEntity(null);
        setInspectorSelection(null);
      } catch {
        // Already removed (e.g. via text edit) — nothing to roll back.
      }
    }
    setMetricDialog(null);
  }, [changeDraft, draft, metricDialog]);

  const saveMetricDialog = useCallback(
    (next: MetricDraft) => {
      if (!metricDialog) {
        return;
      }
      try {
        const renamed = updateOntologyMetric(draft, metricDialog.name, {
          name: next.name || metricDialog.name,
          displayName: next.displayName,
          aliases: next.aliases,
          description: next.description,
          guidance: next.guidance,
        });
        const nextSource = ONTOLOGY_METRIC_REFERENCE_FIELDS.reduce(
          (source, field) => setOntologyMetricReferences(source, renamed.name, field, next[field]),
          renamed.source,
        );
        const placed = canvasPlacedKindRef.current === 'metric';
        if (placed) {
          if (renamed.name !== metricDialog.name) {
            graphControls.current?.moveEntity('metric', metricDialog.name, renamed.name);
          }
          preserveViewportRef.current = true;
          canvasPlacedKindRef.current = null;
        }
        changeDraft(nextSource);
        focusTarget({ kind: 'metric', name: renamed.name }, nextSource, !placed);
        setMetricDialog(null);
      } catch (error) {
        setMetricDialog({
          ...metricDialog,
          error: localizeOntologyMutationError(localize, error),
        });
      }
    },
    [changeDraft, draft, focusTarget, localize, metricDialog],
  );

  const cancelStandardDialog = useCallback(() => {
    if (canvasPlacedKindRef.current === 'standard') {
      preserveViewportRef.current = true;
      canvasPlacedKindRef.current = null;
    }
    if (standardDialog?.isNew) {
      try {
        changeDraft(deleteOntologyStandard(draft, standardDialog.name));
        setActiveEntity(null);
        setInspectorSelection(null);
      } catch {
        // Already removed (e.g. via text edit) — nothing to roll back.
      }
    }
    setStandardDialog(null);
  }, [changeDraft, draft, standardDialog]);

  const saveStandardDialog = useCallback(
    (next: StandardDraft) => {
      if (!standardDialog) {
        return;
      }
      try {
        const renamed = updateOntologyStandard(draft, standardDialog.name, {
          name: next.name || standardDialog.name,
          displayName: next.displayName,
          description: next.description,
          definition: next.definition,
        });
        const placed = canvasPlacedKindRef.current === 'standard';
        if (placed) {
          if (renamed.name !== standardDialog.name) {
            graphControls.current?.moveEntity('standard', standardDialog.name, renamed.name);
          }
          preserveViewportRef.current = true;
          canvasPlacedKindRef.current = null;
        }
        changeDraft(renamed.source);
        if (standardDialog.isNew) {
          quietNewStandardRef.current = true;
          setActiveEntity({ kind: 'standard', name: renamed.name });
          setInspectorSelection(null);
        } else {
          focusTarget({ kind: 'standard', name: renamed.name }, renamed.source, !placed);
        }
        setStandardDialog(null);
      } catch (error) {
        setStandardDialog({
          ...standardDialog,
          error: localizeOntologyMutationError(localize, error),
        });
      }
    },
    [changeDraft, draft, focusTarget, localize, standardDialog],
  );

  const cancelIndividualDialog = useCallback(() => {
    if (canvasPlacedKindRef.current === 'individual') {
      preserveViewportRef.current = true;
      canvasPlacedKindRef.current = null;
    }
    if (individualDialog?.isNew) {
      try {
        changeDraft(deleteOntologyIndividual(draft, individualDialog.name));
        setActiveEntity(null);
        setInspectorSelection(null);
      } catch {
        // Already removed (e.g. via text edit) — nothing to roll back.
      }
    }
    setIndividualDialog(null);
  }, [changeDraft, draft, individualDialog]);

  const saveIndividualDialog = useCallback(
    (next: IndividualDraft) => {
      if (!individualDialog) {
        return;
      }
      try {
        const current = model.individuals.find((item) => item.name === individualDialog.name);
        const renamed = updateOntologyIndividual(draft, individualDialog.name, {
          name: next.name || individualDialog.name,
          displayName: next.displayName,
          typeRef: next.typeRef,
          description: next.description,
          aliases: current?.aliases ?? [],
          labels: current?.labels ?? [],
          properties: current?.properties ?? {},
        });
        const placed = canvasPlacedKindRef.current === 'individual';
        if (placed) {
          if (renamed.name !== individualDialog.name) {
            graphControls.current?.moveEntity('individual', individualDialog.name, renamed.name);
          }
          preserveViewportRef.current = true;
          canvasPlacedKindRef.current = null;
        }
        changeDraft(renamed.source);
        if (individualDialog.isNew) {
          quietNewIndividualRef.current = true;
          setActiveEntity({ kind: 'individual', name: renamed.name });
          setInspectorSelection(null);
        } else {
          focusTarget({ kind: 'individual', name: renamed.name }, renamed.source, !placed);
        }
        setIndividualDialog(null);
      } catch (error) {
        setIndividualDialog({
          ...individualDialog,
          error: localizeOntologyMutationError(localize, error),
        });
      }
    },
    [changeDraft, draft, focusTarget, individualDialog, localize, model.individuals],
  );

  const connectRelationship = useCallback(
    (from: string, to: string) => {
      try {
        const created = addOntologyRelationship(draft, from, to);

        changeDraft(created.source);
        const relationship = parseOntology(created.source).relationships.find(
          (item) => item.kind === 'relationship' && item.definitionName === created.name,
        );
        suppressNewRelationshipInspectorRef.current = true;
        setInspectorSelection(null);
        if (relationship) {
          setActiveEntity({ kind: 'relationship', id: relationship.id });
          if (mode === 'graph' || mode === 'products') {
            pendingGraphTargetRef.current = {
              target: { kind: 'relationship', id: relationship.id },
              center: true,
            };
          }
        }
        setRelationshipDialog({ name: created.name, isNew: true, error: '' });
      } catch (error) {
        showToast({
          status: 'error',
          message: localizeOntologyMutationError(localize, error),
        });
      }
    },
    [changeDraft, draft, localize, mode, showToast],
  );

  const openRelationshipDialog = useCallback((name: string) => {
    setRelationshipDialog({ name, isNew: false, error: '' });
  }, []);

  const cancelRelationshipDialog = useCallback(() => {
    if (relationshipDialog?.isNew) {
      try {
        const relationship = parseOntology(draft).relationships.find(
          (item) => item.kind === 'relationship' && item.definitionName === relationshipDialog.name,
        );
        if (relationship) {
          changeDraft(deleteOntologyRelationship(draft, relationship));
        }
        setActiveEntity(null);
        setInspectorSelection(null);
      } catch {
        // Already removed (e.g. via text edit) — nothing to roll back.
      }
    }
    setRelationshipDialog(null);
  }, [changeDraft, draft, relationshipDialog]);

  const saveRelationshipDialog = useCallback(
    (next: RelationshipDraft) => {
      if (!relationshipDialog) {
        return;
      }
      try {
        const updated = updateOntologyRelationship(draft, relationshipDialog.name, {
          name: next.name || relationshipDialog.name,
          displayName: next.displayName,
          from: next.from,
          to: next.to,
          description: next.description,
          cardinality: next.cardinality,
        });
        changeDraft(updated.source);
        const relationship = parseOntology(updated.source).relationships.find(
          (item) => item.kind === 'relationship' && item.definitionName === updated.name,
        );
        if (relationship && !relationshipDialog.isNew) {
          focusTarget({ kind: 'relationship', id: relationship.id }, updated.source);
        } else {
          setInspectorSelection(null);
          if (relationship) {
            setActiveEntity({ kind: 'relationship', id: relationship.id });
          }
        }
        setRelationshipDialog(null);
      } catch (error) {
        setRelationshipDialog({
          ...relationshipDialog,
          error: localizeOntologyMutationError(localize, error),
        });
      }
    },
    [changeDraft, draft, focusTarget, localize, relationshipDialog],
  );

  /** Inspector apply: update draft and selection from the same next YAML (avoids stale form reset). */
  const handleInspectorChange = useCallback(
    (nextSource: string, nextTarget?: OntologyEntityTarget | null, nextBinding?: string) => {
      // The inspector reports a removal by omitting the next target. Deleting an
      // entity changes the YAML and rebuilds the graph, which used to refit the
      // canvas and shrink the user's zoomed-in view.
      if (nextTarget === undefined && nextSource !== draftRef.current) {
        preserveViewportRef.current = true;
      }
      const deletingRelationship = nextTarget === undefined && (
        inspectorSelection?.kind === 'class' ||
        (inspectorSelection?.kind === 'relationship' && inspectorSelection.value.kind === 'relationship')
      );
      // Views list their members by class name, so a rename has to carry the
      // membership along or the entity would silently drop out of every view.
      const renamedFrom = inspectorSelection?.kind === 'class' ? inspectorSelection.value.name : null;
      if (renamedFrom != null && nextTarget?.kind === 'class' && nextTarget.name !== renamedFrom) {
        const renamedTo = nextTarget.name;
        setProducts((current) => {
          let changed = false;
          const next = current.map((product) => {
            if (!product.entityNames.includes(renamedFrom)) {
              return product;
            }
            changed = true;
            return {
              ...product,
              entityNames: [
                ...new Set(product.entityNames.map((name) => (name === renamedFrom ? renamedTo : name))),
              ],
            };
          });
          return changed ? next : current;
        });
      }
      changeDraft(nextSource, deletingRelationship, nextBinding);
      if (nextTarget == null) {
        return;
      }
      const nextSelection = selectionForTarget(nextTarget, parseOntology(nextSource));
      setActiveEntity(nextTarget);
      if (nextSelection) {
        setInspectorSelection(nextSelection);
      }
      if ((mode === 'graph' || mode === 'products') && !isSameEntityTarget(activeEntity, nextTarget)) {
        pendingGraphTargetRef.current = { target: nextTarget, center: true };
      }
    },
    [activeEntity, changeDraft, inspectorSelection, mode],
  );

  useEffect(() => {
    const pending = pendingGraphTargetRef.current;
    if (!pending || (mode !== 'graph' && mode !== 'products')) {
      return;
    }
    pendingGraphTargetRef.current = null;
    graphControls.current?.selectEntity(pending.target, { center: pending.center });
  }, [draft, metricLayer, mode]);

  useEffect(() => {
    if (!diagnosticsSession.markersActive) {
      return;
    }
    const handle = window.setTimeout(() => {
      setDiagnosticsSession((current) => recomputeDiagnostics(current, draftRef.current));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [draft, diagnosticsSession.markersActive]);

  const submitNameDialog = useCallback(
    (rawName: string) => {
      if (!nameDialog) {
        return;
      }
      const displayName = rawName.trim();
      if (!displayName) {
        return;
      }

      if (nameDialog.mode === 'create') {
        void (async () => {
          try {
            const result = await createMutation.mutateAsync({ displayName });
            loadedVersionRef.current = '';
            setActiveEntity(null);
            setInspectorSelection(null);
            setSelectedId(result.ontology.id);
            rememberSelectedOntologyId(result.ontology.id);
            writeOntologyParam(result.ontology.id);
            loadContent(result.ontology);
            setNameDialog(null);
            showToast({ status: 'success', message: localize('com_ui_ontology_created') });
          } catch (error) {
            showToast({
              status: 'error',
              message: localizeOntologyApiError(
                localize,
                error,
                'com_ui_ontology_create_error',
              ),
            });
          }
        })();
        return;
      }

      if (!selectedId || displayName === nameDialog.initialValue) {
        setNameDialog(null);
        return;
      }

      const revision =
        savedRevision >= 1 ? savedRevision : (detailQuery.data?.ontology?.revision ?? 0);
      const source =
        draft.trim().length > 0 ? draft : (detailQuery.data?.ontology?.content ?? '');
      if (!source || revision < 1) {
        showToast({
          status: 'error',
          message: localize('com_ui_ontology_rename_error'),
        });
        return;
      }

      let nextSource = '';
      try {
        nextSource = updateOntologyMetadata(source, {
          ontology: model.metadata.ontology || selectedMeta?.ontologyKey || '',
          version: model.metadata.version || selectedMeta?.version || '1.0.0',
          displayName,
          description: model.metadata.description || selectedMeta?.description || '',
        });
      } catch {
        showToast({
          status: 'error',
          message: localize('com_ui_ontology_rename_error'),
        });
        return;
      }

      changeDraft(nextSource);
      setEditorEpoch((current) => current + 1);
      setNameDialog(null);
    },
    [
      changeDraft,
      createMutation,
      detailQuery.data?.ontology?.content,
      detailQuery.data?.ontology?.revision,
      draft,
      loadContent,
      localize,
      model.metadata,
      nameDialog,
      savedRevision,
      selectedId,
      selectedMeta?.description,
      selectedMeta?.ontologyKey,
      selectedMeta?.version,
      showToast,
      writeOntologyParam,
    ],
  );

  const deleteOntologyDocument = useCallback(() => {
    if (!selectedId || historyVersion != null) {
      return;
    }
    setConfirmState({
      title: localize('com_ui_delete'),
      description: localize('com_ui_ontology_delete_document_confirm'),
      confirmLabel: localize('com_ui_delete'),
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteMutation.mutateAsync(selectedId);
          deletedOntologyIdRef.current = selectedId;
          loadedVersionRef.current = '';
          clearDraft(selectedId);
          setSelectedId(null);
          rememberSelectedOntologyId(null);
          writeOntologyParam(null);
          setDraft('');
          setContentOntologyId(null);
          setSavedContent('');
          setSavedRevision(0);
          setHistoryVersion(null);
          showToast({ status: 'success', message: localize('com_ui_ontology_deleted') });
        } catch {
          showToast({ status: 'error', message: localize('com_ui_ontology_delete_error') });
        }
      },
    });
  }, [deleteMutation, historyVersion, localize, selectedId, showToast, writeOntologyParam]);

  const rememberWorkingCopy = useCallback((ontology: TOntologyDetail) => {
    loadedVersionRef.current = `${ontology.id}:${ontology.revision}`;
    const nextProducts = Array.isArray(ontology.products) ? ontology.products : [];
    savedContentRef.current = ontology.content;
    savedProductsRef.current = nextProducts;
    savedRevisionRef.current = ontology.revision;
    setSavedContent(ontology.content);
    setSavedRevision(ontology.revision);
    setSavedProducts(nextProducts);
  }, []);

  const publishBinding = bindingsQuery.data?.bindings[0];
  const publishBindingContent = activeBindingModel &&
    (activeBindingModel.error || activeBindingModel.classBindings.size || activeBindingModel.relationshipBindings.length)
    ? activeBindingContent
    : null;
  const snapshotContent = versionHead?.bindingSnapshot?.content;
  const bindingChangedSincePublish = useMemo(() => {
    if (bindingDirty) return activeBindingContent !== (snapshotContent ?? '');
    if (publishBindingContent === snapshotContent) return false;
    if (!publishBindingContent || !snapshotContent) {
      return Boolean(publishBindingContent || snapshotContent);
    }
    try {
      const draftBinding = parseYaml(publishBindingContent);
      const snapshotBinding = parseYaml(snapshotContent);
      return JSON.stringify({ ...draftBinding, boundOntologyVersion: snapshotBinding.boundOntologyVersion })
        !== JSON.stringify(snapshotBinding);
    } catch {
      return true;
    }
  }, [activeBindingContent, bindingDirty, publishBindingContent, snapshotContent]);
  const comparedToHead = versionsQuery.data != null && bindingsQuery.data != null;
  const workingCopyHasChanges = contentReady && (
    hasPendingForm || (comparedToHead ? versionDirty || bindingChangedSincePublish : dirty || bindingDirty)
  );
  const hasUnsavedChanges = historyVersion == null && workingCopyHasChanges;
  const canSavePair =
    contentReady && historyVersion == null && comparedToHead && !bindingParseError && !yamlError &&
    !updateMutation.isLoading && !publishMutation.isLoading &&
    !createBindingMutation.isLoading && !updateBindingMutation.isLoading;
  const formNeedsAttention = inspectorEditState === 'incomplete' || forms.needsConfirmation;
  const canPublish = hasUnsavedChanges && canSavePair && !formNeedsAttention;
  const publishReasonId = useId();
  const saveActionLabel = localize('com_ui_save');
  const publishBusy = updateMutation.isLoading || publishMutation.isLoading ||
    createBindingMutation.isLoading || updateBindingMutation.isLoading;
  const publishReasonKey = canPublish || historyVersion != null
    ? null
    : formNeedsAttention
      ? 'com_ui_ontology_incomplete_form'
      : publishBusy
        ? 'com_ui_ontology_saving'
        : yamlError
        ? 'com_ui_ontology_publish_fix_yaml'
        : bindingParseError
          ? 'com_ui_ontology_publish_fix_binding'
          : bindingsQuery.data == null
            ? bindingLoadFailed
              ? 'com_ui_ontology_binding_load_error'
              : 'com_ui_ontology_publish_loading'
            : 'com_ui_ontology_publish_no_changes';

  /**
   * 保存按钮旁的禁用原因文本：只有本工作区可编辑且确实是当前本体时才给，
   * 供按钮的 `aria-describedby` 与其只读节点共用，避免两处条件各写一遍。
   */
  const shownPublishReasonKey =
    editable && detailQuery.data?.ontology.id === selectedId ? publishReasonKey : null;

  const saveVersion = useCallback(async function saveVersion(
    contentOverride?: string,
    description?: string,
    cleanupConfirmed = false,
  ): Promise<boolean | null> {
    // Include a complete add form even when Save is clicked while its field still has focus.
    if (description == null && contentOverride == null && pendingInspectorEdit.current) {
      if (!canPublish) return false;
      const staged = pendingInspectorEdit.current.apply?.();
      if (!staged) return false;
      contentOverride = staged;
    }
    const sourceToSave = contentOverride ?? draft;
    if (!selectedId || selectedOntologyRef.current !== selectedId ||
      (contentOverride == null && draftRef.current !== draft) ||
      !(contentOverride != null ? canSavePair : canPublish) || publishingRef.current) {
      return false;
    }
    // Drop an in-flight validate so its result cannot overwrite this save's diagnostics.
    validationSessionRef.current.invalidate();
    const gate = evaluateOntologyGate(sourceToSave);
    if (gate.blocked) {
      setDiagnosticsSession(activateDiagnostics(gate.diagnostics ?? { issues: gate.issues ?? [] }));
      return false;
    }
    if (description == null) {
      const note = await askForDescription();
      if (note == null || selectedOntologyRef.current !== selectedId ||
        draftRef.current !== sourceToSave) return null;
      return saveVersionRef.current?.(contentOverride, note) ?? false;
    }
    const cleanup = activeBindingModel
      ? orphanedOntologyBindings(activeBindingModel, parseOntology(sourceToSave))
      : null;
    if (cleanup && !cleanupConfirmed) {
      const names = [
        ...cleanup.classBindings.map((name) => `classBindings.${name}`),
        ...cleanup.relationshipBindings.map((name) => `relationshipBindings.${name}`),
      ];
      setConfirmState({
        title: localize('com_ui_ontology_binding_cleanup_title'),
        description: localize('com_ui_ontology_binding_cleanup_description', { bindings: names.join(', ') }),
        confirmLabel: localize('com_ui_ontology_binding_cleanup_save'),
        destructive: true,
        onConfirm: async () => {
          await saveVersion(contentOverride, description, true);
        },
      });
      return false;
    }
    publishingRef.current = true;
    const committedVersion = committedYamlVersionRef.current;
    const currentVersion = parseOntology(sourceToSave).metadata.version;
    try {
      const publishedVersion = versionHead
        ? parseOntology(versionHead.content).metadata.version
        : '';
      const savedLabels = (versionsQuery.data?.versions ?? []).map((item) => item.yamlVersion);
      const explicitNewVersion = currentVersion !== committedVersion &&
        currentVersion !== publishedVersion && !savedLabels.includes(currentVersion);
      const useEnteredVersion = !remoteVersionFloorRef.current && (!versionHead || explicitNewVersion);
      const nextVersion = useEnteredVersion ? currentVersion : nextPublishVersion(currentVersion, committedVersion, [
        ...savedLabels, publishedVersion, remoteVersionFloorRef.current, activeBindingModel?.metadata.boundOntologyVersion,
      ]);
      const content = nextVersion !== currentVersion
        ? setOntologyVersion(sourceToSave, nextVersion)
        : formatOntologyYaml(sourceToSave);
      const finalVersion = parseOntology(content).metadata.version;
      const editor = bindingEditor?.ontologyId === selectedId ? bindingEditor : null;
      let bindingContent = cleanup
        ? editOntologyBindings(activeBindingContent, cleanup)
        : activeBindingContent;
      if (bindingContent) {
        bindingContent = setBindingOntologyVersion(bindingContent, finalVersion);
      }
      const bindingId = editor?.bindingId ?? publishBinding?.id;
      const result = await publishMutation.mutateAsync({
        id: selectedId,
        changeDescription: description || undefined,
        content,
        expectedRevision: savedRevisionRef.current,
        products,
        binding: bindingContent ? {
          content: bindingContent,
          ...(bindingId ? {
            id: bindingId,
            expectedRevision: editor?.revision ?? publishBinding?.revision,
          } : {}),
        } : null,
      });
      if (selectedOntologyRef.current !== selectedId) return true;
      clearDescription();
      const savedBinding = result.binding;
      if (savedBinding) {
        setBindingEditor((current) => {
          if (current && current.ontologyId !== selectedId) return current;
          return {
            ontologyId: selectedId,
            bindingId: savedBinding.id,
            revision: savedBinding.revision,
            saved: savedBinding.content,
            draft: current && current.draft !== editor?.draft
              ? current.draft
              : savedBinding.content,
          };
        });
      }
      if (result.version) {
        const savedVersion = parseOntology(result.ontology.content).metadata.version;
        committedYamlVersionRef.current = savedVersion;
        remoteVersionFloorRef.current = null;
        remoteVersionPendingRef.current = false;
      }
      if (draftRef.current === sourceToSave) {
        setDraft(result.ontology.content);
      }
      setInspectorSelection((current) =>
        current?.kind === 'ontology'
          ? selectionForTarget({ kind: 'ontology' }, parseOntology(result.ontology.content))
          : current,
      );
      rememberWorkingCopy(result.ontology);
      showToast({
        status: 'success',
        message: result.version
          ? localize('com_ui_ontology_version_saved', { version: result.version.yamlVersion || finalVersion })
          : localize('com_ui_ontology_saved'),
      });
      return true;
    } catch (error) {
      if ((error as { response?: { data?: { code?: string } } })?.response?.data?.code === 'INVALID_CONTENT' &&
          bindingEditor && selectedOntologyRef.current === selectedId && bindingEditorRef.current === bindingEditor) {
        const check = pairPrecheck(sourceToSave, bindingEditor.draft);
        if (!check.ok) {
          setBindingFeedback({ ontologyId: selectedId, source: sourceToSave, binding: bindingEditor.draft,
            issues: [...check.errors, ...check.warnings].map((issue) => issue.located) });
          return false;
        }
      }
      if (isRevisionConflictError(error) && selectedId) {
        try {
          const latest = await api.get<{ ontology: TOntologyDetail }>(`/ontologies/${selectedId}`);
          const version = parseOntology(latest.data.ontology.content).metadata.version;
          const bindings = await fetchOntologyBindingsOnce(queryClient, selectedId, version, {
            refresh: true,
          });
          const local = currentDraftSnapshot();
          if (local) {
            setRestoreState('loading');
            setConflict({
              remote: { ontology: latest.data.ontology, binding: bindings.bindings[0] ?? null },
              local: { ...local, content: contentOverride ?? local.content },
              intent: { kind: 'save', contentOverride, description },
            });
          }
        } catch {
          showToast({
            status: 'error',
            message: localizeOntologyApiError(localize, error, 'com_ui_ontology_save_error'),
          });
        }
        return false;
      }
      showToast({
        status: 'error',
        message: localizeOntologyApiError(localize, error, 'com_ui_ontology_save_error'),
      });
      return false;
    } finally {
      publishingRef.current = false;
    }
  }, [
    activeBindingContent,
    activeBindingModel,
    bindingEditor,
    canPublish,
    canSavePair,
    askForDescription,
    clearDescription,
    versionHead,
    versionsQuery.data?.versions,
    currentDraftSnapshot,
    draft,
    localize,
    model,
    products,
    queryClient,
    rememberWorkingCopy,
    savedRevision,
    selectedId,
    showToast,
    publishBinding,
    publishMutation,
  ]);

  saveVersionRef.current = saveVersion;

  const resolveConflict = useCallback(
    (side: 'remote' | 'cache') => {
      const current = conflict;
      if (!current || !selectedId) {
        return;
      }
      if (side === 'remote') {
        clearDescription();
        clearDraft(selectedId);
        queryClient.setQueryData([QueryKeys.ontology, selectedId], {
          ontology: current.remote.ontology,
        });
        loadContent(current.remote.ontology);
        applyRemoteBinding(current.remote.binding);
        // The remote copy may carry a version the cached list has never seen.
        void queryClient.invalidateQueries([QueryKeys.ontologyVersions, selectedId]);
        remoteVersionPendingRef.current = true;
        setConflict(null);
        setRestoreState('ready');
        return;
      }

      const remote = current.remote.ontology;
      remoteVersionFloorRef.current =
        parseOntology(remote.content).metadata.version || remoteVersionFloorRef.current;
      const remoteProducts = Array.isArray(remote.products) ? remote.products : [];
      savedContentRef.current = remote.content;
      savedProductsRef.current = remoteProducts;
      savedRevisionRef.current = remote.revision;
      setSavedContent(remote.content);
      setSavedRevision(remote.revision);
      setSavedProducts(remoteProducts);

      const remoteBinding = current.remote.binding;
      const localBinding = current.local.binding;
      if (remoteBinding) {
        const next = {
          ontologyId: selectedId,
          bindingId: remoteBinding.id,
          revision: remoteBinding.revision,
          saved: remoteBinding.content,
          draft: localBinding?.content ?? remoteBinding.content,
        };
        bindingEditorRef.current = next;
        setBindingEditor(next);
      } else if (localBinding) {
        const next = {
          ontologyId: selectedId,
          bindingId: null,
          revision: 0,
          saved: '',
          draft: localBinding.content,
        };
        bindingEditorRef.current = next;
        setBindingEditor(next);
      } else {
        bindingEditorRef.current = null;
        setBindingEditor(null);
      }

      const intent = current.intent;
      setConflict(null);
      setRestoreState('ready');
      if (intent.kind === 'save') {
        window.setTimeout(() => {
          if (selectedOntologyRef.current === selectedId) {
            void saveVersionRef.current?.(intent.contentOverride, intent.description);
          }
        }, 0);
      }
    },
    [applyRemoteBinding, clearDescription, conflict, loadContent, queryClient, selectedId],
  );

  const beginBinding = useCallback(
    (content: string) => {
      if (!selectedId || historyVersion != null) {
        return;
      }
      setBindingEditor({
        ontologyId: selectedId,
        bindingId: null,
        revision: 0,
        saved: '',
        draft: content,
      });
      setTextTab('binding');
    },
    [historyVersion, selectedId],
  );

  const cancelBindingDraft = useCallback(() => {
    if (!bindingEditor || bindingEditor.ontologyId !== selectedId) return;
    const { saved } = bindingEditor;
    const historyRemovals = undoStackRef.current.flatMap((entry) => entry.deletedBindings?.removals ?? []);
    const stillDeleted = historyRemovals.length
      ? deletedOntologyBindings(saved, parseOntology(savedContent), model)
      : null;
    const content = stillDeleted ? editOntologyBindings(saved, {
      classBindings: stillDeleted.classBindings.filter((name) =>
        historyRemovals.some((item) => item.classBindings.includes(name))),
      relationshipBindings: stillDeleted.relationshipBindings.filter((name) =>
        historyRemovals.some((item) => item.relationshipBindings.includes(name))),
    }) : saved;
    setBindingEditor({ ...bindingEditor, draft: content });
  }, [bindingEditor, model, savedContent, selectedId]);

  const selectVersion = useCallback(
    async (value: string) => {
      if (!selectedId) {
        return;
      }
      const request = ++historyRequestRef.current;
      if (value === 'draft') {
        if (historyVersion == null) {
          return;
        }
        setDraft(workingDraftRef.current);
        setProducts(workingProductsRef.current);
        setHistoryVersion(null);
        setEditorEpoch((current) => current + 1);
        setActiveEntity(null);
        setInspectorSelection(null);
        return;
      }
      const versionNumber = Number(value);
      if (!Number.isInteger(versionNumber) || versionNumber < 1) {
        return;
      }
      if (historyVersion == null) {
        workingDraftRef.current = draft;
        workingProductsRef.current = products;
      }
      try {
        const result = await fetchOntologyVersion(selectedId, versionNumber);
        if (request !== historyRequestRef.current || selectedOntologyRef.current !== selectedId) return;
        setDraft(result.version.content);
        setProducts(result.version.products ?? []);
        setHistoryBindingContent(result.version.bindingSnapshot?.content ?? null);
        setHistoryVersion(versionNumber);
        setEditorEpoch((current) => current + 1);
        setActiveEntity(null);
        setInspectorSelection(null);
        setDiagnosticsSession(resetDiagnostics());
      } catch (error) {
        if (request !== historyRequestRef.current || selectedOntologyRef.current !== selectedId) return;
        showToast({
          status: 'error',
          message: localizeOntologyApiError(localize, error, 'com_ui_ontology_content_error'),
        });
      }
    },
    [draft, historyVersion, localize, products, selectedId, showToast],
  );

  const restoreHistory = useCallback(() => {
    if (historyVersion == null) {
      return;
    }
    historyRequestRef.current += 1;
    setHistoryVersion(null);
    setEditorEpoch((current) => current + 1);
    setActiveEntity(null);
    setInspectorSelection(null);
    showToast({
      status: 'success',
      message: localize('com_ui_ontology_version_restored'),
    });
  }, [historyVersion, localize, showToast]);

  const cacheDraftNow = useCallback(() => {
    if (!selectedId || historyVersion != null || restoreState !== 'ready') {
      return;
    }
    const currentDraft = draftRef.current;
    const currentProducts = productsRef.current;
    const editor = bindingEditorRef.current;
    const binding =
      editor && editor.ontologyId === selectedId
        ? {
            id: editor.bindingId,
            revision: editor.revision,
            content: editor.draft,
            saved: editor.saved,
          }
        : null;
    const dirtyNow =
      currentDraft !== savedContentRef.current ||
      !productsEqual(currentProducts, savedProductsRef.current) ||
      (binding != null && binding.content !== binding.saved);
    if (!dirtyNow) {
      clearDraft(selectedId);
      return;
    }
    const written = writeDraft({
      schema: 1,
      ontologyId: selectedId,
      content: currentDraft,
      products: currentProducts,
      savedContent: savedContentRef.current,
      savedProducts: savedProductsRef.current,
      savedRevision: savedRevisionRef.current,
      binding,
      updatedAt: Date.now(),
    });
    if (!written && !cacheFailedRef.current) {
      cacheFailedRef.current = true;
      showToast({
        status: 'error',
        message: localize('com_ui_ontology_local_cache_failed'),
      });
    }
  }, [localize, restoreState, selectedId, showToast]);

  cacheDraftRef.current = cacheDraftNow;

  useEffect(() => {
    if (!selectedId || historyVersion != null || restoreState !== 'ready') {
      return;
    }
    const timer = window.setTimeout(cacheDraftNow, 300);
    return () => window.clearTimeout(timer);
  }, [
    bindingEditor,
    cacheDraftNow,
    draft,
    historyVersion,
    products,
    restoreState,
    savedContent,
    savedProducts,
    savedRevision,
    selectedId,
  ]);

  useEffect(() => {
    const flush = () => cacheDraftRef.current?.();
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
    };
  }, []);

  const finishProductSelection = useCallback(() => {
    if (reuseSnapshot.entities.length === 0) {
      setReuseMode(false);
      graphControls.current?.clearReuseSelection();
      return;
    }
    setProductDialogOpen(true);
  }, [reuseSnapshot.entities.length]);

  const handleProductCreated = useCallback(
    (product: TOntologyProduct) => {
      setProducts((current) => [...current, product]);
      setReuseMode(false);
      setReuseSnapshot({ entities: [], relationCount: 0 });
      graphControls.current?.clearReuseSelection();
      setGraphLayer('overview');
      setMetricLayer(false);
      setActiveProductId(null);
      showToast({
        status: 'success',
        message: localize('com_ui_ontology_product_created'),
      });
    },
    [localize, showToast],
  );

  const openProductLayer = useCallback(
    (productId: string) => {
      const product = products.find((item) => item.id === productId);
      if (!product) {
        return;
      }
      setActiveProductId(productId);
      setGraphLayer('product');
      setMetricLayer(false);
      setBlackBox(false);
      setActiveEntity(null);
      setInspectorSelection(null);
      graphControls.current?.selectEntity(null);
      setReuseMode(false);
      requestAnimationFrame(() => graphControls.current?.fitGraph());
    },
    [products],
  );

  const dissolveProductGroup = useCallback(
    (productId: string) => {
      const product = products.find((item) => item.id === productId);
      if (!product) {
        return;
      }
      setConfirmState({
        title: localize('com_ui_ontology_product_dissolve'),
        description: localize('com_ui_ontology_product_dissolve_confirm', {
          name: product.name || product.code,
        }),
        confirmLabel: localize('com_ui_ontology_product_dissolve_confirm_label'),
        destructive: true,
        onConfirm: () => {
          const remaining = removeOntologyProduct(products, productId);
          setProducts(remaining);
          setActiveProductId(null);
          setGraphLayer(remaining.length > 0 ? 'overview' : 'full');
          if (remaining.length > 0) {
            setMetricLayer(false);
          }
          setActiveEntity(null);
          setInspectorSelection(null);
          showToast({
            status: 'success',
            message: localize('com_ui_ontology_product_dissolved'),
          });
          requestAnimationFrame(() => graphControls.current?.fitGraph());
        },
      });
    },
    [localize, products, showToast],
  );

  const validateDraft = useCallback(() => {
    const session = validationSessionRef.current;
    const ticket = session.current(selectedId);
    const content = draft;
    void runGuardedOntologyGate(content, ticket, () => session.current(selectedOntologyRef.current))
      .then((gate) => {
        if (!gate) {
          return;
        }
        const issues = gate.issues ?? [];
        if (issues.length > 0) {
          setDiagnosticsSession(activateDiagnostics(gate.diagnostics ?? { issues }));
          return;
        }
        setDiagnosticsSession(resetDiagnostics());
        showToast({ status: 'success', message: localize('com_ui_ontology_validate_ok') });
      });
  }, [draft, localize, selectedId, showToast]);

  const instantiateLabel = instantiateStatusLabel(localize, instantiateState);
  const instantiateBusy = isInstantiateIntermediate(instantiateState);

  const applyOntology = useCallback(() => {
    if (
      !selectedId ||
      historyVersion != null ||
      yamlError ||
      applyMutation.isLoading ||
      isInstantiateIntermediate(instantiateState) ||
      draft.length === 0
    ) {
      return;
    }
    const ontologyId = selectedId;
    const version = model.metadata.version || '';
    setBindingPromptId(null);
    if (!versionHead?.bindingSnapshot) {
      setBindingPromptId(ontologyId);
      return;
    }
    if (versionDirty || bindingChangedSincePublish) {
      showToast({ status: 'error', message: localize('com_ui_ontology_apply_save_first') });
      return;
    }
    applyMutation.mutate(
      {
        id: selectedId,
        content: draft,
        expectedRevision: savedRevisionRef.current,
        products,
      },
      {
        onSuccess: (applied) => {
          remoteVersionPendingRef.current = false;
          rememberWorkingCopy(applied.ontology);
          void fetchOntologyBindingsOnce(queryClient, ontologyId, version, { refresh: true }).catch(() => {});
          showToast({
            status: 'success',
            message: localize('com_ui_ontology_apply_ok', {
              version: applied.ontology.version,
            }),
          });
          void startInstantiate(applied.ontology.id).then((outcome) => {
            const toast = instantiateOutcomeToast(localize, outcome);
            if (toast) {
              showToast(toast);
            }
          });
        },
        onError: (error) => {
          showToast({
            status: 'error',
            message: localizeOntologyApiError(localize, error, 'com_ui_ontology_save_error'),
          });
        },
      },
    );
  }, [
    applyMutation,
    bindingChangedSincePublish,
    versionDirty,
    versionHead,
    draft,
    historyVersion,
    localize,
    model.metadata.version,
    products,
    instantiateState,
    queryClient,
    rememberWorkingCopy,
    savedRevision,
    selectedId,
    showToast,
    startInstantiate,
    yamlError,
  ]);

  const reportImportFailure = useCallback(
    (file: ImportFile, failure: Partial<Omit<ImportFailure, keyof ImportFile>>) => {
      setImportFailure({
        ...file,
        nextStep: localize(failure.writeUnconfirmed ? 'com_ui_ontology_import_check_saved'
          : file.kind === 'zip' ? 'com_ui_ontology_import_fix_zip'
          : 'com_ui_ontology_import_binding_fix_file'),
        ...failure,
      });
    },
    [localize],
  );

  const showImportError = useCallback(
    (result: Extract<ImportParseResult, { ok: false }>, file: ImportFile) => {
      const issues = (result.fileErrors ?? [result.error]).flatMap((error): LocatedIssue[] => {
        const document = error.fileName ?? file.fileName;
        if (error.diagnostics?.length) return error.diagnostics.map((issue) => ({ ...issue, document }));
        let message: string;
        switch (error.code) {
          case 'invalid_format':
          case 'too_large':
          case 'invalid_archive':
          case 'missing_ontology':
            message = localize(`com_ui_ontology_import_${error.code}`);
            break;
          case 'invalid_binding':
            message = localize('com_ui_ontology_import_invalid_binding', {
              issues: formatOntologyIssues(localize, error.issues),
            });
            break;
          case 'syntax':
            message = error.line != null
              ? localize('com_ui_ontology_import_yaml_syntax', { line: error.line })
              : localize('com_ui_ontology_import_yaml_syntax_unknown');
            break;
          case 'schema':
            message = formatOntologyIssues(localize, error.issues);
            break;
        }
        return [{ severity: 'error', targetKind: 'ontology', targetName: '', message, document }];
      });
      const code = result.error.code;
      const nextStepKey = code === 'invalid_format' ? 'com_ui_ontology_import_choose_supported'
        : code === 'invalid_archive' || code === 'missing_ontology' ? 'com_ui_ontology_import_rebuild_zip'
        : code === 'too_large' && file.kind !== 'zip' ? 'com_ui_ontology_import_choose_smaller'
        : null;
      reportImportFailure(file, nextStepKey ? { issues, nextStep: localize(nextStepKey) } : { issues });
    },
    [localize, reportImportFailure],
  );

  const applyImportedSource = useCallback(
    (source: string, nextProducts?: TOntologyProduct[]) => {
      const stats = countOntologyImportStats(source);
      changeDraft(source);
      if (nextProducts) {
        productsRef.current = nextProducts;
        setProducts(nextProducts);
      }
      setEditorEpoch((current) => current + 1);
      setActiveEntity({ kind: 'ontology' });
      setInspectorSelection(selectionForTarget({ kind: 'ontology' }, parseOntology(source)));
      setImportDialogOpen(false);
      setPendingImportSource(null);
      setPendingImportBindings([]);
      showToast({
        status: 'success',
        message: localize('com_ui_ontology_import_success', {
          entities: stats.entityCount,
          relations: stats.relationCount,
        }),
      });
    },
    [changeDraft, localize, showToast],
  );

  const beginImportWithSource = useCallback(
    (
      source: string,
      bindings: OntologyBindingTransfer[] = [],
      views?: OntologyViewTransfer[],
    ) => {
      pendingImportTarget.current = selectedOntologyRef.current;
      pendingImportTicket.current = importTicket.current;
      pendingImportViews.current = views;
      if (bindings.length > 0) {
        setPendingImportSource(source);
        setPendingImportBindings(bindings);
        setImportDialogOpen(true);
        return;
      }
      if (!hasOntologyDraftContent(draft)) {
        applyImportedSource(source, views ? importedProducts(views, source) : undefined);
        return;
      }
      setPendingImportSource(source);
      setPendingImportBindings([]);
      setImportDialogOpen(true);
    },
    [applyImportedSource, draft],
  );

  const persistImportedBindings = useCallback(
    async (
      bindings: OntologyBindingTransfer[],
      ontologyId: string,
      existingBindings: Awaited<ReturnType<typeof fetchOntologyBindingsOnce>>['bindings'],
      file: ImportFile,
      successKey?: string,
      cacheVersion = model.metadata.version || '',
      snapshotBindingKey?: string,
    ): Promise<boolean> => {
      const savedBindings: Array<
        Awaited<ReturnType<typeof createBindingMutation.mutateAsync>>['binding']
      > = [];
      const failures: string[] = [];
      for (const binding of bindings) {
        if (binding.bindingKey === snapshotBindingKey) continue;
        const existing = existingBindings.find((item) => item.bindingKey === binding.bindingKey);
        try {
          const result = existing
            ? await updateBindingMutation.mutateAsync({
                ontologyId,
                bindingId: existing.id,
                content: binding.content,
                expectedRevision: existing.revision,
              })
            : await createBindingMutation.mutateAsync({ ontologyId, content: binding.content });
          savedBindings.push(result.binding);
        } catch (error) {
          const reason = localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_save_error');
          if (file.kind === 'binding') {
            reportImportFailure(file, {
              reason,
              writeUnconfirmed: true,
              nextStep: localize('com_ui_ontology_import_binding_check_write'),
            });
            return false;
          }
          failures.push(`${binding.fileName ?? binding.bindingKey}: ${reason}`);
        }
      }

      let refreshed: Awaited<ReturnType<typeof fetchOntologyBindingsOnce>> | null = null;
      try {
        refreshed = await fetchOntologyBindingsOnce(queryClient, ontologyId, cacheVersion, {
          refresh: true,
        });
      } catch {
        if (failures.length === 0) {
          showToast({
            status: 'error',
            message: localize('com_ui_ontology_binding_load_error'),
          });
        }
      }
      if (refreshed) {
        const snapshotBinding = refreshed.bindings.find((item) => item.bindingKey === snapshotBindingKey);
        if (snapshotBinding) savedBindings.push(snapshotBinding);
        setBindingEditor((current) => {
          if (!current || current.ontologyId !== ontologyId) return current;
          const currentKey = parseBinding(current.draft).metadata.binding;
          const updated =
            savedBindings.find((item) => item.id === current.bindingId) ??
            (current.bindingId == null
              ? savedBindings.find((item) => item.bindingKey === currentKey)
              : undefined);
          return updated
            ? {
                ontologyId,
                bindingId: updated.id,
                revision: updated.revision,
                saved: updated.content,
                draft: updated.content,
              }
            : current;
        });
      }

      if (failures.length > 0) {
        reportImportFailure(file, {
          writeUnconfirmed: true,
          reason: localize('com_ui_ontology_import_bundle_write_partial', {
            saved: savedBindings.map((item) => item.bindingKey).join(', ') || '—',
            failures: failures.join('; '),
          }),
        });
        return false;
      }
      if (successKey) {
        showToast({
          status: 'success',
          message: localize(successKey, { count: savedBindings.length }),
        });
      }
      return true;
    },
    [
      createBindingMutation,
      localize,
      model.metadata.version,
      queryClient,
      reportImportFailure,
      showToast,
      updateBindingMutation,
    ],
  );

  const confirmStandaloneBindingImport = useCallback(
    async (bindings: OntologyBindingTransfer[], file: ImportFile) => {
      if (!selectedId) {
        reportImportFailure(file, {
          nextStep: localize('com_ui_ontology_import_binding_select_target'),
        });
        return;
      }
      const ontologyKey = model.metadata.ontology || selectedMeta?.ontologyKey || '';
      const mismatch = bindings.find((binding) => binding.boundOntology !== ontologyKey);
      if (mismatch) {
        reportImportFailure(file, {
          reason: localize('com_ui_ontology_import_binding_wrong_target', {
            expected: mismatch.boundOntology,
            selected: ontologyKey,
          }),
          nextStep: localize('com_ui_ontology_import_binding_switch_target', { expected: mismatch.boundOntology }),
        });
        return;
      }

      const precheck = precheckImport(draft, bindings.map((binding) => ({ ...binding, fileName: file.fileName })));
      if (precheck.blocked) {
        reportImportFailure(file, {
          issues: precheck.issues,
          nextStep: localize(precheck.issues.some((issue) =>
            issue.document === '<ontology>' && issue.severity === 'error')
            ? 'com_ui_ontology_import_binding_fix_ontology'
            : 'com_ui_ontology_import_binding_fix_file'),
        });
        return;
      }
      const ticket = importTicket.current;
      const editor = bindingEditorRef.current;
      const revision = savedRevisionRef.current;
      const isCurrent = () => importTicket.current === ticket && selectedOntologyRef.current === selectedId &&
        draftRef.current === draft && bindingEditorRef.current === editor && savedRevisionRef.current === revision;
      try {
        const existing = await fetchOntologyBindingsOnce(
          queryClient,
          selectedId,
          model.metadata.version || '',
          { refresh: true },
        );
        const conflicts = bindings.filter((binding) =>
          existing.bindings.some((item) => item.bindingKey === binding.bindingKey),
        );
        const targetChanged = () => reportImportFailure(file, {
          nextStep: localize('com_ui_ontology_import_target_changed'),
        });
        if (!isCurrent()) {
          targetChanged();
          return;
        }
        const persist = async () => {
          if (!isCurrent()) {
            targetChanged();
            return;
          }
          await persistImportedBindings(
            bindings,
            selectedId,
            existing.bindings,
            file,
            'com_ui_ontology_import_binding_success',
          );
        };
        if (conflicts.length > 0) {
          setConfirmState({
            title: localize('com_ui_ontology_import_binding_overwrite_title'),
            description: localize('com_ui_ontology_import_binding_overwrite_confirm', {
              bindings: conflicts.map((item) => item.bindingKey).join(', '),
            }),
            confirmLabel: localize('com_ui_confirm'),
            onConfirm: async () => {
              await persist();
            },
          });
          return;
        }
        await persist();
      } catch {
        reportImportFailure(file, {
          reason: localize('com_ui_ontology_binding_load_error'),
          nextStep: localize('com_ui_ontology_import_binding_retry_load'),
        });
      }
    },
    [
      localize,
      model.metadata.ontology,
      model.metadata.version,
      persistImportedBindings,
      queryClient,
      reportImportFailure,
      selectedId,
      selectedMeta?.ontologyKey,
      draft,
    ],
  );

  const confirmBundledImport = useCallback(
    async (
      source: string,
      bindings: OntologyBindingTransfer[],
      file: ImportFile,
      sourceName?: string,
      nextProducts?: TOntologyProduct[],
    ) => {
      const currentDraft = draftRef.current;
      const currentEditor = bindingEditorRef.current;
      const currentRevision = savedRevisionRef.current;
      const currentSaved = savedContentRef.current;
      const ticket = importTicket.current;
      const isCurrent = () => selectedOntologyRef.current === selectedId &&
        draftRef.current === currentDraft && bindingEditorRef.current === currentEditor &&
        savedRevisionRef.current === currentRevision && importTicket.current === ticket;
      if (!selectedId || selectedOntologyRef.current !== selectedId) {
        setImportDialogOpen(false);
        reportImportFailure(file, {
          nextStep: localize('com_ui_ontology_import_target_changed'),
        });
        return;
      }
      const ontologyKey = model.metadata.ontology || selectedMeta?.ontologyKey || '';
      const importedOntologyKey = parseOntology(source).metadata.ontology;
      if (importedOntologyKey && importedOntologyKey !== ontologyKey) {
        setImportDialogOpen(false);
        reportImportFailure(file, {
          nextStep: localize('com_ui_ontology_import_bundle_mismatch', {
            fileName: file.fileName,
            expected: importedOntologyKey,
            selected: ontologyKey,
          }),
        });
        return;
      }

      const precheck = precheckImport(source, bindings, sourceName);
      if (precheck.blocked) {
        setImportDialogOpen(false);
        reportImportFailure(file, { issues: precheck.issues });
        return;
      }
      try {
        const existing = await fetchOntologyBindingsOnce(
          queryClient,
          selectedId,
          model.metadata.version || '',
          { refresh: true },
        );
        if (!isCurrent()) {
          setImportDialogOpen(false);
          reportImportFailure(file, { nextStep: localize('com_ui_ontology_import_target_changed') });
          return;
        }
        const conflicts = bindings.filter((binding) =>
          existing.bindings.some((item) => item.bindingKey === binding.bindingKey),
        );
        const unsavedBindingKey =
          bindingEditor?.ontologyId === selectedId &&
          bindingEditor.draft !== bindingEditor.saved
            ? parseBinding(bindingEditor.draft).metadata.binding
            : '';
        const overwriteKeys = new Set(conflicts.map((item) => item.bindingKey));
        if (bindings.some((item) => item.bindingKey === unsavedBindingKey)) {
          overwriteKeys.add(unsavedBindingKey);
        }
        setImportDialogOpen(false);
        const needsConfirmation = source !== currentSaved || source !== currentDraft || overwriteKeys.size > 0;
        const confirmation = {
          title: localize(
            overwriteKeys.size > 0
              ? 'com_ui_ontology_import_binding_overwrite_title'
              : 'com_ui_confirm_change',
          ),
          description: localize(
            overwriteKeys.size > 0
              ? 'com_ui_ontology_import_bundle_overwrite_confirm'
              : 'com_ui_ontology_import_bundle_replace_ontology',
            {
              bindings: [...(overwriteKeys.size > 0
                ? overwriteKeys
                : bindings.map((item) => item.bindingKey))].join(', '),
              ontology: ontologyKey,
            },
          ),
          confirmLabel: localize('com_ui_ontology_import_apply'),
          onCancel: () => {
            setPendingImportSource(null);
            setPendingImportBindings([]);
          },
          onConfirm: async () => {
            try {
              if (!isCurrent()) {
                reportImportFailure(file, { nextStep: localize('com_ui_ontology_import_target_changed') });
                return;
              }
              const activeKey = versionHead?.bindingSnapshot?.bindingKey ?? activeBindingModel?.metadata.binding;
              const importedBinding = bindings.length === 1
                ? bindings[0]
                : bindings.find((item) => item.bindingKey === activeKey);
              const previous = existing.bindings.find((item) => item.bindingKey === importedBinding?.bindingKey);
              const result = await updateMutation.mutateAsync({
                id: selectedId,
                content: source,
                expectedRevision: currentRevision,
                products: nextProducts ?? products,
                source: 'import',
                binding: importedBinding ? {
                  content: importedBinding.content,
                  ...(previous && { id: previous.id, expectedRevision: previous.revision }),
                } : undefined,
              });
              loadContent(result.ontology);
              setEditorEpoch((current) => current + 1);
              setActiveEntity({ kind: 'ontology' });
              setInspectorSelection(
                selectionForTarget({ kind: 'ontology' }, parseOntology(result.ontology.content)),
              );
              const allSaved = await persistImportedBindings(
                bindings,
                selectedId,
                existing.bindings,
                file,
                undefined,
                parseOntology(source).metadata.version || '',
                importedBinding?.bindingKey,
              );
              if (allSaved) {
                const stats = countOntologyImportStats(source);
                showToast({
                  status: 'success',
                  message: localize('com_ui_ontology_import_bundle_success', {
                    entities: stats.entityCount,
                    relations: stats.relationCount,
                    bindings: bindings.length,
                  }),
                });
              }
            } catch (error) {
              reportImportFailure(file, {
                writeUnconfirmed: true,
                reason: localizeOntologyApiError(localize, error, 'com_ui_ontology_import_write_unconfirmed'),
              });
            } finally {
              setPendingImportSource(null);
              setPendingImportBindings([]);
            }
          },
        };
        if (needsConfirmation) setConfirmState(confirmation);
        else await confirmation.onConfirm();
      } catch (error) {
        setImportDialogOpen(false);
        setPendingImportSource(null);
        setPendingImportBindings([]);
        reportImportFailure(file, {
          reason: localizeOntologyApiError(localize, error, 'com_ui_ontology_binding_load_error'),
          nextStep: localize('com_ui_ontology_import_binding_retry_load'),
        });
      }
    },
    [
      loadContent,
      bindingEditor,
      localize,
      model.metadata.ontology,
      model.metadata.version,
      persistImportedBindings,
      products,
      queryClient,
      reportImportFailure,
      versionHead,
      activeBindingModel,
      selectedId,
      selectedMeta?.ontologyKey,
      showToast,
      updateMutation,
    ],
  );

  const createImportedOntology = useCallback(
    async (
      source: string,
      bindings: OntologyBindingTransfer[],
      keepCurrent: boolean,
      file: ImportFile,
      views?: OntologyViewTransfer[],
    ) => {
      const importedOntology = parseOntology(source).metadata;
      const startedOn = selectedOntologyRef.current;
      const initialDraft = draftRef.current;
      const initialProducts = productsRef.current;
      const initialBinding = bindingEditorRef.current;
      setImportBusy(true);
      try {
        const { ontology } = await createMutation.mutateAsync({ content: source });
        // Creating takes no views, so a file that carries them writes them right after.
        let created = ontology;
        if (views && views.length > 0) {
          const updated = await updateMutation.mutateAsync({
            id: ontology.id,
            content: source,
            expectedRevision: ontology.revision,
            products: importedProducts(views, source),
            source: 'import',
          });
          created = updated.ontology;
        }
        if (!keepCurrent && startedOn === selectedOntologyRef.current &&
          initialDraft === draftRef.current && initialProducts === productsRef.current &&
          initialBinding === bindingEditorRef.current && historyVersionRef.current == null) {
          loadedVersionRef.current = '';
          setActiveEntity(null);
          setInspectorSelection(null);
          setSelectedId(created.id);
          rememberSelectedOntologyId(created.id);
          writeOntologyParam(created.id);
          loadContent(created);
        }
        const allSaved = bindings.length === 0 || await persistImportedBindings(
          bindings,
          ontology.id,
          [],
          file,
          undefined,
          importedOntology.version || '',
        );
        if (allSaved) {
          const stats = countOntologyImportStats(source);
          showToast({
            status: 'success',
            message: localize(file.kind === 'zip' ? 'com_ui_ontology_import_bundle_success' : 'com_ui_ontology_import_success', {
              entities: stats.entityCount,
              relations: stats.relationCount,
              bindings: bindings.length,
            }),
          });
        }
      } catch (error) {
        reportImportFailure(file, {
          writeUnconfirmed: true,
          reason: localizeOntologyApiError(localize, error, 'com_ui_ontology_import_write_unconfirmed'),
        });
      } finally {
        setImportBusy(false);
      }
    },
    [
      createMutation,
      loadContent,
      localize,
      persistImportedBindings,
      rememberSelectedOntologyId,
      reportImportFailure,
      showToast,
      updateMutation,
      writeOntologyParam,
    ],
  );

  const handleImportFile = useCallback(
    async (file: File | undefined) => {
      const importAsNew = !selectedId && listQuery.isSuccess && ontologies.length === 0;
      if (!file || historyVersion != null ||
        importBusy || createMutation.isLoading) {
        return;
      }
      const ticket = ++importTicket.current;
      setImportFailure(null);
      setImportBusy(true);
      const bindingFile = /(?:^|[._-])binding\.ya?ml$/i.test(file.name.trim());
      const importFile: ImportFile = {
        fileName: file.name,
        kind: /\.zip$/i.test(file.name.trim()) ? 'zip' : bindingFile ? 'binding' : 'ontology',
      };
      try {
        const result = await readOntologyImportFile(file);
        if (importTicket.current !== ticket) return;
        if (selectedOntologyRef.current !== selectedId || historyVersionRef.current != null) {
          reportImportFailure(importFile, { nextStep: localize('com_ui_ontology_import_target_changed') });
          return;
        }
        if (!result.ok) {
          if (importFile.kind !== 'zip' && result.error.code === 'invalid_binding') importFile.kind = 'binding';
          showImportError(result, importFile);
          return;
        }
        if (result.viewsIgnored) {
          showToast({
            status: 'error',
            message: localize('com_ui_ontology_import_views_ignored'),
          });
        }
        if (result.kind === 'binding') {
          await confirmStandaloneBindingImport(result.bindings, { ...importFile, kind: 'binding' });
          return;
        }
        if (importFile.kind !== 'zip') importFile.kind = 'ontology';
        const ontologyKey = model.metadata.ontology || selectedMeta?.ontologyKey || '';
        const imported = parseOntology(result.source).metadata;
        const differentOntology = Boolean(selectedId && ontologyKey && imported.ontology && imported.ontology !== ontologyKey);
        if (importAsNew || differentOntology) {
          const precheck = precheckImport(result.source, result.bindings, result.fileName ?? file.name);
          if (precheck.blocked) {
            reportImportFailure(importFile, { issues: precheck.issues });
            return;
          }
          if (importAsNew) {
            await createImportedOntology(result.source, result.bindings, false, importFile, result.views);
            return;
          }
          if (ontologies.some((item) => item.ontologyKey === imported.ontology)) {
            reportImportFailure(importFile, {
              nextStep: localize('com_ui_ontology_import_target_exists', { target: imported.ontology }),
            });
            return;
          }
          const keepCurrent = dirty || bindingDirty;
          setConfirmState({
            title: localize('com_ui_ontology_import_create_title'),
            description: [
              localize('com_ui_ontology_import_create_description', {
                fileName: file.name,
                target: imported.ontology,
                displayName: imported.displayName || imported.ontology,
                current: ontologyKey,
              }),
              keepCurrent ? localize('com_ui_ontology_import_create_keep_current') : '',
            ].filter(Boolean).join('\n\n'),
            confirmLabel: localize('com_ui_ontology_import_create_action'),
            onConfirm: async () => {
              if (importTicket.current !== ticket || selectedOntologyRef.current !== selectedId ||
                historyVersionRef.current != null) {
                reportImportFailure(importFile, { nextStep: localize('com_ui_ontology_import_target_changed') });
                return;
              }
              await createImportedOntology(
                result.source,
                result.bindings,
                keepCurrent,
                importFile,
                result.views,
              );
            },
          });
          return;
        }
        if (!selectedId) {
          reportImportFailure(importFile, { nextStep: localize('com_ui_ontology_import_select_target') });
          return;
        }
        pendingImportName.current = result.fileName ?? file.name;
        pendingImportFile.current = importFile;
        if (result.kind === 'bundle') {
          if (result.source === draftRef.current && result.source === savedContentRef.current) {
            await confirmBundledImport(
              result.source,
              result.bindings,
              importFile,
              pendingImportName.current,
              result.views ? importedProducts(result.views, result.source) : undefined,
            );
          } else {
            beginImportWithSource(result.source, result.bindings, result.views);
          }
          return;
        }
        beginImportWithSource(result.source, [], result.views);
      } catch {
        reportImportFailure(importFile, {
          reason: localize('com_ui_ontology_import_read_file_error'),
          nextStep: localize('com_ui_ontology_import_binding_retry_load'),
        });
      } finally {
        setImportBusy(false);
        if (importInputRef.current) {
          importInputRef.current.value = '';
        }
      }
    },
    [
      beginImportWithSource, bindingDirty, confirmBundledImport, createImportedOntology,
      createMutation.isLoading, dirty, historyVersion, importBusy,
      listQuery.isSuccess,
      confirmStandaloneBindingImport, localize, model.metadata.ontology,
      ontologies, reportImportFailure, selectedId, selectedMeta?.ontologyKey, showImportError,
      showToast,
    ],
  );

  const confirmImport = useCallback(() => {
    const file = pendingImportFile.current;
    const sourceName = pendingImportName.current;
    const source = pendingImportSource;
    if (!source || !file) {
      return;
    }
    const isCurrent = () => pendingImportFile.current === file &&
      pendingImportTarget.current === selectedOntologyRef.current &&
      pendingImportTicket.current === importTicket.current && historyVersionRef.current == null;
    const targetChanged = () => reportImportFailure(file, {
      nextStep: localize('com_ui_ontology_import_target_changed'),
    });
    if (!isCurrent()) {
      setImportDialogOpen(false);
      targetChanged();
      return;
    }
    const importedViews = pendingImportViews.current;
    // A file without a view list leaves the current views alone.
    const nextProducts = importedViews ? importedProducts(importedViews, source) : undefined;
    const applySource = () => {
      if (!isCurrent()) {
        targetChanged();
        return;
      }
      if (pendingImportBindings.length > 0) {
        setImportDialogOpen(false);
        void confirmBundledImport(source, pendingImportBindings, file, sourceName, nextProducts);
      } else {
        applyImportedSource(source, nextProducts);
      }
    };
    if (dirty && pendingImportBindings.length === 0) {
      setImportDialogOpen(false);
      setConfirmState({
        title: localize('com_ui_confirm_change'),
        description: localize('com_ui_ontology_import_overwrite_confirm'),
        confirmLabel: localize('com_ui_confirm'),
        onConfirm: applySource,
        onCancel: () => {
          setPendingImportSource(null);
          setPendingImportBindings([]);
        },
      });
      return;
    }
    applySource();
  }, [
    applyImportedSource,
    confirmBundledImport,
    dirty,
    localize,
    pendingImportBindings,
    pendingImportSource,
    reportImportFailure,
  ]);

  const exportDraft = useCallback(() => {
    if (!editable || historyVersion != null) {
      return;
    }
    if (yamlError) {
      showToast({
        status: 'error',
        message: localize('com_ui_ontology_export_invalid'),
      });
      return;
    }
    if (!bindingsQuery.data) {
      showToast({
        status: 'error',
        message: localize('com_ui_ontology_binding_load_error'),
      });
      return;
    }
    if (bindingParseError) {
      showToast({
        status: 'error',
        message: localize('com_ui_ontology_export_invalid'),
      });
      return;
    }
    const fileName = buildOntologyExportFileName(
      model.metadata.ontology || selectedMeta?.ontologyKey,
      selectedMeta?.slug,
    );
    let content = draft;
    try {
      content = formatOntologyYaml(draft);
    } catch {
      content = draft;
    }
    const bindings = bindingsQuery.data.bindings.map((item) => {
      const content =
        bindingEditor?.ontologyId === selectedId && bindingEditor.bindingId === item.id
          ? bindingEditor.draft
          : item.content;
      const metadata = parseBinding(content).metadata;
      return {
        content,
        bindingKey: metadata.binding || item.bindingKey,
        boundOntology: metadata.boundOntology || item.boundOntology,
      };
    });
    if (
      bindingEditor?.ontologyId === selectedId &&
      bindingEditor.bindingId == null &&
      bindingEditor.draft.trim()
    ) {
      const metadata = parseBinding(bindingEditor.draft).metadata;
      bindings.push({
        bindingKey: metadata.binding,
        boundOntology: metadata.boundOntology,
        content: bindingEditor.draft,
      });
    }
    const views = productsRef.current.map((product) => ({
      id: product.id,
      name: product.name,
      code: product.code,
      entityNames: [...product.entityNames],
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    }));
    try {
      downloadOntologyZip(fileName, content, bindings, views);
    } catch {
      showToast({
        status: 'error',
        message: localize('com_ui_ontology_export_invalid_binding'),
      });
    }
  }, [
    bindingEditor,
    bindingParseError,
    bindingsQuery.data,
    draft,
    editable,
    historyVersion,
    localize,
    model.metadata.ontology,
    selectedId,
    selectedMeta?.ontologyKey,
    selectedMeta?.slug,
    showToast,
    yamlError,
  ]);

  const clearSelection = useCallback(() => {
    setActiveEntity(null);
    setInspectorSelection(null);
    graphControls.current?.selectEntity(null);
  }, []);

  /**
   * A view lists its members by class name, so a target belongs to it when its own
   * class (or one of the classes it hangs off / connects) is a member. Metrics,
   * standards and individuals follow the same rule the canvas uses to draw them.
   */
  const viewContainsTarget = useCallback(
    (target: OntologyEntityTarget) => {
      const members = activeProduct ? new Set(activeProduct.entityNames) : null;
      if (!members) {
        return false;
      }
      if (target.kind === 'class') {
        return members.has(target.name);
      }
      if (target.kind === 'property' || target.kind === 'function') {
        return members.has(target.owner);
      }
      if (target.kind === 'individual') {
        const individual = model.individuals.find((item) => item.name === target.name);
        if (individual && model.classes.some((cls) => cls.name === individual.typeRef)) {
          return members.has(individual.typeRef);
        }
        return true;
      }
      if (target.kind === 'relationship') {
        const relationship = model.relationships.find((item) => item.id === target.id);
        return Boolean(
          relationship && members.has(relationship.from) && members.has(relationship.to),
        );
      }
      if (target.kind === 'metric') {
        const metricName = target.name;
        return metricsWithinClasses(model, members).some((metric) => metric.name === metricName);
      }
      if (target.kind === 'standard') {
        const standardName = target.name;
        return metricsWithinClasses(model, members).some((metric) =>
          metric.judgedBy.includes(standardName),
        );
      }
      return true;
    },
    [activeProduct, model],
  );

  /** Leave domain creation and drop whatever was picked on the canvas. */
  const cancelDomainCreation = useCallback(() => {
    setDomainCreating(false);
    setReuseSnapshot({ entities: [], relationCount: 0 });
    graphControls.current?.clearReuseSelection();
  }, []);

  const selectEntity = useCallback(
    (target: OntologyEntityTarget) => {
      if (mode === 'products') {
        setReuseMode(false);
        setReuseSnapshot({ entities: [], relationCount: 0 });
        graphControls.current?.clearReuseSelection();
        setActiveEntity(target);
        setInspectorSelection(selectionForTarget(target, model));
        const revealsMetricLayer = target.kind === 'metric' || target.kind === 'standard';
        if (revealsMetricLayer) {
          setMetricLayer((current) => current || 'related');
        }
        // Views are filtered slices of the master model: a target that already lives in
        // the open view stays right there, anything else falls back to the full graph
        // where it is guaranteed to be drawn.
        if (viewContainsTarget(target)) {
          graphControls.current?.selectEntity(target, { center: true });
          // The metric layer rebuilds around the new selection, so recenter once it exists.
          if (revealsMetricLayer) {
            pendingGraphTargetRef.current = { target, center: true };
          }
          return;
        }
        setActiveProductId(null);
        setGraphLayer('full');
        setMode('graph');
        pendingGraphTargetRef.current = { target, center: true };
        return;
      }
      // The domain layers are a browsing mode: picking an entity from the sidebar
      // leaves them and returns to the full ontology graph, so a domain box never
      // stays on screen after clicking something else.
      if (mode === 'graph' && (graphLayer === 'domain' || graphLayer === 'domainOverview')) {
        if (domainCreating) {
          cancelDomainCreation();
        }
        setActiveEntity(target);
        setInspectorSelection(selectionForTarget(target, model));
        setGraphLayer('full');
        setActiveDomain(null);
        setActiveProductId(null);
        if (target.kind === 'metric' || target.kind === 'standard') {
          setMetricLayer((current) => current || 'related');
        }
        pendingGraphTargetRef.current = { target, center: true };
        return;
      }
      if (isSameEntityTarget(activeEntity, target)) {
        preserveViewportRef.current = true;
        if (target.kind === 'metric' || target.kind === 'standard') {
          setMetricLayer(false);
        }
        clearSelection();
        return;
      }
      setActiveEntity(target);
      if (target.kind === 'metric' || target.kind === 'standard') {
        setMetricLayer((current) => current || 'related');
        setGraphLayer('full');
        setActiveProductId(null);
      }
      if (mode === 'graph') {
        if (domainCreating) {
          cancelDomainCreation();
        }
        graphControls.current?.selectEntity(target);
        return;
      }
      setInspectorSelection(selectionForTarget(target, model));
    },
    [
      activeEntity,
      cancelDomainCreation,
      clearSelection,
      domainCreating,
      graphLayer,
      mode,
      model,
      viewContainsTarget,
    ],
  );

  const revealTarget = (target: OntologyEntityTarget, bindingTab = false) => {
    const selection = selectionForTarget(target, model);
    if (!selection) return false;
    setMode('graph');
    setGraphLayer('full');
    setActiveProductId(null);
    if (target.kind === 'metric' || target.kind === 'standard') {
      setMetricLayer((current) => current || 'related');
    }
    setActiveEntity(target);
    setInspectorSelection(selection.kind === 'class' && bindingTab
      ? { ...selection, initialTab: 'binding' } : selection);
    return true;
  };

  const ontologyTarget = (kind: string, name: string): OntologyEntityTarget | null => {
    if (kind === 'relationship') {
      const relationship = model.relationships.find((entry) => entry.definitionName === name || entry.id === name);
      return relationship ? { kind, id: relationship.id } : null;
    }
    return kind === 'class' || kind === 'metric' || kind === 'standard' || kind === 'individual' ? { kind, name } : null;
  };

  const navigateDiagnostic = (issue: LocatedIssue) => {
    setMode('text');
    setTextTab('ontology');
    if (issue.diagnostic?.line && issue.diagnostic.column) {
      setYamlFocus({ line: issue.diagnostic.line, column: issue.diagnostic.column });
      return;
    }
    if ((issue.targetKind === 'property' || issue.targetKind === 'function') && issue.ownerClass) {
      const target = { kind: issue.targetKind, owner: issue.ownerClass, name: issue.targetName } as const;
      if (!revealTarget(target)) revealTarget({ kind: 'class', name: issue.ownerClass });
      return;
    }
    const target = ontologyTarget(issue.targetKind, issue.targetName);
    if (target) revealTarget(target);
  };

  const navigateHealth = (item: HealthItem) => {
    setHealthOpen(false);
    if (item.domain === 'bindingCoverage') {
      const kind = item.id.startsWith('binding:class:') ? 'class'
        : item.id.startsWith('binding:relationship:') ? 'relationship' : '';
      const target = ontologyTarget(kind, item.target);
      if (!target || !revealTarget(target, true)) {
        setMode('text');
        setTextTab('binding');
      }
    } else if (item.domain === 'metricCompleteness') {
      revealTarget({ kind: 'metric', name: item.target });
    } else if (item.domain === 'caliberConfirmation') {
      setShowConfirmations(true);
      const pending = confirmationsQuery.data?.confirmations.find((unit) => unit.status !== 'confirmed' && unit.worth.tier !== 'low' && !unit.orphanedAt);
      if (pending) {
        const { kind, ref, item: name, itemKind } = pending.anchor;
        if (kind === 'class' && name && (itemKind === 'function' || itemKind === 'property')) {
          if (revealTarget({ kind: itemKind, owner: ref, name })) return;
        }
        const target = ontologyTarget(kind, ref);
        if (target && revealTarget(target)) return;
      }
      revealTarget({ kind: 'ontology' });
    } else if (item.domain === 'versionState') {
      versionHistoryTrigger.current?.click();
    } else if (item.issue) {
      navigateDiagnostic(item.issue);
    }
  };

  const handleGraphSelectionChange = useCallback((selection: GraphSelection | null) => {
    if (
      suppressNewRelationshipInspectorRef.current ||
      relationshipDialogRef.current?.isNew
    ) {
      setInspectorSelection(null);
      if (selection?.kind === 'relationship') {
        setActiveEntity({ kind: 'relationship', id: selection.value.id });
      }
      return;
    }
    if (standardDialogRef.current?.isNew || quietNewStandardRef.current) {
      quietNewStandardRef.current = false;
      setInspectorSelection(null);
      setActiveEntity(
        selection?.kind === 'standard' ? { kind: 'standard', name: selection.value.name } : null,
      );
      return;
    }
    if (individualDialogRef.current?.isNew || quietNewIndividualRef.current) {
      quietNewIndividualRef.current = false;
      setInspectorSelection(null);
      setActiveEntity(
        selection?.kind === 'individual'
          ? { kind: 'individual', name: selection.value.name }
          : null,
      );
      return;
    }
    setInspectorSelection(selection);
    if (selection?.kind === 'class') {
      setActiveEntity({ kind: 'class', name: selection.value.name });
      return;
    }
    if (selection?.kind === 'property') {
      setActiveEntity({
        kind: 'property',
        owner: selection.value.owner,
        name: selection.value.name,
      });
      return;
    }
    if (selection?.kind === 'ontology') {
      setActiveEntity({ kind: 'ontology' });
      return;
    }
    if (selection?.kind === 'relationship') {
      setActiveEntity({ kind: 'relationship', id: selection.value.id });
      return;
    }
    if (selection?.kind === 'function') {
      setActiveEntity({
        kind: 'function',
        owner: selection.value.owner,
        name: selection.value.name,
      });
      return;
    }
    if (selection?.kind === 'metric') {
      setActiveEntity({ kind: 'metric', name: selection.value.name });
      return;
    }
    if (selection?.kind === 'standard') {
      setActiveEntity({ kind: 'standard', name: selection.value.name });
      return;
    }
    if (selection?.kind === 'individual') {
      setActiveEntity({ kind: 'individual', name: selection.value.name });
      return;
    }
    setActiveEntity(null);
  }, []);

  /** 手动切换若干条口径的核验状态：待核验→确认，已核验→撤销。 */
  const handleToggleConfirmation = useCallback(
    (unitIds: string[], nextConfirmed: boolean) => {
      if (!selectedId) {
        return;
      }
      for (const unitId of unitIds) {
        toggleConfirmationMutation.mutate({ ontologyId: selectedId, unitId, confirmed: nextConfirmed });
      }
    },
    [selectedId, toggleConfirmationMutation],
  );

  const needsMigration = needsMetricMigration(model);
  const viewingHistory = historyVersion != null;

  /** 低优先级动作里，当前视图真正会渲染的那些（格式化只在源码视图出现）。 */
  const lowPriorityActions = useMemo<LowPriorityAction[]>(
    () =>
      LOW_PRIORITY_ACTIONS.filter(
        (action) => action !== 'format' || (mode === 'text' && textTab === 'ontology'),
      ),
    [mode, textTab],
  );

  /** 需要让位的动作：按收起顺序从前面取。 */
  const droppedLowPriorityActions = useMemo(() => {
    const activeDropOrder = LOW_PRIORITY_DROP_ORDER.filter((action) =>
      lowPriorityActions.includes(action),
    );
    return new Set(activeDropOrder.slice(0, lowPriorityDropped));
  }, [lowPriorityActions, lowPriorityDropped]);

  // 低优先级动作只在「真的放不下」时才收起：量出工具栏剩余空位，再按收起顺序让位。
  // 有空位就继续显示，因此不再用固定断点一刀切。
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;
    const actions = toolbarActionsRef.current;
    if (!toolbar || !actions) {
      return;
    }
    const measure = () => {
      if (!toolbar.clientWidth) {
        // 测试环境没有真实布局，保持全量渲染。
        setLowPriorityDropped(0);
        return;
      }
      const styles = getComputedStyle(toolbar);
      const padLeft = parseFloat(styles.paddingLeft) || 0;
      const padRight = parseFloat(styles.paddingRight) || 0;
      const toolbarLeft = toolbar.getBoundingClientRect().left;
      let leftWidth = 0;
      Array.from(toolbar.children).forEach((child) => {
        if (child === actions) {
          return;
        }
        const rect = child.getBoundingClientRect();
        if (rect.width > 0) {
          leftWidth = Math.max(leftWidth, rect.right - toolbarLeft - padLeft);
        }
      });
      const row = toolbarLowPriorityRef.current;
      // 必保项（版本下拉、保存按钮、应用按钮）不能靠 `actions.offsetWidth` 量：
      // 工具组带 `min-w-0`，空间不够时它自己被压窄、子项溢出并被外层裁掉，offsetWidth 会偏小，
      // 于是低估必保宽度、反而先把保存按钮挤出可视区。改为直接累加各必保子项的自然宽度，
      // 它们都是不收缩的，宽度在容器被压窄时依然准确。
      const essentialChildren = Array.from(actions.children).filter(
        (child): child is HTMLElement => child !== row,
      );
      const essentialWidth =
        essentialChildren.reduce((total, child) => total + child.offsetWidth, 0) +
        Math.max(0, essentialChildren.length - 1) * TOOLBAR_GAP;
      let slack = toolbar.clientWidth - padLeft - padRight - leftWidth - essentialWidth;
      if (leftWidth > 0) {
        slack -= TOOLBAR_GAP;
      }
      // 这里的 8px 偏差是刻意抵消的，`required <= slack` 与实际可用宽度等价，勿只改一边：
      // - `required` 按「每项 40px + 每个 8px 间距」计，多算了最后一个间距（+8px）；
      // - 上面的 `essentialWidth` 按 `(子项数 − 1)` 个间距计，少算了被低优先级行隔开的
      //   那一个间距（−8px）。
      let required = lowPriorityActions.length * (TOOLBAR_ICON_WIDTH + TOOLBAR_GAP);
      let dropped = 0;
      for (const action of LOW_PRIORITY_DROP_ORDER) {
        if (required <= slack) {
          break;
        }
        if (!lowPriorityActions.includes(action)) {
          continue;
        }
        required -= TOOLBAR_ICON_WIDTH + TOOLBAR_GAP;
        dropped += 1;
      }
      setLowPriorityDropped((current: number) => (current === dropped ? current : dropped));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    observer.observe(actions);
    return () => observer.disconnect();
  }, [lowPriorityActions, showOntologyWorkspace, hasUnsavedChanges]);

  useEffect(() => {
    // Keyboard editing matches the canvas tools: available on the master graph and
    // on the product layers.
    if (
      !showOntologyWorkspace ||
      (mode !== 'graph' && mode !== 'products') ||
      !editable ||
      viewingHistory ||
      needsMigration ||
      reuseMode ||
      domainCreating ||
      yamlError
    ) {
      return;
    }
    const isTyping = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) {
        return false;
      }
      return (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      );
    };
    const report = (error: unknown) => {
      showToast({
        status: 'error',
        message:
          error instanceof OntologyModelError
            ? error.message
            : localize('com_ui_ontology_copy_needs_entity'),
      });
    };
    const applyHistory = (undo: boolean) => {
      const from = undo ? undoStackRef.current : redoStackRef.current;
      const to = undo ? redoStackRef.current : undoStackRef.current;
      const previous = from.at(-1);
      if (!previous) return;
      try {
        const opposite: DraftHistoryEntry = { source: draftRef.current };
        if (previous.bindingChange) {
          const { before, after } = previous.bindingChange;
          const nextBinding = replayBindingDraftChange(activeBindingContent, undo ? after : before, undo ? before : after);
          if (nextBinding !== activeBindingContent) updateBindingDraft(nextBinding);
          opposite.bindingChange = previous.bindingChange;
        } else if (previous.deletedBindings) {
          const { removals, content } = previous.deletedBindings;
          const nextBinding = editOntologyBindings(activeBindingContent, removals, undo ? content : undefined);
          if (nextBinding !== activeBindingContent) {
            updateBindingDraft(nextBinding);
            opposite.deletedBindings = undo ? previous.deletedBindings : { removals, content: activeBindingContent };
          }
        }
        from.pop();
        to.push(opposite);
        applyingHistoryRef.current = true;
        changeDraft(previous.source);
        clearSelection();
      } catch (error) {
        showToast({ status: 'error', message: localizeOntologyMutationError(localize, error) });
      } finally {
        applyingHistoryRef.current = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = isTyping(event.target);
      const dialogOpen =
        classDialogOpen ||
        metricDialog ||
        standardDialog ||
        individualDialog ||
        relationshipDialog ||
        nameDialog ||
        confirmState ||
        pendingImportSource;
      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !typing &&
        !dialogOpen
      ) {
        const selection = inspectorSelection;
        if (
          !selection ||
          selection.kind === 'ontology' ||
          (selection.kind === 'class' && selection.value.external)
        ) {
          return;
        }
        event.preventDefault();
        const plan = planOntologyDeletion(draftRef.current, activeBindingContent, selection);
        if (plan.kind === 'blocked') {
          showToast({ status: 'error', message: localize(plan.messageKey) });
          return;
        }
        if (plan.kind === 'confirm') {
          setConfirmState({
            title: localize(plan.titleKey),
            description: <OntologyDeletionDescription plan={plan} localize={localize} />,
            confirmLabel: localize('com_ui_delete'),
            destructive: true,
            onConfirm: () => {
              try {
                const { nextOntology, nextBinding } = plan.apply();
                if (nextOntology !== draftRef.current) {
                  preserveViewportRef.current = true;
                }
                changeDraft(nextOntology, false, nextBinding);
                clearSelection();
              } catch (error) {
                showToast({
                  status: 'error',
                  message: error instanceof Error ? error.message : String(error),
                });
              }
            },
          });
          return;
        }
        const copy = deleteConfirmCopy(selection, localize);
        setConfirmState({
          title: copy.title,
          description: copy.description,
          confirmLabel: localize('com_ui_delete'),
          destructive: true,
          onConfirm: () => {
            try {
              const next = deleteSelectedEntity(draftRef.current, selection);
              if (next == null) {
                return;
              }
              if (next !== draftRef.current) {
                preserveViewportRef.current = true;
              }
              changeDraft(
                next,
                selection.kind === 'class' ||
                  (selection.kind === 'relationship' && selection.value.kind === 'relationship'),
              );
              clearSelection();
            } catch (error) {
              showToast({
                status: 'error',
                message: error instanceof Error ? error.message : String(error),
              });
            }
          },
        });
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || typing) {
        return;
      }
      if (dialogOpen) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        applyHistory(!event.shiftKey);
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        applyHistory(false);
        return;
      }
      const selection = inspectorSelection;
      if (key === 'c' || key === 'x') {
        if (selection?.kind !== 'class' && selection?.kind !== 'relationship') {
          if (selection) {
            event.preventDefault();
            showToast({
              status: 'error',
              message: localize('com_ui_ontology_copy_needs_entity'),
            });
          }
          return;
        }
        if (selection.kind === 'class' && selection.value.external) {
          event.preventDefault();
          showToast({
            status: 'error',
            message: localize('com_ui_ontology_copy_external'),
          });
          return;
        }
        event.preventDefault();
        try {
          if (key === 'c') {
            editClipboardRef.current =
              selection.kind === 'class'
                ? copyOntologyClass(draftRef.current, selection.value.name)
                : copyOntologyRelationship(selection.value);
            return;
          }
          const cut =
            selection.kind === 'class'
              ? cutOntologyClass(draftRef.current, selection.value.name)
              : cutOntologyRelationship(draftRef.current, selection.value);
          changeDraft(cut.source, selection.kind === 'class' || selection.value.kind === 'relationship');
          editClipboardRef.current = cut.clipboard;
          clearSelection();
        } catch (error) {
          report(error);
        }
        return;
      }
      if (key !== 'v') {
        return;
      }
      event.preventDefault();
      const clipboard = editClipboardRef.current;
      if (!clipboard) {
        showToast({ status: 'error', message: localize('com_ui_ontology_clipboard_empty') });
        return;
      }
      try {
        const pasted = pasteOntologyClipboard(draftRef.current, clipboard);
        changeDraft(pasted.source);
        focusTarget(pasted.target, pasted.source);
      } catch (error) {
        report(error);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeBindingContent,
    changeDraft,
    classDialogOpen,
    clearSelection,
    confirmState,
    editable,
    focusTarget,
    inspectorSelection,
    localize,
    updateBindingDraft,
    metricDialog,
    mode,
    relationshipDialog,
    nameDialog,
    needsMigration,
    pendingImportSource,
    reuseMode,
    showOntologyWorkspace,
    showToast,
    standardDialog,
    individualDialog,
    viewingHistory,
    yamlError,
  ]);
  const canvasDisabled =
    !editable || viewingHistory || Boolean(yamlError) || needsMigration;
  /** Pan, zoom and fit only touch the viewport, so they stay live in history mode. */
  const canvasViewDisabled = !editable || Boolean(yamlError) || needsMigration;
  // The product layers are filtered views of the same master model, so they get
  // the exact same editing capability as the full graph.
  const canvasToolsEnabled = mode === 'graph' || mode === 'products';
  const graphDisabled = canvasDisabled || !canvasToolsEnabled;

  // The inline add actions are reset once the canvas tools are unavailable, and
  // Escape or a click outside dismisses them while they are expanded.
  useEffect(() => {
    if (!canvasToolsEnabled) {
      setAddPanelOpen(false);
    }
  }, [canvasToolsEnabled]);

  useEffect(() => {
    if (!addPanelOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (addPanelRef.current?.contains(target) || addToggleRef.current?.contains(target)) {
        return;
      }
      setAddPanelOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAddPanelOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [addPanelOpen]);

  const currentVersionLabel = contentReady && versionHead?.yamlVersion && !workingCopyHasChanges
    ? localize('com_ui_ontology_version_current_saved', { version: versionHead.yamlVersion })
    : localize('com_ui_ontology_version_current');
  const selectedVersionLabel = model.metadata.version || localize('com_ui_ontology_version_unspecified');
  // View layers are filtered slices of the same master model, so the selection
  // inspector is available wherever the editable canvas is.
  const inspectorOpen = Boolean(
    canvasToolsEnabled &&
      inspectorSelection &&
      !model.error &&
      !reuseMode &&
      !domainCreating &&
      standardDialog == null &&
      individualDialog == null &&
      relationshipDialog == null &&
      !classDialogOpen,
  );

  useEffect(() => {
    const release = () => {
      if (relationshipDialogRef.current == null) {
        suppressNewRelationshipInspectorRef.current = false;
      }
    };
    window.addEventListener('pointerdown', release, true);
    return () => window.removeEventListener('pointerdown', release, true);
  }, []);
  const prevLayoutOpen = useRef<string | null>(null);
  const {
    width: sidebarWidth,
    resizing: sidebarResizing,
    startResize: startSidebarResize,
    handleKeyDown: handleSidebarResizeKeyDown,
  } = useResizableWidth({
    initial: 288,
    min: SIDEBAR_MIN_WIDTH,
    max: SIDEBAR_MAX_WIDTH,
    handleEdge: 'right',
    storageKey: 'ontology_sidebar_width',
    // 宽度跟着鼠标一路收窄，松手停在收起区才落成轨道；拉出时同样跟着鼠标展开。
    collapse: {
      threshold: SIDEBAR_MIN_WIDTH,
      collapsedWidth: SIDEBAR_COLLAPSED_WIDTH,
      collapsed: sidebarCollapsed,
      onCollapsedChange: setNavCollapsed,
    },
  });

  /**
   * 离开「视图模式」时统一复位：复用、选中与图层状态。
   * 原先在 toggleViewCreation / showAllViewsFromSidebar / switchMode 各写一份，
   * 差异（目标图层）通过参数显式化，避免后续只在某处补字段。
   */
  const resetViewState = useCallback((graphLayer: OntologyGraphLayer = 'full') => {
    setReuseMode(false);
    setReuseSnapshot({ entities: [], relationCount: 0 });
    graphControls.current?.clearReuseSelection();
    setActiveProductId(null);
    setActiveEntity(null);
    setInspectorSelection(null);
    graphControls.current?.selectEntity(null);
    setMetricLayer(false);
    setGraphLayer(graphLayer);
    setActiveDomain(null);
  }, []);

  const toggleViewCreation = useCallback(() => {
    if (!editable || canvasDisabled) {
      return;
    }
    if (reuseMode) {
      finishProductSelection();
      return;
    }
    resetViewState(products.length > 0 ? 'overview' : 'full');
    setMode('products');
    setReuseMode(true);
  }, [canvasDisabled, editable, finishProductSelection, products.length, resetViewState, reuseMode]);

  const cancelViewCreation = useCallback(() => {
    setReuseMode(false);
    setReuseSnapshot({ entities: [], relationCount: 0 });
    graphControls.current?.clearReuseSelection();
  }, []);

  const openViewFromSidebar = useCallback(
    (viewId: string) => {
      if (!editable) {
        return;
      }
      setMode('products');
      openProductLayer(viewId);
    },
    [editable, openProductLayer],
  );

  const showAllViewsFromSidebar = useCallback(() => {
    if (!editable) {
      return;
    }
    setMode('products');
    resetViewState(products.length > 0 ? 'overview' : 'full');
    requestAnimationFrame(() => graphControls.current?.fitGraph());
  }, [editable, products.length, resetViewState]);

  /**
   * 唯一的模式切换入口：图谱 ↔ 源码。
   * 原由顶部模式 toggle 承载；toggle 移除后集中到这里，离开视图模式时照旧清理复用/选中状态。
   */
  const switchMode = useCallback(
    (next: EditorMode) => {
      if (next === mode) {
        return;
      }
      if (mode === 'products') {
        resetViewState('full');
      }
      setMode(next);
    },
    [mode, resetViewState],
  );

  /** Collapse / expand the overview view boxes into single entities. */
  const toggleBlackBox = useCallback(() => {
    setBlackBox((current) => !current);
  }, []);

  /** Collapse / expand the domain overview boxes into single entities. */
  const toggleDomainBlackBox = useCallback(() => {
    setDomainBlackBox((current) => !current);
  }, []);

  /** Switch the canvas to the all-domains overview layer. */
  const showAllDomainsFromSidebar = useCallback(() => {
    cancelDomainCreation();
    setMode('graph');
    setGraphLayer('domainOverview');
    setActiveDomain(null);
    setActiveProductId(null);
    setMetricLayer(false);
    setActiveEntity(null);
    setInspectorSelection(null);
    graphControls.current?.selectEntity(null);
    requestAnimationFrame(() => graphControls.current?.fitGraph());
  }, []);

  /** Switch the canvas to a single-domain (flat) layer. */
  const openDomainFromSidebar = useCallback(
    (name: string) => {
      cancelDomainCreation();
      setMode('graph');
      setGraphLayer('domain');
      setActiveDomain(name);
      setActiveProductId(null);
      setMetricLayer(false);
      setActiveEntity(null);
      setInspectorSelection(null);
      graphControls.current?.selectEntity(null);
      requestAnimationFrame(() => graphControls.current?.fitGraph());
    },
    [cancelDomainCreation],
  );

  /**
   * Start assembling a new domain from entities picked on the canvas, or finish
   * the current pick. Domains live in the ontology YAML labels, so confirming
   * only writes `labels` on the picked classes.
   */
  const toggleDomainCreation = useCallback(() => {
    if (!editable || canvasDisabled) {
      return;
    }
    if (domainCreating) {
      if (reuseSnapshot.entities.length === 0) {
        cancelDomainCreation();
        return;
      }
      setDomainDialogOpen(true);
      return;
    }
    resetViewState('full');
    setMode('graph');
    setReuseSnapshot({ entities: [], relationCount: 0 });
    graphControls.current?.clearReuseSelection();
    setDomainCreating(true);
  }, [
    cancelDomainCreation,
    canvasDisabled,
    domainCreating,
    editable,
    resetViewState,
    reuseSnapshot.entities.length,
  ]);

  /** Write the new domain into the labels of every picked class. */
  const handleDomainCreated = useCallback(
    (name: string) => {
      try {
        changeDraft(addOntologyLabelToClasses(draftRef.current, reuseSnapshot.entities, name));
      } catch (error) {
        showToast({
          status: 'error',
          message: localizeOntologyMutationError(localize, error),
        });
        return;
      }
      setDomainCreating(false);
      setReuseSnapshot({ entities: [], relationCount: 0 });
      graphControls.current?.clearReuseSelection();
      setGraphLayer('domainOverview');
      setActiveDomain(null);
      setActiveProductId(null);
      setMetricLayer(false);
      showToast({
        status: 'success',
        message: localize('com_ui_ontology_domain_created', { name }),
      });
    },
    [changeDraft, localize, reuseSnapshot.entities, showToast],
  );

  useEffect(() => {
    if (mode !== 'graph' && mode !== 'products') {
      return;
    }
    const layoutKey = sidebarCollapsed ? '1' : '0';
    if (prevLayoutOpen.current === null) {
      prevLayoutOpen.current = layoutKey;
      return;
    }
    if (prevLayoutOpen.current === layoutKey) {
      return;
    }
    prevLayoutOpen.current = layoutKey;
    const timer = window.setTimeout(() => {
      if (preserveViewportRef.current) {
        preserveViewportRef.current = false;
        return;
      }
      graphControls.current?.fitGraph();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [mode, sidebarCollapsed]);

  const pageTabListLabel = localize('com_ui_ontology_tab_ontology');

  /**
   * 侧栏角落的两个外链图标（GitHub + 官网）。
   * 展开时它们与「收起」按钮同排，折叠时竖排贴在侧栏最底部。
   */
  const cornerIconLinks = (
    <>
      <FloatingTip
        side={sidebarCollapsed ? 'right' : 'top'}
        label={localize('com_ui_view_on_github')}
        description={GITHUB_HOST}
      >
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noreferrer"
          aria-label={localize('com_ui_view_on_github')}
          className="flex items-center rounded-md p-0.5 text-text-tertiary transition-colors duration-200 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Github className="size-3.5" aria-hidden="true" />
        </a>
      </FloatingTip>
      <FloatingTip
        side={sidebarCollapsed ? 'right' : 'top'}
        label={localize('com_ui_open_official_site')}
        description={OFFICIAL_SITE_HOST}
      >
        <a
          href={OFFICIAL_SITE_URL}
          target="_blank"
          rel="noreferrer"
          aria-label={localize('com_ui_open_official_site')}
          className="flex items-center rounded-md p-0.5 text-text-tertiary transition-colors duration-200 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Globe className="size-3.5" aria-hidden="true" />
        </a>
      </FloatingTip>
    </>
  );

  /** 折叠态侧栏底部的图标列。 */
  const collapsedCornerLinks = (
    <div className="flex shrink-0 flex-col items-center gap-1 border-t border-border-light px-1.5 py-2">
      {cornerIconLinks}
    </div>
  );

  const pageTabButtons = (
    <div
      className={cn(
        'flex shrink-0 gap-1 border-t border-border-light',
        sidebarCollapsed ? 'flex-col items-center px-1.5 py-2' : 'flex-col gap-1.5 p-2',
      )}
    >
      {import.meta.env.ONTORAISON_VERSION && (
        <PlatformUpdateNotice currentVersion={import.meta.env.ONTORAISON_VERSION} collapsed={sidebarCollapsed} />
      )}
      <div
        className={cn(
          sidebarCollapsed
            ? 'flex flex-col items-center gap-1'
            : 'flex rounded-lg bg-surface-secondary p-0.5',
        )}
        role="tablist"
        aria-label={pageTabListLabel}
      >
        {PAGE_TABS.filter((tab) => hasDatasources || tab.id === 'ontology').map((tab) => {
          const active = pageTab === tab.id;
          const label = localize(tab.labelKey);
          return (
            <button
              key={tab.id}
              id={`${pageTabId}-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                if (tab.id !== 'ontology') {
                  onPageTabChange?.(tab.id);
                  return;
                }
                // 「本体」按钮身兼两职：未激活时切回本体页；收起态下再点一次，
                // 就在 图谱 ↔ 源码 之间切换（源码入口不再单独占一个按钮）。
                if (pageTab !== 'ontology') {
                  switchMode('graph');
                  onPageTabChange?.('ontology');
                  return;
                }
                if (sidebarCollapsed && editable) {
                  switchMode(mode === 'text' ? 'graph' : 'text');
                }
              }}
              className={cn(
                sidebarCollapsed
                  ? SIDE_ICON_BUTTON
                  : 'flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                active
                  ? sidebarCollapsed
                    ? 'bg-surface-active-alt text-text-primary'
                    : 'bg-surface-primary text-text-primary shadow-sm'
                  : 'text-text-secondary hover:text-text-primary',
              )}
              aria-label={label}
              title={label}
            >
              <tab.icon className="size-3.5 shrink-0" aria-hidden="true" />
              {sidebarCollapsed ? null : <span className="truncate">{label}</span>}
            </button>
          );
        })}
      </div>
      {sidebarCollapsed ? (
        <button
          type="button"
          onClick={() => setNavCollapsed((current) => !current)}
          className={SIDE_ICON_BUTTON}
          aria-label={localize('com_ui_expand')}
          aria-expanded={false}
          title={localize('com_ui_expand')}
        >
          <PanelLeftOpen className="size-4" aria-hidden="true" />
        </button>
      ) : (
        // 「收起」在最左，外链图标靠右。
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setNavCollapsed((current) => !current)}
            className={cn(SIDE_ICON_BUTTON, 'flex-1 justify-start gap-2 px-2.5')}
            aria-label={localize('com_ui_collapse')}
            aria-expanded
            title={localize('com_ui_collapse')}
          >
            <PanelLeftClose className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate text-sm">{localize('com_ui_collapse')}</span>
          </button>
          <div className="flex shrink-0 items-center gap-1">{cornerIconLinks}</div>
        </div>
      )}
    </div>
  );

  /**
   * 低优先级工具栏动作。这些按钮不进固定断点，而是由工具栏真实剩余宽度
   * （见上面的 `useLayoutEffect`）决定展示几个，有空位就继续显示。
   */
  const renderToolbarAction = (action: LowPriorityAction): ReactNode => {
    switch (action) {
      case 'import':
        return (
          <div key={action} className="group relative shrink-0">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              disabled={!editable || viewingHistory || importBusy}
              className={cn(ICON_BUTTON, 'peer')}
              aria-label={localize('com_ui_ontology_import')}
            >
              {importBusy ? (
                <Spinner className="size-4" />
              ) : (
                <Upload className="size-4" aria-hidden="true" />
              )}
            </button>
            <span aria-hidden="true" className={FILE_ACTION_TOOLTIP}>
              {localize('com_ui_ontology_import')}
            </span>
          </div>
        );
      case 'export':
        return (
          <div key={action} className="group relative shrink-0">
            <button
              type="button"
              onClick={exportDraft}
              disabled={
                !editable ||
                viewingHistory ||
                Boolean(yamlError) ||
                Boolean(bindingParseError) ||
                bindingsQuery.data == null ||
                draft.length === 0
              }
              className={cn(ICON_BUTTON, 'peer')}
              aria-label={localize('com_ui_ontology_export')}
            >
              <Download className="size-4" aria-hidden="true" />
            </button>
            <span aria-hidden="true" className={FILE_ACTION_TOOLTIP}>
              {localize('com_ui_ontology_export')}
            </span>
          </div>
        );
      case 'format':
        return (
          <div key={action} className="group relative shrink-0">
            <button
              type="button"
              className={cn(ICON_BUTTON, 'peer')}
              disabled={!editable || viewingHistory || Boolean(yamlError) || !draft.trim()}
              onClick={() => {
                try {
                  const formatted = formatOntologyYaml(draft);
                  if (formatted !== draft) changeDraft(formatted);
                } catch (error) {
                  showToast({
                    status: 'error',
                    message: localizeOntologyMutationError(localize, error),
                  });
                }
              }}
              aria-label={localize('com_ui_ontology_format_yaml')}
            >
              <AlignLeft className="size-4" aria-hidden="true" />
            </button>
            <span aria-hidden="true" className={FILE_ACTION_TOOLTIP}>
              {localize('com_ui_ontology_format_yaml')}
            </span>
          </div>
        );
      case 'validate':
        return (
          <div key={action} className="group relative shrink-0">
            <button
              type="button"
              onClick={validateDraft}
              disabled={!editable}
              className={cn(ICON_BUTTON, 'peer')}
              aria-label={localize('com_ui_ontology_validate')}
            >
              <ShieldCheck className="size-4" aria-hidden="true" />
            </button>
            <span aria-hidden="true" className={FILE_ACTION_TOOLTIP}>
              {localize('com_ui_ontology_validate')}
            </span>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-1 overflow-x-auto overflow-y-hidden">
      <PendingFormContext.Provider value={forms.register}>
      <aside
        // 宽度始终由 hook 持有：拖动时跟手、收起/展开时平滑过渡，不靠 class 跳变。
        style={{ width: sidebarWidth }}
        className={cn(
          'sticky left-0 z-20 flex h-full shrink-0 flex-col overflow-hidden border-r border-border-light bg-presentation',
          // 跟手拖动时不要过渡；松手定态与按钮切换都交给过渡平滑。
          sidebarResizing ? 'transition-none' : 'transition-[width] duration-200',
        )}
      >
        {sidebarCollapsed ? (
          // 固定 48px：收起动画期间轨道内容不跟着乱跑，只是右侧被裁掉。
          <div className="flex min-h-0 w-12 flex-1 shrink-0 flex-col">
            <div className="flex shrink-0 items-center justify-center p-3">
              <FloatingTip
                side="right"
                label={localize('com_ui_view_on_github')}
                description={GITHUB_HOST}
              >
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={localize('com_ui_view_on_github')}
                  className="flex items-center rounded-md transition-opacity duration-200 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <img src={logoUrl} alt="" draggable={false} className="h-7 w-auto select-none" />
                </a>
              </FloatingTip>
            </div>
            <div className="min-h-0 flex-1" />
            {pageTabButtons}
            {collapsedCornerLinks}
          </div>
        ) : (
          <>
            <EntitySidebar
              key={selectedId ?? 'no-ontology'}
              ontologies={sidebarOntologies}
              ontologiesLoading={listQuery.isLoading}
              selectedId={selectedId}
              onSelectOntology={selectOntology}
              onCreateOntology={openCreateOntologyDialog}
              onRenameOntology={openRenameOntologyDialog}
              onDeleteOntology={deleteOntologyDocument}
              query={query}
              onQueryChange={setQuery}
              model={model}
              groups={groups}
              counts={counts}
              selected={activeEntity}
              onSelect={selectEntity}
              canRename={
                Boolean(selectedId) &&
                historyVersion == null &&
                savedRevision >= 1 &&
                draft.trim().length > 0 &&
                !yamlError &&
                !updateMutation.isLoading
              }
              canDelete={
                Boolean(selectedId) && historyVersion == null && !deleteMutation.isLoading
              }
              views={products}
              activeViewId={mode === 'products' ? activeProductId : null}
              viewsDisabled={canvasDisabled}
              viewCreating={mode === 'products' && reuseMode}
              viewSelectionCount={reuseSnapshot.entities.length}
              allViewsActive={
                mode === 'products' && !reuseMode && activeProductId == null
              }
              onCreateView={toggleViewCreation}
              onFinishViewCreation={toggleViewCreation}
              onCancelViewCreation={cancelViewCreation}
              onShowAllViews={showAllViewsFromSidebar}
              onSelectView={openViewFromSidebar}
              onDeleteView={dissolveProductGroup}
              blackBoxActive={blackBox}
              onToggleBlackBox={toggleBlackBox}
              domains={domains}
              activeDomain={mode === 'graph' ? activeDomain : null}
              allDomainsActive={allDomainsActive}
              domainBlackBoxActive={domainBlackBox}
              onSelectDomain={openDomainFromSidebar}
              onShowAllDomains={showAllDomainsFromSidebar}
              onToggleDomainBlackBox={toggleDomainBlackBox}
              domainCreating={domainCreating}
              domainSelectionCount={reuseSnapshot.entities.length}
              domainsDisabled={canvasDisabled}
              onCreateDomain={toggleDomainCreation}
              onFinishDomainCreation={toggleDomainCreation}
              onCancelDomainCreation={cancelDomainCreation}
              diagnostics={diagnosticsSession.index}
            />
            {pageTabButtons}
          </>
        )}
      </aside>

      {/* 收起态仍保留拖拽把手，向右拖一下即可展开。 */}
      <PanelResizer
        resizing={sidebarResizing}
        width={sidebarWidth}
        min={SIDEBAR_COLLAPSED_WIDTH}
        max={SIDEBAR_MAX_WIDTH}
        onPointerDown={startSidebarResize}
        onKeyDown={handleSidebarResizeKeyDown}
        label={localize('com_ui_resize_panel')}
      />

      {/* 主区最小宽度只保「工具栏必保项放得下」的一条底线：左侧两个画布工具 + 版本下拉 +
          保存按钮 ≈ 296px，留些余量取 320px。再宽由工具栏按真实剩余宽度自己增减低优先级按钮。
          之前钉死在 480px，窄预览下主区被撑到 480、右对齐的保存按钮会被顶出可视区。 */}
      <div
        className="flex min-h-0 min-w-[320px] flex-1 flex-col overflow-hidden bg-presentation"
        role={hasDatasources ? 'tabpanel' : undefined}
        aria-labelledby={hasDatasources ? `${pageTabId}-${pageTab}` : undefined}
      >
        {!showOntologyWorkspace && pageTab === 'analyses' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
            <AnalysisList ontologyId={selectedId} active={pageTab === 'analyses'} />
          </div>
        ) : null}
        {!showOntologyWorkspace && pageTab !== 'analyses' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">{datasourcesPanel}</div>
        ) : null}

        {showOntologyWorkspace ? (
          <div
            ref={toolbarRef}
            className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border-light px-3"
          >
            <input
              ref={importInputRef}
              type="file"
              accept=".zip,.yaml,.yml,application/zip,text/yaml,application/x-yaml"
              className="hidden"
              onChange={(event) => void handleImportFile(event.target.files?.[0])}
            />

            {/* 源码视图下，返回图谱的入口就放在原先 toggle 的位置（工具栏最左）。 */}
            {mode === 'text' ? (
              <button type="button" onClick={() => switchMode('graph')} className={TOOL_BUTTON}>
                <Network className="size-4 shrink-0" aria-hidden="true" />
                {localize('com_ui_ontology_back_to_graph')}
              </button>
            ) : null}

            {canvasToolsEnabled && editable ? (
              <div className="flex shrink-0 items-center gap-1">
                <div className="group relative shrink-0">
                  <button
                    type="button"
                    aria-pressed={metricLayer !== false}
                    onClick={() => setMetricLayer((current) => (current ? false : 'related'))}
                    disabled={graphDisabled}
                    className={cn(
                      ICON_BUTTON,
                      'peer',
                      metricLayer !== false && 'bg-surface-secondary text-text-primary',
                    )}
                    aria-label={localize(
                      metricLayer !== false
                        ? 'com_ui_ontology_layer_metrics_hide'
                        : 'com_ui_ontology_layer_metrics_show',
                    )}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                  </button>
                  <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                    {localize(
                      metricLayer !== false
                        ? 'com_ui_ontology_layer_metrics_hide'
                        : 'com_ui_ontology_layer_metrics_show',
                    )}
                  </span>
                </div>
                <div className="group relative shrink-0">
                  <button
                    type="button"
                    aria-pressed={showConfirmations}
                    onClick={() => setShowConfirmations((current) => !current)}
                    disabled={graphDisabled}
                    className={cn(
                      ICON_BUTTON,
                      'peer',
                      showConfirmations && 'bg-surface-secondary text-text-primary',
                    )}
                    aria-label={localize(
                      showConfirmations
                        ? 'com_ui_ontology_confirmation_toggle_hide'
                        : 'com_ui_ontology_confirmation_toggle_show',
                    )}
                  >
                    <ListChecks className="size-4" aria-hidden="true" />
                  </button>
                  <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                    {localize(
                      showConfirmations
                        ? 'com_ui_ontology_confirmation_toggle_hide'
                        : 'com_ui_ontology_confirmation_toggle_show',
                    )}
                  </span>
                </div>
                <div ref={addToggleRef} className="group relative shrink-0">
                  <button
                    type="button"
                    aria-expanded={addPanelOpen}
                    onClick={() => setAddPanelOpen((current) => !current)}
                    disabled={graphDisabled}
                    className={cn(
                      ICON_BUTTON,
                      'peer',
                      addPanelOpen && 'bg-surface-secondary text-text-primary',
                    )}
                    aria-label={localize('com_ui_ontology_canvas_add')}
                  >
                    <CirclePlus className="size-4" aria-hidden="true" />
                  </button>
                  {!addPanelOpen && (
                    <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                      {localize('com_ui_ontology_canvas_add')}
                    </span>
                  )}
                </div>
                {addPanelOpen && (
                  // 展开后与 + 同处工具栏一行，向右接续展示，与其它工具统一为「图标 + 浮窗说明」。
                  <div
                    ref={addPanelRef}
                    role="group"
                    aria-label={localize('com_ui_ontology_canvas_add')}
                    className="flex shrink-0 items-center gap-1"
                  >
                    <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border-light" />
                    <div className="group relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAddPanelOpen(false);
                          openClassDialog();
                        }}
                        disabled={graphDisabled}
                        className={cn(ICON_BUTTON, 'peer')}
                        aria-label={localize('com_ui_ontology_add_class')}
                      >
                        <span className={DOT_CLASS} aria-hidden="true" />
                      </button>
                      <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                        {localize('com_ui_ontology_add_class')}
                      </span>
                    </div>
                    <div className="group relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAddPanelOpen(false);
                          createTopLevelTerm('metric');
                        }}
                        disabled={graphDisabled}
                        className={cn(ICON_BUTTON, 'peer')}
                        aria-label={localize('com_ui_ontology_add_metric')}
                      >
                        <span className={ADD_METRIC_ELLIPSE} aria-hidden="true" />
                      </button>
                      <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                        {localize('com_ui_ontology_add_metric')}
                      </span>
                    </div>
                    <div className="group relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAddPanelOpen(false);
                          createTopLevelTerm('standard');
                        }}
                        disabled={graphDisabled}
                        className={cn(ICON_BUTTON, 'peer')}
                        aria-label={localize('com_ui_ontology_add_standard')}
                      >
                        <span className={DOT_STANDARD} aria-hidden="true" />
                      </button>
                      <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                        {localize('com_ui_ontology_add_standard')}
                      </span>
                    </div>
                    <div className="group relative shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setAddPanelOpen(false);
                          createTopLevelTerm('individual');
                        }}
                        disabled={graphDisabled}
                        className={cn(ICON_BUTTON, 'peer')}
                        aria-label={localize('com_ui_ontology_add_individual')}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-sm border border-[#5E8A6E] bg-[#E4EFE8]"
                          aria-hidden="true"
                        />
                      </button>
                      <span aria-hidden="true" className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-0')}>
                        {localize('com_ui_ontology_add_individual')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {/* 窄窗口下优先保住：左侧前两个画布工具、版本下拉、保存按钮。
                其余动作（导入/导出/格式化/校验）由 `lowPriorityActions`
                按真实剩余宽度决定展示几个——有空位就显示，真的放不下才收起。 */}
            <div ref={toolbarActionsRef} className="ml-auto flex min-w-0 items-center gap-2">
              <VersionHistory
                triggerRef={versionHistoryTrigger}
                key={selectedId}
                versions={versionsQuery.data?.versions ?? []}
                activeVersion={versionHead?.versionNumber ?? null}
                currentLabel={currentVersionLabel}
                selectedLabel={selectedVersionLabel}
                selectedVersion={historyVersion}
                disabled={!selectedId}
                onOpen={() => void versionsQuery.refetch()}
                onSelect={selectVersion}
                onCompare={(version, against) => setDiffPair({ version, against })}
              />
              <button
                type="button"
                onClick={() => setHealthOpen(true)}
                aria-label={localize('com_ui_ontology_health_action')}
                className="flex h-10 shrink-0 items-center rounded-lg border border-border-light bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-primary disabled:opacity-50"
                disabled={!selectedId}
              >
                {localize('com_ui_ontology_health_action')}
              </button>
              <div ref={toolbarLowPriorityRef} className="flex items-center gap-2">
                {lowPriorityActions
                  .filter((action) => !droppedLowPriorityActions.has(action))
                  .map((action) => renderToolbarAction(action))}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span
                  role="status"
                  aria-atomic="true"
                  className={hasUnsavedChanges
                    ? 'mr-1 flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-800 dark:text-amber-300'
                    : 'sr-only'}
                >
                  {hasUnsavedChanges && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
                  {hasUnsavedChanges
                    ? localize(publishBusy ? 'com_ui_ontology_saving' : 'com_ui_ontology_unsaved')
                    : !viewingHistory && contentReady ? localize('com_ui_ontology_saved_state') : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void saveVersion()}
                  disabled={!canPublish}
                  aria-describedby={shownPublishReasonKey != null ? publishReasonId : undefined}
                  title={localize(shownPublishReasonKey ?? 'com_ui_ontology_publish_hint')}
                  className="flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-morandi-blue-500 px-3.5 text-sm text-primary-foreground transition-opacity duration-200 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-morandi-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {updateMutation.isLoading || publishMutation.isLoading ? (
                    <Spinner className="size-4" />
                  ) : (
                    <Save className="size-4" aria-hidden="true" />
                  )}
                  <span className="max-[800px]:sr-only">{saveActionLabel}</span>
                </button>
                {shownPublishReasonKey != null ? (
                  // 保存按钮禁用原因只读给辅助技术，不再占用工具栏可视位置。
                  <span id={publishReasonId} className="sr-only">
                    {localize(shownPublishReasonKey)}
                  </span>
                ) : null}
              </div>
              {showApply ? (
                <button
                  type="button"
                  onClick={applyOntology}
                  disabled={
                    !editable ||
                    historyVersion != null ||
                    Boolean(yamlError) ||
                    draft.length === 0 ||
                    applyMutation.isLoading ||
                    instantiateBusy
                  }
                  className={TOOL_BUTTON}
                  title={
                    instantiateBusy && instantiateLabel
                      ? instantiateLabel
                      : localize('com_ui_ontology_apply_hint')
                  }
                >
                  {applyMutation.isLoading || instantiateBusy ? (
                    <Spinner className="size-4" />
                  ) : null}
                  {localize('com_ui_ontology_apply')}
                </button>
              ) : null}
              {showApply && instantiateLabel ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="self-center text-xs text-text-secondary"
                >
                  {instantiateLabel}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {showOntologyWorkspace &&
          editable &&
          (domainCreating || (mode === 'products' && reuseMode)) && (
          <div className="flex min-h-10 shrink-0 items-center gap-2 border-b border-border-light bg-surface-primary px-3 text-xs text-text-secondary">
            <span className="min-w-0 flex-1 truncate">
              {domainCreating
                ? localize('com_ui_ontology_domain_select_hint')
                : products.length > 0
                  ? localize('com_ui_ontology_product_select_on_overview')
                  : localize('com_ui_ontology_product_create_hint')}
            </span>
            {reuseSnapshot.entities.length > 0 && (
              <span className="shrink-0 tabular-nums text-text-primary">
                {localize('com_ui_ontology_studio_reuse_count', {
                  nodes: reuseSnapshot.entities.length,
                  relations: reuseSnapshot.relationCount,
                })}
              </span>
            )}
          </div>
        )}

        {showOntologyWorkspace && (
          <FirstVisitHint ontologyId={selectedId} />
        )}

        {showOntologyWorkspace && needsMigration && (
          <div className="flex shrink-0 items-start gap-2 border-b border-morandi-amber-400/40 bg-morandi-amber-50 px-3 py-2 text-xs text-morandi-amber-900 dark:bg-morandi-amber-700/40 dark:text-morandi-amber-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 leading-5">
              {localize('com_ui_ontology_legacy_banner', {
                classes: model.legacyMetrics.classMetrics,
                standards: model.legacyMetrics.embeddedStandards,
              })}
            </p>
            <button
              type="button"
              onClick={migrateMetrics}
              className="shrink-0 rounded-md bg-morandi-amber-500 px-2.5 py-1 font-medium text-white hover:opacity-90"
            >
              {localize('com_ui_ontology_legacy_migrate')}
            </button>
          </div>
        )}

        {showOntologyWorkspace && bindingPromptId != null && bindingPromptId === selectedId && (
          <div className="flex shrink-0 items-start gap-2 border-b border-morandi-amber-400/40 bg-morandi-amber-50 px-3 py-2 text-xs text-morandi-amber-900 dark:bg-morandi-amber-700/40 dark:text-morandi-amber-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1 leading-5">
              <p className="font-medium">{localize('com_ui_ontology_binding_missing')}</p>
              <p>{localize('com_ui_ontology_binding_missing_hint')}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setTextTab('binding');
              }}
              className="shrink-0 rounded-md bg-morandi-amber-500 px-2.5 py-1 font-medium text-white hover:opacity-90"
            >
              {localize('com_ui_ontology_binding_missing_action')}
            </button>
            <button
              type="button"
              onClick={() => setBindingPromptId(null)}
              className="rounded p-1 hover:bg-surface-hover"
              aria-label={localize('com_ui_close')}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {showOntologyWorkspace && diagnosticsSession.bannerVisible && diagnosticsSession.issues.length > 0 && (
          <div className="bg-surface-destructive/10 flex shrink-0 items-start gap-2 border-b border-border-destructive px-3 py-2 text-xs text-text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <DiagnosticsSummary
                issues={diagnosticsSession.issues}
                canNavigate={(issue) => Boolean(
                  (issue.diagnostic?.line && issue.diagnostic.column) || issue.ownerClass ||
                  (issue.targetName && ['class', 'relationship', 'metric', 'standard', 'individual'].includes(issue.targetKind)),
                )}
                onNavigate={navigateDiagnostic}
              />
            </div>
            <button
              type="button"
              onClick={() => setDiagnosticsSession((current) => dismissDiagnosticsBanner(current))}
              className="rounded p-1 hover:bg-surface-hover"
              aria-label={localize('com_ui_close')}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {mode === 'text' && textTab === 'binding' && bindingParseError && bindingEditor && (
          <section className="shrink-0 border-b border-border-destructive px-3 py-2 text-sm">
            <DiagnosticList issues={pairPrecheck(draft, bindingEditor.draft).errors
              .filter((issue) => issue.code === 'PARSE' && issue.located.targetKind === 'binding')
              .map((issue) => issue.located)} />
          </section>
        )}
        {!bindingParseError && bindingFeedback && bindingFeedback.ontologyId === selectedId && bindingFeedback.source === draft &&
          bindingFeedback.binding === activeBindingContent && (
          <section className="shrink-0 border-b border-border-destructive px-3 py-2 text-sm">
            <DiagnosticsSummary issues={bindingFeedback.issues} />
          </section>
        )}
        {showOntologyWorkspace ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            'relative min-h-0 min-w-0 flex-1 overflow-hidden',
            dragActive && 'ring-2 ring-inset ring-primary',
          )}
          onDragEnter={(event) => {
            if (!editable || importBusy) {
              return;
            }
            event.preventDefault();
            setDragActive(true);
          }}
          onDragOver={(event) => {
            if (!editable || importBusy) {
              return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
              return;
            }
            setDragActive(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            void handleImportFile(event.dataTransfer.files?.[0]);
          }}
        >
          {showOntologyWorkspace && viewingHistory ? (
            <div className="absolute inset-x-0 top-0 z-10 flex min-h-10 items-center justify-between gap-2 border-b border-border-light bg-surface-secondary px-3 text-sm text-text-secondary">
              <span>{localize('com_ui_ontology_version_viewing', { version: selectedVersionLabel })}</span>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void selectVersion('draft');
                  }}
                  className="min-h-8 cursor-pointer rounded-md border border-border-light bg-surface-primary px-2 text-xs text-text-primary hover:bg-surface-hover"
                >
                  {localize('com_ui_ontology_version_back')}
                </button>
                <button
                  type="button"
                  onClick={restoreHistory}
                  className="min-h-8 cursor-pointer rounded-md bg-primary px-2 text-xs text-primary-foreground hover:opacity-90"
                >
                  {localize('com_ui_ontology_version_restore')}
                </button>
              </div>
            </div>
          ) : null}
          {dragActive && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-presentation/80">
              <p className="rounded-lg border border-dashed border-primary px-4 py-3 text-sm font-medium text-text-primary">
                {localize('com_ui_ontology_import_drop_hint')}
              </p>
            </div>
          )}
          {listQuery.isLoading && !detailQuery.isError && (
            <div className="flex h-full items-center justify-center">
              <Spinner className="size-6 text-text-secondary" />
            </div>
          )}

          {!listQuery.isLoading && listQuery.isError && ontologies.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <FileQuestion className="size-8 text-text-tertiary" aria-hidden="true" />
              <p className="text-sm text-text-secondary">
                {localize('com_ui_ontology_files_error')}
              </p>
              <button
                type="button"
                onClick={() => listQuery.refetch()}
                className="min-h-11 cursor-pointer rounded-lg border border-border-light px-3 text-sm text-text-primary transition-colors duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {localize('com_ui_retry')}
              </button>
            </div>
          )}

          {!listQuery.isLoading &&
            !listQuery.isError &&
            ontologies.length === 0 &&
            !requestedOntologyId && (
            <div className="flex h-full flex-col items-center overflow-y-auto p-4 text-center text-text-secondary">
              <div className="my-auto flex w-full max-w-md flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-3">
                  <FileQuestion className="size-8 text-text-tertiary" aria-hidden="true" />
                  <div className="flex flex-col items-center gap-2">
                    <h2 className="text-base font-semibold text-text-primary">
                      {localize('com_ui_ontology_empty_title')}
                    </h2>
                    <p className="max-w-md text-sm leading-6 text-text-secondary">
                      {localize('com_ui_ontology_empty_body')}
                    </p>
                  </div>
                </div>
                <ol className="grid w-full max-w-2xl gap-3 sm:grid-cols-3">
                  {(['1', '2', '3'] as const).map((step, index) => (
                    <li
                      key={step}
                      className="flex flex-col gap-1 rounded-lg border border-border-light bg-surface-secondary/40 p-4 text-left"
                    >
                      <span className="text-sm font-medium text-text-primary">
                        {localize(`com_ui_ontology_empty_step${index + 1}_title`)}
                      </span>
                      <span className="text-xs leading-5 text-text-secondary">
                        {localize(`com_ui_ontology_empty_step${index + 1}_body`)}
                      </span>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  disabled={importBusy || createMutation.isLoading}
                  onClick={openCreateOntologyDialog}
                  className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg bg-morandi-blue-500 px-8 text-base font-medium text-primary-foreground transition-opacity duration-200 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-morandi-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="size-5" aria-hidden="true" />
                  {localize('com_ui_ontology_new_document')}
                </button>
                <button
                  type="button"
                  onClick={() => setReverseOpen(true)}
                  className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border-light px-4 text-sm text-text-primary transition-colors duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Database className="size-4" aria-hidden="true" />
                  {localize('com_ui_ontology_reverse_action')}
                </button>
                <div className="flex flex-wrap justify-center gap-2">
                  <div className="group relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setCaseGuideOpen(true)}
                      className={cn(ICON_BUTTON, 'peer')}
                      aria-label={localize('com_ui_ontology_case_guide')}
                    >
                      <BookOpen className="size-4" aria-hidden="true" />
                    </button>
                    <span
                      aria-hidden="true"
                      className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-1/2 -translate-x-1/2')}
                    >
                      {localize('com_ui_ontology_case_guide')}
                    </span>
                  </div>
                  <div className="group relative shrink-0">
                    <button
                      type="button"
                      disabled={importBusy || createMutation.isLoading}
                      onClick={() => importInputRef.current?.click()}
                      className={cn(ICON_BUTTON, 'peer')}
                      aria-label={localize('com_ui_ontology_import_file')}
                    >
                      {importBusy ? (
                        <Spinner className="size-4" />
                      ) : (
                        <Upload className="size-4" aria-hidden="true" />
                      )}
                    </button>
                    <span
                      aria-hidden="true"
                      className={cn(TOOLBAR_ACTION_TOOLTIP, 'left-1/2 -translate-x-1/2')}
                    >
                      {localize('com_ui_ontology_import_file')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {selectedId &&
            !detailQuery.isError &&
            (detailQuery.isLoading ||
              (!contentReady && (mode === 'graph' || mode === 'products'))) && (
              <div className="flex h-full items-center justify-center">
                <Spinner className="size-6 text-text-secondary" />
              </div>
            )}

          {selectedId && detailQuery.isError && detailQuery.data?.ontology.id !== selectedId && (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
            >
              <FileQuestion className="size-8 text-text-tertiary" aria-hidden="true" />
              <h2 className="text-base font-semibold text-text-primary">
                {localize('com_ui_ontology_open_failed_title')}
              </h2>
              <p className="max-w-md text-sm leading-6 text-text-secondary">
                {localize('com_ui_ontology_open_failed_body', { id: selectedId })}
              </p>
              <button
                type="button"
                onClick={() => {
                  void detailQuery.refetch();
                  void listQuery.refetch();
                }}
                className="min-h-11 cursor-pointer rounded-lg border border-border-light px-3 text-sm text-text-primary transition-colors duration-200 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {localize('com_ui_retry')}
              </button>
            </div>
          )}

          {detailQuery.data?.ontology.id === selectedId &&
            !detailQuery.isError &&
            editable &&
            mode === 'text' && (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex shrink-0 items-center gap-1 border-b border-border-light px-3 py-2">
                  <div
                    className="flex gap-1"
                    role="tablist"
                    aria-label={localize('com_ui_ontology_editor_mode')}
                  >
                    {(
                      [
                        { id: 'ontology' as TextFileTab, label: 'com_ui_ontology_tab_ontology' },
                        { id: 'binding' as TextFileTab, label: 'com_ui_ontology_binding_tab' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={textTab === item.id}
                        onClick={() => setTextTab(item.id)}
                        className={cn(
                          'min-h-8 cursor-pointer rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          textTab === item.id
                            ? 'bg-surface-secondary text-text-primary'
                            : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                        )}
                      >
                        {localize(item.label)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 flex-1">
                  {textTab === 'ontology' ? (
                    <Suspense
                      fallback={
                        <div className="flex h-full items-center justify-center">
                          <Spinner className="text-text-secondary" />
                        </div>
                      }
                    >
                      <OntologyYamlEditor
                        key={`${selectedId}:${editorEpoch}`}
                        path={`${selectedMeta?.slug ?? selectedId}-${editorEpoch}.yaml`}
                        value={draft}
                        focusPosition={yamlFocus}
                        onChange={changeDraft}
                        onSave={() => {
                          if (canPublish) void saveVersion();
                        }}
                        readOnly={viewingHistory}
                      />
                    </Suspense>
                  ) : viewingHistory ? (
                    historyBindingContent == null ? (
                      <p className="p-6 text-center text-sm text-text-secondary">
                        {localize('com_ui_ontology_binding_snapshot_empty')}
                      </p>
                    ) : (
                      <Suspense fallback={<Spinner className="text-text-secondary" />}>
                        <OntologyYamlEditor
                          key={`${selectedId}:history-binding:${historyVersion}`}
                          path={`${selectedId}-binding-r${historyVersion}.yaml`}
                          value={historyBindingContent}
                          onChange={() => {}}
                          onSave={() => {}}
                          readOnly
                        />
                      </Suspense>
                    )
                  ) : bindingsQuery.data == null ? (
                    bindingLoadFailed ? (
                      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-text-secondary">
                        {localize('com_ui_ontology_binding_load_error')}
                      </div>
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Spinner className="text-text-secondary" />
                      </div>
                    )
                  ) : bindingEditor ? (
                    <Suspense
                      fallback={
                        <div className="flex h-full items-center justify-center">
                          <Spinner className="text-text-secondary" />
                        </div>
                      }
                    >
                      <OntologyYamlEditor
                        key={`${selectedId}:binding:${bindingEditor.bindingId ?? 'new'}`}
                        path={`${selectedMeta?.slug ?? selectedId}-binding.yaml`}
                        value={bindingEditor.draft}
                        onChange={(value) => {
                          setBindingEditor((current) =>
                            current ? { ...current, draft: value } : current,
                          );
                        }}
                        onSave={() => {
                          void saveVersion();
                        }}
                        readOnly={viewingHistory}
                      />
                    </Suspense>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                      <p className="max-w-md text-sm text-text-secondary">
                        {localize('com_ui_ontology_binding_empty')}
                      </p>
                      <BindingCreatePanel
                        metadata={model.metadata}
                        classes={model.classes}
                        properties={model.properties}
                        relationships={model.relationships}
                        disabled={viewingHistory}
                        onCreate={beginBinding}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

          {detailQuery.data?.ontology.id === selectedId &&
            !detailQuery.isError &&
            editable &&
            contentReady &&
            (mode === 'graph' || mode === 'products') && (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Spinner className="text-text-secondary" />
                  </div>
                }
              >
                <OntologyGraph
                  key={selectedId}
                  source={graphSource}
                  model={graphModel}
                  onChange={changeDraft}
                  ontologyId={selectedId}
                  renderToolbar={false}
                  renderInspector={false}
                  controlsRef={graphControls}
                  onSelectionChange={handleGraphSelectionChange}
                  onZoomChange={setZoom}
                  reuseMode={(mode === 'products' && reuseMode) || domainCreating}
                  onReuseSelectionChange={setReuseSnapshot}
                  graphLayer={graphCanvasLayer}
                  products={products}
                  activeProductId={activeProductId}
                  activeDomain={activeDomain}
                  metricLayer={canvasToolsEnabled ? metricLayer : false}
                  blackBox={blackBox}
                  domainBlackBox={domainBlackBox}
                  diagnostics={diagnosticsSession.index}
                  confirmations={confirmationsQuery.data?.confirmations ?? null}
                  confirmationSummary={confirmationsQuery.data?.summary ?? null}
                  showConfirmations={showConfirmations}
                  readOnly={needsMigration || viewingHistory || !canvasToolsEnabled}
                  onMetricOpen={openMetricDialog}
                  onStandardOpen={openStandardDialog}
                  onIndividualOpen={openIndividualDialog}
                  onRelationshipConnect={connectRelationship}
                  onRelationshipOpen={openRelationshipDialog}
                  onViewOpen={openViewFromSidebar}
                  preserveViewportRef={preserveViewportRef}
                  onAddClass={openClassDialog}
                  onAddMetric={(at) => createTopLevelTerm('metric', at)}
                  onAddStandard={(at) => createTopLevelTerm('standard', at)}
                  onAddIndividual={(at) => createTopLevelTerm('individual', at)}
                />
              </Suspense>
            )}
          {showOntologyWorkspace && (mode === 'graph' || mode === 'products') && editable ? (
            <div className="absolute bottom-3 right-3 z-10 flex items-center gap-0.5 rounded-xl border border-border-light bg-surface-primary/95 p-1 shadow-md backdrop-blur">
              {canvasToolsEnabled ? (
                <CanvasFloatingButton
                  onClick={() => graphControls.current?.autoLayout()}
                  disabled={canvasViewDisabled}
                  label={localize('com_ui_ontology_auto_layout')}
                >
                  <RefreshCw className="size-4" aria-hidden="true" />
                </CanvasFloatingButton>
              ) : null}
              <CanvasFloatingButton
                onClick={() => graphControls.current?.fitGraph()}
                disabled={canvasViewDisabled}
                label={localize('com_ui_ontology_fit_canvas')}
              >
                <Maximize2 className="size-4" aria-hidden="true" />
              </CanvasFloatingButton>
              <span className="mx-0.5 h-5 w-px bg-border-light" aria-hidden="true" />
              <CanvasFloatingButton
                onClick={() => graphControls.current?.zoomOut()}
                disabled={canvasViewDisabled}
                label={localize('com_ui_ontology_zoom_out')}
              >
                <Minus className="size-4" aria-hidden="true" />
              </CanvasFloatingButton>
              <span className="w-10 text-center text-xs tabular-nums text-text-secondary">
                {Math.round(zoom * 100)}%
              </span>
              <CanvasFloatingButton
                onClick={() => graphControls.current?.zoomIn()}
                disabled={canvasViewDisabled}
                label={localize('com_ui_ontology_zoom_in')}
              >
                <Plus className="size-4" aria-hidden="true" />
              </CanvasFloatingButton>
            </div>
          ) : null}
        </div>
        <SelectionInspectorRail
          selection={inspectorOpen ? inspectorSelection : null}
          model={model}
          source={draft}
          onChange={handleInspectorChange}
          onPendingEdit={reportInspectorEdit}
          onSelectTarget={selectEntity}
          onClose={clearSelection}
          relationshipCreationDisabled={!editable || viewingHistory || mode === 'products'}
          ontologyId={selectedId}
          bindingContent={
            bindingEditor?.ontologyId === selectedId
              ? bindingEditor.draft
              : (bindingsQuery.data?.bindings[0]?.content ?? null)
          }
          historicalBindingContent={viewingHistory ? historyBindingContent : undefined}
          bindingReadOnly={viewingHistory || needsMigration || bindingsQuery.data == null}
          readOnly={viewingHistory}
          bindingSaving={publishMutation.isLoading || createBindingMutation.isLoading || updateBindingMutation.isLoading}
          bindingDirty={bindingDirty}
          onBindingContentChange={updateBindingDraft}
          onBindingCancel={cancelBindingDraft}
          diagnostics={diagnosticsSession.index}
          confirmations={confirmationsQuery.data?.confirmations ?? null}
          confirmationSummary={confirmationsQuery.data?.summary ?? null}
          showConfirmations={showConfirmations}
          onToggleConfirmation={handleToggleConfirmation}
        />
        </div>
        ) : null}
      </div>

      {versionSaveDialog}

      {conflict ? (
        <OntologyConflictDialog
          open
          retrySave={conflict.intent.kind === 'save'}
          remote={{
            content: conflict.remote.ontology.content,
            bindingContent: conflict.remote.binding?.content ?? null,
            revision: conflict.remote.ontology.revision,
            bindingRevision: conflict.remote.binding?.revision ?? 0,
          }}
          local={{
            content: conflict.local.content,
            bindingContent: conflict.local.binding?.content ?? null,
          }}
          onUseRemote={() => resolveConflict('remote')}
          onUseCache={() => resolveConflict('cache')}
        />
      ) : null}

      {caseGuideOpen && <CaseGuideDialog onClose={() => setCaseGuideOpen(false)} />}
      {diffPair && <VersionDiffHost ontologyId={selectedId} pair={diffPair} onClose={() => setDiffPair(null)} />}
      {reverseOpen && <ReverseDraftDialog onClose={() => setReverseOpen(false)} />}
      {healthOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[250] flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[80vh] w-[min(36rem,92vw)] overflow-y-auto rounded-xl border border-border-light bg-surface-primary p-4 shadow-xl">
            <HealthDialog
              report={runOntologyHealthCheck({
                model,
                bindingContent: activeBindingContent,
                pendingCalibers: confirmationsQuery.data?.summary.pending ?? 0,
                appliedVersionNumber: selectedMeta?.appliedVersionNumber ?? null,
                headVersionNumber: versionHead?.versionNumber ?? null,
                issues: diagnosticsSession.issues,
              })}
              onClose={() => setHealthOpen(false)}
              onNavigate={navigateHealth}
            />
          </div>
        </div>
      )}

      <DomainCreateDialog
        open={domainDialogOpen}
        entityNames={reuseSnapshot.entities}
        onClose={() => setDomainDialogOpen(false)}
        onCreated={handleDomainCreated}
      />

      <ProductGroupDialog
        open={productDialogOpen}
        entityNames={reuseSnapshot.entities}
        source={draft}
        onClose={() => setProductDialogOpen(false)}
        onCreated={handleProductCreated}
      />

      <ClassDialog
        open={classDialogOpen}
        error={classDialogError}
        classes={model.classes
          .filter((item) => !item.external)
          .map((item) => ({ name: item.name, displayName: item.displayName }))}
        onClose={() => {
          canvasDropRef.current = null;
          if (!classDropSavingRef.current) {
            preserveViewportRef.current = false;
          }
          classDropSavingRef.current = false;
          setClassDialogOpen(false);
        }}
        onErrorClear={() => setClassDialogError('')}
        onSave={saveClassDialog}
      />

      <MetricDialog
        open={metricDialog != null}
        isNew={metricDialog?.isNew ?? false}
        metric={model.metrics.find((item) => item.name === metricDialog?.name) ?? null}
        model={model}
        error={metricDialog?.error ?? ''}
        onClose={cancelMetricDialog}
        onSave={saveMetricDialog}
        onErrorClear={() =>
          setMetricDialog((current) => (current?.error ? { ...current, error: '' } : current))
        }
        trialTables={metricTrialTables}
        trialProperties={model.properties}
      />

      <StandardDialog
        open={standardDialog != null}
        isNew={standardDialog?.isNew ?? false}
        standard={model.standards.find((item) => item.name === standardDialog?.name) ?? null}
        error={standardDialog?.error ?? ''}
        onClose={cancelStandardDialog}
        onSave={saveStandardDialog}
        onErrorClear={() =>
          setStandardDialog((current) => (current?.error ? { ...current, error: '' } : current))
        }
      />

      <IndividualDialog
        open={individualDialog != null}
        isNew={individualDialog?.isNew ?? false}
        individual={model.individuals.find((item) => item.name === individualDialog?.name) ?? null}
        classes={model.classes
          .filter((item) => !item.external)
          .map((item) => ({ name: item.name, displayName: item.displayName }))}
        error={individualDialog?.error ?? ''}
        onClose={cancelIndividualDialog}
        onSave={saveIndividualDialog}
        onErrorClear={() =>
          setIndividualDialog((current) => (current?.error ? { ...current, error: '' } : current))
        }
      />

      <RelationshipDialog
        open={relationshipDialog != null}
        isNew={relationshipDialog?.isNew ?? false}
        relationship={
          model.relationships.find(
            (item) =>
              item.kind === 'relationship' && item.definitionName === relationshipDialog?.name,
          ) ?? null
        }
        classes={model.classes.map((item) => ({
          name: item.name,
          displayName: item.displayName,
        }))}
        error={relationshipDialog?.error ?? ''}
        onClose={cancelRelationshipDialog}
        onSave={saveRelationshipDialog}
        onErrorClear={() =>
          setRelationshipDialog((current) => (current?.error ? { ...current, error: '' } : current))
        }
      />

      <ImportDialog
        open={importDialogOpen}
        onClose={() => {
          setImportDialogOpen(false);
          setPendingImportSource(null);
          setPendingImportBindings([]);
        }}
        onConfirm={confirmImport}
      />

      <OntologyConfirm
        open={confirmState != null}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        isLoading={Boolean(confirmState?.destructive && deleteMutation.isLoading)}
        onClose={() => {
          const cancel = confirmState?.onCancel;
          setConfirmState(null);
          cancel?.();
        }}
        onConfirm={() => {
          const action = confirmState?.onConfirm;
          setConfirmState(null);
          void action?.();
        }}
      />

      {importFailure && (
        <ImportErrorDialog
          failure={importFailure}
          onClose={() => setImportFailure(null)}
          onChooseFile={() => {
            setImportFailure(null);
            importInputRef.current?.click();
          }}
        />
      )}

      <OntologyNameDialog
        open={nameDialog != null}
        title={
          nameDialog?.mode === 'rename'
            ? localize('com_ui_ontology_rename_prompt')
            : localize('com_ui_ontology_new_document')
        }
        label={localize('com_ui_ontology_name_prompt')}
        initialValue={nameDialog?.initialValue ?? ''}
        placeholder={nameDialog?.mode === 'create' ? localize('com_ui_ontology_new_document_default_name') : undefined}
        confirmLabel={
          nameDialog?.mode === 'rename' ? localize('com_ui_rename') : localize('com_ui_create')
        }
        isLoading={
          nameDialog?.mode === 'create' ? createMutation.isLoading : publishMutation.isLoading
        }
        onClose={() => {
          if (createMutation.isLoading || publishMutation.isLoading) {
            return;
          }
          setNameDialog(null);
        }}
        onConfirm={submitNameDialog}
      />
      </PendingFormContext.Provider>
    </div>
  );
}
