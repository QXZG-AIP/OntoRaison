# 开发指南

OntoRaison 自托管本体编辑器与 API monorepo。

官方 GitHub 仓库：<https://github.com/QXZG-AIP/OntoRaison>。参与贡献见 [CONTRIBUTING.md](../CONTRIBUTING.md)；发布自检见 [OPEN_SOURCE.md](OPEN_SOURCE.md)。

## 架构

- `apps/api` — Express + TypeScript：`/api/ontologies`、`/api/datasources`
- `apps/web` — React SPA：本体工作区 + 数据源
- `tools/aol-validator` — `@ontology/aol-validator`：AOL 校验器 TypeScript 移植（JSON Schema 结构校验 + 19 条本体 / 23 条绑定语义规则），`apps/api` 的校验端点以 workspace 依赖它，另提供 `aol-validate` CLI
- `tools/aol-db` — `@ontology/aol-db`：数据源探查与只读取数 CLI（表/视图/列/SQL，经平台 API）
- 存储可插拔：默认 **SQLite**（仓根 `data/ontology.db`，无外部服务）；设 `MONGO_URI` 或 `STORAGE_DRIVER=mongo` 即走 MongoDB，使用 `ontologies` / `datasources` 集合
- 鉴权：本体、版本、绑定和数据源 HTTP 接口默认不做登录与角色判断（见 `oss-architecture.html`）。

## 一键安装

### 环境要求

| 依赖 | 什么时候需要 | 版本或安装方式 |
| --- | --- | --- |
| Node.js 和 npm | 本地安装、启动及案例向导必需 | Node.js ≥ 22.13，使用 Node 随附的 npm。安装脚本会尝试补齐缺失或过旧的 Node，版本基准见 `.nvmrc`（24.16.0）。 |
| Docker 和 Docker Compose | 仅容器模式需要 | 建议使用 Docker Engine 20.10 或以上，需要可用的 Compose v2 插件。运行 `docker version` 和 `docker compose version` 确认服务与插件可用。 |
| 数据库服务 | 仅选用外部存储或连接外部业务数据时需要 | 默认平台和内置案例使用 SQLite，无需单独安装数据库服务。MongoDB 用于可选的平台存储。 |
| 智能体宿主 | 通过智能体使用技能或跟做案例时需要 | 先安装你要使用的宿主，见下方宿主表。只运行本体平台时可用 `--no-skills`。 |

首次安装通常需要联网下载 npm 依赖。Windows 自动安装 Node 时可能需要确认系统授权。

### 执行安装

```bash
./install.sh                          # 自动检测宿主，准备依赖并安装技能和命令
./install.sh --tool <host>            # 准备依赖并为指定宿主安装技能和命令
./install.sh --tool <host> --project <业务项目目录>   # 项目级安装：只写该项目内的技能与指针
./install.sh --no-skills              # 只准备平台依赖、构建产物和 .env
./install.sh --uninstall              # 只删除本安装器写入的技能和命令
node scripts/install.mjs --hosts-json # 打印宿主注册表（机器可读）
```

安装器会报告 Node 检查、依赖下载或复用、工具构建、配置准备和技能安装的进度。首次下载期间请保持安装终端打开。

安装器会回读目标宿主中的 `aol` 技能包和仓库指针，并检查 CLI 启动器，验收通过后才报告安装完成。未检测到宿主或验收失败时，命令以状态码 1 退出。仅准备平台依赖时可显式使用 `--no-skills`。

安装器先暂存并验收新文件，再替换正式文件。多个宿主的技能、仓库指针和共享命令作为一次安装提交。安装失败时恢复原文件，清除本次新增的文件和空目录。恢复未完成时，安装器会保留备份和恢复记录，并在使用同一安装环境重试时先尝试恢复。仓库、Node、npm 依赖和 `.env` 可以继续用于重试。

### 版本升级

装好后在对话里主动说「升级到最新版」或「检查更新」，`aol` 会按需读取包内 `aol-upgrade` 子技能。它调用 `scripts/upgrade.mjs`：

```bash
node scripts/upgrade.mjs check     # 拉取 main，只返回是否有更新和版本号（不改工作区）
node scripts/upgrade.mjs apply     # 覆盖为最新 main、重装依赖/构建/技能；项目级加 --project <目录>
```

`apply` 直接覆盖本地代码修改，升级前停止正在运行的 local 平台并把业务数据库备份到数据目录的 `.upgrade-backups/`，再调用本安装器完成依赖、构建和技能更新；安装失败时把代码恢复到升级前提交。升级只由用户主动触发，不做后台轮询；Docker 部署需要在仓库根执行 `docker compose build api web && docker compose up -d` 重新构建并启动镜像。

升级时，旧版技能目录也参与回滚。若 Windows 上的宿主占用了旧目录，导致安装器无法移走它，整次升级会以状态码 `1` 退出。关闭占用该目录的应用后，用原命令重试。

支持的宿主（`--tool` 取值）与技能目录：

| id | 技能目录 | 别名 | 覆盖变量 |
| --- | --- | --- | --- |
| `claudecode` | `~/.claude/skills` | `claude` | `CLAUDE_CONFIG_DIR` |
| `hermes` | `~/.hermes/skills` | | `HERMES_HOME` |
| `cursor` | `~/.cursor/skills` | `cursor-agent` | `CURSOR_CONFIG_DIR` |
| `workbuddy` | `~/.workbuddy/skills` | | `WORKBUDDY_CONFIG_DIR` |
| `dsh` | `~/.dsh/skills` | `deepseek-harness` | `DSH_HOME` |
| `agents` | `~/.agents/skills` | `agent-skills`、`codex`、`codex-cli` | `AGENTS_HOME` |
| `gemini` | `~/.gemini/skills` | `gemini-cli` | `GEMINI_HOME` |
| `copilot` | `~/.copilot/skills` | `github-copilot` | `COPILOT_HOME` |
| `trae` | `~/.trae/skills` | | `TRAE_HOME` |
| `trae-cn` | `~/.trae-cn/skills` | `traecn` | `TRAE_CN_HOME` |
| `qwenwork` | `~/.qwenworkcn/skills` | `qwenworkcn` | `QWENWORK_HOME` |
| `qwenwork-intl` | `~/.qwenwork/skills` | `qwenwork-global` | `QWENWORK_INTL_HOME` |
| `pi` | `~/.pi/agent/skills` | `pi-agent` | `PI_CODING_AGENT_DIR` |

宿主根目录的唯一事实来源是 `scripts/hosts.mjs`。Windows 上各目录落在 `%USERPROFILE%\<root>`；设置上表的覆盖变量会改掉该宿主根目录。

Codex CLI 的用户级技能目录就是 `~/.agents/skills`（`~/.codex/` 只放 `config.toml`），所以它对应 `agents` 这一行，用 `--tool codex` 或 `--tool agents` 都装到同一处。

未传 `--tool` 时，已经存在的宿主目录会自动装上技能。`agents` 与 `dsh`、`gemini`、`pi` 共用或互读技能目录，自动检测时只装其中一个，避免重复加载。未检测到宿主时，安装器会提示显式传入 `--tool` 并退出。Windows 用 `install.bat`，参数相同。

正在仓库里工作的智能体读仓库根的 [AGENTS.md](../AGENTS.md) 自行适配宿主：不在这张表里的宿主，按同样的包格式追加一行到 `scripts/hosts.mjs` 即可。

安装技能时，会在每个宿主根目录写入 `.ontology-checkout`，内容是本仓库的绝对路径；`aol` 入口按技能目录往上两级读取，子技能从各自目录往上四级读取，用来在业务项目里找到 OntoRaison 仓库。安装器另在 `<宿主根>/skills/aol/` 写一份，供包内 `scripts/aol-eq.mjs` 解析依赖。启动器环境变量为 `ONTOLOGY_REPO_ROOT`（重装启动器后生效）。

### 项目级安装（在业务项目里用）

大部分使用发生在某个具体业务项目里。项目级安装把技能装进项目、不碰全局：

```bash
./install.sh --tool <host> --project <业务项目目录>   # 当前目录就是业务项目时 --project 后可不写路径
./install.sh --project <业务项目目录> --uninstall --tool <host>
```

- 只写项目内：`<项目>/<projectRoot>/skills/aol/`、`<项目>/<projectRoot>/.ontology-checkout`（机器本地指针，请加入项目 `.gitignore`），以及项目数据目录骨架 `<项目>/.ontoraison/data/`；不装 `~/.local/bin` 的 CLI 启动器（技能直接用仓库内工具路径）。
- **数据落在项目里**：`aol` 入口读指针第三行 `project-data:`，用 `node scripts/dev.mjs local --data-dir <目录>` 启动本项目专属的平台实例——SQLite 库（本体、版本、绑定、数据源注册表）、只读数据源文件与端口记录都在 `<项目>/.ontoraison/data/`，不同项目互不混杂，多个项目可同时各跑一套（端口自动后移）。项目环境文件显式写入 `STORAGE_DRIVER=sqlite`，因此即使仓库 `.env` 配了 `MONGO_URI` 或 `STORAGE_DRIVER=mongo`，项目级实例仍固定使用项目内 SQLite。停止用 `node scripts/dev.mjs stop --data-dir <目录>`；卸载安装不影响已产生的业务数据。docker 模式不支持项目级数据目录。
- 仅官方文档写明项目级技能目录的宿主支持：`claudecode .claude`、`cursor .cursor`、`agents .agents`、`gemini .gemini`、`copilot .github`、`pi .pi`；其他宿主传 `--project` 会被拒绝。
- 自动检测同理：项目里已存在哪个 `<projectRoot>` 目录就装哪个；目标不能是 OntoRaison 仓库本身或其内部目录。
- 装好后宿主自动发现技能，不需要重启或刷新；宿主不自动加载项目技能时，按 [project-init.md](project-init.md) 把启动片段写进项目的 AGENTS.md / CLAUDE.md。

**注意 WSL 与 Windows 的区别**：宿主根目录默认相对家目录，Windows 上落在 `%USERPROFILE%\<root>`。在 WSL 里运行 `./install.sh` 检测的是 WSL 家目录，看不到 Windows 那份，不会自动安装。要给 Windows 版宿主装技能，请在 Windows 上运行 `install.bat`。

安装技能后，直接在宿主对话里问一个业务问题（比如「上个月哪个渠道没达标」），或提供数据。入口技能会先确认数据在哪，给出初算、核对口径，再建档并展示业务逻辑图（本体）；没有数据时会用练习数据走同一套流程。

`aol-validate`、`aol-db`、`aol-eq` 默认写到 `~/.local/bin`（Windows 为 `%LOCALAPPDATA%\ontology-dev\bin`）。如果希望在终端直接使用这些命令名，可以将该目录加入 `PATH`。案例向导会直接运行仓库中的工具，无需设置 `PATH` 或重开终端。

**干净机器无需预装 Node**：`./install.sh` 检测到 node 缺失或 < 22.13 会自动安装——Linux 用官方 nvm 按 `.nvmrc`（24.16.0，与 Dockerfile 一致）装；Windows 用 winget 装当前 LTS，无 winget 时回退官方 MSI 静默装（弹一次 UAC）。

**网络慢时换镜像**（以下环境变量只对当次安装生效，不改全局配置）：

- 克隆仓库：GitHub 慢或失败时用 Gitee 镜像 `https://gitee.com/QXZG-AIP/onto-raison/`。
- npm 依赖：`npm_config_registry=<npm 镜像>`，`install.sh` 与 `scripts/install.mjs` 会继承它。
- Node 下载：`NVM_NODEJS_ORG_MIRROR=<Node 镜像>`；nvm 安装脚本 URL 可用 `NVM_INSTALL_URL` 覆盖。

示例：

```bash
npm_config_registry=https://registry.npmmirror.com \
NVM_NODEJS_ORG_MIRROR=https://npmmirror.com/mirrors/node \
./install.sh --tool <host>
```

## 一键启动（推荐）

```bash
./start.sh            # local：依赖已由 ./install.sh 装好，然后并排起 API+Web
./start.sh docker     # docker：镜像已编好直接后台 up，缺哪个 build 哪个
./stop.sh             # 清 local 残留进程；docker 在跑则 compose down（数据卷保留）
```

Windows 对应 `start.bat [local|docker]` 与 `stop.bat`；两端共用 `scripts/dev.mjs`，行为一致（docker 模式再加 Docker）。启动脚本不再自行安装任何东西：Node 缺失或依赖/构建产物缺失时，只提示先运行 `./install.sh`（Windows：`install.bat`）。

## 本地启动

```bash
./install.sh           # 首次：Node、依赖、构建、.env
./start.sh             # API http://127.0.0.1:3088 ，Web http://localhost:3091
```

`./start.sh` 会占用默认端口；若 3088/3091 已被占用，自动向后找空闲端口，并在启动横幅里打印实际地址。

API 默认只监听 `127.0.0.1`（`HOST` 可改）。开源版没有登录，且 `POST /api/datasources/:id/query` 可执行只读 SQL，所以不要在没有网络边界时设 `HOST=0.0.0.0`。

本机 CLI（`aol-db`）、Vite `/api` 代理和技能里的回退地址统一用 `http://127.0.0.1:<port>`，避免 Windows 把 `localhost` 先解析到 `::1` 而 API 只监听 IPv4。宿主应与平台运行在同一侧；跨 WSL/Windows、容器或远程机器时，`127.0.0.1` 不互通，需要在平台端显式设 `HOST=0.0.0.0` 并加网络边界。

也可以手工跑两个进程（`.env` 与 `shared/dist` 需已就绪）：

```bash
npm run dev:api        # http://127.0.0.1:3088
npm run dev:web        # http://localhost:3091
```


## 容器（一条命令）

```bash
docker compose up --build   # API :3088，Web :3091，数据落在 named volume ontology-data
```

compose 用 SQLite，**不含 MongoDB 服务**。要用 MongoDB，自行设 `STORAGE_DRIVER=mongo` + `MONGO_URI` 并调整编排。宿主端口只发布到 `127.0.0.1`；容器内 API 由 `HOST=0.0.0.0` 接收转发。

注意：`apps/api` 用 `dotenv(..., { override: true })` 读 `.env`，所以镜像/k8s 注入的同名环境变量会被仓内 `.env` 覆盖 —— 容器里不要放 `.env`（compose 已不含）。

## 已知限制

- **SQLite 是单写者**：单机多进程安全（WAL + `busy_timeout`），多副本部署请改用 mongo driver。
- 依赖 Node 内置 `node:sqlite`，故 **Node ≥ 22.13**（`.nvmrc` 与 Dockerfile 钉 24.16.0）；该模块在当前 Node 大版本仍是 Release Candidate 级 API。
- 数据源凭据以 `v1:` AES-256-GCM 密文存储，写入需要 `DATASOURCE_ENCRYPTION_KEY`（或 `DATASOURCE_ENCRYPTION_KEY_FILE`）；密钥缺失或非法时以 `503 MISSING_KEY` 拒绝写入。旧版本留下的明文行仍可读取，但更新时必须重新录入密钥。`data/ontology.db` 已被 `.gitignore` 的 `data/` 排除，不要提交或分享。
- 版本快照与本体文档的两次写入不在同一事务内：崩溃可能留下"快照已写、文档未更新"的中间态，mongo 形态一致。
- mongo driver 的等价性验证依赖本地专用测试库：仅当设置 `MONGO_TEST_URI=mongodb://127.0.0.1:27017/<测试库>` 时，`npm test` 才会跑对应用例。
- `POST /api/datasources/:id/query` **无应用层鉴权**。能访问 API 端口的调用方可以对任一已登记数据源执行只读 SQL 并读到结果。默认只监听 `127.0.0.1`；需要远程访问时 MUST 靠网络边界（私网、网关或 NetworkPolicy）限制可达性。
- **AOL 实例化在开源构建里跳过**：Apply 成功后前端只在配置了 `VITE_API_GATEWAY_BASE_URL`（或宿主传入 `aolApiBaseUrl`）时才请求 `/v1/aol/instantiate`；否则直接返回 `skipped`，不报错。内部 job callback 路由仅在设置 `AOL_CALLBACK_TOKEN` 时挂载。
- `mysql` / `postgresql` / `sqlserver` 三方言的探查与取数已实现；MySQL 8.4、PostgreSQL 16 与 ClickHouse 已对真实实例复检，**`sqlserver` 仍未对真实实例实测**。

`npm test` 含 `test:validator`、`test:shared`、`test:aol-db`、`test:install` 与 `test:examples`。`test:api` 会先 `build:shared` 与 `build:validator`，`test:aol-db` 会先 `build:shared`。

## 从 MongoDB 形态升级

- mongo driver 现在在启动时 `await` 索引创建 —— 不 await 的话，进程刚起来那几秒的写入会绕过唯一索引，两个 driver 就不再等价。**索引建不上只打 warning，不挡启动**：老库若已有同名不同选项的索引、或 `datasources.name` 存在历史重复值，行为退回改动前（由 service 层预检查保证唯一）。
- 上线前建议先在目标 MongoDB 实例预检（有输出 = 唯一索引建不上，需先清数据）：

  ```bash
  mongosh <URI> --quiet --eval 'printjson(db.datasources.aggregate([{$group:{_id:"$name",c:{$sum:1}}},{$match:{c:{$gt:1}}}]).toArray())'
  ```

- 改动前 `datasources` 上只有非唯一的 `name_1`；现在多一个 `ux_datasources_name`（唯一）。旧的 `name_1` 不会被自动清理，留着只占空间，需要时手动 `db.datasources.dropIndex("name_1")`。
- SQLite 侧无迁移：默认空库起步，`data/ontology.db` 首次启动自动创建。

## CI 与容器镜像

GitHub 上针对 `main` 与 Pull Request 的自动测试见 [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)（`npm ci` + `npm run test`），并有独立的 gitleaks secret-scan job。本仓 **不向 npm registry 发布包**；请从源码或 [GitHub Releases](https://github.com/QXZG-AIP/OntoRaison/releases) 获取版本。

本地测试：`npm test`（等价于 `npm run test:api && npm run test:web && npm run test:validator && npm run test:shared && npm run test:aol-db`）。api 测试会先执行 `npm run build:shared` 与 `npm run build:validator`，因为 api spec 依赖 `@ontology/shared` 与 `@ontology/aol-validator` 的运行期产物。

本地容器栈（推荐）：

```bash
docker compose up --build   # API :3088 · Web :3091
```

单独构建（镜像标签自定，需与 `docker-compose.yml` 中 `image` 一致时再用于 compose）：

```bash
docker build -f Dockerfile -t local/ontoraison-api:dev .
docker build -f Dockerfile.web -t local/ontoraison-web:dev .
```

`Dockerfile` 内嵌 `deps` stage，一次构建即可得到 API 镜像，无需单独的依赖层 Dockerfile。

## P0 范围

- [x] 独立 API + SPA 脚手架
- [x] ontology / datasource 服务迁入
- [x] 现仓跳转
- [x] P1 读库 introspect → AOL YAML（v0.5 已交付，见 [ROADMAP.md](ROADMAP.md) 与 [feature-design-2026-12.md](feature-design-2026-12.md) 的功能 4）

## 路线图与功能设计

- [ROADMAP.md](ROADMAP.md) / [ROADMAP.en.md](ROADMAP.en.md)：v0.5 已发布的五个功能，按「用户价值 ÷ 工作量」排序。
- [feature-design-2026-12.md](feature-design-2026-12.md) / [feature-design-2026-12.en.md](feature-design-2026-12.en.md)：这五个功能的完整开发设计（现状缺口 → 目标与非目标 → 数据与接口 → API / 编辑器 / 技能三侧落点 → 验收标准）。实施前以当前检出的代码复核一遍落点。
