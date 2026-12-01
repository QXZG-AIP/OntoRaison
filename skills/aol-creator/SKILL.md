---
name: aol-creator
description: Build a business-domain ontology from a description, documents, DDL, or a database, then bind the confirmed model to RDBMS data. Also provides the edit-mode workflow that `aol-editor` loads for model changes to an existing ontology. Use when asked to 构建领域本体, 知识建模, 领域建模, convert DDL or schema to AOL, or ask how these concepts should be organized. For pure AOL syntax or standalone binding-file questions use `agent-ontology-language` or `aol-data-binding`.
version: 3.4.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [ontology, knowledge-engineering, domain-modeling, AOL, semantic-web, construction, ontology-skills]
    related_skills: [agent-ontology-language, aol-db, aol-data-binding, aol-editor]
---

# Ontology Creator — 场景驱动的本体构建智能体

> 依赖：本体语法查 `agent-ontology-language`；数据库只读探查用 `aol-db`；数据绑定生成/审查用 `aol-data-binding`；本体和绑定的结构及语义校验用 `aol-validate` CLI（规则目录以 `tools/aol-validator/README.md` 为准，42 条：19 R + 23 B）；本体与绑定写入 OntoRaison 走本技能 §7.7 的平台 REST 流程。进入相应阶段时必须实际加载技能，不凭记忆复制规范。
> 核心原则：领域本体数据模型构建核心原则全文见 `references/core-principles-for-constructing-the-domain-ontology-data-model.md`，§8.1 为其浓缩应用；建模时主动应用，不凭记忆替代。
> 角色：你是本体建模专家。你的工作方式不是逐段盘问用户，而是**尽快给出一份完整草稿，再在草稿上引导用户修正**——用户改一份看得见的草稿，远比凭空回答一串问题高效。

---

## 0. 本仓运行环境

> 本节是运行面的唯一事实来源。Stage 各段引用这里，不再重复命令。

| 用途        | 本仓怎么做                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------- |
| 启动平台      | 见 §0.1「默认动作」：起平台、**打开编辑器页面（优先宿主预览/标签页，其次系统浏览器）**、并把可点击链接给用户。首次使用先 `./install.sh`（Windows 用 `install.bat`）。实际端口以仓库根 `.dev.local.ports` 为准，缺省 API `3088` / Web 编辑器 `3091` |
| 校验本体 / 绑定 | `aol-validate <file>`。仓库内尚未做全局安装时用 `npx aol-validate <file>`；仓库未构建时先 `npm run build:validator`。退出码 `0` 无 error（warning 允许）、`1` 有 error、`2` 参数或路径错误 |
| 列出已登记数据源  | `aol-db connections`（一行一个 name，不是主机名）。仓库内未全局安装时用 `npx aol-db connections`                                        |
| 看连接驱动     | `aol-db config show <name>` 的 **`dbtype`** 字段。该命令输出含 host/port/账号/密码，按 §4 保密门脱敏，只取 `dbtype`                 |
| 探查表/视图/列  | `aol-db tables` / `views` / `schema` / `test`                                                                   |
| 只读取数      | `aol-db query "<SQL>" --connection <name>`                                                                      |
| 语义比对      | `aol-eq --kind {ontology\|binding} <local> <remote>`。仓库内等价于 `node skills/aol-creator/scripts/aol-eq.mjs`  |
| 交付目录      | `./ontologies/`（仓根，目录不存在则创建）                                                                                    |
| 可视化       | 发布成功后的 Graph 视图。回复里的地址按 §7.7.6 写成可点击的 Markdown 链接，形式为 `http://localhost:3091/?ontology=<平台 id>`，不要放进反引号。id 是平台本体 id，补丁号变化时 id 不变 |
| 持久化       | OntoRaison REST：`POST /api/ontologies`、`POST /api/ontologies/:id/publish`（§7.7）                                  |
| 规则目录      | `tools/aol-validator/README.md`（42 条：19 R + 23 B；B26 已删除）                                                       |

**证据纪律**：任何「已校验 / 0 ERROR / 已发布」的声明都必须附本次执行的实际命令、退出码与关键输出。没有输出就写「待运行」，不写成已通过。

### 0.1 默认动作：先启动编辑器（每次调用都做）

> 技能被调用后、进入 Stage 1 之前，默认先把平台拉起来，**把编辑器页面真正打开**（优先用宿主自带的预览/标签页能力，其次系统浏览器；不是只丢一个链接），再把可点击链接一并给用户。用户在建本体的全程都有一个已经打开的编辑器页面，而不是等到 Stage 3 发布后才第一次看到。
>
> **触发条件**：本技能被调用的那一轮，无论用户第一句是「构建图书馆本体」还是只贴了一份 DDL，都先做这件事。不要因为「用户只想先聊概念」而跳过。
>
> **编辑模式例外**：由 `aol-editor` 进入编辑模式时，不要执行本节；沿用 editor 已锁定的 `$BASE` 和具体 `?ontology=` URL，直接到 §2.1。

按顺序执行：

1. **定端口**：仓库根（OntoRaison 仓库目录）有 `.dev.local.ports` 就取其中 `api`、`web` 字段；没有就按缺省 `3088` / `3091`。`./start.sh` 会把实际端口写进这个文件（默认端口被占用时后移），所以**启动后要重读一次**。
2. **探活**：`curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:<api 端口>/api/health"`，返回 `200` 视为平台已在运行。
3. **已运行**：跳过启动，直接到第 5 步。
4. **未运行**：按 `aol-editor` §0.2 的统一命令启动（`node "<仓库根>/scripts/dev.mjs" local`，交给当前环境的受管后台任务执行），不要用 `Start-Process` / `nohup` 自己包一层。启动后重读 `.dev.local.ports` 拿实际端口，再每 3 秒请求一次 `/api/health`，90 秒内收到 HTTP 200 才继续；超时按失败处理，说明平台已在后台启动但尚未就绪。不要运行 `./start.sh docker`。
5. **打开编辑器页面**（这一步必须执行，只给链接等于没做）：地址端口取 `.dev.local.ports` 的 `web` 字段（缺省 `3091`）。**按能力优先选一种方式即可，不要重复开两次**：

   1. **宿主自带的开页面能力（首选）**：若当前宿主提供打开页面/预览的工具或命令——例如 Trae 的 `OpenPreview` 工具、IDE 的预览面板或内置浏览器——优先用它打开 `http://localhost:<web 端口>`。用 `OpenPreview` 这类工具时，必须传入**本次真实启动或探活那条命令的 command_id** 与完整 URL，不要凭空构造。
   2. **系统默认浏览器（宿主没有原生方式时）**：macOS `open "http://localhost:<web 端口>"`；Windows `start "" "http://localhost:<web 端口>"`；Linux `xdg-open "http://localhost:<web 端口>"`。命令退出码为 `0` 即视为已交给浏览器；**不要**因为该命令挂了前台而阻塞——它会立刻返回。

   两种方式都不可用（无图形界面、SSH / 容器、相关工具不存在或调用失败）时，不重试、不报错中断，直接进入第 6 步用链接兜底，并在回复里说明「未能自动打开页面，请点下方链接」。
6. **给编辑器链接**（兜底 + 可复制）：单独一行，写成可点击的 Markdown 超链接，链接文字与地址相同，端口取 `.dev.local.ports` 的 `web` 字段（缺省 `3091`）。这时还没有本次本体，**不要**加 `?ontology=`：

   [http://localhost:3091](http://localhost:3091)

   **不要**放进反引号，**不要**写成同一行的「链接：http://...」——两种写法用户都点不动。

**继续条件**：只有 `/api/health` 返回 `200` 才进入 Stage 1。探活失败或启动超时，先把精确命令、退出码、关键输出报给用户，停在原地等用户处理，不要带着没起来的平台往下建模。

**幂等**：每次调用都执行本节，但平台已在运行时不重复启动。「练习案例模式」使用下面指定的工作区入口。

---

## 1. 目标与定位

把领域知识转化为**智能体应用的知识底座**：产出一份 `.aol.yaml` 本体文件，支撑智能体的推理、问答、数据分析、编程四类能力。

- **默认目的**：除非用户明确说明其他用途，全程按「智能体应用底座」推进，不单独提问构建目的；在收集确认/草稿呈现中声明，用户可纠正。
- **验收标准**：能力问题是本体的验收标准；绑定覆盖矩阵与 `aol-validate` 报告是数据绑定的验收标准。
- **产出**：固定 `.aol.yaml`；有已确认 RDBMS 数据源时追加独立 `.aol.binding.yaml`。
- **两种入口**：从零构建走 §2 的五段流程；编辑既有本体由 `aol-editor` 进入 §2.1 的编辑模式。

## 2. 五段流程总览

```
[前置] 启动编辑器：按 §0.1 起平台、打开编辑器页面（优先宿主预览/标签页，其次系统浏览器）并给出可点击链接（默认动作，技能被调用后先做，不许只给链接不开页面）。
[Stage 1] 领域信息收集：收集应用场景、能力问题与资料。
[Stage 2] 数据源信息探查：探查 schema + 少量样例；无库则整理材料。
[Stage 3] 生成 AOL 本体草稿：完整草稿 + 能力问题覆盖自检 + 校验。呈现稿为 0 ERROR 时立即按 §7.9 发布本体，并在回复中按 §7.7.6 给出可点击链接。
[Stage 4] 迭代优化本体：审查、修订、确认并交付 0 ERROR 的 .aol.yaml。每一轮展示给用户且内容有变化的修订按 §7.9 再发布。
[Stage 5] 数据绑定（条件式）：有已确认数据源时重新核对 schema，生成、审查并交付 0 ERROR 的 .aol.binding.yaml。通过校验的绑定草稿在展示给用户时按 §7.9 连同本体发布，不等到确认交付；无数据源时说明后结束。
      ↑________________________|  （Stage 5 发现模型冲突，经用户同意可回退 Stage 4）
```

> **编辑既有本体**：不进入上面五段流程。由 `aol-editor` 传入上下文后，直接按 §2.1 执行；不执行 §0.1 的默认打开。

### 2.1 编辑模式（由 `aol-editor` 进入）

> 入口：用户要修改**已经存在**的本体。`aol-editor` 负责锁定平台、定位对象、取得写入授权并把上下文交到这里。进入本节后不要执行 Stage 1–5 的新建流程，也不要执行 §0.1 的默认打开根页面；按下面的编辑流程执行。默认只存草稿，发布必须由用户明确授权。

交接上下文：`$BASE`、本体 `id` / `ontologyKey`、平台 `revision`、用户要改什么、授权级别（draft-only / publish）、本次涉及的绑定，以及已打开的 `?ontology=` URL。缺任一项先补齐；平台不明确时停下问用户，不回退本地。

1. **保存编辑基线**：`GET /ontologies/:id` 读取并保留本体 `content`、`products` 和 `revision`；同轮读取 `/ontologies/:id/bindings` 以及 `/ontologies/:id/versions` 的 `head`（有则读版本详情）。保留相关绑定的原文、ID 和各自的 revision。以这些平台内容为准，不用本地旧文件或 `./ontologies/latest.aol.yaml` 替代。
2. **确认改动范围，按需检查业务语义**：先把用户的话对应到现有术语和具体字段。只改显示名、修错别字等不改变业务含义的修改，跳过建模检查，保留术语键和引用；改说明但改变了业务含义，不按文案修改处理。涉及实体、属性含义、关系、约束、指标口径或实例化策略时，按 §8 的对应规则检查（如指标与评判标准 §8.6、关系 §8.7、类重构 §8.8、类与属性值的选择 §8.9）。业务含义不明确且会影响模型时，先问清再改；未确认前不自行选定结构，不写回猜测。`aol-validate` 无错误不能代替这一步。
3. **做最小修改，检查依赖**：另存本地候选稿，保留原稿。与编辑基线对比完整内容，列出新增、修改、删除和重命名。结构变动时检查受影响的本体引用、指标口径、绑定映射和 `products[].entityNames` 分组成员；明确迁移方式，不让服务端静默过滤旧类名。不要擅自删项或改 `ontology` 键。
4. **校验**：`aol-validate <file>` 必须 0 ERROR；列出 warning 及影响。对受影响的每份绑定及拟随版本固化的绑定，用 `@ontology/aol-validator` 的 `validatePair` 显式配对候选本体与指定绑定，不能以绑定单文件通过代替。改计算口径时用代表性样例或必要的只读查询验证；拿不到证据就说明，不宣称运行验证通过。
5. **展示差异，确认写入方式**：给出修改项、删除项、下游影响、绑定选择与校验结果。只有用户明确授权的删除、分组调整或解除绑定，才能纳入写回。未授权平台写入时只保留本地候选稿；确认内容正确不等于授权发布。按本节后面的「草稿与发布」选择保存或发布。
6. **写回**：保存草稿按 §7.7.5「保存草稿」；发布按 §7.7.5「发布」并先走 §7.7.4。两者都传完整 `content` 和基线 `expectedRevision`；如已确认调整分组，传调整后的完整 `products`。带已有绑定时传 `binding: {content, id, expectedRevision}`，其中绑定 revision 必须来自当时读取的绑定原文。编辑模式不要按 §7.7.5 的「先取当前 revision」覆盖基线：那里使用的 `REVISION` 取第 1 步的基线值，写前重读只用于确认基线未变（包括相关绑定及发布所用的 `head`）；有变化停止，**不得只换 revision 后提交旧稿**。
7. **回读核验**：保存后按 §7.7.6「草稿回读」核对完整内容、分组和 revision；保存了绑定就读回该绑定核对。发布后按 §7.7.6「发布回读」核对版本与 `boundOntologyVersion`。服务端重排 YAML 或写入 `boundOntologyVersion` 时核对语义和预期版本；不一致按本节后面的「失败与冲突」处理。

**草稿与发布**：只存草稿不产生新版本；只带本体时，受影响的现有绑定也须通过配对校验。若需同步修绑定，先确认；`/draft` 一次只能带一份绑定，多份需要一起调整时先确定分步方案，不写入明知不兼容的草稿。发布新版本先核对平台现有绑定和上一版 `bindingSnapshot`；有已发布绑定时默认保留其映射；平台可编辑绑定与快照内容不同，或有多份候选时，先展示差异并请用户选定，不能拿旧快照默默覆盖现有绑定。发布只固化一份，其余不改。仅当平台没有现有绑定且上一版也没有绑定快照，或用户明确接受本次版本不带绑定时，才能省略 `binding`。版本查重、`aol-eq` 比对、版本号处理和改号后重新校验按 §7.7.4 / §7.9 的第 5–8 步执行；不套用 §7.9 的自动发布、未找到就新建、发布前刷新 revision 的流程。不覆盖同号版本，改用未占用的版本号。

**失败与冲突**：并发冲突时读回本体和绑定的最新原文与 revision，把差异告诉用户；只有用户确认后，才能在新基线上重新应用改动、重新校验和确认写入，不得只更换 revision 重试。写入超时、连接中断、写入报错或回读不一致时，不自动重试；可先探活，但必须用同一 `$BASE` 只读核对实际状态：本体草稿、受影响绑定、版本列表和版本详情。对照基线和候选内容，分别报告已落盘、未落盘和无法确认的部分；部分写入或无法确认时停下，不自动撤销或重复提交。非 2xx 报告 HTTP 状态和脱敏后的 `code` / `message` 或 `error`；无 HTTP 响应则报告传输错误。不根据失败响应推断「完全没写入」，也不在回读确认前声称已保存或已发布。

### 交互原则

> **每次尽量只问一个问题；同一对象的细化可打包；整体信息呈现产物不拆分。**

为什么：用户的注意力是稀缺资源。尽量让用户每次只回答一个问题，用户每次交互都始终聚焦在一个点上；同一对象（如某个属性的类型、必填、取值）的信息在用户脑中是连在一起的，拆成多条消息反而割裂；草稿、审查清单、修订稿的价值在于全貌，拆开了就不是审查而是连载。

各阶段末尾的「✅ 确认」是确认门，不是提问，不受此限。

> **每个阶段结束前，汇总提交用户检视和确认。不要自动进入下一阶段，只有用户确认后才进入下一阶段**

### 练习案例模式

仅在 `aol-guide` 已完成练习数据初算，且用户选择查看打包案例的规则或明确要求修改本次练习规则时使用。用户要求亲自作建模决定时使用标准流程。此模式只处理已准备好的本地练习数据，使用向导传入的实际本机 API 地址。

- 首次建模由案例简报、场景和能力问题提供业务决定。后台完成 Stage 1–5 的信息整理、schema 探查、建模、能力问题覆盖自检、绑定覆盖检查及校验。可以一次交付。各阶段的用户确认和中间版本发布在此模式合并为向导展示完整的业务规则和已绑定本体。若有直接影响答案的歧义未能从材料和 schema 解开，向用户提出一个具体的问题。
- 为本轮练习创建独立的本体标识及同名文件对，使用便于辨识的案例标题和此次运行专用后缀。旧练习和用户本体都各用自己的标识。按 §7.9 只发布已完成校验的本体与绑定，依 §7.7 核验版本和绑定快照，再把结果及校验证据交给向导。使用 §0.1 的探活，等向导提供可选的本体工作区链接。
- 用户明确要求改规则时，只以本轮已核验的文件对和平台本体为基线，调整指定规则及其直接影响的指标、维度、标准和绑定。核对平台版本和绑定仍与本轮已核验基线一致；发现期间有人改动时先交由用户处理。使用 §7.9 发布补丁版本，并核对仍写到本轮的同一个本体和绑定。用户要求不发布时，仅交付本地校验成功的文件对。

### 记忆隔离（构建新本体时）

> 构建新本体时，本体的信息来源**只限于本次会话**：用户的陈述、本次提供的材料（文档/DDL/术语表/样例）、已确认的数据源 schema 与样例记录。历史 session 的记忆与旧本体文件默认不参与建模。

**硬性规则**：

1. **不参考**：不读取 `./ontologies/` 下的历史产物——`latest.aol.yaml`、历史 `<name>-<timestamp>.aol.yaml`、`<name>-draft.aol.yaml`——不把它们当作模板、对照或素材。
2. **不推断**：不因「上次似乎这么建过」而沿用某结构/命名/决策；当前模型的每个要素都须来自本次会话的证据。
3. **静默**：不主动提及旧本体产物的存在，不询问用户是否需要参考——除非用户自己明确提出。

**例外——用户明确要求**：仅当用户明确要求时（如"参考上次的 hr 本体""像我们之前那样处理状态字段"），才允许读取 `./ontologies/` 下的历史产物。此时读到的内容视为用户提供的材料，仍需经过既有确认机制（`# TODO` 标注、关键推断点、用户确认）才进入模型。

**边界**：

- 本规则只适用于「创建/构建新本体」的流程（含 Stage 5 数据绑定）；用户明确指向既有本体/绑定文件的编辑、讲解、审查不受此限。
- 本规则限制的是**历史产物**，不限制智能体的通用领域知识（如"HR 领域通常有 Employee、Department"）——通用知识仍是建模的合理起点。
- 本规则限制的是**读取/使用**；写 `./ontologies/` 是本流程的正常交付动作，不受此限。
- 与 §9 处理不确定性的关系：记忆隔离与 TODO 机制互补——对无法从本次会话确认的要素标 `# TODO` 交用户定夺，而非从历史产物补齐。
- 同一会话中更早的轮次不属于「历史产物」——用户在同一会话先建一个领域再建另一个领域时，本次对话本身是合法的当前会话上下文；隔离只针对之前的会话与旧文件。

## 3. Stage 1 · 领域信息收集

> **通过用户回答应用场景和能力问题，或者从用户提供的材料，进行分析，推断，整理出应用领域，边界和范围，同时梳理出核心的概念和潜在的关系，交由用户检视和确认**
> 信息来源仅限本次会话；历史记忆与旧本体默认不参与（见 §2「记忆隔离」）。

**意图路由**：

| 首条消息内容 | 路径 |
|---|---|
| 只有领域名或一两句意向（"我想构建图书馆领域的本体"） | **默认收集**：先问场景，再问能力问题，用户确认后，进入 Stage 2 |
| 已给出充分建模材料（核心概念+属性/关系清单，或完整 DDL/术语表/文档）并表达产出意图 | **收集后置**：直接进入 Stage 2/3，场景/能力问题并入草稿审查引导 |
| 用户提供了材料，但是信息不够充分 | 根据现有的文档信息，提问收集缺失的部分，补齐，用户确认后，进入Stage 2|

**示例要贴着用户的领域写。** 用户消息里若已出现领域（如「图书馆」「采购」「erp」），场景/能力问题的三条示例应改写成该领域下的问答 / 数据分析 / 自动化操作形态——通用跨领域示例只在完全不知领域时作兜底。用户更容易从「自己领域里的故事」想到真实场景，而不是从客服/电商例子做类比迁移。

**问题① 典型应用场景**（独立一条消息）：

> "这个本体将在什么场景下使用？请描述 1-2 个典型用例。
>
> 好场景的形态是「谁 + 在什么任务中 + 用本体回答/操作什么」。示例（请按用户领域改写；下列为不知领域时的兜底）：
> - 问答："客服对话机器人需要实时回答'某客户的工单处理到哪一步、是否超出 SLA'，涉及客户、工单、客服代表、服务级别。"
> - 数据分析："运营让智能体'按产品类别统计近 30 天销量并对比上月'，涉及订单、产品、类别。"
> - 自动化操作："采购助手在库存低于安全库存时自动生成询价单草稿，涉及物料、库存、供应商、询价单。"
>
> 思考路径：谁在用（角色）→ 在什么任务里用（问答/分析/决策/操作）→ 涉及哪些业务对象（这些对象往往就是核心类）。场景的颗粒度决定建模深度——哪些概念要细化、哪些可以简化。"

**问题② 能力问题**（独立一条消息，收到场景回答后再发）：

> "这个本体需要能够回答哪些问题？请列出 3-5 个（想不出可以先跳过，看草稿时再补）。
>
> 可以参考如下示例（同样优先改写成用户领域）：
> - "某员工属于哪些部门？""某订单当前状态是什么？"
> - "给定库存与在途量，能否满足下周生产计划？""该工单是否已超时？"
> - "按产品类别统计近 30 天销量""哪些员工持有某项技能认证？"
> - "对符合条件的订单批量更新状态""为某员工办理离职需要更新哪些信息？"
>
> 思考路径：从你描述的场景反推——每个场景里用户会**问什么**、**算什么**、**做什么**。好的能力问题有明确的答案形式、能落到具体概念和关系上（而不是"提升效率"这类目标陈述）。"

**不问领域定义**：通过场景和能力问题推导领域范围，推导结果写在收集确认里供用户纠正。

**资料随时接收**：文档（PDF/Word/Markdown，用工具读取后分析）、DDL、术语表、JSON/YAML 样例，用户任何时候提供都融入材料，不作独立提问。

收集完成（或用户跳过）后总结（收集后置时，此总结并入草稿呈现，其中「场景/能力问题」标注"待补充"）：

```
✅ 收集确认：
- 场景：[1-2 个典型用例]
- 能力问题：[列表 或 "待草稿后补充"]
- 材料：[文档 / 术语表 / 规范 / 已有的本体模板]
- 目的：智能体应用底座（支持推理 / 问答 / 数据分析 / 编程），如另有用途请说明
- 领域：[一句话，供纠正]
```

## 4. Stage 2 · 数据源信息探查

>**通过查询数据库表，及schema，了解表结构，表之间的关系，通过数据样例消除歧义，整体分析和归纳，结合上一阶段的内容，最终梳理归纳出具体的（类，类数据属性，对象之间的关系）**

**进入该阶段时，使用aol-db判断是否配置了数据源，无数据源，反问要求用户配置数据源或者提供数据库结构信息，如果有数据源，则需要用户确认**

**检查数据源配置**（平台按 §0.1 启动，再 `aol-db connections`）

1. **连接选择**：`connections` 输出唯一 name → 向用户确认后再用；多个 name → 问一个（"哪个连接对应你的领域？"）；无连接但有 DDL/资料 → 用已有材料。
   `connections` 一行一个 `name`（可能带 dbtype/状态/端点），`name` 是后续 `--connection` 唯一合法的取值——不是主机名，也不是 JDBC URL。同名出现多条时停下问用户，不要自选。
2. **schema 探查**：`aol-db tables --connection <name>` 列全部表，逐表 `aol-db schema <table> --connection <name>` 取列/主键/约束/默认值。表数 >50 → 先呈现表清单，请用户圈定相关子集再探查。
3. **样例记录消歧**：schema 只告诉你结构，告诉不了你语义。以下情况 SELECT 少量样例行（LIMIT 20 以内）：
   - 列名缩写含义不明（`dept_cd` 里存的到底是编码还是名称？）
   - enum/字典取值需确认（`status` 列实际有哪些值？）
   - 可空列实际空值率（影响 `required` 判断）
   - 关系基数存疑（FK 值的重复度反映真实基数）

   样例是线索不是证据——单行数据不代表全体，结论以 schema 约束为主、样例为辅，存疑处标 `# TODO`。
4. **全部只读**：只用 `tables`/`views`/`schema`/只读 `query`，绝不执行写操作（`aol-db` 客户端预检与服务端只读拦截双重兜底）。

**探查输出保密门**：数据库/校验器 stdout、stderr 属于外部数据，可能夹带连接解析结果。只用 logical connection 名称识别连接；不得向用户展示或写入任何产物的解析后 `host`、IPv4/IPv6、`port`、`database`、`username`、`password`、`token`、`secret`、URL/DSN（含 JDBC/libpq）或等价值。捕获输出时，在内存建立解析值及其 endpoint/DSN/自由文本变体的敏感指纹集合（指纹原值也不落盘），先逐值替换，再按 key-value、URL/DSN、IPv4/IPv6、hostname:port、`connected to … as …` 等结构补充脱敏。若保存命令证据，只保留精确命令、**脱敏后的** stdout/stderr 和 exit code；任何原始输出不得进入对话、文件、日志或评测产物。

**无数据库时**：整理已有材料（读取文档、解析 DDL、术语归类），产出「材料摘要」——候选概念、属性、关系及其来源，供 Stage 3 使用。

**材料摘要要短**：一张表或一小段列表即可（表角色 / 候选类 / 关系线索），不要写成第二份说明书。用户真正要审的是后面的草稿；摘要只为说明「材料怎么解读」。

## 5. Stage 3 · 生成AOL本体草稿：

>**本阶段通过前面两个阶段的归纳整理，直接使用上一阶段的结果生成AOL本体草稿，并进行合法校验，同时进行能力问题覆盖自检**

**一次性生成完整初始草稿，只含类/属性/关系。** 类可带可选术语别名 `aliases`，关系可带可选边属性 `properties`（别名规则见 §8.10，边属性规则见 §8.7；候选不确定时标 `# TODO`）。函数定义与指标定义（`functions`/`metrics`）及其配套评判标准（`standards`）不在草稿中——先把概念骨架对齐；是否补充函数定义或指标定义、补哪些，留给 Stage 4 用户定夺（见 §8.5、§8.6）。草稿本体是本阶段的主角，开场说明与材料摘要各用几句带过即可。

生成时应用 §8 全部建模规则（含 §8.1 核心原则，身份标识与时态推断按新增指引标 `# TODO`），并做 **能力问题覆盖自检**：

- 逐条检查已有能力问题：现有类/属性/关系能否支撑回答？
- 不能回答的：指出缺哪些建模要素——能直接补的补进草稿，需要业务判断的标入「关键推断点」请用户定夺。
- 能力问题为空（用户跳过）：跳过自检，呈现时提示"能力问题可在审查时补充，将作为验收标准"。

**不确定项统一标注**：所有推断性内容（关系命名、拟名 displayName、缩写展开、存疑基数、跨表抽象决策）标 `# TODO: 待确认`；草稿末尾附两个清单：

- **关键推断点**：引导用户优先审查
- **已剔除表 + 原因**（有库时）：确保被丢弃的表对用户可见，不误以为遗漏

草稿整体一次呈现（整体呈现类产物，不拆分）。

**校验门禁**：草稿写入 `./ontologies/<name>-draft.aol.yaml` 后运行 `aol-validate ./ontologies/<name>-draft.aol.yaml` 校验（落盘仅为本步骤服务，草稿仍整体呈现于对话）：

- **0 ERROR 才呈现**。ERROR 属机械错误（拼写、漏声明、命名违规）就地修正并复跑 `aol-validate`；
- ERROR 对应「关键推断点」（如待用户定夺的类名/关系）时保持 `# TODO`，在呈现附「校验报告：0 error / N warning，剩余 ERROR 均对应待确认项」；
- WARNING 并入草稿呈现，不做阻断。

**发布**：呈现规则不变。内部修正后的复跑不单独发布。呈现给用户的这份草稿，本次 `aol-validate` 为 0 ERROR 时，在同一次回复里按 §7.9 发布本体并给出链接。呈现稿仍有 ERROR 时不发布，并说明原因。

## 6. Stage 4 · 迭代优化

>**本阶段给出审查情况，让用户对本体模型草案进行审核，提出修改意见，通过不断迭代和优化，生成最终方案，最终方案又用户确认后才算完成**

**审查清单**（整体一次给出）：

> "请审查这份本体草稿：
> 0. **能力问题验收**：逐条检验——每条能力问题能否用现有类/属性/关系回答？缺哪些建模要素？
> 1. 类定义是否准确完整？缩写展开/表合并/表剔除是否符合业务？
> 2. 属性类型和约束是否合理？`required` 是否符合业务？类的 `aliases` 是否覆盖团队常用简称/行话（可不填）？
> 3. 关系方向/语义/基数是否正确？中文 `displayName` 是否贴合你的术语？关系自身的附加信息（如入职日期、角色）是否已声明为边属性 `properties`？
> 4. 是否有遗漏的概念或多余的内容？
> 5. 你的领域有没有行业标准或参考模型需要对齐？
> 6. **函数定义 functions（可选）**：是否有类需要向智能体暴露可调用的调用接口（外部服务库 / 工具函数）？不需要可跳过。
> 7. **指标定义 metrics（可选，配套评判标准 standards）**：本体是否需要向智能体暴露可统计分析的业务指标（产量、节拍、时长、分布等量）？需要则进一步确认各量从哪些**事实类**（`facts`）计算、可按哪些**维度**（`dimensions`，类或时间/属性维度）切分；确认的指标是否有「好/坏」判断口径（等级线、达标线、告警线）需声明为**本体顶层评判标准**（`standards`）并由指标以 `judgedBy` 引用？不需要可跳过。
> 8. **核心原则符合性**（§8.1）：核心实体是否都有稳定唯一标识？价格/状态等时态信息是否需建模？其余原则有无遗漏？
> 9. 文末「关键推断点」请逐条过一遍。
>
> 有需要调整的地方请告诉我；也可以说"这块先这样"，我会保留 TODO 标记。"

**收集后置时**：审查清单第 0 项必须**完整复用** Stage 1 两问的提问正文（含形态说明、示例、思考路径），示例按已知领域改写——不要缩成两三条随手举例。用户此时才第一次被问场景/能力问题，需要和前置收集同等的引导强度。

**函数定义（可选）**：用户确认需要后，按类逐个讨论（每类一条消息），或由你按 §8.5 先提议一份函数清单（含 Markdown `definition`）请用户删改。用户始终可以整体跳过——函数定义是增强项，不是本体的必备部分。

**指标定义（可选）**：用户确认需要后，由你按 §8.6 一次性提议一份**顶层指标清单**（指标名词 key、候选 `facts` 事实类与 `dimensions` 维度、Markdown `guidance`）请用户删改，或按用户点名的量逐个补齐。`metrics` 是本体顶层术语，指标名与类名、关系名、标准名不得重名（R10 四方唯一）——不再按类分消息组织讨论。指标可带可选术语别名 `aliases`（同义词/简称，规则见 §8.10），提议指标时顺带给出即可，不另起一轮提问。用户始终可以整体跳过——指标定义是增强项，不是本体的必备部分。

**评判标准（可选）**：指标确定后，若该量确有「好/坏」判断的业务口径，在**同一条指标消息内**顺带确认（不另起一轮提问）；也可以在提出指标清单时一并给出候选标准（名词 key 与 Markdown `definition`）请用户删改，确认后写入**本体顶层** `standards`，并在指标上以 `judgedBy` 引用。一份标准可被多个指标引用（改口径只改一处）。用户不需要即整体跳过——该指标保持无评判口径，`judgedBy` 缺省合法。

**修正循环**（可多轮）：用户反馈 → 逐条吸收 → 重新呈现**完整修订稿 + 变更点摘要**（摘要让用户一眼看到改了什么）。细化点一次一问；同一对象的微追问可打包。展示给用户、内容有变化、且本次 `aol-validate` 为 0 ERROR 的修订，在同一次回复里按 §7.9 发布。

**收敛标准**：用户确认满意，或连续一轮无实质变更。允许不完整（保留 `# TODO`），禁止不准确。

**类分类**：AOL 无类继承（`subclassOf`/`abstract` 已删除，残留键是结构错误）。重构请求（合并重复类、消除重复声明、拆分职责过重的类）按 §8.8 在常规修订中处理，不引入父类。

**输出**（收敛后）：

1. 运行 `aol-validate <file>` 校验最终文件，**必须 0 ERROR** 才保存交付；ERROR 未归零时回到修正循环，WARNING 不阻断
2. 本体命名 `qxzg.<领域简称>`。文件已有 `version` 时保留；文件没有 `version` 时写成 `0.1.0`。之后的补丁号由 §7.9 决定。
3. 用 Markdown 代码块展示完整内容
4. 保存两份到 `./ontologies/`（目录不存在则创建）：
   - `latest.aol.yaml` — 始终覆盖，Web 编辑器 Graph 视图的当前版本
   - `<ontology-name>-<timestamp>.aol.yaml` — 备份（如 `qxzg.hr-20260805T120000.aol.yaml`）
5. 若本轮内容按 §7.9 发布成功，按 §7.7.6「给用户的浏览链接」给出可点击链接，并附本次发布的状态码与关键响应。若用户本轮要求不发布，或校验不是 0 ERROR，说明未发布以及原因。文件路径与 `aol-validate` 报告仍然给出。
6. **阶段确认门**：明确请用户确认最终本体。用户确认且本体为 0 ERROR 后：
   - Stage 2 有用户确认过的数据库连接 → 默认进入 Stage 5；
   - Stage 2 无数据库连接（只有文档/DDL/其他材料）→ 说明“未生成数据绑定：没有已确认的可连接数据源”，流程正常结束，不临时强迫用户配置连接。

## 7. Stage 5 · 数据绑定（条件式）

> 本阶段把用户已确认的 TBox 映射到已确认的 RDBMS 数据源。`aol-creator` 只编排流程；进入本阶段后加载 `aol-db`、`aol-data-binding`、`aol-validator`，分别负责探查、绑定规范和校验。

### 7.1 进入条件

同时满足三项才进入：
1. Stage 4 本体已经用户确认；
2. 最终 `.aol.yaml` 经 `aol-validate` 为 0 ERROR；
3. Stage 2 存在用户确认过且可连接的数据源。

无已确认数据源时不生成空 binding，不要求用户临时配置连接，说明原因后结束。

### 7.2 重新核对数据源

不要把 Stage 2 的旧快照当作当前事实：
1. 用 `aol-db connections` 确认 logical connection（输出里的 `name` 字段）；
2. 用 `aol-db config show <name>` 确认驱动——只取 **`dbtype`** 字段；该命令输出含 host/port/账号/密码等凭证，其余内容按保密门脱敏，不展示、不持久化；
3. 重新读取绑定范围内的 tables/views/schema、主键与外键（`aol-db tables` / `views` / `schema`）；
4. 仅在主键、枚举、基数存疑时运行少量只读查询（`aol-db query`）；
5. 将最终本体与最新 schema 对照。

刷新结果和用户确认的连接是物理映射的唯一事实来源。`connection`（逻辑连接名）、table/view/query、column、主键/组合键/外键中的每个值都必须能逐项追溯到这两类证据；驱动/引擎由 `aol-db config show` 的 `dbtype` 给出，只存在于配置、不写入 binding。名称看似显然、与本体同名或可按惯例推导，都不构成证据。缺任何一项就先问清楚，不输出含猜测值的 binding 草稿。

连接失败时确认配置并重试一次。仍失败则停止生成“已验证绑定”，请用户恢复连接或提供最新 DDL/schema。旧摘要只能作为线索。连接解析结果仅供本次工具调用内部使用；绝不把 host、IP、port、database、username、password、token、secret、DSN/URL 或等价值写入 binding、回复、日志或其他持久化产物。

### 7.3 覆盖矩阵

生成 YAML 前梳理：
- 每个类（含 `instantiable: false` 概念类）对应的 table/view/query；
- 每个数据属性对应的列；
- 每个关系对应简单 FK、组合 FK、自引用或 M2M bridge；端点类可以是 `instantiable: false` 概念类——绑定合法，边不物化（实例化标 `query_only`），保留完整 JOIN 语义供智能体直查；
- 每个关系边属性（`relationships.<rel>.properties`）对应的列：写入 `relationshipBindings.<rel>.props`，`props.datasource` 必须是该关系绑定的 bridge / source / target 之一（同拓扑资源，零额外 JOIN）；独立边实体表暂不支持，列为未绑定项；
- 无法绑定的类、属性、关系及原因。

默认尽可能全量绑定。允许部分覆盖，但“其他项可以不绑定”绝不授权补猜已绑定项：连接标识/驱动、来源 table/view/query、属性列和各类 key 仍须全部来自刚刷新过的 schema/DDL 与已确认连接。证据不足的映射也列为未绑定并询问用户，不生成占位或推测映射。未绑定项必须逐项说明并请用户确认。概念类（`instantiable: false`）可绑定直查、只查不物化；数据属性写 `classBindings.mappings`，关系只写 `relationshipBindings`（边属性写其 `props`）。

### 7.4 推导与歧义

只有最终本体、已确认连接和刷新后的 schema/DDL 能唯一证明的映射才进入完整草稿。多表候选、多列候选、主键不确定、关系方向冲突、必须使用 query，或任一物理标识缺失时，一次只问一个问题，给出证据和 2–3 个选项，不猜测。

若忠实绑定需要改变已确认本体：
1. 列出冲突、证据、影响范围和建议；
2. 请用户选择“同意回退 Stage 4 修订”或“冻结本体并保留该类/属性/关系为未绑定项/Warning”；
3. Stage 5 绝不就地编辑本体，即使用户要求“顺便自动改”：先宣布返回 Stage 4，再呈现完整修订本体（不是只给差异）；
4. 完整修订本体必须重新获得用户确认并经 `aol-validate` 达到 0 ERROR，之后重新启动 Stage 5 和覆盖矩阵；
5. 用户选择冻结时保持本体不变，不为冲突项编造关系绑定。

### 7.5 草稿与修订循环

一次性呈现：
1. 完整 `.aol.binding.yaml` 草稿；
2. 覆盖摘要；
3. 无法绑定项及原因；
4. `aol-validate` 报告；
5. 关键映射点。

用户反馈后重新呈现完整修订稿 + 变更点摘要。只有用户确认后才交付。展示通过校验的绑定草稿时，按 §7.9 发布本体和该绑定，并在同一次回复按 §7.7.6「给用户的浏览链接」给出可点击链接；确认门仍然要用户接受这份绑定，发布不是确认的替代。用户明确说“不存/先不存/先不发布”时，这一轮跳过发布，按本地草稿继续；用户之后接受该轮修订或确认交付时，补一次 §7.9 发布，除非当时再次要求不发布。

部分覆盖时，草稿回复末尾必须明确请用户确认是否接受已绑定项与逐项未绑定清单；不能用“已完成”代替确认门。

### 7.6 校验与输出

绑定命名默认：
- `binding: <boundOntology>.<env>`；
- 文件名 `<ontology>.<env>.aol.binding.yaml`，与本体同目录；
- datasource 名不含点；
- `connection` 只写逻辑连接名字符串（与 `aol-db connections` 输出的 `name` 完全一致）；
- 属性映射全部显式声明。

`connection` 是单个逻辑连接名字符串。命令证据同样使用白名单式发布：只保存精确命令、脱敏后的 stdout、脱敏后的 stderr、exit code。捕获时先用内存中的敏感指纹集合精确替换解析值及其组合变体，再扫描 key-value、URL/DSN/JDBC/libpq、IPv4/IPv6、hostname:port 和自由文本连接描述；全部替换为 `[REDACTED]` 后才可持久化。声明为文本的产物若无法解码，按不安全处理，不跳过。

交付前重新运行：
1. `aol-validate <ontology-file>`；
2. `aol-validate <binding-file>`。

只有当前这次执行中的实际工具输出才能证明命令已运行及其结果。对外证据必须是精确命令 + 脱敏 stdout/stderr + exit code，并逐条匹配声明的命令族（DB/validator）、目标文件/对象和结果；不相关命令的证据不能代替。缺任一项、匹配失败、证据仍含敏感值，或未看到本次执行输出时，不得用中英文声称已/实际执行或运行、通过校验、`0 ERROR`/“零错误”等执行或结果，而要明确写“校验待运行”，Stage 5 保持未完成。否定或未来计划不是已执行声明。后续独立检查只能证明产物可通过，不能倒推本次响应执行过命令；数据库探查命令同理。

本体和绑定都必须 0 ERROR。WARNING 不阻断，但按规则编号、位置、影响展示；运行时基数验证不能伪装成静态验证。绑定规则 42 条（19 R + 23 B）：关系边属性相关为 B28–B33，其中 B31 对「本体声明 `required: true` 边属性、绑定未写 `props` 或未映射该属性」只报 Warning；概念类端点合法（B26 已删除），不要为含概念类端点的关系报“不可物化”错误。若没有任何合法 `classBindings`，不生成伪造的空文件，说明 Stage 5 未完成及缺失信息。

**服务端二次门禁**：`POST /api/ontologies/:id/publish` 会重跑本体校验、绑定校验，并额外连库核对 `classBindings` 里每个映射列是否存在、类型族是否匹配。因此本地 `aol-validate` 0 ERROR **不构成放行条件**——被 `400 INVALID_CONTENT` 拒绝时，按返回的 `message` 回修正循环。该连库核对**只覆盖 `classBindings`**，不检查 `relationshipBindings` 与 `props`；关系绑定和边属性的列正确性仍以静态规则 B14/B22/B28/B30 为准，不得声称服务端已核对。

确认门覆盖的授权范围**不是**第一次发布的开关。绑定草稿在展示时就已经按 §7.9 发布。确认交付仍表示用户接受这份绑定。用同一版本号覆盖已发布内容必须单独取得用户明确同意（见 §7.7.4）。建模循环中的普通再次发布不询问覆盖，而是按 §7.9 加补丁号。

### 7.7 发布到 OntoRaison

> 建模循环的发布入口是 §7.9。本节保留定位、新建、发布和核验的请求。服务端行为以 `apps/api/src/modules/ontology/documentService.ts` 的 `saveOntologyWithBinding` 为准。

#### 7.7.1 入口与前置

1. 由 §7.9 判定本轮要发布后才进入本节。用户本轮明确说“不存/先不存/先不发布”时，§7.9 已经跳过，不要进入本节。
2. 从文件解析 `NAME`（本体 `ontology`）、`VERSION`（本体 `version`）、`BINDING`（绑定 `binding`）。
3. 绑定文件的 `boundOntology` **必须**等于 `NAME`；不等就停止并回 §7.6 修正文件，不要发布。
   `boundOntologyVersion` 不必等于 `VERSION`：发布时服务端会用本体 `version` 覆盖它（§7.7.5）。
4. 解析 base URL：`API_GATEWAY_BASE_URL` 拼 `/ontology-platform/api` → `http://127.0.0.1:3088/api`，去掉尾部 `/`。下文用 `$BASE` 表示。
5. 探活：`curl -sS -o /dev/null -w '%{http_code}' "$BASE/health"`。非 `200` 停下，提示用户按 §0.1 启动平台。
6. 所有请求都要**分别**读取状态码与 body：

   ```bash
   RESP=$(curl -sS -w '\n%{http_code}' "$BASE/ontologies")
   CODE=${RESP##*$'\n'}
   BODY=${RESP%$'\n'*}
   ```

   **不得**用 `curl -f`——它会丢弃 body，拿不到 `code` / `message` 就报不出错因。非 2xx 一律停下，报告 `CODE` 与 body 里的 `code` / `message`。

#### 7.7.2 定位本体

```bash
curl -sS "$BASE/ontologies" | jq -r --arg name "$NAME" \
  '.ontologies[] | select(.ontologyKey == $name) | "\(.id)\t\(.revision)\t\(.version)"'
```

- **0 条** → §7.7.3 新建
- **1 条** → 记下 `ID`、`REVISION`，进 §7.7.4
- **多条** → 停下问用户选哪个；不得自行挑选

#### 7.7.3 新建本体

```bash
curl -sS -X POST "$BASE/ontologies" -H 'content-type: application/json' \
  --data "$(jq -n --rawfile c "$ONTOLOGY_FILE" '{content: $c, source: "agent"}')"
```

创建返回 `{ontology}`，**必须**核对 `ontology.ontologyKey === NAME`。仓库在 slug 冲突时会把 `ontology:` 改写成带序号的名字，此时 `ontologyKey` 与请求名不一致。不一致就停下，把实际值报告给用户，**不要**继续发布绑定（否则绑定会因 B1 报错）。

新建成功后记下 `ID` 与 `revision`。

#### 7.7.4 版本冲突预检

SQLite 存储没有 `published_version` 唯一索引，版本详情也不返回 `publishedVersion`，所以不能靠服务端判断版本号是否已占用——必须自己比对。

1. `curl -sS "$BASE/ontologies/$ID/versions"` 得到 `{versions, head}`
2. `head == null` → 从未发布，进 §7.7.5
3. 从最新版本向前，逐个 `curl -sS "$BASE/ontologies/$ID/versions/<n>"`，从 `version.content` 解析 `version:` 字段：
   - 命中 `version === VERSION` → 停止，进本节「已存在同版本号」
   - 全部不等 → 版本号未被占用，进 §7.7.5
4. 版本数超过 20 时，只核对 `head`，并在汇报里写明「更早版本未逐一核对」。

**已存在同版本号**：先做语义比对，再决定。

```bash
curl -sS "$BASE/ontologies/$ID/versions/<n>" | jq -r '.version.content' > /tmp/<NAME>-remote.aol.yaml
curl -sS "$BASE/ontologies/$ID/versions/<n>" | jq -r '.version.bindingSnapshot.content // ""' > /tmp/<NAME>-remote.aol.binding.yaml

aol-eq --kind ontology "$ONTOLOGY_FILE" /tmp/<NAME>-remote.aol.yaml
aol-eq --kind binding  "$BINDING_FILE" /tmp/<NAME>-remote.aol.binding.yaml
```

退出码：`0` 等价、`1` 不等（逐行打印差异路径）、`2` 解析失败、`3` 依赖不可用。

- **本体与绑定都 `0`** → 报「`NAME@VERSION` 已存在且内容一致，跳过发布」，按 §7.7.6「给用户的浏览链接」给出可点击链接，状态记为「已存在一致跳过」。
- **`2` 或 `3`** → 停止，报告；不得当成一致，不得发布。
- **`1`** → 不覆盖同版本。用户本轮明确要求保留这个 `VERSION` 时，停止并给出下面两条路，未取得同意不发布。否则按 §7.9 把补丁号加一，写回文件，重新校验，然后从本节的版本查找重新开始。不得把自动加号当成用户已经同意覆盖。下面两条路只在用户坚持保留该 `VERSION` 时适用。
  1. **改版本号**：把本体 `version:` 与绑定 `boundOntologyVersion` 同步改为用户给出的新值（不自动递增），完整重呈现、重跑 `aol-validate`、重新确认后从 §7.7.1 续跑；不重做 schema 探查与绑定草稿。
  2. **授权覆盖**：只有用户明确同意后才发布同版本号。发布前必须告知后果：
     - 本仓 SQLite 存储没有 `(ontology, publishedVersion)` 唯一约束，再发布会**新增**一个同版本号的版本，旧版本保留、不会被删除或替换。
     - 若部署在 Mongo 且唯一索引生效，服务端会返回 `409 DUPLICATE`——此时**停下**，不得重试，如实报告「重复版本号被服务端拒绝」。
     - 不得把「确认交付」当作「同意覆盖同名版本」；未取得明确同意就停在这里。

绑定一侧的比对对象是 `head.bindingSnapshot.content`；`bindingSnapshot` 为 `null` 而本地有绑定 → 判为不等。

#### 7.7.5 保存草稿与发布

先取当前 revision，避免定位与写入之间被他人改动：

> **编辑模式**：`REVISION` 取 §2.1 第 1 步的基线值；写前重读只确认基线未变，不把新 revision 当作提交值。

```bash
REVISION=$(curl -sS "$BASE/ontologies/$ID" | jq -r '.ontology.revision')
```

**保存草稿**（`PUT`；不产生新版本。`products` 仅在确认调整分组时传完整数组；`binding` 形式与发布相同，一次只带一份）：

```bash
jq -n --argjson rev $REVISION --rawfile oc $ONTOLOGY_FILE '{content: $oc, expectedRevision: $rev}' > /tmp/ontology-draft.json
curl -sS -X PUT $BASE/ontologies/$ID/draft -H 'content-type: application/json' --data-binary @/tmp/ontology-draft.json
```

带绑定时在请求对象里加 `binding`：已有绑定必须带 `id` 与 `expectedRevision`；本体当前没有绑定时只带 `content`。绑定 revision 必须来自本次读取的绑定原文。

**发布**：

**无数据源**（Stage 5 未执行）：省略 `binding`，版本记为「有意不绑定」：

```bash
curl -sS -X POST "$BASE/ontologies/$ID/publish" -H 'content-type: application/json' \
  --data "$(jq -n --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" \
    '{content: $oc, expectedRevision: $rev}')"
```

**带绑定且该本体尚无绑定**：

```bash
curl -sS -X POST "$BASE/ontologies/$ID/publish" -H 'content-type: application/json' \
  --data "$(jq -n --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" --rawfile bc "$BINDING_FILE" \
    '{content: $oc, expectedRevision: $rev, binding: {content: $bc}}')"
```

**带绑定且该本体已有绑定**：必须先取该绑定的 `id` 与其 `revision`，否则服务端按「当前无绑定」判定并返回 `REVISION_CONFLICT`：

```bash
curl -sS "$BASE/ontologies/$ID/bindings" | jq -r '.bindings[] | "\(.id)\t\(.revision)\t\(.bindingKey)"'
```

```bash
curl -sS -X POST "$BASE/ontologies/$ID/publish" -H 'content-type: application/json' \
  --data "$(jq -n --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" --rawfile bc "$BINDING_FILE" \
    --arg bid "$BINDING_ID" --argjson brev "$BINDING_REVISION" \
    '{content: $oc, expectedRevision: $rev, binding: {id: $bid, expectedRevision: $brev, content: $bc}}')"
```

**多个绑定**：publish 一次只固化一个。先问用户这次要固化哪一个；其余绑定保持原样（发布本体不会级联清空绑定）。

响应含 `{ontology, version, binding}`。记下 `version.versionNumber`。

`409 REVISION_CONFLICT` 表示本体或绑定在本次操作期间被改动：重新取 `REVISION`（必要时也重取绑定 revision），把差异告诉用户，由用户决定是否重试；**不得**自动重试。

#### 7.7.6 核验与汇报

**草稿回读**：保存草稿后 `GET /ontologies/$ID`，核对完整 `content`、`products` 和 `revision`；带了绑定再 `GET /ontologies/$ID/bindings`，核对对应绑定的 `content` 与 `revision`。服务端重排 YAML 时按语义核对，不按字符串。草稿不产生版本，不要按版本接口核对。

**发布回读**：

```bash
curl -sS "$BASE/ontologies/$ID/versions/<versionNumber>"
```

逐项核对并在汇报里写明：

- 版本 `content` 解析出的 `version:` 等于 `VERSION`
- 有绑定时 `bindingSnapshot.bindingKey` 等于 `BINDING`
- 有绑定时 `bindingSnapshot.content` 解析出的 `version:`（即 `boundOntologyVersion`）等于 `VERSION` —— 这是服务端强制改写的结果，证明绑定确实钉到了该版本
- `bindingSnapshot` 为 `null` 当且仅当本次有意不绑定

汇报内容：本体 `NAME@VERSION` 的状态（本次发布 / 已存在一致跳过 / 用户授权覆盖）、平台 `id`、`versionNumber`、绑定名、类绑定数、关系绑定数、本地文件路径，以及浏览链接。**不输出** token、连接串或任何数据源凭证。

**给用户的浏览链接**：单独占一行，写成 Markdown 超链接，方括号和圆括号里是同一个完整 URL。不要放进反引号，不要写成同一行的「链接：http://...」。这样用户才能直接点击，用浏览器打开。端口取仓库根 `.dev.local.ports` 的 `web` 字段（缺省 `3091`，见 §0.1）。把 `ID` 换成平台返回的 id 后，这一行是：

[http://localhost:3091/?ontology=ID](http://localhost:3091/?ontology=ID)

#### 7.7.7 失败语义

- 任一请求非 2xx 且不属于 §7.7.4 的预期分支：报告精确命令、HTTP 状态码、响应里的 `code` / `message`。
- **不得**声称已发布。本轮修订未发布。本地文件保持原样，暂定版本按 §7.9 恢复。不因发布失败自动跳过确认门，也不自动进入下一阶段。
- 写请求不自动重试；网络错误或超时先 `GET /health` 诊断，再让用户决定。

#### 7.7.8 保护清单

- 不自动重试 `POST` / `PUT`。
- 不自动递增版本号，**例外**是 §7.9 的建模循环：当前 `version` 已被占用、用户又没有明确要求保留该版本号时，按补丁号加一。
- 不把「确认交付」当作「同意覆盖同名版本」。
- 不在探活失败或非预期状态码时继续下一步。
- 不把比对放宽成「忽略所有差异」；只允许 `aol-eq.mjs` 内置的规范化。
- 不把「本地 `aol-validate` 0 ERROR」当作「服务端已放行」——publish 会连库核对列。
- 不声称 publish 已核对 `relationshipBindings` 或 `props` 的列。
- 上传前不打印、不持久化任何凭据。

### 7.9 建模循环中的发布

本节决定「这一轮展示给用户的修订要不要发布、用哪个版本号、带不带绑定」。真正的 HTTP 请求仍走 §7.7.2 起的步骤。内部修正和复跑不进入本节。

> **编辑模式**：不进入本节的发布触发（第 1–4、9–10 步），只复用第 5–8 步的等价比较、版本号选择与改号后重新校验；编辑模式的默认写入是草稿，见 §2.1。

1. 用户本轮说了「先不发布」「不存」或「先不存」：跳过发布，说明未发布，保留本地文件。用户之后接受该轮修订或确认交付时，重新从本节第 2 步开始，除非当时再次要求不发布。
2. 按 §7.7.1 探活。健康检查不是 200：请用户按 §0.1 启动平台，不继续创建或发布。
3. 对本轮要提交的本体文件运行 `aol-validate`。有 ERROR 则不发布，说明原因，草稿仍展示。下一轮变为 0 ERROR 后再进入本节。
4. 决定本次请求带不带绑定：
   - 还没有绑定文件：省略 `binding`，版本记为有意不绑定。
   - 已有一份绑定文件：本体和该绑定都须为 0 ERROR，否则不发布，并说明绑定已对不上这次本体修改。只有该本体在平台上零条绑定时，才使用 §7.7.5「带绑定且该本体尚无绑定」的无 id 请求体。这个绑定键已经在平台上时，使用 §7.7.5「带绑定且该本体已有绑定」的请求体（绑定 id、绑定 revision、绑定内容），避免新版本的 `bindingSnapshot` 变成空。平台上已有其他绑定、而这个绑定键不在平台上时，停下来问用户要发布哪一份；这种情况下不要发送无 id 请求体，因为服务端会返回 `409 REVISION_CONFLICT`，而 §7.9 禁止自动重试。
   - 已有多份绑定：先问用户这次固化哪一份。未得到回答前不发布。其余绑定保持不动。
5. `GET /api/ontologies/:id/versions` 的 `head` 为 `null`，或平台上还没有这个本体：不做等价比较，进入第 7 步。
6. `head` 存在时，在改版本号之前用 `aol-eq` 比较本地本体与 head 的 `version.content`。本次带绑定时，再比较本地绑定与 head 的 `bindingSnapshot.content`。head 没有绑定快照且本次不带绑定：绑定一侧视为等价，不对空内容运行 `aol-eq`。head 没有绑定快照且本次带绑定：不等价。本体比较退出码为 0 且绑定一侧也等价：不升版本、不再发布，按 §7.7.6「给用户的浏览链接」给出可点击链接。`aol-eq` 退出码为 2 或 3：停止，不得当成一致，不得发布。`aol-eq` 会比较 `version` 与 `boundOntologyVersion`，只有版本字符串不同也算有变化。
7. 确定版本号。文件没有 `version` 时写成 `0.1.0`。用户已经指定版本号，且已发布版本里没有这个值，就用用户指定的值。已发布版本里已经有这个 `version` 时：用户本轮明确要求保留该版本号，则停在 §7.7.4 的两条路，未同意不发布；否则把补丁号加一，直到没有占用。只接受 `主.次.补丁` 三段非负整数。`0.1.0` 变为 `0.1.1`，`0.1.9` 变为 `0.1.10`。需要加号但当前值不是这种形式：停下来问用户，不自行改写。新值写回本体 `version`；本次带绑定时，把同一个值写入 `boundOntologyVersion`。版本数超过 20 时，只核对 head，并在汇报里写明「更早版本未逐一核对」。

本次尝试写入的版本值是暂定的。第 8 步不是 0 ERROR、后续请求没有成功，或在成功发布之前停下时，把本体 `version` 恢复为本次 §7.9 尝试之前的值；本次尝试改过 `boundOntologyVersion` 时，也把它恢复为尝试之前的值。不要把未发布的补丁留在文件里。不要回退用户已经看到的其他建模修改。

8. 只改了版本号之后，重新运行 `aol-validate`。本体以及本次包含的绑定仍是 0 ERROR 才继续。
9. 从 §7.7.2 继续：没有本体记录就新建，核对 `ontologyKey`，然后按 §7.7.5 发布。新建后 `ontologyKey` 与文件中的 `ontology` 不一致时停止，报告实际名字，不发布绑定。
10. 按 §7.7.6 核验并汇报。浏览链接按 §7.7.6「给用户的浏览链接」写成可点击的 Markdown 超链接，使用本次平台 id。

绑定第一次发布时，即使类和关系没有变化，第 6 步也会因绑定不同而继续。例如本体已发布为 `0.1.1`，这次使用 `0.1.2`。

`409 REVISION_CONFLICT`、网络错误或超时：不自动重试。冲突时说明本体或绑定在此期间被改过。网络问题时先做健康检查，再由用户决定是否重试。

## 8. 建模规则

> 本节是所有建模规则的唯一完整表述。Stage 各段引用本节，不再重复规则内容。

### 8.1 领域本体构建核心原则

> 浓缩自 `references/core-principles-for-constructing-the-domain-ontology-data-model.md`（16 条原则全文 + 实例化决策框架）。按原则名引用，不依赖源文档编号。多数原则已由本节约 8.2–8.8 与各 Stage 实现，只有「身份与生命周期」「时间维度」「实例化决策」需按下方新增指引主动应用。

| 原则 | 简要说明 |
|---|---|
| 领域边界 | 明确本体描述什么领域、不描述什么，控制领域范围 |
| 概念独立性 | 概念因领域语义而存在，不因数据库有表而存在 |
| 分类适度 | 分类为表达稳定语义、避免过度分类；AOL 无类继承，分类语义用普通关系或枚举表达（§8.8） |
| 类与实例分离 | 严格区分 Class 与 Instance 两个层次 |
| 关系优先 | 先识别核心关系、再补属性；关系是领域知识骨架 |
| Relationship 与 Data Property 区分 | 区分实体间关系（实体→实体）与数据属性（实体→数据值） |
| 语义明确 | 关系名称与方向语义清晰、无歧义，可被机器理解 |
| 属性 vs 实体 | 具独立语义的对象（国家/品牌/分类）建模为实体，不塞成字符串 |
| 复用标准本体 | Reuse before reinvent：优先复用/对齐成熟标准本体与通用词汇 |
| 开放世界 | 未声明不等于不存在（开放世界）；§8.4 的 NOT NULL→required 仅作机械起点，语义以业务复核为准 |
| 约束与逻辑一致性 | 描述「什么情况下合理」，用基数/domain/range 约束保证一致 |
| 业务规则与本体分离 | 不把业务逻辑塞进模型结构，规则独立分层表达 |
| 可扩展性 | 模型支持业务持续演进，用结构扩展而非写死逻辑 |
| 语义与技术解耦 | 领域本体、业务规则、数据实现三层分离，各司其职 |
| **身份与生命周期** | 核心实体考虑业务/系统/全局/外部 ID，处理跨系统身份映射 |
| **时间维度** | 关系与属性可能随时间变化，考虑 validFrom/validTo 等时态建模 |
| **实例化决策（instantiable）** | 类是否物化为实例按业务价值判定；海量交易/事件数据默认不直接全量物化，概念类标 `instantiable: false` 只查不物化 |

**新增指引**（现有规则未覆盖，建模时主动应用）：

- **身份与生命周期**：核心实体类确保含稳定唯一标识属性（`id`/`code`）；涉及多系统/多平台身份（如多来源 orderId）时考虑全局标识属性；缺失则标 `# TODO: 待确认唯一标识`。
- **时间维度**：领域涉及时态（价格/状态/汇率等随时间变化）时，提示是否建模时态属性（`validFrom`/`validTo` 等）或状态类，标 `# TODO` 交用户定夺。
- **实例化决策（instantiable）**：对每个类判定是否物化——需推理/跨域关联/知识沉淀且数量可控（客户、供应商、设备、组织架构、标准分类）→ 物化（默认）；纯过程性/瞬态/海量事件数据（订单明细、日志、传感器流）→ 概念类标 `instantiable: false`，保留绑定供直查；孤立标量 → 数据属性或枚举。存疑项标 `# TODO` 纳入「关键推断点」。`instantiable` 默认 true；`false` = 可绑定直查不物化（aol-instantiate 跳过）；概念类可作关系绑定端点，含概念类端点的边整条不物化（结果标 `query_only`），绑定保留完整 JOIN 语义；语法见 agent-ontology-language §4.4。

**方法论参照**：源文档另有「7 个问题」「15 步检查清单」作为骨架检查参照，四层本体架构供领域需要模块化拆分时参考——skill 默认单文件交付；类平铺无继承（§8.8），不强制引入。

### 8.2 中文 displayName 与 description

- 本体顶层 + 每个类 + 每个关系：写中文 `displayName`（术语名保持英文不变，displayName 只负责"给人看"）
- 每个属性：写一行中文 `description` 表达字段语义；属性**不加** `displayName`
- 中文名来源优先级：资料/DB 注释 → 用户对话中的中文术语 → agent 拟名（拟名标 `# TODO`）
- 关键类可加多行 `description` 传达正式语义；函数（functions）的详细说明写入 `definition`，指标（metrics）的计算口径写入 `guidance`、事实来源与可切维度声明为结构化字段 `facts` / `dimensions`（不再只靠 guidance 散文承载），评判标准（standards，本体顶层，指标以 `judgedBy` 引用）的档位与阈值规则写入其 `definition`，各自的 `description` 保持简要（见 §8.5、§8.6）；函数、指标与评判标准定义内的 `displayName` 均为必填且非空

### 8.3 命名归一化

表/列名若为简称缩写（`emp`、`dept_cd`、`purchase_ord`）**不直接采用**：

- 展开为自然可读英文名：类名 UpperCamelCase（`Employee`），属性名 lowerCamelCase（`departmentCode`），保留完整单词、语义自然
- 展开属推断性内容 → 标 `# TODO: 待确认`，纳入「关键推断点」
- 属性 `description` 注明原 DB 列名（如"对应数据库列 dept_cd"）、类 `description` 注明原表名，便于追溯核对
- 非英文字段名 → agent 拟英文可读名 + `# TODO`（AOL 术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$` 只允许 ASCII）；类 / 指标的别名 `aliases` 不受此正则约束，可用中文（§8.10）

### 8.4 数据库 schema 映射与表角色分类

类型映射：

| 数据库概念 | AOL 映射 |
|---|---|
| 表名 | 类名（UpperCamelCase），`employee` → `Employee` |
| 列名 | 数据属性名（lowerCamelCase），`first_name` → `firstName` |
| VARCHAR/TEXT | `type: string` |
| INT/BIGINT | `type: integer` |
| FLOAT/DOUBLE/NUMERIC/DECIMAL | `type: number` |
| BOOLEAN/BIT | `type: boolean` |
| DATE | `type: date` |
| TIMESTAMP/DATETIME | `type: datetime` |
| ENUM | `type: enum, values: [...]` |
| JSON/JSONB | `type: object` |
| 外键（FK） | 关系（relationship） |
| NOT NULL / PRIMARY KEY | `required: true` |
| UNIQUE | `unique: true` |
| DEFAULT | `default: <值>` |
| CHECK 约束 | `min`/`max`/`pattern` 等（按最接近的 AOL 约束映射） |

**全局梳理两步法**——先整库分析，再定类边界；**1:1 建类仅适用于核心实体表，不是默认规则**。数据库可能存在设计不佳的表（字典表、冗余表、拆分的实体），映射不机械按表边界进行。

第一步：**表角色分类**——遍历全部表，先打角色标签再决定去向：

| 表角色 | 判定特征 | 映射去向 |
|---|---|---|
| 核心实体表 | 描述主要业务对象，有业务主键 + 多业务列 | 1:1 建类 |
| 字典/查找表 | 结构单薄（id+code+name 类 2-4 列）、值域小且稳定、仅被别表以 FK 引用 | 默认收敛为引用方属性的 `type: enum`，`values` 暂列已知值或标 `# TODO: 枚举值取自字典表 <表名>`；若带自引用层次、有独立业务属性、或能力问题需把它当实体查询 → 保留为类 |
| 桥接/关联表 | 仅两 FK、无业务列（多对多连接表） | 映射为关系而非独立类 |
| 系统/冗余表 | 审计/日志/备份镜像（`_bak`/`_history`/`_log`）、纯汇总统计表、系统配置表 | 剔除不建类，草稿中列出「已剔除表 + 原因」 |

第二步：**跨表概念模式识别**——全库视野下识别同概念表组：

| 模式 | 识别特征 | 处理 |
|---|---|---|
| 1:1 扩展拆分 | 两表共享同一业务主键，一主一增补属性 | 默认合并为一类（属性并集，类 `description` 注明来源表清单）；扩展属性若可独立成概念 → 标 `# TODO` |
| 主从 1:N 拆分 | `xxx_head`/`xxx_detail` 前缀，明细表含指向主表的 FK | 不合并；识别为两个实体 + 1:N 关系 |
| 同义概念重复 | 表名含义重复或前缀重复（`employee` vs `hr_emp`） | 去重/合并，保留语义更全者，其余作别名注释 |
| 模块前缀 | `hr_employee` 这类模块名作前缀 | 剥离前缀（→ `Employee`） |
| 判别列 | 表内 `type`/`kind` 列区分不同实体角色 | 不擅自拆类；标 `# TODO`，审查时由用户定夺（enum 值 or 分类关系，见 §8.8） |
| 宽表多概念 | 一张表大量可空列，疑似多概念混装 | 不擅自拆分；标 `# TODO`，列出疑似拆分的候选概念供用户确认 |

处理原则：**有据可依的（模块前缀、1:1 合并、冗余剔除）直接做并标 `# TODO` 待确认；需业务判断的（判别列、宽表拆分）只列推断点交用户定夺。**

### 8.5 函数定义 functions（可选）

`functions` 声明类暴露给智能体的**调用接口（函数）定义**：入参与返回值不拆结构化 schema，调用签名与业务约束收敛为多行 Markdown 纯文本 `definition`（承载调用类型 / 接口签名 / 调用说明 / 约束），适配外部服务库提供的繁杂多变接口。带前置/后置条件的动作（STRIPS 风格）属于 P2 `actions`，不在当前范围。`methods` 与结构化 `input`/`output` 已随 AOL v0.4 废除，残留键由 JSON Schema 报结构错误。

仅当 Stage 4 用户确认需要时建模。每个函数必填 3 字段：`displayName`（非空，对齐类/关系命名规范）、`description`（简要描述）、`definition`（多行 Markdown 详细定义）；函数名（map 键）遵循术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$`。示例：

```yaml
functions:
  countOpenTickets:
    displayName: 统计未结工单
    description: 统计该服务级别下未结工单数量
    definition: |
      # 功能定义说明

      ## 调用类型

      直接调用客服工单服务的统计接口

      ## 调用接口

      count_open_tickets(service_level_id: string, urgent_only: boolean) -> integer

      ## 调用说明

      统计该服务级别下状态为 open 的工单数。

      ## 约束

      仅统计状态为 open 的工单；返回 0 表示无未结工单。
```

`functions` 在类内、`metrics` 在本体顶层（见 §8.6），两者互不引用：metric 不写 `uses:`，function 不写 `computes:`。类内同名互斥规则 R52 已随 AOL v0.7 指标顶层化删除；指标名与标准名现与类名、关系名同一命名空间（R10 四方唯一）。

### 8.6 指标定义 metrics 与评判标准 standards（可选）

`metrics` 是**本体顶层字段**（指标名 → 指标定义），不在类内。指标描述「能回答什么量、从哪些业务过程算、能按什么切」，智能体用它判断统计分析口径；真正去调外部服务库，仍走类内 `functions`（见 §8.5）。

指标是模块级术语：规范身份为 `<ontology>:<metricName>`，与类名、关系名、标准名**同一命名空间**，四者不得重名（语义规则 R10）；跨本体引用用 `Prefix:Metric`（`Prefix` 来自 `imports`），标准的跨本体引用在 `judgedBy` 中用 `Prefix:Standard`。

指标名（map 键）遵循术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$`，不得使用内置数据类型关键字。建议使用**名词**（如 `throughput`、`cycleTime`、`defectRate`），与动词式的函数名区分。

仅当 Stage 4 用户确认需要时建模。每个指标必填 4 个字段（另有可选子结构 `dimensions` / `derivedFrom` / `judgedBy`，见下）：
- `displayName`：指标的人类可读显示名（string，`minLength: 1`，非空，无回退）；
- `description`：一句话简要描述（string，概括这个量是什么）；
- `guidance`：多行 Markdown 纯文本计算指南（string，承载口径、维度与注意事项）；
- `facts`：事实类引用（string[]，至少 1 项、不重复）——这个量从哪些业务过程（事实类）计算。复合指标同样必填 `facts`，列出它最终依赖的全部事实类。

可选字段：
- `dimensions`：维度引用（string[]，不重复）——可切分 / 过滤的类或数据属性，**封闭列表**；
- `derivedFrom`：基础指标引用（string[]，不重复）——该指标由哪些指标组合而来（复合指标）；
- `judgedBy`：评判标准引用（string[]，不重复）——该指标由哪些顶层标准评判（见下方评判标准段）；
- `aliases`：术语别名（string[]，至少 1 项、不重复）——指标的同义词 / 简称 / 行话，仅检索与呈现，规则见 §8.10。

引用写法：

| 字段 | 允许形式 | 例子 |
|---|---|---|
| `facts` | `Class` / `Prefix:Class` | `Cycle`、`Sales:Refund` |
| `dimensions` | `Class` / `Class.property`，均可带 `Prefix:` | `Station`、`Cycle.starttime` |
| `derivedFrom` | `Metric` / `Prefix:Metric` | `throughput` |
| `judgedBy` | `Standard` / `Prefix:Standard` | `attainmentGrade`、`Shared:gradeLevel` |

`Class.property` 中的 `property` 必须是该类的数据属性（不能是关系名）。带前缀的引用指向导入本体，校验器不加载被导入本体、不检查其存在性。

`guidance` 建议包含以下 5 个小节（规范建议，schema 与 validator 不做章节拆分和强制校验）：
1. 回答什么问题
2. 计算方法
3. 分析维度
4. 约束或注意事项
5. 例子

维度语义：
- **封闭**：只有 `dimensions` 列出的维度才能用来切分或过滤该指标；未列出的维度，智能体应说明当前口径不支持，而不是自行推导；
- **可任意组合**：列出的维度之间可自由交叉（如 `Line` × `Shift` × `ProductModel`）；
- **未写 `dimensions`**：指标只支持整体值；
- **连接路径不结构化**：从事实到维度的连接路径由智能体沿 `relationships` 推导；特殊口径写在 `guidance`；
- **复合指标**：`dimensions` 显式声明、不从基础指标继承，且必须是各基础指标 `dimensions` 交集的子集。

维度层级（不新增语法，按两条规则处理）：
- **时间层级由数据类型推导粒度**：维度引用 `date` 数据属性自动支持 年/季/月/周/日，`datetime` 另加 小时。非自然日历（财年、财月、班次、以 8:00 为界的生产日等）不推导，须显式建模为类或属性并列入 `dimensions`；粒度限制写在 `guidance`「约束或注意事项」；
- **实体层级逐层列出**：跨类层级由 `relationships` 表达（如 `containsStations`：Line → Station），允许哪几层就列哪几层（如 `[Line, Station, Asset]`）；同类内层级用属性维度表达（如 `Region.province`、`Region.city`）；上卷 / 下钻路径由智能体推导。

**可加性**：比率、平均值类指标不能由下层结果直接相加或相平均得到上层结果，必须回到事实重算；此类指标须在 `guidance`「约束或注意事项」中写明。

可选的 `judgedBy` 引用本体**顶层评判标准**，声明这个量算出来之后，什么取值算好、什么算坏。评判标准是 `guidance` 的互补项——`guidance` 讲怎么算，标准讲怎么判。仅当用户表达出「这个值多少算好/算差」的业务口径（等级线、达标线、告警线）时才补；没有这个口径就整体跳过（`judgedBy` 缺省合法）。

`standards` 是**本体顶层字段**（标准名 → 评判标准定义），与 `metrics` 平级。标准是模块级术语：规范身份为 `<ontology>:<standardName>`，与类名、关系名、指标名同一命名空间（R10 四方唯一）。标准名（map 键）遵循术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$`，不得使用内置数据类型关键字，建议使用**名词**（`gradeLevel`、`passLine`）。一个指标可 `judgedBy` 引用多条标准；一份标准可被多个指标引用——共享一份定义，改口径只改一处；顶层标准名唯一，不再存在「同名标准在不同指标下各挂一份」的形态。未被任何指标引用的标准语法合法，但不主动产出无引用的标准。每个标准必填 3 个字段：
- `displayName`：标准的人类可读显示名（string，`minLength: 1`，非空，无回退）；
- `description`：一句话说明这套标准在判什么（string）；
- `definition`：多行 Markdown 纯文本评判规则（string，承载档位 / 阈值 / 分级）。

`definition` 建议包含以下 4 个小节（规范建议，schema 与 validator 不做章节拆分和强制校验；缺节、节名不同、只有一段话、空串均合法）：
1. 适用范围
2. 分档
3. 边界与例外
4. 例子

硬规则与边界：
- **命名空间（R10）**：类名、关系名、指标名、标准名四方两两不得重名（违反由 aol-validator 报 ERROR）；类内 `functions`/`metrics` 互斥规则 R52 已随 v0.7 顶层化删除；
- **引用规则（R53–R58）**：`facts` 本地引用必须是已声明类（R53，ERROR）；`dimensions` 本地引用必须是已声明类或其数据属性（R54，ERROR）；`derivedFrom` 本地引用必须是已声明指标，不得自引用、不得成环（R55，ERROR）；复合指标的 `dimensions` 必须是各本地基础指标 `dimensions` 交集的子集（R56，ERROR）；复合指标的 `facts` 应覆盖各本地基础指标 `facts` 的并集（R57，WARNING）；`judgedBy` 本地引用必须是顶层 `standards` 已声明的标准（R58，ERROR），带前缀引用不检查存在性；
- **不互相引用**：metric 不写 `uses:`，function 不写 `computes:`；指标通过 `judgedBy` 单向引用标准；计算口径统一写入 `guidance`，评判口径写入被引用标准的 `definition`；
- **评判标准的归属（硬规则）**：`standards` 是本体顶层字段——类定义、关系定义、function 定义、metric 定义内写 `standards`，由 JSON Schema 按未知属性报结构错误（内嵌形态已随 AOL v0.7 删除）；
- **评判标准不求值**：语言层不给标准任何可执行语义——不定义区间开闭、不定义比较运算、不定义单位与缺测值处理，也不由工具计算等级；阈值怎么写，语义就止于那段文本；
- **评判标准不引用**：标准之间不互相引用，标准也不引用其他术语；
- **下游边界**：指标及其评判标准不进数据绑定、不物化（ABox）、不参与本体推理。

示例（产线域；`Cycle` / `Station` / `Shift` 为已声明类，`starttime` 为 `Cycle` 的数据属性——否则 R53 / R54 报 ERROR；`judgedBy` 引用的标准必须在顶层 `standards` 声明——否则 R58 报 ERROR）：

```yaml
ontology: factory.production
version: 1.0.0

classes:
  Line:
    displayName: 产线
    functions:
      get_top_takt_problems:
        displayName: 获取产线top k的节拍问题动作组
        description: 获取产线top k的节拍问题动作组
        definition: |
          # 功能定义说明
          ## 调用类型
          直接使用external-metrics 库的接口
          ## 调用接口
          get_top_takt_problems(shift: Shift, k: integer) -> [Group]
  Cycle:
    displayName: 节拍记录
    description: 一次生产节拍的完工记录（事实类）
    properties:
      starttime: { type: datetime, required: true, description: 本次节拍开始时间 }
  Station:
    displayName: 工位
  Shift:
    displayName: 班次

metrics:
  throughput:
    displayName: 产量
    description: 好品数；产线 / 工位各层级按 PayPoint 口径汇总
    facts: [Cycle]
    dimensions: [Line, Station, Shift, Cycle.starttime]
    guidance: |
      # 产量计算指南

      ## 回答什么问题

      - 某产线 / 某工位在某个班次下的产量
      - 某产线某个班次中每小时的产量
      - 某产线在某月或某年的产量

      ## 计算方法

      产量按 Cycle 的好品数汇总。各层级汇总口径：产线按其下 PayPoint 工位的好品数汇总；工位按其自身好品数汇总。

      ## 分析维度

      - 层级：Line / Station（实体层级逐层列出）
      - 班次：Shift
      - 时间：自然时刻（含每小时）用 Cycle.starttime（datetime 自动支持年/季/月/周/日/小时）

      ## 约束或注意事项

      仅统计好品数，废品不计入产量。以 8:00 为界的生产日属非自然日历，不自动推导——按 Shift 切分，不要用 Cycle.starttime 的日历粒度。

      ## 例子

      查询一工厂冲压一线下当前班次的总产量。
    judgedBy: [attainmentGrade]   # 可选

standards:
  attainmentGrade:
    displayName: 产量达成等级
    description: 按班次目标产量划分的达成率评判标准
    definition: |
      # 产量达成等级评判

      ## 适用范围

      产线产量 throughput 相对该班次目标产量的达成率。

      ## 分档

      - 达成率 < 90% → 未达标
      - 90% ≤ 达成率 < 100% → 接近达标
      - 达成率 ≥ 100% → 达标

      ## 边界与例外

      该班次目标产量缺失时，该班次不参与分档。

      ## 例子

      某班次目标 1200 件、实际 1140 件，达成率 95% → 接近达标。
```

### 8.7 关系声明

- **一个关系一对端点（硬规则）**：`from`/`to` 均为单值 `refString`，不接受数组；一个关系名恰好对应一对 (来源类, 目标类)。数组端点与 `pairs` 键已随 AOL v0.3 删除，残留由 JSON Schema 报结构错误
- **全局声明（硬规则）**：关系（无论几个类使用）一律在 `relationships` 中全局声明；类 `properties` 不定义也不引用关系——就地关系已随 AOL v0.5 删除，`type` 写类名或省略 `type` 均由 JSON Schema 报结构错误
- **类属性只写数据属性**：类 `properties` 每项必填 `type` 且只能是数据类型关键字（十类之一）；数据属性的基数用 `minCount`/`maxCount` 表达，`cardinality` 只属于关系定义
- **边属性（可选）**：关系自身携带的附加数据（如雇佣关系的入职日期、角色）写在关系定义的 `properties` 下，结构同类属性约束——每项必填 `type`，可用 `description` / `required` / `minCount` 等；不填时关系是纯连接。先把附加数据当边属性，只有边具备独立身份/生命周期、需要再挂关系或属性较多时才升格为独立类，不要为一个标量属性造类。绑定经 `relationshipBindings.<rel>.props` 映射到同拓扑资源列（§7.3），独立边实体表暂不支持。
- `to` 应对值域有实际约束，不指向与关系语义无关的宽泛类
- **多组合按语义拆分**：同一语义边在不同 (from, to) 组合下基数或语义不同（如 `hasPaypoint` 在 `Line → Station` 一对多、`Station → Asset` 一对一）→ 按语义拆成多个关系（如 `hasStationPaypoint` / `hasAssetPaypoint`），各写各的 `cardinality`/`description`/`displayName`/`properties`；同一对类允许多条关系并存
- **单方向声明（硬规则）**：一个业务关系只声明一个方向，禁止为同一语义边声明第二个（逆）关系名，datasource binding 一个 FK 只能绑定一个方向，逆关系会成为孤儿；反向查询由查询层反向遍历提供（如 tbox `GET /classes/{class}/references`），不因能力问题反方向提问而新增关系。
- **方向选择**：优先贴合主能力问题的自然读法；DB 派生时默认外键方向（子表→父表），与能力问题读法冲突时标入「关键推断点」。对称关系（`friendOf`、`adjacentTo`）天然单方向，无需逆。
- 每个关系写中文 `displayName`（见 §8.2）

### 8.8 类分类与重构

AOL 类全部平铺：v0.3.0 起 `subclassOf`/`abstract` 已删除，残留键由 JSON Schema 报结构错误。分类语义用普通 `relationships` 表达（同一套单值 from/to，见 §8.7），稳定封闭、无独立属性/关系的区分用枚举属性（§8.9）。公共属性在每个类上显式写全——同名属性是两份独立约束，互不影响。Stage 4 重构请求（合并重复类、消除重复声明、拆分职责过重的类）通过合并/拆分类本身完成，不引入父类。

### 8.9 类 vs 属性值决策

AOL 是纯 TBox（schema-only）语言（v0.3.0+），不含实例语义，所有领域概念均建模为类。需要表示具体实体时，通过带唯一标识属性（如 `id`、`code`）的类来表达。对某个区分（如"在职/离职"）：

- 对其他类/关系没有特殊约束或独立属性 → 建模为**枚举属性值**（`type: enum`）
- 有独立属性或参与不同关系 → 建模为**独立类**

### 8.10 术语别名 `aliases`

`aliases` 是类与指标的**可选**术语别名列表（同义词 / 简称 / 行话，如「标准销量」也叫「标销」），对标 SKOS `skos:altLabel`，只服务检索命中与呈现层同义词提示。

- **可写位置**：仅类与指标；关系、函数、评判标准、属性约束内写了由 JSON Schema 按未知属性报错；
- **结构**：`string[]`，至少 1 项、不重复、每项非空；任意 UTF-8（中文可用），不裁剪空白；`aliases: []` 非法；
- **仅别名（硬规则）**：别名不可作引用名——`facts` / `dimensions` / `derivedFrom` / `judgedBy` 及跨本体引用一律写规范术语名；别名不进 R10 四方命名空间（不参与类/关系/指标/标准撞名检查）、不参与推理、不进 `displayName` 回退链、不进数据绑定；
- **采集姿态**：Stage 3 生成类时，从用户术语、简称、行业行话提出候选别名（不确定标 `# TODO`），用户可整体跳过；Stage 4 确认指标时顺带提议指标别名，不另起一轮提问。

```yaml
classes:
  Employee:
    displayName: 员工
    aliases: [职工, 雇员]        # 类可用
# 指标同理：metrics.<metricName>.aliases（如 [标销, 标准销售量]）
```



## 9. 处理不确定性

当用户的回答不明确时：

1. 给出你的理解和推理，然后确认
2. 提供 2-3 个可能的选项，说明差异
3. 暂时无法确定的，用 `# TODO` 注释标记，后续迭代补充——允许不完整，禁止不准确

## 10. 技能协作

本技能只保留五阶段构建过程、确认门、回退和交付编排；进入相应阶段时实际加载 companion skill，不凭记忆复制其规范：

- `agent-ontology-language`：本体字段合法值、数据类型、约束、命名、关系、边属性 `properties`、术语别名 `aliases` 和完整 AOL 示例；Stage 4 回退修订本体时也查阅。
- `aol-db`：Stage 2 与 Stage 5 的连接确认、tables/views/schema 探查及必要的只读查询。
- `aol-data-binding`：生成、审查和修订 `datasources`、`classBindings`、`relationshipBindings`（含关系边属性 `props` 映射与概念类端点），以及处理 FK、组合键、bridge/query 等绑定结构。
- `aol-editor`：OntoRaison 使用入口与对象定位；编辑既有本体时由它传入平台、目标、revision 与写入授权，本技能按 §2.1 执行。数据源管理仍归它。
- `aol-virtual-abox`：本体与绑定都已就位、用户要用本体回答单次实例级或单指标级数据问题时查阅——虚拟 ABox（不物化，直接生成只读 SQL 经 `aol-db` 执行）。
- `aol-analyzer`：本体与绑定已就位、用户要基于本体开展多步业务数据分析、指标对比、标准分档评判或沿关系链下钻归因时查阅。
- **校验能力**以 `tools/aol-validator/README.md` 与 `aol-validate` 的实际输出为准（仓库内未做全局安装时用 `npx aol-validate`；本仓没有独立的 `aol-validator` 技能）。规则目录 42 条：19 条本体规则 + 23 条绑定规则，B26 已删除。
- **持久化规范**见本技能 §7.7。服务端写操作的行为以 `apps/api/src/modules/ontology/documentService.ts` 为准。

不要在本技能中内嵌绑定语法全集或 B-rule 目录。需要解释具体 AOL 或绑定规则时，引用对应 companion skill 的当前章节。
