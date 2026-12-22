# 指标设计规则

- 即使源模型无 Measure，也应基于报表隐式聚合、事实计数/去重计数与业务比率主动设计基础和衍生指标。
- 来源分为 `source`（原始）、`designed`（新增）、`pending`（待确认）。
- 单价、比率、ID 类属性不得直接求和，除非给出明确业务依据。
- `pending` 指标须在 `description` 与 `guidance` 首行标注 `口径状态：待确认（T-xxx），不得作为正式口径`。
- 仅在说明文本标注不会出现在界面的「Show verification」中：`check` 会将 `todos[]` 与 `pending` 指标编译为 `out/confirmations.json`（锚点下沉到具体属性/指标 `guidance`，`worth.tier` 为 `high` 或 `medium`），发布时必须通过 `PUT /api/ontologies/:id/confirmations` 同步到平台核验记录（协议见 `../../references/confirmation.md` §9）。
