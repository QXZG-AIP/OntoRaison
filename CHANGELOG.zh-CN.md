# 变更日志

本仓库的所有重要变更都记录在此。
格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

English version: [CHANGELOG.md](CHANGELOG.md)

## [Unreleased]

### 变更

- **AOL v0.11.0 时间维度 `timeDimensions`**。指标的时间轴从 `dimensions` 拆出独立字段 `timeDimensions`（`date`/`datetime` 的 `Class.prop` 引用）。校验器新增 R61/R62 并扩展 R56（49 条：23 R + 26 B），与上游 Python 端口逐字一致；编辑器可解析、编辑、级联重命名/删除，并在加载时自动迁移旧文档（本地 date/datetime 引用移入 `timeDimensions`，toast 报告移动数）。客户端校验、关系图、搜索、诊断均覆盖新字段；`timeDimensions` 成为独立口径确认锚点。`aol` 技能包与电商渠道复盘示例同步新写法。

## [0.5.0] - 2026-12-23

GitHub 上的第五个公开发布版本：v0.5 五项功能同时落地——版本对比、本体体检、反向生成、CSV 入库、分析存档与重跑；容器栈与 nginx 按生产部署补齐加固；首次使用引导、安装与升级流程同步完善。

### 修复

- **容器栈无法创建任何非 SQLite 数据源。** compose 栈从未拿到 `DATASOURCE_ENCRYPTION_KEY`，所有需要凭据的数据源写入（MySQL、PostgreSQL、ClickHouse、MongoDB 等）一律 `503 MISSING_KEY`——只有 CSV 导入能用。现在密钥（或 `DATASOURCE_ENCRYPTION_KEY_FILE`）从宿主环境或仓库 `.env` 透传，compose 头部写明生成与备份方法。已在运行中的栈里端到端验证：注入密钥后成功创建 PostgreSQL 数据源（凭据密文存储、响应脱敏）；不注入则 API 仍正确拒绝并返回 503。
- **`npm ci` 失败不再产出坏镜像。** 两份 Dockerfile 用 `;` 串联安装步骤，RUN 的退出码取自末尾的 `npm cache clean --force`——安装失败也会 exit 0，镜像带着不完整的 `node_modules` 照常产出。步骤改用 `&&` 串联，失败即断构建（本次改动自己的首次构建就复现了：npm 源不稳时的 `Exit handler never called!` 现在会中止构建，而不是半成品混过去）。

### 变更

- **compose 栈按部署形态运行，不再像开发玩具。** 两个服务都加 `restart: unless-stopped`；web 容器等待 API 的 Docker 健康检查（`condition: service_healthy`）后才启动，替代原来的裸启动顺序，并自带健康检查让编排方看到真实就绪状态。compose 头部补充密钥要求与网络边界规则（开源版无登录且暴露只读 SQL 端点——端口保持只发布到 127.0.0.1，远程访问必须再套网关）。
- **nginx 按生产资产主机的方式伺服 SPA。**
  - **压缩：** 开启文本资源 `gzip`（编辑器 `Editor-*.js` 实测 3.8 MB → 984 KB，−74%）。
  - **缓存：** 内容哈希命名的 `/assets/*` 获得单一权威头 `Cache-Control: public, max-age=31536000, immutable`；`index.html` 保持每次校验。（刻意不用 `expires`——它会再发一条 `Cache-Control`，两条并存时浏览器取用规则不一致。）
  - **安全响应头：** 新增共享的 `nginx/security-headers.conf`：CSP（`default-src 'self'`，`connect-src` 只放行 api.github.com 的版本检查）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: same-origin`。片段在 server 级和 `/assets/` location 里各 include 一次——nginx 的 `add_header` 继承规则是 location 一旦自己声明任何头就整体切断继承。
  - **上传上限：** 反代路径的 `client_max_body_size` 从 4m 提到 25m，让文档写明的 24 MB CSV/Excel 上传上限不会被 nginx 先一步 413 掉。
  - CSP 已在真实浏览器对着运行中的容器验证：外部脚本与内联事件处理器被 `disposition: enforce` 强制拦截，同时编辑器正常渲染（React、Monaco、画布均不受影响）。

### 新增

- **v0.5 功能集实现**（设计见 [docs/feature-design-2026-12.md](docs/feature-design-2026-12.md)）。五个功能同时落在 API、编辑器、CLI 与技能侧：
  - **版本对比。** 新增 `GET /ontologies/:id/versions/:a/against/:b`，返回两端归一化后的正文（仅格式差异不算改动，与冲突对话框同一规则）。编辑器版本记录支持勾选两版对比，弹出只读双栏 diff（本体与绑定快照两个页签）。
  - **本体体检。** 工具栏新增「本体体检」按钮，把未绑定类、孤儿绑定条目、无标准的指标、悬空 `derivedFrom`、待确认口径、命名警告与未生效版本聚合成一张带健康分的报告（`diagnostics/health.ts`，纯本地计算，零新端点）。
  - **反向生成（P1 欠账）。** 新增 `POST /ontologies/generate/draft`，读取已登记数据源的 schema，产出本体与绑定的**草稿素材**——每个名字都标「待确认」，同名歧义表直接报告而不猜。草稿在展示前先过标准校验器，0 ERROR 才交付。
  - **CSV 入库。** 新增 `POST /datasources/import`（raw body 上传）与 `aol-db import <file.csv>`，经同一共享模块（`@ontology/shared/csvSqlite`，node-only 子路径导出，web 包不引入 `node:sqlite`）把 CSV 变成只读 SQLite 数据源：支持引号字段、转义引号、错行计数、数值列推断、重复表头去重；写盘用临时文件再改名，登记失败会把文件一并清掉。文件模式技能新增一个征得同意的出口：入库并补齐绑定，让重复问题不再回退到临时脚本。
  - **分析存档与重跑。** 新增 `ontology_analyses` 存储（sqlite DDL + mongo schema，双驱动契约测试），保存分析的问题、本体版本、数据源、逐条 SQL 与结果摘要——不存全量结果集。`POST /ontologies/:id/analyses/:id/rerun` 只读重跑存档 SQL 并逐单元格报告差异；重跑绝不覆盖基线。编辑器新增「分析存档」页签；`aol-analyzer` 新增收尾一步，征得同意才存档、一次最多问一次。
- **v0.5 功能的编辑器入口与重跑闭环。** 数据源页新增「从文件导入」对话框（工具栏按钮 + 空态文件卡片可点），驱动 `POST /datasources/import`；工作区空态新增「从数据库生成」向导（选数据源 → 覆盖预览 → 建草稿，不自动发布），驱动 `POST /ontologies/generate/draft`；「分析存档」页签接上之前闲置的重跑接口，逐单元格渲染差异（「结果一致」有独立文案）；analyzer 技能补上**读取**侧——问题带对比意味（「为什么变了」「跟上个月比」）时先查存档并重跑，回答结构为结论 → 逐条差异 → 可比性声明，报告模板第 6 节拆成新存档与重跑对比两种形态。
- **指标试算**。指标编辑器新增「试算一次」：按虚拟 ABox R3a 语义从本体+绑定生成一条只读聚合（首个已绑定 facts 类为 FROM、`Class.prop` 维度进 GROUP BY），走既有只读查询端点执行并预览前 20 行——保存前先看看数字对不对。生成器（`@ontology/shared/metricSql`）是纯函数、自带单测；无绑定时按钮退化为提示，无数值列时回退 COUNT 并有专门报错。 无维度分组的 SUM/COUNT 只有一个数，结果渲染成带「试算结果」标签的大数字卡片而非一格表格；analyzer 技能在用户改指标口径时提一次这个按钮。
- **查询审计环**。每条只读 SQL 执行都进进程内环形日志（容量 200、SQL 截断、失败保留错误码），`GET /datasources/_query_log` 最新优先、支持 `?datasource=` 过滤。无鉴权查询端点从此可观测；重启即清空是有意设计——需要持久审计行的部署应在网关层落盘。
- **失败路径不再静默**。重跑失败、删除存档失败各自有 toast（此前 `onError` 只清状态，专用文案没人用）；版本对比加载失败从死胡同 toast 改为可恢复卡片（重试 + 关闭）；删除正在展示的存档会同步收起重跑面板；分析存档页签 5 秒轮询，智能体存档后无需手动刷新；体检读取编辑器当前展示的同一份绑定草稿；调用方自带的分析摘要入库前按计算形态收口。
- **路线图与 v0.5 功能开发设计**。新增 [docs/ROADMAP.md](docs/ROADMAP.md) / [docs/ROADMAP.en.md](docs/ROADMAP.en.md)，按「用户价值 ÷ 工作量」排出下一版的五个功能：文件入库与自动绑定（Excel/CSV → 长期数据源）、版本对比（Diff）、本体体检、反向生成（读库 → AOL 草稿，即 `DEVELOPMENT.md` 挂了很久的 P1）、分析存档与重跑。新增 [docs/feature-design-2026-12.md](docs/feature-design-2026-12.md) / [docs/feature-design-2026-12.en.md](docs/feature-design-2026-12.en.md)，逐个功能给出完整开发设计：现状与缺口、目标与明确的非目标、数据形状与 API 端点、API / 编辑器 / 技能三侧落点、验收标准与交付顺序。设计文档与开发指南均已互相链接。
- **首次启动引导**。首次使用且没有可用本体时，入口技能先做一轮引导再进入分析：识别工作区类型（只看项目顶层一层：代码仓库 / 数据文件夹 / 空目录）并给出对应行动点；用一句话向用户确认「这个项目是干嘛的」（读 README、包清单等，最多 3 个文件各前 100 行，不递归扫描）；问一次用户身份（老板/经营者、运营、财务、产品/项目、数据/技术或自说）；然后按确认后的语境与身份，由 AI 起草业务逻辑图（本体）骨架——实体 ≤ 6、指标 ≤ 6、评判标准 ≤ 3，每条标推断与依据，用户只做确认/改/删，不做填空（AI 扩容、人类判断）；未逐项确认也不阻塞，按草稿继续建档，未确认项标「待补充」。骨架作为建档基线交给 `aol-creator`，初算结果再对其增改。话术见新增的 `skills/aol/references/onboarding.md`；`SKILL.md` §1.1 新增第 0 步、`first-run.md` 与 README 同步。
- **项目级安装（`--project <业务项目目录>`）**。安装器可把 `aol` 技能包装进某个业务项目，而不是全局宿主根：只写 `<项目>/<projectRoot>/skills/aol/` 与机器本地的 `.ontology-checkout` 指针，不装共享 CLI 启动器，事务目录放在项目内（成功后自动清理），并拒绝把 OntoRaison 仓库本身或其内部目录当作目标。官方文档写明项目级技能目录的宿主支持：`claudecode`（`.claude`）、`cursor`（`.cursor`）、`agents`（`.agents`）、`gemini`（`.gemini`）、`copilot`（`.github`）、`pi`（`.pi`）；其余宿主传 `--project` 会被明确拒绝。卸载支持 `--project`，同样只动项目内文件。`AGENTS.md` 补充 agent init 启动说明（装进项目后直接问业务问题，无需重启或刷新），新增 [docs/project-init.md](docs/project-init.md) 提供宿主不自动加载项目技能时的启动片段；README 与开发文档同步。
- **项目数据目录**。项目级安装时，平台数据落在项目内而不是仓库的全局 `data/`：安装器创建 `<项目>/.ontoraison/data/` 骨架并在指针里写入第三行 `project-data:`；`aol` 入口据它用 `node scripts/dev.mjs local --data-dir <目录>` 启动本项目专属的平台实例，SQLite 库（本体、版本、绑定、数据源注册表）、只读数据源文件与端口记录都在项目内，不同项目互不混杂，多个项目可同时各跑一套（端口自动后移）。`dev.mjs --data-dir` 为子进程生成项目 env 文件（`STORAGE_DRIVER=sqlite`、`STORAGE_URL`、`SQLITE_DATASOURCE_ROOT`、`ONTOLOGY_FILES_ROOT`），由 API 在仓库 `.env` 之后加载（新增 `ONTOLOGY_PROJECT_ENV` 通道），项目路径优先；进程与端口记录也移到数据目录（`platform.pid`/`platform.ports`），`stop --data-dir <目录>` 只停对应项目。卸载保留 `.ontoraison/` 里的业务数据；docker 模式不支持项目级数据目录。
- **支持 pi 宿主**。宿主注册表新增 `pi`：用户级技能目录 `~/.pi/agent/skills`（可用 `PI_CODING_AGENT_DIR` 覆盖），项目级目录 `<项目>/.pi/skills`；pi 同时读取 `~/.agents/skills`，自动检测时 `agents` 让位于 `pi`，避免重复加载。
- **版本升级子技能 `aol-upgrade`**。新增第 9 个包内子技能，由 `aol` 入口按用户主动请求路由（「升级到最新版」「检查更新」「有没有新版本」），不做后台检查。`scripts/upgrade.mjs check` 拉取最新 `main`（`origin` 失败时自动改用 Gitee 镜像）并只返回是否有更新与版本号，不改工作区；用户主动要求升级时 `scripts/upgrade.mjs apply` 直接升级到最新 `main`，直接覆盖本地代码修改：先停止正在运行的 local 平台，把 SQLite 数据库备份到数据目录的 `.upgrade-backups/`，再调用现有安装器完成依赖、构建与技能包更新；安装失败时把代码回滚到升级前提交。面向用户只报告升级是否成功和当前版本号。项目级安装只更新项目内技能目录与数据目录，用户级安装自动检测并更新宿主；Docker 栈需按文档手动重建镜像。README、开发文档、`AGENTS.md` 与入口路由同步更新。

### 变更

- **唯一入口技能 `aol`**：`aol-editor` 更名为 `aol`，成为首次使用、打开编辑器、功能问答和对象定位的唯一入口。其余 8 个技能作为子技能随 `aol` 包分发，各自保留原有触发词。安装器在安装与卸载时按名单删除旧的 `aol-editor`、早期 `ontology-*` 以及归并前的 8 个子技能目录；`skills/aol` 若不是本安装器写入（目录内没有 `.ontology-checkout`），安装与卸载都会保留并提示，要覆盖需加 `--force`。
- **技能归并为单一安装单元**：9 个技能目录合并为 1 个 `aol` 技能包，8 个子技能移到 `skills/aol/subskills/<名字>/`（各自保留 `SKILL.md`、`references`、`templates`），`aol-eq` 脚本移到 `skills/aol/scripts/`。子技能不再被宿主注册为独立技能：入口 §9 用路由表把子技能名解析成包内路径，子技能文档顶部带同一份引用约定。安装器 `MANAGED_SKILLS` 收敛为 `aol`，8 个旧名进入 `LEGACY_SKILLS`，安装与卸载时按名字清理这些旧目录。根探测锚点改为 `skills/aol/SKILL.md`，子技能读取 `.ontology-checkout` 的层级相应调整；`aol-eq` 启动器与测试路径同步。
- **首次使用引导**：新增首启流程，先问业务问题和数据在哪，再给一版初算；把推断出的业务口径明确标成猜测，请用户确认或纠正。确认后的规则存成本体（只有文件时不建绑定）并发布，随后在 `?ontology=<id>` 打开编辑器。问数据位置时使用「业务系统 / 文件 / 同事取数 / 还没有数据」的说法，不出现数据库术语。
- **安装后建议改口**：安装结束提示改为建议直接问一个业务问题（【让我们来一次数据分析吧】保留为可选说法）；`AGENTS.md`、README 与开发文档统一为同一句话。
- **未检测到宿主时的退出码**。自动检测不到宿主时，退出码从 `0` 改为 `1`，并在安装 npm 依赖或构建项目之前退出。仅准备平台的自动化脚本请显式传入 `--no-skills`。需要安装技能时可用 `--tool <host>` 指定宿主。
- **安装验收与回滚**。安装器先暂存并验收新版技能包、仓库指针和共享 CLI 启动器，再替换正式文件并复验。任一环节失败会对本次选中的所有宿主执行回滚。恢复中断或受阻时，使用同一安装环境重试会先尝试恢复。安装通过但仍有临时文件待清理时，安装器会给出提示并以状态码 `0` 退出。
- **Windows Node.js MSI 回退安装**。`install.bat` 在一次 PowerShell 调用中下载并运行 MSI，检查安装程序的实际退出码。下载或安装结束后都会尝试清理本次创建的临时下载目录。

### 修复

- **项目级实例固定使用项目内 SQLite**。`dev.mjs --data-dir` 现在向项目环境显式注入 `STORAGE_DRIVER=sqlite`；此前只设 `STORAGE_URL`，如果仓库 `.env` 配置了 `MONGO_URI` 或 `STORAGE_DRIVER=mongo`，API 会自动选择 MongoDB，导致 `STORAGE_URL` 被忽略、项目数据没有落在 `<项目>/.ontoraison/data/`，破坏项目级隔离。
- **隐式唤醒的路由加固**。技能描述是宿主决定「要不要加载这个技能」的唯一依据，所以把 `aol` 的描述补上口语覆盖：用户用大白话问自己的业务数据（业绩、渠道、库存、订单、客户、退款、哪个最赚钱、为什么变了），或直接甩来一份表格要人看，即使没说「本体」「分析」「指标」也加载本技能；同时划清边界——只给建议、不接用户数据的咨询类问题（商业模式、创业点子、内容选题）不走本技能，避免与「帮我看看」这类泛化触发的商业工具箱技能抢答。功能示例原先写死 `/aol` 前缀，而各宿主技能命令写法不同（Claude Code 是 `/aol`，pi 是 `/skill:aol`），等于教用户一个用不了的命令；现在 8 条示例全部改成用户能直接说出口的大白话，README 四步上手改为「不用记命令」并补上各宿主的命令写法，安装后的邀请语加上「万一我没接住，再补一句『用 OntoRaison 分析』」的兜底。
- **Program-level layperson UX upgrade**. The datasource page now puts the documented flow in front of the reader: the form shows a visible **Test connection** button (not hidden in a ⋯ menu), the list shows an inline **Test connection** link next to the status, and a failed test renders a diagnosis card with a plain message, one recovery action, and a collapsible raw detail. The datasource-empty state is a three-option onboarding card (connect a system / hand an Excel file / try practice data) with clear labels and bodies. The form surfaces the API's `hint` on save errors and adds a "not sure which database type?" help line. The workspace empty state replaces the host-specific `/aol` chip with a three-step card: (1) say what you want to know, (2) give data, (3) review the business logic map. The graph view shows a dismissible first-visit hint once per browser: "this is your business logic map — keep asking in chat; come back only to tweak a rule". The API contract (`CONTRACT.md`) documents the new `code` / `message` / `hint` / `detail` / `failureCode` fields for failed tests and probe errors.
- **异常与等待的用户化处理**。不懂数据分析、不懂本体的用户首次使用时，「等」和「报错」是最容易流失的两段：`aol` §0.2 等待平台就绪期间要求先用一句话播报「本地服务正在启动，大约几十秒」，不让屏幕长时间沉默（用户看不到动静会以为卡死或在上传数据）；§7 要求失败先给一句用户能懂的话和一个恢复动作，技术证据（HTTP 状态、退出码、日志位置）后置，数据源测试未通过时用「连不上 / 地址或端口不通 / 账号密码不对 / 没有只读权限」指出最可能的一项，一次只让用户做一个动作，不写「配置错误」；§1.3 要求分析结果逐条标明按本体已确认口径计算、还是本次临时推断。`first-run.md` §6 第一次展示业务逻辑图时说明「这张图现在不用管它——看得懂就点着玩，平时你只用在对话里提问就行」，§8 与 `onboarding.md` §2 增加「太复杂了」降级路径（停止建档、不解释概念，先用当前数据给出他要的数，随时一句话可回来建档）；`data-intake.md` 增加连接测试失败的用户化解释，以及数据不在第一个工作表、中文列名、金额带千分位/货币符号、合并单元格等 Excel 常见形态的处理。
- **旧版技能目录纳入升级事务**。安装器按已发布的旧目录名识别旧技能，包括 `skills/aol-db`，即使 `SKILL.md` 已被修改或删除。若旧目录无法移走，例如 Windows 上该目录正被宿主占用，整次升级会失败并以状态码 `1` 退出。安装器会报告路径并尝试恢复本次选中的所有宿主。关闭占用该目录的应用后，用原命令重试。
- **不再静默覆盖同名的 `aol` 目录**：安装与卸载都先确认目录内有没有本安装器写入的 `.ontology-checkout`；不是本仓安装的 `aol` 目录保留并提示，安装要覆盖必须加 `--force`，与启动器和宿主指针的保护一致。合并前安装的 `aol` 没有这个文件，按 `SKILL.md` 的 name、`OntoRaison`/`AOL` 描述和包内 `references/`、`evals/` 等目录识别为托管，不会被误拦。

## [0.4.0] - 2026-12-03

GitHub 上的第四个公开发布版本：默认分支补齐开源协作与 CI；编辑器草稿本地持久化并支持冲突处理；练习案例改为 Node 内置 SQLite 文件；本体文件可声明 advisory 的 `aolVersion`。

### 新增

- **GitHub 开源规范**：官方仓库为 [QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison)；补充 CONTRIBUTING、CODE_OF_CONDUCT、SECURITY、开源自检与依赖许可证文档，以及 GitHub Actions CI、Issue/PR 模板。
- **支持 `aolVersion`**：本体文件可声明可选的 AOL 核心规范版本（严格 semver，advisory）。两份内置 schema 副本都接受该字段并校验格式，`@ontology/aol-validator` 把它暴露为 `AolDocument.aolVersion`，语言技能文档同步说明。该字段不进入本体 REST 元数据，不参与绑定与推理。
- **工作区支持别名**：类和指标的别名（AOL v0.9）现在可查看、可编辑。侧边栏在名称下以标签显示别名，侧边栏搜索可命中别名，详情面板用标签输入框编辑（回车、逗号或失焦添加；退格或 ✕ 删除；自动去除空白和重复项）。别名清空时会删除 `aliases` 字段，因为 AOL 不接受 `aliases: []`；外部类和旧版指标文档下面板为只读。新建实体和指标的弹窗在基本信息里也有同样的别名输入框。

### 变更

- **技能启动改用宿主后台任务**：各技能统一按 `aol-editor` §0.2 的 `node "<仓库根>/scripts/dev.mjs" local` 命令启动，并交给宿主的受管后台任务执行；不再用 `Start-Process` / `nohup` 包装，也不依赖裸写 `start.bat`。启动后另起命令探活。
- **本机回环地址与监听地址对齐**：`aol-db`、Vite `/api` 代理与技能回退地址改用 `http://127.0.0.1:<port>`，不再用 `localhost`。避免 Windows 把 `localhost` 先解析到 `::1`，而 API 只监听 IPv4 回环。
- **编辑器技能启动路径收敛**：`aol-editor` 先按 `aol-guide` 的规则解析一次仓库根（当前目录或宿主根的 `.ontology-checkout`），再探测平台；禁止扫描磁盘、遍历各宿主技能目录或从 GitHub 查找仓库。已运行时直接打开页面，未运行才启动一次，健康检查改为 1 秒轮询、最多 45 秒；不再自动安装、构建或清缓存。
- **编辑委托给 `aol-creator`**：`aol-editor` 对既有本体的模型改动改为加载 creator 的编辑模式，不再维护自己的基线、差异、写回与回读流程。草稿与发布写入、版本检查和回读由 creator 负责；editor 保留平台入口、对象定位、数据源管理与使用问答。
- **草稿只写本地，服务端由显式保存触发**：编辑器不再每 800ms 自动 `PUT` 工作副本；未保存的 ontology、products 与 binding 草稿写入浏览器 `localStorage`。发布、Inspector 保存与 Ctrl+S 仍按原样写服务端。
- **刷新与切换页面可恢复草稿**：切到聊天页、切到数据源、切换本体或整页刷新后，未保存草稿会从本地缓存恢复；如果远端 revision 也变了，弹出 `aol.yaml` / `binding.yaml` 差异，由用户选择远端或浏览器缓存版本。远端未变时静默恢复本地草稿。
- **远端变化分流**：轮询同时比较 `revision` 与新增的 `bindingRevision`；本地无新编辑时静默应用远端，本地有编辑时只弹冲突窗，不再覆盖草稿。发布遇到 `409 REVISION_CONFLICT` 走同一弹窗，选本地时用最新 revision 只重试一次。
- **布局与视口持久化**：按本体保存 `mode`、文本/绑定标签、视图/图层、当前 product 与指标层；按 `ontologyId + layer + product` 保存缩放平移；侧栏折叠状态持久化。节点坐标、侧栏宽度与 Inspector 宽度沿用现有 key。
- **练习库改用 Node 内置 SQLite**：两个打包案例不再拉起 Postgres——有 Docker 用 `postgres:16`，否则装嵌入式 Postgres——`up.sh` / `up.bat` 直接用 Node 内置 SQLite 生成 `data/datasources/examples/<案例>.sqlite`，再登记并测试 `sqlite` 数据源（`connection.database` 是仓库相对路径）。随之删除 `scripts/{config,db,engine,env,register,down,sql}.mjs`、`package.json` / `package-lock.json` 与 `engine` / `env` / `register` 三个测试，播种与登记统一收到 `examples/practice-database.mjs`。不再监听 `127.0.0.1:55432` / `55433`，首次 `up.sh` 也不再联网下载约 60 MB 的嵌入式 Postgres；`down.sh` 变成占位脚本，数据库文件保留。平台上遗留的旧 Postgres 练习数据源会在下次 `up.sh` 时被识别并替换为 SQLite 文件，同名但不同源的连接则报冲突并停下。

### 修复

- **Docker 栈记录实际端口**：`start.sh docker` 现在写 `.dev.local.ports`，stop 时删除；未显式配置 API 地址时，`aol-db` 与技能也能跟随容器栈。
- 修复切回聊天页或刷新后未保存修改丢失的问题。
- 修复远端冲突只弹 toast、无法继续保存的问题。
- 修复切换本体或文本/图形标签后画布视口被重置的问题。
- 修复恢复浏览器草稿后发布会沿用旧绑定版本的问题：本体版本会高于已知远端版本递增，绑定 `boundOntologyVersion` 同步更新。
- 冲突弹窗会先用编辑器格式归一化两侧本体再比较，纯格式差异不再显示为内容变更。

## [0.3.0] - 2026-11-23

第三个在变更日志中记录的版本（详见 [docs/releases/v0.3.0.zh-CN.md](docs/releases/v0.3.0.zh-CN.md)；公开历史中无对应 git tag）。每个产品视图都成为可编辑面；第二个可直接跑通的练习案例带上对照走查；一套宿主注册表驱动十二种智能体宿主的安装。编辑器有了自己的智能体技能，`aol-creator` 被调用时直接打开编辑器，本地栈也不再假定 3088 / 3091。

### 新增

- **`ecom-channel-review` 练习案例**：`examples/ecom-channel-review` 新增第二个打包案例——固定种子的电商数据集，重建 schema `ecom_sim`、灌数，并在平台上登记只读数据源 `ecom-channel-review`。`up.sh` / `up.bat` 在 `docker info` 成功时用 Docker `postgres:16`，否则用嵌入式 Postgres，监听 `127.0.0.1:55433`，并把本次引擎记入 `.engine` 供 `down.sh` / `down.bat` 使用；`ECOM_REVIEW_ENGINE=docker|embedded` 可强制指定。双语简报、场景与对照走查带参考答案；测试锁定故事：只有一个渠道未达标、退款率最高的渠道反而达标、缺口全部来自某个品类在月中开始的缺货、用下单毛额算销售额会掩盖缺口、表里现成的均价列不是结算客单价。两份 README 都对照了"没有本体"与"有本体"的答案。
- **`aol-editor` 智能体技能**：OntoRaison 的使用与编辑入口。它回答平台是什么、怎么用，把用户带到正确的编辑器视图（`?ontology=`、`&focus=`、`?tab=datasources`），并且在用户明确授权、检查依赖并回读核验之后才修改已有本体、数据源与绑定。边界上把新本体交给 `aol-creator`、分析交给 `aol-analyzer`、只读查询交给 `aol-db`。`MANAGED_SKILLS` 现在共 8 个技能。
- **宿主注册表**：`scripts/hosts.mjs` 成为每个宿主的用户级技能根目录的唯一事实来源，记录 id、别名、覆盖环境变量、重叠根目录与厂商文档地址。覆盖 `claudecode`、`hermes`、`cursor`、`workbuddy`、`dsh`、`agents`（Codex CLI，DSH 与 Gemini CLI 也读）、`gemini`、`copilot`、`trae`、`trae-cn`、`qwenwork` 与 `qwenwork-intl`。`--hosts-json` 输出整张表；自动检测遇到共享根目录时只装其中一个；`AGENTS.md` 要求仓库内智能体为表里没有的宿主追加一行。
- **工作区首次引导**：空工作区提供练习案例、文件导入与从零创建三条入口。案例对话框读取 `examples/assembly-line-sim/case.yaml`，说明打开对话框不会启动练习库，并生成一段可复制的提示词，把案例交给已安装的技能。草稿现在会说明为什么还不能发布——本体 YAML 非法、绑定格式非法、绑定仍在加载，或没有可发布的改动——不再只是把按钮置灰。未选中本体时导入文件会新建本体并直接打开。
- **产品视图可编辑**：视图是同一模型的过滤切片，因此与全图共用画布工具、选中检查器与键盘快捷键。视图打开时新建的实体自动加入该视图；成员关系跟随重命名，并在删除、撤销或导入导致实体消失时清理；选中已在视图中的目标不会再跳回全图。指标层只保留该视图自己的类，孤立的指标与标准节点不再堆在画布角落。应用 logo 作为 favicon、本体侧栏标题与折叠栏的小标记发布。
- **画布工具与总览**：自动布局、适配与缩放收进画布右下角的紧凑工具簇；指标层与添加改为顶栏图标按钮，添加会展开 `+ 实体` / `+ 指标` / `+ 标准` 一行；右键菜单始终提供同样三项，点击外部或按 Escape 关闭。All Views 中用珊瑚色圆环标记已覆盖实体，横幅获得与单视图相同的控件，进入时清空实体选中，画布不再只读。
- **自动布局质量**：布局按连线交叉数给候选排位，让不连通节点靠近主图，并留出间距使分支散开而不是折回；新增布局测试会比较选中结果与被淘汰的候选。
- **工作区配色与可读性**：低饱和 Morandi 令牌表与 CSS 变量统一了画布、实体侧栏、发布按钮、状态徽标、表单、对话框、登录页与数据源页。侧栏名称保留更多宽度，英文后缀收缩，被截断的名称悬停显示全文。本体信息入口改为本体选择器旁的图标按钮。
- **本地栈端口发现**：3088 或 3091 被占用时，`./start.sh` 从默认端口起最多向后扫描 60 个端口，把选定的 API / Web 端口写入 `.dev.local.ports`，并注入 `DEV_API_PORT` / `DEV_WEB_PORT`。API、Vite 代理、`aol-db` 与示例脚本都跟随这份文件，`./stop.sh` 会删除它。
- **面向用户的文档**：双语 README、本体与实例的动画图、三段录屏走查（安装、本体、数据源）、可复制的 OntoRaison 安装提示词与智能体交接说明、宿主表、端口回退约定，以及"认知层"的定位说明。

### 变更

- `./install.sh` / `install.bat` 改为由 `scripts/hosts.mjs` 驱动，不再按宿主写分支。`--tool codex` 与 `--tool agents` 都装到 `~/.agents/skills`；`--tool traecn`、`--tool qwenworkcn`、`--tool qwenwork-global` 是对应宿主的别名；每个宿主的根目录可用表里的环境变量覆盖。非交互检测会给所有已存在的宿主目录安装技能，但当另一个读取同一目录的宿主也在时，跳过带 `overlaps` 的宿主。
- `aol-creator` 升到 3.3.0：每次调用都会先拉起平台并在建模前打开编辑器页面，优先使用宿主自带的预览 / 标签页能力，其次用系统浏览器，最后才给可点击链接；API 与 Web 端口复用 `.dev.local.ports` 约定。
- 全部 8 个技能的 `description` 改写为"是什么 / 何时用 / 不要用于"的结构——不加引号、不含冒号加空格、不含尖括号——流程文字移回技能正文。
- 未设置显式 API 地址或 `API_GATEWAY_BASE_URL` 时，`aol-db` 先读 `.dev.local.ports` 的 API 端口，再回退到 `http://localhost:3088/api`，因此能跟随端口后移的平台。
- 新建指标、标准、类与关系对话框使用本地化占位提示，不再预填内容。指标创建在引用的事实类缺失时回退到第一个实体类，完全没有实体类时报错。保存状态移入版本选择器并支持截断与悬停提示，侧栏的本体文字操作改为图标按钮。
- Web 测试的 `jsdom` 由 `^30.1.3`（engines `^22.22.2 || ^24.15.0 || >=26.0.0`）降到 `^29.1.1`（engines `^20.19.0 || ^22.13.0 || >=24.0.0`），与安装脚本强制的 Node 门槛（`22.13`）一致；Node 22.13–22.21 / 24.0–24.14 上 `npm install` 不再对 `jsdom`、`@asamuzakjp/css-color`、`@asamuzakjp/dom-selector`、`w3c-xmlserializer` 报 `EBADENGINE`，web vitest 用例在 Node 22.13.0 与 24.14.1 上通过。
- `scripts/install.test.mjs` 现在会在 `install.sh` / `start.sh` / `install.bat` / `start.bat` 声明的 Node 门槛不一致，或 `package-lock.json` 里非可选依赖的 `engines.node` 不接受该门槛时失败——门槛不能再放行 npm 会报警的 Node 版本。
- `npm run test:examples` 覆盖两个练习案例，包括电商案例的数据集、SQL、环境、引擎、登记与案例测试。

### 修复

- 浮动提示在滚动与缩放时重新定位并保持跟锚点关联；点击即关闭，不再等失焦。搜索激活时禁用全部折叠，外部链接集中管理，折叠侧栏复用默认宽度。
- 窄屏下画布工具栏保持单行可滚动并使用紧凑控件；纯图标文件与画布操作有悬停提示；数据源名称在中英文下统一。
- Web 类型检查在测试与 `d3-force` 下通过：补齐 shim 与 hook 的导出类型，修正 mutation `onError` 签名、关系绑定面板的守卫与 `classNameFromSelection` 的联合类型处理。
- Studio 模拟本体不再带有已废弃的 `subclassOf` 键。
- 删除无人使用的产品缩略图生成链，并简化图的视觉模型与视图计数辅助函数。
- `assembly-line-sim` 从 `.dev.local.ports` 读取后移的 API 端口，不再硬编码 3088。

## [0.2.0] - 2026-11-19

第二个在变更日志中记录的版本（详见 [docs/releases/v0.2.0.zh-CN.md](docs/releases/v0.2.0.zh-CN.md)）。本体现在与随之上线的绑定内容一起发布；工作区在图旁直接编辑数据绑定；统一安装入口把整套技能驱动的工作流装到任意宿主——TypeScript AOL 校验器、只读数据源 CLI、虚拟 ABox 查询、分析技能，以及一个打包好的练习案例。

### 新增

- **AOL 校验器（`@ontology/aol-validator`）**：`ontology-specification` 仓库 Python aol-validator（包 0.1.0，AOL spec v0.9.0 / 数据绑定 v0.7.0）的 TypeScript 移植——内置 JSON Schema 2020-12 结构校验、42 条语义规则（19 条本体 `R*` + 23 条绑定 `B*`）、`aol-validate` CLI（`text` / `json` 输出）与库 API：路径版入口与 Python 工具对等，内存版（`validateContent` / `validatePairContent`）服务进程内使用、永不读写磁盘。与 Python 源为手动同步；规则清单与已知的消息文本级差异见 `tools/aol-validator/README.md`。
- **数据源 CLI（`@ontology/aol-db`）**：`aol-db` 命令面（`connections`、`tables`、`views`、`schema`、`query`、`test`、`config set|list|show|delete`）、发请求前就拒绝写语句的只读门禁、服务端行数与超时上限及 `warning: RESULT_TRUNCATED` 告警、库 API（`createClient`），以及 `skills/aol-db` 智能体技能。
- 数据源 API 新增四个端点：`GET /api/datasources/:id/tables`、`GET /api/datasources/:id/views`、`GET /api/datasources/:id/columns`、`POST /api/datasources/:id/query`。根 `npm test` / `npm run build` 带上 `@ontology/aol-db`。
- **草稿与发布端点**：`PUT /api/ontologies/:id/draft`、`POST /api/ontologies/:id/publish`。发布会记录一个版本：`publishedVersion` 为本体版本，不可变的 `bindingSnapshot` 保存随版本一起上线的绑定内容（两种存储驱动都持久化该快照，SQLite 会就地迁移已有文件）。
- **工作区数据绑定**（编辑器增强，分三批发布）：
  - 截至 `d8d5cb6`：本体工作区可在图旁编辑数据绑定——按类的绑定编辑器、属性→列同步、绑定导入预览，以及重做的侧栏 / 检查器 / 选中栏。
  - `d8d5cb6..2d21855`：类或关系的绑定来源可以是表、视图或命名查询；关系绑定可在图上编辑；本体侧栏可拖拽调宽，添加操作更简单。
  - `2d21855..a5c1d60`：编辑器读取 AOL v0.9 的别名、关系属性，以及关系绑定的 bridge / props；关系属性对照实时列检查；类属性 YAML 写成块级多行；工作区可以更换绑定表，并在保存时清理无用绑定。结构校验仍走 `@ontology/aol-validator`。
- **绑定写入校验**：每个映射列都与真实数据源（`listTableColumns`）核对——数据源/表/列不存在或类型族不匹配时拒绝保存，错误信息中的连接信息已脱敏。
- 数据源连接支持可选 `schema`（PostgreSQL `search_path`）：API 返回、驱动使用，PostgreSQL 内省在未配置时走 `current_schemas(false)`，不再硬编码 `public`。
- **Web 深链**：工作区按页面地址里的本体名直接打开，发布链接因此能落在刚发布的本体上。
- **宿主仓库指针**：安装技能时在每个宿主根目录写入 `.ontology-checkout`，内容是本仓库的绝对路径。`aol-guide` 在业务项目里读取这份文件，用来找到 OntoRaison 仓库。
- **统一安装入口**：`./install.sh` / `install.bat` 负责 Node `>= 22.13` 引导、`npm install`、`shared` / `aol-validator` / `aol-db` 构建和 `.env` 初始化。`--tool claudecode`（别名 `claude`）、`--tool hermes`、`--tool cursor`（别名 `cursor-agent`）、`--tool workbuddy` 与 `--tool dsh`（别名 `deepseek-harness`）把 `aol-creator`、`aol-analyzer`、`agent-ontology-language`、`aol-data-binding`、`aol-db`、`aol-virtual-abox` 装进对应用户技能目录，并在用户 bin 目录写入 `aol-validate`、`aol-db`、`aol-eq`。未传 `--tool` 时只给已经存在的 `~/.claude`、`~/.hermes`、`~/.cursor`、`~/.workbuddy` 或 `~/.dsh` 安装。Windows 上 Cursor 的技能目录是 `%USERPROFILE%\.cursor\skills`，WorkBuddy 的是 `%USERPROFILE%\.workbuddy\skills`，DeepSeek Harness 的是 `%USERPROFILE%\.dsh\skills`（`DSH_HOME` 会覆盖这个根目录）。`--uninstall` 只删除带安装器标记的技能和命令，一边宿主仍在使用时保留共享命令，并删除自己写入的 `.ontology-checkout`；不是它写入的指针会保留，除非加 `--force`。
- **`assembly-line-sim` 练习包**：`examples/assembly-line-sim` 提供学习者简报、场景、固定种子的装配线数据集和一键练习库。`up.sh` / `up.bat` 在 `docker info` 成功时用 Docker `postgres:16`，否则用嵌入式 Postgres，重建 schema `assembly_sim`、灌入种子数据，并在平台上登记只读数据源 `assembly-line-sim`；`down.sh` / `down.bat` 停掉引擎、保留数据源。测试锁定故事本身——只有一条线、一个班次没完成计划产量，原因能从数据追到，另有一个干扰工位。
- **`aol-guide` 智能体技能**：按打包案例带用户从零走一遍。它发现 `examples/*/case.yaml`，在用户同意后准备本地平台，再把简报交给 `aol-creator`、把分析问题交给 `aol-analyzer`。第一个案例是 `assembly-line-sim`。`MANAGED_SKILLS` 现在共 7 个技能。
- **`aol-virtual-abox` 智能体技能（移植自 `ontology-specification`）**：不物化实例的虚拟 ABox / OBDA 式查询。完全跑在本仓上——本体与绑定来自本地文件或平台 REST（`GET /api/ontologies/:id`、`/:id/bindings`、版本的 `bindingSnapshot`），生成的 SQL 只读并经 `aol-db` 执行，结果行按三份模板解读为虚拟实例。SQL 配方（R1a–R3b）按本仓 CLI 重写：无参数绑定（`:name` / `%(name)s` / `?` 会原样发给数据库并以 `DRIVER_ERROR` 失败）、`LIMIT` 必须写进 SQL（`--limit` 只是截断）、JOIN 的每个投影列都要单独起别名（重名输出列随后端被改写或直接拒绝）。方言表去掉 SQLite，改为 PostgreSQL / MySQL / ClickHouse / SQL Server。`MANAGED_SKILLS` 现在共 5 个技能。
- **`aol-analyzer` 智能体技能**：基于 AOL 本体与数据绑定的多步业务数据分析与下钻归因技能，编排 `agent-ontology-language`、`aol-virtual-abox` 与 `aol-db`。定义四阶段分析流程（本体语义对齐与轨道分流 → V1–V6 前置校验与 G1–G5 口径铁律 → Pattern A1–A4 多步虚拟 ABox 执行 → Markdown/JSON 结构化归因报告），同时支持显式顶层 `metrics`/`standards` 与无 `metrics` 本体的即席类聚合，内置不可加指标（如均值/比率）上卷重算守卫、多指标 CTE 防扇出膨胀，以及类级 `functions`/外部统计库（Track C）的调用边界交接。`MANAGED_SKILLS` 现在共 6 个技能。

### 变更

- `./start.sh` / `start.bat` 不再安装 Node、依赖或 `.env`。缺 Node 或缺构建产物时提示先运行 `./install.sh` / `install.bat`。
- 技能文档里的校验、探查和语义比对命令改为可在任意目录执行的 `aol-validate`、`aol-db`、`aol-eq`；仓库内未安装全局命令时仍可用 `npx`。
- **`aol-creator` 智能体技能**：五阶段领域建模流程（收集 → 探查 → 本体草稿 → 迭代 → 条件式数据绑定）完全跑在本仓库上。校验用 `npx aol-validate`（42 条规则），数据源探查用 `npx aol-db connections|tables|views|schema|query`，产物写到 `ontologies/`；Stage 5 使用 `POST /api/ontologies/:id/publish` 将本体与绑定一次固化为不可变版本。与已发布版本的比对由 `skills/aol-creator/scripts/aol-eq.mjs` 完成。`aol-data-binding` 配套技能说明边属性 `props` 规则（B28–B33）、声明 `B26` 已删除，并描述平台数据源登记。
- **AOL 校验器**同步 `ontology-specification` Python 源（核心规范 v0.9.0 / 数据绑定 v0.7.0）：`relationshipBindings.<rel>.props` 边属性映射现在可解析并校验（B28–B33），B26 已删除（关系端点允许 `instantiable: false` 概念类），规则总数 42（19 `R*` + 23 `B*`）。移植夹具上的规则 ID、级别、消息、context 与 location 与 Python 校验器逐字一致。
- API 本体/绑定校验改由 `@ontology/aol-validator` 执行（validate 接口与创建/保存路径），并跑满 42 条 AOL 语义规则，不再只是此前的结构性子集；过去能通过的创建/保存现在可能失败。根 `npm test` 在 api、web 之外加入校验器测试套件。
- 阻断面收窄到 error 级（U6）：`warning` 级发现（如 R22 array 未指定 items、B7 required 属性未映射）随 `issues` 返回且 `ok: true`，创建/保存不再 400。
- 类级 `displayName` 服务端不再强制——内置 schema 视其为可选，与校验器源规范一致。
- 由中文等非 ASCII displayName 创建的本体，content 内的 `ontology:` 模块键改为 ASCII 归一形态（含重名重试），保证生成的文档始终结构合法。
- 新规则消息与配对跳过 warning 文案暂无 Web 本地化映射，界面按英文原文直显。
- 数据源凭据写入现在要求 `DATASOURCE_ENCRYPTION_KEY`（或 `DATASOURCE_ENCRYPTION_KEY_FILE`）：凭据以 `v1:` AES-256-GCM 密文存储，复用未修改的值必须已是密文（否则 `PLAINTEXT_CREDENTIAL`），密钥缺失或非法时以 `503 MISSING_KEY` 拒绝写入。
- 并发创建数据源改为串行分配行内推导的 `data-source-NNN` 编号，避免两个请求拿到同一 id。
- `test:api` 提供默认 `DATASOURCE_ENCRYPTION_KEY`；断言缺失/非法密钥的用例仍自行清除该变量。
- 内置绑定 schema 中 `datasources.<D>.connection` 的描述改为指向本平台数据源登记（仅改描述文本——`type`、`minLength`、`pattern` 均未变，`connection` 契约测试仍全通过）。相对上游 schema 的措辞差异见 `tools/aol-validator/README.md`。
- Web 包构建强制 `NODE_ENV=production`。本仓仍用 `workflow: when: never` 关掉全部流水线。
- 同批同步带来属性自动导入的方案文档。

### 修复

- aol-db 按真实 ClickHouse、MySQL 8.4、PostgreSQL 16 实例复检后的加固：
  - `SHOW` / `DESCRIBE` / `DESC` / `EXPLAIN` / `PRAGMA` 原先在允许列表里，却因为限行包装器把它们塞进子查询而必然语法报错；现在这类语句不经过包装器，`SELECT` / `WITH` 照旧包装。
  - 限行包装器先剥注释，结尾写 `-- note` 不会再吃掉右括号。
  - PostgreSQL 的 `schema` 在拼进 `options=-c search_path=…` 前先按普通标识符校验；此前 `--schema` 里一个空格就能追加任意服务端设置。
  - ClickHouse 查询中途出错（例如超时）会以 `{"exception": …}` 数据行的形式返回；现在转成 `502 DRIVER_ERROR`，不再当作成功结果、把垃圾行当数据。
  - 输出列重名现在报 `400 AMBIGUOUS_COLUMNS`。此前 PostgreSQL 静默只留最后一列、MySQL 报自家驱动错误，同一条查询在不同后端行为不一致。
  - `POST /datasources/:id/query` 的 `sql` 不是字符串时返回 `400 INVALID_INPUT` 而非 `500`；数据源的其他意外失败改用 `INTERNAL_ERROR`，不再误报 `WRITE_FAILED`。
  - aol-db 的 HTTP 超时现在会长于 `--timeout`（此前超过 30 秒的查询会被误报成 `API_UNREACHABLE`），真正的本地超时是独立的 `API_TIMEOUT`。
  - aol-db `--format table` 不再对查询结果打码（`--format json` 本来就没有），`--limit` 超过 5000 会打 `warning: LIMIT_CLAMPED 5000`，管道接 `head` 提前关闭时退出 0 而不再崩 `EPIPE`。
  - `aol-db test` 探活失败现在退出 1，与设计 M10「运行时错误 → 1」一致；脚本不必再从 stdout 里匹配 `failed:`。
  - `aol-db config set --uri` 对 `mongodb` 以外的类型直接按用法错误拒绝（退出 2），不再拖到后面报误导性的 `INVALID_INPUT Host is required.`；`--help` 与 README 已写清两种可用形式。
  - `skills/aol-db/SKILL.md` 已对着构建出的 CLI 逐条复验：补齐完整命令面（`views`、`test`、`config list|delete`）、真实退出码、`--limit` 夹取规则、`--json` 对 `query` 无效，并记录两处实测确认的缺口——带点表名（ClickHouse `.inner_id.<uuid>`）无法用 `schema` 寻址，`schema` 查不到表时无输出且退出 0。
- PostgreSQL 驱动改为先走 SSL，只有当服务端拒绝 SSL 或规则拒绝加密客户端时才回退明文。此前 `pg_hba.conf` 只放行 `hostssl` 的服务端，即使账号和库都正确，连接测试与 schema 读取也会以 "no encryption" 失败；认证失败等其他错误不会二次重试。
- 发布语义保持正确：`aol-creator` 技能会发布 Stage-4 修订，被拒绝的本体链接会被保留，发布失败时回滚未发布的版本号自增。
- 列表请求失败或刚删除某行时，工作区不再丢失当前选中的本体及其链接；新建本体在列表行加载期间也保持选中。
- 评判标准弹窗打开时不再塌缩，尺寸与占位文本保持稳定。
- 工作区数据绑定落地后，编辑器各处的 Tailwind 与组件样式重新对齐。

## [0.1.0] - 2026-11-11

第一个在变更日志中记录的版本。OntoRaison 以独立、可自托管的 monorepo 发布，并在下面的 0.x 孵化期内逐步补齐了存储驱动与一键交付能力。

### 新增

- **本体 API**（`apps/api`）：Express + TypeScript 服务，提供 `/api/ontologies`、`/api/datasources`、本体版本/绑定接口，以及 AOL 实例化（`/v1/aol/instantiate`、`/v1/aol/jobs/:id`）。
- **本体工作区**（`apps/web`，React SPA）：图编辑器（类/属性/关系创建对话框）、与工作副本分离的版本快照、供绑定对齐的固定本体版本（按 YAML 版本）、数据源管理、应用后自动实例化并轮询任务。
- **可插拔存储层**：共享存储端口（`packages/shared`）+ 两个可互换驱动——默认 SQLite（Node 内置 `node:sqlite`，零外部服务，数据落在 `data/ontology.db`）；MongoDB 驱动使用 `ontologies` / `datasources` 集合。各驱动的重复键错误统一映射。
- **跨平台一键启停**：`start.sh` / `stop.sh`（Linux/macOS）与 `start.bat` / `stop.bat`（Windows），共用 `scripts/dev.mjs`，支持 `local` 与 `docker` 两种模式。干净机器无需预装 Node——脚本自动引导安装（Linux 按 `.nvmrc` 用 nvm；Windows 用 winget，缺失时回退官方 MSI）。
- **Docker 交付**：`docker-compose.yml` 加 `Dockerfile`、`Dockerfile.web`，SQLite 直接跑 API 和 Web，不依赖外部数据库。
- **测试**：API（存储契约、版本管理）与 Web 的 Vitest 套件。

### 变更

- Node 版本下限提到 **>= 22.13**（`node:sqlite` 要求）；`.nvmrc` 与 Docker 镜像钉 24.16.0。
- 编辑器措辞面向业务用户简化，本体保存错误已本地化。
- 草稿处理重构：编辑器不再因每次草稿变更而重建。
- 本体、版本、绑定、数据源接口不再要求登录令牌。

### 修复

- 其他写入者推进本体版本后画布自动重载；视口保持用户停留的位置。
- 绘制新关系时不再弹出检查器。
- 产品分组对话框的"创建"按钮保持可见、可点击。
- 编辑器远端同步的错误处理得到加固。

### 已知限制

- SQLite 是单写者：单机多进程安全（WAL + `busy_timeout`），多副本部署请改用 mongo 驱动。
- `node:sqlite` 在当前受支持的 Node 大版本里仍是 RC 级 API。
- `data/ontology.db` 中数据源凭据为明文（mongo 侧同样如此，API 只在读取时打码）。该文件已被 `.gitignore` 排除，切勿提交或分享。
- 版本快照与本体文档分两次写入、不在同一事务：崩溃可能留下"快照已写、文档未更新"的中间态（mongo 形态一致）。
- 公开 CI 走 GitHub Actions；mongo 驱动等价性验证依赖本地测试库（`MONGO_TEST_URI`）。

[Unreleased]: https://github.com/QXZG-AIP/OntoRaison/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/QXZG-AIP/OntoRaison/releases/tag/v0.5.0
[0.4.0]: https://github.com/QXZG-AIP/OntoRaison/releases/tag/v0.4.0
