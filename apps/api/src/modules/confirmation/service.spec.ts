import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getStore, initStorage } from '../../storage/index.js';
import type { OntologyInsert } from '../../storage/ports.js';
import {
  confirmCaliber,
  deriveUnitId,
  fingerprintOf,
  listConfirmations,
  removeConfirmation,
  syncConfirmations,
  unconfirmCaliber,
} from './service.js';
import { ConfirmationError } from './types.js';

/**
 * 口径核对（确认）服务：确认状态独立存储、以内容指纹为身份。契约本身在
 * `storage/storage.contract.spec.ts`，这里验证服务层的失效规则与派生逻辑。
 */

const ONTOLOGY_ID = 'ont_conf';
const HIGH = { uncertainty: 1, impactVisibility: 1, reuse: 1 };

function ontology(over: Partial<OntologyInsert> = {}): OntologyInsert {
  const content = 'ontology: conf\n';
  return {
    id: ONTOLOGY_ID,
    slug: 'conf',
    displayName: 'Conf',
    ontologyKey: 'conf',
    version: '1.0.0',
    description: '',
    content,
    contentBytes: Buffer.byteLength(content, 'utf8'),
    revision: 1,
    appliedVersionNumber: null,
    stats: { classCount: 0, relationshipCount: 0 },
    source: 'manual',
    products: [],
    deletedAt: null,
    ...over,
  };
}

describe('confirmation service on sqlite', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'onto-conf-'));
    await initStorage({ driver: 'sqlite', file: path.join(dir, 'confirmations.db') });
    await getStore().ontologies.insert(ontology());
  });

  afterEach(async () => {
    await getStore().close();
    await rm(dir, { recursive: true, force: true });
  });

  it('sync 新建单元默认 inferred，summary 分母只计 high/medium', async () => {
    const response = await syncConfirmations(ONTOLOGY_ID, [
      { anchor: { kind: 'class', ref: 'Order' }, statement: '订单指已支付订单', worth: HIGH },
      {
        anchor: { kind: 'class', ref: 'Draft' },
        statement: '草稿不算订单',
        worth: { uncertainty: 0.1, impactVisibility: 0.1, reuse: 0.1 },
      },
    ]);

    const byRef = new Map(response.confirmations.map((item) => [item.anchor.ref, item]));
    expect(byRef.get('Order')?.status).toBe('inferred');
    expect(response.summary.total).toBe(1);
    expect(response.summary.confirmed).toBe(0);
    expect(response.summary.pending).toBe(1);
    expect(response.summary.byAnchor.map((entry) => entry.anchor.ref)).toEqual(['Order']);
  });

  it('confirm 后 status=confirmed 且 confirmedAt 非空', async () => {
    const synced = await syncConfirmations(ONTOLOGY_ID, [
      { anchor: { kind: 'class', ref: 'Order' }, statement: 's', worth: HIGH },
    ]);
    const unitId = synced.confirmations[0]!.unitId;

    const confirmed = await confirmCaliber(ONTOLOGY_ID, unitId, { userQuote: '对，含支付中' });

    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.confirmedAt).not.toBeNull();
    expect(confirmed.userQuote).toBe('对，含支付中');

    const list = await listConfirmations(ONTOLOGY_ID);
    expect(list.summary.confirmed).toBe(1);
    expect(list.summary.pending).toBe(0);
  });

  it('unconfirm 把已确认退回 inferred 并清空 confirmedAt', async () => {
    const synced = await syncConfirmations(ONTOLOGY_ID, [
      { anchor: { kind: 'class', ref: 'Order' }, statement: 's', worth: HIGH },
    ]);
    const unitId = synced.confirmations[0]!.unitId;
    await confirmCaliber(ONTOLOGY_ID, unitId, { userQuote: '对' });

    const reverted = await unconfirmCaliber(ONTOLOGY_ID, unitId);
    expect(reverted.status).toBe('inferred');
    expect(reverted.confirmedAt).toBeNull();

    const list = await listConfirmations(ONTOLOGY_ID);
    expect(list.summary.confirmed).toBe(0);
    expect(list.summary.pending).toBe(1);
  });

  it('同一 unitId 内容变化：confirmed 降级为 changed，inferred 保持 inferred', async () => {
    await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: '第一版', worth: HIGH },
      { unitId: 'u2', anchor: { kind: 'class', ref: 'B' }, statement: '第一版', worth: HIGH },
    ]);
    await confirmCaliber(ONTOLOGY_ID, 'u1', {});

    const afterChange = await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: '改过的话术', worth: HIGH },
      { unitId: 'u2', anchor: { kind: 'class', ref: 'B' }, statement: '改过的话术', worth: HIGH },
    ]);

    const byId = new Map(afterChange.confirmations.map((item) => [item.unitId, item]));
    expect(byId.get('u1')?.status).toBe('changed');
    expect(byId.get('u2')?.status).toBe('inferred');
  });

  it('修改某属性说明只降级该说明项，类上其它口径保持已确认', async () => {
    const propertyAnchor = {
      kind: 'class' as const,
      ref: 'Order',
      item: 'amount',
      itemKind: 'property' as const,
    };
    const classAnchor = { kind: 'class' as const, ref: 'Order' };

    await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u-prop', anchor: propertyAnchor, statement: '金额口径', worth: HIGH },
      { unitId: 'u-class', anchor: classAnchor, statement: '订单口径', worth: HIGH },
    ]);
    await confirmCaliber(ONTOLOGY_ID, 'u-prop', {});
    await confirmCaliber(ONTOLOGY_ID, 'u-class', {});

    const afterChange = await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u-prop', anchor: propertyAnchor, statement: '金额口径改了', worth: HIGH },
      { unitId: 'u-class', anchor: classAnchor, statement: '订单口径', worth: HIGH },
    ]);

    const byId = new Map(afterChange.confirmations.map((item) => [item.unitId, item]));
    expect(byId.get('u-prop')?.status).toBe('changed');
    expect(byId.get('u-class')?.status).toBe('confirmed');
  });

  it('unitId 从 sync 列表消失 → orphanedAt 非空且不再出现在 list', async () => {
    await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: 'a', worth: HIGH },
      { unitId: 'u2', anchor: { kind: 'class', ref: 'B' }, statement: 'b', worth: HIGH },
    ]);

    const next = await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: 'a', worth: HIGH },
    ]);

    expect(next.confirmations.map((item) => item.unitId)).toEqual(['u1']);
    const orphan = await getStore().confirmations.findByUnit(ONTOLOGY_ID, 'u2');
    expect(orphan?.orphanedAt).not.toBeNull();

    // 重新同步会复活孤儿行。
    const revived = await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: 'a', worth: HIGH },
      { unitId: 'u2', anchor: { kind: 'class', ref: 'B' }, statement: 'b', worth: HIGH },
    ]);
    expect(revived.confirmations.map((item) => item.unitId)).toEqual(['u1', 'u2']);
  });

  it('removeConfirmation 将单元置为孤儿', async () => {
    await syncConfirmations(ONTOLOGY_ID, [
      { unitId: 'u1', anchor: { kind: 'class', ref: 'A' }, statement: 'a', worth: HIGH },
    ]);

    expect(await removeConfirmation(ONTOLOGY_ID, 'u1')).toEqual({ orphaned: true });
    const orphan = await getStore().confirmations.findByUnit(ONTOLOGY_ID, 'u1');
    expect(orphan?.orphanedAt).not.toBeNull();
    expect((await listConfirmations(ONTOLOGY_ID)).confirmations).toEqual([]);
  });

  it('派生 unitId 与指纹稳定（同输入同指纹、空白折叠）', async () => {
    const anchor = { kind: 'relationship' as const, ref: 'suppliedBy' };

    const loose = fingerprintOf(anchor, '  一个   口径 ');
    const tight = fingerprintOf(anchor, '一个 口径');
    expect(loose).toBe(tight);
    expect(loose).toHaveLength(16);

    const synced = await syncConfirmations(ONTOLOGY_ID, [
      { anchor, statement: '一个 口径', worth: HIGH },
    ]);
    expect(synced.confirmations[0]!.unitId).toBe(deriveUnitId(anchor, '一个 口径'));
  });

  it('本体不存在 → 404', async () => {
    await expect(syncConfirmations('missing', [])).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(listConfirmations('missing')).rejects.toBeInstanceOf(ConfirmationError);
    await expect(confirmCaliber('missing', 'u1', {})).rejects.toMatchObject({ status: 404 });
  });

  it('下沉字段自成单元：与同说明的描述分开计数，汇总仍归到各自对象', async () => {
    await syncConfirmations(ONTOLOGY_ID, [
      {
        unitId: 'u-desc',
        anchor: { kind: 'metric', ref: 'sales' },
        statement: '销售额口径',
        worth: HIGH,
      },
      {
        unitId: 'u-guide',
        anchor: { kind: 'metric', ref: 'sales', field: 'guidance' },
        statement: '销售额计算方法',
        worth: HIGH,
      },
      {
        unitId: 'u-dims',
        anchor: { kind: 'metric', ref: 'sales', field: 'dimensions' },
        statement: '销售额维度',
        worth: HIGH,
      },
      {
        unitId: 'u-time',
        anchor: { kind: 'metric', ref: 'sales', field: 'timeDimensions' },
        statement: '销售额时间维度',
        worth: HIGH,
      },
    ]);

    const list = await listConfirmations(ONTOLOGY_ID);
    expect(list.summary.total).toBe(4);
    expect(list.summary.byAnchor).toHaveLength(1);
    expect(list.summary.byAnchor[0]!.anchor.ref).toBe('sales');
    expect(list.summary.byAnchor[0]!.total).toBe(4);

    // 描述与下沉字段、以及不同字段之间的指纹互不相同。
    const desc = fingerprintOf({ kind: 'metric', ref: 'sales' }, 'x');
    const guide = fingerprintOf({ kind: 'metric', ref: 'sales', field: 'guidance' }, 'x');
    const dims = fingerprintOf({ kind: 'metric', ref: 'sales', field: 'dimensions' }, 'x');
    const time = fingerprintOf({ kind: 'metric', ref: 'sales', field: 'timeDimensions' }, 'x');
    expect(new Set([desc, guide, dims, time]).size).toBe(4);

    // derived unitId 命名带上字段，不同字段不会撞 id。
    expect(deriveUnitId({ kind: 'metric', ref: 'sales', field: 'guidance' }, 'x')).toContain(
      ':guidance:',
    );
  });

  it('sync 校验锚点：kind/ref 必填，field/itemKind 必须合法', async () => {
    const cases = [
      { anchor: { kind: 'bogus', ref: 'A' }, statement: 's' },
      { anchor: { kind: 'class', ref: '   ' }, statement: 's' },
      { anchor: { kind: 'metric', ref: 'sales', field: 'nope' }, statement: 's' },
      { anchor: { kind: 'class', ref: 'Order', item: 'x', itemKind: 'nope' }, statement: 's' },
    ] as const;
    for (const unit of cases) {
      await expect(syncConfirmations(ONTOLOGY_ID, [unit as never])).rejects.toMatchObject({
        status: 400,
        code: 'INVALID_INPUT',
      });
    }
    // 非法锚点不落库。
    expect((await listConfirmations(ONTOLOGY_ID)).confirmations).toEqual([]);
  });

  it('deriveUnitId 纳入 itemKind：同名属性与方法不会撞 id 前缀', () => {
    const asProperty = deriveUnitId({ kind: 'class', ref: 'Order', item: 'amount' }, 's');
    const asFunction = deriveUnitId(
      { kind: 'class', ref: 'Order', item: 'amount', itemKind: 'function' },
      's',
    );
    expect(asFunction).toContain(':function:');
    expect(asFunction).not.toBe(asProperty);
  });
});
