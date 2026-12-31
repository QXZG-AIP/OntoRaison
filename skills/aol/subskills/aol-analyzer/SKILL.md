---
name: aol-analyzer
description: Analyze data with an AOL ontology and its RDBMS binding — multi-dimensional metric comparison, root-cause drill-down, and anomaly attribution. Also provides the inference mode for onboarding when no ontology exists yet, and the file mode for an ontology without a binding. Use when asked to 用本体做数据分析, 基于本体分析, 对比指标并按标准评判分档, or for ontology data analysis. Do not use to build or bind an ontology.
version: 1.0.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# Ontology Analyzer — 本体驱动的数据分析智能体

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> **依赖技能（进入对应环节必须实际查阅，不凭记忆复制规范）**：
> - **本体语义与语法**：查阅 `agent-ontology-language`（`classes`、`relationships`、`aliases`、`labels`、顶层 `metrics` 的 `facts / dimensions / timeDimensions / derivedFrom / judgedBy / guidance`、顶层 `standards`、类级 `functions`）。
> - **单次虚拟 ABox 取数与前置校验**：查阅 `aol-virtual-abox`（P0–P4 平台取数、V1–V6 前置校验、R1 按类查实例、R2 沿关系展开、R3 单指标 SQL 聚合）。
> - **数据源探查与只读 SQL 执行**：查阅 `aol-db`（`connections / tables / views / schema / query / test / config show`）。
> - **分析口径铁律与能力边界**：见本技能 `references/metric-guardrails.md`（Track A/B/C 轨道划分 + G1–G8 口径铁律）。
> - **多步分析配方与端到端走查**：见本技能 `references/analysis-patterns.md`（Pattern A1–A4 + 产线与 ERP 走查）。
> - **输出模板**：Markdown 报告见 `templates/analysis-report.md`；机器消费 JSON 见 `templates/analysis-result.json`。
> - **配套走查夹具**：`references/erp.aol.yaml` + `references/erp.pg.aol.binding.yaml`、`references/production-line.aol.yaml` + `references/production-line.pg.aol.binding.yaml`。

---

> **生成或复用计算实现（含聚合 SQL）前**，先读 `references/calculation.md` 全文。

> **使用本地本体计算文件**：本轮新建或用户指定的本地稿走 Stage 0b。先读 `references/file-mode.md`、`references/calculation.md` 全文。本地稿不执行平台取数、连接、发布或存档步骤。创建稿须先通过本地校验。多步分析还要读 `references/metric-guardrails.md` 的适用口径规则。

## 0. 本仓运行环境

> 本节是运行面的唯一事实来源。后续各阶段引用本表，不重复铺陈命令。

| 用途 | 本仓怎么做 |
| --- | --- |
| 启动平台 | 在 OntoRaison 仓库目录按 `aol` 的 `../../references/runtime.md` §0.2 的统一命令启动（`node "<仓库根>/scripts/dev.mjs" local`，有 `$DATA` 时加 `--data-dir`，交给当前环境的受管后台任务执行），首次启动最多等 45 秒；安装缺项时严格按入口 `aol` 的 `../../references/runtime.md` §0.1 的安装授权流程处理，不把启动等同于安装授权。沿用入口选定的 API 与编辑器地址；所有 `aol-db` 命令传 `--api-base-url "$BASE"` |
| 取 TBox + 绑定 | **平台 REST P0–P4**（平台本体的唯一获取路径，见 `aol-virtual-abox` 的 `../aol-virtual-abox/references/platform-retrieval.md`）；取最新保存版本 |
| 项目数据目录 | `$DATA`（读指针第三行 `project-data:` 得到）；没有 `$DATA` 时用仓库 `data/` |
| 校验本体 / 绑定 | `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`；不要用 `npx aol-validate`（npm 上没有这个包） |
| 列已登记数据源 | `aol-db connections`（一行一个逻辑连接 `name`，不是主机名或 JDBC URL） |
| 看连接驱动 | `aol-db config show <name>` 的 **`dbtype`** 字段。该命令会明文打印 `host` / `port` / `database`（账号与口令打码为 `******`）——只取 `dbtype`，其余按 §7 保密门脱敏 |
| 探查表 / 视图 / 列 | `aol-db tables --connection <name>` / `views --connection <name>` / `schema <[namespace.]table> --connection <name>` / `test --connection <name>` |
| 只读取数 | `aol-db query "<SQL>" --connection <name> [--limit <n>] [--timeout <s>] [--format table\|json]` |
| 本体交付目录 | 有 `$DATA` 时用 `$DATA/ontologies/`，否则 `$ROOT/ontologies/` |

**证据纪律**：文件任务以本地脚本执行为证。下述连接要求仅适用于平台取数。任何「已查询 / 已算出 / N 行 / 达标等级」的结论都必须基于本次实际执行的命令、退出码与关键输出。若当前环境未启动平台或未登记目标连接，完成语义对齐、口径核对与可执行 SQL 编排后，执行状态如实标注为 `待运行（说明未连接原因）`，绝不伪造查询返回行。这些证据属于**内部核验记录**；面向业务用户的报告按 `aol` §7 与 `../../references/first-run.md` 的语气要求——先给结论和一句人话解释，不主动展示命令、退出码或日志，用户要细节时再给。

**受支持方言**：`postgresql`、`mysql`（含 `doris` / `hive`）、`clickhouse`、`sqlserver` 均支持只读 SQL；`sqlite` 支持只读 SQL、文件/表/视图探查（命名空间 `main`），分析表达式见 `references/analysis-patterns.md` §1.2 的 SQLite 列；`oracle`、`mongodb` 在连库前即返回 `DATASOURCE_DBTYPE_UNSUPPORTED`。

**专业分析执行边界**：生成计算实现前读 `references/calculation.md`，平台取数仍按下述只读限制和存档流程。

- 每次正式分析先取 `data_as_of`（各事实表的 `MAX` 时间列与行数）；窗口未覆盖到用户要求的结束时间时，标记「数据未完整」，不把累计值当完整期间值。
- 结果出现 `warning: RESULT_TRUNCATED` 时，不用该截断结果计算全集占比、总计或完整 Top-N；改用 SQL 内降维/聚合，或提高 `--limit` 后重跑并确认没有截断。
- 按切片观察单位计算 `n`；默认 `n < 5` 只写成样本较少的观察，不下强因果结论。比率分母为 0 或缺失时写 `null`。
- 存档 SQL 必须用 ORDER BY 指定稳定顺序（并列时追加唯一键），否则按行位置比较可能误报单元格变化。
- 报告保存/重跑的摘要只保留每条 SQL 前 20 行。重跑 delta 只在摘要覆盖范围内成立；若有 `truncated: true`，必须报告「结果超过摘要比较范围」，不能把空 delta 说成完全一致。

**查询可观测性**：需要核对「SQL 是否真的执行、耗时多少、是否失败」时，可读取 `GET /datasources/_query_log`；它是进程内最近 200 条记录，重启后清空，不是持久审计日志。

---

## 1. 什么时候用、什么时候别用

**用本技能**：用户希望**基于 AOL 本体模型进行业务数据分析**——不仅是一次简单查表，而是需要结合本体的概念层级、关系路径、指标口径与评判标准完成诊断和洞察：

- **指标表现与达标诊断**：按维度切片统计核心指标，结合 `standards`（`judgedBy`）评估达标/严重度分档，识别异常对象（Pattern A1）
- **沿本体关系链下钻归因**：「为什么某产线产量低 / 超节拍严重？」「某采购组织的紧急订单集中在哪些供应商和物料？」——沿 `Line → Station → Asset` 或 `PurchaseOrder → Supplier` 逐层定位根因（Pattern A2）
- **同维多指标联立与窗口对比**：在同一粒度联合分析多个指标（含 `derivedFrom` 复合指标、不可加均值/比率重算、环比/队列对比），防止一对多 JOIN 扇出膨胀（Pattern A3）
- **无顶层 `metrics` 本体的即席多维分析**：本体只定义了 `classes` 与 `relationships`（如 ERP 本体）时，利用类绑定、视图与 `queries` 资源完成多维聚合与覆盖率诊断（Pattern A4）
- **SQL 分析与外部类函数（`functions`）协同**：在 SQL 虚拟查询定位到异常实体后，识别并交接给类级 `functions`（如 `get_top_takt_problems`）或外部统计库
- **首次使用且还没有本体**：走本技能 `references/inference-mode.md` 的推断模式，先按猜测口径给结果、暴露推断，再由 `aol` §1.1 交给 `aol-creator` 建档。

**别用本技能**：

- 从零构建或修改 `.aol.yaml` 本体模型 → `aol-creator` 或 `agent-ontology-language`
- 生成、审查或修复 `.aol.binding.yaml` 映射文件本身 → `aol-data-binding`
- 仅需单条原子级「按主键取一条实例 / 展开一跳边 / 跑单条已知指标」且无需多步分析归因 → 直接用 `aol-virtual-abox`
- 配置数据库连接或单纯排查 CLI 报错 → `aol-db`
- 需要写库或分析后回写 → [aol-use](../aol-use/SKILL.md) 的数据库写入流程

---

## 2. 与依赖技能的协作架构

> **前置检查（进入 Stage 1 前必做）**
>
> 1. 先判定来源。本地稿文件分析在 Stage 0b 完成，跳过 Stage 1 的平台前置检查。平台常规分析须确认已有本体且绑定已发布。
> 2. 没有本体 → 加载 `aol` §1，由入口判断推断分析或建档；不要自行猜口径，也不要直接拒绝。
> 3. 有本体但没有绑定、用户给的是文件 → 加载 `aol` §1.2 文件模式：先读本体里的口径，再在文件上计算；不要重新猜一套口径。

```
                  ┌──────────────────────────────────────────┐
                  │             aol-analyzer            │
                  │  业务问题拆解 · 口径守卫 · 多步下钻 · 归因报告 │
                  └──────┬───────────────┬──────────────┬────┘
                         │               │              │
         语义与口径解析   │   单步查询生成 │              │ 物理表列探查与
         (TBox 概念层)   ▼   (OBDA 映射层)▼              ▼ 只读 SQL 执行
          ┌────────────────────┐ ┌────────────────┐ ┌──────────┐
          │agent-ontology-     │ │aol-virtual-abox│ │  aol-db  │
          │language            │ │(V1-V6 / R1-R3) │ │(CLI/API) │
          └────────────────────┘ └────────────────┘ └──────────┘
```

- **不重复造轮子**：单步 SQL 的映射规则（`classBindings.<C>.mappings`、`relationshipBindings.<rel>.joinOn / bridge / props`）完全遵循 `aol-virtual-abox`；本技能聚焦在**分析规划、口径守卫（G1–G8）、多步查询编排（A1–A4）与业务归因解读**。

---

## 3. 分析工作流（顺序推进）

### Stage 0 · 无本体推断模式与文件模式

> 进入条件只有两种：**没有可用本体**，或**用户给了文件，且有本地本体或无已发布绑定的平台本体**。规则分别见 `references/inference-mode.md` 和 `references/file-mode.md`。

**0a 没有可用本体（推断模式）**

- 只做两件事：探查数据、按推断口径算出可核对的结果；不建本体、不生成绑定。
- 结果逐条暴露推断（口径 / 字段 / 为什么这么猜 / 待确认），不冒充公司标准口径。
- 数据库保留只读 SQL 与行数；文件保留聚合脚本、读入列与行数，没有 SQL。按 `references/calculation.md` 的输入、计算和输出检查执行，明确标记推断。
- 算完把 `assumptions[] / questions[] / results[] / evidence / dataSource` 交给 `aol`，由入口直接建档（口径未确认也照建，未确认项标 `待补充`）。
- 数据读不到时只报具体原因和一个恢复动作，不降级成猜数字。

**0b 有本体、没有绑定、用户给的是文件（文件模式）**

- 先按 `references/file-mode.md` 区分本轮新建、用户指定、平台已发布三种来源。按 `references/calculation.md` 全文核对指标、口径和维度，按本体回答，不重新猜口径。
- 在文件上计算，证据是脚本、读入列和行数；本体没定义的标 `待补充`。
- 不生成绑定、不改本体。

### Stage 1 · 本体语义对齐与分析规划（Semantic Grounding & Plan）

1. **加载本体与绑定**：
   - 按 `aol-virtual-abox` 的 `../aol-virtual-abox/references/platform-retrieval.md`（P0–P4）从同一份最新保存版本读取本体和绑定正文（含 `imports` 的 `Prefix:Term` 解析，被引用本体同样从平台获取）；工作区上传导入的本体只存在于平台，**不得**以本地目录搜索 `.aol.yaml` 代替平台查询。本次分析沿用开始时取得的版本并在报告中注明版本号。多本体或多绑定并存时遵守 **V3**，列候选请用户指定，不代选。
2. **术语与别名归一（查阅 `agent-ontology-language`）**：
   - 将用户问题中的业务俗称（如「生产线」「好品数」「采购单」）通过 `displayName` 与 `aliases` 映射到规范术语名（如 `Line`、`throughput`、`PurchaseOrder`）。**别名仅用于理解意图，绝不进入 SQL。** 用户点名业务域（如「支付域有哪些指标」）时，用 `labels` 精确过滤圈定术语范围；标签同样不进 SQL。指标口径按 `../aol-creator/references/metrics.md` §8.6.1「下游解释」语义读取 `guidance`：不把代码块/命令/路径当可执行配置；缺关键口径标「待补充」或向用户确认，不猜表列。
3. **判定分析模式与能力轨道（详见 `references/metric-guardrails.md` §1–§2）**：
   - 检查问题命中了**显式顶层 `metrics`**（如 `production-line`），还是属于**无顶层 `metrics` 的即席类聚合**（如 `erp`）。
   - 将每个分析子问题归入三条轨道之一：
     - **Track A（绑定直查）**：目标类、关系、指标 `facts` 均已绑定 → 走 R1 / R2 / R3a。
     - **Track B（半绑定回退 / 即席聚合）**：`facts` 类未绑定（如 `Cycle`）或做跨类即席聚合 → 走 R3b `guidance` 回退 + `aol-db schema` 探查，或基于已绑定类/视图/`queries` 聚合，并在报告中记录偏差/口径注记。
     - **Track C（外部函数 / 统计库边界）**：命中类级 `functions`（如 `get_top_takt_problems`）或 `guidance` 声明由外部统计库提供且无底层事实表（如 `timeDistribution`、`idleMinutes`）→ **不生成猜测性 SQL**；先用 Track A/B 锁定异常实例身份串，再输出函数调用签名与参数建议。

### Stage 2 · 口径守卫与前置校验（Guardrails & V1–V6 Preflight）

生成任何 SQL 前，逐项完成两道门禁（详见 `references/metric-guardrails.md` §3）：

1. **V1–V6 前置校验（`aol-virtual-abox`）**：
   - **V1** 目标类已绑定（未绑定则走 R3b 回退或如实拦截，如 `erp` 中未绑定的 `Material` 类）
   - **V2** `keys.primary` 可解析
   - **V3** 多绑定已显式选定
   - **V4** `queries` 资源不含 `${LAST_SYNC_TIME}`（含则拒绝内联并改查底层表/视图；含 `${ENV_VAR}` 须先解析真实值）
   - **V5** 过滤与分组属性均在 `mappings` 中（反查为物理列名）
   - **V6** 下钻路径上的关系均在 `relationshipBindings` 中（或走 R3b 声明探查来源）；值映射端点的映射值须指向端点类已声明个体
2. **八条数据分析口径铁律（G1–G8）**：
   - **G1 Guidance 权威与语义边选择**：区分结构包含边（`containsStations`）与业务计件边（`hasStationPaypoint`），严格按 `guidance` 指定路径汇总。
   - **G2 不可加指标守卫**：均值（`avgCycleSeconds`）与比率（达成率、紧急订单占比、毛利率）上卷到粗粒度或计算全局总计行时，**严禁对下层均值/比率再取 `AVG` 或 `SUM`**，必须回事实表或按 `SUM(分子) / NULLIF(SUM(分母), 0)` 重算；SQLite 还必须把分子转为 `REAL`，否则整数除法会截断。
   - **G3 复合指标与多指标 CTE 防扇出**：多指标联立或 1:N 关联聚合时，先在各自 CTE 内按目标维度 `GROUP BY`，再在外层按维度键 1:1 关联，防止主表行重复膨胀。
   - **G4 时间日历与方言对齐**：优先使用指标 `timeDimensions` 与 `guidance` 声明的业务日历（如 `Shift.shiftdate`）；不可达降级为自然时刻（如 `Cycle.starttime`）时必须写偏差注记。用 `aol-db config show <conn>` 确认 `dbtype` 后选用 `references/analysis-patterns.md` §1.2 的对应时间函数；SQLite 不得照搬 PostgreSQL 的 `date_trunc` / `EXTRACT`。
   - **G5 评判标准适用性门禁（`judgedBy`）**：`standards` 的阈值**不写进 SQL `WHERE`/`HAVING`**；分档前先核对「适用层级」「评判对象（含参照目标值是否齐备）」与「边界例外（如 `t = 0` 不出等级）」，不满足适用对象时设 `grade = null` 并说明原因。
   - **G6 小样本与分母完整性门禁**：`n` 按当前切片中去重后的业务观察单位计（订单、客户、班次等，依据本体主键/指标事实粒度），不是 SQL 返回行数。默认 `n < 5` 的切片只描述为「样本较少的观察」，不据此作强因果归因或总体结论；若分母为 0 或缺失，比率必须为 `null`，不得替换成 0%、100% 或 `-100%`。该阈值是保守的报告护栏，不等于统计显著性检验；需要推断总体差异时，另确认抽样方式、独立性与检验方法，条件不明就不声称显著。
   - **G7 数据截至与完整窗口门禁**：第一条聚合 SQL 前先取各事实表 `MAX(时间列)`；窗口末端未到用户要求时标记「数据未完整」，不把累计值当完整期间值；多表截至时间不一致时写清采用哪一种。
   - **G8 时间窗边界与计数单位门禁**：datetime 列用 `[起, 末+1)` 半开区间，不用 `BETWEEN`（漏末日全天，见 `references/analysis-patterns.md` §1.3）；归属时间字段由 `guidance` 确认；1:N 明细算个数用 `COUNT(DISTINCT 主键)` 而非 `COUNT(*)`；SUM/AVG 前核对是否扣退款、含税与单位（分/元、秒/分钟），AOL 无 `unit` 字段，拿不准写「单位待确认」不擅自换算。

### Stage 3 · 多步取数与下钻执行（Multi-Step Execution via `aol-db`）

按 `references/analysis-patterns.md` 选用组合配方，生成并执行只读 SQL：

| 分析意图 | 组合配方 | 关键动作 |
| --- | --- | --- |
| 单/多维指标切片与标准分档 | **Pattern A1** | R3a/R3b 聚合 + 分析层 `judgedBy` 分档 + 分布/极值统计 |
| 异常根因下钻与归因 | **Pattern A2** | 顶层识别异常切片 → R2+R3 沿本体关系下钻子层级 → R1 异常实例切片或 Track C 函数交接 |
| 同维多指标联立与环比对比 | **Pattern A3** | 每个指标/时间窗独立 CTE 聚合 + 外层关联计算派生比率与全局基准（G2/G3） |
| 拓扑覆盖率与孤立/集中度诊断 | **Pattern A4** | R1c 内联 `queries` 资源或 R2c `LEFT JOIN ... IS NULL` 排查无边实例与头部集中度 |

**本仓 `aol-db` 四条生成硬约束**（违反会报错或结果错乱）：
1. **无参数绑定**：SQL 内直接拼字面量（单引号包裹并转义内部单引号为 `''`）。不要写 `:name`、`%(name)s`、`?`——它们会被原样发给数据库并报 `DRIVER_ERROR`。
2. **`LIMIT` 写进 SQL**：`--limit` 只是客户端截断（默认 2000，上限 5000，超限只打 `warning: RESULT_TRUNCATED` 且退出码为 0），排序与分页必须在 SQL 内写 `ORDER BY ... LIMIT <n>`。
3. **见到截断就换写法**：出现 `RESULT_TRUNCATED` 时不得把返回行当全集；改用 SQL 内降维聚合，或提高 `--limit`（≤ 5000）重跑并确认无截断，再算占比/总计/Top-N。
4. **逐列唯一别名**：任何 JOIN / 子查询 / CTE 的每个投影列都必须显式写 `AS <唯一别名>`，避免 ClickHouse 改写列名或服务端报 `400 AMBIGUOUS_COLUMNS`。

### Stage 4 · 归因综合与结构化呈现（Synthesis & Reporting）

将多步查询结果还原为本体语义（虚拟实例身份串格式：`<ontology>@<version>:<Class>/<主键列>=<值>`），按问题复杂度输出结构化报告（模板见 `templates/analysis-report.md`，JSON 形态见 `templates/analysis-result.json`）。

**口径来源与缺口**：报告里固定写清哪些口径来自本体（长期规则：`guidance` / `standards` / `facts` / `dimensions` / `timeDimensions`）、哪些是用户指定的**本次临时分析条件**、哪些是临时推断；本次条件只用于本次并在结果里标明，不写回本体或 `guidance`，不称作本体定义的指标值，不混称本体口径。正式报告必须带 `data_as_of`、窗口完整性、关键切片观察单位 `n` 与分母状态；`n < 5` 只写样本较少的观察。缺口按 `agent-ontology-language` 的本体语义结构对照（Stage 1 的语义对齐结果即可用），不按行业或关键词预设；临时推断不得静默写回本体；把缺口交给 `aol` §1.3。用户回复更正或澄清时，沿用本次本体和指标交回 `aol` §1.3.1 判断；用不同口径试算时单列为即席结果，注明与已发布定义的差异并保留执行证据。

**多用图表**：趋势用折线、对比用柱状、占比用条形/饼、分布用直方图；宿主支持图表或可视化组件时优先输出图，否则用 Markdown 表格 + 一句结论。不要只堆数字，也不要为了配图牺牲口径说明。

**提一句试算**：用户在改指标口径（改 `guidance`、`facts`、维度或新增指标）且本体已有绑定时，可以顺带告诉他「编辑器里打开这个指标，点『试算一次』就能先看数字再保存」，不用等整轮分析跑完。只提一次，不展开教学。

**收尾一步：问一次要不要存档（用户同意才做）**。对已发布本体的常规分析（Stage 0 推断/文件模式除外），报告给出后用一句话问：「要把这次的算法和结果存下来吗？下次问同样的问题可以先重跑对比。」用户同意时按平台 REST 把分析存档（`POST /ontologies/:id/analyses`，body 至少含 `title`、`question`、`ontologyVersionNumber`、本次实际使用的 `bindingId`（无则 `null`）、`datasourceName`、`sql[]` 与 `result` 摘要；模板第 6 节），并告知「下次可以重跑对比」。**存档的每条 SQL 要列出明确列名，不用 `SELECT *`**——底表增删列时星号查询会让重跑的列集合漂移，delta 会报列变化，可比性也会下降。用户没同意或平台不可用就跳过，不重复追问。一次分析最多问一次。

**开场一步：先查有没有可对比的存档**。用户的问题带着对比意味（「跟上个月比」「为什么变了」「和上次不一样」「数字对不对」）且平台里有已发布本体时，先 `GET /ontologies/:id/analyses` 看有没有相关存档：

- **有**：选题目最贴的一条，`GET /ontologies/:id/analyses/:aid` 读它的 SQL 与上次结果，向用户说明「上次是按这个口径算的，结果是多少」，然后 `POST /ontologies/:id/analyses/:aid/rerun` 重跑对比。回答结构：先说结论（变没变、哪里变了），再列逐条差异（行数变化、数值变化，抄 rerun 返回的 delta），最后说明这次用的口径与上次一致（同一本体版本 + 同一 SQL）——这正是「同一口径才可比」的价值点。**但要先看返回的 `comparisonComplete` 与 `ontologyVersionChanged`：摘要被截断时，空 delta 只能说「前 20 行摘要未变」，不能说完全一致；当前 head 与存档版本不同时，只能说数据侧按旧 SQL 重跑，不得声称当前口径仍一致。**若用户其实想换口径比，按 §1.3.1 的「改」流程走，不把 rerun 结果冒充新口径的答案。
- **没有相关存档**：按正常流程算，算完按上面的收尾一步建议存档。
- **存档重跑失败**（数据源连不上 / SQL 已失效）：报一个具体原因和一个恢复动作，然后回退到正常流程重算；不把失败说成「没有变化」。

---

## 4. 分析报告结构（自适应裁剪）

完整诊断分析使用 `templates/analysis-report.md` 的五段结构（简单单步分析可将第 2、3 段合并精简，但**核心结论、口径/偏差注记、执行证据链**三项不可省略）：

面向业务用户时，把产物称「业务逻辑图（本体）」，首次出现带括号，之后可简称「业务逻辑图」；不要把「本体」当成用户词汇。

```markdown
# [分析主题] —— 本体驱动数据分析报告
> 本体与绑定：`<ontology>@<version>` · 绑定 `<binding>` · 连接 `<connection>`（`<dbtype>`）

## 1. 核心结论
## 2. 指标切片与标准分档
## 3. 本体路径下钻与归因发现
## 4. 口径、偏差与数据质量注记
## 5. 执行证据链
```

---

## 5. 常见坑速查

1. **把属性名、别名或标签写进 SQL**：`orgName`（属性名）、「生产线」（`aliases`）和「支付」（`labels`）都不能进 SQL——必须先归一到规范术语，再经 `mappings` 反查为物理列名 `org_name`、`line_id`。
2. **上卷时对平均值再求平均**：工位级 `avgCycleSeconds` 必须回到 `cycles` 事实表按工位重新求平均，不能对设备级平均节拍做 `AVG`。
3. **混淆 PayPoint 边与结构包含边**：`production-line` 算产量时，`guidance` 指定走 `hasStationPaypoint` / `hasAssetPaypoint`，不要误走 `containsStations` / `containsAssets`。
4. **不核对适用性就强行给 `judgedBy` 打分**：`attainmentGrade` 需要班次目标产量才能算达成率；按自然月算出的绝对好品数不在适用对象内，必须置 `grade = null` 并解释原因。
5. **为外部库指标或未绑定类硬编 SQL**：`timeDistribution` / `idleMinutes` 声明由 `external-metrics` 提供，`erp` 的 `Material` 类未绑定——遇到这两类情况必须走 Track C 或 V1 诚实报告，绝不猜测表名。
6. **跨库 JOIN 写进单条 SQL**：两端 `datasource.connection` 不同时，先在各连接内 `GROUP BY` 聚合降维，再在上下文做 INNER hash join（键类型不一致时 fail-closed 报告）。

---

## 6. 保密门

`aol-db` / 校验器 / 平台 API 的 stdout、stderr 可能夹带连接解析结果。只用逻辑 `connection` 名称与 `dbtype` 识别数据源；**严禁**向用户展示或写入任何产物的解析后 `host`、IPv4/IPv6、`port`、`database`、`username`、`password`、`token`、`secret`、URL/DSN（含 JDBC/libpq）或等价值。保存命令证据时，只保留精确命令、脱敏后的输出与退出码。
