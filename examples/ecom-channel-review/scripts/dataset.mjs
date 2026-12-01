export const SEED = 20261123;

export const PREV_MONTH = '2026-09';
export const REVIEW_MONTH = '2026-10';

/** 复盘月美妆断货起始日；此后该品类的 SKU 全部停售，不再产生美妆订单。 */
export const SKU_CUTOFF_DATE = '2026-10-16';

/**
 * 断货 SKU。美妆三个 SKU 都在列，所以整个美妆品类会整档停售；
 * `STOCKOUT_CATEGORIES` 由它派生，生成逻辑据此跳过整个品类的订单。
 */
export const OUT_OF_STOCK_PRODUCTS = ['P101', 'P102', 'P103'];

export const CHANNELS = [
  { channel_code: 'live', channel_name: '直播', channel_type: '内容电商' },
  { channel_code: 'search', channel_name: '搜索', channel_type: '平台电商' },
  { channel_code: 'community', channel_name: '社区团购', channel_type: '社群电商' },
  { channel_code: 'private', channel_name: '私域', channel_type: '社群电商' },
  { channel_code: 'content', channel_name: '内容社区', channel_type: '内容电商' },
];

export const PRODUCTS = [
  { product_id: 'P101', product_name: '焕颜精华液 30ml', category: '美妆', list_price: 529, is_available: false },
  { product_id: 'P102', product_name: '保湿面霜 50g', category: '美妆', list_price: 449, is_available: false },
  { product_id: 'P103', product_name: '丝绒口红', category: '美妆', list_price: 369, is_available: false },
  { product_id: 'P201', product_name: '空气循环扇', category: '家电', list_price: 699, is_available: true },
  { product_id: 'P202', product_name: '扫地机器人', category: '家电', list_price: 1899, is_available: true },
  { product_id: 'P203', product_name: '电动牙刷', category: '家电', list_price: 259, is_available: true },
  { product_id: 'P301', product_name: '坚果礼盒', category: '食品', list_price: 128, is_available: true },
  { product_id: 'P302', product_name: '精品咖啡豆 500g', category: '食品', list_price: 168, is_available: true },
  { product_id: 'P303', product_name: '低脂牛奶整箱', category: '食品', list_price: 89, is_available: true },
  { product_id: 'P401', product_name: '羊毛针织衫', category: '服饰', list_price: 459, is_available: true },
  { product_id: 'P402', product_name: '轻羽绒外套', category: '服饰', list_price: 899, is_available: true },
  { product_id: 'P403', product_name: '纯棉基础 T 恤', category: '服饰', list_price: 99, is_available: true },
  { product_id: 'P501', product_name: '婴儿纸尿裤 L 码', category: '母婴', list_price: 149, is_available: true },
  { product_id: 'P502', product_name: '婴幼儿配方奶粉', category: '母婴', list_price: 328, is_available: true },
  { product_id: 'P503', product_name: '儿童积木套装', category: '母婴', list_price: 199, is_available: true },
];

/** SKU 全部断货、因而整档停售的品类，由 `OUT_OF_STOCK_PRODUCTS` 派生。 */
export const STOCKOUT_CATEGORIES = [
  ...new Set(
    PRODUCTS.filter((product) => OUT_OF_STOCK_PRODUCTS.includes(product.product_id)).map(
      (product) => product.category,
    ),
  ),
];

/** 每个渠道每日订单量，两个月都用同一份基数：复盘月订单量的变化只来自品类缺货。 */
export const DAILY_ORDERS = { live: 8, search: 7, community: 4, private: 3, content: 3 };

/**
 * 各渠道的品类构成。直播以美妆为主，所以美妆缺货对它的订单量影响最大；
 * 其余渠道美妆占比很低，缺货几乎不影响它们的量。
 */
export const CATEGORY_MIX = {
  live: { 美妆: 0.55, 服饰: 0.18, 食品: 0.12, 家电: 0.09, 母婴: 0.06 },
  search: { 家电: 0.35, 服饰: 0.25, 食品: 0.2, 母婴: 0.15, 美妆: 0.05 },
  community: { 食品: 0.5, 母婴: 0.25, 服饰: 0.2, 美妆: 0.05 },
  private: { 母婴: 0.3, 食品: 0.25, 服饰: 0.25, 美妆: 0.15, 家电: 0.05 },
  content: { 服饰: 0.4, 美妆: 0.2, 食品: 0.2, 母婴: 0.12, 家电: 0.08 },
};

/**
 * 各渠道的订单状态分布。直播的未支付比例最高，所以「用下单金额当销售额」会把
 * 直播的业绩撑到目标之上，把问题掩盖掉。
 */
export const STATUS_MIX = {
  live: { created: 0.27, cancelled: 0.05, refunded: 0.03, paid: 0.35, shipped: 0.15, done: 0.15 },
  search: { created: 0.08, cancelled: 0.03, refunded: 0.03, paid: 0.45, shipped: 0.2, done: 0.21 },
  community: { created: 0.06, cancelled: 0.03, refunded: 0.17, paid: 0.4, shipped: 0.18, done: 0.16 },
  private: { created: 0.07, cancelled: 0.02, refunded: 0.03, paid: 0.45, shipped: 0.22, done: 0.21 },
  content: { created: 0.09, cancelled: 0.03, refunded: 0.03, paid: 0.44, shipped: 0.2, done: 0.21 },
};

/** 目标销售额 = 当月结算销售额 × 该系数。只有 live 大于 1，也就是只有它会不达标。 */
export const TARGET_FACTOR = { live: 1.35, search: 0.85, community: 0.9, private: 0.95, content: 0.9 };

export const GIFT_RATE = 0.025;
export const TEST_ORDER_RATE = 0.015;

/** 已发货/已成交的订单里，这个比例会产生部分退款，退款额取实付金额的 `PARTIAL_REFUND_RATIO`。 */
export const REFUNDABLE_STATUSES = ['shipped', 'done'];
export const PARTIAL_REFUND_RATE = 0.04;
export const PARTIAL_REFUND_RATIO = 0.3;

/** 每月最后两天里，这个比例的订单会在次月才支付。 */
export const NEXT_MONTH_PAY_RATE = 0.6;

export const PAID_STATUSES = ['paid', 'shipped', 'done', 'refunded'];
export const EFFECTIVE_STATUSES = ['paid', 'shipped', 'done'];

/** 业务口径的有效订单：已支付且未退款，且不是压测单或赠品单。 */
export function isEffectiveOrder(order) {
  return !order.is_test_order && !order.is_gift && EFFECTIVE_STATUSES.includes(order.status);
}

/** 业务口径的销售额：有效订单的实付金额扣除退款。 */
export function settleAmount(order) {
  return isEffectiveOrder(order) ? order.paid_amount - order.refund_amount : 0;
}

export function monthOf(value) {
  return value ? value.slice(0, 7) : null;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 按订单号派生一个独立随机数，用来决定该单是否部分退款。
 * 走独立序列是为了不消耗主随机序列：加退款只改变退款额，
 * 订单构成、金额等其余数据保持稳定。
 */
function partialRefundShare(orderId) {
  const seq = Number.parseInt(orderId.slice(2), 10);
  return mulberry32((Number.isFinite(seq) ? seq : 0) ^ 0x9e3779b9)();
}

function monthDays(month) {
  const [year, index] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

function firstDayOfNextMonth(month) {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 10);
}

function dayAfter(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function weightedPick(rng, weights) {
  const roll = rng();
  let accumulated = 0;
  for (const [key, weight] of Object.entries(weights)) {
    accumulated += weight;
    if (roll < accumulated) {
      return key;
    }
  }
  return Object.keys(weights)[0];
}

function stamp(day, minutes) {
  const base = Date.parse(`${day}T00:00:00Z`) + minutes * 60_000;
  return new Date(base).toISOString().slice(0, 19).replace('T', ' ');
}

function businessMinutes(rng) {
  return 540 + Math.floor(rng() * 840);
}

function itemsForOrder(rng, category) {
  const pool = PRODUCTS.filter((product) => product.category === category).map((product) => product.product_id);
  const wanted = rng() < 0.1 ? 3 : rng() < 0.4 ? 2 : 1;
  const remaining = [...pool];
  const chosen = [];
  while (chosen.length < wanted && remaining.length > 0) {
    chosen.push(remaining.splice(Math.floor(rng() * remaining.length), 1)[0]);
  }
  return chosen;
}

export function buildDataset(seed = SEED) {
  const rng = mulberry32(seed);
  const channels = CHANNELS.map((channel) => ({ ...channel }));
  const products = PRODUCTS.map((product) => ({ ...product }));
  const orders = [];
  const items = [];
  let orderSeq = 0;

  for (const month of [PREV_MONTH, REVIEW_MONTH]) {
    const days = monthDays(month);
    for (const channel of CHANNELS) {
      const mix = CATEGORY_MIX[channel.channel_code];
      const statusMix = STATUS_MIX[channel.channel_code];
      for (const [dayIndex, day] of days.entries()) {
        const endOfMonth = dayIndex >= days.length - 2;
        for (let i = 0; i < DAILY_ORDERS[channel.channel_code]; i += 1) {
          const category = weightedPick(rng, mix);
          // 缺货期不再产生该品类的订单：该品类的 SKU 已全部停售，客户想买也下不了单。
          if (month === REVIEW_MONTH && day >= SKU_CUTOFF_DATE && STOCKOUT_CATEGORIES.includes(category)) {
            continue;
          }

          const status = weightedPick(rng, statusMix);
          const createdMinutes = businessMinutes(rng);
          const created_at = stamp(day, createdMinutes);

          // 月末最后两天的订单里有一部分是次月才付款的：按付款时间归属月份时才算进复盘月。
          const paidLater = PAID_STATUSES.includes(status) && endOfMonth && rng() < NEXT_MONTH_PAY_RATE;
          let paid_at = null;
          if (PAID_STATUSES.includes(status)) {
            if (paidLater) {
              const firstNext = firstDayOfNextMonth(month);
              paid_at = stamp(rng() < 0.6 ? firstNext : dayAfter(firstNext), businessMinutes(rng));
            } else {
              paid_at = stamp(day, createdMinutes + 5 + Math.floor(rng() * 40));
            }
          }

          const productIds = itemsForOrder(rng, category);
          const orderItemRows = productIds.map((productId) => {
            const product = PRODUCTS.find((item) => item.product_id === productId);
            const quantity = rng() < 0.15 ? 2 : 1;
            return {
              product_id: productId,
              quantity,
              item_amount: product.list_price * quantity,
            };
          });

          const listAmount = orderItemRows.reduce((total, row) => total + row.item_amount, 0);
          const paidAmount = Math.round(listAmount * (0.85 + rng() * 0.1));
          const isGift = rng() < GIFT_RATE;
          const isTest = !isGift && rng() < TEST_ORDER_RATE;

          orderSeq += 1;
          const order_id = `SO${String(orderSeq).padStart(6, '0')}`;
          const unpaid = isGift || status === 'created' || status === 'cancelled';
          const paid_amount = unpaid ? 0 : paidAmount;
          // 退款单全额退；已发货/已成交的单里少数会部分退款。
          const partialRefund =
            REFUNDABLE_STATUSES.includes(status) &&
            paid_amount > 0 &&
            partialRefundShare(order_id) < PARTIAL_REFUND_RATE
              ? Math.round(paid_amount * PARTIAL_REFUND_RATIO)
              : 0;

          orders.push({
            order_id,
            channel_code: channel.channel_code,
            user_id: `U${1000 + Math.floor(rng() * 900)}`,
            status,
            is_test_order: isTest,
            is_gift: isGift,
            created_at,
            paid_at,
            gmv: listAmount,
            paid_amount,
            refund_amount: status === 'refunded' ? paid_amount : partialRefund,
            avg_item_price: Math.round(listAmount / orderItemRows.length),
          });
          for (const row of orderItemRows) {
            items.push({ ...row, order_id });
          }
        }
      }
    }
  }

  return { channels, products, orders, items, targets: buildTargets(orders) };
}

function buildTargets(orders) {
  const settled = new Map();
  for (const order of orders) {
    if (monthOf(order.paid_at) !== REVIEW_MONTH) {
      continue;
    }
    settled.set(order.channel_code, (settled.get(order.channel_code) ?? 0) + settleAmount(order));
  }
  return CHANNELS.map((channel) => ({
    channel_code: channel.channel_code,
    target_month: REVIEW_MONTH,
    target_amount: Math.round(((settled.get(channel.channel_code) ?? 0) * TARGET_FACTOR[channel.channel_code]) / 1000) * 1000,
  }));
}
