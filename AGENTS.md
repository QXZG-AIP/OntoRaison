# AGENTS.md

这个仓库是 OntoRaison（Ontology Platform）。正在这个仓库里工作的智能体，先读这一页，再决定要不要、以及往哪里安装本体技能。

## 仓库提供什么

9 个技能，每个是 `skills/<技能名>/SKILL.md`，带 YAML frontmatter（`name` + `description`）：

`aol-guide`、`aol-creator`、`aol-analyzer`、`aol-use`、`agent-ontology-language`、`aol-data-binding`、`aol-db`、`aol-virtual-abox`、`aol-editor`。

## 技能装到哪里

所有智能体用同一套包格式，差别只在根目录：技能落在 `<宿主根>/skills/<技能名>/SKILL.md`。

宿主根目录的唯一事实来源是 [scripts/hosts.mjs](scripts/hosts.mjs)。每条记录：

```js
{ id, aliases, envVar, root, overlaps?, docs }
```

- `root` 是相对家目录的宿主根（如 `.claude`），`envVar` 是覆盖该根的变量，`docs` 是目录约定的出处。
- `overlaps` 表示这个根与列出的宿主共用，自动检测时跳过本宿主以避免重复加载。
- `aliases` 是同一宿主的其它 `--tool` 写法。Codex CLI 的目录就是 `.agents/skills`（不是 `~/.codex/skills`），所以 `codex` 是 `agents` 的别名，不是单独一行。

整表的机器可读版本：`node scripts/install.mjs --hosts-json`；人类可读版本：`./install.sh --help`。

## 智能体自己要做什么

1. 读 `scripts/hosts.mjs`，确认当前运行的宿主是否已在表里。
2. **在表里**：直接安装。

   ```bash
   ./install.sh --tool <id>        # Windows: install.bat --tool <id>
   ```

   要装到非默认目录时，先设置该宿主的 `envVar` 再运行同一条命令。
3. **不在表里**：按上面的包格式确定宿主自己的根目录，往 `scripts/hosts.mjs` 追加一行，再用 `--tool <id>` 安装。加一行就能被检测、安装、卸载共用，不需要改别处。
4. 只做用户级安装；本仓库不提供项目级安装。

## 安装之后

确认案例向导已装到目标宿主后，简短报告安装已完成。紧接着把跟做案例作为首次使用的首条建议，可以直接说：

> 首次使用建议先跟着案例走一遍。请在新的智能体对话里发送【带我做案例】。选好案例后，向导会准备平台和练习数据。

在安装完成的同一条回复里给出这项建议。平台尚未启动、当前会话需要重新加载技能，或终端 PATH 待刷新时，也照常给出。安装路径、工具细节和已请求的启动或验证结果可放在后面。收到【带我做案例】或同样的体验请求后再展示可选案例，选定后由向导准备环境。建立本体后可在 OntoRaison 工作区查看详情。已确认工作区可访问时，可附上实际链接。

安装器会在每个宿主根写一份 `.ontology-checkout`，内容是本仓库的绝对路径。`aol-guide` 靠它在别的业务项目里找回本仓库。
