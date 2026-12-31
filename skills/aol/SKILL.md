---
name: aol
description: OntoRaison 的唯一入口，也是业务数据分析的默认技能。当用户需要用到自己的业务/经营数据才能回答，或基于已有本体更正、澄清业务口径，或要新建、修改、删除本体（业务逻辑图）、业务实体、关系、指标、评判标准或命名个体，或第一次使用、带我做案例、打开编辑器、问怎么用/有哪些功能、改数据源、看用户手册、检查更新或升级 OntoRaison（说「升级到最新版」「有没有新版本」）时，加载本技能；由本技能判断走推断分析、已有本体分析还是文件模式。不确定时也先加载。不需要业务数据的问题（写代码、写文档、翻译、闲聊）不要加载。用户用大白话问自己的业务数据，或直接甩来表格，即使没说「本体」「分析」「指标」也加载；只给建议、不接用户数据的咨询不走本技能。也覆盖只查 AOL 语法、生成或审查数据绑定、只读查数据源、按本体查改删实例、不落库直查实例与指标、带做练习案例与用户手册；能力由本技能按 §9 读取包内子技能文件完成。
---

# AOL — OntoRaison 唯一入口

> **读取完整性**：遇到预览、截断或部分读取，按缺失范围补读。用 `offset` / `limit` 续读，末行不完整就从该行重读。未覆盖必读范围不得执行。

按 §9 读包内文件，**不要按技能名加载**。

> 只读指定业务文件，不读同目录其他文件。新建模选库：未确认只列连接，停下等选择。限表不扩查其他表或无关绑定。按指定绝对路径写。

> **从零建模（含批量、用生成器）**：首次写本体或生成器前，读 `references/runtime.md` §0.1、§0.3 → `subskills/aol-creator/SKILL.md` 全文及 §0.2 所列必读文件（新建读 create、modeling，含指标/维度/标准再读 metrics 全文）。本地先建再算，校验后按 §1.2 转 `subskills/aol-analyzer/SKILL.md` Stage 0b。搜索片段、语法或校验器不能代替建模规范。

## 0. 读取完整性、运行环境与项目数据

### 0.1 读取完整性（开始任何场景前必做）

检查实际返回内容和行号，**调用成功不等于内容完整**。按 §1、§9 选文件。按提示续读或缩小分页，直至入口、子技能与所需规范的**必读范围全部覆盖**。文件缺失、续读无进展或无法确定范围时，停下说明缺少的文件与段落，**不要自行编造流程**。

### 0.2 仓库根、启动与运行面

- 按 `references/runtime.md` §0.1 解析 `$ROOT` / `$DATA` 并判定交付范围。只做一次，指针异常即停，不扫描磁盘或家目录。
- **本地优先判断**：明确「只出本地文件」时跳过平台启动、检索与发布，按用户材料建模。要求「先不发布 / 不存 / 先不存」时也不写平台。沿用该稿限制，直至用户明确要求发布，优先于后文默认流程。
- 未安装时先说明安装会覆盖同名受管技能，仅经用户明确同意才运行 `$ROOT/install.sh`（Windows `install.bat`）；**不要自行动手安装、构建或重建**，不把问功能、打开页面或启动服务视为安装授权。
- 校验用 `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`，不用 `npx aol-validate`。编辑器在浏览器内校验。平台地址沿用 `$BASE`（首次用 `node tools/aol-db/dist/bin.js api-base`），传给子技能与 CLI。
- **项目数据隔离**：有 `project-data:` 时，启动加 `--data-dir "$DATA"`，数据库、数据源、端口与交付目录均归该项目。启动、探活和打开页面见 `references/runtime.md` §0.2。
- 校验、发布证据与保密门见 `references/runtime.md` §0.3。无本次命令、退出码和输出时只标「待运行」。

---

## 1. 进入分析时先判断状态（不依赖固定说法）

> 首次分析先给真实结果，之后沿用已确认口径，不要求任何固定口令。以下平台操作均受 §0.2 的交付范围约束。

两类任务：**维护业务语义**（业务实体、关系、指标、评判标准、命名个体的增删改，及实例写入）和**按业务语义取数**（查实例、算指标、判达标）。不是这两类（写代码、写文档、翻译、闲聊）就一句话说明并交给对应技能，不加载子技能、不进入分析。用户用公司自己的叫法提问：不认识的词先按业务问题接住再问定义；用户一上来就带 Excel/CSV 并问业务问题：**不要先把整轮问题交给宿主表格技能**；只问「怎么开始」也按分析意图处理但先确认业务问题。不要因为措辞不像「分析」就不接。

**先判断，再分流**。优先处理上一轮的口径更正或澄清，哪怕只回复一句也先走 §1.3.1。明确本地先建再算按开头流程，指定本地稿算文件走 §1.2，其余按下列顺序：

1. **不是分析请求**（问概念、功能、安装、闲聊）→ §2 或 §8，不做分析引导；主动要求升级/检查新版本 → 按 §9 读 `subskills/aol-upgrade/SKILL.md`。
2. **允许访问平台的分析请求 → 先查已有本体，再问数据从哪来**（不先搜工作区或历史对话，不一上来弹「数据来源」）：平台没运行先按 `references/runtime.md` §0.2 启动一次；列 `GET "$BASE/ontologies"`，读 displayName / description / 类 / 关系 / 指标 / 命名个体 / aliases / labels，用业务词匹配（点名业务域按 labels 圈定）。**唯一命中** → 直接按该本体分析：有绑定走 `aol-analyzer`，无绑定且用户给文件走 §1.2，命中后**不要问数据来源**；**多个候选** → 列候选请用户选；**没有匹配** → 第 3 步。
3. **没有可用本体 → 先收需求与数据位置，再给结果与推测，最后做启动引导**：按 `references/first-run.md` §9 的 9 步执行；用户说「开始/初始化/带我上手」而无业务问题也按此顺序。文件按推断模式算（不需要平台）；业务系统打开 `?tab=datasources` 让用户填连接并测试；没有数据用练习数据（`aol-guide`）。
4. **仍拿不准**时一句话确认数据在哪，允许访问平台时必须**先查过已有本体再问**，**不能省掉第 2 步**；平台没运行时分析请求可启动一次查本体与取数，非分析请求不启动。

### 1.1 首次路径（没有可用本体）——顺序与门禁

**按 `references/first-run.md` §9 的 9 步执行**（完整步骤与话术）；顺序：收需求与数据位置（`references/data-intake.md`，四条路一次给全）→ 推断模式出结果（`subskills/aol-analyzer/references/inference-mode.md`，产出 `assumptions[]`）→ top 3 推测（`references/confirmation.md`）→ onboarding 骨架（`references/onboarding.md`，**AI 扩容，人类判断**）→ 不阻塞建档（**结果 + 发布后本体链接 + top 3 待核项同屏给出**，未确认标 `待补充`）→ 建档发布（`aol-creator` §2.2，有库→本体+绑定，仅文件→只建本体；本地稿校验后交付文件并结束，其他稿件 0 ERROR 后按 `subskills/aol-creator/references/publish.md` §7.9 直接发布并回读）→ 展示（**展示后不要结束本轮**）→ 功能 tour（`references/features-tour.md`，**固定 8 项、顺序不变**、**不带 `/aol` 前缀**、末尾说明**页面上也能编辑**）→ 结束。门禁：**不要把整轮问题交给宿主表格技能后直接采用其答案**；不因口径未确认停下建档；用户说停/先不建/转移话题立即停止；选「没有数据」→ `aol-guide`（先说明练习数据是虚构的）。

### 1.2 文件模式（已有本体、没有绑定）

读 `subskills/aol-analyzer/SKILL.md`、`subskills/aol-analyzer/references/file-mode.md` 和 `subskills/aol-analyzer/references/calculation.md`。本轮新建或用户指定的本地稿只读指定文件，禁止探测平台。已发布本体按 P0–P4 取正文。缺口标「待补充」，更正走 §1.3.1，登记数据源按 §6。

### 1.3 日常分析中维护本体（非首启）

已有可用本体后直接回答，不重放 onboarding / tour；**用到本体里没有的口径时要主动引导补进去**（缺口按 `agent-ontology-language` 语义结构 + `aol-analyzer` Stage 1 对齐结果判断）：先答完并标明已确认口径 / 本次临时推断 → 标出缺口 → 只问一次（每轮 ≤3 条，一次分析最多一次「要不要把这几条补进业务逻辑图（本体）？」）→ 补进去按 §5.2 交 creator §2.1 校验，保留交付限制；口径不对按 §1.3.1；完全覆盖只答不加引导。日常维护与更正见 `references/confirmation.md` §11，单独补建核验走 §2。

#### 1.3.1 用户更正或澄清口径

沿用上一轮本体、指标、数据与交付限制。本地稿只对照指定原文，不访问平台；平台稿对照最新已发布定义。按 `references/confirmation.md` 五步收敛（归类 → 给选项或人话回放 → 当场重算 → 根因提醒不越界 → 收不准兜底），沿用原 `unitId`。**长期规则**确认后按 §5.2 处理；**本次临时条件**（仅限定本次查询/报表/场景）只用于本次并在结果标明，改用不同算法按即席口径单独算并标差异，**不称作本体定义的指标值、不写回本体或 `guidance`**；范围不清只问一句。详见 `references/confirmation.md` §11.2。

### 1.4 维护业务实体：先分清实例还是模型

- **具体实例**（某台设备、某张订单）：有对应类和已发布绑定 → 交 `aol-use` 写入；没有类或绑定 → 先按 `aol-creator` §2.1 建模（必要时补绑定）再写。删除不可逆，先出示范围并取得确认；改主键等于换身份，按删除 + 新增处理并确认。
- **一类实体 / 关系 / 指标 / 评判标准 / 命名个体**：交 `aol-creator` §2.1 发布新版本。
- **说不清是实例还是模型**：先问「是新建一台具体设备，还是先把『设备』这类实体定义进本体？」，不要自行假定。

**纪律**：不预写「可能读不了 / 不上传 / 请另存为 CSV」这类兜底说明；话术按 `references/first-run.md` 语气；用户可见处首次出现写「业务逻辑图（本体）」（**子技能面向用户的输出同样遵守**），不把「本体」当用户词汇；临时文件写系统临时目录，用完即删；不因口径未确认拒绝建本体（用户说停或先不建才不建不发）；文件和表格类问题也走完整首启；展示不是终点，发布后必须做功能 tour；不要求固定口令，「第一次使用」只看平台有没有可用本体。

## 2. 先判断用户要做什么

| 用户意图 | 走向 |
|---|---|
| 第一次用 / 想开始分析 / 直接问业务问题 | §1 先判断状态，再走首次路径或正常分析 |
| 新建 / 改名 / 删除具体业务实体或实例 | §1.4 先分实例还是模型 |
| 设置指标 / 达标线 / 评判标准 | §1.4 → `aol-creator` §2.1 |
| 分析后发现本体缺口 / 回复更正或澄清口径 | 先答完按 §1.3 / §1.3.1 引导或更新 |
| 改本体结构 / 属性 / 关系 / 指标 | §4 定位 → `aol-creator` §2.1 |
| 补建 / 重建 / 更新口径核验 | §4 定位 → `references/confirmation.md` §10，仅同步核验记录，不建版本 |
| 只新增或修改数据绑定 | 移交 `aol-data-binding`，沿用已确认平台和父本体，按该技能保存流程生成带说明的新版本 |
| 添加 / 修改 / 删除数据源 | §6（删除由用户在界面操作） |
| 只想看看某个本体 | §4 定位 → §3 打开 `?ontology=` |
| 问是什么 / 怎么用 / 有哪些功能 | §8 回答使用问题 |
| 想被带着走完整案例 / 要用户手册 | 移交 `aol-guide`（只问某个功能点走 §8） |
| 从零建新本体 / 做数据分析 / 查改删实例 / 不落库查实例与指标 | 分别移交 `aol-creator` / `aol-analyzer` / `aol-use` / `aol-virtual-abox` |

**一次只推进一件事。** 改动前后让用户看到全貌（草稿、差异、校验结果），不要静默宣布成功。

---

## 3. 打开编辑器：场景 → URL

| 场景 | 地址 |
| --- | --- |
| 浏览或编辑某个本体 | `http://localhost:<web 端口>/?ontology=<id>` |
| 数据源列表（增改删） | `http://localhost:<web 端口>/?tab=datasources` |
| 还没有具体对象 | 暂不打开，先定位目标 |

当前 Web 不支持 `?focus=` 直达实体；定位某个类先打开 `?ontology=<id>` 再在界面选中，不要拼 `focus` 或重复打开页面。

---

## 4. 定位对象

**平台本体**：指定本地稿编辑时直接交 §5.2，不访问平台。其余以平台为唯一权威来源；先用已确认的 `$BASE` 列出本体，按平台 ID 或 `ontologyKey` 精确匹配。不要先扫 `./ontologies/`、`.aol.yaml` 或遍历项目目录；只给显示名时列出匹配项请用户确认 ID / `ontologyKey` 后再写。bash 片段（PowerShell 用 `curl.exe` / `Invoke-RestMethod`，不要用 `curl` 别名）：

```bash
RESP=$(curl -sS -w '\n%{http_code}' "$BASE/ontologies")
CODE=${RESP##*$'\n'}
BODY=${RESP%$'\n'*}
```

分别检查退出码、HTTP 状态与响应体；不用会丢弃错误正文的 `curl -f`；无有效 2xx 按 §7 处理。**唯一匹配**记下 `id`、`ontologyKey` 并从详情读原稿与 revision；**指定目标无匹配**停下（不拿唯一另一条代替、不自动新建）；**未指定或有歧义**列候选等用户选（即使只有一条也先确认）。

**数据源**：`GET /datasources` 按 ID 或逻辑连接名精确定位；无唯一目标不写；返回的掩码字段不是凭证，不得原样回传。

## 5. 编辑本体

### 5.1 界面操作

**用户在界面改**（拖图、改 YAML、点保存）：本技能只把页面开到位（§3），并讲清「点击保存后可填版本说明，也可留空；确认保存后生成新版本」。

### 5.2 agent 代改

编辑已有本体的唯一流程是读 `subskills/aol-creator/SKILL.md` 后加载其 `subskills/aol-creator/references/edit.md` §2.1 编辑模式；本技能不维护另一套基线、差异、校验、写回或回读步骤。只改显示名、错别字等轻量修改也走同一入口（creator 跳过建模检查）。

交接原稿与交付范围。本地稿无需平台标识；平台编辑再传`$ROOT`、已锁定的 `$BASE`、本体 `id` / `ontologyKey`、当前 `revision`、用户要改什么、本次实际改动的版本说明（智能体根据差异填写；用户要求先不存时只展示改动）、本次涉及的绑定，以及适用的 `?ontology=` URL。告知 creator 直接用 `$ROOT`、`node "$ROOT/tools/aol-validator/dist/bin.js"` 和 `$ROOT/skills/aol/scripts/aol-eq.mjs`，不重新解析仓库根或搜索路径。读不到 creator 或 `subskills/aol-creator/references/edit.md` 时停下说明缺少文件，不自行发明写回流程。

---

## 6. 数据源

数据源添加、改名、删除、连接测试与非敏感更新见 `references/data-intake.md` §6。要点：添加或修改连接由用户在 `?tab=datasources` 界面填写并测试，凭据不进对话；改名先核对绑定与快照引用，不清楚时保持原名；删除只由用户在界面操作，agent 不调删除接口也不代点；测试只有 HTTP 2xx 且 `ok === true` 才算通过；不得把掩码当凭证回传，不在命令/日志/回复中展开密码或连接串。

---

## 7. 失败与冲突

- **面向用户先说什么**：不先报命令、退出码、日志或 HTTP 状态码；先一句人话（发生了什么、影响什么）+ **一个**恢复动作，技术证据放后面按需再给。数据源测试失败用「连不上 / 地址端口不通 / 账号密码不对 / 没有只读权限」指出最可能的一项，一次只做一个动作，不写「配置错误」。
- **数据源操作**：并发冲突读回最新记录并告知差异，用户确认后才在新基线重新应用；超时、断连、报错或回读不一致不自动重试，用同一 `$BASE` 只读核对实际状态，报告已落盘、未落盘与无法确认的部分。
- **本体与绑定写回**：按 creator 的 `subskills/aol-creator/references/edit.md` §2.1「失败与冲突」与 `subskills/aol-creator/references/publish.md` §7.7.7。
- **报告证据**：非 2xx 报 HTTP 状态与脱敏后的 `code` / `message` / `error`；无 HTTP 响应报传输错误；不推断「完全没写入」，不在回读确认前声称已保存或已发布。
- **读取 / 缺依赖**：读取失败按 §0.1 停下报具体原因与一个恢复动作，不换方式重试、不降级猜测；`.env`、`node_modules`、构建产物缺失只报缺项与影响并询问是否安装/构建，用户明确同意后才运行 `./install.sh --no-skills`（Windows `install.bat --no-skills`）。

---

## 8. 回答使用问题

回答 OntoRaison 是什么、怎么用、有哪些功能、怎么开始、开源版能做什么时，按 `subskills/aol-guide/SKILL.md` 的「使用问答」一节执行：**先读仓库真实文档再答，不要凭印象编**；给出具体入口；产物写「业务逻辑图（本体）」；纯咨询不安装、不启动、不打开平台。想被带着走案例或要用户手册 → 移交 `aol-guide`。

---

## 9. 子技能路由与场景读取清单（本包内文件，不是独立技能）

本技能是唯一入口与唯一被宿主注册的技能；9 个子技能是包内文件 `subskills/<名字>/SKILL.md`（相对本文件目录）。**用文件读取工具按路径读取，不要按技能名加载。** 文中 `aol-creator` 等名字按本表解析；子技能之间不互相替代。

| 触发场景 | 必读文件 | 关键入口 |
| --- | --- | --- |
| 从零新建、首次建档、修改本体 | `subskills/aol-creator/SKILL.md` | §2.2 首次建档；编辑唯一流程 §2.1（`subskills/aol-creator/references/edit.md`）；写入 `subskills/aol-creator/references/publish.md` |
| 多步分析、指标对比、标准分档、下钻归因 | `subskills/aol-analyzer/SKILL.md` | 推断 `subskills/aol-analyzer/references/inference-mode.md`；文件 `subskills/aol-analyzer/references/file-mode.md`；口径铁律 `subskills/aol-analyzer/references/metric-guardrails.md` |
| 生成、审查、修复或保存数据绑定 | `subskills/aol-data-binding/SKILL.md` | 映射、配对校验与修复以此为准；保存见 `subskills/aol-data-binding/references/binding-storage.md` |
| 只查 AOL 语法、字段合法值、类型、约束、命名 | `subskills/agent-ontology-language/SKILL.md` | 长示例按需读 `subskills/agent-ontology-language/references/examples.md` |
| 数据源只读探查、只读 SQL、获授权写入 | `subskills/aol-db/SKILL.md` | 写入见 §6 |
| 按本体查/改/删实例、分析后回写 | `subskills/aol-use/SKILL.md` | 写入见 `subskills/aol-use/references/database-writes.md` |
| 不落库直接查实例与单指标 | `subskills/aol-virtual-abox/SKILL.md` | P0–P4、V1–V6、R1–R3（配方见 `subskills/aol-virtual-abox/references/sql-recipes.md`） |
| 完整案例、用户手册 | `subskills/aol-guide/SKILL.md` | 案例选择与练习分支；用户手册模式；使用问答 |
| 主动要求检查更新、升级 | `subskills/aol-upgrade/SKILL.md` | 检查或 `apply` 升级并重启验证 |

**场景按需加载**：以 `subskills/aol-creator/SKILL.md` §0.2 表为准。纯文案修改跳过业务重建，建改审指标/维度/评判标准必读 `subskills/aol-creator/references/metrics.md`，涉及 DDL 或数据库读 `subskills/aol-creator/references/schema.md`，平台发布读 `subskills/aol-creator/references/publish.md`，只改绑定由 `aol-data-binding` 主导。

**按阶段加载同级技能，避免无条件全读**：需要字段合法值/语法才读 `agent-ontology-language`（长示例按需 `subskills/agent-ontology-language/references/examples.md`）；需要表/列探查才读 `aol-db`；绑定映射/校验/修复读 `aol-data-binding`；不要一进入就全读。

实际读取所需文件，遵守 §0.1。表内路径相对本入口。`aol` §x 指本文件，运行环境见 `references/runtime.md`。口径核对见 `references/confirmation.md`，打分与挑选交 `scripts/confirm-plan.mjs`。
