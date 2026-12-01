# 绑定文档的保存、读取和修改

用 ontology-platform 的 REST 接口管理平台里可编辑的 binding YAML。只交付本地文件时不上传；**保存**（平台数据库）与**发布**（固化成不可变版本）是两件事，不要混为一步。

## 保存 ≠ 发布

| 阶段 | 做什么 | 入口 |
|------|--------|------|
| 可编辑文档 | 写入平台数据库，`revision` 递增 | `POST /api/ontologies/{ontologyId}/bindings`、`PUT /api/ontologies/{ontologyId}/bindings/{bindingId}` |
| 发布 | 本体 + 绑定一起固化成不可变版本，绑定内容写进 `bindingSnapshot` | `POST /api/ontologies/{ontologyId}/publish`（见 `skills/aol-creator/SKILL.md` §7.7） |

保存之后**不会**自动进入任何版本快照；只有 publish 才会把当时的内容钉到版本上。

## 服务根与标识

| 项 | 值 |
|---|---|
| 服务根 | 默认 `http://127.0.0.1:3088/api`（仓库内先 `./install.sh`，再按 `aol-editor` §0.2 的统一命令启动） |
| 列表 / 新建 | `GET` / `POST` **`/ontologies/{ontologyId}/bindings`**，`ontologyId` = `ont_` + 16 位十六进制 |
| 更新 / 删除 | `PUT` / `DELETE` **`/ontologies/{ontologyId}/bindings/{bindingId}`**，`bindingId` = `bind_…` |
| 定位本体 | `GET /ontologies` 用 `ontologyKey` 匹配语义名 |
| 预检 | 无 validate HTTP。编辑器在浏览器内对当前本体和绑定做 pair 预检（`validatePairContentBrowser`）。写入时服务端仍跑 `requireValidContent`（结构 + 语义）并连库核对 `classBindings` 的列 |

YAML 里的 `boundOntology` / `boundOntologyVersion` 只用于内容配对与版本钉定，**不能**当作 URL 里的 `{ontologyId}`。`ontologyId`、`bindingId` 是服务端记录 ID，与语义名无关。

## 前置条件

- 平台已启动（仓库内先 `./install.sh`，再按 `aol-editor` §0.2 启动；`GET /health` 返回 `{"ok":true,...}`）。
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

3. 新建（响应即写入结果，`revision` 为 1）：

   ```bash
   curl -sS -X POST "$BASE/ontologies/$ID/bindings" -H 'content-type: application/json' \
     --data "$(jq -n --rawfile c "$BINDING_FILE" '{content: $c}')"
   ```

4. 读回核对：`GET /ontologies/$ID/bindings`，按 `bindingId` 取回全文，比对 `bindingKey` 与内容。一致才算已保存。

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

修改时保留原稿，另存修订文件，展示变更供用户确认，再校验。写入前重新读取目标，确认 `revision` 未变：

```bash
curl -sS -X PUT "$BASE/ontologies/$ID/bindings/$BID" -H 'content-type: application/json' \
  --data "$(jq -n --argjson rev "$BINDING_REVISION" --rawfile c "$BINDING_FILE" \
    '{content: $c, expectedRevision: $rev}')"
```

`BINDING_REVISION` 必须是刚才读到的值。写入成功后再 `GET` 一次核对 `revision` 已递增。

## 凭证

绑定文件里 `connection` 只写平台上登记的**数据源 name**（`aol-db connections` 可见）。连接串与账号密码存在平台侧，读取时打码。不得把 host、端口、库名、账号、密码、token 或 DSN 写进绑定文件、回复、日志或任何持久化产物。

## 相关文档

- 发布到不可变版本：`skills/aol-creator/SKILL.md` §7.7
- 数据源探查与只读查询：`skills/aol-db/SKILL.md`
- 规则目录：`references/binding-validation-rules.md`、`tools/aol-validator/README.md`
