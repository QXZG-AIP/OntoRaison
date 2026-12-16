# v0.5 功能开发设计（完整版）

> 面向 v0.5 的五个功能：从现状事实出发给出 API / 编辑器 / 技能三侧的落点、数据形状、验收标准与工序。
> **状态（2026-12 更新）：五个功能已全部实现并通过全量测试**——见下表；本设计保留为背景与验收依据，实施细节以代码为准。
> 英文版：[feature-design-2026-12.en.md](feature-design-2026-12.en.md)。
> 版本总览见 [ROADMAP.md](ROADMAP.md)。

| # | 功能 | 状态 | 主要落点 |
| --- | --- | --- | --- |
| 1 | 文件入库与自动绑定 | ✅ 已实现 | `POST /datasources/import`（`modules/datasource/ingest.ts`）+ `@ontology/shared/csvSqlite`（node-only 子路径导出，web 包不引入 `node:sqlite`）+ `aol-db import <file.csv>`；编辑器数据源页有「从文件导入」入口（`CsvImportDialog`，空态文件卡片可点）；技能出口见 `aol-analyzer/references/file-mode.md` §2.1 |
| 2 | 版本对比（Diff） | ✅ 已实现 | `GET /ontologies/:id/versions/:a/against/:b` + `VersionDiffDialog`（版本历史勾两版对比） |
| 3 | 本体体检 | ✅ 已实现 | 纯前端 `diagnostics/health.ts` + `HealthDialog` + 工具栏「本体体检」按钮，零新端点 |
| 4 | 反向生成 | ✅ 已实现 | `POST /ontologies/generate/draft`（`modules/ontology/reverse.ts` 纯函数 + 真实 schema 读取），草稿过 `validateContent` 0 ERROR；工作区空态有「从数据库生成」入口（`ReverseDraftDialog`：选数据源 → 覆盖预览 → 建草稿，不自动发布） |
| 5 | 分析存档与重跑 | ✅ 已实现 | 新表 `ontology_analyses`（sqlite DDL + mongo schema，契约测试进 `storage.contract.spec.ts`）+ `modules/analysis/`（`POST .../analyses/:id/rerun` 只读重跑并逐单元格比对 delta）；编辑器「分析存档」页签带重跑与 delta 视图（`AnalysisList`）；技能侧 analyzer 开场先查可对比存档（「为什么变了」先 rerun 再答）、收尾征得同意才存档 |

全部落点以本轮实现核对过；验收标准见各功能节，已被对应 `.spec.ts` 覆盖。

**第三轮打磨（同月）**：

- **指标试算**：`MetricDialog` 新增「试算一次」——`packages/shared/src/metricSql.ts` 按虚拟 ABox R3a 语义从本体+绑定生成一条只读聚合（首个已绑定 facts 类为 FROM，`Class.prop` 维度进 GROUP BY），经既有 `POST /datasources/:id/query` 执行，表格预览前 20 行。无绑定时退化为提示而非死按钮；无数值列时回退 `COUNT(*)` 并分别报错。无维度分组的 SUM/COUNT 单值结果渲染成大数字卡片。生成器 6 项单测；analyzer 技能改口径时提一次该按钮。
- **查询审计环**：`modules/datasource/queryLog.ts` 进程内环形日志（容量 200，SQL 截 500 字符，成功记行数/失败记错误码），`GET /datasources/_query_log` 最新优先、可按 `?datasource=<id>` 过滤；`DEVELOPMENT.md` 说的「无应用层鉴权靠网络边界」现在至少可观测。重启即清空是有意为之——需要持久审计行的部署应在网关层落盘。4 项单测。
- **失败不再静默**：重跑失败、删除存档失败各自有 toast（此前 `onError` 只是清状态，`rerun_failed` 文案定义了没人用）；版本对比加载失败从死胡同 toast 改为「重试 + 关闭」双按钮。
- **分析列表 5s 轮询**：智能体从对话里存档后，编辑器「分析存档」页签最多 5 秒内出现新条目（照抄本体列表的轮询模式）。
- **体检绑定源修正**：`HealthDialog` 之前自拼 `bindings[0].content`，与编辑器实际展示的 `activeBindingContent`（可能是未保存草稿）不一致 → 统一改用后者。
- **存档 result 上限**：调用方自带 `result` 现在过 `normalizeAnalysisResult` 收口（每语句 sample ≤ 20 行、列 ≤ 100、语句数 ≤ 归档数），防 `result_json` 被撑爆。
- **删除展示中的存档**会同步收起重跑面板；aol-guide 用户手册顺带一句话提及版本对比/体检/试算。

每个功能都按同样结构写：**现状与缺口 → 设计目标（不做什么） → 数据与接口 → 三侧落点 → 验收 → 风险**。所有落点都以本轮核对过的代码事实为锚（存储端口、共享类型、校验器 API、编辑器模型函数），实施时以 `git checkout` 的版本为准复核一遍。

阅读顺序建议：先「总原则」，再按功能序号读。功能 1 是五个里唯一需要**新存储表**的，其余都是读侧增量或复用既有结构。

---

## 总原则

1. **不新增大概念**。五个功能都不引入新的一等公民：分析存档案挂在 ontology + version 下（和 confirmations、bindings 一样是子资源），文件入库复用 datasource 与 binding 现有形状，反向生成产出标准 `.aol.yaml` + `.aol.binding.yaml`。语义仍以 `agent-ontology-language` 为唯一事实来源。
2. **不变更既有契约**。新增端点挂在既有 router 段下（`/ontologies/:id/...`、`/datasources/...`），错误体沿用各模块的 `{ code, message }` 或 `{ code, message, hint }` 形状。任何破坏性变更都不做。
3. **开源默认只读 + 本地默认**。文件入库产出的数据源是 SQLite 只读文件（沿用 `apps/api/src/modules/datasource/sqlite.ts` 的路径约束：必须落在 `SQLITE_DATASOURCE_ROOT` 内、拒绝平台库自身）。分析存档不执行任何 SQL，只存文本。
4. **编辑器与技能各取所需**。面向业务用户的流程由 `skills/aol/` 负责（语气、确认节奏、隐私口径见 `aol` §1/§7）；平台侧只提供可靠的数据读写，不替用户做业务判断。技能改措辞前先 grep `scripts/install.test.mjs` 的守卫断言。
5. **测试跟着现有分层**：API 侧 `*.spec.ts`（vitest，api config），模型逻辑走 `apps/web/src/components/Ontology/*.spec.ts`，技能/安装走 `node --test`。任何新功能必须至少有一条「行为」断言，不只是快照。

---

## 功能 1 · 文件入库与自动绑定（Excel/CSV → 长期数据源）

### 1.1 现状与缺口

- 只有文件的用户：`aol` §1.2 文件模式把结果算出来，本体能存，但**永远没有绑定**。用户下次问数又回到临时脚本（`skills/aol/references/first-run.md` 的顺序）。
- 平台侧：`readDatasourceSchema` / `listTables` / `listDatabaseSchema` 已经能探查任一书据类型的库；SQLite 只读数据源已经在用（练习案例就是 `node:sqlite` 生成，`examples/practice-database.mjs`）。
- 编辑器侧：类绑定已有一整套从真实库结构出发的工具——`generateOntologyBinding`、`suggestMappings`、`mergeClassBindingFromTable`（`apps/web/src/components/Ontology/binding/model.ts`），以及 `DatabaseSchemaTable` 形状。
- **缺口不在能力，在入口**：没有「把一份文件变成平台数据源」的路径，也没有「用这份新数据源自动填绑定映射」的编排。

### 1.2 目标

- 用户（或技能）确认口径后，一条路径把 Excel/CSV 转成平台 SQLite 数据源，并对已确认的本体生成绑定草稿，用户过目一次再发布。
- 转换在 API 进程内完成，不依赖 `sqlite3` CLI、不启动外部服务；默认只读打开。
- 文件不进对话上下文。技能侧仍遵守既有纪律：不把整表读给模型。

非目标：不做流式大数据导入；不做 ODBC 类连接；不替代用户手动登记数据库。

### 1.3 数据与接口

新增 `apps/api/src/modules/datasource/ingest.ts` + 端点，都在 datasource router 下：

| 端点 | 用途 | 关键约束 |
| --- | --- | --- |
| `POST /datasources/import` | 上传 Excel/CSV → 生成 SQLite 文件 + 登记数据源 + 返回登记结果与文件名 | `express.raw` 或自定义 body parser（当前只有 `express.json({limit:'4mb'})`，见 `apps/api/src/index.ts`）；文件上限对齐 `ONTOLOGY_IMPORT_MAX_BYTES` 一类显式常量；写盘必须是**临时文件再 rename**（照 `examples/practice-database.mjs` 的 `fs.renameSync` 做法，避免半成品文件） |
| `POST /ontologies/:id/bindings/from-datasource` | 以一个已登记数据源 + 本体内容，产出绑定草稿（调用既有 `inspectBindingForOntology` 做校验） | 只生成，不落库；返回 `{ binding: { content }, validation }` |
| `GET /datasources/:id/schema` | 复用现有 | — |

**存储不变**：产物走现有 `datasources` 表（`dbtype: 'sqlite'`，`connection.database` 为文件名）。`openSqliteDb` 的 `data/datasources` 约束由 `resolveSqliteDatasourcePath` 兜住，不需要新目录。

**Excel 解析**：`apps/web` 已用 `fflate`（`transfer.ts`），但解析 xlsx 不在依赖里。仓库不加新依赖的情况下，技能侧只需要 CSV（.xlsx 让用户在 Excel 里另存为 CSV——这条已写在 `data-intake.md`）。若坚持 .xlsx，最省的做法是引入 `fflate`（已有）+ 自解 `xl/worksheets/sheet1.xml`，约 60 行，且不进 API 依赖树；作为 v0.5 可选项，不做默认。

**CLI 入口**：`tools/aol-db` 加 `import <file>`，与 `aol-db connections` 闭环（技能一直用 CLI 而非裸 HTTP）。解析函数从 API 复用：把核心逻辑放 `packages/shared` 的纯函数（读 CSV → 建表 SQL），API 与 CLI 都 import。参考已有 `sqlReadonly.ts` 的共享做法。

### 1.4 三侧落点

| 侧 | 落点 | 内容 |
| --- | --- | --- |
| API | `modules/datasource/` 新 `ingest.ts` + `handlers.ts` 增补 + `routes.ts` 两行 | 上传/登记；错误沿用 `DatasourceError` + `classifyConnectionFailure` |
| 共享 | `packages/shared/src/csvSqlite.ts`（新） | 纯函数：CSV 推断列类型 → `CREATE TABLE` + 插入；行数上限；UTF-8/GBK 提示由调用方负责 |
| Web | `components/Datasources/` 增「从文件导入」卡片（与空态三个选项同一视觉语言） | 上传 → 预览表名/列/行数 → 确认登记 |
| Web | `components/Ontology/binding/` 复用既有 `generateOntologyBinding` 家族 | 「用新数据源生成绑定」按钮 |
| 技能 | `aol` §1.2 增出口 + `references/data-intake.md` 补文件入库话术 | 用户说「以后都按这个来」时触发；先给用户看表的预览 |

### 1.5 验收

1. `POST /datasources/import` 收一个 CSV，返回 201 + 数据源；`aol-db query "select count(*) from t" --connection <name>` 行数与文件一致。
2. 该数据源在 `data/datasources/` 之外不可达；平台库自身仍然被拒（`resolveSqliteDatasourcePath` 不回归）。
3. CLI `aol-db import` 与 API 得到同一份登记（同一 CSV，两次运行的 schema/类型一致）。
4. 上传空文件、只有表头、列全数字混文本三类边界各有明确错误码，不产生孤儿数据源。

---

## 功能 2 · 版本对比（Version Diff）

### 2.1 现状与缺口

- `GET /ontologies/:id/versions` 列版本，`GET /ontologies/:id/versions/:n` 取内容；`VersionHistory.tsx` 能切换查看（只读）+ 显示说明。
- 编辑器内已有**归一化 + DiffEditor** 的现成实现：`OntologyConflictDialog.tsx` 把两端 `formatOntologyYaml` / `formatBindingYaml` 后交给 monaco `DiffEditor`。
- 缺口：用户可以看单版本，但不能**选两个版本对比**；README/CHANGELOG 宣称的「改了什么一目了然」目前依赖用户自己粘文件比对。

### 2.2 目标

- 版本历史里勾选两个版本 → 打开 diff（本体 / 绑定快照两个 tab，格式沿用冲突对话框）。
- diff 是**读**能力：`GET /ontologies/:id/versions/:a/against/:b`（或 query 参数 `?against=`）返回两端归一化文本，前端渲染。服务端只做归一化 + 组装，不做行级算法——文本 diff 交给 monaco。
- 附带一个「本次改了什么」的**语义摘要**（类/属性/指标增删改计数），这层用 `apps/web/src/components/Ontology/model.ts` 的 `parseOntology` 本地算，服务端不必参与。

非目标：不做三方合并、不做可视化图谱 diff（v0.5 之后再看）。

### 2.3 数据与接口

`GET /ontologies/:id/versions/:versionNumber/against/:againstNumber`

```jsonc
{
  "version": { "versionNumber": 4, "changeDescription": "...", "createdAt": "..." },
  "against": { "versionNumber": 3, "changeDescription": "...", "createdAt": "..." },
  "ontology": { "version": "<归一化 yaml>", "against": "<归一化 yaml>" },
  "binding":  { "version": "<归一化 yaml|null>", "against": "<归一化 yaml|null>" }
}
```

实现直接复用 `versionService.ts` 的 `toDetail` 与前端同款 `formatOntologyYaml`/`formatBindingYaml`（这两个函数在 web 侧、纯 `yaml` 包；服务端放一份等价 normalize，用 `js-yaml` ——理由：不把 web 的 model.ts 拖进 API，且 `js-yaml` 已是 API 依赖）。归一化语义 = 「格式化差异不算改动」，与冲突对话框行为一致。

### 2.4 三侧落点

| 侧 | 落点 | 内容 |
| --- | --- | --- |
| API | `versionService.ts` 加 `getVersionAgainst(ontologyId, a, b)`；`documentHandlers.ts` 加 handler；`routes.ts` 加一行 | 错误沿用 `{ code, message }` |
| Web | `VersionHistory.tsx` 增 checkbox 列 + 「对比」按钮；新 `VersionDiffDialog.tsx`（薄，直接抄 `OntologyConflictDialog` 的 DiffEditor 结构） | 双语 locale 键成对加 |
| 技能 | `aol-creator` §2.1 编辑模式第 5 步「展示差异」可引用平台对比链接；`aol` §5 加一句「版本记录里可以对比任意两个版本」 | 不改既有话术断言 |

### 2.5 验收

1. `against` 端点对两个真实版本返回两端 yaml；仅格式化不同的两端归一化后相等（`ontology.version === ontology.against`）。
2. 前端勾 v2/v4 打开对话框，monaco 高亮真实差异；切换 tab 显示绑定快照差异。
3. 请求不存在的版本 → 404 + `{ code: 'NOT_FOUND' }`（沿用现约定）。

---

## 功能 3 · 本体体检（Health Check）

### 3.1 现状与缺口

- 校验器 42 条规则在**写时**报错（保存门禁），但**没有聚合体检视图**：用户想知道「我这本体离可用还差什么」，现在得逐条看诊断面板。
- 平台侧已有三块可聚合的事实：绑定（`bindings`）、口径确认（`confirmations` + `summary`）、本体统计（`stats` / `parseOntology`）。
- 缺口：把「结构合法」之外的质量问题（没绑定、没标准的指标、待确认口径、孤儿类）汇成一张可执行清单。

### 3.2 目标

一次点击，输出**分域清单 + 总分（0–100）**，每项可跳转定位（复用 `diagnostics/locate.ts` 的导航能力）。

| 域 | 检查项 | 定位 |
| --- | --- | --- |
| 绑定覆盖 | 非 external 类没有 `classBindings` 条目；有关系但无 `relationshipBindings` | 类详情 Binding tab |
| 指标完整 | 有 `metrics` 但无 `judgedBy`；`derivedFrom` 指向不存在 | 指标 tab |
| 口径确认 | `summary.pending > 0`（沿用既有 worth 分母口径，不改语义） | 确认徽章 |
| 命名/孤儿 | 校验器 warnings 中与命名、孤儿节点相关的规则（R6/R11–R13/R18–R22 家族） | 诊断列表 |
| 版本状态 | `appliedVersionNumber` 与 head 不一致 | 版本瑞士奶酪 |

计算全部在**前端**本地完成（`runOntologyDiagnostics` 已在浏览器跑完整校验；绑定覆盖用 `parseBinding` + `parseOntology` 本地判断）。这样零 API 成本，也不给开源 API 加鉴权面。

非目标：不做自动修复；不做质量趋势图；不把 warning 升级成 error 门禁。

### 3.3 数据与接口

不新增端点。`GET /ontologies/:id/bindings`（已有）+ `GET /ontologies/:id/confirmations`（已有）+ 草稿内容即可算出全部输入。若用户想体检**历史版本**而非当前草稿，那属于读历史版本内容（已有端点）后本地算。

### 3.4 三侧落点

| 侧 | 落点 | 内容 |
| --- | --- | --- |
| Web | 新 `components/Ontology/diagnostics/health.ts`（纯函数，输入 draft + bindings + confirmations → `HealthReport`）+ 对应 `.spec.ts` | 函数式、可单测；评分权重写成显式常量 |
| Web | 顶栏加「体检」按钮 → `HealthDialog.tsx` 列表 + 每条跳转 | 复用 `DiagnosticList` 的跳转模式与 `uniqueIssues` |
| 技能 | `aol` §5 或 `features-tour.md` 加一句「可以先体检看看缺什么」 | 不新增固定示例项（8 项 tour 有守卫断言不能动） |

### 3.5 验收

1. 对安全线 fixture（一个有绑定、无标准、pending>0 的本体）返回 4 类问题各至少一条 + 总分在合理区间。
2. 完美本体（绑定齐全、口径全 confirmed、0 warning）得满分且列表为空。
3. 点任一条跳转到对应面板/tab；纯函数测试覆盖「未绑定类」「孤儿关系绑定」两条核心判断。

---

## 功能 4 · 反向生成（读库 → AOL 草稿）

### 4.1 现状与缺口

- `docs/property-auto-import-plan.html` 已把「从数据表同步属性」的完整方案写完：类表匹配优先级（已绑定优先 → 归一化同名唯一 → 人工选择）、类型转换表、合并策略（先预览、不覆盖）。
- `DEVELOPMENT.md` 的 P0 范围把 `P1 读库 introspect → AOL YAML` 标成未完成。
- 现成零件：`listDatabaseSchema`（全 schema + 主键）、`readDatasourceTables/Views/Columns`、`suggestMappings`、`generateOntologyBinding`、`createEmptyOntologyYaml` + `deriveOntologyModuleName`（`modules/ontology/validate.ts`）。

### 4.2 目标

一个**服务端草稿端点**：给定数据源名，产出「一份 AOL 本体骨架 + 一份绑定」的**候选内容**（都不落库），交用户/智能体过目后按既有发布流程保存。

匹配策略（与已写方案一致，落到代码）：
1. 类名 ↔ 表名：忽略大小写/下划线/空格后唯一匹配（`normalizeIdentifier` 已有同名语义在 binding/model.ts）。
2. 属性 ↔ 列：同名/下划线不敏感匹配（`suggestMappings` 含中文归一化、类型族校验，直接用）。
3. 多候选或零候选：进 `ambiguous[]` / `unmatched[]` 清单，由调用方（编辑器或技能）驱动人工选择，**不猜**。
4. 类型映射：按方案表格（text/number/boolean/time 家族，见 `packages/shared/src/constants/binding.ts` 的 `bindingTypeFamily`），未知类型 → `string` + 标注「需复核」。

产出物严格遵守 `aol-creator` 的记忆隔离与 `# TODO` 纪律：反向生成是「素材」，不是本体。所以草稿里的类名/属性名全带推断痕迹，`description` 留空或写「由表 X 反向生成，待确认」。

### 4.3 数据与接口

`POST /ontologies/generate/draft`

```jsonc
// request
{ "datasource": "<registered name>", "schema": "可选 namespace", "includeTables": ["可选白名单"], "ontologyName": "可选 displayName" }
// response
{
  "ontology":  { "content": "<AOL yaml 草稿>", "suggestedName": "..." },
  "binding":   { "content": "<binding yaml 草稿|null>", "datasourceAlias": "..." },
  "coverage":  { "tables": 30, "matched": 12, "unmatchedTables": [...], "ambiguousClasses": [...] },
  "warnings":  ["..."]
}
```

不落库、不发布。若调用方想保存，走既有 `POST /ontologies` + `POST /ontologies/:id/bindings`。

安全边界：只读，且只走 `loadDatasourceConfigByName`（按名解析，不接收任意连接串）；沿用 `checkReadonlySql` 之外的元数据读取路径。

### 4.4 三侧落点

| 侧 | 落点 | 内容 |
| --- | --- | --- |
| API | 新 `modules/ontology/reverse.ts`（纯生成 + schema 读取） + handler + 路由 | 生成函数写成纯函数 `buildDraft(schema, opts) → {ontologyYaml, bindingYaml, coverage}`，便于单测 |
| Web | 工作区空态第四个入口「从数据库生成」→ 走向导（沿用 `CaseGuideDialog` 的三步式：说明 → 预览 → 确认） | 预览用编辑器已有绑定/本体预览组件 |
| 技能 | `aol-creator` Stage 2 增一条：有已登记数据源时，主动问「要不要先从库反推一份草稿，再在草稿上改」；§5 Stage 3 草稿可来源于此 | 不改五段流程的确认门 |

### 4.5 验收

1. 对练习库 `ecom-channel-review` 的 30 张表 fixture：反推出 >10 个类、每类至少 3 个属性映射、0 条类型族冲突（`isTypeMismatch` 全 false）。
2. 输出草稿过 `node tools/aol-validator/dist/bin.js draft.aol.yaml` 为 0 ERROR（结构必须合法，语义可留 TODO）。
3. 绑定草稿过 `validatePairContent`（配对校验）0 ERROR——两条 gate 与人工流程同标准。
4. `unmatchedTables` 精确列出未映射表名。

---

## 功能 5 · 分析存档与重跑（Analysis Archive）

### 5.1 现状与缺口

- 分析结果只有 `templates/analysis-report.md` / `analysis-result.json`，存在聊天里，散掉就没了。
- 平台侧**完全没有分析记录**这个概念。这让「这个问题上次算出来是多少」无据可查，也让商业版叙事的「版本管理」缺一个落点。
- 分析是幂等的读操作：固定本体版本 + 绑定 + SQL = 固定结果。所以存档 = 把输入完整冻结，重跑 = 用存档的输入再执行一次。

### 5.2 目标

- 一个 ontology 下的**子资源** `analyses`（与 bindings/confirmations 平级）：`{ id, title, question, ontologyVersionNumber, bindingId, sql[], result{ summary, tables }, createdAt }`。
- 存的是**输入 + 结果摘要**，不是大结果集；SQL 逐条存原文（这是可复现的关键）。
- 重跑：只读执行存档的 SQL（复用 `checkReadonlySql` + `executeDatasourceQuery`），返回**新结果 + 与存档的差异**（逐行对比 summary 数字）。

非目标：不做调度、不做图表、不做跨本体检索。不做结果集全文存储（避免把 API 变成数据湖）。

### 5.3 数据与接口（本功能唯一新增存储）

新表 ontology_analyses（sqlite + mongo 双实现，契约测试进 `storage.contract.spec.ts`——该文件明确「双驱动必须无差别满足」）：

```
ontology_analyses(id, ontology_id, title, question, ontology_version_number,
                  binding_id, sql_json, result_json, created_by, created_at)
```

`Repos`：`AnalysisRepo`（list / findById / insert / softRemove），照 `ConfirmationRepo` 的形状写（同样有 unitId 式幂等设计，`insert` 前查 `(ontologyId, title)` 重复可选）。Storage 端口加字段；sqlite schema 加 DDL；mongo 加 schema。

端点：

| 端点 | 用途 |
| --- | --- |
| `GET /ontologies/:id/analyses` | 列表（不含 sql 全文，便宜） |
| `POST /ontologies/:id/analyses` | 存档（body：title/question/versionNumber/bindingId/sql[]/result） |
| `GET /ontologies/:id/analyses/:aid` | 详情（含 SQL） |
| `POST /ontologies/:id/analyses/:aid/rerun` | 重跑：执行存档 SQL → 对比 → 返回 `{ current, previous, delta }` |
| `DELETE /ontologies/:id/analyses/:aid` | 软删 |

重跑走 datasource 模块而非直接在 analyses 模块读库：`loadDatasourceConfigByIdStrict` + `executeQuery`（已在 `datasource/service.ts`）。**重跑结果不自动覆盖存档**：返回 delta 由用户决定是否「更新基线」。

### 5.4 三侧落点

| 侧 | 落点 | 内容 |
| --- | --- | --- |
| API | 新 `modules/analysis/`（service + handlers + types + index） | 复用 `datasource` 的只读执行；错误体 `{ code, message }` |
| 共享 | `packages/shared/src/types/analysis.ts` + constants | `ANALYSIS_MAX_SQL=20`、单条 SQL 长度上限 |
| Web | 新路由页 `?tab=analyses`（沿用 `OntologyPageTab` 的扩展方式）+ 列表/详情/重跑组件 | 列表显示「上次跑的时间与结论变化」 |
| 技能 | `aol-analyzer` 分析流程末尾一步：问「要不要把这次的算法和结果存下来，下次好对比」；存档后给链接 | 语气按 §7：先结论、不主动贴命令 |

### 5.5 验收

1. 契约测试：`storage.contract.spec.ts` 对 sqlite 与（可选 URI）mongo 双跑 analyses 的增查删，与既有 repo 同风格。
2. 重跑 fixture：同一 SQL 两次跑出相同数字 → delta 全零；改一列别名导致数字变化 → delta 报出该指标。
3. 写操作全部走 `checkReadonlySql` 前置（存档 SQL 含 `UPDATE` 时 rerun 直接 400 READ_ONLY_VIOLATION）。
4. 存档不越权：只能存自己本体的 analysis（`ontologyId` 不匹配 → 404）。

---

## 交付顺序与工序

```
第 1 步：功能 2（版本 diff）——最小、纯读侧，先行验证「组件复用 + locale + 路由」的节奏
第 2 步：功能 3（本体体检）——纯前端，给 v0.5 一个可见的「质量」能力
第 3 步：功能 1（文件入库）——第一个新端点 + 依赖共享纯函数，随后立刻做 CLI
第 4 步：功能 4（反向生成）——与 3 共用 schema 探查经验；方案文档已就绪
第 5 步：功能 5（分析存档）——唯一动存储的，放最后；mvp 可只做 sqlite + 契约测试
```

每步的收口都一样：代码 + 对应 `.spec.ts`（至少一条行为断言）+ CHANGELOG.md 与 CHANGELOG.zh-CN.md 同步 + 若触及 `skills/aol/` 先跑 `node scripts/install.test.mjs`。

### 与商业版边界

五个功能全部落在开源默认能力内，不引入用户体系、不做在线共享、不做检索。商业版差异点（共享、检索、企业存储）由私有部署在 API 之上的服务层实现，本路线图不预留接口。