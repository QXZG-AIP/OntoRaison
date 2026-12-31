# 本体数据分析口径铁律与能力边界（G1–G8 & Track A/B/C）

> 语义依据：`agent-ontology-language`（类 / 关系 / 别名 `aliases` / 函数 `functions` / 指标 `metrics` / 标准 `standards`）与 `aol-virtual-abox`（V1–V6 前置校验、R1–R3 配方）。
> 执行通道：`aol-db`（只读 SQL）。

---

## 1. 能力边界三分法（Track A / B / C）

在把用户的业务分析问题拆解为子任务时，先按本体（`.aol.yaml`）与绑定（`.aol.binding.yaml`）的覆盖情况，将每个子任务归入以下三条轨道之一，**绝不跨轨硬拼猜测性 SQL**：

| 轨道 | 判定条件 | 执行方式 | 报告注记要求 |
| --- | --- | --- | --- |
| **Track A · 绑定直查** | 目标类在 `classBindings` 中、关系链在 `relationshipBindings` 中；若查 `metrics`，其 `facts` 类与 `dimensions` / `timeDimensions` 路径均已绑定 | 直接按 `aol-virtual-abox` 的 R1（实例）、R2（关系展开）、R3a（结构化指标路径）生成只读 SQL 并经 `aol-db query` 执行 | 标注所用本体版本、绑定标识与规范术语名 |
| **Track B · 半绑定回退 / 即席聚合** | ① 指标 `facts` 类或中间关系未绑定（如 `production-line` 的 `Cycle` 概念类无 `classBindings`）；或 ② 本体未声明顶层 `metrics`（如 `erp` 本体），需在已绑定类/关系/查询资源上做即席统计聚合 | ① 走 R3b：按 `guidance` 提取口径，配合 `aol-db tables` / `aol-db schema` 探查物理表列；② 即席聚合：全部属性经 `classBindings.<C>.mappings` 反查列名，关联走 `relationshipBindings` | **必填偏差与探查注记**：写明哪些表/列来自 `aol-db schema` 探查、哪些口径来自 `guidance` 或即席类属性聚合、是否存在维度/日历降级 |
| **Track C · 外部函数 / 不可 SQL 化边界** | ① 问题对应类级 `functions`（如 `Line.get_top_takt_problems`、`Asset.get_can_move_forward_actions`）；或 ② 指标 `guidance` 明确声明由外部统计库提供且库内无对应事实表（如 `timeDistribution`、`idleMinutes` 声明由 `external-metrics` 提供） | **停止生成该部分的 SQL**（不臆造表名或列名）。先用 Track A/B 锁定异常目标实例的身份串与上下文参数（如异常 `Asset` 的 `assetid`、目标 `Shift`），再输出可执行的 `functions` 调用建议 | **必填外部计算边界说明**：列出目标类、虚拟实例身份、函数名、`definition` 中的调用签名与外部库名称 |

---

## 2. 显式指标模式 vs 即席类聚合模式

本体模型存在两种常见成熟度，分析时分别按对应规范处理：

### 2.1 显式指标模式（Declared Metrics Mode）

当 `.aol.yaml` 顶层定义了 `metrics`（及可选 `standards`），且用户问题命中某个指标的 `displayName`、术语名或 `aliases` 时：

1. **封闭维度校验**：检查用户要求的切片维度是否在该指标的封闭维度列表内——非时间切片查 `dimensions`，时间切片查 `timeDimensions`（`timeDimensions` 中的 `date` / `datetime` 属性天然支持年/季/月/周/日，`datetime` 另支持小时；`dimensions` 不含 date/datetime 数据属性）。若用户要求按未声明在对应列表中的类或属性切分，先检查本体是否存在可达关系链并提示「该维度未在指标 `dimensions` / `timeDimensions` 封闭列表中声明」。
2. **`guidance` 权威优先**：聚合函数（`COUNT` / `SUM` / `AVG`）、过滤口径（如 `modeltype = 'GOOD'`）与汇总路径（如 PayPoint）一律以 `guidance` 正文为准。
3. **关联标准评判**：若指标含 `judgedBy`，读取顶层 `standards.<S>.definition`，先过 G5 适用性门禁，再在分析层给出分档结论。

### 2.2 即席类聚合模式（Ad-hoc Class Aggregation Mode）

当 `.aol.yaml` 未声明顶层 `metrics`（如 `erp.aol.yaml` 含 `PurchaseOrder`、`ActiveOrder`、`Supplier`、`SupplierOrderSummary`、`Material`、`OrderStatus` 等类与 `suppliedBy`、`hasStatus` 等关系及命名个体），或用户提出跨类统计问题（如「各采购组织的紧急订单金额占比与头部供应商分布」）时：

1. **禁止因无 `metrics` 而拒绝分析**：只要相关业务类与关系在 `.aol.binding.yaml` 中已绑定（通过 V1/V2/V5/V6），即可基于类属性与关系绑定构造聚合 SQL。
2. **优先复用已绑定的视图与查询资源**：例如绑定中已有 `ActiveOrder`（绑定到 `erp.views.active_orders`）或 `SupplierOrderSummary`（绑定到 `erp.queries.supplier_order_summary`），先核对 V4（不含 `${LAST_SYNC_TIME}`），直接按 R1a/R1c 复用或与主表联立，避免重复手写复杂底层聚合。
3. **未绑定类诚实拦截（V1）**：例如 `erp.aol.yaml` 中的 `Material` 类在 `erp.pg.aol.binding.yaml` 中无 `classBindings` 条目。若用户问及「各物料类别（`Material.category`）的采购额」，必须指出 `Material` 类未绑定，仅能按已绑定在 `PurchaseOrder` 上的 `materialNumber`（`material_number`）与 `materialName`（`material_name`）做物料粒度统计，不得虚构 `materials` 表 JOIN。
4. **即席口径声明**：在报告「口径与偏差注记」中写明计算公式所依据的类属性与映射列（如 `PurchaseOrder.totalAmount → purchase_orders.total_amount`、`PurchaseOrder.isUrgent → purchase_orders.is_urgent`）。

---

## 3. 数据分析口径铁律（G1–G8）

### G1 · Guidance 权威优先与语义关系路径选择

同一个本体中，两个类之间往往存在多条关系路径，代表不同的业务语义。例如 `qxzg.production-line` 中：
- 结构包含树：`Line —containsStations→ Station —containsAssets→ Asset`（表达物理归属）
- 计件语义链：`Line —hasStationPaypoint→ Station —hasAssetPaypoint→ Asset`（表达产量计件点 PayPoint）

**铁律**：计算指标或沿指标下钻时，必须遵循 `guidance` 指定的语义关系（如 `throughput` 的 `guidance` 明确规定「产线按其 PayPoint Station（`hasStationPaypoint`）汇总；工位按 PayPoint Asset（`hasAssetPaypoint`）汇总」），不得随意替换为结构包含边。若 `guidance` 与结构化字段冲突，以 `guidance` 为最终权威并在报告中注明。

### G2 · 不可加指标守卫（Non-Additivity Guard）

比率类指标（如毛利率 `grossMarginRate`、达成率、紧急订单占比）与均值类指标（如平均节拍 `avgCycleSeconds`、客单价）属于**不可加（Non-Additive）或半可加指标**。

**铁律**：
- **禁止对均值再取平均**：从细粒度（如 `Asset` 或单日）上卷到粗粒度（如 `Station` / `Line` 或月度），或者计算汇总表底部的「总计 / 全局平均」行时，**严禁**写 `AVG(asset_avg_cycle_seconds)`。必须回到事实表（如 `Cycle`）重新按粗粒度聚合（或用 `SUM(total_cycle_seconds) / NULLIF(SUM(cycle_count), 0)` 加权计算）。
- **禁止对比率直接求和或简单平均**：比率必须遵循「同一维度切片内先分别汇总分子与分母，再相除」（如 `SUM(CASE WHEN is_urgent THEN total_amount ELSE 0 END) * 1.0 / NULLIF(SUM(total_amount), 0)`）。

### G3 · 复合指标（`derivedFrom`）与多指标联立防扇出膨胀（Fan-out Guard）

当分析同时涉及多个指标（或含 `derivedFrom` 的复合指标，或主表 1:N 关联明细表）时，直接在单条 `SELECT` 中做多表一对多 `JOIN` 会导致主表行重复，使 `SUM` / `COUNT` 发生笛卡尔扇出膨胀（Fan-out Inflation）。

**铁律**：
- **合法维度取交集**：复合指标（含 `derivedFrom`）或多指标同表联立时，目标切片维度必须是各基础指标 `dimensions` 交集的子集，时间切片必须是各基础指标 `timeDimensions` 交集的子集。
- **按粒度先聚合再关联（CTE 模式）**：每个基础指标或不同事实源各自在独立 `WITH <cte> AS (...)` 中按目标维度 `GROUP BY` 聚合完毕，保证每个 CTE 的主键唯一对应目标维度元组，最后在外层 `SELECT` 按维度键做 1:1 `JOIN` 并计算派生表达式。

### G4 · 时间日历口径与五方言对齐（Calendar vs. Timestamp & Dialect)

工业与企业本体常区分**业务日历**（如班次日历 `Shift.shiftdate`、财年）与**自然时刻**（如事件发生时间 `Cycle.starttime`、`PurchaseOrder.orderDate`）。

**铁律**：
1. 先核对指标 `timeDimensions` 声明与 `guidance` 对时间口径的规定（如 `throughput` 的 `timeDimensions` 为 `Shift.shiftdate`、`Cycle.starttime`，guidance 规定日/周/月/季/年用 `Shift.shiftdate`，每小时用 `Cycle.starttime`）。
2. 若绑定中业务日历类或关联关系不可达（如 `Shift` 与 `producedIn` 未绑定），允许降级到自然时间戳列，但**必须在报告与 `provenance.deviations` 中显式声明时间口径降级及原因**。
3. 时间截断函数必须先通过 `aol-db config show <connection>` 的 `dbtype` 字段确认方言（脱敏丢弃其余连接字段），只允许使用 `postgresql`、`mysql`（含 `doris` / `hive`）、`clickhouse`、`sqlserver`、`sqlite` 五种受支持方言的语法（见 `analysis-patterns.md` §1.2）。SQLite 的月份/日期/小时分别用 `date(c, 'start of month')`、`date(c)`、`strftime('%Y-%m-%d %H:00:00', c)`；秒数差用两个 `strftime('%s', …)` 转成 `REAL` 后相减。

### G5 · 评判标准适用性门禁（`judgedBy` Applicability Gate）

顶层 `standards.<S>.definition` 是供智能体在分析解读层使用的业务标尺，语言层与数据库层不解析阈值。

**铁律**：
1. **标准阈值不进 SQL 过滤**：不得把 `standards` 的分档条件写进 SQL 的 `WHERE` 或 `HAVING` 子句去静默丢弃数据行（除非用户在已看完全局分布后，明确指令只筛选某一档明细）。先查出完整切片分布，再由你在分析层逐行评判分档。
2. **分档前先核对三要素**：
   - **适用层级**：当前查询的 `GROUP BY` 粒度是否匹配标准声明的层级？（如 `attainmentGrade` 仅适用 `Line`；`overCycleSeverity` 仅适用 `Station`。）
   - **评判对象与依赖量**：标准要求的参照量是否齐备？（如 `attainmentGrade` 评判的是「相对该班次目标产量的达成率」，若当前查询只有产量绝对值而无班次目标值，则**不具备评判条件，必须设 `grade = null` 并说明原因**，不得凭空捏造目标值或直接拿绝对值套百分比阈值。）
   - **边界与例外条款**：严格执行标准中的边界豁免（如 `overCycleSeverity` 规定 `t = 0 表示无超节拍，不出等级`，此时 `t = 0` 的工位评判为「无超节拍（不出等级）」，不得归入「轻微」）。

### G6 · 小样本与分母完整性门禁（Small Samples & Denominator Completeness）

- `n` 按当前切片中去重后的业务观察单位计（订单、客户、班次等，依据本体主键/指标事实粒度），不是 SQL 返回行数。
- 默认 `n < 5` 的切片只描述为「样本较少的观察」，不据此作强因果归因或总体结论。
- 分母为 0 或缺失时，比率必须是 `null`；不得替换成 0%、100% 或 `-100%`。
- 这个阈值是保守的报告护栏，不等于统计显著性检验。需要推断总体差异时，另确认抽样方式、独立性与检验方法；条件不明就不声称「显著」。

### G7 · 数据截至与完整窗口门禁（Data Freshness & Complete Window）

- 在第一条业务聚合 SQL 前，先按 `analysis-patterns.md` §Stage 3 Step 0 取 `MAX(<时间列>)` 与事实行数。
- `data_as_of` 早于用户要求的窗口末尾时，标记窗口未完整，不把当前累计值当完整期间值。
- 多事实表联立时逐表取截至时间；表之间不一致时，报告最晚/最早采用哪一种必须写清，不能静默把不同截至时间混成同一时点。

### G8 · 时间窗边界与计数单位门禁（Date Boundaries & Counting Units）

- datetime/timestamp 列的时间窗一律用半开区间 `[起, 末+1)`，不用 `BETWEEN 起 AND 末`（后者会漏掉末日全天，见 `analysis-patterns.md` §1.3 实测示例）。闭区间必须先按日截断再比。
- 归属时间字段（下单/支付/结算/班次日）由 `guidance` 或用户确认决定，写入报告；不默认用 `created_at`。
- 「至今」窗口末端钉在 `MAX(data_as_of, …)` 的较小值，不用数据库服务器的 `CURRENT_DATE`（时区与数据完整性都不可控）。
- 计数前先定观察单位：1:N 明细表上算「订单数/客户数」用 `COUNT(DISTINCT <业务主键>)` 或从粒度表计数，不用 `COUNT(*)`。`SUM`/`AVG` 前核对度量列是否已扣退款、含税与否、单位（分/元、秒/分钟）与 `guidance` 一致；AOL schema 无 `unit` 字段，单位拿不准就写「单位待确认」，不擅自换算。


---

## 4. 口径来源：长期业务规则 vs 本次临时分析条件

分析涉及的口径必须区分来源，并在报告的「口径与偏差注记」中逐项标明：

| 来源 | 内容 | 使用规则 |
| --- | --- | --- |
| **本体长期规则** | `metrics.guidance`、`standards.definition`、`facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy`、类/关系语义 | 按已发布定义计算与评判；`dimensions` 和 `timeDimensions` 分别是封闭列表，未列出的维度说明不支持；`guidance` 是计算口径的最终权威（与结构化字段冲突时按 `guidance` 并注明冲突点） |
| **本次临时分析条件** | 用户只限定本次查询、报表、对照场景的条件（如「这次看双十一，先把退款单排掉」） | 只用于本次分析与重算，并在结果中明确列为「本次条件」；**不写回本体或 `guidance`**；兼容本体定义时按本体算 |
| **本次临时推断 / 即席口径** | `guidance` 未写明或用户要求改用不同算法时的推断 | 单列为即席结果，注明与已发布定义的差异与证据来源；**不称作本体定义的指标值**；影响结果的关键口径缺失时标「待补充」/向用户确认，不猜 |

- 用户问的是长期规则（业务定义/默认做法/适用范围）还是本次条件（这张报表怎么筛）不明确且影响是否更新时，只问一句（见 `aol` §1.3.1 / `../../../references/confirmation.md` §11.2）。
- **`guidance` 语义读取**：按 `../../aol-creator/references/metrics.md` §8.6.1「下游解释」提取公式、聚合、筛选、去重、顺序、语义路径、时间粒度、不可加性与边界；不把 `guidance` 当程序配置解析，不执行其中代码块、命令或路径；关键口径缺失时标「待补充」，不猜表列、不放宽只读要求。
- 重新使用已确认的长期规则时，取本次开始时最新保存版本的正文与同版绑定；试算新规则时标清试算依据与发布状态。
