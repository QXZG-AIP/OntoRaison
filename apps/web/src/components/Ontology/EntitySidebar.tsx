import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Eye,
  EyeOff,
  Info,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { Spinner } from '@librechat/client';
import type {
  TOntologyListItem,
  TOntologyProduct,
} from 'librechat-data-provider';
import type { OntologyEntityCounts, OntologyEntityEntry, OntologyEntityGroups } from './entities';
import type { OntologyEntityTarget } from './graphTypes';
import type { OntologyModel } from './model';
import { DOMAIN_DOT_COLORS, type OntologyDomain } from './domain';
import { buildEntityHierarchy, filterEntityGroups, isSameEntityTarget } from './entities';
import type { DiagnosticsIndex, IssueSeverity } from './diagnostics';
import { DIAGNOSTIC_ERROR_STROKE, DIAGNOSTIC_WARNING_STROKE } from './diagnostics/style';
import { FloatingTip } from './FloatingTip';
import { GITHUB_HOST, GITHUB_URL } from './links';
import logoUrl from '~/assets/logo.svg';
import SearchableSelect from './SearchableSelect';
import { useLocalize } from '~/hooks';

function DiagnosticMark({ severity }: { severity: IssueSeverity | null | undefined }) {
  if (!severity) {
    return null;
  }
  const color = severity === 'error' ? DIAGNOSTIC_ERROR_STROKE : DIAGNOSTIC_WARNING_STROKE;
  return (
    <span
      className="size-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}

import { cn } from '~/utils';

interface EntitySidebarProps {
  ontologies: TOntologyListItem[];
  ontologiesLoading: boolean;
  selectedId: string | null;
  onSelectOntology: (id: string) => void;
  onCreateOntology: () => void;
  onRenameOntology: () => void;
  onDeleteOntology: () => void;
  canRename: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  model: OntologyModel;
  groups: OntologyEntityGroups;
  counts: OntologyEntityCounts;
  selected: OntologyEntityTarget | null;
  onSelect: (target: OntologyEntityTarget) => void;
  canDelete: boolean;
  views?: TOntologyProduct[];
  activeViewId?: string | null;
  viewsDisabled?: boolean;
  viewCreating?: boolean;
  viewSelectionCount?: number;
  allViewsActive?: boolean;
  onCreateView?: () => void;
  onFinishViewCreation?: () => void;
  onCancelViewCreation?: () => void;
  onShowAllViews?: () => void;
  onSelectView?: (viewId: string) => void;
  onDeleteView?: (viewId: string) => void;
  /** Whether the view boxes are currently collapsed into single entities. */
  blackBoxActive?: boolean;
  /** Toggle the collapsed (black-box) view of the overview. */
  onToggleBlackBox?: () => void;
  /** Domains aggregated from the ontology file labels. */
  domains?: OntologyDomain[];
  /** Currently selected domain; null means the all-domains overview. */
  activeDomain?: string | null;
  /** Whether the all-domains overview (no single domain selected) is active. */
  allDomainsActive?: boolean;
  /** Whether the domain boxes are currently collapsed into single entities. */
  domainBlackBoxActive?: boolean;
  onSelectDomain?: (name: string) => void;
  onShowAllDomains?: () => void;
  onToggleDomainBlackBox?: () => void;
  /** Whether a new domain is being assembled from entities picked on the canvas. */
  domainCreating?: boolean;
  /** How many entities are currently picked for the new domain. */
  domainSelectionCount?: number;
  /** Whether domain creation is unavailable (read-only, history, invalid YAML). */
  domainsDisabled?: boolean;
  onCreateDomain?: () => void;
  onFinishDomainCreation?: () => void;
  onCancelDomainCreation?: () => void;
  diagnostics?: DiagnosticsIndex | null;
}

type ChildKind = 'property' | 'function' | 'relationship' | 'standard' | 'individual';

// Also reused outside the tree (the canvas add actions), so a kind keeps one mark.
export const DOT_CLASS = 'size-2.5 shrink-0 rounded-full border border-[#527FAE] bg-[#E3EBF2]';
const DOT_RELATIONSHIP = 'size-2.5 shrink-0 rotate-45 border border-[#7E8D98] bg-[#ecece8]';
const DOT_METRIC = 'size-2.5 shrink-0 rounded-full border border-[#A05D45] bg-[#FDE8DF]';
export const DOT_STANDARD = 'size-2.5 shrink-0 rounded-sm border border-[#7E8D98] bg-[#ecece8]';
const DOT_INDIVIDUAL = 'size-2.5 shrink-0 rounded-sm border border-[#5E8A6E] bg-[#E4EFE8]';
const DOT_BY_KIND: Record<ChildKind, string> = {
  property: 'size-2 shrink-0 rounded-sm border border-[#7E8D98] bg-transparent',
  function: 'size-2 shrink-0 rounded-full border border-[#7E8D98] bg-transparent',
  relationship: DOT_RELATIONSHIP,
  standard: DOT_STANDARD,
  individual: DOT_INDIVIDUAL,
};


const NAV_STATE_PREFIX = 'ontology_editor_nav_state:';

const SIDEBAR_TOOLTIP =
  // `focus-visible` rather than `focus-within`: a mouse click leaves the button
  // focused, which used to keep the label on screen long after the click.
  'pointer-events-none invisible absolute right-0 top-full z-50 mt-1 whitespace-nowrap rounded-md border border-border-light bg-surface-primary px-2.5 py-1.5 text-xs text-text-primary shadow-md group-hover:visible peer-focus-visible:visible';

/**
 * Truncated text that reveals its full value in a floating label on hover.
 * The label is portalled to the document body because the navigation list
 * scrolls and would otherwise clip an absolutely-positioned child.
 */
function TruncatedText({ text, className }: { text: string; className?: string }) {
  const [anchor, setAnchor] = useState<{ left: number; top: number; above: boolean } | null>(null);
  return (
    <span
      className={cn('block min-w-0 truncate', className)}
      onMouseEnter={(event) => {
        const element = event.currentTarget;
        // Only worth revealing when the text is actually cut off.
        if (element.scrollWidth <= element.clientWidth) {
          return;
        }
        const rect = element.getBoundingClientRect();
        const above = rect.bottom + 48 > window.innerHeight;
        setAnchor({ left: rect.left, top: above ? rect.top : rect.bottom, above });
      }}
      onMouseLeave={() => setAnchor(null)}
    >
      {text}
      {anchor &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-[200] max-w-xs break-words rounded-md border border-border-light bg-surface-primary px-2.5 py-1.5 text-xs text-text-primary shadow-md"
            style={{
              left: anchor.left,
              top: anchor.top,
              transform: anchor.above ? 'translateY(calc(-100% - 4px))' : 'translateY(4px)',
            }}
          >
            {text}
          </span>,
          document.body,
        )}
    </span>
  );
}

const MAX_VISIBLE_ALIASES = 3;

/** Read-only alias tags under a class or metric label; the full list is in the tooltip. */
function AliasTags({ aliases }: { aliases?: string[] }) {
  if (!aliases || aliases.length === 0) {
    return null;
  }
  const visible = aliases.slice(0, MAX_VISIBLE_ALIASES);
  const hidden = aliases.length - visible.length;
  return (
    <span
      data-testid="entity-aliases"
      title={aliases.join(', ')}
      className="mt-px flex min-w-0 flex-wrap gap-0.5"
    >
      {visible.map((alias) => (
        <span
          key={alias}
          className="max-w-[5.5rem] truncate rounded-sm bg-surface-secondary px-1 text-[9px] leading-3.5 text-text-secondary"
        >
          {alias}
        </span>
      ))}
      {hidden > 0 && (
        <span className="rounded-sm bg-surface-secondary px-1 text-[9px] leading-3.5 text-text-tertiary">
          +{hidden}
        </span>
      )}
    </span>
  );
}

type StoredNavState = {
  classesOpen: boolean;
  metricsOpen: boolean;
  viewsOpen: boolean;
  domainsOpen: boolean;
  unlinkedStandardsOpen: boolean;
  unlinkedIndividualsOpen: boolean;
  expandedClasses: Record<string, boolean>;
  expandedMetrics: Record<string, boolean>;
};

const DEFAULT_NAV_STATE: StoredNavState = {
  classesOpen: true,
  metricsOpen: true,
  viewsOpen: true,
  domainsOpen: true,
  unlinkedStandardsOpen: true,
  unlinkedIndividualsOpen: true,
  expandedClasses: {},
  expandedMetrics: {},
};

function readNavState(ontologyId: string | null): StoredNavState {
  if (!ontologyId || typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_NAV_STATE;
  }
  try {
    const raw = window.localStorage.getItem(`${NAV_STATE_PREFIX}${ontologyId}`);
    if (!raw) {
      return DEFAULT_NAV_STATE;
    }
    const value = JSON.parse(raw) as Partial<StoredNavState>;
    return {
      classesOpen: value.classesOpen !== false,
      metricsOpen: value.metricsOpen !== false,
      viewsOpen: value.viewsOpen !== false,
      domainsOpen: value.domainsOpen !== false,
      unlinkedStandardsOpen: value.unlinkedStandardsOpen !== false,
      unlinkedIndividualsOpen: value.unlinkedIndividualsOpen !== false,
      expandedClasses: value.expandedClasses ?? {},
      expandedMetrics: value.expandedMetrics ?? {},
    };
  } catch {
    return DEFAULT_NAV_STATE;
  }
}

function writeNavState(ontologyId: string | null, state: StoredNavState): void {
  if (!ontologyId || typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(`${NAV_STATE_PREFIX}${ontologyId}`, JSON.stringify(state));
  } catch {
    // Navigation state is non-critical; ignore quota or privacy-mode failures.
  }
}

function entityTargetKey(target: OntologyEntityTarget): string {
  if (target.kind === 'ontology') {
    return 'ontology:metadata';
  }
  if (target.kind === 'class') {
    return `class:${target.name}`;
  }
  if (target.kind === 'property' || target.kind === 'function') {
    return `${target.kind}:${target.owner}:${target.name}`;
  }
  if (target.kind === 'relationship') {
    return `relationship:${target.id}`;
  }
  return `${target.kind}:${target.name}`;
}

function ChildRow({
  entry,
  kind,
  selected,
  onSelect,
  nested = false,
}: {
  entry: OntologyEntityEntry;
  kind: ChildKind;
  selected: OntologyEntityTarget | null;
  onSelect: (target: OntologyEntityTarget) => void;
  nested?: boolean;
}) {
  const active = isSameEntityTarget(selected, entry.target);
  const secondary =
    entry.target.kind === 'relationship' || entry.target.kind === 'individual'
      ? entry.detail
      : entry.target.kind === 'ontology'
        ? ''
        : entry.target.name;
  return (
    <button
      type="button"
      onClick={() => onSelect(entry.target)}
      data-entity-key={entityTargetKey(entry.target)}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex min-h-8 w-full items-center gap-2 rounded-md pr-2 text-left text-xs transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
        nested ? 'pl-12' : 'pl-8',
        active && 'bg-surface-active-alt text-text-primary',
      )}
    >
      <span className={DOT_BY_KIND[kind]} aria-hidden="true" />
      <TruncatedText text={entry.label} className="flex-1 text-text-primary" />
      {secondary && secondary !== entry.label && (
        <TruncatedText
          text={secondary}
          className="max-w-14 shrink-0 font-mono text-[10px] text-text-tertiary"
        />
      )}
    </button>
  );
}

function ChildSection({
  label,
  kind,
  entries,
  selected,
  onSelect,
}: {
  label: string;
  kind: ChildKind;
  entries: OntologyEntityEntry[];
  selected: OntologyEntityTarget | null;
  onSelect: (target: OntologyEntityTarget) => void;
}) {
  if (entries.length === 0) {
    return null;
  }
  return (
    <div className="pb-1">
      <p className="flex min-h-7 items-center gap-2 px-8 text-[11px] font-medium text-text-tertiary">
        <span>{label}</span>
        <span>{entries.length}</span>
      </p>
      {entries.map((entry) => (
        <ChildRow
          key={entry.id}
          entry={entry}
          kind={kind}
          selected={selected}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

export default function EntitySidebar({
  ontologies,
  ontologiesLoading,
  selectedId,
  onSelectOntology,
  onCreateOntology,
  onRenameOntology,
  onDeleteOntology,
  query,
  onQueryChange,
  model,
  groups,
  counts,
  selected,
  onSelect,
  canRename,
  canDelete,
  views = [],
  activeViewId = null,
  viewsDisabled = false,
  viewCreating = false,
  viewSelectionCount = 0,
  allViewsActive = false,
  onCreateView,
  onFinishViewCreation,
  onCancelViewCreation,
  onShowAllViews,
  onSelectView,
  onDeleteView,
  blackBoxActive = false,
  onToggleBlackBox,
  domains = [],
  activeDomain = null,
  allDomainsActive = false,
  domainBlackBoxActive = false,
  onSelectDomain,
  onShowAllDomains,
  onToggleDomainBlackBox,
  domainCreating = false,
  domainSelectionCount = 0,
  domainsDisabled = false,
  onCreateDomain,
  onFinishDomainCreation,
  onCancelDomainCreation,
  diagnostics = null,
}: EntitySidebarProps) {
  const localize = useLocalize();
  /** Same wording for the visible tooltip and the button's accessible name. */
  const blackBoxLabel = blackBoxActive
    ? localize('com_ui_ontology_view_blackbox_off')
    : localize('com_ui_ontology_view_blackbox');
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Only an explicit selection may move the navigation scroll position. */
  const pendingSelectionScrollRef = useRef<string | null>(null);
  const initialNavState = useMemo(() => readNavState(selectedId), [selectedId]);
  const [classesOpen, setClassesOpen] = useState(initialNavState.classesOpen);
  const [expandedClasses, setExpandedClasses] = useState(initialNavState.expandedClasses);
  const [metricsOpen, setMetricsOpen] = useState(initialNavState.metricsOpen);
  const [expandedMetrics, setExpandedMetrics] = useState(initialNavState.expandedMetrics);
  const [unlinkedStandardsOpen, setUnlinkedStandardsOpen] = useState(
    initialNavState.unlinkedStandardsOpen,
  );
  const [unlinkedIndividualsOpen, setUnlinkedIndividualsOpen] = useState(
    initialNavState.unlinkedIndividualsOpen,
  );
  const [viewsOpen, setViewsOpen] = useState(initialNavState.viewsOpen);
  const [domainsOpen, setDomainsOpen] = useState(initialNavState.domainsOpen);
  const searching = query.trim().length > 0;
  /** 一键收起：实体、指标、视图三个分组连同组内已展开的项全部折叠。 */
  const collapseAll = () => {
    setClassesOpen(false);
    setMetricsOpen(false);
    setViewsOpen(false);
    setDomainsOpen(false);
    setUnlinkedStandardsOpen(false);
    setUnlinkedIndividualsOpen(false);
    setExpandedClasses({});
    setExpandedMetrics({});
  };
  const filtered = useMemo(() => filterEntityGroups(groups, query), [groups, query]);
  const hierarchy = useMemo(
    () => buildEntityHierarchy(model, groups, filtered, searching),
    [filtered, groups, model, searching],
  );

  /** Distinct labelled classes / relationships across all domains, for the all-domains row. */
  const domainCounts = useMemo(() => {
    const classes = new Set<string>();
    const relationships = new Set<string>();
    for (const domain of domains) {
      for (const name of domain.classNames) {
        classes.add(name);
      }
      for (const name of domain.relationshipNames) {
        relationships.add(name);
      }
    }
    return { classes: classes.size, relationships: relationships.size };
  }, [domains]);

  useEffect(() => {
    writeNavState(selectedId, {
      classesOpen,
      metricsOpen,
      viewsOpen,
      domainsOpen,
      unlinkedStandardsOpen,
      unlinkedIndividualsOpen,
      expandedClasses,
      expandedMetrics,
    });
  }, [
    classesOpen,
    domainsOpen,
    expandedClasses,
    expandedMetrics,
    metricsOpen,
    selectedId,
    unlinkedIndividualsOpen,
    unlinkedStandardsOpen,
    viewsOpen,
  ]);

  useEffect(() => {
    if (!selected) {
      return;
    }
    if (
      selected.kind === 'class' ||
      selected.kind === 'property' ||
      selected.kind === 'function' ||
      selected.kind === 'relationship' ||
      selected.kind === 'individual'
    ) {
      setClassesOpen(true);
    }
    if (selected.kind === 'metric' || selected.kind === 'standard') {
      setMetricsOpen(true);
    }
    if (selected.kind === 'property' || selected.kind === 'function') {
      setExpandedClasses((current) => ({ ...current, [selected.owner]: true }));
      return;
    }
    if (selected.kind === 'relationship') {
      const relationship = model.relationships.find((item) => item.id === selected.id);
      if (relationship) {
        setExpandedClasses((current) => ({ ...current, [relationship.from]: true }));
      }
      return;
    }
    if (selected.kind === 'metric') {
      setExpandedMetrics((current) => ({ ...current, [selected.name]: true }));
      return;
    }
    if (selected.kind === 'standard') {
      const owners = model.metrics
        .filter((metric) => metric.judgedBy.includes(selected.name))
        .map((metric) => metric.name);
      if (owners.length > 0) {
        setExpandedMetrics((current) => ({
          ...current,
          ...Object.fromEntries(owners.map((name) => [name, true])),
        }));
      } else {
        setUnlinkedStandardsOpen(true);
      }
    }
    if (selected.kind === 'individual') {
      const individual = model.individuals.find((item) => item.name === selected.name);
      if (individual && model.classes.some((item) => item.name === individual.typeRef)) {
        setExpandedClasses((current) => ({ ...current, [individual.typeRef]: true }));
      } else {
        setUnlinkedIndividualsOpen(true);
      }
    }
  }, [model, selected]);

  useEffect(() => {
    pendingSelectionScrollRef.current = selected ? entityTargetKey(selected) : null;
  }, [selected]);

  useEffect(() => {
    if (activeViewId) {
      setViewsOpen(true);
    }
  }, [activeViewId]);

  useEffect(() => {
    const key = pendingSelectionScrollRef.current;
    if (!key) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const container = scrollRef.current;
      if (!container) {
        return;
      }
      const element = Array.from(
        container.querySelectorAll<HTMLElement>('[data-entity-key]'),
      ).find((item) => item.dataset.entityKey === key);
      if (element) {
        element.scrollIntoView({ block: 'center', inline: 'nearest' });
        pendingSelectionScrollRef.current = null;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    classesOpen,
    expandedClasses,
    expandedMetrics,
    metricsOpen,
    searching,
    // 选中的实体直接触发滚动：分组本就展开时上面几个开关都不变，
    // 少了 `selected` 这次选择就不会被消费，列表看起来「不跟着动」。
    selected,
    unlinkedIndividualsOpen,
    unlinkedStandardsOpen,
    viewsOpen,
  ]);

  useEffect(() => {
    if (!activeViewId) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const container = scrollRef.current;
      if (!container) {
        return;
      }
      const element = Array.from(
        container.querySelectorAll<HTMLElement>('[data-view-id]'),
      ).find((item) => item.dataset.viewId === activeViewId);
      element?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeViewId, views.length, viewsOpen]);

  useEffect(() => {
    if (!activeDomain) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const container = scrollRef.current;
      if (!container) {
        return;
      }
      const element = Array.from(
        container.querySelectorAll<HTMLElement>('[data-domain-id]'),
      ).find((item) => item.dataset.domainId === encodeURIComponent(activeDomain));
      element?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeDomain, domains.length, domainsOpen]);

  const noResults =
    searching &&
    hierarchy.classBranches.length === 0 &&
    hierarchy.metricBranches.length === 0 &&
    hierarchy.unlinkedStandards.length === 0 &&
    hierarchy.unlinkedIndividuals.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 space-y-2 border-b border-border-light p-3">
        <div className="flex items-center justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <FloatingTip
              side="bottom"
              label={localize('com_ui_view_on_github')}
              description={GITHUB_HOST}
              className="shrink-0"
            >
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                aria-label={localize('com_ui_view_on_github')}
                className="flex shrink-0 items-center rounded-md transition-opacity duration-200 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <img src={logoUrl} alt="" draggable={false} className="h-6 w-auto select-none" />
              </a>
            </FloatingTip>
            <p className="truncate text-xs font-medium text-text-secondary">
              {localize('com_ui_ontology_documents')}
            </p>
          </div>
          <div className="flex items-center gap-0.5">
            <div className="group relative">
              <button
                type="button"
                onClick={onCreateOntology}
                aria-label={localize('com_ui_ontology_new_document')}
                className="peer flex size-7 cursor-pointer items-center justify-center rounded-md text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
              <span aria-hidden="true" className={SIDEBAR_TOOLTIP}>
                {localize('com_ui_ontology_new_document')}
              </span>
            </div>
            <div className="group relative">
              <button
                type="button"
                onClick={onRenameOntology}
                disabled={!canRename}
                aria-label={localize('com_ui_ontology_rename_prompt')}
                className="peer flex size-7 cursor-pointer items-center justify-center rounded-md text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </button>
              <span aria-hidden="true" className={SIDEBAR_TOOLTIP}>
                {localize('com_ui_ontology_rename_prompt')}
              </span>
            </div>
            <div className="group relative">
              <button
                type="button"
                onClick={onDeleteOntology}
                disabled={!canDelete}
                aria-label={localize('com_ui_ontology_delete')}
                className="peer flex size-7 cursor-pointer items-center justify-center rounded-md text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </button>
              <span aria-hidden="true" className={SIDEBAR_TOOLTIP}>
                {localize('com_ui_ontology_delete')}
              </span>
            </div>
            <div className="group relative">
              <button
                type="button"
                onClick={() => onSelect({ kind: 'ontology' })}
                aria-label={localize('com_ui_ontology_metadata_details')}
                aria-current={selected?.kind === 'ontology' ? 'true' : undefined}
                className={cn(
                  'peer flex size-7 cursor-pointer items-center justify-center rounded-md text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  selected?.kind === 'ontology' && 'bg-surface-active-alt text-text-primary',
                )}
              >
                <Info className="size-3.5" aria-hidden="true" />
              </button>
              <span aria-hidden="true" className={SIDEBAR_TOOLTIP}>
                {localize('com_ui_ontology_metadata_details')}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {ontologiesLoading ? (
            <div className="flex h-10 min-w-0 flex-1 items-center justify-center">
              <Spinner className="size-4 text-text-secondary" />
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <SearchableSelect
                options={ontologies.map((item) => ({
                  value: item.id,
                  label: item.displayName || item.slug,
                  searchText: `${item.displayName} ${item.slug}`,
                }))}
                value={selectedId ?? ''}
                label={localize('com_ui_ontology_documents')}
                placeholder={localize('com_ui_ontology_select_document')}
                searchPlaceholder={localize('com_ui_ontology_search_documents')}
                noResults={localize('com_ui_ontology_no_matching_documents')}
                onValueChange={onSelectOntology}
                disabled={ontologies.length === 0}
              />
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">{localize('com_ui_ontology_search_entities')}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={localize('com_ui_ontology_search_entities')}
              className="h-10 w-full rounded-lg border border-border-light bg-surface-primary py-2 pl-9 pr-3 text-sm text-text-primary outline-none transition-colors placeholder:text-text-tertiary focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </label>
          <div className="group relative shrink-0">
            <button
              type="button"
              onClick={collapseAll}
              // 搜索时各分组被强制展开，收起没有可见效果，直接禁用免得点了没反应。
              disabled={searching}
              aria-label={localize('com_ui_ontology_collapse_all')}
              className="peer flex size-10 cursor-pointer items-center justify-center rounded-lg text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-text-secondary"
            >
              <ChevronsDownUp className="size-4" aria-hidden="true" />
            </button>
            <span aria-hidden="true" className={SIDEBAR_TOOLTIP}>
              {localize('com_ui_ontology_collapse_all')}
            </span>
          </div>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-1">
        <section>
          <button
            type="button"
            onClick={() => setClassesOpen((current) => !current)}
            className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-text-primary hover:bg-surface-hover"
          >
            {classesOpen || searching ? (
              <ChevronDown className="size-4 text-text-secondary" />
            ) : (
              <ChevronRight className="size-4 text-text-secondary" />
            )}
            <span className={DOT_CLASS} aria-hidden="true" />
            <span className="flex-1">{localize('com_ui_ontology_sidebar_class_section')}</span>
            <span className="text-xs font-normal text-text-secondary">{counts.classes}</span>
          </button>

          {(classesOpen || searching) &&
            hierarchy.classBranches.map((branch) => {
              const open = searching || expandedClasses[branch.owner] === true;
              const active = isSameEntityTarget(selected, branch.classEntry.target);
              const internalName = branch.owner;
              return (
                <section key={branch.classEntry.id} className="px-1">
                  <div
                    className={cn(
                      'flex min-h-10 items-center rounded-md pr-2 hover:bg-surface-hover',
                      active && 'bg-surface-active-alt',
                    )}
                  >
                    <button
                      type="button"
                      onClick={(event) => {
                        // Expansion is navigation state only; never let it select a graph node.
                        event.stopPropagation();
                        setExpandedClasses((current) => ({ ...current, [branch.owner]: !open }));
                      }}
                      className="flex size-9 shrink-0 items-center justify-center text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      aria-label={open ? localize('com_ui_collapse') : localize('com_ui_expand')}
                    >
                      {open ? (
                        <ChevronDown className="size-4" />
                      ) : (
                        <ChevronRight className="size-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelect(branch.classEntry.target)}
                      data-entity-key={entityTargetKey(branch.classEntry.target)}
                      aria-current={active ? 'true' : undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left focus-visible:outline-none"
                    >
                      <span className={DOT_CLASS} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <TruncatedText
                          text={branch.classEntry.label}
                          className="text-sm text-text-primary"
                        />
                        {branch.classEntry.label !== internalName && (
                          <TruncatedText
                            text={internalName}
                            className="max-w-[65%] font-mono text-[10px] text-text-tertiary"
                          />
                        )}
                        <AliasTags aliases={branch.classEntry.aliases} />
                      </span>
                      <DiagnosticMark severity={diagnostics?.severityForClass(branch.owner)} />
                      <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                        P{branch.totals.properties} F{branch.totals.functions} R
                        {branch.totals.relationships} I{branch.totals.individuals}
                      </span>
                    </button>
                  </div>

                  {open && (
                    <div className="ml-[1.125rem] border-l border-border-light pb-1 pl-1">
                      <ChildSection
                        label={localize('com_ui_ontology_property_section')}
                        kind="property"
                        entries={branch.properties}
                        selected={selected}
                        onSelect={onSelect}
                      />
                      <ChildSection
                        label={localize('com_ui_ontology_function_section')}
                        kind="function"
                        entries={branch.functions}
                        selected={selected}
                        onSelect={onSelect}
                      />
                      <ChildSection
                        label={localize('com_ui_ontology_relationship_section')}
                        kind="relationship"
                        entries={branch.relationships}
                        selected={selected}
                        onSelect={onSelect}
                      />
                      <ChildSection
                        label={localize('com_ui_ontology_individual_section')}
                        kind="individual"
                        entries={branch.individuals}
                        selected={selected}
                        onSelect={onSelect}
                      />
                    </div>
                  )}
                </section>
              );
            })}
            {hierarchy.unlinkedIndividuals.length > 0 && (
              <section className="px-1">
                <button
                  type="button"
                  onClick={() => setUnlinkedIndividualsOpen((current) => !current)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-hover"
                >
                  {unlinkedIndividualsOpen || searching ? (
                    <ChevronDown className="size-4 text-text-secondary" />
                  ) : (
                    <ChevronRight className="size-4 text-text-secondary" />
                  )}
                  <span className="flex-1 text-text-secondary">
                    {localize('com_ui_ontology_individual_unlinked')}
                  </span>
                  <span className="font-mono text-[10px] text-text-tertiary">
                    {hierarchy.unlinkedIndividuals.length}
                  </span>
                </button>
                {(unlinkedIndividualsOpen || searching) && (
                  <div className="ml-[1.125rem] border-l border-border-light pb-1 pl-1">
                    <ChildSection
                      label={localize('com_ui_ontology_individual_section')}
                      kind="individual"
                      entries={hierarchy.unlinkedIndividuals}
                      selected={selected}
                      onSelect={onSelect}
                    />
                  </div>
                )}
              </section>
            )}
        </section>

        <section className="mt-1 border-t border-border-light pt-1">
          <button
            type="button"
            onClick={() => setMetricsOpen((current) => !current)}
            className="flex min-h-9 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-text-primary hover:bg-surface-hover"
          >
            {metricsOpen || searching ? (
              <ChevronDown className="size-4 text-text-secondary" />
            ) : (
              <ChevronRight className="size-4 text-text-secondary" />
            )}
            <span className={DOT_METRIC} aria-hidden="true" />
            <span className="flex-1">{localize('com_ui_ontology_sidebar_metric_section')}</span>
            <span className="text-xs font-normal text-text-secondary">{counts.metrics}</span>
          </button>
          {(metricsOpen || searching) && (
            <>
              {hierarchy.metricBranches.map((branch) => {
                const entry = branch.metricEntry;
                if (entry.target.kind !== 'metric') {
                  return null;
                }
                const metricName = entry.target.name;
                const active = isSameEntityTarget(selected, entry.target);
                const open = searching || expandedMetrics[metricName] === true;
                return (
                  <section key={entry.id} className="px-1">
                    <div
                      className={cn(
                        'flex min-h-9 items-center rounded-md pr-2 hover:bg-surface-hover',
                        active && 'bg-surface-active-alt',
                      )}
                    >
                      <button
                        type="button"
                        onClick={(event) => {
                          // Keep the class node selected while metric children are expanded.
                          event.stopPropagation();
                          setExpandedMetrics((current) => ({
                            ...current,
                            [metricName]: !open,
                          }));
                        }}
                        className="flex size-8 shrink-0 items-center justify-center text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={open ? localize('com_ui_collapse') : localize('com_ui_expand')}
                      >
                        {open ? (
                          <ChevronDown className="size-4" />
                        ) : (
                          <ChevronRight className="size-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelect(entry.target)}
                        data-entity-key={entityTargetKey(entry.target)}
                        aria-current={active ? 'true' : undefined}
                        className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left focus-visible:outline-none"
                      >
                        <span className={DOT_METRIC} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <TruncatedText text={entry.label} className="text-sm text-text-primary" />
                          <TruncatedText
                            text={entry.target.name}
                            className="max-w-[65%] font-mono text-[10px] text-text-tertiary"
                          />
                          <AliasTags aliases={entry.aliases} />
                        </span>
                        <DiagnosticMark severity={diagnostics?.severityForMetric(metricName)} />
                        <span className="shrink-0 font-mono text-[10px] text-text-tertiary">
                          S{branch.totalStandards}
                        </span>
                      </button>
                    </div>
                    {open && (
                      <div className="ml-[1.125rem] border-l border-border-light pb-1 pl-1">
                        <ChildSection
                          label={localize('com_ui_ontology_standard_section')}
                          kind="standard"
                          entries={branch.standards}
                          selected={selected}
                          onSelect={onSelect}
                        />
                      </div>
                    )}
                  </section>
                );
              })}
              {hierarchy.unlinkedStandards.length > 0 && (
                <section className="px-1">
                  <button
                    type="button"
                    onClick={() => setUnlinkedStandardsOpen((current) => !current)}
                    className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-surface-hover"
                  >
                    {unlinkedStandardsOpen || searching ? (
                      <ChevronDown className="size-4 text-text-secondary" />
                    ) : (
                      <ChevronRight className="size-4 text-text-secondary" />
                    )}
                    <span className="flex-1 text-text-secondary">
                      {localize('com_ui_ontology_standard_unlinked')}
                    </span>
                    <span className="font-mono text-[10px] text-text-tertiary">
                      {hierarchy.unlinkedStandards.length}
                    </span>
                  </button>
                  {(unlinkedStandardsOpen || searching) && (
                    <div className="ml-[1.125rem] border-l border-border-light pb-1 pl-1">
                      <ChildSection
                        label={localize('com_ui_ontology_standard_section')}
                        kind="standard"
                        entries={hierarchy.unlinkedStandards}
                        selected={selected}
                        onSelect={onSelect}
                      />
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </section>

        {selectedId != null && (
          <section className="mt-1 border-t border-border-light pt-1">
            <div className="flex min-h-9 items-center gap-1 px-1">
              <button
                type="button"
                onClick={() => setDomainsOpen((current) => !current)}
                aria-expanded={domainsOpen || domainCreating}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm font-semibold text-text-primary hover:bg-surface-hover"
              >
                {domainsOpen || domainCreating ? (
                  <ChevronDown className="size-4 shrink-0 text-text-secondary" />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-text-secondary" />
                )}
                <Tags className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {localize('com_ui_ontology_domains_mode')}
                </span>
                <span className="font-mono text-[10px] font-normal text-text-tertiary">
                  {domains.length}
                </span>
              </button>
              <span className="shrink-0 rounded-sm bg-surface-secondary px-1.5 py-0.5 text-[10px] text-text-tertiary">
                {localize('com_ui_ontology_domains_source')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDomainsOpen(true);
                  if (domainCreating) {
                    onFinishDomainCreation?.();
                  } else {
                    onCreateDomain?.();
                  }
                }}
                disabled={
                  domainsDisabled ||
                  (domainCreating ? !onFinishDomainCreation : !onCreateDomain)
                }
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={
                  domainCreating
                    ? localize('com_ui_ontology_domain_finish_selection')
                    : localize('com_ui_ontology_domain_add')
                }
                title={
                  domainCreating
                    ? localize('com_ui_ontology_domain_finish_selection')
                    : localize('com_ui_ontology_domain_add')
                }
              >
                {domainCreating ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
              </button>
              {domainCreating && (
                <button
                  type="button"
                  onClick={onCancelDomainCreation}
                  disabled={!onCancelDomainCreation}
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={localize('com_ui_cancel')}
                  title={localize('com_ui_cancel')}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {(domainsOpen || domainCreating) && (
              <div className="pb-1">
                {domainCreating && (
                  <p className="px-8 py-1 text-[11px] text-accent">
                    {localize('com_ui_ontology_domain_select_hint')} · {domainSelectionCount}
                  </p>
                )}
                <div className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    onClick={onShowAllDomains}
                    disabled={!onShowAllDomains || domainCreating}
                    aria-current={allDomainsActive ? 'true' : undefined}
                    className={cn(
                      'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md pl-8 pr-2 text-left text-xs hover:bg-surface-hover disabled:opacity-50',
                      allDomainsActive && 'bg-surface-active-alt',
                    )}
                  >
                    <Tags className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-text-primary">
                      {localize('com_ui_ontology_domains_all')}
                    </span>
                    <span className="font-mono text-[10px] text-text-tertiary">
                      {domainCounts.classes} · {domainCounts.relationships}
                    </span>
                  </button>
                  <FloatingTip
                    side="right"
                    label={localize('com_ui_ontology_view_blackbox')}
                    description={localize('com_ui_ontology_view_blackbox_hint')}
                  >
                    <button
                      type="button"
                      onClick={onToggleDomainBlackBox}
                      disabled={!onToggleDomainBlackBox || !allDomainsActive || domainCreating}
                      aria-pressed={domainBlackBoxActive ? 'true' : undefined}
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40',
                        domainBlackBoxActive && 'text-accent',
                      )}
                      aria-label={localize('com_ui_ontology_view_blackbox')}
                    >
                      {domainBlackBoxActive ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </FloatingTip>
                </div>
                {domains.length === 0 ? (
                  <p className="px-8 py-2 text-xs text-text-tertiary">
                    {localize('com_ui_ontology_domains_empty')}
                  </p>
                ) : (
                  domains.map((domain, index) => {
                    const active = activeDomain === domain.name;
                    const dotColor = DOMAIN_DOT_COLORS[index % DOMAIN_DOT_COLORS.length];
                    return (
                      <div
                        key={domain.name}
                        className={cn(
                          'group flex min-h-9 items-center gap-1 rounded-md pr-1 hover:bg-surface-hover',
                          active && 'bg-surface-active-alt',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectDomain?.(domain.name)}
                          disabled={!onSelectDomain}
                          data-domain-id={encodeURIComponent(domain.name)}
                          aria-current={active ? 'true' : undefined}
                          className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-8 pr-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: dotColor }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <TruncatedText text={domain.name} className="text-xs text-text-primary" />
                            <TruncatedText
                              text={`${domain.classNames.length} ${localize('com_ui_ontology_sidebar_class_section')} · ${domain.relationshipNames.length} ${localize('com_ui_ontology_relationship_section')}`}
                              className="max-w-[85%] font-mono text-[10px] text-text-tertiary"
                            />
                          </span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        )}

        {selectedId != null && (
          <section className="mt-1 border-t border-border-light pt-1">
            <div className="flex min-h-9 items-center gap-1 px-1">
              <button
                type="button"
                onClick={() => setViewsOpen((current) => !current)}
                aria-expanded={viewsOpen || viewCreating}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm font-semibold text-text-primary hover:bg-surface-hover"
              >
                {viewsOpen || viewCreating ? (
                  <ChevronDown className="size-4 shrink-0 text-text-secondary" />
                ) : (
                  <ChevronRight className="size-4 shrink-0 text-text-secondary" />
                )}
                <LayoutGrid className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {localize('com_ui_ontology_products_mode')}
                </span>
                <span className="font-mono text-[10px] font-normal text-text-tertiary">
                  {views.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewsOpen(true);
                  if (viewCreating) {
                    onFinishViewCreation?.();
                  } else {
                    onCreateView?.();
                  }
                }}
                disabled={
                  viewsDisabled ||
                  (viewCreating ? !onFinishViewCreation : !onCreateView)
                }
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={
                  viewCreating
                    ? localize('com_ui_ontology_product_finish_selection')
                    : localize('com_ui_ontology_product_add')
                }
                title={
                  viewCreating
                    ? localize('com_ui_ontology_product_finish_selection')
                    : localize('com_ui_ontology_product_add')
                }
              >
                {viewCreating ? (
                  <Check className="size-4" aria-hidden="true" />
                ) : (
                  <Plus className="size-4" aria-hidden="true" />
                )}
              </button>
              {viewCreating && (
                <button
                  type="button"
                  onClick={onCancelViewCreation}
                  disabled={!onCancelViewCreation}
                  className="flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40"
                  aria-label={localize('com_ui_cancel')}
                  title={localize('com_ui_cancel')}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {(viewsOpen || viewCreating) && (
              <div className="pb-1">
                {viewCreating && (
                  <p className="px-8 py-1 text-[11px] text-accent">
                    {localize('com_ui_ontology_product_select_on_overview')} ·{' '}
                    {viewSelectionCount}
                  </p>
                )}
                <div className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    onClick={onShowAllViews}
                    disabled={viewsDisabled || !onShowAllViews}
                    aria-current={allViewsActive ? 'true' : undefined}
                    className={cn(
                      'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md pl-8 pr-2 text-left text-xs hover:bg-surface-hover disabled:opacity-50',
                      allViewsActive && 'bg-surface-active-alt',
                    )}
                  >
                    <LayoutGrid className="size-3.5 shrink-0 text-text-secondary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-text-primary">
                      {localize('com_ui_ontology_view_all')}
                    </span>
                    <span className="font-mono text-[10px] text-text-tertiary">{views.length}</span>
                  </button>
                  <FloatingTip
                    side="right"
                    label={blackBoxLabel}
                    description={localize('com_ui_ontology_view_blackbox_hint')}
                  >
                    <button
                      type="button"
                      onClick={onToggleBlackBox}
                      disabled={viewsDisabled || !onToggleBlackBox || !allViewsActive}
                      aria-pressed={blackBoxActive ? 'true' : undefined}
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40',
                        blackBoxActive && 'text-accent',
                      )}
                      aria-label={blackBoxLabel}
                    >
                      {blackBoxActive ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                  </FloatingTip>
                </div>
                {views.length === 0 ? (
                  <p className="px-8 py-2 text-xs text-text-tertiary">
                    {localize('com_ui_ontology_view_empty')}
                  </p>
                ) : (
                  views.map((view) => {
                    const active = activeViewId === view.id;
                    return (
                      <div
                        key={view.id}
                        className={cn(
                          'group flex min-h-9 items-center gap-1 rounded-md pr-1 hover:bg-surface-hover',
                          active && 'bg-surface-active-alt',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectView?.(view.id)}
                          disabled={viewsDisabled || !onSelectView}
                          data-view-id={view.id}
                          aria-current={active ? 'true' : undefined}
                          className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-8 pr-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <LayoutGrid
                            className="size-3.5 shrink-0 text-text-secondary"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <TruncatedText
                              text={view.name || view.code}
                              className="text-xs text-text-primary"
                            />
                            <TruncatedText
                              text={`${view.code} · ${view.entityNames.length}`}
                              className="max-w-[65%] font-mono text-[10px] text-text-tertiary"
                            />
                          </span>
                        </button>
                        {onDeleteView && (
                          <button
                            type="button"
                            onClick={() => onDeleteView(view.id)}
                            disabled={viewsDisabled}
                            className="flex size-7 shrink-0 items-center justify-center rounded text-text-tertiary opacity-0 hover:bg-surface-destructive/10 hover:text-text-destructive group-hover:opacity-100 focus:opacity-100 disabled:opacity-30"
                            aria-label={`${localize('com_ui_ontology_view_delete')} ${view.name || view.code}`}
                            title={localize('com_ui_ontology_view_delete')}
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        )}

        {noResults && (
          <p className="px-3 py-4 text-center text-sm text-text-secondary">
            {localize('com_ui_ontology_search_empty')}
          </p>
        )}
      </div>
    </div>
  );
}
