import { createHash } from 'node:crypto';
import {
  CALIBER_ANCHOR_FIELDS,
  CALIBER_ANCHOR_KINDS,
  CALIBER_ITEM_KINDS,
  CALIBER_TIERS,
  type TCaliberAnchor,
  type TCaliberAnchorField,
  type TCaliberAnchorKind,
  type TCaliberAnchorProgress,
  type TCaliberItemKind,
  type TCaliberStatus,
  type TCaliberTier,
  type TCaliberUnitInput,
  type TCaliberWorth,
  type TOntologyConfirmation,
  type TOntologyConfirmationListResponse,
  type TOntologyConfirmationSummary,
} from '@ontology/shared';
import { StorageNotInitializedError } from '../../storage/errors.js';
import { getStore } from '../../storage/index.js';
import type { ConfirmationInsert, ConfirmationRecord, Storage } from '../../storage/ports.js';
import { ConfirmationError } from './types.js';

const DEFAULT_WORTH_FACTOR = 0.5;

/** Replaces the old model-registry guard so the REST error body stays identical. */
function requireStore(): Storage {
  try {
    return getStore();
  } catch (error) {
    if (error instanceof StorageNotInitializedError) {
      throw new ConfirmationError(
        'Confirmation model is not registered. Ensure createModels() ran at startup.',
        500,
        'INTERNAL_ERROR',
      );
    }
    throw error;
  }
}

/** 归一化口径文本：去首尾空白并折叠连续空白，让指纹不受排版影响。 */
function normalizeStatement(statement: string): string {
  return statement.trim().replace(/\s+/g, ' ');
}

function isAnchorKind(value: unknown): value is TCaliberAnchorKind {
  return typeof value === 'string' && (CALIBER_ANCHOR_KINDS as readonly string[]).includes(value);
}

function isItemKind(value: unknown): value is TCaliberItemKind {
  return typeof value === 'string' && (CALIBER_ITEM_KINDS as readonly string[]).includes(value);
}

function isAnchorField(value: unknown): value is TCaliberAnchorField {
  return typeof value === 'string' && (CALIBER_ANCHOR_FIELDS as readonly string[]).includes(value);
}

/**
 * 校验并归一化锚点，作为写入前的唯一入口：kind/ref 必填，item 去空白（空白即省略），
 * itemKind/field 若显式给出必须属于各自枚举。这样非法锚点统一在这里被拒（400），
 * 不会因为 SQLite 宽松、Mongo 严格而产生两端行为不一致。
 */
export function normalizeAnchor(anchor: TCaliberAnchor): TCaliberAnchor {
  if (!anchor || typeof anchor !== 'object') {
    throw new ConfirmationError('anchor is required.', 400, 'INVALID_INPUT');
  }
  if (!isAnchorKind(anchor.kind)) {
    throw new ConfirmationError(`Invalid anchor kind: ${String(anchor.kind)}`, 400, 'INVALID_INPUT');
  }
  const ref = typeof anchor.ref === 'string' ? anchor.ref.trim() : '';
  if (!ref) {
    throw new ConfirmationError('anchor.ref is required.', 400, 'INVALID_INPUT');
  }
  const item = typeof anchor.item === 'string' && anchor.item.trim() ? anchor.item.trim() : null;
  if (anchor.itemKind != null && !isItemKind(anchor.itemKind)) {
    throw new ConfirmationError(
      `Invalid anchor itemKind: ${String(anchor.itemKind)}`,
      400,
      'INVALID_INPUT',
    );
  }
  if (anchor.field != null && !isAnchorField(anchor.field)) {
    throw new ConfirmationError(
      `Invalid anchor field: ${String(anchor.field)}`,
      400,
      'INVALID_INPUT',
    );
  }
  return {
    kind: anchor.kind,
    ref,
    item,
    itemKind: anchor.itemKind ?? null,
    field: anchor.field ?? null,
  };
}

/**
 * 指纹是身份：口径文本、归属对象或具体说明项一变，指纹就变，确认状态才能被
 * 正确降级。截断到 16 位十六进制足以区分，同时保持列宽可控。
 *
 * `field` 只有显式指定时才并入材料串：历史记录（锚点不带 field）的指纹保持原值，
 * 不会因为新增字段维度而集体失效。
 */
export function fingerprintOf(anchor: TCaliberAnchor, statement: string): string {
  const item = anchor.item?.trim() ?? '';
  const itemKind = item ? (anchor.itemKind ?? '') : '';
  const field = anchor.field ?? '';
  const scope = `${anchor.kind}|${anchor.ref}|${itemKind}|${item}`;
  const material = `${field ? `${scope}|${field}` : scope}|${normalizeStatement(statement)}`;
  return createHash('sha256').update(material).digest('hex').slice(0, 16);
}

/**
 * 未提供 unitId 时按锚点 + 指纹前缀派生一个稳定 id；说明项、说明项类别与字段均参与
 * id 命名，让 id 自解释且不同来源不会撞名。
 */
export function deriveUnitId(anchor: TCaliberAnchor, statement: string): string {
  const item = anchor.item?.trim();
  const itemKind = item && anchor.itemKind ? `${anchor.itemKind}:` : '';
  const field = anchor.field ?? '';
  const base = item
    ? `${anchor.kind}:${anchor.ref}:${itemKind}${item}`
    : `${anchor.kind}:${anchor.ref}`;
  const scope = field ? `${base}:${field}` : base;
  return `${scope}:${fingerprintOf(anchor, statement).slice(0, 8)}`;
}

function resolveUnitId(unit: TCaliberUnitInput, anchor: TCaliberAnchor): string {
  const provided = unit.unitId?.trim();
  return provided ? provided : deriveUnitId(anchor, unit.statement);
}

function clamp01(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_WORTH_FACTOR;
  }
  return Math.min(1, Math.max(0, value));
}

function isTier(value: unknown): value is TCaliberTier {
  return typeof value === 'string' && (CALIBER_TIERS as readonly string[]).includes(value);
}

/** score = uncertainty * impactVisibility * reuse；分档阈值 0.5 / 0.2。 */
function deriveTier(score: number): TCaliberTier {
  if (score >= 0.5) {
    return 'high';
  }
  if (score >= 0.2) {
    return 'medium';
  }
  return 'low';
}

/** 三因子缺省 0.5 并各自 clamp 到 [0,1]；tier 合法则用之，否则按分数派生。 */
export function normalizeWorth(input?: Partial<TCaliberWorth>): TCaliberWorth {
  const uncertainty = clamp01(input?.uncertainty);
  const impactVisibility = clamp01(input?.impactVisibility);
  const reuse = clamp01(input?.reuse);
  const tier = isTier(input?.tier)
    ? input.tier
    : deriveTier(uncertainty * impactVisibility * reuse);
  return { uncertainty, impactVisibility, reuse, tier };
}

/** Date→ISO 字符串；可空字段保持 null。 */
export function toPublic(record: ConfirmationRecord): TOntologyConfirmation {
  return {
    id: record.id,
    ontologyId: record.ontologyId,
    unitId: record.unitId,
    anchor: record.anchor,
    statement: record.statement,
    impact: record.impact,
    fingerprint: record.fingerprint,
    status: record.status,
    worth: record.worth,
    userQuote: record.userQuote,
    confirmedAt: record.confirmedAt ? record.confirmedAt.toISOString() : null,
    sourceSession: record.sourceSession ?? null,
    revision: record.revision,
    orphanedAt: record.orphanedAt ? record.orphanedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * 分母只计“值得核”= tier 为 high/medium 的活跃单元；byAnchor 按 key 升序稳定输出。
 *
 * 注意 byAnchor 按归属对象（kind + ref）汇总，`entry.anchor` 只代表该对象本身，
 * 不带 item/field 下沉信息——一项下所有说明/字段都并进同一行，因此不能据此判断
 * 具体是哪条说明或字段，需要细节请读 confirmations 明细。
 */
export function buildSummary(records: ConfirmationRecord[]): TOntologyConfirmationSummary {
  const worth = records.filter(
    (record) =>
      !record.orphanedAt && (record.worth.tier === 'high' || record.worth.tier === 'medium'),
  );
  const byAnchorMap = new Map<string, TCaliberAnchorProgress>();
  let confirmed = 0;
  for (const record of worth) {
    if (record.status === 'confirmed') {
      confirmed += 1;
    }
    const key = `${record.anchor.kind}:${record.anchor.ref}`;
    const entry =
      byAnchorMap.get(key) ?? { anchor: record.anchor, total: 0, confirmed: 0, pending: 0 };
    entry.total += 1;
    if (record.status === 'confirmed') {
      entry.confirmed += 1;
    }
    entry.pending = entry.total - entry.confirmed;
    byAnchorMap.set(key, entry);
  }
  const byAnchor = [...byAnchorMap.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, value]) => value);
  const total = worth.length;
  return { total, confirmed, pending: total - confirmed, byAnchor };
}

function toListResponse(records: ConfirmationRecord[]): TOntologyConfirmationListResponse {
  const active = records.filter((record) => !record.orphanedAt);
  return {
    confirmations: active.map(toPublic),
    summary: buildSummary(records),
  };
}

/** revision 读不到即视本体不存在（软删/未建）。 */
async function requireRevision(ontologyId: string): Promise<number> {
  const revision = await requireStore().ontologies.revisionOf(ontologyId);
  if (revision === null) {
    throw new ConfirmationError('Ontology not found.', 404, 'NOT_FOUND');
  }
  return revision;
}

export async function listConfirmations(
  ontologyId: string,
): Promise<TOntologyConfirmationListResponse> {
  await requireRevision(ontologyId);
  const records = await requireStore().confirmations.listByOntology(ontologyId);
  return toListResponse(records);
}

/**
 * 把一批口径单元同步进确认记录。
 *
 * 内容指纹变 → 已确认的降级为 changed（待确认的保持原状态）；指纹没变 →
 * 只刷新 revision/sourceSession，绝不动 status/confirmedAt/userQuote。本次
 * 未出现的活跃行会被标记为孤儿（进入历史池）。
 */
export async function syncConfirmations(
  ontologyId: string,
  units: TCaliberUnitInput[],
  sourceSession?: string,
): Promise<TOntologyConfirmationListResponse> {
  const revision = await requireRevision(ontologyId);
  const repo = requireStore().confirmations;
  const now = new Date();
  const keepUnitIds: string[] = [];

  for (const unit of units) {
    const anchor = normalizeAnchor(unit.anchor);
    const unitId = resolveUnitId(unit, anchor);
    keepUnitIds.push(unitId);
    const fingerprint = fingerprintOf(anchor, unit.statement);
    const existing = await repo.findByUnit(ontologyId, unitId);

    if (!existing) {
      const insert: ConfirmationInsert = {
        id: `${ontologyId}:${unitId}`,
        ontologyId,
        unitId,
        anchor,
        statement: unit.statement,
        impact: unit.impact ?? '',
        fingerprint,
        status: unit.status ?? 'inferred',
        worth: normalizeWorth(unit.worth),
        userQuote: unit.userQuote,
        confirmedAt: unit.status === 'confirmed' ? now : null,
        sourceSession: unit.sourceSession ?? sourceSession ?? null,
        revision,
        orphanedAt: null,
      };
      await repo.insert(insert);
      continue;
    }

    if (existing.fingerprint !== fingerprint) {
      // 待确认内容变化：已确认的降级为 changed，其余保持原状态。
      const nextStatus: TCaliberStatus =
        existing.status === 'confirmed' ? 'changed' : existing.status;
      await repo.update(existing.id, {
        anchor,
        statement: unit.statement,
        impact: unit.impact ?? existing.impact,
        fingerprint,
        status: nextStatus,
        worth: normalizeWorth(unit.worth),
        revision,
        sourceSession: sourceSession ?? existing.sourceSession,
        orphanedAt: null,
      });
    } else {
      // 指纹相同：只刷新同步元数据，复活孤儿行，但不触碰确认状态。
      await repo.update(existing.id, {
        revision,
        sourceSession: sourceSession ?? existing.sourceSession,
        orphanedAt: null,
      });
    }
  }

  await repo.orphanMissing(ontologyId, keepUnitIds, now);
  return listConfirmations(ontologyId);
}

export async function confirmCaliber(
  ontologyId: string,
  unitId: string,
  opts: { userQuote?: string; sourceSession?: string },
): Promise<TOntologyConfirmation> {
  const revision = await requireRevision(ontologyId);
  const repo = requireStore().confirmations;
  const existing = await repo.findByUnit(ontologyId, unitId);
  if (!existing) {
    throw new ConfirmationError('Confirmation not found.', 404, 'NOT_FOUND');
  }
  const updated = await repo.update(existing.id, {
    status: 'confirmed',
    confirmedAt: new Date(),
    userQuote: opts.userQuote,
    sourceSession: opts.sourceSession ?? existing.sourceSession,
    revision,
  });
  if (!updated) {
    throw new ConfirmationError('Confirmation not found.', 404, 'NOT_FOUND');
  }
  return toPublic(updated);
}

/**
 * 手动撤销核验：把已确认的口径退回「推断待确认」。仅重置状态，不动内容指纹，
 * 因此再次核验时仍命中同一条单元。
 */
export async function unconfirmCaliber(
  ontologyId: string,
  unitId: string,
): Promise<TOntologyConfirmation> {
  const revision = await requireRevision(ontologyId);
  const repo = requireStore().confirmations;
  const existing = await repo.findByUnit(ontologyId, unitId);
  if (!existing) {
    throw new ConfirmationError('Confirmation not found.', 404, 'NOT_FOUND');
  }
  const updated = await repo.update(existing.id, {
    status: 'inferred',
    confirmedAt: null,
    userQuote: undefined,
    revision,
  });
  if (!updated) {
    throw new ConfirmationError('Confirmation not found.', 404, 'NOT_FOUND');
  }
  return toPublic(updated);
}

export async function removeConfirmation(
  ontologyId: string,
  unitId: string,
): Promise<{ orphaned: true }> {
  await requireRevision(ontologyId);
  const repo = requireStore().confirmations;
  const existing = await repo.findByUnit(ontologyId, unitId);
  if (!existing) {
    throw new ConfirmationError('Confirmation not found.', 404, 'NOT_FOUND');
  }
  await repo.update(existing.id, { orphanedAt: new Date() });
  return { orphaned: true };
}
