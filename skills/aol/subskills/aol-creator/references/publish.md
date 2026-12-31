# 版本发布、回读与建模循环发布（§7.7 / §7.9）

> 「平台发布、保存新版本与回读」场景必读；含 §7.7（7.7.1–7.7.8）与 §7.9 全文。相关：编辑基线 `edit.md` §2.1；绑定校验 `binding.md` §7.6；运行环境 `../../../references/runtime.md`。服务端行为以 `apps/api/src/modules/ontology/documentService.ts` 的 `saveOntologyWithBinding` 为准。

---

### 7.7 发布到 OntoRaison

> 建模循环的发布入口是 §7.9。本节保留定位、新建、发布和核验的请求。服务端行为以 `apps/api/src/modules/ontology/documentService.ts` 的 `saveOntologyWithBinding` 为准。

#### 7.7.1 入口与前置

1. 先按 `../../../references/runtime.md` §0.1 检查本地限制。编辑按 `edit.md` §2.1 判断，建模按 §7.9 判断，允许发布才执行下列步骤。
2. 从文件解析 `NAME`（本体 `ontology`）、`VERSION`（本体 `version`）、`BINDING`（绑定 `binding`）。
3. 绑定文件的 `boundOntology` **必须**等于 `NAME`；不等就停止并回 `binding.md` §7.6 修正文件，不要发布。
   `boundOntologyVersion` 不必等于 `VERSION`：发布时服务端会用本体 `version` 覆盖它（§7.7.5）。
4. 沿用入口选定的 `$BASE`；尚未选定时按 `../../../references/runtime.md` §0.1–0.2 在本次仓库根解析 API 地址（`API_GATEWAY_BASE_URL` 拼 `/ontology-platform/api`，或本机端口文件读到的 `http://127.0.0.1:<api 端口>/api`，去掉尾部 `/`）。版本比较、保存与回读使用同一地址。
5. 探活：`curl -sS -o /dev/null -w '%{http_code}' "$BASE/health"`。非 `200` 按 `../../../references/runtime.md` §0.2 处理，未就绪不写入。
6. 所有请求都要**分别**读取状态码与 body：

   ```bash
   RESP=$(curl -sS -w '\n%{http_code}' "$BASE/ontologies")
   CODE=${RESP##*$'\n'}
   BODY=${RESP%$'\n'*}
   ```

   **不得**用 `curl -f`——它会丢弃 body，拿不到 `code` / `message` 就报不出错因。非 2xx 一律停下，报告 `CODE` 与 body 里的 `code` / `message`。

#### 7.7.2 定位本体

```bash
curl -sS "$BASE/ontologies" | jq -r --arg name "$NAME" \
  '.ontologies[] | select(.ontologyKey == $name) | "\(.id)\t\(.revision)\t\(.version)"'
```

- **0 条** → §7.7.3 新建
- **1 条** → 记下 `ID`、`REVISION`，进 §7.7.4
- **多条** → 停下问用户选哪个；不得自行挑选

#### 7.7.3 新建本体

```bash
curl -sS -X POST "$BASE/ontologies" -H 'content-type: application/json' \
  --data "$(jq -n --rawfile c "$ONTOLOGY_FILE" '{content: $c}')"
```

创建返回 `{ontology}`，**必须**核对 `ontology.ontologyKey === NAME`。仓库在 slug 冲突时会把 `ontology:` 改写成带序号的名字，此时 `ontologyKey` 与请求名不一致。不一致就停下，把实际值报告给用户，**不要**继续发布绑定（否则绑定会因 B1 报错）。

新建成功后记下 `ID` 与 `revision`。

#### 7.7.4 版本冲突预检

SQLite 存储没有 `published_version` 唯一索引，版本详情也不返回 `publishedVersion`，所以不能靠服务端判断版本号是否已占用——必须自己比对。

1. `curl -sS "$BASE/ontologies/$ID/versions"` 得到 `{versions, head}`
2. `head == null` → 从未发布，进 §7.7.5
3. 从最新版本向前，逐个 `curl -sS "$BASE/ontologies/$ID/versions/<n>"`，从 `version.content` 解析 `version:` 字段：
   - 命中 `version === VERSION` → 停止，进本节「已存在同版本号」
   - 全部不等 → 版本号未被占用，进 §7.7.5
4. 版本数超过 20 时，只核对 `head`，并在汇报里写明「更早版本未逐一核对」。

**已存在同版本号**：先做语义比对，再决定。

```bash
COMPARE_DIR=$(mktemp -d) || exit 1
curl -sS "$BASE/ontologies/$ID/versions/<n>" | jq -r '.version.content' > "$COMPARE_DIR/remote.aol.yaml"
curl -sS "$BASE/ontologies/$ID/versions/<n>" | jq -r '.version.bindingSnapshot.content // ""' > "$COMPARE_DIR/remote.aol.binding.yaml"

aol-eq --kind ontology "$ONTOLOGY_FILE" "$COMPARE_DIR/remote.aol.yaml"
aol-eq --kind binding  "$BINDING_FILE" "$COMPARE_DIR/remote.aol.binding.yaml"
```

退出码：`0` 等价、`1` 不等（逐行打印差异路径）、`2` 解析失败、`3` 依赖不可用。

- **本体与绑定都 `0`** → 报「`NAME@VERSION` 已存在且内容一致，跳过发布」，按 §7.7.6「给用户的浏览链接」给出可点击链接，状态记为「已存在一致跳过」。
- **`2` 或 `3`** → 停止，报告；不得当成一致，不得发布。
- **`1`** → 不覆盖同版本。用户本轮明确要求保留这个 `VERSION` 时，停止并给出下面两条路，未取得同意不发布。否则按 §7.9 把补丁号加一，写回文件，重新校验，然后从本节的版本查找重新开始。不得把自动加号当成用户已经同意覆盖。下面两条路只在用户坚持保留该 `VERSION` 时适用。
  1. **改版本号**：把本体 `version:` 与绑定 `boundOntologyVersion` 同步改为用户给出的新值（不自动递增），完整重呈现、重跑 `aol-validate`、重新确认后从 §7.7.1 续跑；不重做 schema 探查与绑定草稿。
  2. **授权覆盖**：只有用户明确同意后才发布同版本号。发布前必须告知后果：
     - 本仓 SQLite 存储没有 `(ontology, publishedVersion)` 唯一约束，再发布会**新增**一个同版本号的版本，旧版本保留、不会被删除或替换。
     - 若部署在 Mongo 且唯一索引生效，服务端会返回 `409 DUPLICATE`——此时**停下**，不得重试，如实报告「重复版本号被服务端拒绝」。
     - 不得把「确认交付」当作「同意覆盖同名版本」；未取得明确同意就停在这里。

绑定一侧的比对对象是 `head.bindingSnapshot.content`；`bindingSnapshot` 为 `null` 而本地有绑定 → 判为不等。

#### 7.7.5 保存新版本

先取当前 revision，避免定位与写入之间被他人改动：

> **编辑模式**：`REVISION` 取 `edit.md` §2.1 第 1 步的基线值；写前重读只确认基线未变，不把新 revision 当作提交值。

```bash
REVISION=$(curl -sS "$BASE/ontologies/$ID" | jq -r '.ontology.revision')
```

智能体将本次实际改动写入非空的 `CHANGE_DESCRIPTION`，下面每次提交都传 `source: "agent"` 和 `changeDescription`。说明应能让业务用户看懂，例如“成交额改为扣除退款，并更新净额字段映射”。没有实际修改时按 §7.7.4 跳过重复保存。

**无数据源**（Stage 5 未执行）：省略 `binding`，版本记为「有意不绑定」：

```bash
curl -sS -X POST "$BASE/ontologies/$ID/versions" -H 'content-type: application/json' \
  --data "$(jq -n --arg note "$CHANGE_DESCRIPTION" --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" \
    '{content: $oc, expectedRevision: $rev, source: "agent", changeDescription: $note}')"
```

**带绑定且该本体尚无绑定**：

```bash
curl -sS -X POST "$BASE/ontologies/$ID/versions" -H 'content-type: application/json' \
  --data "$(jq -n --arg note "$CHANGE_DESCRIPTION" --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" --rawfile bc "$BINDING_FILE" \
    '{content: $oc, expectedRevision: $rev, binding: {content: $bc}, source: "agent", changeDescription: $note}')"
```

**带绑定且该本体已有绑定**：必须先取该绑定的 `id` 与其 `revision`，否则服务端按「当前无绑定」判定并返回 `REVISION_CONFLICT`：

```bash
curl -sS "$BASE/ontologies/$ID/bindings" | jq -r '.bindings[] | "\(.id)\t\(.revision)\t\(.bindingKey)"'
```

```bash
curl -sS -X POST "$BASE/ontologies/$ID/versions" -H 'content-type: application/json' \
  --data "$(jq -n --arg note "$CHANGE_DESCRIPTION" --argjson rev "$REVISION" --rawfile oc "$ONTOLOGY_FILE" --rawfile bc "$BINDING_FILE" \
    --arg bid "$BINDING_ID" --argjson brev "$BINDING_REVISION" \
    '{content: $oc, expectedRevision: $rev, binding: {id: $bid, expectedRevision: $brev, content: $bc}, source: "agent", changeDescription: $note}')"
```

**多个绑定**：publish 一次只固化一个。先问用户这次要固化哪一个；其余绑定保持原样（发布本体不会级联清空绑定）。

响应含 `{ontology, version, binding}`。记下 `version.versionNumber`。

`409 REVISION_CONFLICT` 表示本体或绑定在本次操作期间被改动：重新取 `REVISION`（必要时也重取绑定 revision），把差异告诉用户，由用户决定是否重试；**不得**自动重试。

#### 7.7.6 核验与汇报

**发布回读**：

```bash
curl -sS "$BASE/ontologies/$ID/versions/<versionNumber>"
```

逐项核对并在汇报里写明：

- 提交了版本说明时，核对 `version.changeDescription` 与提交内容一致。若漏填说明，沿用已保存的版本，无须为补说明再次保存。
- 版本 `content` 解析出的 `version:` 等于 `VERSION`
- 有绑定时 `bindingSnapshot.bindingKey` 等于 `BINDING`
- 有绑定时 `bindingSnapshot.content` 解析出的 `version:`（即 `boundOntologyVersion`）等于 `VERSION` —— 这是服务端强制改写的结果，证明绑定确实钉到了该版本
- `bindingSnapshot` 为 `null` 当且仅当本次有意不绑定
- 版本 `source` 为 `agent`（智能体发布）；不是 `agent` 时说明服务端没有按智能体来源记录

汇报内容：本体 `NAME@VERSION` 的状态（本次发布 / 已存在一致跳过 / 用户授权覆盖）、平台 `id`、`versionNumber`、版本来源（`agent`）、绑定名、类绑定数、关系绑定数、本地文件路径，以及浏览链接。**不输出** token、连接串或任何数据源凭证。

**给用户的浏览链接**：单独占一行，写成 Markdown 超链接，方括号和圆括号里是同一个完整 URL。不要放进反引号，不要写成同一行的「链接：http://...」。这样用户才能直接点击，用浏览器打开。端口取 `../../../references/runtime.md` §0.2 第 1 步读到的实际 `web` 端口（缺省 `3091`）。把 `ID` 换成平台返回的 id 后，这一行是：

[http://localhost:<web 端口>/?ontology=ID](http://localhost:<web 端口>/?ontology=ID)

#### 7.7.7 失败语义

- 任一请求非 2xx 且不属于 §7.7.4 的预期分支：报告精确命令、HTTP 状态码、响应里的 `code` / `message`。
- **不得**声称已发布。本轮修订未发布。本地文件保持原样，暂定版本按 §7.9 恢复。不因发布失败自动跳过确认门，也不自动进入下一阶段。
- 写请求不自动重试；网络错误或超时先 `GET /health` 诊断，再让用户决定。

#### 7.7.8 保护清单

- 不自动重试 `POST` / `PUT`。
- 不自动递增版本号，**例外**是 §7.9 的建模循环：当前 `version` 已被占用、用户又没有明确要求保留该版本号时，按补丁号加一。
- 不把「确认交付」当作「同意覆盖同名版本」。
- 不在探活失败或非预期状态码时继续下一步。
- 不把比对放宽成「忽略所有差异」；只允许 `aol-eq.mjs` 内置的规范化。
- 不把「本地 `aol-validate` 0 ERROR」当作「服务端已放行」——publish 会连库核对列。
- 不声称 publish 已核对 `relationshipBindings` 或 `props` 的列。
- 上传前不打印、不持久化任何凭据。

---

### 7.9 建模循环中的发布

本节决定「这一轮展示给用户的修订要不要发布、用哪个版本号、带不带绑定」。真正的 HTTP 请求仍走 §7.7.2 起的步骤。内部修正和复跑不进入本节。

> **编辑模式**：不进入本节的发布触发（第 1–4、9–10 步），只复用第 5–8 步的等价比较、版本号选择与改号后重新校验；编辑模式默认直接发布，见 `edit.md` §2.1。

1. 本地稿（含「只出本地文件」「先不发布」「不存」「先不存」）在此停止，说明未发布。接受修订或确认交付不授权发布。用户明确要求发布此稿后才从第 2 步开始。
2. 按 §7.7.1 探活。本地平台尚未启动时按 `../../../references/runtime.md` §0.2 启动平台一次并重新探活。外部部署不可用或仍未就绪时停下，不继续创建或发布。
3. 对本轮要提交的本体文件运行 `aol-validate`。有 ERROR 则不发布，说明原因与实际错误数。允许展示标明「未通过校验」的候选草稿和待决问题，不能当作已通过版本。下一轮变为 0 ERROR 后再进入本节。
4. 决定本次请求带不带绑定：
   - 还没有绑定文件：省略 `binding`，版本记为有意不绑定。
   - 已有一份绑定文件：本体和该绑定都须为 0 ERROR，否则不发布，并说明绑定已对不上这次本体修改。只有该本体在平台上零条绑定时，才使用 §7.7.5「带绑定且该本体尚无绑定」的无 id 请求体。这个绑定键已经在平台上时，使用 §7.7.5「带绑定且该本体已有绑定」的请求体（绑定 id、绑定 revision、绑定内容），避免新版本的 `bindingSnapshot` 变成空。平台上已有其他绑定、而这个绑定键不在平台上时，停下来问用户要发布哪一份；这种情况下不要发送无 id 请求体，因为服务端会返回 `409 REVISION_CONFLICT`，而 §7.9 禁止自动重试。
   - 已有多份绑定：先问用户这次固化哪一份。未得到回答前不发布。其余绑定保持不动。
5. `GET /api/ontologies/:id/versions` 的 `head` 为 `null`，或平台上还没有这个本体：不做等价比较，进入第 7 步。
6. `head` 存在时，在改版本号之前用 `aol-eq` 比较本地本体与 head 的 `version.content`。本次带绑定时，再比较本地绑定与 head 的 `bindingSnapshot.content`。head 没有绑定快照且本次不带绑定：绑定一侧视为等价，不对空内容运行 `aol-eq`。head 没有绑定快照且本次带绑定：不等价。本体比较退出码为 0 且绑定一侧也等价：不升版本、不再发布，按 §7.7.6「给用户的浏览链接」给出可点击链接。`aol-eq` 退出码为 2 或 3：停止，不得当成一致，不得发布。`aol-eq` 会比较 `version` 与 `boundOntologyVersion`，只有版本字符串不同也算有变化。
7. 确定版本号。文件没有 `version` 时写成 `0.1.0`。用户已经指定版本号，且已发布版本里没有这个值，就用用户指定的值。已发布版本里已经有这个 `version` 时：用户本轮明确要求保留该版本号，则停在 §7.7.4 的两条路，未同意不发布；否则把补丁号加一，直到没有占用。只接受 `主.次.补丁` 三段非负整数。`0.1.0` 变为 `0.1.1`，`0.1.9` 变为 `0.1.10`。需要加号但当前值不是这种形式：停下来问用户，不自行改写。新值写回本体 `version`；本次带绑定时，把同一个值写入 `boundOntologyVersion`。版本数超过 20 时，只核对 head，并在汇报里写明「更早版本未逐一核对」。

本次尝试写入的版本值是暂定的。第 8 步不是 0 ERROR、后续请求没有成功，或在成功发布之前停下时，把本体 `version` 恢复为本次 §7.9 尝试之前的值；本次尝试改过 `boundOntologyVersion` 时，也把它恢复为尝试之前的值。不要把未发布的补丁留在文件里。不要回退用户已经看到的其他建模修改。

8. 只改了版本号之后，重新运行 `aol-validate`。本体以及本次包含的绑定仍是 0 ERROR 才继续。
9. 从 §7.7.2 继续：没有本体记录就新建，核对 `ontologyKey`，然后按 §7.7.5 发布。新建后 `ontologyKey` 与文件中的 `ontology` 不一致时停止，报告实际名字，不发布绑定。
10. 按 §7.7.6 核验并汇报。浏览链接按 §7.7.6「给用户的浏览链接」写成可点击的 Markdown 超链接，使用本次平台 id。

绑定第一次发布时，即使类和关系没有变化，第 6 步也会因绑定不同而继续。例如本体已发布为 `0.1.1`，这次使用 `0.1.2`。

`409 REVISION_CONFLICT`、网络错误或超时：不自动重试。冲突时说明本体或绑定在此期间被改过。网络问题时先做健康检查，再由用户决定是否重试。
