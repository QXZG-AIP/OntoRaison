import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANNELS,
  OUT_OF_STOCK_PRODUCTS,
  PAID_STATUSES,
  PREV_MONTH,
  REVIEW_MONTH,
  SKU_CUTOFF_DATE,
  buildDataset,
  isEffectiveOrder,
  monthOf,
  mulberry32,
  settleAmount,
} from '../scripts/dataset.mjs';

const ds = buildDataset();
const codes = CHANNELS.map((channel) => channel.channel_code);
const targetOf = (code) => ds.targets.find((t) => t.channel_code === code).target_amount;
const zeroed = () => Object.fromEntries(codes.map((code) => [code, 0]));

/**
 * 故事锁定值：由 `dataset.mjs` 的生成逻辑决定，写死在这里，改生成逻辑就会被测试拦住。
 * 直播是唯一未达标渠道；`gmv` 一列用来证明「用下单毛额会把缺口掩盖掉」。
 */
const EXPECTED = {
  live: { target: 120000, settled: 88572, gmv: 145001 },
  search: { target: 130000, settled: 152583, gmv: 213296 },
  community: { target: 27000, settled: 29500, gmv: 46600 },
  private: { target: 43000, settled: 45587, gmv: 54315 },
  content: { target: 43000, settled: 48073, gmv: 62011 },
};

/** 复盘月按付款时间归属、按业务口径结算的销售额。 */
function settledByChannel(dateField = 'paid_at') {
  const totals = zeroed();
  for (const order of ds.orders) {
    if (monthOf(order[dateField]) === REVIEW_MONTH) {
      totals[order.channel_code] += settleAmount(order);
    }
  }
  return totals;
}

function effectiveCount(code, month = REVIEW_MONTH) {
  return ds.orders.filter((o) => o.channel_code === code && monthOf(o.paid_at) === month && isEffectiveOrder(o)).length;
}

function meanReadyItemPrice(code) {
  const rows = ds.orders.filter(
    (o) => o.channel_code === code && monthOf(o.paid_at) === REVIEW_MONTH && isEffectiveOrder(o),
  );
  return rows.reduce((total, o) => total + o.avg_item_price, 0) / rows.length;
}

/** 下单毛额：按创建时间归属，含未支付、压测单和赠品单。 */
function gmvByChannel(month = REVIEW_MONTH) {
  const totals = zeroed();
  for (const order of ds.orders) {
    if (monthOf(order.created_at) === month) {
      totals[order.channel_code] += order.gmv;
    }
  }
  return totals;
}

function refundRate(code) {
  const rows = ds.orders.filter(
    (o) => o.channel_code === code && monthOf(o.paid_at) === REVIEW_MONTH && PAID_STATUSES.includes(o.status),
  );
  return rows.filter((o) => o.status === 'refunded').length / rows.length;
}

function categoryOrders(code, category, month) {
  const productIds = new Set(ds.products.filter((p) => p.category === category).map((p) => p.product_id));
  const orderIds = new Set(ds.items.filter((i) => productIds.has(i.product_id)).map((i) => i.order_id));
  return ds.orders.filter(
    (o) => o.channel_code === code && monthOf(o.created_at) === month && orderIds.has(o.order_id),
  ).length;
}

function orderCount(code, month) {
  return ds.orders.filter((o) => o.channel_code === code && monthOf(o.created_at) === month).length;
}

test('mulberry32 is deterministic for a seed', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test('buildDataset returns identical data on every call', () => {
  assert.equal(JSON.stringify(buildDataset()), JSON.stringify(ds));
});

test('dataset has the documented size', () => {
  assert.equal(ds.channels.length, 5);
  assert.equal(ds.products.length, 15);
  assert.equal(ds.targets.length, 5);
  assert.ok(ds.orders.length > 1200 && ds.orders.length < 1700, `orders: ${ds.orders.length}`);
  assert.ok(ds.items.length > ds.orders.length, `items: ${ds.items.length}`);
});

test('order ids are unique and zero based sequential', () => {
  assert.equal(new Set(ds.orders.map((o) => o.order_id)).size, ds.orders.length);
  assert.equal(ds.orders[0].order_id, 'SO000001');
  assert.equal(ds.orders.at(-1).order_id, `SO${String(ds.orders.length).padStart(6, '0')}`);
});

test('the out-of-stock products are marked unavailable', () => {
  for (const id of OUT_OF_STOCK_PRODUCTS) {
    assert.equal(ds.products.find((p) => p.product_id === id).is_available, false, id);
  }
});

test('settled sales and targets match the documented story numbers', () => {
  const settled = settledByChannel();
  for (const code of codes) {
    assert.equal(settled[code], EXPECTED[code].settled, `${code} settled`);
    assert.equal(targetOf(code), EXPECTED[code].target, `${code} target`);
  }
});

test('only the live channel misses its target', () => {
  const settled = settledByChannel();
  const missing = codes.filter((code) => settled[code] < targetOf(code));
  assert.deepEqual(missing, ['live']);
});

test('the refund-heavy channel still meets its target', () => {
  const rates = Object.fromEntries(codes.map((code) => [code, refundRate(code)]));
  const worst = codes.slice().sort((a, b) => rates[b] - rates[a])[0];
  assert.equal(worst, 'community');
  assert.equal(rates.community.toFixed(3), '0.188');
  assert.ok(settledByChannel().community >= targetOf('community'));
});

test('live loses the most orders and its 美妆 orders fall after the stockout', () => {
  const drops = codes.map((code) => ({
    code,
    drop: categoryOrders(code, '美妆', PREV_MONTH) - categoryOrders(code, '美妆', REVIEW_MONTH),
  }));
  const worst = drops.slice().sort((a, b) => b.drop - a.drop)[0];
  assert.equal(worst.code, 'live');
  assert.ok(worst.drop > 40, `live 美妆 drop ${worst.drop}`);

  const deltas = codes.map((code) => ({ code, delta: orderCount(code, REVIEW_MONTH) - orderCount(code, PREV_MONTH) }));
  const biggest = deltas.slice().sort((a, b) => a.delta - b.delta)[0];
  assert.equal(biggest.code, 'live');
  assert.ok(biggest.delta < -40, `live order delta ${biggest.delta}`);
});

test('after the cutoff the review month books no 美妆 orders at all', () => {
  const productIds = new Set(ds.products.filter((p) => p.category === '美妆').map((p) => p.product_id));
  const orderIds = new Set(ds.items.filter((i) => productIds.has(i.product_id)).map((i) => i.order_id));
  const late = ds.orders.filter(
    (o) =>
      orderIds.has(o.order_id) &&
      monthOf(o.created_at) === REVIEW_MONTH &&
      o.created_at.slice(0, 10) >= SKU_CUTOFF_DATE,
  );
  assert.deepEqual(late, []);
});

test('counting GMV instead of settled sales hides the miss', () => {
  const gmv = gmvByChannel();
  for (const code of codes) {
    assert.equal(gmv[code], EXPECTED[code].gmv, `${code} gmv`);
  }
  assert.deepEqual(codes.filter((code) => gmv[code] < targetOf(code)), []);
  assert.ok(gmv.live > targetOf('live'), 'GMV makes live look on target');
  assert.ok(settledByChannel().live < targetOf('live'), 'settled sales shows live behind');
});

test('changing the attribution date changes settled sales and the gap', () => {
  const byPayment = settledByChannel().live;
  const byOrder = settledByChannel('created_at').live;
  assert.equal(byPayment, 88_572);
  assert.equal(byOrder, 89_814);
  assert.equal(targetOf('live') - byOrder, 30_186);
});

test('the ready-made item price column is not the settlement AOV', () => {
  const aov = settledByChannel().live / effectiveCount('live');
  assert.ok(aov > meanReadyItemPrice('live') * 1.2, `aov ${aov} vs ${meanReadyItemPrice('live')}`);
});

test('test and gift orders are excluded from the effective set', () => {
  assert.ok(ds.orders.some((o) => o.is_test_order));
  assert.ok(ds.orders.some((o) => o.is_gift));
  const paid = ds.orders.filter((o) => o.channel_code === 'live' && monthOf(o.paid_at) === REVIEW_MONTH && PAID_STATUSES.includes(o.status));
  assert.ok(effectiveCount('live') < paid.length);
});

test('isEffectiveOrder keeps only paid, non test, non gift orders', () => {
  const base = { status: 'paid', is_test_order: false, is_gift: false };
  assert.equal(isEffectiveOrder(base), true);
  for (const status of ['created', 'cancelled', 'refunded']) {
    assert.equal(isEffectiveOrder({ ...base, status }), false, status);
  }
  assert.equal(isEffectiveOrder({ ...base, is_test_order: true }), false);
  assert.equal(isEffectiveOrder({ ...base, is_gift: true }), false);
});

test('settleAmount returns paid minus refund only for effective orders', () => {
  assert.equal(settleAmount({ status: 'done', is_test_order: false, is_gift: false, paid_amount: 500, refund_amount: 0 }), 500);
  assert.equal(settleAmount({ status: 'refunded', is_test_order: false, is_gift: false, paid_amount: 500, refund_amount: 500 }), 0);
  assert.equal(settleAmount({ status: 'cancelled', is_test_order: false, is_gift: false, paid_amount: 0, refund_amount: 0 }), 0);
});

test('some effective orders carry a partial refund, so paid minus refund matters', () => {
  const partial = ds.orders.filter(
    (order) =>
      isEffectiveOrder(order) && order.refund_amount > 0 && order.refund_amount < order.paid_amount,
  );
  assert.ok(partial.length > 0, 'expected partial refunds on shipped / done orders');
  const sample = partial[0];
  assert.equal(settleAmount(sample), sample.paid_amount - sample.refund_amount);
});

test('monthOf reads the year and month prefix', () => {
  assert.equal(monthOf('2026-10-16 09:30:00'), '2026-10');
  assert.equal(monthOf(null), null);
});
