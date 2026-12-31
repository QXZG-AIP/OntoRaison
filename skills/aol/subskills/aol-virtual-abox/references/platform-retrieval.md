# 平台取数路径（唯一获取路径）

> 语义依据：`ontology-specification` 仓库 `spec/virtual-abox.md` §5（信息获取路径：本地文件 / 绑定图）
> 本仓落地：没有绑定图数据库，取数走 **OntoRaison 平台 REST**——拉到的是「TBox 正文 + 绑定正文」，平台是唯一权威来源。
> 每次使用平台本体时，从最新保存的一个版本同时读取本体和绑定。

**获取本体和绑定一律走本节的平台 REST（P0–P4）**，包括通过工作区上传按钮导入的本体——它们只存在于平台，本地没有对应文件。不得先在本地目录搜索 `.aol.yaml` 代替平台查询；探活失败或平台上找不到目标时如实报告并停下。

## P0 解析 base URL 并探活

沿用入口已选定的 `$ROOT`、`$BASE`。尚未选定服务时，在本次仓库根运行 CLI 的地址解析命令。所有后续 SQL、元数据查询和编辑都使用本次地址，调用 `aol-db` 时传 `--api-base-url "$BASE"`。

```bash
cd "$ROOT" || exit 1
BASE=${BASE:-$(node tools/aol-db/dist/bin.js api-base)} || exit 1
BASE=${BASE%/}
curl --fail --silent --show-error --max-time 3 "$BASE/health" || exit 1
```

探活失败时按 `aol` 的 `../../../references/runtime.md` §0.2 核对本次服务或启动本地平台。启动后重新读取实际端口。

## P1 定位本体

```bash
curl -sS "$BASE/ontologies" | jq -r --arg name "$NAME" \
  '.ontologies[] | select(.ontologyKey == $name) | "\(.id)\t\(.version)\t\(.revision)"'
```

- **0 条** → 该本体不在平台上：如实报告，请用户先在工作区上传/创建该本体。**不要**凭名字拼一个 id，也不要自行在本地目录搜索同名文件。
- **1 条** → 记下 `ID`。实际使用的版本号取自 P2。
- **多条** → 列出候选停下来请用户选，不自行挑选。

## P2 读取最新版本

每次开始问数或分析时，用下面的命令读一次 `GET /ontologies/:id/versions/latest`。它从同一份响应取出正文和绑定，保存在本次调用专用的临时目录。后续命令与子技能直接使用返回的绝对路径和版本号。

```bash
SNAPSHOT=$(node "$ROOT/skills/aol/scripts/read-snapshot.mjs" "$BASE" "$ID") || exit 1
NUMBER=$(jq -er '.versionNumber' <<< "$SNAPSHOT") || exit 1
ONTOLOGY_FILE=$(jq -er '.ontologyFile' <<< "$SNAPSHOT") || exit 1
```

返回 404 时核实目标是否存在。尚无保存版本时提示在编辑器点击“保存”。每次新分析重新执行 P2；进行中的 SQL、下钻和解释沿用本次快照。

## P3 获取同版绑定

```bash
BINDING=$(jq -r '.bindingKey // empty' <<< "$SNAPSHOT")
BINDING_FILE=$(jq -r '.bindingFile // empty' <<< "$SNAPSHOT")
```

`bindingFile` 为 `null` 表示该版本没有绑定；用户提供了文件时可以走文件模式。全部下钻和工具调用结束后清理本次返回的 `directory`。

## P4 核对与记录

核对绑定正文中的 `boundOntology` 和 `boundOntologyVersion` 与 P2 的本体名称及语义版本一致，报告中注明本次使用的 `r<NUMBER>` 和绑定名。版本历史用于追溯；日常使用始终从 P2 开始。

## P0–P4 与 V1–V6 的对应

| 校验 | 靠哪一步 |
| --- | --- |
| V1 目标类有 classBindings 条目 | P3（无绑定 → 转 R3b） |
| V2 `keys.primary` 三层可解析 | P2（类级 keys 不在此处）+ P3（资源级 keys）；仍缺则 `aol-db schema` 查 DB metadata |
| V3 多绑定已显式选定 | P2 / P3 同一版本快照 |
| V4 queries 资源不含 `${LAST_SYNC_TIME}` | P3（读 `datasources.<D>.queries.<q>.sql` 原文） |
| V5 过滤属性在 mappings 中 | P3（读 `classBindings.<C>.mappings`） |
| V6 展开链上关系绑定齐全 | P3（读 `relationshipBindings.<rel>`） |

## 三条纪律

1. **不代选**：P1 返回多条时列候选请用户选（V3）。
2. **只用 `GET`**：本节只读取。要发布或修改本体/绑定，转 `aol-creator` 的 `../../aol-creator/references/publish.md` §7.7，本技能不写。
3. **不打印凭据**：`$BASE` 与响应体可能夹带连接信息；按 `aol-creator` 的 `../../aol-creator/references/schema.md` §4 保密门或 `aol` 的 `../../../references/runtime.md` §0.3 脱敏后再进对话或产物。绑定正文里的 `connection` 只是逻辑连接名，可以展示；数据库 host / port / 账号 / 口令不得展示。
