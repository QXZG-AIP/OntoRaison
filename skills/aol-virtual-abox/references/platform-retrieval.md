# 平台取数路径（唯一获取路径）

> 语义依据：`ontology-specification` 仓库 `spec/virtual-abox.md` §5（信息获取路径：本地文件 / 绑定图）
> 本仓落地：没有绑定图数据库，取数走 **OntoRaison 平台 REST**——拉到的是「TBox 正文 + 绑定正文」，平台是唯一权威来源。
> 规则：类到绑定一对多，平台不代选（V3）——按 `bindingKey` 显式筛选，多条列给用户选。

**获取本体和绑定一律走本节的平台 REST（P0–P4）**，包括通过工作区上传按钮导入的本体——它们只存在于平台，本地没有对应文件。不得先在本地目录搜索 `.aol.yaml` 代替平台查询；探活失败或平台上找不到目标时如实报告并停下。**显式例外**：用户明确指定使用某个本地草稿文件时才读本地，并在结果中注明来源为未发布的本地草稿。

## P0 解析 base URL 并探活

与 `aol-creator` §7.7.1 完全一致，不另造一套：

```bash
BASE=${API_GATEWAY_BASE_URL:+$API_GATEWAY_BASE_URL/ontology-platform/api}
BASE=${BASE:-http://127.0.0.1:3088/api}
BASE=${BASE%/}

curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"
```

非 `200` → 停下，提示用户按 `aol-editor` §0.2 启动，或确认 gateway / 端口配置。不要继续下一步，也不要转本地文件。

## P1 定位本体

```bash
curl -sS "$BASE/ontologies" | jq -r --arg name "$NAME" \
  '.ontologies[] | select(.ontologyKey == $name) | "\(.id)\t\(.version)\t\(.revision)"'
```

- **0 条** → 该本体不在平台上：如实报告，请用户先在工作区上传/创建该本体；用户明确指定本地草稿时才改走本地文件。**不要**凭名字拼一个 id，也不要自行在本地目录搜索同名文件。
- **1 条** → 记下 `ID`、`VERSION`。
- **多条** → 列出候选停下来请用户选，不自行挑选。

## P2 取 TBox 正文

```bash
curl -sS "$BASE/ontologies/$ID" | jq -r '.ontology.content' > "/tmp/$NAME.aol.yaml"
```

落盘后就是一份可直接读的 `.aol.yaml`，与本地文件路径的后续处理完全相同（含 `imports` 的 `Prefix:Term` 解析）。

## P3 取绑定正文

先列候选：

```bash
curl -sS "$BASE/ontologies/$ID/bindings" | jq -r '.bindings[] | "\(.bindingKey)\t\(.revision)"'
```

- **0 条** → 该本体在平台上无绑定 → V1 报告「类未绑定」；若为指标 facts 类，转 R3b guidance 回退。
- **1 条** → 直接用。
- **多条** → **V3**：列出 `bindingKey` + `revision` 请用户选，不代选。一个本体多份绑定（如 `erp.pg` / `erp.mysql`）是正常形态。

> 绑定只在**保存成功过**之后才能取到。平台保存绑定时会连库校验 `classBindings` 里每个映射列（数据源未登记、表/列不存在、类型族不匹配都返回 `400 INVALID_CONTENT`），所以「本体在平台上、绑定传不上去」是真实状态——此时 P3 返回 0 条，按 V1 处理，请用户补绑定。

按 `bindingKey` 取正文：

```bash
curl -sS "$BASE/ontologies/$ID/bindings" \
  | jq -r --arg key "$BINDING" '.bindings[] | select(.bindingKey == $key) | .content' \
  > "/tmp/$NAME.$BINDING.aol.binding.yaml"
```

拿到 `content` 后，`datasources` / `classBindings` / `relationshipBindings` / `keys` / `mappings` 全在里面——V1（类已绑定）、V2（`keys.primary`）、V4（queries 资源的 `${LAST_SYNC_TIME}`）、V5（属性在 mappings 中）、V6（关系绑定齐全）都直接在这份正文上检查，不需要额外端点。

## P4 核对已发布版本的绑定快照

需要确认「某个已发布版本当时固化的绑定是哪一份」时：

```bash
curl -sS "$BASE/ontologies/$ID/versions/<n>" \
  | jq -r '.version.bindingSnapshot.content // ""'
```

- 输出非空 → 这是该版本冻结的绑定正文，与当前绑定正文（P3）可能不同；做虚拟查询时以**你实际声明选定的那份**为准，并在结果里注明绑定名与版本。
- 输出为空（`bindingSnapshot` 为 `null`）→ 该版本是「有意不绑定」，不能据此做虚拟查询。

查版本号列表：

```bash
curl -sS "$BASE/ontologies/$ID/versions" | jq -r '.versions[] | "\(.versionNumber)\t\(.source)"'
```

## P0–P4 与 V1–V6 的对应

| 校验 | 靠哪一步 |
| --- | --- |
| V1 目标类有 classBindings 条目 | P3（无绑定 → 转 R3b） |
| V2 `keys.primary` 三层可解析 | P2（类级 keys 不在此处）+ P3（资源级 keys）；仍缺则 `aol-db schema` 查 DB metadata |
| V3 多绑定已显式选定 | P1 / P3 的多条分支 |
| V4 queries 资源不含 `${LAST_SYNC_TIME}` | P3（读 `datasources.<D>.queries.<q>.sql` 原文） |
| V5 过滤属性在 mappings 中 | P3（读 `classBindings.<C>.mappings`） |
| V6 展开链上关系绑定齐全 | P3（读 `relationshipBindings.<rel>`） |

## 三条纪律

1. **不代选**：P1 或 P3 返回多条时列候选请用户选（V3）。
2. **只用 `GET`**：本节只读取。要发布或修改本体/绑定，转 `aol-creator` §7.7，本技能不写。
3. **不打印凭据**：`$BASE` 与响应体可能夹带连接信息；按 `aol-creator` §4 的保密门脱敏后再进对话或产物。绑定正文里的 `connection` 只是逻辑连接名，可以展示；数据库 host / port / 账号 / 口令不得展示。
