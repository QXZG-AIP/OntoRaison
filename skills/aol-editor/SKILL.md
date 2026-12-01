---
name: aol-editor
description: OntoRaison usage guide and editor entry — explain its features and how to use it, open and start the ontology editor, route existing-ontology model changes to the `aol-creator` edit mode, add or update data sources, and route binding-file work to `aol-data-binding`. Use for 启动本体编辑器, 启动编辑器, 打开本体编辑器, 打开编辑器, 本体编辑器启动慢, 找不到 OntoRaison 仓库, 怎么用, 有哪些功能, 编辑本体, 改数据源. Not for building a new ontology.
author: QXZG
license: Apache-2.0
---

# Ontology Editor — OntoRaison 使用入口与本体编辑

> 定位：OntoRaison 的使用入口。用户问它是什么、怎么用、有哪些功能（§7），或要对**已经存在的**本体、数据源做点什么时走本技能——本技能负责把人送到正确的界面位置，并把模型改动交给 `aol-creator` 编辑模式安全写回平台。
>
> 边界：从零构建新本体走 `aol-creator`；只查 AOL 语法走 `agent-ontology-language`；生成或审查绑定文件走 `aol-data-binding`；基于本体的数据分析走 `aol-analyzer`；只读查数据走 `aol-db`。本技能不重复它们的规范。

---

## 0. 仓库根与运行环境

> 本节是运行面的唯一事实来源。先解析 `$ROOT`，再启动平台；两者都只做一次。

### 0.1 解析仓库根（只做一次）

按顺序执行，命中即停：

1. 当前工作目录同时有 `skills/aol-creator/SKILL.md` 和 `scripts/install.mjs` → `$ROOT` 就是当前目录，不读指针。
2. 否则读取本技能目录往上两级的 `.ontology-checkout`。本技能目录是本文件 `SKILL.md` 所在目录；已安装副本形如 `<宿主根>/skills/aol-editor/SKILL.md`，往上两级就是 `<宿主根>/.ontology-checkout`。WorkBuddy 的宿主根是 `%USERPROFILE%\.workbuddy`，Codex 是 `%USERPROFILE%\.agents`。
3. 指针不存在、读不到、不是绝对路径，或 `<路径>/skills/aol-creator/SKILL.md`、`<路径>/scripts/install.mjs` 缺一 → 停下，只报实际原因，请用户在 OntoRaison 仓库根重新开始。

读取指针时跳过空行和去掉首尾空白后以 `#` 开头的行；剩下的第一行去掉首尾空白，整行当作路径，后面的行忽略。

Windows 指针通常是 `D:\...`：PowerShell 直接使用；Git Bash 转成 `/d/...`，WSL 转成 `/mnt/d/...`。不要在 bash 里直接 `cd "D:\..."`。

**路径纪律（启动前不要耗在找路径）：**

- `$ROOT` 只解析一次，后续命令一律先 `cd "$ROOT"` / `Set-Location "$ROOT"`；不要每一步重新猜。
- 只检查上面两个候选。禁止用 `Get-ChildItem -Recurse`、`find /`、`where`、`Glob`、`rg --files` 扫家目录、磁盘或各宿主 `skills` 目录找 `SKILL.md`、`install.mjs` 或仓库。
- 不要从 GitHub clone；不要因为找不到就运行安装、`npm install` 或构建。找不到就按第 3 条停下。
- 启动只需要仓库根、`.dev.local.ports` 和 `$BASE/health`；不要为了启动先读 `README`、`AGENTS.md`、目录树或其他技能文件。

| 用途 | 本仓怎么做 |
| --- | --- |
| 启动平台 | 见 §0.2；只在健康检查失败时启动一次。尚未安装时，先说明安装会覆盖同名受管技能；仅经用户明确同意后才运行 `$ROOT/install.sh`（Windows 用 `$ROOT\install.bat`）。不要把问功能、打开页面或启动服务视为安装授权 |
| 打开编辑器 | 见 §0.2；**带场景参数**，地址表见 §2 |
| 平台 API 地址 | `$BASE` 按 `API_GATEWAY_BASE_URL` 拼 `/ontology-platform/api` → `http://127.0.0.1:<api 端口>/api` 解析；用户明确指定目标时以目标为准。去掉尾部 `/` |
| 校验本体 / 绑定 | 编辑器「校验」在浏览器内走 `@ontology/aol-validator/browser`（绑定预检用 `validatePairContentBrowser`）。文件校验用 `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`；全局已安装时可用 `aol-validate <file>`。不要用 `npx aol-validate`（npm 上没有这个包）。没有 `POST /ontologies/validate` 或 `POST /ontologies/:id/bindings/validate` |
| 列出已登记数据源 | `GET "$BASE/datasources"`；交接给其他技能或 CLI 时沿用已确认的 `$BASE` |
| 交付目录 | `$ROOT/ontologies/` |
| 持久化 | 本体 `/api/ontologies`、绑定 `/api/ontologies/:id/bindings`、数据源 `/api/datasources` |
| 服务端行为 | 以 `$ROOT/apps/api/src/modules/ontology/documentService.ts` 与 `$ROOT/apps/api/src/modules/datasource/handlers.ts` 为准 |

### 0.2 启动并打开编辑器（已运行则直接打开）

目标：平台已运行时 ≤ 3 秒返回；首次启动最多等 45 秒。不要重复启动、不要安装/构建、不要扫描目录。

1. **读端口**：启动前读 `$ROOT/.dev.local.ports` 一次，取 `api` / `web`；文件不存在才用缺省 `3088` / `3091`。若目标是外部部署，按部署地址解析 `$BASE`，不要用本机端口覆盖；没有该部署的 Web 地址时不要打开本机页面。
2. **探活**：请求 `$BASE/health`，超时 3 秒；HTTP 200 就跳过第 3、4 步直接打开页面。不要先启动。
3. **未运行才启动一次（统一命令，交给当前环境的受管后台任务）**：
   - 统一启动命令（不依赖当前目录，Windows / Linux / macOS 通用）：
     `node "<仓库根>/scripts/dev.mjs" local`
     把 `<仓库根>` 换成已解析的 `$ROOT`；Windows 也可写成 `node "$ROOT\scripts\dev.mjs" local`。这就是原来的 local 模式，不是 Docker。
   - 把这条命令交给当前运行环境提供的受管后台任务或长驻会话执行，使命令返回后任务仍由该环境持有。任务启动后不要主动停止或关闭会话。
   - 不要用 `Start-Process ... -WindowStyle Hidden` 或 `nohup ... &` 包一层。统一用上面的 `node` 命令，不要把 `start.bat` 当跨平台命令。
   - 当前环境没有受管后台任务能力时，在不会被本轮命令结束而关闭的终端会话里运行同一条命令，并保持该会话；这是兜底。
   - 只调用一次。不要 `npm install`、`npm run build`、清 Vite 缓存或重建；这些由安装流程负责。启动失败（缺 Node/依赖）时报精确错误，请用户运行安装，不自动安装。
4. **等就绪（另起一条命令）**：后台任务进入运行状态后，另起一条命令重新读一次 `.dev.local.ports`（最多等 5 秒出现或更新）；之后每 1 秒请求一次 `$BASE/health`，最多 45 秒，返回 200 立即停止。若当前环境的启动调用本身阻塞，不要等它退出才探活；先确认任务已启动，再用另一条命令探活。
5. **打开页面**（必须执行，已打开同一 URL 则不重复；按能力优先选一种）：
   1. 宿主自带的开页面能力（首选）：例如 Trae 的 `OpenPreview`，需传入**本次真实启动或探活那条命令的 `command_id`** 与完整 URL。
   2. 系统默认浏览器：macOS `open "<url>"`；Windows `Start-Process "<url>"`；Linux `xdg-open "<url>"`。命令应立刻返回，不要阻塞。
   两种方式都不可用（无图形界面、SSH / 容器）时，不重试、不报错中断，直接进入第 6 步。
6. **给编辑器链接**（兜底 + 可复制）：单独一行写成可点击的 Markdown 超链接，链接文字与地址相同，**不要**放进反引号，**不要**写成同一行的「链接：http://...」。

**继续条件**：只有 `/api/health` 返回 `200` 才继续。45 秒仍未就绪或启动失败，报告精确命令、退出码、关键输出和启动日志位置，停在原地等用户处理。

---

## 1. 先判断用户要做什么

| 用户意图 | 走向 |
| --- | --- |
| 改本体结构 / 属性 / 关系 / 指标 | §3 定位本体 → 加载 `aol-creator` §2.1 编辑模式 |
| 只新增或修改数据绑定 | 移交 `aol-data-binding`，沿用本轮确认的平台和父本体；按该技能的绑定保存流程处理，不自动发布本体 |
| 添加、修改或删除数据源 | §5 数据源；删除由用户在界面操作 |
| 只想看看某个本体 | §3 定位本体 → §2 打开 `?ontology=` |
| 问它是什么、怎么用、有哪些功能 | §7 回答使用问题 |
| 想被带着走一遍完整案例 | 移交 `aol-guide` |
| 从零建一个新本体 | 移交 `aol-creator` |
| 用本体做数据分析 | 移交 `aol-analyzer` |
| 按本体查、改、删实例数据 | 移交 `aol-use` |
| 不落库直接查实例与指标 | 移交 `aol-virtual-abox` |

**一次只推进一件事。** 改动前后都要让用户看到全貌（草稿、差异、校验结果），不要静默改完就宣布成功。

---

## 2. 打开编辑器：场景 → URL

| 场景 | 地址 |
| --- | --- |
| 浏览或编辑某个本体 | `http://localhost:<web 端口>/?ontology=<id>` |
| 数据源列表（增改删） | `http://localhost:<web 端口>/?tab=datasources` |
| 还没有具体对象 | `http://localhost:<web 端口>/` |

当前 Web 不支持 `?focus=` 直达实体；要定位某个类，先打开 `?ontology=<id>`，再在界面里选中。不要拼 `focus`，也不要因此重复打开页面。

---

## 3. 定位对象

**本体**：平台是唯一权威来源；先用已确认的 `$BASE` 列出本体，按用户给出的平台 ID 或 `ontologyKey` 精确匹配。不要先扫本地 `./ontologies/`、搜索 `.aol.yaml` 或遍历项目目录。若只给了显示名，列出匹配项，请用户确认 ID 或 `ontologyKey` 后再写。

在 bash 下用下面的片段；Windows PowerShell 用 `curl.exe` 或 `Invoke-RestMethod`，不要用 `curl` 别名（PS 5 会把它当 `Invoke-WebRequest`）。

```bash
RESP=$(curl -sS -w '\n%{http_code}' "$BASE/ontologies")
CODE=${RESP##*$'\n'}
BODY=${RESP%$'\n'*}
```

分别检查 `curl` 退出码、HTTP 状态和响应体；不要用会丢弃错误正文的 `curl -f`。没有有效的 2xx 响应时按 §6 处理。

- **目标明确且唯一匹配** → 记下 `id` 和 `ontologyKey`，从详情读取原稿与 revision。
- **用户指定的目标无匹配** → 停下；不能拿列表中唯一的另一条代替，也不能自动新建。
- **未指定或有歧义** → 列出候选，等用户选择；即使只有一条，也先确认它是用户要改的对象。

**数据源**：用 `GET /datasources` 按 ID 或逻辑连接名精确定位；没有唯一目标就不写。返回的掩码字段不是凭证，不得原样回传。

---

## 4. 编辑本体

### 4.1 界面操作

**用户在界面改**（拖图、改 YAML、点保存）：本技能只做两件事——把页面开到位（§2），并讲清「改动先存草稿，点发布才生成新版本」。

### 4.2 agent 代改

编辑已有本体的唯一流程是加载 `aol-creator` §2.1 编辑模式。本技能不维护另一套基线、差异、校验、写回或回读步骤。

只改显示名、错别字等轻量修改也走同一入口；creator 会按 §2.1 第 2 步跳过建模检查。

交接内容：`$ROOT`、已锁定的 `$BASE`、本体 `id` / `ontologyKey`、当前 `revision`、用户要改什么、授权级别（draft-only / publish）、本次涉及的绑定，以及已打开的 `?ontology=` URL。告知 creator 直接使用 `$ROOT`、`node "$ROOT/tools/aol-validator/dist/bin.js"` 和 `$ROOT/skills/aol-creator/scripts/aol-eq.mjs`，不要重新解析仓库根或搜索路径。编辑流程、草稿与发布选择、版本预检和回读都由 creator 执行。

若 `aol-creator` 未安装或无法加载，停下并说明缺少该技能；不要自行发明写回流程。

---

## 5. 数据源

### 5.1 添加、改名和删除

- **添加或修改连接**：按 §2 打开「数据源」，由用户填写连接参数和凭证。界面需要先保存再测试时，提示用户保存后点「测试连接」；测试未通过，不把该连接用于绑定或分析。
- **改名**：绑定按逻辑连接名查找数据源。先查可见的绑定和发布快照对旧名的引用，说明无法核验的范围；有依赖时先确认如何迁移、重发受影响版本并保留旧名供仍在使用的版本查询。不清楚时保持原名；普通配置更新不得改名。
- **删除**：先确认具体数据源并说明已知依赖及未核实范围。只打开相应界面，由用户亲自删除；agent 不调用删除接口，也不代点删除。删除的是平台里的连接配置，不是外部数据库。

### 5.2 连接测试与非敏感更新

- 测试已登记连接时，`POST /datasources/test` 传 `{id, connection: {}}`，由服务端使用已有凭证；带 `id` 的测试会更新连接状态和上次测试时间，不是纯读操作。只有 HTTP 2xx 且响应体 `ok === true` 才视为通过；HTTP 200 配 `ok: false` 仍是失败，不继续 agent 写入。
- agent 仅在明确授权、目标精确匹配时更新非敏感元数据（如说明），不更换连接目标、驱动或名称。`PUT /datasources/:id` 需要完整有效的配置；提交前重读并确认未变化。普通账号密码模式可用空字符串保留原凭证；MongoDB URI 模式不能省略 `uri`，需整串重发或交回界面。不能可靠保留未改字段时，交回界面操作。
- 不得把 GET 返回的掩码填回请求，也不要在命令、日志、文件或回复中展开密码、连接串或其他凭证。只汇报数据源名称、驱动、测试结果和脱敏错误。

---

## 6. 失败与冲突

- **数据源操作**：并发冲突时读回该数据源的最新记录，把差异告诉用户；只有用户确认后才能在新基线上重新应用。写入超时、连接中断、报错或回读不一致时不自动重试；用同一 `$BASE` 只读核对实际状态，报告已落盘、未落盘和无法确认的部分。
- **本体与绑定写回**：按 `aol-creator` §2.1 的「失败与冲突」处理，不在本技能另起一套。
- **报告证据**：非 2xx 报告 HTTP 状态和脱敏后的 `code` / `message` 或 `error`；无 HTTP 响应则报告传输错误。不根据失败响应推断「完全没写入」，也不在回读确认前声称已保存或已发布。

---

## 7. 回答使用问题

用户问 OntoRaison 是什么、怎么用、有哪些功能、怎么开始、开源版能做什么时，用本节回答。**先读仓库里的真实文档再答，不要凭印象编。**

| 问题类型 | 事实来源 |
| --- | --- |
| 产品定位、四步流程、开源版能力 | `$ROOT/README.md`（英文 `$ROOT/README.en.md`） |
| 开发、构建、测试、目录职责 | `$ROOT/docs/DEVELOPMENT.md` |
| 仓库约定、提交规范、技能清单 | `$ROOT/AGENTS.md` |
| 端到端可跑通的案例 | `$ROOT/examples/assembly-line-sim/`，先读它的 `brief/brief.md` |

回答时的要求：

- 用用户的语言回答，给**具体入口**（界面位置、技能名、文档路径），不要只说「在文档里」。
- 谈「有哪些功能」时对应到能力，不要用形容词堆砌：

  | 能力 | 怎么用 |
  | --- | --- |
  | 构建本体 | 移交 `aol-creator`；编辑器入口见 §2 |
  | 编辑既有本体 | 本技能定位后交给 `aol-creator` §2.1；数据源仍由本技能 §5 处理 |
  | 基于本体做分析 | 移交 `aol-analyzer` |
  | 只读查数据 | 移交 `aol-db` |
  | 不落库直接查实例与指标 | 移交 `aol-virtual-abox` |
  | 写数据绑定 | 移交 `aol-data-binding` |
  | 跟着案例走一遍 | 移交 `aol-guide` |

- 用户想被**带着走一遍完整案例**（而不是问概念）时，移交 `aol-guide`。
- 纯功能或用法咨询只读文档，不安装、不启动、不打开平台。用户明确要打开页面或执行平台操作时，才按 §0.2 继续。

---

## 8. 技能协作

- `aol-creator`：从零构建新本体；编辑既有本体的唯一流程是加载其 §2.1 编辑模式。本技能只负责平台定位、写入授权与页面。
- `aol-data-binding`：生成、审查及保存独立绑定；平台保存按其 `references/binding-storage.md`，并使用本轮锁定的平台与对象，不自动发布。
- `agent-ontology-language`：AOL 字段合法值、数据类型、约束、命名。
- `aol-db`：数据源只读探查（tables / views / schema / query）。
- `aol-analyzer`：基于本体的多步数据分析。
- `aol-use`：按本体查询、新增、修改、删除实例；实例数据不在本技能处理。
- `aol-virtual-abox`：不落库直接查实例与指标。
- `aol-guide`：带用户走完整案例。
