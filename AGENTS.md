# AGENTS.md

这个仓库是 OntoRaison（Ontology Platform）。正在这个仓库里工作的智能体，先读这一页，再决定要不要、以及往哪里安装本体技能。

## 仓库提供什么

1 个技能包 `aol`，入口是 `skills/aol/SKILL.md`（带 YAML frontmatter `name` + `description`），包内另有 10 个子技能，每个是 `skills/aol/subskills/<子技能名>/SKILL.md`：

`aol-creator`、`aol-analyzer`、`aol-use`、`aol-guide`、`aol-upgrade`、`agent-ontology-language`、`aol-data-binding`、`aol-db`、`aol-virtual-abox`、`powerbi-to-aol`。

`aol` 是 OntoRaison 的唯一入口，也是唯一被宿主注册的技能：首次使用、打开编辑器、功能问答、对象定位都从这里进。10 个子技能是包内文件，由入口按场景读取（路由表见 `skills/aol/SKILL.md` §9），不是独立安装单元，也不能按技能名加载；入口层不重复它们的规范。

## 技能装到哪里

所有智能体用同一套包格式，差别只在根目录：技能落在 `<宿主根>/skills/<技能名>/SKILL.md`。本仓库只装一个技能名 `aol`，9 个子技能随包落在 `<宿主根>/skills/aol/subskills/<子技能名>/SKILL.md`。

安装分两种范围，按用户的请求选择：

- **用户级（默认）**：装到 `<家目录>/<宿主根>/skills/`，机器上所有项目都能用。
- **项目级（`--project <业务项目目录>`）**：装到 `<项目>/<projectRoot>/skills/`，只写该项目内的文件（技能目录 + `.ontology-checkout` 指针），不碰家目录、不装 CLI 启动器。用户说「装到这个项目里 / 项目级 / 不要全局安装」时选这种。`projectRoot` 只给官方文档写明项目级技能目录的宿主配了（`claudecode .claude`、`cursor .cursor`、`agents .agents`、`gemini .gemini`、`copilot .github`、`pi .pi`）；没配的宿主会被安装器明确拒绝，改用用户级。

宿主根目录的唯一事实来源是 [scripts/hosts.mjs](scripts/hosts.mjs)。每条记录：

```js
{ id, aliases, envVar, root, overlaps?, projectRoot?, docs }
```

- `root` 是相对家目录的宿主根（如 `.claude`），`envVar` 是覆盖该根的变量，`docs` 是目录约定的出处。
- `overlaps` 表示这个根与列出的宿主共用，自动检测时跳过本宿主以避免重复加载。
- `projectRoot` 是相对业务项目根的项目级目录（如 `.claude`），没写就表示该宿主不支持项目级安装。
- `aliases` 是同一宿主的其它 `--tool` 写法。Codex CLI 的目录就是 `.agents/skills`（不是 `~/.codex/skills`），所以 `codex` 是 `agents` 的别名，不是单独一行。

整表的机器可读版本：`node scripts/install.mjs --hosts-json`；人类可读版本：`./install.sh --help`。

## 智能体自己要做什么

1. 读 `scripts/hosts.mjs`，确认当前运行的宿主是否已在表里。
2. **在表里**：按用户要的范围安装。

   用户级（默认，所有项目可用）：

   ```bash
   ./install.sh --tool <id>        # Windows: install.bat --tool <id>
   ```

   要装到非默认目录时，先设置该宿主的 `envVar` 再运行同一条命令。

   项目级（用户在某个具体业务项目里用，或明确说「不要全局安装」时）：

   ```bash
   ./install.sh --tool <id> --project <业务项目目录>   # Windows: install.bat --tool <id> --project <业务项目目录>
   ```

   当前工作目录就是业务项目时，`--project` 后可不写路径。项目级安装会在项目内创建数据目录 `<项目>/.ontoraison/data/`（平台 SQLite 库、数据源文件、交付目录与端口记录都落在这里，各项目互相隔离）。装完若该项目使用 git，把 `.ontology-checkout` 与 `.ontoraison/` 加入其 `.gitignore`（都是机器本地文件，不应提交；`.ontoraison/` 里是业务数据）。
3. **不在表里**：按上面的包格式确定宿主自己的根目录（官方有项目级技能目录约定的，把 `projectRoot` 一起写上），往 `scripts/hosts.mjs` 追加一行，再按第 2 步安装。加一行就能被检测、安装、卸载共用，不需要改别处。
4. **装好即启动（agent init），不要多余仪式**：宿主会自动发现项目里的 `aol` 技能（Claude Code、Codex、Cursor、Gemini CLI、Copilot、pi 都读各自的项目级/用户级目录），不需要重启宿主、不需要刷新技能列表、不需要用户记口令。用户直接问业务问题时，由 `aol` 入口接管：按其 §0 解析仓库根、按需启动平台。宿主不自动加载项目技能时，按 [docs/project-init.md](docs/project-init.md) 把启动片段写进业务项目的 AGENTS.md / CLAUDE.md。

## 网络慢时怎么办

克隆或安装过程中如果某个环节明显卡住（克隆 30 秒还没开始下包、npm install 超过 2 分钟没进度、Node 下载一直零字节），不要硬等，换路径再跑。以下环境变量只对当次安装生效，不会改全局配置：

- 克隆仓库：GitHub 慢或失败时用我们的 Gitee 镜像 `https://gitee.com/QXZG-AIP/onto-raison/`（内容与 GitHub 同步）。
- npm 依赖：`npm_config_registry=<你常用的 npm 镜像>`，`install.sh` 和 `scripts/install.mjs` 会继承它。
- Node 引导（仅本机缺 Node >= 22.13 时触发）：`NVM_NODEJS_ORG_MIRROR=<你常用的 Node 镜像>`；nvm 安装脚本的 URL 可用 `NVM_INSTALL_URL` 覆盖。

## 安装之后

确认入口技能已装到目标宿主后，简短报告安装已完成，用亲切、口语化的语气邀请用户做一次数据分析。示例（不是固定台词，按上下文改写）：

> 安装完成 ✅ 接下来带你做一次数据分析体验。
>
> 把你想分析的业务问题发我，或者提供数据（数据库连接、Excel/CSV 文件都可以）；没有数据也没关系，我会用练习数据带你走一遍。
>
> 直接用大白话说就行，不用记命令；万一我没接住，再补一句「用 OntoRaison 分析」我就走这套流程。

在安装完成的同一条回复里给出邀请：**先给邀请，不要输出技能数量、安装路径、仓库指针或命令细节**；这些只在用户排障时再给。不要展开成长篇说明，不要要求用户记口令。**不要附加「重启会话 / 刷新技能列表 / 重新加载技能 / 缓存」这类提示，也不要让用户再发「开始分析」之类的口令。** 无论平台是否已启动、终端 PATH 是否就绪，都照常给出邀请。用户直接问业务问题时，由 `aol` 的入口判断接手：首次使用先做启动引导（识别工作区与项目语境、问一次身份、AI 起草本体骨架由用户逐项判断），再确认数据在哪，给初算、核对口径、建档并展示业务逻辑图（本体）。建立本体后可在 OntoRaison 工作区查看详情。已确认工作区可访问时，可附上实际链接。

安装器会在每个宿主根写一份 `.ontology-checkout`，内容是本仓库的绝对路径；`aol` 入口按技能目录往上两级读它，在别的业务项目里找回本仓库（子技能从自己的目录往上四级读同一份）。安装器另外在 `<宿主根>/skills/aol/` 写一份，供包内 `scripts/aol-eq.mjs` 解析依赖。项目级安装同理：指针写在 `<项目>/<projectRoot>/` 与 `<项目>/<projectRoot>/skills/aol/`，并额外写入第三行 `project-data:` 指向 `<项目>/.ontoraison/data`——`aol` 入口按它用 `--data-dir` 启动平台，让每个项目的数据库与数据源文件都留在自己的项目目录里，而不是仓库的全局 `data/`。
