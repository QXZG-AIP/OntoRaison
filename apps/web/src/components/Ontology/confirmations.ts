import type {
  TCaliberAnchorField,
  TCaliberAnchorKind,
  TOntologyConfirmation,
  TOntologyConfirmationSummary,
} from '@ontology/shared';
import { DIAGNOSTIC_WARNING_STROKE } from './diagnostics/style';
import type { OntologyModel } from './model';

/** 已确认用绿系（morandi sage），待核沿用诊断警告色，避免另造一套颜色。 */
export const CONFIRMATION_CONFIRMED_COLOR = '#4e6f67';
export const CONFIRMATION_PENDING_COLOR = DIAGNOSTIC_WARNING_STROKE;

export type TConfirmationState = 'confirmed' | 'pending';

/**
 * 右侧面板里能挂核验控件的位置，是面板自己的槽位，刻意不直接复用锚点字段枚举，
 * 免得两套语义混在一起：
 * - description：对象/条目自身的含义说明（锚点不带 field）；
 * - definition：定义区（方法的定义，锚点 field=definition；或标准自身的含义说明，
 *   复用无 field 的历史锚点）；
 * - guidance：指标的计算方法与约束（锚点 field=guidance）；
 * - dimensions：指标的维度（锚点 field=dimensions）；
 * - timeDimensions：指标的时间维度（锚点 field=timeDimensions）。
 */
export type TConfirmationSlot =
  | 'description'
  | 'definition'
  | 'guidance'
  | 'dimensions'
  | 'timeDimensions';

export interface TAnchorProgress {
  total: number;
  confirmed: number;
  pending: number;
}

/** 归属对象引用（kind + ref），用于把多个锚点汇总到一行。 */
export type TAnchorRef = readonly [TCaliberAnchorKind, string];

/** 画布进度角标半径：要容下环心的「已核/应核」数字，故比纯环形略大。 */
export const CONFIRMATION_BADGE_RADIUS = 9;
export const CONFIRMATION_BADGE_STROKE_WIDTH = 2.6;
/** 角标外的白色分隔环宽度，让角标从节点底色上分离出来。 */
export const CONFIRMATION_BADGE_HALO_GAP = 1.6;
/** 未核部分（轨道）颜色：莫兰迪中灰米，白底上可见但不抢眼。 */
export const CONFIRMATION_BADGE_TRACK_COLOR = '#CFCABE';
/** 环心数字颜色：中性深灰，避免与「已核」的绿色语义混淆。 */
export const CONFIRMATION_BADGE_TEXT_COLOR = '#5F5F5F';

/**
 * 连续进度角标的绘制数据：一圈按「已核 / 应核」比例填充的环形进度。
 * 0% 只有浅色空环，随比例增长绿色弧线，100% 收成整圈。
 */
export type TConfirmationBadgeVisual = {
  /** 已核比例 0~1。 */
  ratio: number;
  /** 已核弧线路径；0% 时为 null（只画空环）。 */
  arcPath: string | null;
  /** 是否已全部核验（100% 时用整圆代替弧线，避免起止点重合）。 */
  full: boolean;
  /** 100% 时环心的对勾路径；非满分时为 null。 */
  checkPath: string | null;
  /** 非满环时环心的「已核/应核」数字；满环用对勾替代，故为 null。 */
  label: string | null;
};

/** 已确认比例（0~1）；无值得核单元时返回 null。 */
function confirmationRatio(progress: TAnchorProgress | null | undefined): number | null {
  if (!progress || progress.total <= 0) {
    return null;
  }
  return Math.min(1, Math.max(0, progress.confirmed / progress.total));
}

/** 自 12 点起顺时针的圆弧笔画路径（不带圆心连线，做环形进度）。 */
function confirmationArcPath(cx: number, cy: number, radius: number, ratio: number): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const start = -90;
  const end = start + ratio * 360;
  const x1 = cx + radius * Math.cos(toRad(start));
  const y1 = cy + radius * Math.sin(toRad(start));
  const x2 = cx + radius * Math.cos(toRad(end));
  const y2 = cy + radius * Math.sin(toRad(end));
  const largeArc = ratio > 0.5 ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`;
}

/** 环内居中的对勾路径，几何按半径等比缩放，保证落在整圈绿环的空心里。 */
function confirmationCheckPath(cx: number, cy: number, radius: number): string {
  const x1 = cx - radius * 0.44;
  const y1 = cy + radius * 0.04;
  const x2 = cx - radius * 0.12;
  const y2 = cy + radius * 0.36;
  const x3 = cx + radius * 0.46;
  const y3 = cy - radius * 0.36;
  return `M ${x1} ${y1} L ${x2} ${y2} L ${x3} ${y3}`;
}

/**
 * 环形进度角标：空环=0%，绿色弧线随已核比例增长，整圈绿+对勾=全部核验。
 * 无口径时返回 null（不画）。
 */
export function confirmationBadgeVisual(
  progress: TAnchorProgress | null | undefined,
  cx: number,
  cy: number,
  radius: number,
): TConfirmationBadgeVisual | null {
  const ratio = confirmationRatio(progress);
  if (ratio == null) {
    return null;
  }
  const full = ratio >= 1;
  return {
    ratio,
    arcPath: full || ratio <= 0 ? null : confirmationArcPath(cx, cy, radius, ratio),
    full,
    checkPath: full ? confirmationCheckPath(cx, cy, radius) : null,
    label: full ? null : `${progress!.confirmed}/${progress!.total}`,
  };
}

export interface ConfirmationIndex {
  /**
   * 汇总进度：本对象 + extraRefs（如名下关系的说明）。口径下沉到含义说明后，
   * 实体/指标行的分母 = 其名下所有「值得核」说明数（含方法定义、指标计算方法、
   * 指标维度这些下沉字段）；没有值得核单元时返回 null。
   */
  progressFor(
    kind: TCaliberAnchorKind,
    ref: string,
    extraRefs?: ReadonlyArray<TAnchorRef> | null,
  ): TAnchorProgress | null;
  /** 归属对象两态聚合（含各说明）：全部确认→confirmed，否则→pending；无单元→null。 */
  stateFor(kind: TCaliberAnchorKind, ref: string): TConfirmationState | null;
  /** 某个具体说明项（属性/函数）的两态；无单元→null。 */
  stateForItem(
    kind: TCaliberAnchorKind,
    ref: string,
    item: string,
  ): TConfirmationState | null;
  /** 某个具体说明项（属性/函数）的进度；无单元→null。 */
  progressForItem(kind: TCaliberAnchorKind, ref: string, item: string): TAnchorProgress | null;
  /**
   * 精确落在同一锚点（含 item + field）上的活跃「值得核」单元，供右侧面板把控件贴到
   * 对应字段旁。省略 item 表示对象自身的含义说明；省略 field 表示该说明的描述本身
   * （field 只用于「方法定义 / 指标计算方法 / 指标维度」这几个下沉字段）。
   */
  unitsFor(
    kind: TCaliberAnchorKind,
    ref: string,
    item?: string | null,
    field?: TCaliberAnchorField | null,
  ): TOntologyConfirmation[];
  /**
   * 与 progressFor 同口径的未核单元：同一归属对象（含 extraRefs）下所有「值得核」
   * 且未确认的单元，按稳定顺序；给 item 时只取该说明项。供进度圈点击跳转定位。
   */
  pendingUnits(
    kind: TCaliberAnchorKind,
    ref: string,
    options?: { item?: string | null; extraRefs?: ReadonlyArray<TAnchorRef> | null },
  ): TOntologyConfirmation[];
  /** 全本体分母（summary 优先，缺失时按明细现算）。 */
  total: number;
  confirmed: number;
  pending: number;
}

function anchorKey(kind: TCaliberAnchorKind, ref: string): string {
  return `${kind}:${ref}`;
}

function itemKey(kind: TCaliberAnchorKind, ref: string, item: string): string {
  return `${kind}:${ref}\u0000${item}`;
}

/** 精确定位锚点（含 item + field）的 key；省略即对象自身的含义说明（描述）。 */
function exactKey(
  kind: TCaliberAnchorKind,
  ref: string,
  item?: string | null,
  field?: TCaliberAnchorField | null,
): string {
  const trimmed = item?.trim();
  const scoped = trimmed ? itemKey(kind, ref, trimmed) : anchorKey(kind, ref);
  return field ? `${scoped}\u0000${field}` : scoped;
}

/** 分母只计「值得核」= tier 为 high/medium 的单元。 */
function isWorth(unit: TOntologyConfirmation): boolean {
  const tier = unit.worth?.tier;
  return tier === 'high' || tier === 'medium';
}

interface Aggregate {
  total: number;
  confirmed: number;
}

function accumulate(map: Map<string, Aggregate>, key: string, confirmed: boolean): void {
  const entry = map.get(key) ?? { total: 0, confirmed: 0 };
  entry.total += 1;
  if (confirmed) {
    entry.confirmed += 1;
  }
  map.set(key, entry);
}

/**
 * 归属对象（kind+ref）聚合 = 该对象下所有说明的口径之和；item 级聚合只统计
 * 挂了具体说明项的单元。summary.byAnchor 是权威口径，覆盖现算的归属聚合。
 */
export function buildConfirmationIndex(
  confirmations?: TOntologyConfirmation[] | null,
  summary?: TOntologyConfirmationSummary | null,
): ConfirmationIndex {
  const byOwner = new Map<string, Aggregate>();
  const byItem = new Map<string, Aggregate>();
  const byExact = new Map<string, TOntologyConfirmation[]>();
  const worthUnits: TOntologyConfirmation[] = [];

  for (const unit of confirmations ?? []) {
    if (!isWorth(unit)) {
      continue;
    }
    worthUnits.push(unit);
    const confirmed = unit.status === 'confirmed';
    accumulate(byOwner, anchorKey(unit.anchor.kind, unit.anchor.ref), confirmed);
    const item = unit.anchor.item?.trim();
    if (item) {
      accumulate(byItem, itemKey(unit.anchor.kind, unit.anchor.ref, item), confirmed);
    }
    const key = exactKey(unit.anchor.kind, unit.anchor.ref, unit.anchor.item, unit.anchor.field);
    const list = byExact.get(key) ?? [];
    list.push(unit);
    byExact.set(key, list);
  }

  // summary.byAnchor 按归属对象聚合，是权威口径。
  for (const entry of summary?.byAnchor ?? []) {
    byOwner.set(anchorKey(entry.anchor.kind, entry.anchor.ref), {
      total: entry.total,
      confirmed: entry.confirmed,
    });
  }

  const stateOf = (entry: Aggregate | undefined): TConfirmationState | null => {
    if (!entry || entry.total <= 0) {
      return null;
    }
    return entry.confirmed >= entry.total ? 'confirmed' : 'pending';
  };

  const progressOf = (entry: Aggregate | undefined): TAnchorProgress | null => {
    if (!entry || entry.total <= 0) {
      return null;
    }
    return {
      total: entry.total,
      confirmed: entry.confirmed,
      pending: Math.max(0, entry.total - entry.confirmed),
    };
  };

  const progressFor = (
    kind: TCaliberAnchorKind,
    ref: string,
    extraRefs?: ReadonlyArray<TAnchorRef> | null,
  ): TAnchorProgress | null => {
    let total = 0;
    let confirmed = 0;
    const add = (entry: Aggregate | undefined) => {
      if (entry) {
        total += entry.total;
        confirmed += entry.confirmed;
      }
    };
    add(byOwner.get(anchorKey(kind, ref)));
    for (const [extraKind, extraRef] of extraRefs ?? []) {
      add(byOwner.get(anchorKey(extraKind, extraRef)));
    }
    if (total <= 0) {
      return null;
    }
    return { total, confirmed, pending: Math.max(0, total - confirmed) };
  };

  const stateFor = (kind: TCaliberAnchorKind, ref: string): TConfirmationState | null =>
    stateOf(byOwner.get(anchorKey(kind, ref)));

  const stateForItem = (
    kind: TCaliberAnchorKind,
    ref: string,
    item: string,
  ): TConfirmationState | null => stateOf(byItem.get(itemKey(kind, ref, item)));

  const progressForItem = (
    kind: TCaliberAnchorKind,
    ref: string,
    item: string,
  ): TAnchorProgress | null => progressOf(byItem.get(itemKey(kind, ref, item)));

  const unitsFor = (
    kind: TCaliberAnchorKind,
    ref: string,
    item?: string | null,
    field?: TCaliberAnchorField | null,
  ): TOntologyConfirmation[] => byExact.get(exactKey(kind, ref, item, field)) ?? [];

  const pendingUnits = (
    kind: TCaliberAnchorKind,
    ref: string,
    options: { item?: string | null; extraRefs?: ReadonlyArray<TAnchorRef> | null } = {},
  ): TOntologyConfirmation[] => {
    const item = options.item?.trim();
    if (item) {
      // 说明项级：同一 item 下所有字段（描述 / 定义…）都算，供方法行跳转。
      return worthUnits.filter(
        (unit) =>
          unit.status !== 'confirmed' &&
          unit.anchor.kind === kind &&
          unit.anchor.ref === ref &&
          unit.anchor.item?.trim() === item,
      );
    }
    const keys = new Set<string>([anchorKey(kind, ref)]);
    for (const [extraKind, extraRef] of options.extraRefs ?? []) {
      keys.add(anchorKey(extraKind, extraRef));
    }
    return worthUnits.filter(
      (unit) =>
        unit.status !== 'confirmed' && keys.has(anchorKey(unit.anchor.kind, unit.anchor.ref)),
    );
  };

  let computedTotal = 0;
  let computedConfirmed = 0;
  for (const entry of byOwner.values()) {
    computedTotal += entry.total;
    computedConfirmed += entry.confirmed;
  }

  return {
    progressFor,
    stateFor,
    stateForItem,
    progressForItem,
    unitsFor,
    pendingUnits,
    total: summary?.total ?? computedTotal,
    confirmed: summary?.confirmed ?? computedConfirmed,
    pending: summary?.pending ?? Math.max(0, computedTotal - computedConfirmed),
  };
}

/** 捕捉同一个锚点可能的别名（内部名/定义名/显示名），去重后作为候选。 */
function anchorRefCandidates(relationship: {
  name: string;
  definitionName: string;
  displayName: string;
}): string[] {
  return [...new Set([relationship.name, relationship.definitionName, relationship.displayName].filter(Boolean))];
}

/** 关系 id → anchor.ref 候选（去重），供关系子行按锚点定位状态。 */
export function relationshipRefsByModel(model: OntologyModel): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const relationship of model.relationships) {
    map.set(relationship.id, anchorRefCandidates(relationship));
  }
  return map;
}

/**
 * 每个类要并入汇总的「名下关系说明」锚点。实体节点/实体行的汇总都要带上它，
 * 画布角标与侧栏进度才与展开后的子项一致。
 */
export function classAggregateRefs(model: OntologyModel): Map<string, TAnchorRef[]> {
  const map = new Map<string, TAnchorRef[]>();
  for (const relationship of model.relationships) {
    const refs = map.get(relationship.from) ?? [];
    const seen = new Set(refs.map(([, ref]) => ref));
    for (const ref of anchorRefCandidates(relationship)) {
      if (seen.has(ref)) {
        continue;
      }
      seen.add(ref);
      refs.push(['relationship', ref]);
    }
    map.set(relationship.from, refs);
  }
  return map;
}

/** 每个指标要并入汇总的「名下标准说明」锚点（标准须实际存在）。 */
export function metricAggregateRefs(model: OntologyModel): Map<string, TAnchorRef[]> {
  const map = new Map<string, TAnchorRef[]>();
  const declared = new Set(model.standards.map((standard) => standard.name));
  for (const metric of model.metrics) {
    const refs = [...new Set(metric.judgedBy)]
      .filter((name) => declared.has(name))
      .map((name) => ['standard', name] as TAnchorRef);
    if (refs.length > 0) {
      map.set(metric.name, refs);
    }
  }
  return map;
}
