# 编辑器数值审计

打开本体编辑器，点击侧栏的「数值审计」。有历史记录时，编辑器直接打开当前用户的最近一条记录。没有记录时，未开通的用户会看到「审计功能，敬请期待」，可以点击「访问官网」前往 [RAISON 官网](https://raison.qxzg-ai.com/)。已开通或持有可用技能缓存的实例会展示 Amazon 销售示例。直接打开示例链接时也会检查生成能力。

通过顶部按钮切换数值，点击数据来源图中的节点，查看计算方法、本体依据、原始 SQL 和参数。查看时不会执行 SQL。点击「置信度」可查看风险点、一致性核对和未审计数值。

置信度采用技能包的节点评分规则，只衡量依据完整度。示例数据仅用于演示，未经用户业务库核验。

点击「导出为 Word 文档」会下载当前记录中的全部数值、计算链路和共用依据。文件为 Word 兼容的 HTML 文档（`.doc`）。分享前请检查回答摘录、数据源、SQL 和参数中是否包含敏感信息。

## 给智能体返回可打开的结果

服务地址使用宿主已解析出的实际值。独立部署的 API 地址以 `/api` 结尾，编辑器地址指向已有 SPA。在需要登录的部署，调用者通过环境变量 `ONTOLOGY_ACCESS_TOKEN` 提供当前用户的短期访问令牌。不要写入提示词、命令行或链接。

```sh
node skills/aol/scripts/numeric-audit.mjs --api-base-url "$BASE" --web-url "$WEB" <<'JSON'
{"answer":"开机率为 75%。","target":"75%","evidence":"假设总数 20 台，运行 15 台，开机率为运行数除以总数。"}
JSON
```

用户只需问“这个数怎么算出来的？”。接入 AOL 的智能体按 [§0.3](../skills/aol/SKILL.md) 自动操作。无须打开网页或手动导入文件。

1. 发送原始回答、目标值与已脱敏的取数证据。省略 `target` 时选取最多五项结果。相同输入已保存时直接得到 `ready`。
2. 首次请求会得到 `needs_plan`。智能体按返回的 `instructions` 生成 JSON 对象，原样保留第一次输入，追加 `plan` 和 `skillDigest` 后通过 stdin 再调用一次。订阅密钥只保留在平台进程。
3. `ready` 包含 `results` 中的解释、计算式、方法、注意事项，以及整份报告的 `limitations`。直接用文字解释数字，区分复算与查证。如配置编辑器，再附「查看计算依据」链接。纯语言环境可以省略 `--web-url`。
4. 已有技能输出时也可以直接将 `numeric-audit-bundle` 交给同一命令，走保存接口。

## HTTP 接口

以下路径均相对于平台 API。JWT 模式使用调用者的用户 ID 隔离记录。无认证模式共享本地记录，适合单用户回环地址部署。

| 请求 | 行为 |
| --- | --- |
| GET /audits/capabilities | 返回 generate、status 和可选的 version |
| GET /audits | 列出最近 100 条摘要，不含原始包 |
| GET /audits/example | 返回只读示例，不写入用户历史 |
| GET /audits/:id | 返回当前用户的记录与原始 bundle |
| POST /audits | 校验并保存已有的原始技能 JSON |
| POST /audits/generate | 首次提交 answer、可选 evidence 和 target。202 返回 skill。追加 plan 和 skillDigest 再提交，200 返回记录及 bundle。409 表示版本已变，需重新获取。422 表示校验失败 |

聊天宿主也可先用 `{sourceRef, target}` 查询已保存的结果。`sourceRef` 是宿主为当前用户、会话、回答 ID 和版本生成的 64 位小写十六进制摘要。回答版本变化时必须换用新摘要。它只参与缓存定位，不授予消息读取权限。未命中时仍返回 `needs_plan`。智能体按需读取获授权的原会话后，宿主沿用上述两个字段，再提交原回答 `answer`、实际可用的 `evidence`、`plan` 和 `skillDigest`。平台执行相同的原文、证据和计划校验。第三方 AOL 脚本继续使用完整输入。

记录的元数据与技能 JSON 分开存放。需要原始包时，从记录详情接口读取 `bundle`。校验采用技能的 [JSON Schema](../apps/api/src/modules/audit/numeric-audit.schema.json)，兼容 1.x 中用计数表达 coverage.replies 的历史结果。单包最多 3 MB，每图最多 2000 节点和 8000 条边。相同用户和相同输入复用同一记录，重试相同输入不会覆盖已有记录。记录在 SQLite 或 MongoDB 中独立持久保存，宿主应独立规划保留期限。链接本身不授予权限。

## 订阅与本地执行

平台 API 在服务端配置 `ONTO_AUDIT_SERVICE_URL` 和 `ONTO_AUDIT_SUBSCRIPTION`。生产环境用 HTTPS，仅本机允许 HTTP。首次请求向分发服务发送 `GET /v1/skills/numeric-audit`，带 Bearer 令牌，之后用 ETag 检查更新。服务返回 `name`、`version`、`instructions` 以及指令原文的 SHA-256 摘要 `digest`。服务端不接收问题、回答、SQL、证据或生成计划。原始信息仍由宿主配置的智能体和其模型处理。

缓存默认保存在平台的 `data/audit-skills`，可指定持久化的 `ONTO_AUDIT_CACHE_DIR`。在服务地址不变的情况下，订阅到期或离线时沿用上次取得的版本。没有缓存且没有有效订阅时无法自动生成，查看、保存和导出仍可用。技能更新不覆写旧记录。

平台仅将智能体返回的 JSON 交给随开源仓库分发的 [本地编译器](../apps/api/audit/compiler.py)。运行需要 Python 3 标准库，默认使用 python3（Windows 为 python），可通过 `NUMERIC_AUDIT_PYTHON` 指定。Docker 镜像已配置安装步骤。编译器检查原文引用、图结构和证据，没有执行 SQL 或自动查库的权限。不能将结构校验通过视为业务数据真实无误。

嵌入式宿主可传入 `auditOnly` 阻止编辑器加载本体管理页面，并用 `auditLaunch.run()` 将一次点击解析为审计 ID。宿主仍须在其后端校验消息所有权和管理权限。对于通过查询参数启动视图的路由，保留 `tab` 和 `auditId`。
