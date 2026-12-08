# 本体数据分析配方与多步下钻走查（Pattern A1–A4）

> 底层原语：单次虚拟 ABox 查询规则见 `aol-virtual-abox`（R1 实例 / R2 关系展开 / R3 指标聚合；V1–V6 前置校验）。
> 本文件提供面向**多步数据分析、层级下钻归因、多指标 CTE 联立与拓扑异常诊断**的组合配方（A1–A4）及基于本仓夹具（`production-line` 与 `erp`）的完整走查。

---

## 1. 运行面硬约束与方言基线

### 1.1 本仓 `aol-db` 三条生成铁律

1. **无参数绑定**：`aol-db query` 位置参数只收一条完整 SQL 字符串。`WHERE` / `HAVING` 中的过滤值直接拼接字面量（字符串用单引号包裹，内部单引号写为 `''`；数值直接写；布尔用 `TRUE` / `FALSE`）。不要写 `:name`、`%(name)s`、`?`——它们会被原样发往数据库并触发 `DRIVER_ERROR`（退出码 1）。
2. **`LIMIT` 必须写进 SQL**：CLI 的 `--limit` 只是客户端结果截断（默认 2000，上限 5000，超出仅打印 `warning: RESULT_TRUNCATED` / `warning: LIMIT_CLAMPED 5000`，退出码仍为 0）。排序 Top-N 与分页必须在 SQL 内显式写 `ORDER BY ... LIMIT <n>`（SQL Server 用 `OFFSET <m> ROWS FETCH NEXT <n> ROWS ONLY`）。
3. **逐列唯一别名**：任何含 `JOIN`、子查询或 CTE 联立的查询，每个 `SELECT` 投影列都必须显式写 `AS <唯一别名>`（推荐 `<表或维度前缀>_<列名>`），防止 ClickHouse 静默改写列名为 `t.x` 或服务端拦截报 `400 AMBIGUOUS_COLUMNS`。

### 1.2 时间截断与条件聚合方言表

通过 `aol-db config show <connection>` 读取 `dbtype`（仅取 `dbtype`，按保密门丢弃 `host` / `port` / `database`）：

| 运算 | PostgreSQL | MySQL（含 doris / hive） | ClickHouse | SQL Server |
| --- | --- | --- | --- | --- |
| 按月截断 `c` | `date_trunc('month', c)` | `DATE_FORMAT(c, '%Y-%m-01')` | `toStartOfMonth(c)` | `DATEFROMPARTS(YEAR(c), MONTH(c), 1)` |
| 按日截断 `c` | `date_trunc('day', c)` | `DATE(c)` | `toStartOfDay(c)` | `CAST(c AS date)` |
| 按小时截断 `c` | `date_trunc('hour', c)` | `DATE_FORMAT(c, '%Y-%m-%d %H:00')` | `toStartOfHour(c)` | `DATEADD(hour, DATEDIFF(hour, 0, c), 0)` |
| 秒数差 `(t2 - t1)` | `EXTRACT(EPOCH FROM (t2 - t1))` | `TIMESTAMPDIFF(SECOND, t1, t2)` | `dateDiff('second', t1, t2)` | `DATEDIFF(second, t1, t2)` |
| 安全除法 `a / b` | `a * 1.0 / NULLIF(b, 0)` | `a * 1.0 / NULLIF(b, 0)` | `if(b = 0, NULL, a * 1.0 / b)` | `a * 1.0 / NULLIF(b, 0)` |

---

## 2. 四大分析模式模板（Pattern A1–A4）

### Pattern A1 · 指标切片、分布统计与标准分档（Metric Slicing & Grading）

**适用场景**：查看某个核心指标在指定维度（组织、产线、时间窗）上的整体分布、排名及达标/严重度分档。

**组合方式**：
1. 跑 `aol-virtual-abox` R3a（`facts` 已绑定）或 R3b（`facts` 未绑定，按 `guidance` + `aol-db schema` 探查回退），在 SQL 内按目标维度 `GROUP BY` 并 `ORDER BY <metric_alias> DESC LIMIT <n>`。
2. 拿到完整切片行后，在分析层核对 `judgedBy` 标准的适用层级、评判对象与边界例外（铁律 G5），逐行标注等级，并汇总：总计（注意铁律 G2 不可加指标不能直接对列求和/平均）、Top/Bottom 切片、异常分档占比。

### Pattern A2 · 沿本体关系链多步下钻归因（Ontology-Guided Drill-Down）

**适用场景**：「为什么某产线产量低？」「哪个工位和设备导致了超节拍？」「某采购组织的异常订单集中在哪些供应商、具体是哪几笔订单？」

**标准三步下钻决策树**：

```
[Step 1 · 顶层异常识别 (Parent Grain)]
  按顶层维度（如 Line / orgName）聚合主指标 + judgedBy 评判
       │
       ▼ 锁定异常切片（如 Line = 'L01' 或 Station = 'ST-02'）
[Step 2 · 沿本体关系展开子层级指标 (Child Grain via R2 + R3)]
  沿本体 relationships（注意区分 PayPoint 边与结构包含边，铁律 G1）
  下钻到子维度（如 Station → Asset，或 PurchaseOrder —suppliedBy→ Supplier）
  同维联立诊断指标（如 overCycleMinutes + avgCycleSeconds，遵守铁律 G2/G3）
       │
       ├──► 若底层事实在 RDBMS 中可查（Track A/B）：
       │    [Step 3A · 异常虚拟实例切片 (Leaf Instances via R1/R2)]
       │    按异常子维度过滤，取 Top-K 异常实例行并还原为虚拟实例身份串
       │
       └──► 若底层归因声明为类级 functions 或外部统计库（Track C）：
            [Step 3B · 外部函数边界交接 (Function Handoff)]
            停止拼 SQL；输出异常实例身份串 + 类级函数签名（如 Asset.get_top_takt_problems）
```

### Pattern A3 · 同维多指标 CTE 联立与队列/窗口对比（Multi-Metric CTE & Comparison）

**适用场景**：在同一维度上同时对比多个指标（如产量 vs 超节拍时长 vs 平均节拍；或订单总数 vs 订单总额 vs 紧急订单金额占比），或做两个时间窗/班次的环比对比。

**SQL 模板（以 CTE 隔离不同聚合口径或事实源，防 1:N 扇出膨胀）**：

```sql
WITH base_slice AS (
  SELECT <dim_col>                                                      AS dim_key,
         COUNT(<pk_col>)                                                AS total_count,
         SUM(<amount_col>)                                              AS total_amount,
         SUM(CASE WHEN <cond_col> = TRUE THEN 1 ELSE 0 END)             AS flagged_count,
         SUM(CASE WHEN <cond_col> = TRUE THEN <amount_col> ELSE 0 END)  AS flagged_amount
  FROM <table_or_view> t
  WHERE <time_or_scope_filter>
  GROUP BY <dim_col>
),
overall_totals AS (
  -- 铁律 G2：不可加比率的全局总计必须由汇总后的分子除以汇总后的分母重算
  SELECT SUM(total_count)                                         AS all_count,
         SUM(total_amount)                                        AS all_amount,
         SUM(flagged_amount) * 1.0 / NULLIF(SUM(total_amount), 0) AS all_flagged_amount_ratio
  FROM base_slice
)
SELECT b.dim_key                                                  AS dim_key,
       b.total_count                                              AS total_count,
       b.total_amount                                             AS total_amount,
       b.flagged_count                                            AS flagged_count,
       b.flagged_amount                                           AS flagged_amount,
       b.flagged_amount * 1.0 / NULLIF(b.total_amount, 0)         AS flagged_amount_ratio,
       b.total_amount * 1.0 / NULLIF(o.all_amount, 0)             AS share_of_total_amount
FROM base_slice b
CROSS JOIN overall_totals o
ORDER BY b.total_amount DESC
LIMIT 100;
```

### Pattern A4 · 拓扑覆盖率与无边/集中度异常诊断（Topological & Coverage Diagnosis）

**适用场景**：检查主数据与业务事实之间的关联健康度——例如「有哪些已登记供应商从未产生过采购订单？」「是否存在未关联供应商的孤儿采购单？」「某产线/工位是否配置了 PayPoint 映射？」

**SQL 模板（基于 R2c `LEFT JOIN ... IS NULL` 与计数聚合）**：

```sql
SELECT tgt.<target_key>          AS target_key,
       tgt.<target_display_col>  AS target_name,
       COUNT(src.<source_key>)   AS linked_fact_count
FROM <target_table> tgt
LEFT JOIN <source_table> src
  ON src.<joinOn_col> = tgt.<target_key>
GROUP BY tgt.<target_key>, tgt.<target_display_col>
HAVING COUNT(src.<source_key>) = 0
ORDER BY tgt.<target_key>
LIMIT 200;
```

---

## 3. 端到端走查 1：白车身产线诊断下钻（显式 `metrics` + `standards` + Track B/C）

**用户分析问题**：
> 「基于白车身产线本体（`qxzg.production-line`），分析各产线的月度好品产量，并下钻排查哪个工位和计件设备的超节拍最严重、对应设备的平均节拍是多少？如果定位到异常设备，下一步怎么查具体的节拍问题动作组和空挡时长？」

### Stage 1 & 2：语义对齐与前置校验

1. **术语与别名解析**：
   - 「产线 / 生产线」→ 类 `Line`（`aliases: [生产线]`）；「好品产量 / 产出量」→ 指标 `throughput`（`aliases: [产出量, 好品数]`，挂标准 `attainmentGrade`）。
   - 「超节拍」→ 指标 `overCycleMinutes`（挂标准 `overCycleSeverity`）；「平均节拍」→ 指标 `avgCycleSeconds`（`guidance` 声明**不可加**）。
   - 「节拍问题动作组」→ 类级函数 `Line/Station/Asset.get_top_takt_problems(shift: Shift, k: integer) -> [Group]`；「空挡时长」→ 指标 `idleMinutes`（`guidance` 声明由外部统计库 `external-metrics` 提供）。
2. **绑定检查与轨道划分（`production-line.pg.aol.binding.yaml`）**：
   - `Line` 已绑定（`pl.tables.lines`，主键 `line_id`）；`hasStationPaypoint`（`lines.station_id → stations.station_id`）与 `hasAssetPaypoint`（`stations.asset_id → assets.asset_id`）已绑定。
   - 三个指标的 `facts: [Cycle]` 均为概念类（`instantiable: false`）且无 `classBindings` 条目 → **V1 触发 R3b `guidance` 回退（Track B）**。
   - 经 `aol-db schema cycles --connection production_line` 探查确认事实表结构：`cycles(cycle_number, asset_id, starttime, endtime, designcyclelength, modeltype)`。
   - `get_top_takt_problems` 与 `idleMinutes` 属外部库 `external-metrics` → **归入 Track C（不生成猜测性 SQL）**。

### Stage 3：分步 SQL 生成与执行

**Step 1（Pattern A1 · 产线月度好品产量切片，R3b）**：
- 遵循铁律 G1：产线汇总走 PayPoint 链 `lines ← hasStationPaypoint ← stations ← hasAssetPaypoint ← assets ← cycles`，过滤 `c.modeltype = 'GOOD'`。
- 遵循铁律 G4：`Shift` 与 `producedIn` 在当前绑定不可达，月粒度由业务日历 `Shift.shiftdate` 降级为自然月 `date_trunc('month', c.starttime)`，记录偏差注记。

```sql
SELECT l.line_id                        AS line_id,
       date_trunc('month', c.starttime) AS month,
       COUNT(*)                         AS throughput
FROM cycles c
JOIN assets a   ON c.asset_id = a.asset_id
JOIN stations s ON s.asset_id = a.asset_id
JOIN lines l    ON l.station_id = s.station_id
WHERE c.modeltype = 'GOOD'
GROUP BY l.line_id, date_trunc('month', c.starttime)
ORDER BY l.line_id, month
LIMIT 1000;
```

- **`attainmentGrade` 评判门禁（铁律 G5）**：`attainmentGrade` 适用层级为「产线」，但评判对象为「产线产量相对该班次目标产量的达成率」，边界规则规定「无目标值的班次不出等级」。当前查询为（产线 × 自然月）绝对产量且无班次目标产量，故 **`grade = null`（说明：无班次目标值且粒度为自然月，不适用达成率分档）**。

**Step 2（Pattern A2 + A3 · 下钻到工位级超节拍时长与平均节拍，含不可加守卫）**：
- 锁定目标产线（如 `L01`）后，沿 `hasStationPaypoint` 与 `hasAssetPaypoint` 下钻到工位（`Station`）粒度，同时计算 `overCycleMinutes` 与工位级重算的 `avgCycleSeconds`（铁律 G2：直接在 `cycles` 事实表按 `station_id` 求平均，而非先算设备平均再平均）。

```sql
SELECT l.line_id                                                AS line_id,
       s.station_id                                             AS station_id,
       ROUND(
         SUM(
           CASE
             WHEN EXTRACT(EPOCH FROM (c.endtime - c.starttime)) > c.designcyclelength
             THEN (EXTRACT(EPOCH FROM (c.endtime - c.starttime)) - c.designcyclelength) / 60.0
             ELSE 0
           END
         )::numeric,
         2
       )                                                        AS over_cycle_minutes,
       ROUND(
         AVG(EXTRACT(EPOCH FROM (c.endtime - c.starttime)))::numeric,
         2
       )                                                        AS station_avg_cycle_seconds,
       COUNT(*)                                                 AS cycle_count
FROM cycles c
JOIN assets a   ON c.asset_id = a.asset_id
JOIN stations s ON s.asset_id = a.asset_id
JOIN lines l    ON l.station_id = s.station_id
WHERE l.line_id = 'L01'
GROUP BY l.line_id, s.station_id
ORDER BY over_cycle_minutes DESC
LIMIT 200;
```

- **`overCycleSeverity` 评判（铁律 G5）**：适用层级为「工位」，评判对象为 `overCycleMinutes`（记为 `t`）：
  - `t = 0` → 无超节拍，不出等级（`grade = null`）
  - `0 < t ≤ 10` → `轻微`
  - `10 < t ≤ 30` → `显著`
  - `t > 30` → `严重`（例如 `ST-02` 的 `over_cycle_minutes = 35.0` → 评为 **`严重`**）。

**Step 3（Pattern A2 · 从异常工位下钻到设备 `Asset` 粒度）**：
- 针对等级为 `严重` 的工位（如 `ST-02`），下钻到 `Asset` 粒度定位具体瓶颈设备：

```sql
SELECT s.station_id                                             AS station_id,
       a.asset_id                                               AS asset_id,
       ROUND(
         SUM(
           CASE
             WHEN EXTRACT(EPOCH FROM (c.endtime - c.starttime)) > c.designcyclelength
             THEN (EXTRACT(EPOCH FROM (c.endtime - c.starttime)) - c.designcyclelength) / 60.0
             ELSE 0
           END
         )::numeric,
         2
       )                                                        AS over_cycle_minutes,
       ROUND(
         AVG(EXTRACT(EPOCH FROM (c.endtime - c.starttime)))::numeric,
         2
       )                                                        AS asset_avg_cycle_seconds,
       COUNT(*)                                                 AS cycle_count
FROM cycles c
JOIN assets a   ON c.asset_id = a.asset_id
JOIN stations s ON s.asset_id = a.asset_id
WHERE s.station_id = 'ST-02'
GROUP BY s.station_id, a.asset_id
ORDER BY over_cycle_minutes DESC
LIMIT 200;
```

- 注意：`overCycleSeverity` 声明适用层级为「工位」，因此设备行只展示 `over_cycle_minutes` 与其占工位超节拍的贡献占比，不在设备行强套工位级标准等级。

**Step 4（Track C · 外部函数与统计库交接）**：
- 定位到核心瓶颈设备虚拟实例 `qxzg.production-line@1.0.0:Asset/asset_id=AS-03` 后，针对用户追问的「节拍问题动作组」与「空挡时长」：
  - **动作组定位**：指出 `Asset` 类声明了函数 `get_top_takt_problems(shift: Shift, k: integer) -> [Group]`（底层调用 `external-metrics` 库接口），给出对实例 `AS-03` 的调用建议。
  - **空挡时长（`idleMinutes`）与时间分布（`timeDistribution`）**：指出本体 `metrics.idleMinutes.guidance` 明确声明「空挡时长由外部统计库 `external-metrics` 提供；本体暂无对应事实类」，因此不拼造 SQL，交由 `external-metrics` 接口查询。

---

## 4. 端到端走查 2：ERP 采购多维分析与供应商下钻（即席类聚合 + R1c/R2a + V1 边界）

**用户分析问题**：
> 「基于 ERP 本体（`qxzg.erp`）与绑定（`qxzg.erp.pg`），分析各采购组织的采购订单总额、紧急订单金额占比；找出订单数大于 5 的头部供应商，并下钻查看华东采购组织的紧急订单主要流向了哪些供应商、能否按物料类别（`Material.category`）汇总？」

### Stage 1 & 2：语义对齐与前置校验

1. **模式识别**：`erp.aol.yaml` 无顶层 `metrics` 定义，进入 **即席类聚合模式（Track A + Track B 即席聚合）**。
2. **映射反查（V1/V2/V4/V5/V6）**：
   - `PurchaseOrder` → `erp.tables.purchase_orders`（主键 `billno`）；属性映射：`orgName → org_name`、`totalAmount → total_amount`、`isUrgent → is_urgent`、`materialNumber → material_number`、`materialName → material_name`、`orderDate → order_date`、`status → status`。
   - `Supplier` → `erp.tables.suppliers`（主键 `supplier_code`，`name → name`）。
   - `SupplierOrderSummary` → `erp.queries.supplier_order_summary`（含 `supplier_code`、`supplier_name`、`order_count`、`total_amount`；核对 SQL 原文不含 `${LAST_SYNC_TIME}`，V4 通过）。
   - 关系 `suppliedBy`（`PurchaseOrder → Supplier`）已绑定：`purchase_orders.supplier_code = suppliers.supplier_code`（V6 通过）。
   - **V1 边界拦截**：`Material` 类在 `erp.pg.aol.binding.yaml` 中**无 `classBindings` 条目**（文件末尾显式注释 `# Material 未在 classBindings 中`）。因此 `Material.category` 无法虚拟查询，必须在报告中明确告知用户，并提供基于 `PurchaseOrder.materialNumber` / `materialName` 的替代物料汇总。

### Stage 3：分步 SQL 生成与执行

**Step 1（Pattern A3 · 各采购组织订单总额与紧急订单金额占比，含不可加全局总计 CTE）**：

```sql
WITH org_summary AS (
  SELECT po.org_name                                                           AS org_name,
         COUNT(po.billno)                                                      AS order_count,
         SUM(po.total_amount)                                                  AS total_amount,
         SUM(CASE WHEN po.is_urgent = TRUE THEN 1 ELSE 0 END)                  AS urgent_order_count,
         SUM(CASE WHEN po.is_urgent = TRUE THEN po.total_amount ELSE 0 END)    AS urgent_amount
  FROM purchase_orders po
  GROUP BY po.org_name
),
global_totals AS (
  SELECT SUM(total_amount)                                               AS grand_total_amount,
         SUM(urgent_amount) * 1.0 / NULLIF(SUM(total_amount), 0)         AS global_urgent_amount_ratio
  FROM org_summary
)
SELECT o.org_name                                                        AS org_name,
       o.order_count                                                     AS order_count,
       o.total_amount                                                    AS total_amount,
       o.urgent_order_count                                              AS urgent_order_count,
       o.urgent_amount                                                   AS urgent_amount,
       ROUND((o.urgent_amount * 1.0 / NULLIF(o.total_amount, 0))::numeric, 4) AS urgent_amount_ratio,
       ROUND((o.total_amount * 1.0 / NULLIF(g.grand_total_amount, 0))::numeric, 4) AS org_amount_share,
       ROUND(g.global_urgent_amount_ratio::numeric, 4)                   AS benchmark_global_urgent_ratio
FROM org_summary o
CROSS JOIN global_totals g
ORDER BY o.total_amount DESC
LIMIT 100;
```

**Step 2（R1c · 复用绑定 `queries.supplier_order_summary` 识别订单数 > 5 的头部供应商）**：

```sql
SELECT q.supplier_code AS supplier_code,
       q.supplier_name AS supplier_name,
       q.order_count   AS order_count,
       q.total_amount  AS total_amount
FROM (
  SELECT
    s.supplier_code,
    s.name AS supplier_name,
    COUNT(po.billno) AS order_count,
    SUM(po.total_amount) AS total_amount
  FROM purchase_orders po
  JOIN suppliers s ON po.supplier_code = s.supplier_code
  GROUP BY s.supplier_code, s.name
) AS q
WHERE q.order_count > 5
ORDER BY q.total_amount DESC, q.supplier_code
LIMIT 50;
```

**Step 3（Pattern A2 + R2a · 下钻华东采购组织的紧急订单流向供应商与物料编码分布）**：
- 沿 `suppliedBy` 展开 `PurchaseOrder → Supplier`，过滤 `po.org_name = '华东采购' AND po.is_urgent = TRUE`，逐列加唯一别名：

```sql
SELECT s.supplier_code        AS s_supplier_code,
       s.name                 AS s_name,
       po.material_number     AS po_material_number,
       po.material_name       AS po_material_name,
       COUNT(po.billno)       AS urgent_order_count,
       SUM(po.quantity)       AS urgent_total_quantity,
       SUM(po.total_amount)   AS urgent_total_amount
FROM purchase_orders po
JOIN suppliers s ON po.supplier_code = s.supplier_code
WHERE po.org_name = '华东采购'
  AND po.is_urgent = TRUE
GROUP BY s.supplier_code, s.name, po.material_number, po.material_name
ORDER BY urgent_total_amount DESC
LIMIT 100;
```

---

## 5. 跨连接（跨库）分析聚合策略

当一次分析或关系下钻跨越两个不同 `connection` 的数据源（如 `connA` 与 `connB`）时，单条 SQL 无法跨库 `JOIN`：

1. **先在各库内做分组聚合与过滤（Pushdown Aggregation）**：分别向 `connA` 与 `connB` 发送带 `GROUP BY <join_key>` 和过滤条件的聚合 SQL，将行数压缩到维度粒度（避免直接拉取明细行撞上 `aol-db` 的 5000 行上限）。
2. **核对连接键类型**：若对两侧 `joinOn` / `keys` 列类型存疑，先分别执行 `aol-db schema <table> --connection <conn>` 核对；一侧 `string` 一侧 `integer` 时按 `aol-virtual-abox` 规范 fail-closed 如实报告，不做隐式类型猜测。
3. **上下文内合并计算**：按 `joinOn = keys`（INNER 语义，忽略 `NULL` 键）在上下文中对齐两侧聚合结果，再完成比率计算、排名与 `judgedBy` 分档。
