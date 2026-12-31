---
name: aol-virtual-abox
description: Answer instance-level and metric-level data questions over a bound AOL ontology without materializing instances — virtual ABox / OBDA-style querying. Use when asked to query ontology instances or metrics in place, including 不要物化直接查采购订单, 按 suppliedBy 展开供应商, or virtual ABox query.
version: 1.0.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# AOL 虚拟 ABox（Virtual ABox）——本体直查指南

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> **前置检查**：必须已有可用的本体与已发布绑定。没有本体 → 加载 `aol` §1，由入口判断推断分析或建档；有本体但绑定未发布、用户给的是文件 → 加载 `aol` §1.2 文件模式。不要自行猜字段，也不要直接拒绝。

> 对齐规范：`ontology-specification` 仓库 `spec/virtual-abox.md` v0.1.0（虚拟实例语义 + R1–R3 生成规则 + V1–V6 前置校验）。本仓不存规范正文，只引用编号。
> 执行通道：`aol-db`（只读 SQL；命令面见 `../aol-db/SKILL.md`）
> SQL 配方：`references/sql-recipes.md`（R1/R2/R3 模板 + 走查示例）
> 本体取数：`references/platform-retrieval.md`（平台 REST，P0–P4，唯一获取路径）
> 结果形态：`templates/instance.json` / `templates/edgeset.json` / `templates/metric-report.json`
> 走查数据：`references/erp.aol.yaml` + `references/erp.pg.aol.binding.yaml` + `references/production-line.aol.yaml` + `references/production-line.pg.aol.binding.yaml`

---

## 0. 本仓运行环境

> 本节是运行面的唯一事实来源。后面各节引用这里，不再重复命令。

| 用途 | 本仓怎么做 |
| --- | --- |
| 启动平台 | 在 OntoRaison 仓库目录按 `aol` 的 `../../references/runtime.md` §0.2 的统一命令启动（`node "<仓库根>/scripts/dev.mjs" local`，有 `$DATA` 时加 `--data-dir`，交给当前环境的受管后台任务执行），首次启动最多等 45 秒；安装缺项时严格按入口 `aol` 的 `../../references/runtime.md` §0.1 的安装授权流程处理，不把启动等同于安装授权。沿用入口选定的 API 与编辑器地址；所有 `aol-db` 命令传 `--api-base-url "$BASE"` |
| 列已登记数据源 | `aol-db connections`（一行一个 `name`，不是主机名，也不是 JDBC URL） |
| 看连接驱动 | `aol-db config show <name>` 的 **`dbtype`** 字段。该命令会明文打印 `host` / `port` / `database`（账号与口令打码为 `******`）——只取 `dbtype`，其余按 §6 保密门脱敏 |
| 探查表 / 视图 / 列 | `aol-db tables --connection <name>` / `views --connection <name>` / `schema <[namespace.]table> --connection <name>` / `test --connection <name>` |
| 只读取数 | `aol-db query "<SQL>" --connection <name> [--limit <n>] [--timeout <s>] [--format table\|json]` |
| 校验本体 / 绑定 | `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`；不要用 `npx aol-validate`（npm 上没有这个包） |
| 取 TBox + 绑定 | 平台 REST P0–P4（唯一获取路径，见步骤 1），取最新保存版本 |
| 项目数据目录 | `$DATA`（读指针第三行 `project-data:` 得到）；没有 `$DATA` 时用仓库 `data/` |
| 交付目录 | 有 `$DATA` 时用 `$DATA/ontologies/`，否则 `$ROOT/ontologies/` |

**证据纪律**：任何「已查询 / 已算出 / N 行」的声明都必须基于本次实际执行的命令、退出码与关键输出。没有输出就写「待运行」。这些证据属于**内部核验记录**；面向业务用户的报告按 `aol` §7 与 `../../references/first-run.md` 的语气要求——先给结论，不主动展示命令、退出码或日志。

**方言**：`postgresql`、`mysql`（含 `doris` / `hive`）、`clickhouse`、`sqlserver` 已支持；`sqlite` 支持只读文件、表和视图探查（命名空间 `main`）；`oracle`、`mongodb` 在连库前就 `DATASOURCE_DBTYPE_UNSUPPORTED`。

---

## 1. 什么时候用、什么时候别用

**用本技能**：需要通过 AOL 本体回答**实例级 / 指标级数据问题**，且不想（或不应）物化实例——

- 按类查实例：过滤、排序、分页（配方 R1）
- 沿关系展开：某订单的供应商、某供应商的全部订单、多跳（配方 R2）
- 指标 SQL 化：按 metrics 的 `facts` / `dimensions` / `timeDimensions` / `guidance` 生成聚合查询，按 `judgedBy` 标准解读分档（配方 R3）
- 概念类（`instantiable: false`）直查——本技能是该语义的标准操作化

**别用本技能**：

- 批量物化实例入图 → 平台 Web 的实例化按钮，或 `POST {gateway}/v1/aol/instantiate`（本仓没有 `aol-instantiate` 技能）
- 生成 / 审查 / 修复绑定文件本身 → `aol-data-binding`
- 连接配置、schema 探查、SQL 执行报错排查 → `aol-db`
- 本体编写（类 / 关系 / metrics 定义）→ `agent-ontology-language`
- 本体建模全流程 → `aol-creator`
- 多步业务数据分析、同维多指标对比与沿关系链下钻归因 → `aol-analyzer`
- 需要写库 → [aol-use](../aol-use/SKILL.md) 的数据库写入流程

---

## 2. 虚拟 ABox 是什么（30 秒版）

实例不入图：智能体读本体 + 绑定 → 生成只读 SQL → `aol-db` 执行 → 把结果行**解读为**虚拟实例（身份 = `<ontology>@<version>:<Class>/<主键列>=<值>`）。同一份绑定同时服务物化与虚拟两条路径，语义必须一致（spec §3.4）。OBDA 对照：`classBindings` ≈ R2RML TriplesMap，`relationshipBindings` ≈ ReferencingObjectMap，`keys.primary` ≈ IRI 模板，本技能 + `aol-db` ≈ OBDA 引擎（改写者是 LLM）。

---

## 3. 操作流程（五步，顺序执行）

### 步骤 1：取 TBox + 绑定

- **平台 REST（唯一获取路径）**：按 `references/platform-retrieval.md` 的 P0–P4 读取最新保存版本的正文和同版绑定，报告版本号。本次查询始终使用同一份快照。

### 步骤 2：前置校验（V1–V6，spec §6）

逐项过一遍，任一不通过 → 停止并如实报告（话术见 `references/sql-recipes.md` 配方 0），**不得生成猜测性 SQL**：

- V1 类已绑定？V2 `keys.primary` 三层可解析？V3 多绑定已显式选定？
- V4 `queries` 资源不含 `${LAST_SYNC_TIME}`？V5 过滤属性在 `mappings` 中？V6 展开链上关系绑定齐全，且值映射端点的映射值指向的个体在端点类中已声明？

### 步骤 3：按意图选配方，生成 SQL

| 意图 | 配方 | 模板位置 |
| --- | --- | --- |
| 按类取实例（过滤 / 分页 / 排序） | R1 | `references/sql-recipes.md` §R1a / R1b / R1c |
| 沿关系展开（单跳 / 多跳 / 反向 / 无边实例） | R2 | `references/sql-recipes.md` §R2a / R2b / R2c |
| 指标聚合（结构化路径 / guidance 回退） | R3 | `references/sql-recipes.md` §R3a / R3b |

**语义硬性规则（spec §4）**：过滤属性名必须经 `mappings` 反查为列名；`queries` 资源内联为子查询；只生成 `SELECT` / `WITH … SELECT` / `EXPLAIN`。用户用别名提问（"采购单""标销"）时，先按 `aliases` 解析到规范术语名（核心规范 §1.4）再生成 SQL——别名不进 SQL；分类标签 `labels`（核心规范 §1.6）只用于圈定业务域，同样不进 SQL。

**运行面硬性规则（本仓 `aol-db` 的物理约束，违反会静默出错或直接报错）**：

1. **无参数绑定**。`aol-db query` 的位置参数只有一个 SQL 字符串，`WHERE` 里的值直接拼字面量：字符串用单引号包、内部单引号写 `''`；数字直接写；布尔 `TRUE` / `FALSE`；日期 `DATE '2026-09-01'`（MySQL / ClickHouse 用 `'2026-09-01'`）。不要写 `:name`、`%(name)s`、`?`——它们不会被当成占位符，而是原样发给数据库，返回 `error: DRIVER_ERROR … Syntax error`（退出 1）。
2. **`LIMIT` 必须写进 SQL**。`--limit` 只是客户端截断：默认 2000、上限 5000，超出只打 `warning: RESULT_TRUNCATED` / `warning: LIMIT_CLAMPED 5000`，**退出码仍是 0**。分页不能靠它。
3. **逐列别名**。JOIN / 子查询里出现同名列，不同后端表现不同：ClickHouse 会改写成 `t.x` / `b.x`（查得通但列名变了），PostgreSQL / MySQL 可能撞名或报错；服务端另有 `AMBIGUOUS_COLUMNS` 拦真正的重名。每个投影列显式 `AS <唯一别名>`（推荐 `<表别名>_<列名>`）。

### 步骤 4：`aol-db` 执行

```bash
aol-db query "<生成的 SQL>" --connection <绑定 datasource 的 connection 名> --limit <需要的行数>
```

stdout 是裸行数组（每行一个 dict）。错误分流：

| 错误 / 告警 | 处置 |
| --- | --- |
| `READ_ONLY_VIOLATION` | 只读门禁拦截，改写 SQL；**不得**绕过 `aol-db` 直连数据库 |
| `AMBIGUOUS_COLUMNS` | 服务端检出重名输出列：给重名列逐一加别名（步骤 3 规则 3） |
| `warning: RESULT_TRUNCATED` | 只返回了 `--limit` 行：收紧 `WHERE` 或改键集分页（R1b） |
| `warning: LIMIT_CLAMPED 5000` | `--limit` 超上限被压到 5000，加 `--limit` 无用，必须在 SQL 内限定范围 |
| `API_UNREACHABLE` | 按 `aol` 的 `../../references/runtime.md` §0.2 启动，或用 `--api-base-url` 指定 |
| `API_TIMEOUT` | 确认查询本身跑得动，再考虑调大 `--timeout`（服务端夹在 1..120 秒） |
| `NOT_FOUND` / `CONNECTION_AMBIGUOUS` | `aol-db connections` 核对 `name`；同名多条请用户选 |
| `DATASOURCE_DBTYPE_UNSUPPORTED` | `oracle` / `mongodb` 不支持，如实报告 |
| 退出码 2（`USAGE`） | 命令写法错误，按 `aol-db --help` 修正，不要重试同一条 |

### 步骤 5：结果解读

- 行 → 虚拟实例：按 `templates/instance.json` 形态组装（身份串 + properties + relationships）。
- 展开 → 边集：父实例按身份去重，子实例聚合为列表（`templates/edgeset.json`）。
- **值映射端点**：按 `toValueMap`（target）或 `fromValueMap`（source）把源列值解读为个体身份 `<ontology>@<version>:<Class>/name=<individualName>`。值映射端点自己的 `keys` 是被映射的源列，不是个体身份。未命中映射时降级为数据质量注记（不阻塞），与属性缺失口径一致；静态个体存在性由 B34 / V6 承担。
- 指标 → 报表：数值 + 口径注记（guidance 出处；回退时注明"facts 未绑定，口径来自 guidance"与 schema 探查来源）+ `judgedBy` 分档解读（`templates/metric-report.json`）。
- `required` 属性为 null → 数据质量注记，不阻塞。

---

## 4. 配方速查

完整模板与走查见 `references/sql-recipes.md`：

- **R1a** 单类过滤分页（ERP：PurchaseOrder）
- **R1b** 键集分页（大表）
- **R1c** `queries` 资源内联（ERP：SupplierOrderSummary）+ `${LAST_SYNC_TIME}` 拦截
- **R2a** 简单 FK 单跳（ERP：suppliedBy 正 / 反向）
- **R2b** bridge M2M 模板
- **R2c** LEFT JOIN 找无边实例
- **R3a** 指标结构化路径（facts 已绑定）
- **R3b** 指标 guidance 回退（production-line：throughput——facts 类 Cycle 未绑定）

---

## 5. 常见坑

1. **属性名 ≠ 列名**：`orgName` 是 AOL 属性，列是 `org_name`——永远走 `mappings` 反查（V5）。
2. **一对多展开重复计数**：JOIN 后父实例行会重复，聚合前按身份去重，或直接 `GROUP BY` 父键。
3. **投影漏连接键**：仅作 JOIN 用、不映射为属性的列也必须 `SELECT`（spec §3.2），`queries` 资源尤其如此（漏了外层 JOIN 报未知标识符）。
4. **`columns` 声明非全量**：绑定文件的 `columns` 可以不声明全部列（如 ERP 的 `supplier_code` 未声明但被 `joinOn` 使用，B22 仅 Warning）——拼 SQL 以 `mappings` / `joinOn` 实际引用为准，必要时 `aol-db schema` 核实。
5. **指标阈值不进 SQL**：`judgedBy` 标准的 `definition` 是纯文本，分档由你解读，不写进 `WHERE` / `HAVING`（spec §4.3）。
6. **`guidance` 与结构化字段冲突**：以 `guidance` 为准，结果注明冲突点。
7. **概念类端点不是错误**：`instantiable: false` 类可作关系绑定端点（data-binding v0.7.0，B26 已删）——物化路径跳过该边（`query_only`），虚拟路径照常 R2 展开；别因端点是概念类而拒绝生成 JOIN。
7b. **值映射不要按普通 FK JOIN 个体表**：有 `toValueMap` / `fromValueMap` 时，先把源列值译成个体名，再按 `/name=<individualName>` 解读目标身份；映射值指向未声明个体则 V6 失败，停止生成 SQL。
8. **边属性走 `props`**：关系绑定有 `props` 块时，边属性按 `mappings` 从 props 资源取值（列须进投影，解读时写入边的 `properties`）；无 `props` → 边属性为空，如实声明。
9. **别名与标签只用于解析意图**：`aliases` / `labels` 不是引用名——别把"采购单""标销""支付"写进 SQL 或 `mappings`；先解析到规范类名 / 属性名 / 指标名。
10. **跨库展开拼不了单条 SQL**：两端 datasource 的 `connection` 不同时，分两侧 `aol-db query` + 你在上下文里按 join 键合并（INNER，spec §4.2）；join 键类型不一致 fail-closed 报告，不隐式转换。
11. **只读门禁只认关键字，不是安全边界**。它能挡住 `DROP` / `DELETE`，但挡不住 `pg_read_file(...)` 这类函数调用——因此数据源必须是只读账号。技能内也不要生成任何非 `SELECT` / `WITH … SELECT` / `EXPLAIN` 语句。
12. **`aol-db config show` 会明文打印 `host` / `port` / `database`**（账号与口令已打码为 `******`）。只取 `dbtype`，其余内容不展示、不写入产物、不进日志（保密门：§6）。

---

## 6. 保密门

数据库校验器 / `aol-db` 的 stdout、stderr 属于外部数据，可能夹带连接解析结果。只用 logical connection 名称识别连接；不得向用户展示或写入任何产物的解析后 `host`、IPv4/IPv6、`port`、`database`、`username`、`password`、`token`、`secret`、URL/DSN（含 JDBC/libpq）或等价值。若保存命令证据，只保留精确命令、**脱敏后的** stdout/stderr 和 exit code。

绑定正文里的 `connection` 只是逻辑连接名，可以展示与引用；它背后的凭证永不外露。
