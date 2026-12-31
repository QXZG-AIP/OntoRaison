# 绑定文档的保存、读取和修改

先按 `../../../references/runtime.md` §0.1 确定交付范围。只生成本地文件或只审查时交付文件或审查结果，到此停止。用户明确要求保存时，绑定与本体一起保存为新版本并填写变更说明。

## 服务根与标识

| 项 | 值 |
|---|---|
| 服务根 | 沿用入口选定的 `$BASE`，安装授权见 `../../../references/runtime.md` §0.1，启动见该文件 §0.2 |
| 列表 / 新建 | `GET` / `POST` **`/ontologies/{ontologyId}/bindings`**，`ontologyId` = `ont_` + 16 位十六进制 |
| 更新 / 删除 | `PUT` / `DELETE` **`/ontologies/{ontologyId}/bindings/{bindingId}`**，`bindingId` = `bind_…` |
| 定位本体 | `GET /ontologies` 用 `ontologyKey` 匹配语义名 |
| 预检 | 无 validate HTTP。编辑器在浏览器内对当前本体和绑定做 pair 预检（`validatePairContentBrowser`）。写入时服务端仍跑 `requireValidContent`（结构 + 语义）并连库核对 `classBindings` 的列 |

YAML 里的 `boundOntology` / `boundOntologyVersion` 只用于内容配对与版本钉定，**不能**当作 URL 里的 `{ontologyId}`。`ontologyId`、`bindingId` 是服务端记录 ID，与语义名无关。

## 前置条件

- 平台已启动（按 `../../../references/runtime.md` §0.2 启动；`GET /health` 返回 `{"ok":true,...}`）。
- 明确父本体的服务端 `ontologyId`：先用 `GET /ontologies` 按 `ontologyKey` 查找，由用户明确目标后再操作；同名或本地文件不能代替目标确认。
- 已在本地用 `aol-validate` 把本体与绑定都跑到 0 error。
- 用户明确确认本次是新建还是更新。

服务端保存是额外门禁，不能代替本地校验。更新 binding 使用**该 binding 自身**的 `revision`，不能用父本体的 `revision`。

## 新建与读回

1. 读取父本体：`curl -sS "$BASE/ontologies/$ID" | jq -r '.ontology.content'`。以该内容审查绑定，核对 `boundOntology`、`boundOntologyVersion`、类、属性和关系。
2. 列出已有绑定，避免撞 `bindingKey`：

   ```bash
   curl -sS "$BASE/ontologies/$ID/bindings" | jq -r '.bindings[] | "\(.id)\t\(.bindingKey)\t\(.revision)"'
   ```

   出现相同 `bindingKey` 时不自动覆盖或改名；先明确本次是新建还是修改。

3. 按 `../../aol-creator/references/publish.md` §7.7.4–7.7.6 保存新版本。提交本体基线 revision、完整绑定、`source: "agent"` 和非空 `changeDescription`。新绑定省略 ID，已有绑定传其自身 ID 和 revision。
4. 在返回的版本详情核对版本号、说明及 `bindingSnapshot`。

失败语义（响应体 `{code, message, error}`）：

| 状态 | code | 含义与处理 |
|---|---|---|
| 400 | `INVALID_CONTENT` | 结构或语义校验失败，`message` 是首条问题 → 回本地修正 |
| 400 | `INVALID_INPUT` | 缺 `content` / `expectedRevision` → 修请求 |
| 404 | `NOT_FOUND` | 本体或绑定不存在 → 核对 ID |
| 409 | `CONFLICT` | 同一本体下 `bindingKey` 已存在 → 问用户是改名还是更新既有绑定 |
| 409 | `REVISION_CONFLICT` | 该绑定的 `revision` 已变 → 重新读取，把差异给用户，不自动重试 |

## 读取与修改

用户提供两个 ID 时直接定位；仅提供本体时先列出再让用户选：`GET /ontologies/$ID/bindings` 返回全文，按 `bindingId` 精确选择。

修改时保留原稿，展示变更并校验；按上述步骤同时提交本体和绑定。基线变化时先重新读取差异。

## 凭证

绑定文件里 `connection` 只写平台上登记的**数据源 name**（`aol-db connections` 可见）。连接串与账号密码存在平台侧，读取时打码。不得把 host、端口、库名、账号、密码、token 或 DSN 写进绑定文件、回复、日志或任何持久化产物。

## 相关文档

- 发布到不可变版本：`../../aol-creator/references/publish.md` §7.7
- 数据源探查与只读查询：`../../aol-db/SKILL.md`
- 规则目录：`binding-validation-rules.md`、`tools/aol-validator/README.md`
