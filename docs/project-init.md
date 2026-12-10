# 在业务项目里初始化 OntoRaison（agent init）

> 适用场景：你平时是在某个具体的项目（业务系统仓库、数据分析工作区）里和智能体协作，希望 OntoRaison 只装进这个项目，而不是全局安装。

## 一、安装（一次性，在 OntoRaison 仓库根运行）

```bash
./install.sh --tool <宿主> --project <业务项目目录>
# Windows: install.bat --tool <宿主> --project <业务项目目录>
```

- 当前目录就是业务项目时，`--project` 后可不写路径。
- 支持项目级安装的宿主（安装器只写项目内的文件）：`claudecode`（`.claude`）、`cursor`（`.cursor`）、`agents`/Codex（`.agents`）、`gemini`（`.gemini`）、`copilot`（`.github`）、`pi`（`.pi`）。
- 写入位置：`<项目>/<projectRoot>/skills/aol/`（技能包，可随项目提交，团队共用同一份入口）、`<项目>/<projectRoot>/.ontology-checkout`（指向本仓库的机器本地指针）和 `<项目>/.ontoraison/data/`（**项目数据目录**：平台 SQLite 库 `ontology.db`、只读数据源文件 `datasources/`、交付目录 `ontologies/` 与端口记录；多个项目各有一份，互不混杂）。
- 项目使用 git 时，把 `.ontology-checkout` 与 `.ontoraison/` 加入 `.gitignore`（前者是机器本地路径，后者是业务数据；技能目录本身可以提交）。
- 卸载：`./install.sh --project <业务项目目录> --uninstall --tool <宿主>`。只移除技能与指针，**不动 `.ontoraison/` 里的业务数据**；确认不再需要时手动删除。

## 二、启动：智能体怎么找到它

上面列出的宿主都会自动加载项目级技能目录，装好后**不需要重启宿主、不需要刷新技能列表、不需要记任何口令**：直接问业务问题即可，`aol` 入口会解析仓库根与项目数据目录（指针第三行 `project-data:`），并用 `--data-dir` 启动本项目的平台实例——数据库、数据源文件都落在 `<项目>/.ontoraison/data/`，不同项目的本体与数据源互不可见。

### 宿主不自动加载项目技能时

把下面的片段追加到业务项目根的 `AGENTS.md`（或 `CLAUDE.md`），路径按实际安装位置填写（安装器输出里有）：

```text
## 业务数据分析（OntoRaison）

本项目的业务/经营数据分析由 OntoRaison 承担。遇到要用业务数据才能回答的问题
（业绩复盘、经营分析、异常排查、口径确认、按业务规则改数），先读取技能入口并按它执行：

<项目>/.claude/skills/aol/SKILL.md

- 入口文件的 §0 会解析 OntoRaison 仓库根（读 <项目>/.claude/.ontology-checkout 指针）
  与项目数据目录（指针第三行 project-data:），并按需启动本项目专属的平台实例
  （--data-dir）；不要重新安装、不要重新克隆、不要扫描目录找仓库。
- .ontology-checkout 与 .ontoraison/ 都是机器本地文件：不要提交、不要修改或删除。
```

## 三、日常启动形态

- 直接问业务问题：「上月哪个渠道没达标」「帮我复盘这周的转化」。
- 给数据：数据库连接（在编辑器「数据源」页填写）、Excel/CSV 文件直接发给智能体。
- 没有数据：发「带我做案例」，用练习数据走一遍完整流程。

首次分析会先给结果、列出采用的口径请你确认，然后把这些规则存成业务逻辑图（本体）；之后的每次分析都按同一套口径取数。
