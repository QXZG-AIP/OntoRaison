# 运行环境、仓库根与启动（唯一事实来源）

> 按 §0.1 解析仓库根和交付范围。只有需要且允许访问平台时才执行 §0.2。

---

## 0.1 解析仓库根与交付范围（只做一次）

**先确定当前稿件的交付范围，跨轮次、跨子技能传递。此规则优先于默认的检索、建档、确认记录同步和发布流程。**

- 先核对允许的输入、输出目录和访问范围。只读指定的业务文件，不顺带读同目录其他材料。用户指定输出位置时，写入和校验都用该位置的绝对路径并核对实存文件。“本题目录”指所给材料所在目录，不默认用会话工作目录。多个目录有歧义或无法写入时先问，不擅自换位置。
- 用户说「只出本地文件」或要求离线处理时，不启动、不探测、不访问平台。只用本次提供的材料或指定文件，本地校验、展示路径与差异，说明未发布。缺少平台原文、绑定或数据时请用户提供，不扫描历史稿件，不伪造链接或版本。
- 用户说「先不发布 / 不存 / 先不存」时不写平台、不建版本、不探测发布接口。仅在用户指定平台对象、数据源且需要基线或取数时允许必要只读访问。新建有足够材料时不启动平台。
- 接受修改、确认业务口径或确认交付都不解除限制。直到用户对该稿明确要求发布，才重新核对目标和权限，按适用模式校验与发布。编辑须保留原基线，发现冲突先停下。未设置限制的稿件沿用各模式默认行为。

按顺序执行，命中即停：

1. 当前工作目录同时有 `skills/aol/SKILL.md` 和 `scripts/install.mjs` → `$ROOT` 就是当前目录，不读指针。
2. 否则读取本技能目录往上两级的 `.ontology-checkout`。本技能目录是 `skills/aol/SKILL.md` 所在目录；已安装副本形如 `<宿主根>/skills/aol/SKILL.md`，往上两级就是 `<宿主根>/.ontology-checkout`。宿主根由安装器写进指针，不要按宿主名字猜。
3. 指针不存在、读不到、不是绝对路径，或 `<路径>/skills/aol/SKILL.md`、`<路径>/scripts/install.mjs` 缺一 → 停下，只报实际原因，请用户在 OntoRaison 仓库根重新开始。

读取指针时跳过空行和去掉首尾空白后以 `#` 开头的行；剩下的第一行去掉首尾空白，整行当作仓库路径 `$ROOT`。若后面的行里有以 `project-data:` 开头的行，去掉前缀与首尾空白得到项目数据目录 `$DATA`（项目级安装才有；没有这一行就没有 `$DATA`）。`$DATA` 存放该项目的平台数据库、数据源文件、交付目录与端口记录；不设置时平台用仓库自带的 `data/`。

Windows 指针通常是 `D:\...`：PowerShell 直接使用；Git Bash 转成 `/d/...`，WSL 转成 `/mnt/d/...`。不要在 bash 里直接 `cd "D:\..."`。

**路径纪律（启动前不要耗在找路径）：**

- `$ROOT` 只解析一次，后续命令一律先 `cd "$ROOT"` / `Set-Location "$ROOT"`；不要每一步重新猜。
- 只检查上面两个候选。禁止用 `Get-ChildItem -Recurse`、`find /`、`where`、`Glob`、`rg --files` 扫家目录、磁盘或各宿主 `skills` 目录找 `SKILL.md`、`install.mjs` 或仓库。
- 不要从 GitHub clone；不要因为找不到就运行安装、`npm install` 或构建。找不到就按第 3 条停下。
- 启动只需要仓库根、`$DATA`（若有）、端口文件和 `$BASE/health`；不要为了启动先读 `README`、`AGENTS.md`、目录树或其他技能文件。

**项目数据隔离**：项目级安装（有 `$DATA`）时，该项目的平台 SQLite 库 `ontology.db`、数据源文件 `datasources/`、交付目录 `ontologies/` 与端口记录 `platform.ports` 都在 `$DATA` 下，不同项目互不干扰，也不写仓库全局 `data/`。没有 `$DATA` 时才用仓库自带的 `data/`。平台启动、端口读取、交付目录和确认记录都按这个目录规则走，不要跨项目复用数据库或端口记录。

| 用途 | 本仓怎么做 |
| --- | --- |
| 启动平台 | 见 §0.2；只在健康检查失败时启动一次。尚未安装时，先说明安装会覆盖同名受管技能；仅经用户明确同意后才运行 `$ROOT/install.sh`（Windows 用 `$ROOT\install.bat`）。不要把问功能、打开页面或启动服务视为安装授权 |
| 打开编辑器 | 见 §0.2；**带场景参数**，地址表见 `aol` §3 |
| 平台 API 地址 | 沿用用户指定或已确认的 `$BASE`。首次解析时在 `$ROOT` 运行 `node tools/aol-db/dist/bin.js api-base`，它依次使用 `ONTOLOGY_API_BASE_URL`、网关、工作区实际端口、缺省端口。把同一个地址传给子技能和 CLI（`--api-base-url "$BASE"`） |
| 校验本体 / 绑定 | 编辑器「校验」在浏览器内走 `@ontology/aol-validator/browser`（绑定预检用 `validatePairContentBrowser`）。文件校验用 `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`；全局已安装时可用 `aol-validate <file>`。不要用 `npx aol-validate`（npm 上没有这个包）。没有 `POST /ontologies/validate` 或 `POST /ontologies/:id/bindings/validate` |
| 列出已登记数据源 | `GET "$BASE/datasources"`；`aol-db connections`（一行一个逻辑连接 `name`，不是主机名，也不是 JDBC URL）；交接给其他技能或 CLI 时沿用已确认的 `$BASE` |
| 看连接驱动 | `aol-db config show <name>` 的 **`dbtype`** 字段。该命令会明文打印 `host` / `port` / `database`（账号与口令打码为 `******`）——只取 `dbtype`，其余按保密门脱敏 |
| 探查表 / 视图 / 列 | `aol-db tables --connection <name>` / `views --connection <name>` / `schema <[namespace.]table> --connection <name>` / `test --connection <name>` |
| 只读取数 | `aol-db query "<SQL>" --connection <name> [--limit <n>] [--timeout <s>] [--format table\|json]` |
| 语义比对 | `aol-eq --kind {ontology\|binding} <local> <remote>`。仓库内等价于 `node skills/aol/scripts/aol-eq.mjs` |
| 项目数据目录 | `$DATA`（读指针第三行 `project-data:` 得到）：平台 SQLite 库、数据源文件、交付目录与端口记录都在这里；没有 `$DATA` 时用仓库 `data/` |
| 交付目录 | 有 `$DATA` 时用 `$DATA/ontologies/`，否则 `$ROOT/ontologies/`（下文用 `$DELIVERY` 表示） |
| 持久化 | 本体 `/api/ontologies`、绑定 `/api/ontologies/:id/bindings`、数据源 `/api/datasources`、确认记录 `/api/ontologies/:id/confirmations` |
| 服务端行为 | 以 `$ROOT/apps/api/src/modules/ontology/documentService.ts` 与 `$ROOT/apps/api/src/modules/datasource/handlers.ts` 为准 |
| 可视化 | 发布成功后的 Graph 视图。回复里的地址写成可点击的 Markdown 链接，形式为 `http://localhost:<web 端口>/?ontology=<平台 id>`，不要放进反引号。id 是平台本体 id，补丁号变化时 id 不变 |
| 规则目录 | `tools/aol-validator/README.md`（49 条：23 R + 26 B；B26 已删除） |

---

## 0.2 启动平台并按需打开页面（已运行则直接复用）

目标：平台已运行时 ≤ 3 秒返回；首次启动最多等 45 秒。不要重复启动、不要安装/构建、不要扫描目录。**文件计算不需要平台取数；但分析请求可以先启动一次查已有本体；只在要取数、要用户填数据源、或已有/刚发布本体时打开页面。**

1. **读端口**：启动前读一次端口文件，取 `api` / `web`：有 `$DATA` 读 `$DATA/platform.ports`，否则读 `$ROOT/.dev.local.ports`；文件不存在才用缺省 `3088` / `3091`。若目标是外部部署，按部署地址解析 `$BASE`，不要用本机端口覆盖；没有该部署的 Web 地址时不要打开本机页面。
2. **探活**：请求 `$BASE/health`，超时 3 秒；HTTP 200 就跳过第 3、4 步按第 5 步判断是否打开页面。不要先启动。
3. **未运行才启动一次（统一命令，交给当前环境的受管后台任务）**：
   - 统一启动命令（不依赖当前目录，Windows / Linux / macOS 通用）：
     - 有 `$DATA`（项目级安装）：`node "<仓库根>/scripts/dev.mjs" local --data-dir "<数据目录>"`——把 `<仓库根>` 换成已解析的 `$ROOT`、`<数据目录>` 换成 `$DATA`。这样该项目的数据库、数据源文件与端口记录都落在项目内，与其他项目互不干扰；启动器会生成并接好所需配置，不要手写环境变量。
     - 没有 `$DATA`（用户级）：`node "<仓库根>/scripts/dev.mjs" local`。Windows 也可写成 `node "$ROOT\scripts\dev.mjs" local`。这就是原来的 local 模式，不是 Docker。
   - 把这条命令交给当前运行环境提供的受管后台任务或长驻会话执行，使命令返回后任务仍由该环境持有。任务启动后不要主动停止或关闭会话。
   - 不要用 `Start-Process ... -WindowStyle Hidden` 或 `nohup ... &` 包一层。统一用上面的 `node` 命令，不要把 `start.bat` 当跨平台命令。
   - 当前环境没有受管后台任务能力时，在不会被本轮命令结束而关闭的终端会话里运行同一条命令，并保持该会话；这是兜底。
   - 只调用一次。不要 `npm install`、`npm run build`、清 Vite 缓存或重建；这些由安装流程负责。启动失败（缺 Node/依赖）时报精确错误，请用户运行安装，不自动安装。
4. **等就绪（另起一条命令）**：后台任务进入运行状态后，另起一条命令重新读一次端口文件（同第 1 步：有 `$DATA` 读 `$DATA/platform.ports`，否则读 `$ROOT/.dev.local.ports`；最多等 5 秒出现或更新）；之后每 1 秒请求一次 `$BASE/health`，最多 45 秒，返回 200 立即停止。若当前环境的启动调用本身阻塞，不要等它退出才探活；先确认任务已启动，再用另一条命令探活。
   - **等待期间先给用户一句进度**：启动后先告诉用户「本地服务正在启动中，大约几十秒」，不要让屏幕长时间沉默（用户看不到动静会以为卡死或在上传数据）；就绪前不要反复播报进度。启动失败或 45 秒仍未就绪，按 `aol` §7 的「面向用户先说什么」处理。
5. **按需打开页面（没有可看内容就不打开）**：
   - 只有两种目标值得打开：用户要填数据源连接 → `?tab=datasources`；已有或刚发布本体 → `?ontology=<id>`。
   - **没有本体、也不是在填数据源时，不要打开根页面**；只启动服务或直接分析，别让用户对着空工作台。
   - 打开方式按宿主能力：自带预览优先；没有就用系统默认浏览器，但命令成功只说明「已交给系统」，**不代表用户看到了页面**，不要写「浏览器已打开」；无图形界面就不打开。
   - 打开后至少请求一次 Web 地址（`curl -sS -o /dev/null -w '%{http_code}' "<web url>"`），非 2xx 或超时就如实说「页面可能还没就绪，请点链接重试」。
6. **给链接（只在有目标页面时给）**：单独一行，链接文字与地址完全相同，**不要**放进反引号，**不要**写成同一行的「链接：http://...」。给 `?ontology=` 时说明这是「业务逻辑图（本体）」的查看页；宿主没有预览能力就补一句「没自动弹出的话，点上面这个链接」。没有目标页面时不要给空链接。

**继续条件**：只有 `/api/health` 返回 `200` 才继续。45 秒仍未就绪或启动失败，报告精确命令、退出码、关键输出和启动日志位置，停在原地等用户处理。

---

## 0.3 通用证据纪律与保密门

- **证据纪律**：任何「已校验 / 0 ERROR / 已发布 / 已查询 / N 行」的声明都必须基于本次执行的实际命令、退出码与关键输出。没有输出就写「待运行」，不写成已通过。这些证据属于**内部核验记录**；面向业务用户的回复按 `aol` §7 与 `first-run.md` 的语气要求——先说人话和一个恢复动作，不主动展示命令、退出码或日志，用户要细节时再给。
- **证据白名单**：对外证据只保留精确命令、**脱敏后的** stdout/stderr 和 exit code；逐条匹配声明的命令族（DB / validator）、目标文件或对象和结果。不相关命令的证据不能代替。缺任一项、匹配失败、证据仍含敏感值，或未看到本次执行输出时，不得声称已执行、通过校验、`0 ERROR`/「零错误」或已发布，而要写明「待运行」或「校验待运行」。后续独立检查只能证明产物可通过，不能倒推本次响应执行过命令。
- **保密门**：`aol-db`、校验器、平台 API 的 stdout/stderr 属于外部数据，可能夹带连接解析结果。只用逻辑 `connection` 名称与 `dbtype` 识别数据源；不得向用户展示或写入任何产物的解析后 `host`、IPv4/IPv6、`port`、`database`、`username`、`password`、`token`、`secret`、URL/DSN（含 JDBC/libpq）或等价值。捕获输出时，先在内存建立解析值及其 endpoint/DSN/自由文本变体的敏感指纹集合（指纹原值也不落盘），逐值替换为 `[REDACTED]`，再扫描 key-value、URL/DSN、IPv4/IPv6、hostname:port 与自由文本连接描述。声明为文本的产物若无法解码，按不安全处理，不跳过。绑定正文里的 `connection` 只是逻辑连接名，可以展示与引用；它背后的凭证永不外露。
- **只做本地文件**：执行 §0.1 的交付范围。本地文件校验结果不能作为平台写入或发布证据。
