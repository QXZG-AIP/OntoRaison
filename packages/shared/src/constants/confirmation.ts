/** 本体口径核对（确认）相关的公共常量与 API 类型。 */

// confirmed=已确认；inferred=推断待确认；missing=缺失（应有一口径但无定义）；changed=已改动，需重新确认。
export const CALIBER_STATUSES = ['confirmed', 'inferred', 'missing', 'changed'] as const;

export type TCaliberStatus = (typeof CALIBER_STATUSES)[number];

export const CALIBER_TIERS = ['high', 'medium', 'low'] as const;

export type TCaliberTier = (typeof CALIBER_TIERS)[number];

export const CALIBER_ANCHOR_KINDS = ['class', 'relationship', 'metric', 'standard'] as const;

export type TCaliberAnchorKind = (typeof CALIBER_ANCHOR_KINDS)[number];

// 归属对象内部的具体含义说明类型：属性 / 函数 / 对象自身的说明。
export const CALIBER_ITEM_KINDS = ['property', 'function', 'description'] as const;

export type TCaliberItemKind = (typeof CALIBER_ITEM_KINDS)[number];

// 同一个含义说明里还能分字段：方法的定义、指标的计算方法与约束、指标的维度与时间维度。
// 省略即对象/条目自身的含义说明（描述）。
export const CALIBER_ANCHOR_FIELDS = ['definition', 'guidance', 'dimensions', 'timeDimensions'] as const;

export type TCaliberAnchorField = (typeof CALIBER_ANCHOR_FIELDS)[number];

/**
 * 锚点下沉到「含义说明」，不停在实体整体：
 * - `kind` + `ref` 定位归属对象（类/关系/指标/标准）；
 * - `item` + `itemKind` 定位对象里的具体说明（如 `Supplier.region`）；
 * - `field` 再下沉到该说明里的某个字段（方法定义 / 指标计算方法 / 指标维度）；
 * - 省略 item 表示口径挂在对象自身的含义说明上。
 */
export interface TCaliberAnchor {
  kind: TCaliberAnchorKind;
  /** ref 是类名/关系名/指标名/标准名。 */
  ref: string;
  /** item 是属性名/函数名；省略表示对象自身的含义说明。 */
  item?: string | null;
  /** itemKind 标明 item 的类别；省略按对象自身说明处理。 */
  itemKind?: TCaliberItemKind | null;
  /** field 标明该说明里具体要核的字段；省略即描述本身。 */
  field?: TCaliberAnchorField | null;
}

export interface TCaliberWorth {
  /** 三项因子取值 0~1。 */
  uncertainty: number;
  impactVisibility: number;
  reuse: number;
  tier: TCaliberTier;
}

export interface TOntologyConfirmation {
  id: string;
  ontologyId: string;
  /** unitId 是稳定锚点 id，仅作索引，内容指纹才是身份。 */
  unitId: string;
  anchor: TCaliberAnchor;
  /** statement 是口径定义(人话)。 */
  statement: string;
  /** impact 是影响面。 */
  impact: string;
  /** fingerprint 是内容指纹。 */
  fingerprint: string;
  status: TCaliberStatus;
  worth: TCaliberWorth;
  userQuote?: string;
  confirmedAt?: string | null;
  sourceSession?: string | null;
  revision: number;
  /** orphanedAt 表示已进入历史/孤儿池。 */
  orphanedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TCaliberUnitInput {
  unitId?: string;
  anchor: TCaliberAnchor;
  statement: string;
  impact?: string;
  worth?: Partial<TCaliberWorth>;
  status?: TCaliberStatus;
  userQuote?: string;
  sourceSession?: string;
}

/** 分母只计“值得核”= tier 为 high/medium 的单元。 */
export interface TCaliberAnchorProgress {
  anchor: TCaliberAnchor;
  total: number;
  confirmed: number;
  pending: number;
}

export interface TOntologyConfirmationSummary {
  total: number;
  confirmed: number;
  pending: number;
  byAnchor: TCaliberAnchorProgress[];
}

export interface TOntologyConfirmationListResponse {
  confirmations: TOntologyConfirmation[];
  summary: TOntologyConfirmationSummary;
}

export interface TSyncConfirmationsVariables {
  ontologyId: string;
  units: TCaliberUnitInput[];
  sourceSession?: string;
}

export interface TConfirmCaliberVariables {
  ontologyId: string;
  id: string;
  userQuote?: string;
  sourceSession?: string;
}
