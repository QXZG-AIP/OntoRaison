import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { Graph } from '@antv/x6';
import '@antv/x6/es/index.css';
import type { Cell, Node as GraphNode } from '@antv/x6';
import type { TOntologyConfirmation, TOntologyConfirmationSummary, TOntologyProduct } from 'librechat-data-provider';
import type { GraphSelection } from './Inspector';
import type {
  OntologyClass,
  OntologyIndividual,
  OntologyMetric,
  OntologyModel,
  OntologyRelationship,
  OntologyStandard,
} from './model';
import {
  declaredDimensionReferences,
  dimensionClassName,
  metricsJudgedBy,
  metricsReferencingClass,
  metricsWithinClasses,
} from './metric/refs';
import type { OntologyVisualLink, OntologyVisualNode, OntologyVisualPosition } from './layout';
import type { OntologyGraphLayer } from './product';
import OntologyInspector from './Inspector';
import { localizeOntologyIssue } from './issues';
import type { DiagnosticsIndex } from './diagnostics';
import { diagHaloAttrs, diagnosticStroke } from './diagnostics/style';
import type { IssueSeverity } from './diagnostics';
import {
  buildConfirmationIndex,
  classAggregateRefs,
  confirmationBadgeVisual,
  CONFIRMATION_BADGE_HALO_GAP,
  CONFIRMATION_BADGE_RADIUS,
  CONFIRMATION_BADGE_STROKE_WIDTH,
  CONFIRMATION_BADGE_TEXT_COLOR,
  CONFIRMATION_BADGE_TRACK_COLOR,
  CONFIRMATION_CONFIRMED_COLOR,
  metricAggregateRefs,
  relationshipRefsByModel,
  type TAnchorProgress,
} from './confirmations';
import { layoutOntologyGraph, placeBeside, staleIndividualIds } from './layout';
import {
  BOX_SUMMARY_FONT_SIZE,
  BOX_TITLE_FONT_SIZE,
  BOX_TITLE_HEIGHT,
  aggregateViewBoxLinks,
  hugViewBoxes,
  isViewBoxLinkId,
  isViewDecorationId,
  layoutGroupedGraph,
  linkedViewBoxes,
  placeViewBoxTitles,
  viewBoxId,
  viewBoxThumbnail,
  viewGroupIdFromCellId,
  viewGroupSignature,
} from './viewLayout';
import type {
  OntologyGroupedLayout,
  OntologyViewBox,
  OntologyViewBoxLink,
  OntologyViewGroup,
  ViewBoxChipRect,
  ViewBoxLabel,
  ViewBoxTitlePlacement,
  ViewBoxThumb,
} from './viewLayout';
import { clearGraphLayout, loadGraphLayout, saveGraphLayout } from './layoutStore';
import {
  applyViewport,
  createViewportWriter,
  loadGraphViewport,
  VIEWPORT_MAX_ZOOM,
  VIEWPORT_MIN_ZOOM,
  type GraphViewport,
  type ViewportWriter,
} from './workspaceViewStore';
import {
  addOntologyClass,
  addOntologyRelationship,
  OntologyModelError,
  parseOntology,
} from './model';
import { countViewsByClass } from './product';
import { buildDomains, domainGroupId, domainIndividualNames } from './domain';
import { classNameFromNodeId, relationsAmongClasses } from './reuse';
import { bindCanvasGestures } from './wheelGesture';
import { useLocalize } from '~/hooks';
import type {
  OntologyCanvasEntityKind,
  OntologyCanvasPoint,
  OntologyEntityTarget,
  OntologyGraphControls,
  ReuseSelectionSnapshot,
} from './graphTypes';
import { selectionForTarget } from './selection';

export type { OntologyEntityTarget, OntologyGraphControls, ReuseSelectionSnapshot } from './graphTypes';
export { selectionForTarget } from './selection';

interface OntologyGraphProps {
  source: string;
  /** Reuses the host's parse result when it already has one for source. */
  model?: OntologyModel;
  onChange: (source: string) => void;
  /** Used to persist dragged node positions across tab / mode switches. */
  ontologyId?: string | null;
  renderToolbar?: boolean;
  /** When false, selection drawer is not rendered (host can show it elsewhere). */
  renderInspector?: boolean;
  controlsRef?: React.MutableRefObject<OntologyGraphControls | null>;
  onSelectionChange?: (selection: GraphSelection | null) => void;
  onZoomChange?: (zoom: number) => void;
  /** Multi-select classes to reuse into a Product Ontology. */
  reuseMode?: boolean;
  onReuseSelectionChange?: (snapshot: ReuseSelectionSnapshot) => void;
  /** Workspace product-layer mode; defaults to full master graph. */
  graphLayer?: OntologyGraphLayer;
  products?: TOntologyProduct[];
  activeProductId?: string | null;
  /** Single domain to show on the `domain` layer; null hides no domain. */
  activeDomain?: string | null;
  /** Collapse every view box into one entity, keeping only links between views. */
  blackBox?: boolean;
  /** Collapse every domain box into one entity on the `domainOverview` layer. */
  domainBlackBox?: boolean;
  /** When set, draw top-level metric capsules and their fact/dimension edges. */
  metricLayer?: false | 'related' | 'all';
  /** Structured validation markers (halo / badges); null when inactive. */
  diagnostics?: DiagnosticsIndex | null;
  /** 口径核对明细与汇总，用于在类/指标/标准节点右下角画汇总角标。 */
  confirmations?: TOntologyConfirmation[] | null;
  confirmationSummary?: TOntologyConfirmationSummary | null;
  /** 是否显示核验情况（角标与详情标题比例）；默认显示。 */
  showConfirmations?: boolean;
  /** Blocks graph mutations (legacy documents stay read-only until migrated). */
  readOnly?: boolean;
  /** Double-click on a metric capsule. */
  onMetricOpen?: (name: string) => void;
  /** Double-click on a standard node. */
  onStandardOpen?: (name: string) => void;
  /** Double-click on an individual node. */
  onIndividualOpen?: (name: string) => void;
  /** Two class nodes were connected. Host opens the relationship dialog. */
  onRelationshipConnect?: (from: string, to: string) => void;
  /** Double-click on an existing relationship edge. */
  onRelationshipOpen?: (definitionName: string) => void;
  /** Double-click on a view box; opens that view. */
  onViewOpen?: (viewId: string) => void;
  /** When set, the next graph rebuild keeps the current zoom and pan. */
  preserveViewportRef?: { current: boolean };
  /** When set, Add class opens the host dialog instead of inserting a placeholder class. */
  onAddClass?: (at?: OntologyCanvasPoint) => void;
  /** Canvas menu: create a top-level metric. Shown only on the metric layer. */
  onAddMetric?: (at?: OntologyCanvasPoint) => void;
  /** Canvas menu: create a top-level standard. Shown only on the metric layer. */
  onAddStandard?: (at?: OntologyCanvasPoint) => void;
  /** Canvas menu: create a top-level individual. */
  onAddIndividual?: (at?: OntologyCanvasPoint) => void;
}

interface VisualGraph {
  nodes: OntologyVisualNode[];
  links: OntologyVisualLink[];
  classes: Map<string, OntologyClass>;
  relationships: Map<string, OntologyRelationship>;
}

// Morandi palette (low chroma, grey undertone). Keep in sync with tailwind.config.js.
const CLASS_FILL = '#E3EBF2';
const CLASS_STROKE = '#527FAE';
const CLASS_TEXT = '#363B42';
const CLASS_STROKE_WIDTH = 2;
const EXTERNAL_FILL = '#f7f7f5';
const EXTERNAL_TEXT = '#5B6167';
const MUTED_TEXT = '#5B6167';
const RELATIONSHIP_STROKE = '#7E8D98';
const INHERITANCE_STROKE = '#9AA6AE';
const SELECTED_STROKE = '#6B8C74';
const SELECTED_FILL = '#DDE7DB';
const REUSE_SELECTED_FILL = '#F2DFE2';
const REUSE_SELECTED_STROKE = '#B0697A';
const HOVER_FILL = '#F8EBDC';
const HOVER_STROKE = '#DCA570';
const METRIC_FILL = '#FDE8DF';
const METRIC_STROKE = '#A05D45';
const NON_INSTANTIABLE_DASH = '5 4';
const METRIC_NODE_WIDTH = 148;
const METRIC_NODE_HEIGHT = 32;
const STANDARD_FILL = '#ECECE8';
const STANDARD_STROKE = '#7E8D98';
const STANDARD_TEXT = '#4A4F55';
const INDIVIDUAL_FILL = '#E4EFE8';
const INDIVIDUAL_STROKE = '#5E8A6E';
const INDIVIDUAL_TEXT = '#2F4F3C';
/** Individuals are circles like classes, but smaller so the two read apart at a glance. */
const INDIVIDUAL_NODE_SIZE = 56;
const HIGHLIGHT_TEXT = '#363B42';
const NODE_SIZE = 88;
/**
 * Ring drawn around entities that an existing view already covers.
 * Muted brick / terracotta red on purpose: it contrasts with the blue class
 * outline and stays clear of the sage / rose / amber accents used elsewhere.
 */
const VIEW_RING_STROKE = '#CE6E58';
const VIEW_RING_GAP = 6;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;

function classNodeId(name: string): string {
  return `ontology-class:${encodeURIComponent(name)}`;
}

function relationshipEdgeId(relationship: OntologyRelationship): string {
  return `ontology-edge:${relationship.id}`;
}

function ownerName(target: OntologyEntityTarget): string | null {
  if (target.kind === 'property' || target.kind === 'function') {
    return target.owner;
  }
  return null;
}

const METRIC_NODE_PREFIX = 'ontology-metric:';
const STANDARD_NODE_PREFIX = 'ontology-standard:';
const INDIVIDUAL_NODE_PREFIX = 'ontology-individual:';
const METRIC_EDGE_PREFIX = 'ontology-metric-edge:';
const STANDARD_EDGE_PREFIX = 'ontology-standard-edge:';
const INDIVIDUAL_EDGE_PREFIX = 'ontology-individual-edge:';
const DOUBLE_CLICK_MS = 400;

function metricNodeId(name: string): string {
  return `${METRIC_NODE_PREFIX}${encodeURIComponent(name)}`;
}

function standardNodeId(name: string): string {
  return `${STANDARD_NODE_PREFIX}${encodeURIComponent(name)}`;
}

function individualNodeId(name: string): string {
  return `${INDIVIDUAL_NODE_PREFIX}${encodeURIComponent(name)}`;
}

function canvasEntityNodeId(kind: OntologyCanvasEntityKind, name: string): string {
  if (kind === 'class') {
    return classNodeId(name);
  }
  if (kind === 'metric') {
    return metricNodeId(name);
  }
  if (kind === 'individual') {
    return individualNodeId(name);
  }
  return standardNodeId(name);
}

export function entityCellId(target: OntologyEntityTarget): string {
  if (target.kind === 'class') {
    return classNodeId(target.name);
  }
  if (target.kind === 'relationship') {
    return `ontology-edge:${target.id}`;
  }
  if (target.kind === 'metric') {
    return metricNodeId(target.name);
  }
  if (target.kind === 'standard') {
    return standardNodeId(target.name);
  }
  if (target.kind === 'individual') {
    return individualNodeId(target.name);
  }
  const owner = ownerName(target);
  return owner ? classNodeId(owner) : '';
}

/** How many domains each class belongs to (shared classes get a ring). */
function domainCountsByClass(model: OntologyModel): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of model.classes) {
    const labels = new Set(item.labels ?? []);
    if (labels.size > 0) {
      counts.set(item.name, labels.size);
    }
  }
  return counts;
}

function buildVisualGraph(
  model: OntologyModel,
  graphLayer: OntologyGraphLayer = 'full',
  products: TOntologyProduct[] = [],
  activeProductId: string | null = null,
  activeDomain: string | null = null,
): VisualGraph {
  const classes = new Map(model.classes.map((item) => [classNodeId(item.name), item]));
  const relationships = new Map<string, OntologyRelationship>();

  const allowedNames =
    graphLayer === 'product' && activeProductId
      ? new Set(
          products.find((product) => product.id === activeProductId)?.entityNames ?? [],
        )
      : graphLayer === 'domain' && activeDomain
        ? new Set(
            model.classes
              .filter((item) => (item.labels ?? []).includes(activeDomain))
              .map((item) => item.name),
          )
        : null;

  // The full-domain layer draws every entity, like the full ontology view:
  // labelled classes are grouped into domain boxes, the rest stay outside.
  const visibleClasses = allowedNames
    ? model.classes.filter((item) => allowedNames.has(item.name))
    : model.classes;

  /**
   * The overview layer keeps every master entity as a node; entities an
   * existing view already covers are marked with a ring instead of being
   * collapsed into view cards. The domain overview marks shared entities the
   * same way, counting how many domains a class belongs to.
   */
  const viewCountByClass =
    graphLayer === 'overview'
      ? countViewsByClass(products)
      : graphLayer === 'domainOverview'
        ? domainCountsByClass(model)
        : null;

  const nodes: OntologyVisualNode[] = visibleClasses.map((item) => ({
    id: classNodeId(item.name),
    label: item.displayName || item.name,
    width: NODE_SIZE,
    height: NODE_SIZE,
    viewCount: viewCountByClass?.get(item.name) ?? 0,
  }));
  const visibleIds = new Set(nodes.map((node) => node.id));
  const links: OntologyVisualLink[] = model.relationships
    .filter(
      (relationship) =>
        visibleIds.has(classNodeId(relationship.from)) &&
        visibleIds.has(classNodeId(relationship.to)),
    )
    .map((relationship) => {
      const id = relationshipEdgeId(relationship);
      relationships.set(id, relationship);
      return {
        id,
        kind: relationship.kind,
        source: classNodeId(relationship.from),
        target: classNodeId(relationship.to),
        terminal: true,
        label: relationshipLabel(relationship),
      };
    });
  return { nodes, links, classes, relationships };
}

function relationshipLabel(relationship: OntologyRelationship): string {
  return relationship.displayName || relationship.name;
}

function targetFromSelection(selection: GraphSelection): OntologyEntityTarget | null {
  if (selection.kind === 'ontology') {
    return { kind: 'ontology' };
  }
  if (selection.kind === 'class') {
    return { kind: 'class', name: selection.value.name };
  }
  if (selection.kind === 'property') {
    return { kind: 'property', owner: selection.value.owner, name: selection.value.name };
  }
  if (selection.kind === 'relationship') {
    return { kind: 'relationship', id: selection.value.id };
  }
  if (selection.kind === 'function') {
    return { kind: 'function', owner: selection.value.owner, name: selection.value.name };
  }
  if (selection.kind === 'metric') {
    return { kind: 'metric', name: selection.value.name };
  }
  if (selection.kind === 'standard') {
    return { kind: 'standard', name: selection.value.name };
  }
  if (selection.kind === 'individual') {
    return { kind: 'individual', name: selection.value.name };
  }
  return null;
}

type Translate = (key: string, options?: Record<string, string | number>) => string;

function mutationMessage(
  error: Error,
  localize: (key: string, options?: Record<string, string | number>) => string,
): string {
  if (error instanceof OntologyModelError) {
    return localizeOntologyIssue(localize, error.message);
  }
  return localize('com_ui_ontology_graph_change_error');
}

function setPortsVisible(node: import('@antv/x6').Node, visible: boolean): void {
  for (const port of node.getPorts()) {
    if (port.id) {
      node.setPortProp(port.id, 'attrs/circle/opacity', visible ? 1 : 0);
    }
  }
}

function classNodeAttrs(
  item: OntologyClass,
  pointer = false,
  viewCount = 0,
  diagnostic: IssueSeverity | null = null,
  placeholderLabel = '',
) {
  const label = item.displayName || item.name;
  const cursor = pointer ? 'pointer' : undefined;
  return {
    halo: {
      x: -VIEW_RING_GAP,
      y: -VIEW_RING_GAP,
      width: NODE_SIZE + VIEW_RING_GAP * 2,
      height: NODE_SIZE + VIEW_RING_GAP * 2,
      rx: NODE_SIZE / 2 + VIEW_RING_GAP,
      ry: NODE_SIZE / 2 + VIEW_RING_GAP,
      fill: 'none',
      stroke: viewCount > 0 ? VIEW_RING_STROKE : 'none',
      strokeWidth: 2,
    },
    diagHalo: diagHaloAttrs(diagnostic, NODE_SIZE),
    body: {
      width: NODE_SIZE,
      height: NODE_SIZE,
      rx: NODE_SIZE / 2,
      ry: NODE_SIZE / 2,
      fill: item.external ? EXTERNAL_FILL : CLASS_FILL,
      stroke: item.external ? 'none' : CLASS_STROKE,
      strokeWidth: item.external ? 0 : CLASS_STROKE_WIDTH,
      cursor,
    },
    title: {
      text: label,
      refX: '50%',
      refY: item.external ? '44%' : '50%',
      textAnchor: 'middle' as const,
      textVerticalAnchor: 'middle' as const,
      opacity: 1,
      fontSize: 12,
      fontWeight: 600,
      fill: item.external ? EXTERNAL_TEXT : CLASS_TEXT,
      textWrap: { width: NODE_SIZE - 20, height: NODE_SIZE - 20, ellipsis: true },
      cursor,
    },
    referenceStatus: {
      text: item.external ? placeholderLabel : '',
      refX: '50%',
      refY: '63%',
      textAnchor: 'middle' as const,
      textVerticalAnchor: 'middle' as const,
      fontSize: 9,
      fill: EXTERNAL_TEXT,
      pointerEvents: 'none',
    },
  };
}

/** 进度环标记类名：X6 不把 selector 写进 DOM，悬停命中改按类名定位。 */
const CONFIRMATION_BADGE_CLASS = 'onto-confirmation-badge';

/**
 * 画布节点右下角的核验进度角标：一圈按已核比例填充的环形进度（0% 空环、
 * 部分绿弧、100% 整圈），外加白色分隔环从节点底色上分离；无口径时不画。
 * 圆心落在节点图标的右下边界上，随形状（圆/圆角矩形）定位。
 */
function confirmationBadge(
  progress: TAnchorProgress | null,
  cx: number,
  cy: number,
  width: number,
  height: number,
) {
  const radius = CONFIRMATION_BADGE_RADIUS;
  const visual = confirmationBadgeVisual(progress, cx, cy, radius);
  if (!visual) {
    return null;
  }
  const strokeWidth = CONFIRMATION_BADGE_STROKE_WIDTH;
  const haloRadius = radius + strokeWidth / 2 + CONFIRMATION_BADGE_HALO_GAP;
  const progressAttrs = visual.full
    ? { cx, cy, r: radius, fill: 'none', stroke: CONFIRMATION_CONFIRMED_COLOR, strokeWidth }
    : visual.arcPath
      ? {
          d: visual.arcPath,
          fill: 'none',
          stroke: CONFIRMATION_CONFIRMED_COLOR,
          strokeWidth,
          strokeLinecap: 'round' as const,
        }
      : null;
  return {
    markup: [
      { tagName: 'circle', selector: 'confHalo', className: CONFIRMATION_BADGE_CLASS },
      { tagName: 'circle', selector: 'confTrack', className: CONFIRMATION_BADGE_CLASS },
      ...(progressAttrs
        ? [
            {
              tagName: visual.full ? 'circle' : 'path',
              selector: 'confProgress',
              className: CONFIRMATION_BADGE_CLASS,
            },
          ]
        : []),
      ...(visual.checkPath
        ? [{ tagName: 'path', selector: 'confCheck', className: CONFIRMATION_BADGE_CLASS }]
        : []),
      // 数字不是命中目标，故不带命中标识类（CONFIRMATION_BADGE_CLASS 仅供悬停命中定位）。
      ...(visual.label ? [{ tagName: 'text', selector: 'confLabel' }] : []),
    ],
    attrs: {
      // 白色底盘同时充当悬停命中区（覆盖整个角标，含空心的环内）。
      confHalo: {
        cx,
        cy,
        r: haloRadius,
        fill: '#ffffff',
        stroke: 'none',
        pointerEvents: 'all' as const,
      },
      confTrack: {
        cx,
        cy,
        r: radius,
        fill: 'none',
        stroke: CONFIRMATION_BADGE_TRACK_COLOR,
        strokeWidth,
        strokeLinecap: 'round' as const,
        pointerEvents: 'none' as const,
      },
      ...(progressAttrs ? { confProgress: { ...progressAttrs, pointerEvents: 'none' as const } } : {}),
      ...(visual.checkPath
        ? {
            confCheck: {
              d: visual.checkPath,
              fill: 'none',
              stroke: CONFIRMATION_CONFIRMED_COLOR,
              strokeWidth: radius * 0.34,
              strokeLinecap: 'round' as const,
              strokeLinejoin: 'round' as const,
              pointerEvents: 'none' as const,
            },
          }
        : {}),
      // 环心数字：X6 里文本定位只认 refX/refY（与 title/referenceStatus 一致），
      // 用百分比把文字锚到角标圆心；位数多时缩小字号避免溢出，满环用对勾故为 null。
      ...(visual.label
        ? {
            confLabel: {
              refX: `${(cx / width) * 100}%`,
              refY: `${(cy / height) * 100}%`,
              text: visual.label,
              textAnchor: 'middle' as const,
              textVerticalAnchor: 'middle' as const,
              fontSize: confirmationLabelFontSize(visual.label.length, radius, strokeWidth),
              fontWeight: 600,
              fill: CONFIRMATION_BADGE_TEXT_COLOR,
              pointerEvents: 'none' as const,
            },
          }
        : {}),
    },
  };
}

/**
 * 环心数字字号：按位数收缩，保证「已核/应核」落在环内净空（内径 ≈ 2×(r−描边/2)）内。
 * 0.56 为数字/斜杠的平均字宽系数（相对字号），0.92 为留出的安全边距。
 */
function confirmationLabelFontSize(length: number, radius: number, strokeWidth: number): number {
  const innerDiameter = (radius - strokeWidth / 2) * 2;
  return Math.min(7, Math.max(4, (innerDiameter * 0.92) / (length * 0.56)));
}

/** 进度环角标中心：圆取圆周 45°（右下）点，圆角矩形取右下圆角的 45° 边界点。 */
function confirmationBadgeAnchor(
  shape: 'circle' | 'roundRect',
  width: number,
  height: number,
  cornerRadius = 0,
): { cx: number; cy: number } {
  const inset = shape === 'circle' ? width / 2 : cornerRadius;
  const radius = shape === 'circle' ? width / 2 : cornerRadius;
  const baseX = shape === 'circle' ? inset : width - inset;
  const baseY = shape === 'circle' ? inset : height - inset;
  return {
    cx: baseX + radius * Math.SQRT1_2,
    cy: baseY + radius * Math.SQRT1_2,
  };
}

/** Morandi strokes for view group boxes; cycled by box index. */
const VIEW_BOX_STROKES = ['#527FAE', '#6B8C74', '#B0697A', '#C0964E', '#7E8D98', '#8C6BAE'];
/** Collapsed boxes: inset and sizes of the internal mini map. */
const THUMB_INSET = 18;
const THUMB_TOP_GAP = 36;
const THUMB_BOTTOM_GAP = 16;
const THUMB_MARK_WIDTH = 18;
const THUMB_MARK_HEIGHT = 11;

/** SVG attribute values a view box skin can set (X6 accepts exactly these). */
type BoxAttrValue = string | number | boolean | undefined;

interface BoxSkin {
  markup: { tagName: string; selector: string }[];
  attrs: Record<string, Record<string, BoxAttrValue>>;
}

/**
 * Box skin. Collapsed (black-box) boxes are painted opaque and carry a mini map
 * of the classes and links inside the view; expanded ones are a translucent
 * frame whose title bar is the drag handle.
 */
function viewBoxSkin(
  box: OntologyViewBox,
  stroke: string,
  thumb: ViewBoxThumb | null,
  summary: string,
  placement: ViewBoxTitlePlacement,
): BoxSkin {
  const markup: BoxSkin['markup'] = [
    { tagName: 'rect', selector: 'body' },
    { tagName: 'rect', selector: 'header' },
    { tagName: 'rect', selector: 'titleBg' },
    { tagName: 'text', selector: 'title' },
  ];
  const attrs: BoxSkin['attrs'] = {
    body: {
      refWidth: '100%',
      refHeight: '100%',
      x: 0,
      y: 0,
      rx: 14,
      ry: 14,
      fill: stroke,
      fillOpacity: thumb ? 0.12 : 0.06,
      stroke,
      strokeWidth: 1.5,
      pointerEvents: 'none',
    },
    // Only the title bar takes pointer events, so the box can be dragged without
    // swallowing clicks meant for the classes drawn inside it.
    header: {
      refWidth: '100%',
      height: BOX_TITLE_HEIGHT,
      x: 0,
      y: 0,
      rx: 14,
      ry: 14,
      fill: stroke,
      fillOpacity: 0.07,
      stroke: 'none',
      cursor: 'move',
    },
    // Opaque chip, so a title stays readable over another box's frame.
    titleBg: {
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      rx: 8,
      ry: 8,
      fill: '#ffffff',
      fillOpacity: 0.94,
      stroke,
      strokeOpacity: 0.35,
      strokeWidth: 1,
      pointerEvents: 'none',
    },
    title: {
      text: box.title,
      refX: placement.textX,
      refY: placement.titleY,
      textAnchor: placement.textAnchor,
      textVerticalAnchor: 'middle',
      fontSize: BOX_TITLE_FONT_SIZE,
      fontWeight: 700,
      fill: stroke,
      pointerEvents: 'none',
    },
  };
  if (!thumb) {
    return { markup, attrs };
  }

  const panelX = THUMB_INSET;
  const panelY = BOX_TITLE_HEIGHT + THUMB_TOP_GAP;
  const panelWidth = Math.max(24, box.width - THUMB_INSET * 2);
  const panelHeight = Math.max(24, box.height - panelY - THUMB_BOTTOM_GAP);
  const project = (cx: number, cy: number) => ({
    x: panelX + cx * panelWidth,
    y: panelY + cy * panelHeight,
  });

  markup.push({ tagName: 'text', selector: 'summary' }, { tagName: 'rect', selector: 'thumb' });
  attrs.summary = {
    text: summary,
    refX: placement.textX,
    refY: placement.summaryY ?? BOX_TITLE_HEIGHT + 17,
    textAnchor: placement.textAnchor,
    textVerticalAnchor: 'middle',
    fontSize: BOX_SUMMARY_FONT_SIZE,
    fill: stroke,
    fillOpacity: 0.9,
    pointerEvents: 'none',
  };
  attrs.thumb = {
    x: panelX,
    y: panelY,
    width: panelWidth,
    height: panelHeight,
    rx: 10,
    ry: 10,
    fill: '#ffffff',
    fillOpacity: 0.5,
    stroke,
    strokeOpacity: 0.32,
    strokeWidth: 1,
    strokeDasharray: '4 4',
    pointerEvents: 'none',
  };

  // Links first so the class markers sit on top of them.
  thumb.lines.forEach((line, index) => {
    const from = project(line.x1, line.y1);
    const to = project(line.x2, line.y2);
    const selector = `thumb-link-${index}`;
    markup.push({ tagName: 'line', selector });
    attrs[selector] = {
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      stroke: line.inheritance ? INHERITANCE_STROKE : RELATIONSHIP_STROKE,
      strokeWidth: 1.2,
      strokeDasharray: line.inheritance ? '3 2' : undefined,
      pointerEvents: 'none',
    };
  });
  thumb.nodes.forEach((node, index) => {
    const point = project(node.cx, node.cy);
    const selector = `thumb-node-${index}`;
    markup.push({ tagName: 'rect', selector });
    attrs[selector] = {
      x: point.x - THUMB_MARK_WIDTH / 2,
      y: point.y - THUMB_MARK_HEIGHT / 2,
      width: THUMB_MARK_WIDTH,
      height: THUMB_MARK_HEIGHT,
      rx: 3,
      ry: 3,
      fill: CLASS_FILL,
      stroke: node.shared ? VIEW_RING_STROKE : CLASS_STROKE,
      strokeWidth: node.shared ? 1.6 : 1.1,
      pointerEvents: 'none',
    };
  });
  return { markup, attrs };
}

/** Class-node rectangles a title chip must not cover. */
function titleObstacles(
  positions: ReadonlyMap<string, OntologyVisualPosition>,
): ViewBoxChipRect[] {
  return [...positions.values()].map((position) => ({
    x: position.x,
    y: position.y,
    width: NODE_SIZE,
    height: NODE_SIZE,
  }));
}

/** Move an already drawn box title, its chip and summary line to a new placement. */
function applyTitlePlacement(cell: GraphNode, placement: ViewBoxTitlePlacement): void {
  cell.setAttrs({
    titleBg: {
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
    },
    title: {
      refX: placement.textX,
      refY: placement.titleY,
      textAnchor: placement.textAnchor,
    },
  });
  if (placement.summaryY != null) {
    cell.setAttrs({
      summary: {
        refX: placement.textX,
        refY: placement.summaryY,
        textAnchor: placement.textAnchor,
      },
    });
  }
}

/**
 * Draw the view group boxes. Boxes of views that share classes overlap, so the
 * shared classes fall inside the intersection of their frames. Titles are placed
 * together first, so overlapping frames never stack their titles on each other.
 * Returns the labels drawn, for the re-hug pass to reuse.
 */
function addViewDecorations(
  graph: Graph,
  layout: OntologyGroupedLayout,
  links: OntologyVisualLink[],
  collapsed: boolean,
  localize: Translate,
): ViewBoxLabel[] {
  const drawn = layout.boxes.map((box) => {
    const thumb = collapsed
      ? viewBoxThumbnail(box.memberIds, box.sharedIds, links, layout.positions, NODE_SIZE)
      : null;
    const summary = thumb
      ? localize('com_ui_ontology_view_box_summary', {
          entities: thumb.nodes.length,
          relations: thumb.lines.length,
        })
      : '';
    return { box, thumb, summary };
  });
  const labels: ViewBoxLabel[] = drawn.map(({ box, summary }) => ({
    id: box.id,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    title: box.title,
    summary,
  }));
  // Collapsed boxes hide their class nodes, so only expanded frames have obstacles.
  const placements = placeViewBoxTitles(labels, collapsed ? [] : titleObstacles(layout.positions));
  for (const { box, thumb, summary } of drawn) {
    const placement = placements.get(box.id);
    if (!placement) {
      continue;
    }
    const stroke = VIEW_BOX_STROKES[box.colorIndex % VIEW_BOX_STROKES.length];
    const skin = viewBoxSkin(box, stroke, thumb, summary, placement);
    graph.addNode({
      id: box.id,
      zIndex: 0,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      data: { viewDecoration: true },
      markup: skin.markup,
      attrs: skin.attrs,
    });
  }
  return labels;
}

/**
 * Replace the class-level graph with box-level links: a class inside a box
 * stands for its boxes, so only the links that cross a view boundary survive.
 */
function addViewBoxLinks(
  graph: Graph,
  boxLinks: OntologyViewBoxLink[],
  localize: Translate,
): void {
  for (const link of boxLinks) {
    if (!graph.getCellById(link.source) || !graph.getCellById(link.target)) {
      continue;
    }
    const shared = link.kind === 'shared';
    const inheritance = link.kind === 'inheritance';
    const text = shared
      ? link.count > 1
        ? localize('com_ui_ontology_view_box_shared_link_count', { count: link.count })
        : localize('com_ui_ontology_view_box_shared_link')
      : link.count > 1
        ? `${link.label} ×${link.count}`
        : link.label;
    graph.addEdge({
      id: link.id,
      zIndex: 4,
      source: { cell: link.source },
      target: { cell: link.target },
      connectionPoint: shared ? 'center' : 'boundary',
      connector: { name: 'normal' },
      attrs: {
        line: {
          stroke: shared ? VIEW_RING_STROKE : inheritance ? INHERITANCE_STROKE : RELATIONSHIP_STROKE,
          strokeWidth: shared ? 1.6 : 1.4,
          strokeDasharray: shared ? '6 4' : inheritance ? '5 4' : undefined,
          targetMarker: shared ? undefined : { name: 'block', width: 8, height: 6 },
          cursor: 'default',
        },
      },
      labels: [
        {
          position: 0.5,
          attrs: {
            label: { text, fill: shared ? VIEW_RING_STROKE : MUTED_TEXT, fontSize: 10, fontWeight: 600 },
            body: {
              ref: 'label',
              fill: '#ffffff',
              stroke: 'none',
              rx: 4,
              ry: 4,
              refWidth: '120%',
              refHeight: '150%',
              refX: '-10%',
              refY: '-25%',
            },
          },
        },
      ],
    });
  }
}

/**
 * Hide everything a collapsed overview should not show: classes that live in a
 * view, the class-level links between them (replaced by the box links) and the
 * metric / standard layer, which is anchored on those classes.
 */
function hideCollapsedCells(
  graph: Graph,
  layout: OntologyGroupedLayout,
  links: OntologyVisualLink[],
): void {
  const boxed = new Set<string>();
  for (const box of layout.boxes) {
    for (const id of box.memberIds) {
      boxed.add(id);
    }
  }
  for (const id of boxed) {
    graph.getCellById(id)?.hide();
  }
  for (const link of links) {
    if (boxed.has(link.source) || boxed.has(link.target)) {
      graph.getCellById(link.id)?.hide();
    }
  }
  for (const cell of graph.getCells()) {
    if (
      cell.id.startsWith(METRIC_NODE_PREFIX) ||
      cell.id.startsWith(STANDARD_NODE_PREFIX) ||
      cell.id.startsWith(INDIVIDUAL_NODE_PREFIX) ||
      cell.id.startsWith(METRIC_EDGE_PREFIX) ||
      cell.id.startsWith(STANDARD_EDGE_PREFIX) ||
      cell.id.startsWith(INDIVIDUAL_EDGE_PREFIX)
    ) {
      cell.hide();
    }
  }
}

/** Drop previously drawn view decoration cells before a re-layout. */
function removeViewDecorations(graph: Graph): void {
  const stale = graph
    .getCells()
    .filter((cell) => isViewDecorationId(cell.id) || isViewBoxLinkId(cell.id));
  for (const cell of stale) {
    graph.removeCell(cell);
  }
}

/**
 * Grouped overviews lay out the view boxes first and the nodes second; other
 * layers keep the original flat layout.
 */
function computeGraphLayout(
  nodes: OntologyVisualNode[],
  links: OntologyVisualLink[],
  groups: OntologyViewGroup[],
  previous: ReadonlyMap<string, OntologyVisualPosition>,
): OntologyGroupedLayout {
  if (groups.length === 0) {
    return { positions: layoutOntologyGraph(nodes, links, previous), boxes: [] };
  }
  return layoutGroupedGraph(nodes, links, groups, { previous });
}

interface VisualIndex {
  linkById: Map<string, OntologyVisualLink>;
  adjacency: Map<string, { neighborIds: string[]; edgeIds: string[] }>;
}

const EMPTY_INDEX: VisualIndex = { linkById: new Map(), adjacency: new Map() };

function buildAdjacency(
  links: OntologyVisualLink[],
): Map<string, { neighborIds: string[]; edgeIds: string[] }> {
  const draft = new Map<string, { neighborIds: Set<string>; edgeIds: Set<string> }>();
  const ensure = (id: string) => {
    let entry = draft.get(id);
    if (!entry) {
      entry = { neighborIds: new Set(), edgeIds: new Set() };
      draft.set(id, entry);
    }
    return entry;
  };
  for (const link of links) {
    const source = ensure(link.source);
    const target = ensure(link.target);
    source.neighborIds.add(link.target);
    source.edgeIds.add(link.id);
    target.neighborIds.add(link.source);
    target.edgeIds.add(link.id);
  }
  const adjacency = new Map<string, { neighborIds: string[]; edgeIds: string[] }>();
  for (const [id, entry] of draft) {
    adjacency.set(id, {
      neighborIds: [...entry.neighborIds],
      edgeIds: [...entry.edgeIds],
    });
  }
  return adjacency;
}

function highlightCell(
  cell: Cell,
  index: VisualIndex,
  mode: 'focus' | 'reuse' | 'hover' = 'focus',
): void {
  if (isViewDecorationId(cell.id) || isViewBoxLinkId(cell.id)) {
    return;
  }
  if (cell.isNode()) {
    const stroke =
      mode === 'hover' ? HOVER_STROKE : mode === 'reuse' ? REUSE_SELECTED_STROKE : SELECTED_STROKE;
    const fill =
      mode === 'hover' ? HOVER_FILL : mode === 'reuse' ? REUSE_SELECTED_FILL : SELECTED_FILL;
    cell.attr('body/stroke', stroke);
    cell.attr('body/strokeWidth', mode === 'hover' ? 3.5 : 3);
    cell.attr('body/fill', fill);
    cell.attr('title/fill', HIGHLIGHT_TEXT);
    return;
  }
  const link = index.linkById.get(cell.id);
  const stroke =
    mode === 'hover' ? HOVER_STROKE : mode === 'reuse' ? REUSE_SELECTED_STROKE : SELECTED_STROKE;
  cell.attr('line/stroke', stroke);
  cell.attr('line/strokeWidth', link?.kind === 'inheritance' ? 2.25 : 2.75);
}

function clearCellHighlight(cell: Cell, index: VisualIndex): void {
  if (isViewDecorationId(cell.id) || isViewBoxLinkId(cell.id)) {
    return;
  }
  if (cell.isNode()) {
    const data = cell.getData() as {
      defaultFill?: string;
      kind?: string;
      diagnosticSeverity?: IssueSeverity | null;
    } | null;
    const kindStroke =
      data?.kind === 'metric'
        ? METRIC_STROKE
        : data?.kind === 'standard'
          ? STANDARD_STROKE
          : data?.kind === 'individual'
            ? INDIVIDUAL_STROKE
            : CLASS_STROKE;
    const kindText =
      data?.kind === 'metric'
        ? '#7A3B2E'
        : data?.kind === 'standard'
          ? STANDARD_TEXT
          : data?.kind === 'individual'
            ? INDIVIDUAL_TEXT
            : CLASS_TEXT;
    cell.attr('body/stroke', kindStroke);
    cell.attr(
      'body/strokeWidth',
      data?.kind === 'metric' || data?.kind === 'standard' || data?.kind === 'individual'
        ? 1.5
        : CLASS_STROKE_WIDTH,
    );
    cell.attr('body/strokeDasharray', '');
    cell.attr('body/opacity', 1);
    cell.attr('body/fill', data?.defaultFill ?? CLASS_FILL);
    cell.attr('title/fill', kindText);
    const capsule = data?.kind === 'metric' || data?.kind === 'standard';
    const width =
      data?.kind === 'individual' ? INDIVIDUAL_NODE_SIZE : capsule ? METRIC_NODE_WIDTH : NODE_SIZE;
    const height =
      data?.kind === 'individual' ? INDIVIDUAL_NODE_SIZE : capsule ? METRIC_NODE_HEIGHT : NODE_SIZE;
    cell.attr(
      'diagHalo',
      diagHaloAttrs(data?.diagnosticSeverity ?? null, width, height, data?.kind !== 'standard'),
    );
    return;
  }
  const link = index.linkById.get(cell.id);
  const edgeData = cell.getData() as { diagnosticSeverity?: IssueSeverity | null } | null;
  const edgeStroke =
    diagnosticStroke(edgeData?.diagnosticSeverity) ??
    (link?.kind === 'inheritance' ? INHERITANCE_STROKE : RELATIONSHIP_STROKE);
  cell.attr('line/stroke', edgeStroke);
  cell.attr(
    'line/strokeWidth',
    edgeData?.diagnosticSeverity
      ? link?.kind === 'inheritance'
        ? 1.75
        : 2
      : link?.kind === 'inheritance'
        ? 1.25
        : 1.5,
  );
}

function highlightNeighborhood(graph: Graph, nodeId: string, index: VisualIndex): void {
  const neighborhood = index.adjacency.get(nodeId);
  const nodeIds = [nodeId, ...(neighborhood?.neighborIds ?? [])];
  const edgeIds = neighborhood?.edgeIds ?? [];
  for (const id of [...nodeIds, ...edgeIds]) {
    const cell = graph.getCellById(id);
    if (cell) {
      highlightCell(cell, index, 'hover');
    }
  }
}

function highlightMetricContext(graph: Graph, metric: OntologyMetric, declaredDimensions: ReadonlySet<string>): void {
  const facts = new Set(metric.facts);
  const dimensions = new Set(
    [...metric.dimensions, ...metric.timeDimensions]
      .filter((ref) => declaredDimensions.has(ref))
      .map(dimensionClassName),
  );
  for (const cell of graph.getNodes()) {
    const name = classNameFromNodeId(cell.id);
    if (name) {
      const isFact = facts.has(name);
      const isDimension = !isFact && dimensions.has(name);
      cell.attr('body/opacity', isFact || isDimension ? 1 : 0.28);
      if (isFact || isDimension) {
        cell.attr('body/stroke', METRIC_STROKE);
        cell.attr('body/strokeWidth', isFact ? 3 : 2);
        cell.attr('body/strokeDasharray', isDimension ? '5 4' : '');
        cell.attr('body/fill', METRIC_FILL);
        cell.attr('title/fill', HIGHLIGHT_TEXT);
      }
    }
    if (cell.id === metricNodeId(metric.name)) {
      cell.attr('body/stroke', METRIC_STROKE);
      cell.attr('body/strokeWidth', 2);
    }
    if (cell.id.startsWith(STANDARD_NODE_PREFIX) && metric.judgedBy.some((name) => standardNodeId(name) === cell.id)) {
      cell.attr('body/stroke', STANDARD_STROKE);
      cell.attr('body/strokeWidth', 2);
      cell.attr('body/opacity', 1);
    }
  }
}

function highlightRelationshipContext(
  graph: Graph,
  relationship: OntologyRelationship,
  index: VisualIndex,
): void {
  for (const id of [
    relationshipEdgeId(relationship),
    classNodeId(relationship.from),
    classNodeId(relationship.to),
  ]) {
    const cell = graph.getCellById(id);
    if (cell) {
      highlightCell(cell, index);
    }
  }
}

function metricLayerMembers(
  model: OntologyModel,
  metricLayer: 'related' | 'all',
  selection: GraphSelection | null,
  visibleClassNames: Set<string> | null = null,
): { layerMetrics: OntologyMetric[]; layerStandards: OntologyStandard[] } {
  const metricCandidates =
    metricLayer === 'related' && selection?.kind === 'class'
      ? metricsReferencingClass(model, selection.value.name)
          .filter((item) => item.role === 'fact')
          .map((item) => item.metric)
      : metricLayer === 'related' && selection?.kind === 'metric'
        ? model.metrics.filter((item) => item.name === selection.value.name)
        : metricLayer === 'related' && selection?.kind === 'standard'
          ? metricsJudgedBy(model, selection.value.name)
          : model.metrics;
  // On a filtered view, only metrics anchored on one of its classes can be drawn;
  // the rest would show up as orphan nodes stacked on the top-left corner.
  const anchored = visibleClassNames ? metricsWithinClasses(model, visibleClassNames) : null;
  const layerMetrics = anchored
    ? metricCandidates.filter((metric) => anchored.includes(metric))
    : metricCandidates;
  const standardCandidates =
    metricLayer === 'related' &&
    (selection?.kind === 'class' || selection?.kind === 'metric' || selection?.kind === 'standard')
      ? selection.kind === 'standard'
        ? model.standards.filter((item) => item.name === selection.value.name)
        : model.standards.filter((item) =>
            layerMetrics.some((metric) => metric.judgedBy.includes(item.name)),
          )
      : model.standards;
  const layerStandards = anchored
    ? standardCandidates.filter(
        (standard) =>
          layerMetrics.some((metric) => metric.judgedBy.includes(standard.name)) ||
          (selection?.kind === 'standard' && selection.value.name === standard.name),
      )
    : standardCandidates;
  return { layerMetrics, layerStandards };
}

/** Hang each metric on its fact class and each standard on the metric that cites it. */
function assignMetricPositions(input: {
  positions: Map<string, OntologyVisualPosition>;
  model: OntologyModel;
  metricLayer: 'related' | 'all';
  selection: GraphSelection | null;
  classNodes: OntologyVisualNode[];
  visibleClassNames: Set<string> | null;
}): { layerMetrics: OntologyMetric[]; layerStandards: OntologyStandard[] } {
  const { positions, model, metricLayer, selection, classNodes, visibleClassNames } = input;
  const declaredDimensions = declaredDimensionReferences(model);
  const { layerMetrics, layerStandards } = metricLayerMembers(
    model,
    metricLayer,
    selection,
    visibleClassNames,
  );
  const occupiedCenters: OntologyVisualPosition[] = [];
  for (const node of classNodes) {
    const stored = positions.get(node.id);
    if (!stored) {
      continue;
    }
    occupiedCenters.push({
      x: stored.x + node.width / 2,
      y: stored.y + node.height / 2,
    });
  }
  for (const individual of model.individuals) {
    const stored = positions.get(individualNodeId(individual.name));
    if (!stored) {
      continue;
    }
    occupiedCenters.push({
      x: stored.x + INDIVIDUAL_NODE_SIZE / 2,
      y: stored.y + INDIVIDUAL_NODE_SIZE / 2,
    });
  }
  const metricSize = { width: METRIC_NODE_WIDTH, height: METRIC_NODE_HEIGHT };
  const remember = (position: OntologyVisualPosition) => {
    occupiedCenters.push({
      x: position.x + METRIC_NODE_WIDTH / 2,
      y: position.y + METRIC_NODE_HEIGHT / 2,
    });
  };
  const pending = [...layerMetrics];
  const placedNames = new Set<string>();
  while (pending.length > 0) {
    const readyIndex = pending.findIndex(
      (metric) =>
        metric.derivedFrom.length === 0 ||
        metric.derivedFrom.some((name) => placedNames.has(name)) ||
        metric.facts.some((name) => positions.has(classNodeId(name))) ||
        [...metric.dimensions, ...metric.timeDimensions].some((reference) =>
          declaredDimensions.has(reference) && positions.has(classNodeId(dimensionClassName(reference)))),
    );
    const metric = pending.splice(readyIndex === -1 ? 0 : readyIndex, 1)[0];
    if (!metric) {
      break;
    }
    const stored = positions.get(metricNodeId(metric.name));
    const factName =
      metric.facts.find((name) => positions.has(classNodeId(name))) ??
      [...metric.dimensions, ...metric.timeDimensions]
        .filter((reference) => declaredDimensions.has(reference))
        .map((reference) => dimensionClassName(reference))
        .find((name) => positions.has(classNodeId(name)));
    const factPosition = factName ? positions.get(classNodeId(factName)) : undefined;
    const derivedPosition = metric.derivedFrom
      .map((name) => positions.get(metricNodeId(name)))
      .find((item): item is OntologyVisualPosition => Boolean(item));
    const placed = stored
      ? null
      : placeBeside(
          factPosition ?? derivedPosition ?? { x: 72, y: 72 },
          factPosition ? { width: NODE_SIZE, height: NODE_SIZE } : metricSize,
          metricSize,
          occupiedCenters,
        );
    const position = stored ?? placed?.position ?? { x: 72, y: 72 };
    positions.set(metricNodeId(metric.name), position);
    placedNames.add(metric.name);
    remember(position);
  }
  for (const standard of layerStandards) {
    const owners = layerMetrics.filter((metric) => metric.judgedBy.includes(standard.name));
    const anchor = owners
      .map((metric) => positions.get(metricNodeId(metric.name)))
      .find((item): item is OntologyVisualPosition => Boolean(item));
    const stored = positions.get(standardNodeId(standard.name));
    const placed = stored
      ? null
      : placeBeside(anchor ?? { x: 72, y: 200 }, metricSize, metricSize, occupiedCenters);
    const position = stored ?? placed?.position ?? { x: 72, y: 200 };
    positions.set(standardNodeId(standard.name), position);
    remember(position);
  }
  return { layerMetrics, layerStandards };
}

/** Hang each individual beside its type class. Missing types stay at a fallback slot. */
function assignIndividualPositions(input: {
  positions: Map<string, OntologyVisualPosition>;
  individuals: OntologyIndividual[];
  classNodes: OntologyVisualNode[];
}): void {
  const { positions, individuals, classNodes } = input;
  const occupiedCenters: OntologyVisualPosition[] = [];
  for (const node of classNodes) {
    const stored = positions.get(node.id);
    if (!stored) {
      continue;
    }
    occupiedCenters.push({
      x: stored.x + node.width / 2,
      y: stored.y + node.height / 2,
    });
  }
  const size = { width: INDIVIDUAL_NODE_SIZE, height: INDIVIDUAL_NODE_SIZE };
  for (const individual of individuals) {
    const stored = positions.get(individualNodeId(individual.name));
    const classPosition = positions.get(classNodeId(individual.typeRef));
    const placed = stored
      ? null
      : placeBeside(
          classPosition ?? { x: 72, y: 280 },
          classPosition ? { width: NODE_SIZE, height: NODE_SIZE } : size,
          size,
          occupiedCenters,
        );
    const position = stored ?? placed?.position ?? { x: 72, y: 280 };
    positions.set(individualNodeId(individual.name), position);
    occupiedCenters.push({
      x: position.x + INDIVIDUAL_NODE_SIZE / 2,
      y: position.y + INDIVIDUAL_NODE_SIZE / 2,
    });
  }
}

export default function OntologyGraph({
  source,
  model: suppliedModel,
  onChange,
  ontologyId = null,
  renderToolbar = true,
  renderInspector = false,
  controlsRef,
  onSelectionChange,
  onZoomChange,
  reuseMode = false,
  onReuseSelectionChange,
  graphLayer = 'full',
  products = [],
  activeProductId = null,
  activeDomain = null,
  blackBox = false,
  domainBlackBox = false,
  metricLayer = false,
  diagnostics: diagnosticsIndex = null,
  confirmations = null,
  confirmationSummary = null,
  showConfirmations = true,
  readOnly = false,
  onMetricOpen,
  onStandardOpen,
  onIndividualOpen,
  onRelationshipConnect,
  onRelationshipOpen,
  onViewOpen,
  onAddClass,
  onAddMetric,
  onAddStandard,
  onAddIndividual,
  preserveViewportRef,
}: OntologyGraphProps) {
  const localize = useLocalize();
  /** Domain overview keeps its own collapse switch, independent of product views. */
  const effectiveBlackBox = graphLayer === 'domainOverview' ? domainBlackBox : blackBox;
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const savedViewportRef = useRef<{ zoom: number; tx: number; ty: number } | null>(null);
  const viewportRef = useRef<GraphViewport | null>(null);
  const viewportWriterRef = useRef<ViewportWriter | null>(null);
  const layoutKey = useMemo(
    () => ({
      ontologyId: ontologyId ?? '',
      graphLayer,
      activeProductId,
      // The domain segment is only meaningful on the single-domain layer; keeping
      // it out elsewhere preserves the existing localStorage keys for other layers.
      activeDomain: graphLayer === 'domain' ? activeDomain : null,
    }),
    [activeDomain, activeProductId, graphLayer, ontologyId],
  );
  const positionsRef = useRef(new Map<string, OntologyVisualPosition>());
  /** Last laid-out type class per individual; a change drops its cached position. */
  const individualTypeRefsRef = useRef(new Map<string, string>());
  const layoutKeyRef = useRef(layoutKey);
  /** Grouping fingerprint of the last grouped layout; `null` = not yet known. */
  const viewSignatureRef = useRef<string | null>(null);
  /** View boxes currently drawn, used to resolve the boxes linked to a drag. */
  const viewBoxesRef = useRef<OntologyViewBox[]>([]);
  /** Last known position of every box, used to turn a drag into a delta. */
  const viewBoxOriginRef = useRef(new Map<string, OntologyVisualPosition>());
  /** Title / summary text of every drawn box, reused when the boxes are re-hugged. */
  const viewBoxLabelsRef = useRef<ViewBoxLabel[]>([]);
  /** Whether the drawn boxes are collapsed, so their class nodes are hidden. */
  const viewBoxCollapsedRef = useRef(false);
  /** Set while the boxes are repositioned programmatically, to mute their events. */
  const viewBoxSuppressRef = useRef(false);
  /** Set while a box drag moves its classes, so the node moves cannot re-hug the box. */
  const viewBoxDraggingRef = useRef(false);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const model = useMemo(() => suppliedModel ?? parseOntology(source), [source, suppliedModel]);
  const confirmationIndex = useMemo(
    () => buildConfirmationIndex(confirmations, confirmationSummary),
    [confirmations, confirmationSummary],
  );
  /** 类/指标节点汇总时并入的「名下关系/标准说明」锚点，和侧栏实体行的分母口径一致。 */
  const classRelationshipRefs = useMemo(() => classAggregateRefs(model), [model]);
  const metricStandardRefs = useMemo(() => metricAggregateRefs(model), [model]);
  /** 关系 id → anchor.ref 候选，供关系选中时算进度。 */
  const relationshipRefs = useMemo(() => relationshipRefsByModel(model), [model]);
  const declaredDimensions = useMemo(() => declaredDimensionReferences(model), [model]);
  const declaredDimensionsRef = useRef(declaredDimensions);
  declaredDimensionsRef.current = declaredDimensions;
  const visualGraph = useMemo(
    () => buildVisualGraph(model, graphLayer, products, activeProductId, activeDomain),
    [activeDomain, activeProductId, graphLayer, model, products],
  );
  /**
   * Every view becomes a group box on the overview layer. Members are the class
   * nodes the view covers, so classes used by several views can be detected.
   */
  const viewGroups = useMemo<OntologyViewGroup[]>(() => {
    if (graphLayer === 'overview' && products.length > 0) {
      return products.map((product) => ({
        id: product.id,
        title: product.name,
        memberIds: [...new Set(product.entityNames)].map(classNodeId),
      }));
    }
    if (graphLayer === 'domainOverview') {
      return buildDomains(model).map((domain) => ({
        id: domainGroupId(domain.name),
        title: domain.name,
        memberIds: domain.classNames.map(classNodeId),
      }));
    }
    return [];
  }, [graphLayer, model, products]);
  /**
   * A view draws a filtered slice of the master classes, so its metric layer has to
   * be filtered the same way. `null` means "no filter" (overview / full graph).
   */
  const visibleClassNames = useMemo(() => {
    if (graphLayer !== 'product' || !activeProductId) {
      return null;
    }
    const names = new Set<string>();
    for (const node of visualGraph.nodes) {
      const item = visualGraph.classes.get(node.id);
      if (item) {
        names.add(item.name);
      }
    }
    return names;
  }, [activeProductId, graphLayer, visualGraph]);

  /** Individuals the active domain covers: own label or owning class label. */
  const visibleDomainIndividuals = useMemo(() => {
    if (graphLayer !== 'domain' || !activeDomain) {
      return null;
    }
    return new Set(domainIndividualNames(model, activeDomain));
  }, [activeDomain, graphLayer, model]);

  const persistPositions = useCallback(() => {
    if (!layoutKeyRef.current.ontologyId) {
      return;
    }
    saveGraphLayout(layoutKeyRef.current, positionsRef.current);
  }, []);

  /**
   * Redraw the view boxes and remember them so drags can resolve the links. In
   * black-box mode the class graph is replaced by links between the boxes.
   */
  const applyViewDecorations = useCallback(
    (graph: Graph, layout: OntologyGroupedLayout, blackBox: boolean) => {
      const links = visualGraphRef.current.links;
      // Collapsing only means something where the view boxes are drawn.
      const collapsing = blackBox && layout.boxes.length > 0;
      removeViewDecorations(graph);
      viewBoxLabelsRef.current = addViewDecorations(graph, layout, links, collapsing, localize);
      viewBoxCollapsedRef.current = collapsing;
      if (collapsing) {
        addViewBoxLinks(graph, aggregateViewBoxLinks(links, layout.boxes), localize);
        hideCollapsedCells(graph, layout, links);
      }
      viewBoxesRef.current = layout.boxes;
      viewBoxOriginRef.current = new Map(
        layout.boxes.map((box) => [box.id, { x: box.x, y: box.y }]),
      );
    },
    [localize],
  );

  /**
   * Drag a view box: the classes inside it follow, and so does every box linked
   * through a shared class, so dragging one intersecting view drags them all.
   */
  const moveDraggedViewBox = useCallback((graph: Graph, box: GraphNode) => {
    const next = box.position();
    const previous = viewBoxOriginRef.current.get(box.id);
    viewBoxOriginRef.current.set(box.id, next);
    if (!previous) {
      return;
    }
    const dx = next.x - previous.x;
    const dy = next.y - previous.y;
    if (dx === 0 && dy === 0) {
      return;
    }
    const linked = linkedViewBoxes(viewBoxesRef.current, box.id);
    const nodeIds = new Set<string>();
    for (const item of linked) {
      for (const id of item.memberIds) {
        nodeIds.add(id);
      }
    }
    viewBoxDraggingRef.current = true;
    try {
      for (const item of linked) {
        if (item.id === box.id) {
          continue;
        }
        const cell = graph.getCellById(item.id);
        if (cell && cell.isNode()) {
          const position = cell.position();
          // Record the new origin first so the nested position event is a no-op.
          viewBoxOriginRef.current.set(item.id, { x: position.x + dx, y: position.y + dy });
          cell.position(position.x + dx, position.y + dy);
        }
      }
      for (const id of nodeIds) {
        const cell = graph.getCellById(id);
        if (cell && cell.isNode()) {
          const position = cell.position();
          cell.position(position.x + dx, position.y + dy);
        }
      }
    } finally {
      viewBoxDraggingRef.current = false;
    }
    // Keep the cached frames in step with the drag, so the blank-area click
    // hit-test resolves against the dragged position rather than the old one.
    const moved = new Set(linked.map((item) => item.id));
    viewBoxesRef.current = viewBoxesRef.current.map((box) =>
      moved.has(box.id) ? { ...box, x: box.x + dx, y: box.y + dy } : box,
    );
  }, []);

  /**
   * Re-hug the view boxes around the current node positions, so a class dragged
   * past its frame is wrapped again instead of sitting outside the box.
   */
  const refreshViewBoxes = useCallback(() => {
    const graph = graphRef.current;
    // A box drag moves its own classes; re-hugging then would fight the drag.
    if (!graph || viewBoxDraggingRef.current || viewBoxesRef.current.length === 0) {
      return;
    }
    const boxes = hugViewBoxes(
      visualGraphRef.current.nodes,
      viewGroupsRef.current,
      positionsRef.current,
    );
    const drawn = new Map(viewBoxesRef.current.map((box) => [box.id, box]));
    viewBoxSuppressRef.current = true;
    try {
      for (const box of boxes) {
        const cell = graph.getCellById(box.id);
        if (!cell || !cell.isNode()) {
          continue;
        }
        const current = drawn.get(box.id);
        if (
          current &&
          current.x === box.x &&
          current.y === box.y &&
          current.width === box.width &&
          current.height === box.height
        ) {
          continue;
        }
        viewBoxOriginRef.current.set(box.id, { x: box.x, y: box.y });
        cell.position(box.x, box.y);
        cell.resize(box.width, box.height);
      }
      viewBoxesRef.current = boxes;
      // The frames moved, so their titles may have to move with them.
      const labels: ViewBoxLabel[] = boxes.map((box) => ({
        id: box.id,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        title: box.title,
        summary: viewBoxLabelsRef.current.find((label) => label.id === box.id)?.summary ?? '',
      }));
      const placements = placeViewBoxTitles(
        labels,
        viewBoxCollapsedRef.current ? [] : titleObstacles(positionsRef.current),
      );
      for (const [id, placement] of placements) {
        const cell = graph.getCellById(id);
        if (cell && cell.isNode()) {
          applyTitlePlacement(cell, placement);
        }
      }
      viewBoxLabelsRef.current = labels;
    } finally {
      viewBoxSuppressRef.current = false;
    }
  }, []);

  const pendingPlaceRef = useRef<{
    kind: OntologyCanvasEntityKind;
    name: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const viewportSettledRef = useRef(true);

  const pinEntity = useCallback((kind: OntologyCanvasEntityKind, name: string, at: OntologyCanvasPoint) => {
    pendingPlaceRef.current = {
      kind,
      name,
      clientX: at.clientX,
      clientY: at.clientY,
    };
  }, []);

  const moveEntity = useCallback(
    (kind: OntologyCanvasEntityKind, from: string, to: string) => {
      if (from === to) {
        return;
      }
      const position = positionsRef.current.get(canvasEntityNodeId(kind, from));
      if (!position) {
        return;
      }
      positionsRef.current.delete(canvasEntityNodeId(kind, from));
      positionsRef.current.set(canvasEntityNodeId(kind, to), position);
      persistPositions();
    },
    [persistPositions],
  );

  const schedulePersistPositions = useCallback(() => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistPositions();
    }, 200);
  }, [persistPositions]);

  useEffect(() => {
    viewportWriterRef.current?.flush();
    layoutKeyRef.current = layoutKey;
    positionsRef.current = loadGraphLayout(layoutKey);
    viewSignatureRef.current = null;
    viewportRef.current = loadGraphViewport(layoutKey);
    viewportWriterRef.current = createViewportWriter(layoutKey);
    return () => viewportWriterRef.current?.flush();
  }, [layoutKey]);

  useEffect(
    () => () => {
      if (persistTimerRef.current) {
        clearTimeout(persistTimerRef.current);
      }
      persistPositions();
      viewportWriterRef.current?.flush();
    },
    [persistPositions],
  );
  const [selection, setSelection] = useState<GraphSelection | null>(null);
  /** 悬停进度环角标时的浮动提示（容器内相对坐标 + 完成比例）。 */
  const [badgeTip, setBadgeTip] = useState<{
    x: number;
    y: number;
    confirmed: number;
    total: number;
  } | null>(null);
  /** 当前选中项的完成比例，展示在详情面板标题旁。 */
  const selectionConfirmation = useMemo<TAnchorProgress | null>(() => {
    if (!selection || !showConfirmations) {
      return null;
    }
    switch (selection.kind) {
      case 'class':
        return confirmationIndex.progressFor(
          'class',
          selection.value.name,
          classRelationshipRefs.get(selection.value.name),
        );
      case 'metric':
        return confirmationIndex.progressFor(
          'metric',
          selection.value.name,
          metricStandardRefs.get(selection.value.name),
        );
      case 'standard':
        return confirmationIndex.progressFor('standard', selection.value.name);
      case 'property':
      case 'function':
        return confirmationIndex.progressForItem(
          'class',
          selection.value.owner,
          selection.value.name,
        );
      case 'relationship': {
        for (const ref of relationshipRefs.get(selection.value.id) ?? []) {
          const progress = confirmationIndex.progressFor('relationship', ref);
          if (progress) {
            return progress;
          }
        }
        return null;
      }
      default:
        return null;
    }
  }, [
    selection,
    confirmationIndex,
    classRelationshipRefs,
    metricStandardRefs,
    relationshipRefs,
    showConfirmations,
  ]);
  /** 悬停到进度环角标（confTrack）时浮出完成比例；移出即消失。 */
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const clear = () => setBadgeTip((current) => (current ? null : current));
    const handleMove = (event: MouseEvent) => {
      const track = (event.target as Element | null)?.closest?.(
        `.${CONFIRMATION_BADGE_CLASS}`,
      );
      if (!track) {
        clear();
        return;
      }
      const cellId = track.closest('[data-cell-id]')?.getAttribute('data-cell-id') ?? '';
      const progress = badgeTipIndexRef.current.get(cellId);
      if (!progress || progress.total <= 0) {
        clear();
        return;
      }
      const badgeRect = track.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const next = {
        x: badgeRect.left - containerRect.left + badgeRect.width / 2,
        y: badgeRect.top - containerRect.top,
        confirmed: progress.confirmed,
        total: progress.total,
      };
      setBadgeTip((current) =>
        current &&
        current.x === next.x &&
        current.y === next.y &&
        current.confirmed === next.confirmed &&
        current.total === next.total
          ? current
          : next,
      );
    };
    container.addEventListener('mousemove', handleMove);
    container.addEventListener('mouseleave', clear);
    return () => {
      container.removeEventListener('mousemove', handleMove);
      container.removeEventListener('mouseleave', clear);
    };
  }, []);
  const [reuseNames, setReuseNames] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [relationshipSource, setRelationshipSource] = useState<string | null>(null);
  const [canvasMenu, setCanvasMenu] = useState<{
    x: number;
    y: number;
    at: OntologyCanvasPoint;
  } | null>(null);
  const canvasMenuRef = useRef<HTMLDivElement>(null);
  const visualGraphRef = useRef(visualGraph);
  /** Latest grouping: the drag handlers are registered once, so they must not close over it. */
  const viewGroupsRef = useRef(viewGroups);
  const visualIndexRef = useRef<VisualIndex>(EMPTY_INDEX);
  const selectionByCellIdRef = useRef(new Map<string, GraphSelection>());
  const classNameByNodeIdRef = useRef(new Map<string, string>());
  const relationshipSourceRef = useRef<string | null>(null);
  const selectionRef = useRef<GraphSelection | null>(null);
  const selectionCallbackRef = useRef(onSelectionChange);
  const onChangeRef = useRef(onChange);
  const connectClassesRef = useRef<(from: string, to: string) => void>(() => {});
  const zoomCallbackRef = useRef(onZoomChange);
  const pendingTargetRef = useRef<OntologyEntityTarget | null>(null);
  const reuseModeRef = useRef(reuseMode);
  const reuseNamesRef = useRef(reuseNames);
  const reuseCallbackRef = useRef(onReuseSelectionChange);
  const sourceRef = useRef(source);
  const hoveredNodeIdRef = useRef<string | null>(null);
  /** 节点 id → 进度环完成比例；悬停角标时据此浮出提示。 */
  const badgeTipIndexRef = useRef(new Map<string, TAnchorProgress>());
  const readOnlyRef = useRef(readOnly);
  const metricOpenRef = useRef(onMetricOpen);
  const standardOpenRef = useRef(onStandardOpen);
  const individualOpenRef = useRef(onIndividualOpen);
  const relationshipConnectRef = useRef(onRelationshipConnect);
  const relationshipOpenRef = useRef(onRelationshipOpen);
  const viewOpenRef = useRef(onViewOpen);
  const showCanvasMenuRef = useRef<
    (event: { clientX: number; clientY: number; preventDefault: () => void }) => void
  >(() => {});
  /** Survives the graph rebuild the first click triggers, which drops X6's own dblclick. */
  const lastLayerClickRef = useRef<{
    kind: 'metric' | 'standard' | 'individual' | 'relationship';
    name: string;
    at: number;
  } | null>(null);
  /** Same trick as lastLayerClickRef, for double-clicking a view box. */
  const lastViewClickRef = useRef<{ groupId: string; at: number } | null>(null);

  /**
   * A view box opens its view on double-click. The click handlers are registered
   * once, so this only touches refs. Returns whether the click opened the view.
   */
  const openViewOnDoubleClick = useCallback((groupId: string): boolean => {
    const now = Date.now();
    const last = lastViewClickRef.current;
    if (last && last.groupId === groupId && now - last.at < DOUBLE_CLICK_MS) {
      lastViewClickRef.current = null;
      viewOpenRef.current?.(groupId);
      return true;
    }
    lastViewClickRef.current = { groupId, at: now };
    return false;
  }, []);

  const metricLayerRebuildKey =
    metricLayer === 'related'
      ? selection?.kind === 'class'
        ? `class:${selection.value.name}`
        : selection?.kind === 'metric'
          ? `metric:${selection.value.name}`
          : selection?.kind === 'standard'
            ? `standard:${selection.value.name}`
            : 'none'
      : metricLayer === 'all'
        ? `all:${selection?.kind === 'metric' ? selection.value.name : ''}`
        : 'off';
  const rebuildSnapshotRef = useRef({
    key: metricLayerRebuildKey,
    source,
    visualGraph,
  });

  const paintHighlights = useCallback(() => {
    const graph = graphRef.current;
    if (!graph) {
      return;
    }
    const index = visualIndexRef.current;
    for (const cell of graph.getCells()) {
      clearCellHighlight(cell, index);
    }

    if (reuseModeRef.current) {
      const selected = new Set(reuseNamesRef.current);
      for (const cell of graph.getCells()) {
        if (!cell.isNode()) {
          continue;
        }
        const name = classNameFromNodeId(cell.id);
        if (name && selected.has(name)) {
          highlightCell(cell, index, 'reuse');
        }
      }
      for (const cell of graph.getCells()) {
        if (!cell.isEdge()) {
          continue;
        }
        const edgeSelection = selectionByCellIdRef.current.get(cell.id);
        if (edgeSelection?.kind !== 'relationship') {
          continue;
        }
        const rel = edgeSelection.value;
        if (selected.has(rel.from) && selected.has(rel.to)) {
          highlightCell(cell, index, 'reuse');
        }
      }
    } else {
      const current = selectionRef.current;
      if (current?.kind === 'relationship') {
        highlightRelationshipContext(graph, current.value, index);
      } else if (current?.kind === 'metric') {
        highlightMetricContext(graph, current.value, declaredDimensionsRef.current);
      } else if (current) {
        const target = targetFromSelection(current);
        const cellId = target ? entityCellId(target) : '';
        const cell = cellId ? graph.getCellById(cellId) : null;
        if (cell) {
          highlightCell(cell, index);
        }
      }
    }

    const hoveredId = hoveredNodeIdRef.current;
    // While picking classes for a product group, only show selection tint — no neighbor glow.
    if (!reuseModeRef.current && hoveredId && graph.getCellById(hoveredId)) {
      highlightNeighborhood(graph, hoveredId, index);
    }
  }, []);

  useEffect(() => {
    visualGraphRef.current = visualGraph;
  }, [visualGraph]);

  useEffect(() => {
    viewGroupsRef.current = viewGroups;
  }, [viewGroups]);

  useEffect(() => {
    selectionCallbackRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    zoomCallbackRef.current = onZoomChange;
  }, [onZoomChange]);

  useEffect(() => {
    reuseCallbackRef.current = onReuseSelectionChange;
  }, [onReuseSelectionChange]);

  useEffect(() => {
    sourceRef.current = source;
  }, [source]);

  useEffect(() => {
    readOnlyRef.current = readOnly;
  }, [readOnly]);

  useEffect(() => {
    metricOpenRef.current = onMetricOpen;
  }, [onMetricOpen]);

  useEffect(() => {
    standardOpenRef.current = onStandardOpen;
  }, [onStandardOpen]);

  useEffect(() => {
    individualOpenRef.current = onIndividualOpen;
  }, [onIndividualOpen]);

  useEffect(() => {
    relationshipConnectRef.current = onRelationshipConnect;
  }, [onRelationshipConnect]);

  useEffect(() => {
    relationshipOpenRef.current = onRelationshipOpen;
  }, [onRelationshipOpen]);

  useEffect(() => {
    viewOpenRef.current = onViewOpen;
  }, [onViewOpen]);

  useEffect(
    () => () => {
      graphRef.current?.dispose();
      graphRef.current = null;
    },
    [],
  );

  useEffect(() => {
    reuseModeRef.current = reuseMode;
    if (!reuseMode) {
      setReuseNames([]);
    }
  }, [reuseMode]);

  useEffect(() => {
    reuseNamesRef.current = reuseNames;
    if (reuseMode) {
      const relations = relationsAmongClasses(source, reuseNames);
      reuseCallbackRef.current?.({
        entities: reuseNames,
        relationCount: relations.length,
      });
    }
    paintHighlights();
  }, [paintHighlights, reuseMode, reuseNames, source]);

  const applySelection = useCallback((next: GraphSelection | null, notify = true) => {
    selectionRef.current = next;
    setSelection(next);
    if (notify) {
      selectionCallbackRef.current?.(next);
    }
  }, []);

  const paintSelection = useCallback(
    (target: OntologyEntityTarget, next: GraphSelection) => {
      selectionRef.current = next;
      paintHighlights();
    },
    [paintHighlights],
  );

  useEffect(() => {
    setError('');
    setRelationshipSource(null);
    const pending = pendingTargetRef.current;
    if (pending) {
      const next = selectionForTarget(pending, model);
      if (next) {
        pendingTargetRef.current = null;
        applySelection(next);
        paintSelection(pending, next);
        return;
      }
    }
    const current = selectionRef.current;
    if (!current) {
      return;
    }
    const target = targetFromSelection(current);
    const next = target ? selectionForTarget(target, model) : null;
    if (!target || !next) {
      applySelection(null);
      paintHighlights();
      return;
    }
    applySelection(next);
    paintSelection(target, next);
  }, [applySelection, model, paintHighlights, paintSelection, source]);

  const fitGraph = useCallback(() => {
    const graph = graphRef.current;
    const container = containerRef.current;
    if (!graph || !container || graph.getCellCount() === 0) {
      return;
    }
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width > 0 && height > 0) {
      graph.resize(width, height);
    }
    graph.zoomToFit({ padding: 56, maxScale: 1.15 });
    graph.centerContent();
    const translation = graph.translate();
    viewportRef.current = { zoom: graph.zoom(), tx: translation.tx, ty: translation.ty };
    viewportWriterRef.current?.push(viewportRef.current);
    viewportWriterRef.current?.flush();
  }, []);

  const zoomTo = useCallback((nextZoom: number) => {
    const graph = graphRef.current;
    if (graph) {
      graph.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom)));
    }
  }, []);

  const autoLayout = useCallback(() => {
    const graph = graphRef.current;
    if (!graph || graph.getCellCount() === 0) {
      return;
    }
    if (!readOnlyRef.current && layoutKeyRef.current.ontologyId) {
      clearGraphLayout(layoutKeyRef.current);
    }
    const grouped = computeGraphLayout(
      visualGraphRef.current.nodes,
      visualGraphRef.current.links,
      viewGroups,
      new Map(),
    );
    const positions = grouped.positions;
    if (metricLayer) {
      assignMetricPositions({
        positions,
        model,
        metricLayer,
        selection: selectionRef.current,
        classNodes: visualGraphRef.current.nodes,
        visibleClassNames,
      });
    }
    positionsRef.current = positions;
    for (const node of graph.getNodes()) {
      const position = positions.get(node.id);
      if (position) {
        node.position(position.x, position.y);
      }
    }
    applyViewDecorations(graph, grouped, effectiveBlackBox);
    viewSignatureRef.current = viewGroupSignature(viewGroups, visualGraphRef.current.nodes);
    if (!readOnlyRef.current) {
      persistPositions();
    }
    fitGraph();
  }, [
    applyViewDecorations,
    effectiveBlackBox,
    fitGraph,
    metricLayer,
    model,
    persistPositions,
    viewGroups,
    visibleClassNames,
  ]);

  const selectEntity = useCallback(
    (target: OntologyEntityTarget | null, options?: { center?: boolean }) => {
      const graph = graphRef.current;
      if (!graph) {
        if (target) {
          pendingTargetRef.current = target;
        }
        return;
      }
      if (!target) {
        pendingTargetRef.current = null;
        applySelection(null);
        paintHighlights();
        return;
      }
      const next = selectionForTarget(target, model);
      if (!next) {
        // Source update may still be in flight (e.g. add property then drill in).
        pendingTargetRef.current = target;
        return;
      }
      pendingTargetRef.current = null;
      applySelection(next);
      paintSelection(target, next);
      const cellId = entityCellId(target);
      const cell = cellId ? graph.getCellById(cellId) : null;
      if (cell && options?.center !== false) {
        graph.centerCell(cell);
      }
    },
    [applySelection, model, paintHighlights, paintSelection],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || model.error) {
      return;
    }
    const previous = rebuildSnapshotRef.current;
    // This rebuild applies a YAML edit (e.g. a deletion) when the source changed.
    const sourceChanged = previous.source !== source;
    const keepViewport =
      !sourceChanged &&
      previous.visualGraph === visualGraph &&
      previous.key !== metricLayerRebuildKey;
    rebuildSnapshotRef.current = { key: metricLayerRebuildKey, source, visualGraph };
    viewportSettledRef.current = false;

    const grouping = viewGroups.length > 0;
    let layoutPrevious: ReadonlyMap<string, OntologyVisualPosition> = positionsRef.current;
    if (grouping) {
      const signature = viewGroupSignature(viewGroups, visualGraph.nodes);
      // A missing/foreign signature means the boxes have never been laid out for
      // this grouping (e.g. the first grouped rebuild on a previously flat
      // layout), so force a fresh layout instead of hugging stale coordinates.
      const changed = viewSignatureRef.current !== signature;
      viewSignatureRef.current = signature;
      // A change to the grouping itself earns a fresh layout; a plain rebuild
      // keeps the settled (possibly hand-dragged) positions and just redraws
      // the boxes around them.
      if (changed) {
        layoutPrevious = new Map();
      }
    } else {
      viewSignatureRef.current = '';
    }
    const grouped = computeGraphLayout(
      visualGraph.nodes,
      visualGraph.links,
      viewGroups,
      layoutPrevious,
    );
    const positions = grouped.positions;
    const staleIndividuals = staleIndividualIds(individualTypeRefsRef.current, model.individuals);
    individualTypeRefsRef.current = new Map(
      model.individuals.map((item) => [item.name, item.typeRef]),
    );
    for (const [id, position] of positionsRef.current) {
      if (
        id.startsWith(METRIC_NODE_PREFIX) ||
        id.startsWith(STANDARD_NODE_PREFIX) ||
        id.startsWith(INDIVIDUAL_NODE_PREFIX)
      ) {
        if (
          id.startsWith(INDIVIDUAL_NODE_PREFIX) &&
          staleIndividuals.has(id.slice(INDIVIDUAL_NODE_PREFIX.length))
        ) {
          continue;
        }
        positions.set(id, position);
      }
    }
    positionsRef.current = positions;
    const selectionByCellId = new Map<string, GraphSelection>();
    const classNameByNodeId = new Map<string, string>();
    const visualLinkById = new Map(visualGraph.links.map((link) => [link.id, link]));
    const isNewGraph = graphRef.current == null;
    const graph =
      graphRef.current ??
      new Graph({
        container,
        async: false,
        autoResize: true,
        background: { color: 'var(--surface-secondary)' },
        panning: { enabled: true, eventTypes: ['leftMouseDown'] },
        mousewheel: { enabled: true, minScale: VIEWPORT_MIN_ZOOM, maxScale: VIEWPORT_MAX_ZOOM },
        interacting: (cellView) =>
          isViewDecorationId(cellView.cell.id)
            ? { nodeMovable: true }
            : { edgeLabelMovable: false },
        connecting: {
          allowBlank: false,
          allowEdge: false,
          allowLoop: true,
          snap: { radius: 28 },
          connector: 'normal',
          connectionPoint: 'boundary',
          createEdge() {
            return this.createEdge({
              attrs: {
                line: {
                  stroke: SELECTED_STROKE,
                  strokeWidth: 2,
                  targetMarker: { name: 'block', width: 8, height: 6 },
                },
              },
            });
          },
          validateConnection: ({ sourceCell, targetCell }) =>
            !readOnlyRef.current &&
            Boolean(
              sourceCell?.isNode() &&
                targetCell?.isNode() &&
                classNameByNodeIdRef.current.has(sourceCell.id) &&
                classNameByNodeIdRef.current.has(targetCell.id),
            ),
        },
      });
    if (!isNewGraph) {
      graph.clearCells();
    }
    graphRef.current = graph;
    selectionByCellIdRef.current = selectionByCellId;
    classNameByNodeIdRef.current = classNameByNodeId;
    visualIndexRef.current = {
      linkById: visualLinkById,
      adjacency: buildAdjacency(visualGraph.links),
    };
    hoveredNodeIdRef.current = null;
    /** 节点 id → 进度环对应的完成比例，供悬停浮动提示读取。 */
    const badgeTips = new Map<string, TAnchorProgress>();

    for (const node of visualGraph.nodes) {
      const position = positions.get(node.id) ?? { x: 72, y: 72 };
      const item = visualGraph.classes.get(node.id);
      if (!item) {
        continue;
      }
      classNameByNodeId.set(node.id, item.name);
      selectionByCellId.set(node.id, { kind: 'class', value: item });
      const defaultFill = item.external ? EXTERNAL_FILL : CLASS_FILL;
      const classSeverity = diagnosticsIndex?.severityForClass(item.name) ?? null;
      const classProgress = showConfirmations
        ? confirmationIndex.progressFor('class', item.name, classRelationshipRefs.get(item.name))
        : null;
      const classAnchor = confirmationBadgeAnchor('circle', NODE_SIZE, NODE_SIZE);
      const badge = confirmationBadge(classProgress, classAnchor.cx, classAnchor.cy, NODE_SIZE, NODE_SIZE);
      if (classProgress) {
        badgeTips.set(node.id, classProgress);
      }
      graph.addNode({
        id: node.id,
        zIndex: 2,
        ...position,
        width: NODE_SIZE,
        height: NODE_SIZE,
        data: { defaultFill, diagnosticSeverity: classSeverity },
        markup: [
          { tagName: 'rect', selector: 'diagHalo' },
          { tagName: 'rect', selector: 'halo' },
          { tagName: 'rect', selector: 'body' },
          { tagName: 'text', selector: 'title' },
          { tagName: 'text', selector: 'referenceStatus' },
          ...(badge?.markup ?? []),
        ],
        attrs: {
          ...classNodeAttrs(item, reuseMode, node.viewCount ?? 0, classSeverity,
            localize('com_ui_ontology_reference_placeholder')),
          ...(badge?.attrs ?? {}),
        },
        ports: {
          groups: {
            boundary: {
              position: 'ellipseSpread',
              attrs: {
                circle: {
                  r: 5,
                  magnet: true,
                  opacity: 0,
                  stroke: SELECTED_STROKE,
                  strokeWidth: 1.5,
                  fill: '#ffffff',
                },
              },
            },
          },
          items: [0, 1, 2, 3].map((index) => ({ id: `port-${index}`, group: 'boundary' })),
        },
      });
    }

    const layerIndividuals = model.individuals.filter((item) => {
      if (visibleDomainIndividuals && !visibleDomainIndividuals.has(item.name)) {
        return false;
      }
      if (!visibleClassNames || visibleClassNames.has(item.typeRef)) {
        return true;
      }
      return !model.classes.some((cls) => cls.name === item.typeRef);
    });
    assignIndividualPositions({
      positions,
      individuals: layerIndividuals,
      classNodes: visualGraph.nodes,
    });
    layerIndividuals.forEach((individual) => {
      const position = positions.get(individualNodeId(individual.name)) ?? { x: 72, y: 280 };
      selectionByCellId.set(individualNodeId(individual.name), {
        kind: 'individual',
        value: individual,
      });
      const individualSeverity = diagnosticsIndex?.severityForIndividual(individual.name) ?? null;
      graph.addNode({
        id: individualNodeId(individual.name),
        zIndex: 3,
        ...position,
        width: INDIVIDUAL_NODE_SIZE,
        height: INDIVIDUAL_NODE_SIZE,
        data: { defaultFill: INDIVIDUAL_FILL, kind: 'individual', diagnosticSeverity: individualSeverity },
        markup: [
          { tagName: 'rect', selector: 'diagHalo' },
          { tagName: 'rect', selector: 'body' },
          { tagName: 'text', selector: 'title' },
        ],
        attrs: {
          diagHalo: diagHaloAttrs(individualSeverity, INDIVIDUAL_NODE_SIZE),
          body: {
            width: INDIVIDUAL_NODE_SIZE,
            height: INDIVIDUAL_NODE_SIZE,
            rx: INDIVIDUAL_NODE_SIZE / 2,
            ry: INDIVIDUAL_NODE_SIZE / 2,
            fill: INDIVIDUAL_FILL,
            stroke: INDIVIDUAL_STROKE,
            strokeWidth: 1.5,
            cursor: 'pointer',
          },
          title: {
            text: individual.displayName || individual.name,
            refX: '50%',
            refY: '50%',
            textAnchor: 'middle',
            textVerticalAnchor: 'middle',
            fontSize: 11,
            fontWeight: 600,
            fill: INDIVIDUAL_TEXT,
            textWrap: { width: INDIVIDUAL_NODE_SIZE - 16, height: INDIVIDUAL_NODE_SIZE - 16, ellipsis: true },
            cursor: 'pointer',
          },
        },
      });
      const ownerId = classNodeId(individual.typeRef);
      if (graph.getCellById(ownerId)) {
        graph.addEdge({
          id: `${INDIVIDUAL_EDGE_PREFIX}${individual.name}:${individual.typeRef}`,
          zIndex: 0,
          source: { cell: ownerId },
          // Anchor at the center: the edge sits under the circle, so it reads as touching the rim.
          target: { cell: individualNodeId(individual.name), connectionPoint: 'anchor' },
          connector: { name: 'normal' },
          attrs: {
            line: {
              stroke: INDIVIDUAL_STROKE,
              strokeWidth: 1.2,
              strokeDasharray: '4 3',
              targetMarker: { name: 'block', width: 7, height: 5 },
            },
          },
        });
      }
    });

    if (metricLayer) {
      const { layerMetrics, layerStandards } = assignMetricPositions({
        positions,
        model,
        metricLayer,
        selection: selectionRef.current,
        classNodes: visualGraph.nodes,
        visibleClassNames,
      });
      // Dimension edges (dashed) stay hidden unless the metric itself is selected:
      // a class selection only draws the metrics that use it as a fact class.
      const selectedMetricName =
        selectionRef.current?.kind === 'metric' ? selectionRef.current.value.name : null;
      layerMetrics.forEach((metric) => {
        const position = positions.get(metricNodeId(metric.name)) ?? { x: 72, y: 72 };
        selectionByCellId.set(metricNodeId(metric.name), { kind: 'metric', value: metric });
        const metricSeverity = diagnosticsIndex?.severityForMetric(metric.name) ?? null;
        const metricProgress = showConfirmations
          ? confirmationIndex.progressFor('metric', metric.name, metricStandardRefs.get(metric.name))
          : null;
        const metricAnchor = confirmationBadgeAnchor(
          'roundRect',
          METRIC_NODE_WIDTH,
          METRIC_NODE_HEIGHT,
          METRIC_NODE_HEIGHT / 2,
        );
        const badge = confirmationBadge(
          metricProgress,
          metricAnchor.cx,
          metricAnchor.cy,
          METRIC_NODE_WIDTH,
          METRIC_NODE_HEIGHT,
        );
        if (metricProgress) {
          badgeTips.set(metricNodeId(metric.name), metricProgress);
        }
        graph.addNode({
          id: metricNodeId(metric.name),
          zIndex: 3,
          ...position,
          width: METRIC_NODE_WIDTH,
          height: METRIC_NODE_HEIGHT,
          data: { defaultFill: METRIC_FILL, kind: 'metric', diagnosticSeverity: metricSeverity },
          markup: [
            { tagName: 'rect', selector: 'diagHalo' },
            { tagName: 'rect', selector: 'body' },
            { tagName: 'text', selector: 'title' },
            ...(badge?.markup ?? []),
          ],
          attrs: {
            diagHalo: diagHaloAttrs(metricSeverity, METRIC_NODE_WIDTH, METRIC_NODE_HEIGHT, true),
            body: {
              width: METRIC_NODE_WIDTH,
              height: METRIC_NODE_HEIGHT,
              rx: METRIC_NODE_HEIGHT / 2,
              ry: METRIC_NODE_HEIGHT / 2,
              fill: METRIC_FILL,
              stroke: METRIC_STROKE,
              strokeWidth: 1.5,
              cursor: 'pointer',
            },
            title: {
              text: metric.displayName || metric.name,
              refX: 14,
              refY: '50%',
              textAnchor: 'start',
              textVerticalAnchor: 'middle',
              fontSize: 11,
              fontWeight: 600,
              fill: '#7A3B2E',
              textWrap: { width: METRIC_NODE_WIDTH - 28, height: 20, ellipsis: true },
              cursor: 'pointer',
            },
            ...(badge?.attrs ?? {}),
          },
        });
        const dimGroups = new Map<string, string[]>();
        for (const reference of [...metric.dimensions, ...metric.timeDimensions]) {
          if (!declaredDimensions.has(reference)) continue;
          const className = dimensionClassName(reference);
          const property = reference.includes('.') ? reference.slice(className.length + 1) : '';
          dimGroups.set(className, [...(dimGroups.get(className) ?? []), ...(property ? [property] : [])]);
        }
        const edges = [
          ...metric.facts.map((className) => ({ className, dashed: false, label: '' })),
          ...[...dimGroups.entries()].map(([className, properties]) => ({
            className,
            dashed: true,
            label: properties.join(', '),
          })),
        ];
        for (const edge of edges) {
          if (edge.dashed && metric.name !== selectedMetricName) {
            continue;
          }
          const targetId = classNodeId(edge.className);
          if (!graph.getCellById(targetId)) {
            continue;
          }
          graph.addEdge({
            id: `${METRIC_EDGE_PREFIX}${metric.name}:${edge.dashed ? 'dim' : 'fact'}:${edge.className}`,
            zIndex: 0,
            source: { cell: metricNodeId(metric.name) },
            target: { cell: targetId },
            connector: { name: 'normal' },
            attrs: {
              line: {
                stroke: METRIC_STROKE,
                strokeWidth: edge.dashed ? 1.2 : 1.8,
                strokeDasharray: edge.dashed ? '5 4' : undefined,
                targetMarker: { name: 'block', width: 7, height: 5 },
              },
            },
            labels: edge.label
              ? [
                  {
                    position: 0.5,
                    attrs: {
                      label: { text: edge.label, fill: METRIC_STROKE, fontSize: 9 },
                      body: { fill: 'transparent', stroke: 'none' },
                    },
                  },
                ]
              : [],
          });
        }
      });
      layerStandards.forEach((standard) => {
        const position = positions.get(standardNodeId(standard.name)) ?? { x: 72, y: 200 };
        selectionByCellId.set(standardNodeId(standard.name), { kind: 'standard', value: standard });
        const standardSeverity = diagnosticsIndex?.severityForStandard(standard.name) ?? null;
        const standardProgress = showConfirmations
          ? confirmationIndex.progressFor('standard', standard.name)
          : null;
        const standardAnchor = confirmationBadgeAnchor(
          'roundRect',
          METRIC_NODE_WIDTH,
          METRIC_NODE_HEIGHT,
          6,
        );
        const badge = confirmationBadge(
          standardProgress,
          standardAnchor.cx,
          standardAnchor.cy,
          METRIC_NODE_WIDTH,
          METRIC_NODE_HEIGHT,
        );
        if (standardProgress) {
          badgeTips.set(standardNodeId(standard.name), standardProgress);
        }
        graph.addNode({
          id: standardNodeId(standard.name),
          zIndex: 3,
          ...position,
          width: METRIC_NODE_WIDTH,
          height: METRIC_NODE_HEIGHT,
          data: {
            defaultFill: STANDARD_FILL,
            kind: 'standard',
            diagnosticSeverity: standardSeverity,
          },
          markup: [
            { tagName: 'rect', selector: 'diagHalo' },
            { tagName: 'rect', selector: 'body' },
            { tagName: 'text', selector: 'title' },
            ...(badge?.markup ?? []),
          ],
          attrs: {
            diagHalo: diagHaloAttrs(standardSeverity, METRIC_NODE_WIDTH, METRIC_NODE_HEIGHT, false),
            body: {
              width: METRIC_NODE_WIDTH,
              height: METRIC_NODE_HEIGHT,
              rx: 6,
              ry: 6,
              fill: STANDARD_FILL,
              stroke: STANDARD_STROKE,
              strokeWidth: 1.5,
              cursor: 'pointer',
            },
            title: {
              text: standard.displayName || standard.name,
              refX: 14,
              refY: '50%',
              textAnchor: 'start',
              textVerticalAnchor: 'middle',
              fontSize: 11,
              fontWeight: 600,
              fill: STANDARD_TEXT,
              textWrap: { width: METRIC_NODE_WIDTH - 28, height: 20, ellipsis: true },
              cursor: 'pointer',
            },
            ...(badge?.attrs ?? {}),
          },
        });
        const owners = layerMetrics.filter((metric) => metric.judgedBy.includes(standard.name));
        for (const metric of owners) {
          if (!graph.getCellById(metricNodeId(metric.name))) {
            continue;
          }
          graph.addEdge({
            id: `${STANDARD_EDGE_PREFIX}${standard.name}:${metric.name}`,
            zIndex: 0,
            source: { cell: metricNodeId(metric.name) },
            target: { cell: standardNodeId(standard.name) },
            connector: { name: 'normal' },
            attrs: {
              line: {
                stroke: STANDARD_STROKE,
                strokeWidth: 1.2,
                strokeDasharray: '4 3',
                targetMarker: { name: 'block', width: 7, height: 5 },
              },
            },
          });
        }
      });
    }

    for (const link of visualGraph.links) {
      const relationship = visualGraph.relationships.get(link.id);
      if (!relationship) {
        continue;
      }
      selectionByCellId.set(link.id, { kind: 'relationship', value: relationship });
      const inheritance = link.kind === 'inheritance';
      const loop = link.source === link.target;
      const relSeverity =
        diagnosticsIndex?.severityForRelationship(relationship.definitionName) ??
        diagnosticsIndex?.severityForRelationship(relationship.name) ??
        null;
      const relStroke =
        diagnosticStroke(relSeverity) ??
        (inheritance ? INHERITANCE_STROKE : RELATIONSHIP_STROKE);
      graph.addEdge({
        id: link.id,
        zIndex: 1,
        source: { cell: link.source },
        target: { cell: link.target },
        router: loop ? { name: 'loop', args: { width: 88, height: 64 } } : undefined,
        connector: { name: loop ? 'loop' : 'normal' },
        data: { diagnosticSeverity: relSeverity },
        attrs: {
          wrap: {
            cursor: 'pointer',
          },
          line: {
            stroke: relStroke,
            strokeWidth: relSeverity ? (inheritance ? 1.75 : 2) : inheritance ? 1.25 : 1.5,
            strokeDasharray: inheritance ? '5 4' : undefined,
            targetMarker: { name: 'block', width: 8, height: 6 },
            cursor: 'pointer',
          },
        },
        labels: [
          {
            position: 0.5,
            attrs: {
              label: {
                text: relationshipLabel(relationship),
                fill: MUTED_TEXT,
                fontSize: 10,
                fontWeight: 500,
                cursor: 'pointer',
              },
              body: {
                ref: 'label',
                fill: '#ffffff',
                stroke: 'none',
                strokeWidth: 0,
                rx: 4,
                ry: 4,
                refWidth: '116%',
                refHeight: '155%',
                refX: '-8%',
                refY: '-27%',
                cursor: 'pointer',
              },
            },
          },
        ],
      });
    }

    applyViewDecorations(graph, grouped, effectiveBlackBox);
    if (effectiveBlackBox && diagnosticsIndex) {
      for (const box of grouped.boxes) {
        const cell = graph.getCellById(viewBoxId(box.id));
        if (!cell) {
          continue;
        }
        const memberNames = box.memberIds
          .map((id) => classNameByNodeId.get(id))
          .filter((name): name is string => Boolean(name));
        const severity = diagnosticsIndex.severityForView(memberNames);
        const stroke = diagnosticStroke(severity);
        if (stroke) {
          cell.attr('body/stroke', stroke);
          cell.attr('body/strokeWidth', 2.5);
        }
      }
    }

    const connectClasses = (from: string, to: string) => {
      if (!from || !to) {
        return;
      }
      if (relationshipConnectRef.current) {
        relationshipConnectRef.current(from, to);
        return;
      }
      try {
        onChangeRef.current(addOntologyRelationship(sourceRef.current, from, to).source);
      } catch (mutationError) {
        setError(mutationMessage(mutationError as Error, localize));
      }
    };
    connectClassesRef.current = connectClasses;

    if (isNewGraph) {
      graph.on('cell:contextmenu', ({ e }) => {
        showCanvasMenuRef.current(e);
      });
      graph.on('blank:contextmenu', ({ e }) => {
        showCanvasMenuRef.current(e);
      });
      graph.on('cell:click', ({ cell }) => {
        setCanvasMenu(null);
        if (isViewDecorationId(cell.id)) {
          // Only the title bar takes pointer events, so this is the frame's head.
          const viewId = viewGroupIdFromCellId(cell.id);
          if (viewId) {
            openViewOnDoubleClick(viewId);
          }
          return;
        }
        // Any other cell ends a pending view double-click.
        lastViewClickRef.current = null;
        if (reuseModeRef.current) {
          const className = classNameByNodeIdRef.current.get(cell.id);
          if (!className) {
            return;
          }
          setReuseNames((current) =>
            current.includes(className)
              ? current.filter((name) => name !== className)
              : [...current, className],
          );
          applySelection(null);
          return;
        }
        const pendingSource = relationshipSourceRef.current;
        if (!readOnlyRef.current && pendingSource && classNameByNodeIdRef.current.has(cell.id)) {
          const target = classNameByNodeIdRef.current.get(cell.id) ?? '';
          setRelationshipSource(null);
          connectClassesRef.current(pendingSource, target);
          paintHighlights();
          return;
        }
        const nextSelection = selectionByCellIdRef.current.get(cell.id) ?? null;
        if (
          nextSelection &&
          !readOnlyRef.current &&
          (nextSelection.kind === 'metric' ||
            nextSelection.kind === 'standard' ||
            nextSelection.kind === 'individual' ||
            (nextSelection.kind === 'relationship' && nextSelection.value.kind === 'relationship'))
        ) {
          const now = Date.now();
          const last = lastLayerClickRef.current;
          const layerKind = nextSelection.kind;
          const name =
            nextSelection.kind === 'relationship'
              ? nextSelection.value.definitionName
              : nextSelection.value.name;
          lastLayerClickRef.current = { kind: layerKind, name, at: now };
          if (last?.kind === layerKind && last.name === name && now - last.at < DOUBLE_CLICK_MS) {
            lastLayerClickRef.current = null;
            if (layerKind === 'metric') {
              metricOpenRef.current?.(name);
            } else if (layerKind === 'standard') {
              standardOpenRef.current?.(name);
            } else if (layerKind === 'individual') {
              individualOpenRef.current?.(name);
            } else {
              relationshipOpenRef.current?.(name);
            }
            return;
          }
        }
        applySelection(nextSelection);
        paintHighlights();
      });
      graph.on('blank:click', ({ e }) => {
        setCanvasMenu(null);
        // A frame's body is transparent to pointer events so that panning and
        // dragging keep working, which means a click inside a frame reaches the
        // canvas. Hit-test it here so a double-click still opens the view, taking
        // the frame painted on top (the last one in the layout) first.
        const local = graph.clientToLocal(e.clientX, e.clientY);
        const hit = [...viewBoxesRef.current]
          .reverse()
          .find(
            (box) =>
              local.x >= box.x &&
              local.x <= box.x + box.width &&
              local.y >= box.y &&
              local.y <= box.y + box.height,
          );
        if (hit && openViewOnDoubleClick(hit.groupId)) {
          return;
        }
        if (!hit) {
          // Clicking outside every frame ends a pending view double-click.
          lastViewClickRef.current = null;
        }
        if (reuseModeRef.current) {
          setReuseNames([]);
          applySelection(null);
          paintHighlights();
          return;
        }
        applySelection(null);
        paintHighlights();
      });
      graph.on('scale', ({ sx }) => zoomCallbackRef.current?.(sx));
      const captureViewport = () => {
        const translation = graph.translate();
        viewportRef.current = { zoom: graph.zoom(), tx: translation.tx, ty: translation.ty };
        viewportWriterRef.current?.push(viewportRef.current);
      };
      graph.on('scale', captureViewport);
      graph.on('translate', captureViewport);
      graph.on('node:mouseenter', ({ node }) => {
        if (isViewDecorationId(node.id)) {
          return;
        }
        setPortsVisible(node, !readOnlyRef.current);
        hoveredNodeIdRef.current = node.id;
        paintHighlights();
      });
      graph.on('node:mouseleave', ({ node }) => {
        if (isViewDecorationId(node.id)) {
          return;
        }
        setPortsVisible(node, false);
        if (hoveredNodeIdRef.current === node.id) {
          hoveredNodeIdRef.current = null;
        }
        paintHighlights();
      });
    graph.on('node:change:position', ({ node }) => {
      if (isViewDecorationId(node.id)) {
        if (viewBoxSuppressRef.current) {
          viewBoxOriginRef.current.set(node.id, node.position());
          return;
        }
        moveDraggedViewBox(graph, node);
        return;
      }
      positionsRef.current.set(node.id, node.position());
      schedulePersistPositions();
      refreshViewBoxes();
    });
    graph.on('edge:connected', ({ edge, isNew }) => {
      if (!isNew) {
        return;
      }
      if (readOnlyRef.current) {
        edge.remove();
        return;
      }
      const from = classNameByNodeIdRef.current.get(edge.getSourceCellId()) ?? '';
      const to = classNameByNodeIdRef.current.get(edge.getTargetCellId()) ?? '';
      edge.remove();
      connectClassesRef.current(from, to);
    });
    }

    badgeTipIndexRef.current = badgeTips;

    const frame = requestAnimationFrame(() => {
      const preserveRequested = preserveViewportRef?.current === true;
      // A delete clears the selection first, so another rebuild can run with the
      // same YAML before the edited source arrives. Only the source-changing
      // rebuild may consume the host's preserve request; the earlier one keeps
      // the viewport as it is and leaves the request for the next rebuild.
      const consumePreserve = preserveRequested && sourceChanged;
      const saved = consumePreserve || (!preserveRequested && keepViewport)
        ? savedViewportRef.current
        : null;
      if (saved) {
        graph.zoomTo(saved.zoom);
        graph.translate(saved.tx, saved.ty);
        savedViewportRef.current = null;
        if (consumePreserve && preserveViewportRef) {
          preserveViewportRef.current = false;
        }
      } else if (consumePreserve || !preserveRequested) {
        if (consumePreserve && preserveViewportRef) {
          preserveViewportRef.current = false;
        }
        if (!applyViewport(graph, viewportRef.current)) {
          fitGraph();
        }
      }
      const place = pendingPlaceRef.current;
      if (place) {
        const cell = graph.getCellById(canvasEntityNodeId(place.kind, place.name));
        const local = graph.clientToLocal(place.clientX, place.clientY);
        if (cell?.isNode() && Number.isFinite(local.x) && Number.isFinite(local.y)) {
          const width =
            place.kind === 'class' ? NODE_SIZE : place.kind === 'individual' ? INDIVIDUAL_NODE_SIZE : METRIC_NODE_WIDTH;
          const height =
            place.kind === 'class' ? NODE_SIZE : place.kind === 'individual' ? INDIVIDUAL_NODE_SIZE : METRIC_NODE_HEIGHT;
          const position = { x: local.x - width / 2, y: local.y - height / 2 };
          cell.position(position.x, position.y);
          positionsRef.current.set(cell.id, position);
          pendingPlaceRef.current = null;
          persistPositions();
        }
      }
      viewportSettledRef.current = true;
      const pending = pendingTargetRef.current;
      const current = selectionRef.current;
      const target = pending ?? (current ? targetFromSelection(current) : null);
      if (!target) {
        paintHighlights();
        return;
      }
      const next = selectionForTarget(target, model);
      if (!next) {
        paintHighlights();
        return;
      }
      if (pending) {
        pendingTargetRef.current = null;
        applySelection(next);
      }
      paintSelection(target, next);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (viewportSettledRef.current) {
        const translation = graph.translate();
        savedViewportRef.current = {
          zoom: graph.zoom(),
          tx: translation.tx,
          ty: translation.ty,
        };
      }
      hoveredNodeIdRef.current = null;
    };
  }, [
    applySelection,
    applyViewDecorations,
    classRelationshipRefs,
    confirmationIndex,
    diagnosticsIndex,
    fitGraph,
    localize,
    metricLayerRebuildKey,
    metricStandardRefs,
    model,
    moveDraggedViewBox,
    onChange,
    openViewOnDoubleClick,
    paintHighlights,
    paintSelection,
    readOnly,
    refreshViewBoxes,
    reuseMode,
    schedulePersistPositions,
    showConfirmations,
    source,
    viewGroups,
    visibleDomainIndividuals,
    visualGraph,
    effectiveBlackBox,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    const graph = graphRef.current;
    if (!container || !graph) {
      return;
    }
    return bindCanvasGestures(container, graph);
  }, [model]);

  const addClass = useCallback(
    (at?: OntologyCanvasPoint) => {
      if (readOnly) {
        return;
      }
      if (onAddClass) {
        onAddClass(at);
        return;
      }
      try {
        const created = addOntologyClass(source);
        if (at) {
          pinEntity('class', created.name, at);
          if (preserveViewportRef) {
            preserveViewportRef.current = true;
          }
        }
        onChange(created.source);
      } catch (mutationError) {
        setError(mutationMessage(mutationError as Error, localize));
      }
    },
    [localize, onAddClass, onChange, pinEntity, preserveViewportRef, readOnly, source],
  );

  useEffect(() => {
    relationshipSourceRef.current = relationshipSource;
  }, [relationshipSource]);

  const beginRelationship = useCallback(() => {
    if (readOnly) {
      return;
    }
    if (selection?.kind === 'class') {
      setRelationshipSource(selection.value.name);
      setError('');
      return;
    }
    setRelationshipSource(null);
    setError(localize('com_ui_ontology_relationship_needs_class'));
  }, [localize, readOnly, selection]);

  useEffect(() => {
    if (!controlsRef) {
      return;
    }
    controlsRef.current = {
      addClass,
      beginRelationship,
      autoLayout,
      fitGraph,
      zoomIn: () => {
        const graph = graphRef.current;
        if (graph) {
          zoomTo(graph.zoom() * 1.2);
        }
      },
      zoomOut: () => {
        const graph = graphRef.current;
        if (graph) {
          zoomTo(graph.zoom() / 1.2);
        }
      },
      resetZoom: () => zoomTo(1),
      selectEntity,
      clearReuseSelection: () => setReuseNames([]),
      setReuseSelection: (names: string[]) => setReuseNames(names),
      pinEntity,
      moveEntity,
    };
  }, [
    addClass,
    autoLayout,
    beginRelationship,
    controlsRef,
    fitGraph,
    moveEntity,
    pinEntity,
    selectEntity,
    zoomTo,
  ]);

  showCanvasMenuRef.current = (event) => {
    if (readOnly || reuseMode) {
      return;
    }
    event.preventDefault();
    const bounds = containerRef.current?.getBoundingClientRect();
    if (!bounds) {
      return;
    }
    const width = 176;
    // header (text-xs + py-1.5 ≈ 28px) + three min-h-9 items (36px each) + container py-1 (8px)
    const height = 28 + 36 * 4 + 8;
    if (!graphRef.current) {
      return;
    }
    setCanvasMenu({
      x: Math.min(Math.max(8, event.clientX - bounds.left), Math.max(8, bounds.width - width - 8)),
      y: Math.min(Math.max(8, event.clientY - bounds.top), Math.max(8, bounds.height - height - 8)),
      at: { clientX: event.clientX, clientY: event.clientY },
    });
  };

  useEffect(() => {
    if (!canvasMenu) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (canvasMenuRef.current?.contains(event.target as Node)) {
        return;
      }
      setCanvasMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCanvasMenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [canvasMenu]);

  if (model.error) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-xl border border-border-destructive bg-surface-primary p-4">
          <p className="text-sm font-medium text-text-destructive">
            {localize('com_ui_ontology_invalid_yaml')}
          </p>
          <p className="mt-2 break-words font-mono text-xs leading-5 text-text-secondary">
            {model.error}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-secondary">
      {renderToolbar && (
        <div className="flex min-h-12 shrink-0 items-center gap-1.5 border-b border-border-light bg-surface-primary px-2">
          <button
            type="button"
            onClick={addClass}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-border-light px-3 text-sm text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {localize('com_ui_ontology_add_class')}
          </button>
          <button
            type="button"
            onClick={fitGraph}
            className="flex size-10 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={localize('com_ui_ontology_fit_graph')}
          >
            <Maximize2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          className="h-full w-full outline-none"
          role="application"
          aria-label={localize('com_ui_ontology_graph')}
          onContextMenu={(event) => event.preventDefault()}
        />
        {badgeTip && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border-light bg-surface-primary px-2 py-1 text-xs font-medium text-text-primary shadow-md"
            style={{ left: badgeTip.x, top: badgeTip.y - 4 }}
          >
            {localize('com_ui_ontology_confirmation_progress', {
              confirmed: badgeTip.confirmed,
              total: badgeTip.total,
            })}
          </div>
        )}
        {canvasMenu && (
          <div
            ref={canvasMenuRef}
            role="menu"
            aria-label={localize('com_ui_ontology_canvas_nodes')}
            className="absolute z-20 w-44 rounded-lg border border-border-light bg-surface-primary py-1 text-sm shadow-lg"
            style={{ left: canvasMenu.x, top: canvasMenu.y }}
          >
            <p className="px-3 py-1.5 text-xs font-medium text-text-tertiary">
              {localize('com_ui_ontology_canvas_nodes')}
            </p>
            <button
              type="button"
              role="menuitem"
              className="flex min-h-9 w-full items-center px-3 text-left text-text-primary hover:bg-surface-hover"
              onClick={() => {
                const at = canvasMenu.at;
                setCanvasMenu(null);
                addClass(at);
              }}
            >
              {localize('com_ui_ontology_add_class')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex min-h-9 w-full items-center px-3 text-left text-text-primary hover:bg-surface-hover"
              onClick={() => {
                const at = canvasMenu.at;
                setCanvasMenu(null);
                onAddMetric?.(at);
              }}
            >
              {localize('com_ui_ontology_add_metric')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex min-h-9 w-full items-center px-3 text-left text-text-primary hover:bg-surface-hover"
              onClick={() => {
                const at = canvasMenu.at;
                setCanvasMenu(null);
                onAddStandard?.(at);
              }}
            >
              {localize('com_ui_ontology_add_standard')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex min-h-9 w-full items-center px-3 text-left text-text-primary hover:bg-surface-hover"
              onClick={() => {
                const at = canvasMenu.at;
                setCanvasMenu(null);
                onAddIndividual?.(at);
              }}
            >
              {localize('com_ui_ontology_add_individual')}
            </button>
          </div>
        )}
        {model.classes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-text-secondary">
            {localize('com_ui_ontology_no_classes')}
          </div>
        )}
        {relationshipSource && (
          <div className="absolute bottom-3 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-border-medium bg-surface-primary px-3 py-2 text-xs text-text-secondary shadow-lg">
            <span className="min-w-0 flex-1 truncate">
              {localize('com_ui_ontology_relationship_pick_target', {
                name: relationshipSource,
              })}
            </span>
            <button
              type="button"
              onClick={() => setRelationshipSource(null)}
              className="rounded p-1 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={localize('com_ui_close')}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {error && (
          <div className="absolute bottom-3 left-3 right-3 z-10 flex items-start gap-2 rounded-lg border border-border-destructive bg-surface-primary p-3 text-xs text-text-destructive shadow-lg">
            <span className="min-w-0 flex-1">{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              className="rounded p-1 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={localize('com_ui_close')}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {renderInspector && selection && !reuseMode && (
          <OntologyInspector
            selection={selection}
            confirmationProgress={selectionConfirmation}
            relationshipCreationDisabled={readOnly}
            readOnly={readOnly}
            model={model}
            source={source}
            onChange={(nextSource, nextTarget) => {
              onChange(nextSource);
              if (nextTarget) {
                pendingTargetRef.current = nextTarget;
              }
            }}
            onSelectTarget={selectEntity}
            onClose={() => {
              applySelection(null);
              paintHighlights();
            }}
          />
        )}
      </div>
    </div>
  );
}
