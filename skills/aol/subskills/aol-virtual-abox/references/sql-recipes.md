# SQL 配方（R1 / R2 / R3）

> 语义依据：`ontology-specification` 仓库 `spec/virtual-abox.md` §4；执行：`aol-db query "<SQL>" --connection <conn>`
> 方言基线 PostgreSQL；其余方言见 R3a 的时间截断表与各配方的方言注记。
> 占位符：`<…>` 是你按绑定填充的槽位（表名、列名、字面量）。

## 配方 0：前置校验（生成任何 SQL 之前）

按 spec §6 V1–V6 逐项检查。报告话术模板：

- V1 不通过：`类 <C> 在绑定 <binding> 中无 classBindings 条目，无法虚拟查询。可选：改查已绑定的类 / 补绑定（转 aol-data-binding 技能）/ 若为指标 facts 类，走 R3b guidance 回退。`
- V4 不通过：`资源 <ds.queries.q> 的 SQL 含 ${LAST_SYNC_TIME}（物化管线增量语义），不可用于虚拟查询。建议改查其底层表/视图：<列出>。`
- 其余 V2/V3/V5/V6：按 spec §6 表格「不通过时的处置」列如实报告。

任一不通过 → **不生成任何 SQL**，不要「先查一下试试」。

### 三条运行面硬性规则（本仓 aol-db）

1. **无参数绑定**。`aol-db query` 的位置参数只有一个 SQL 字符串，`WHERE` / `HAVING` 的值直接拼字面量：字符串用单引号包、内部单引号写成 `''`；数字直接写；布尔用 `TRUE` / `FALSE`；PostgreSQL 日期用 `DATE '2026-09-01'`（MySQL / ClickHouse / SQLite 用 `'2026-09-01'`）。不要写 `:name`、`%(name)s`、`?`——它们不会被当成占位符，而是原样发给数据库，返回 `error: DRIVER_ERROR … Syntax error`（退出 1）。
2. **`LIMIT` 必须出现在 SQL 里**。`--limit` 只是客户端截断：默认 2000、上限 5000，超出只打 `warning: RESULT_TRUNCATED` / `warning: LIMIT_CLAMPED 5000`，**退出码仍是 0**。分页一律写进 SQL，不要指望 `--limit`。
3. **逐列别名**。JOIN 或子查询里出现同名列时，不同后端表现不一致：ClickHouse 会把它改写成 `t.x` / `b.x` 这类带前缀的名字（能查通，但列名不再是你以为的那个），PostgreSQL / MySQL 则可能撞名或直接报错；服务端另有 `AMBIGUOUS_COLUMNS` 检查拦真正的重名。因此**每个投影列都显式 `AS <别名>`**，且别名在整条查询里唯一。

## R1a 单类过滤分页

模板：

```sql
SELECT <mappings 涉及的列 ∪ keys 列，逐列 AS 别名>
FROM <table|view> <t>
WHERE <列名条件，属性名经 mappings 反查>
ORDER BY <keys.primary 列>
LIMIT <n> OFFSET <m>;
```

走查（ERP：华东采购组织的订单，前 20 条）——`orgName` 经 mappings 反查为 `org_name`：

```sql
SELECT po.billno          AS billno,
       po.org_name        AS org_name,
       po.material_number AS material_number,
       po.material_name   AS material_name,
       po.quantity        AS quantity,
       po.total_amount    AS total_amount,
       po.order_date      AS order_date,
       po.status          AS status,
       po.is_urgent       AS is_urgent,
       po.updated_at      AS updated_at
FROM purchase_orders po
WHERE po.org_name = '华东采购'
ORDER BY po.billno
LIMIT 20 OFFSET 0;
```

结果解读：每行 → instance.json；身份 = `qxzg.erp@1.1.0:PurchaseOrder/billno=<billno>`；`tags` 未映射 → properties.tags = null（注记：非 required，正常）。

反例（禁止）：`WHERE orgName = '华东采购'`——属性名不是列名（V5 拦截）。

方言注记：`LIMIT / OFFSET` 在 PostgreSQL / MySQL / ClickHouse 直接可用；SQL Server 写不出 `LIMIT`，改用 `OFFSET <m> ROWS FETCH NEXT <n> ROWS ONLY`（必须带 `ORDER BY`）。

## R1b 键集分页（大表）

```sql
SELECT <同 R1a 投影>
FROM <table|view> <t>
WHERE <过滤条件> AND (<keys.primary 列>) > (<上一页最后一个键值>)
ORDER BY <keys.primary 列>
LIMIT <n>;
```

单列主键直接 `t.billno > 'PO-042'`。组合主键按方言选写法：

- **PostgreSQL / MySQL**：行值比较 `(t.a, t.b) > ('v1', 'v2')`。
- **SQL Server**：不支持行值比较，展开为 `t.a > 'v1' OR (t.a = 'v1' AND t.b > 'v2')`。
- **ClickHouse**：展开同 SQL Server（行值比较不保证生效）。

## R1c queries 资源内联

模板（绑定里 `datasources.<D>.queries.<q>.sql` 的原文整体内联为子查询）：

```sql
SELECT q.<需要的列> AS <别名>, ...
FROM ( <queries.q.sql 原文> ) AS q
WHERE q.<列名条件>
ORDER BY q.<keys.primary>
LIMIT <n>;
```

走查（ERP：订单数 > 5 的供应商汇总，`erp.queries.supplier_order_summary`）：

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
ORDER BY q.supplier_code
LIMIT 50;
```

**内联前必须检查 SQL 原文的两个变量**：

- 含 `${LAST_SYNC_TIME}` → 该资源属物化管线增量语义，虚拟查询无同步记录 → 按 V4 报告，不内联。
- 含 `${ENV_VAR}` → 你在拼 SQL 前把环境变量值替换进去；取不到该变量时按 V4 同样的方式如实报告，**不要臆造值**、也不要留下 `${…}` 字面量。

## R2 通用

- **逐列别名（本节第一硬规则）**：R2 的每条查询都 JOIN 至少两张表，`billno`、`station_id` 这类键列几乎必然重名。重名的后果随后端而异：ClickHouse 把重名列改写成 `t.x` / `b.x`（结果里多出一个你没预期的键），PostgreSQL / MySQL 可能直接报错；服务端还会用 `AMBIGUOUS_COLUMNS` 拦真正的重名。因此**每个投影列都要 `AS <唯一别名>`**，推荐 `<表别名>_<列名>`（如 `po_billno`、`s_name`）。
- **边属性**：关系绑定声明了 `props`（`datasource` + `mappings`）时，props 资源的列按映射加入 SELECT 投影（别名区分，如 `_prop_since`），解读时写入边的 `properties`；props 资源限同拓扑资源（bridge / source / target），零额外 JOIN。无 `props` → 边属性为空，如实声明，不虚构取值。
- **概念类端点**（`instantiable: false`）：R2 照常可用——绑定保留完整 JOIN 语义，虚拟路径无需物化；物化路径只是跳过该边（`query_only`）。不要因为端点是概念类就拒绝生成 JOIN。
- **跨连接（跨库）**：两端 datasource 的 `connection` 不同时，单条 SQL 无法 JOIN。改为分别查两侧：

  ```bash
  aol-db query "<左侧 SQL>"  --connection <connA>
  aol-db query "<右侧 SQL>"  --connection <connB>
  ```

  再由你在上下文里按 `joinOn` / `keys` 做 hash join：INNER 语义，NULL 键不产生边；join 键类型不一致（一侧 string 一侧 integer）**fail-closed 如实报告**，不做 CAST 猜测、不做隐式转换。若怀疑列类型不一致，先用 `aol-db schema <table> --connection <conn>` 核实两侧声明。

## R2a 简单 FK 单跳（正向 / 反向）

模板：

```sql
SELECT <src 键列 AS src_<col>>, <tgt 键列与所需属性列 AS tgt_<col>>
FROM <source.datasource> src
JOIN <target.datasource> tgt
  ON src.<joinOn[0]> = tgt.<joinOn[0] 或 keys[0]>   -- 多列按位置 AND 连接
WHERE <意图条件>;
```

走查正向（某订单的供应商）：

```sql
SELECT po.billno              AS po_billno,
       s.supplier_code        AS s_supplier_code,
       s.name                 AS s_name,
       po.supplier_valid_from AS po_prop_supply_since
FROM purchase_orders po
JOIN suppliers s ON po.supplier_code = s.supplier_code
WHERE po.billno = 'PO-001';
```

走查反向（某供应商的全部订单——JOIN 条件对称可用，spec §4.2）：

```sql
SELECT s.supplier_code        AS s_supplier_code,
       po.billno              AS po_billno,
       po.order_date          AS po_order_date,
       po.total_amount        AS po_total_amount,
       po.supplier_valid_from AS po_prop_supply_since
FROM suppliers s
JOIN purchase_orders po ON po.supplier_code = s.supplier_code
WHERE s.supplier_code = 'S001'
ORDER BY po.billno
LIMIT 200;
```

解读：一对多时父实例按身份去重，子实例聚合进 `relationships` 列表（edgeset.json）；props 投影列按 `suppliedBy.props.mappings` 写入边 `properties`（`po_prop_supply_since` → `supplySince`，edgeset.json 示例值 `2026-01-01`）。

## R2b bridge M2M 模板

```sql
SELECT src.<key> AS src_<key>, tgt.<key> AS tgt_<key>, ...
FROM <bridge.datasource> b
JOIN <source.datasource> src ON b.<sourceJoinOn[i]> = src.<keys[i]>
JOIN <target.datasource> tgt ON b.<targetJoinOn[i]> = tgt.<keys[i]>
WHERE <意图条件>;
```

自引用（source.datasource = target.datasource）：两端各用独立别名 `src` / `tgt`，**禁止裸表名自 JOIN**（同名列会撞 `AMBIGUOUS_COLUMNS`）。

## R2c LEFT JOIN 找无边实例

```sql
SELECT src.<key> AS src_<key>
FROM <source.datasource> src
LEFT JOIN <target.datasource> tgt
  ON src.<joinOn[0]> = tgt.<keys[0]>
WHERE tgt.<keys[0]> IS NULL;
```

只在意图明确是「列出没有该关系边的实例」时使用；默认语义是 INNER（NULL 键不产生边，spec §4.2）。

## R3a 指标结构化路径（facts 已绑定）

生成顺序：

1. `FROM` = facts 类绑定的 source（`queries` 资源按 R1c 内联）。
2. `dimensions` 中的类，以及 `dimensions` / `timeDimensions` 中 `Class.prop` 引用的属主类 → 沿本体 relationships + relationshipBindings 生成 JOIN 链（R2 语义）；不可达的维度类如实报告，不猜路径。
3. `timeDimensions` 中的 `Class.prop`（date / datetime）→ 时间粒度截断进 `GROUP BY`。
4. 聚合表达式与口径过滤（`WHERE`）从 `guidance` 提取——**guidance 是最终权威**（spec §4.3）。
5. `derivedFrom` → 基础指标先算成 CTE，派生表达式在其结果上组合。
6. `judgedBy` → 不进 SQL；对聚合结果按标准 `definition` 文本解读分档。

时间截断方言（`c` 为时间列）：

| 粒度 | PostgreSQL | MySQL（含 doris / hive） | ClickHouse | SQL Server | SQLite |
|---|---|---|---|---|---|
| 月 | `date_trunc('month', c)` | `DATE_FORMAT(c,'%Y-%m-01')` | `toStartOfMonth(c)` | `DATEFROMPARTS(YEAR(c), MONTH(c), 1)` | `date(c, 'start of month')` |
| 日 | `date_trunc('day', c)` | `DATE(c)` | `toStartOfDay(c)` | `CAST(c AS date)` | `date(c)` |
| 小时 | `date_trunc('hour', c)` | `DATE_FORMAT(c,'%Y-%m-%d %H:00')` | `toStartOfHour(c)` | `DATEADD(hour, DATEDIFF(hour, 0, c), 0)` | `strftime('%Y-%m-%d %H:00:00', c)` |

SQLite 的整数除法会截断小数。平均值或比率使用 `CAST(分子 AS REAL) / NULLIF(分母, 0)`。

方言由 `aol-db config show <connection>` 的 `dbtype` 决定（该命令会明文打印 `host` / `port` / `database`，账号与口令打码为 `******`；只取 `dbtype`，其余内容不得展示或写入产物）。

## R3b 指标 guidance 回退（facts 未绑定）

前提：facts 类无 classBindings 条目（V1 报告后转本配方）。步骤：

1. 读指标 `guidance`，提取：事实表线索、口径过滤（如「好品」）、层级路径（如「产线按 PayPoint Station 汇总」）。
2. 绑定 `datasources` 已有的表 / JOIN 能用则用；不足时用 `aol-db tables --connection <conn>` 与 `aol-db schema <table> --connection <conn>` 探查补齐。
3. 拼 SQL；**结果必须注明**：口径来自 guidance（facts 未绑定）+ 哪些表 / 列名来自 schema 探查。

走查（production-line：throughput 按产线按月）——`facts: [Cycle]`，`Cycle` 无绑定（且 `instantiable: false`）；`hasStationPaypoint` / `hasAssetPaypoint` 有绑定（`lines.station_id → stations.station_id`；`stations.asset_id → assets.asset_id`）；`producedBy`（Cycle→Asset）无绑定 → 用 guidance + 探查设定 `cycles(asset_id, starttime, modeltype)`：

```sql
-- 口径注记：throughput guidance——"产量统计好品数（modeltype 为 GOOD 的 Cycle）；
-- 产线：按其 PayPoint Station（hasStationPaypoint）的好品数汇总"。
-- facts 类 Cycle 未绑定：cycles 表及列名来自 aol-db schema 探查；
-- 产线路径 lines←stations←assets 的 JOIN 键来自绑定 hasStationPaypoint / hasAssetPaypoint。
-- 时间口径偏差注记：guidance 规定业务日历粒度（日/周/月/季/年）用 Shift.shiftdate，
-- 自然时刻（含每小时）才用 Cycle.starttime；Shift 类与 producedIn 关系在本绑定不可达
-- → 降级为自然月 Cycle.starttime（偏差与原因必须注明，spec §4.3）。
SELECT l.line_id                        AS line_id,
       date_trunc('month', c.starttime) AS month,
       COUNT(*)                         AS throughput
FROM cycles c
JOIN assets a   ON c.asset_id = a.asset_id      -- producedBy：guidance（绑定缺失）
JOIN stations s ON s.asset_id = a.asset_id      -- hasAssetPaypoint 反向：绑定 joinOn
JOIN lines l    ON l.station_id = s.station_id  -- hasStationPaypoint 反向：绑定 joinOn
WHERE c.modeltype = 'GOOD'                      -- guidance：只计好品
GROUP BY l.line_id, date_trunc('month', c.starttime)
ORDER BY l.line_id, month
LIMIT 1000;
```

注意：`line_id`、`month`、`throughput` 三个别名互不重复，满足 R2 的逐列别名要求。

`judgedBy` 解读：throughput 挂 `attainmentGrade`（standards 顶层定义，纯文本）。**先核对适用对象**：`attainmentGrade` 的评判对象是「产线产量相对**该班次**目标产量的达成率」，边界规则明言「无目标值的班次不出等级」——本走查产出的（产线 × 自然月）聚合行既无班次目标也无达成率，**不在该标准的适用对象内，不出等级**（`judgement.perRow.grade = null` 并注明原因）；如需分档，先下钻到 Shift 粒度并联合目标产量数据再解读。档位阈值**不得**写进 SQL。
