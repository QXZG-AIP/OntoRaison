# AOL Validator（`@ontology/aol-validator`）

AOL（Agent Ontology Language）校验器 —— 本体规范 `ontology-specification` 的 Python aol-validator 的 TypeScript 独立移植。结构化校验（JSON Schema 2020-12）+ 语义校验（23 条本体规则 + 26 条绑定规则，共 49 条），支持本体文件（`.aol.yaml` / `.aol.json`）与绑定文件（`.aol.binding.yaml` / `.aol.binding.json`），提供 CLI 与库 API。

## 安装

在本仓库（monorepo workspace）内构建：

```bash
npm run build:validator          # tsc 编译 + 复制内置 schema 到 dist/
node tools/aol-validator/dist/bin.js --help
```

在本仓库内也可通过 `npm run build:validator` 后使用 `node tools/aol-validator/dist/bin.js`，或安装后使用用户级启动器 `aol-validate`（见根目录 `./install.sh`）。

## 快速开始

```bash
# 校验本体文件
aol-validate ontology.aol.yaml

# 校验绑定文件（按文件名自动识别类型）
aol-validate erp.pg.aol.binding.yaml

# 递归校验整个目录（本体 + 绑定，本体先、绑定后）
aol-validate examples/ --recursive

# JSON 输出
aol-validate ontology.aol.yaml --output json

# 只跑 / 排除指定规则
aol-validate ontology.aol.yaml --rules R18,R30
aol-validate ontology.aol.yaml --exclude-rules R22

# 仅显示 errors
aol-validate ontology.aol.yaml --quiet

# 查看所有语义规则
node -e "import('@ontology/aol-validator').then(m => console.log(m.listRules()))"
```

在仓库内未全局安装时，把 `aol-validate` 换成 `node tools/aol-validator/dist/bin.js`。

## CLI 选项

```
aol-validate [OPTIONS] PATH

  PATH                        文件或目录路径；文件类型按扩展名自动识别

  -r, --recursive             递归搜索目录
  -o, --output [text|json]    输出格式（默认 text）
  --rules TEXT                逗号分隔的规则 ID（默认全部已注册规则）
  --exclude-rules TEXT        逗号分隔的要排除的规则 ID（优先于 --rules）
  -q, --quiet                 仅显示 errors，忽略 warnings
  --schema PATH               自定义本体 JSON Schema 路径
  --binding-schema PATH       自定义绑定 JSON Schema 路径
  --continue-on-schema-errors 结构错误后仍继续语义校验
  --version                   显示版本号并退出
  --help                      显示帮助并退出
```

退出码与 Python CLI 一致：`0` 无 error（warnings 允许）；`1` 存在 error 级 finding；`2` 参数 / 路径错误；`3` 语义校验器初始化失败（规则注册阶段异常，实践中不可达，与 Python 同形保留）。

`--version` 输出示例（与 Python CLI 逐字一致）：

```text
$ aol-validate --version
aol-validate v0.1.0
```

### `-o json` 对智能体的意义

`text` 输出面向人；`-o json` 输出面向机器：

- 顶层 `{ files: [{ path, errors, warnings }], summary: { total_files, total_errors, total_warnings } }`，键名 snake_case（`rule_id`、`location.line/column/key`），与 Python 版 `to_dict()` 同形状。
- 每条 finding 带 `rule_id`、`severity`、`message`、行列定位（无定位时 `line`/`column` 为 `-1`）与结构化 `context`（如违规值、引用名），智能体无需解析文本版式即可定位与决策。
- `summary.total_errors` 与退出码一致（0 = 可放行），`severity` 为 `warning` 的 finding 不阻断——与 api 侧 U6 门控（`ok = 无 error`）同一语义。
- 非 ASCII 文本原样输出（等同 Python `ensure_ascii=False`），中文 displayName 不被转义。

**容器部署注意**：api 运行镜像必须包含 `tools/aol-validator/dist`（含 `dist/schemas/*.json`，由 `build:validator` 复制），因为 `node_modules/@ontology/aol-validator` 是 workspace 符号链接，Node 启动时按真实路径解析；缺层即 `ERR_MODULE_NOT_FOUND`。分层见仓根 `Dockerfile` 的 deps / runtime stage，改动镜像时两处都要保留。

## 校验流程

### 本体文件（`.aol.yaml` / `.aol.json`）

1. YAML/JSON 解析 → 内部 `AolDocument` 模型（含行列定位）
2. 结构校验 → JSON Schema 2020-12（内置 `dist/schemas/aol.schema.json`）
3. 语义校验 → 23 条已注册规则（交叉引用、类型一致性、命名冲突、基数语义、指标与评判标准引用等）

### 绑定文件（`.aol.binding.yaml` / `.aol.binding.json`）

1. YAML/JSON 解析 → 内部 `BindingDocument` 模型
2. 结构校验 → JSON Schema 2020-12（内置 `dist/schemas/aol.binding.schema.json`）
3. 语义校验 → 26 条绑定规则（跨文档引用、路径解析、类型兼容性、主键检查、关系绑定、边属性映射等）；跨文档规则依赖所绑定的本体文档（路径版 API 走磁盘发现，内存版走显式传入，见下）

结构错误默认阻断语义校验（`--continue-on-schema-errors` 可覆盖）。

## 库 API

### 路径版（与 Python 对等）

```ts
import { validate, validatePair, listRules } from '@ontology/aol-validator';

// 校验单个文件（按扩展名自动识别本体 / 绑定）
const report = validate('ontology.aol.yaml');
report.isValid;        // errorCount === 0（warnings 不影响）
report.errorCount;
report.warningCount;
report.toDict();       // JSON 形状，同 CLI -o json
report.formatText();   // 人读文本，逐字同 Python format_text()

// 显式校验一对本体 + 绑定文件，不搜索同目录 / 父目录中的历史模型
const pair = validatePair('selected.aol.yaml', 'selected.aol.binding.yaml');

// 选项
validate('ontology.aol.yaml', { rules: ['R18', 'R30'] });
validate('ontology.aol.yaml', { excludeRules: ['R22'] });
validate('erp.pg.aol.binding.yaml', { continueOnSchemaErrors: true });
validate('my.aol.yaml', { schemaPath: 'path/to/my-schema.json' });
validate('my.binding.yaml', { bindingSchemaPath: 'path/to/my-binding-schema.json' });

// 规则清单
listRules();              // 全部 { ruleId: description }
listRules('core');        // 仅本体规则
listRules('binding');     // 仅绑定规则
```

路径版绑定校验保留 Python 的磁盘发现语义（同目录 + 至多 3 层父目录 glob 定位候选本体）。

### 内存版（M8：永不落盘）

服务端进程内校验（如 api）不应触碰服务器文件系统，内存 API 是为此的确定性入口：

```ts
import { validateContent, validatePairContent } from '@ontology/aol-validator';

// 本体内容
const r = validateContent(yamlText, { filePath: 'draft.aol.yaml' });
r.isValid;

// 单独校验绑定内容：无本体时跳过全部跨文档规则，只跑文档内规则，绝不磁盘发现
validateContent(bindingText, { type: 'binding' });

// 绑定 + 显式本体内容 → 配对语义（两份 FileReport；B1/B27 对照显式本体校验）
validateContent(bindingText, { type: 'binding', ontologyContent: ontologyText });
const pair = validatePairContent(ontologyText, bindingText);
```

内存语义（M8）要点：

- 内存 API 永不做磁盘发现，也永不做文件读取；`filePath` / `ontologyPath` / `bindingPath` 仅作报告标签与类型判定提示（默认 `<content>` / `<ontology>` / `<binding>`）。
- 单独 `validateContent(bindingContent)` 时无本体文档，跨文档规则（B1、B2、B4、B7、B11、B12、B13、B27、B29、B31、B34、B37）全部跳过——只产出文档内规则（B6、B8、B10、B14、B15、B17、B19、B20、B22、B28、B30、B32、B33、B36）的发现。
- 配对模式（`validatePairContent` / `validateContent` 带 `ontologyContent`）任一侧存在 error 级 findings（schema / PARSE / 语义）时，绑定语义校验整体跳过——门控与 Python `validate_pair` 一致。
- `validatePairContent` 是 TS 侧新增入口（Python 无内存配对 API）；路径版 `validate` / `validatePair` 与 Python 行为对等。

### 直接调用规则函数的注意事项

跨文档绑定规则读取 `bindingDoc.ontologyResolution`，正常管线（`validate` / `validateContent` / `SemanticValidator.validateBinding`）会在执行前写入它。若自行构造 `BindingDocument`（`parseBindingContent`）后直接调用规则函数（经 `getAllRules` 等），必须预置 `ontologyResolution`——由 `validateBinding` 写入，或显式置 `null`。未预置时跨文档规则按 M8 契约静默返回 `[]`，这是设计行为，不是缺陷。

## 语义规则清单

### 本体规则（23 条，ID 前缀 `R`）

| ID | 分类 | 级别 | 描述 |
|----|------|------|------|
| R6 | 命名 | error | 术语名不能是数据类型关键字 |
| R9 | 交叉引用 | error | 未限定引用必须在当前模块已定义 |
| R10 | 命名 | error | 跨 section 名称唯一性（classes / relationships / metrics / standards / individuals） |
| R11 | 命名 | error | 重复 import alias 检测 |
| R12 | 命名 | error | alias 与其他 module 名冲突 |
| R13 | 命名 | error | alias/module 自遮蔽本体名 |
| R18 | 关系 | error | min ≤ max |
| R19 | 关系 | error | minLength ≤ maxLength |
| R20 | 关系 | error | minCount ≤ maxCount |
| R21 | 类型 | error | `type: enum` 需要 `values` |
| R22 | 类型 | warning | `type: array` 建议指定 `items` |
| R30 | 交叉引用 | error | 关系 `from`/`to` 引用已声明类 |
| R43 | 基数 | error / warning | `required` 与 `minCount` 一致性：矛盾（`required: true` + `minCount: 0`）为 error，冗余（两者同时指定）为 warning |
| R53 | 交叉引用 | error | 指标 `facts` 引用已声明类 |
| R54 | 交叉引用 | error | 指标 `dimensions` 引用已声明类或其数据属性（date/datetime 属性引用须写 `timeDimensions`，见 R62） |
| R55 | 交叉引用 | error | 指标 `derivedFrom` 引用已声明指标，不自引用、不成环 |
| R56 | 指标 | error | 复合指标 `dimensions` / `timeDimensions` 须为各基础指标对应维度交集的子集 |
| R57 | 指标 | warning | 复合指标 `facts` 应覆盖基础指标 `facts` 并集 |
| R58 | 交叉引用 | error | 指标 `judgedBy` 引用已声明的顶层评判标准 |
| R59 | 交叉引用 | error | 个体 `type` 引用已声明类 |
| R60 | 类型 | error | 个体 `properties` 须符合所属类约束 |
| R61 | 交叉引用 | error | 指标 `timeDimensions` 引用已声明类的 date/datetime 数据属性（带前缀引用跳过） |
| R62 | 指标 | error | 指标 `dimensions` 禁止本地 date/datetime 属性引用（须移入 timeDimensions） |

（Python 侧表中的 R48 / R49 为已删除概念的占位项，本包未注册，`--rules R48` 与未知 ID 一样被忽略。）

### 绑定规则（26 条，ID 前缀 `B`）

| ID | 分类 | 级别 | 描述 |
|----|------|:----:|------|
| B1 | 跨文档 | error | `boundOntology` 必须指向存在的本体 |
| B2 | 跨文档 | error | `classBindings` 的 key 必须在本体中作为类名存在 |
| B4 | 跨文档 | error | `mappings` 的 key 必须是目标类已声明的属性 |
| B6 | 文档内 | error | `source` 路径各段在 `datasources` 中必须存在 |
| B7 | 跨文档 | warning | required 数据属性未出现在 `mappings` 中 |
| B8 | 文档内 | warning | AOL 属性 type 与列声明 type 不兼容 |
| B10 | 文档内 | error | `keys.primary` 三层回退（类级 → 资源级 → metadata）后仍无法确定 |
| B11 | 关系绑定 | error | `relationshipBindings` 的 key 必须在本体 relationships 中已定义 |
| B12 | 关系绑定 | error | `source.class` 必须匹配关系的 `from` |
| B13 | 关系绑定 | error | `target.class` 必须匹配关系的 `to` |
| B14 | 关系绑定 | error | 关系绑定的 `source`/`target`/`bridge` 的 datasource 路径必须可解析 |
| B15 | 关系绑定 | error | `source.keys` / `target.keys` 不能为空 |
| B17 | 关系绑定 | error | `source.joinOn` 与 `target.joinOn` 长度必须一致 |
| B19 | 关系绑定 | error | `bridge.sourceJoinOn` 长度必须匹配 `source.keys` |
| B20 | 关系绑定 | error | `bridge.targetJoinOn` 长度必须匹配 `target.keys` |
| B22 | 关系绑定 | warning | join / key 列应在声明资源的 `columns` 中存在 |
| B27 | 跨文档 | error | `boundOntologyVersion` 须与已解析本体的 `version` 一致 |
| B28 | 关系绑定 | error | `props.datasource` 路径必须可解析 |
| B29 | 关系绑定 | error | `props.mappings` 的 key 必须是本体关系的边属性 |
| B30 | 关系绑定 | error / warning | `props.mappings` 的列应在资源中声明/投影（queries=error，tables/views=warning） |
| B31 | 关系绑定 | warning | required 边属性未在 `props.mappings` 中出现 |
| B32 | 关系绑定 | warning | 边属性 type 与列声明 type 不兼容 |
| B33 | 关系绑定 | error | `props.datasource` 必须等于拓扑资源之一（bridge/source/target） |
| B34 | 跨文档 | error | `toValueMap` / `fromValueMap` 的值须为对应端点类的已声明个体 |
| B36 | 关系绑定 | error | 值映射端点 `keys` 须为单列且等于对端 `joinOn`；不得声明 `joinOn`；每条绑定至多一个值映射端点 |
| B37 | 跨文档 | error | 个体所属类为复合主键时不可物化 |

> B9、B16、B18、B21 为保留编号，与 Python 侧一样尚未实现（B9 需运行时数据库连接校验实际列类型；其余为关系绑定预留位）。B26（端点类必须可物化）随数据绑定 v0.7.0 删除，编号不复用。B35 为值映射运行期未命中 warning，不是已注册的静态规则。

## 与 Python 实现的已知差异

以下差异为移植裁决（M13：诊断消息措辞由引擎决定；内存 API 为 TS 新增层）：第 1–7 条为消息/文案差异，不影响判定结果（规则触发与 severity 分布对等，已由 examples 全量对拍验收）；第 8 条为特定输入（整值浮点标量，如 `sortOrder: 2.0`）下的跨引擎判定分歧，非文案差异：

1. **引擎措辞类（M13）**：SCHEMA finding 的 `message` 由 ajv 生成（Python 为 jsonschema），如 `must be string` vs `['A', 'B'] is not of type 'string'`、`must NOT have additional properties` vs `Additional properties are not allowed (...)`；PARSE finding 的 YAML 错误回显由 `yaml` 库文本（Python 为 PyYAML 多行格式）或根类型守卫 `TypeError` 文本生成。`rule_id` / `severity` / 触发时机一致。
2. **ajv if/then 外层多报一条**：schema 的 `if`/`then` 组合违规时，ajv 除内层具体错误（如 `must have required property 'values'`）外还会报一条外层 `must match "then" schema`；jsonschema 只报内层。合法文档上不触发。
3. **绑定 YAML 语法错误保留引擎坐标尾巴**：绑定文件解析失败回显形如 `... at line N, column M:`（`yaml` 库 / api 适配层保留引擎首行）；本体侧语法错误在 api 适配层被改写为旧文案 `YAML syntax error on line N.`，两侧形态不同。
4. **root 非对象归入 PARSE**：文档根为数组 / 标量时 TS 归为 PARSE error，消息文本为 `Failed to parse file/content: Document root must be an object`；Python 同场景是 `AttributeError` 文本（如 `'list' object has no attribute 'get'`）包裹成同类 PARSE error。类别与退出码一致，仅消息文本不同。
5. **CLI 目标路径回显未做 pathlib 归一**：传入 `./foo.aol.yaml` 或目录尾斜杠时，TS 报告 `files[].path` 原样回显输入串；Python 经 `Path` 渲染为归一形态（`./` 与尾斜杠被消除）。
6. **参数错误诊断行次序与文案有别（退出码一致）**：click 输出 `Usage:` 行 + `Try ...` 提示在前、空行、`Error:` 行在后；TS 只输出 `Error:` + `Try ...` 两行 stderr，且未知选项文本为 Node `util.parseArgs` 风格。退出码两侧逐位一致（0/1/2/3）。
7. **异常标量的 `str()` / `repr()` 形态**：绑定映射的非字符串 key/value 由 `yaml` 解析后经 JavaScript `String()` 转写，列表 repr（B22/B30/B33）由 `pyReprList` 生成；Python 使用 `str()` / `repr()`。布尔、浮点与控制字符等异常标量的文本形态可能不同（如 `true` vs `True`、换行未转义）。schema 合法的常规字符串输入下无差异，仅在 `--continue-on-schema-errors` 或病态键值上可观察。该约定与既有 `strList` / `pyReprList` 一致。
8. **YAML 标量解析引擎边界（整值浮点）**：`yaml` 库把 `2.0` / `1e3` 这类整值浮点解析为 JS 整数，R60 的 integer 校验放行（如个体属性 `sortOrder: 2.0` 不报错）；Python 侧 ruamel.yaml round-trip 加载器保留浮点类型，报 `expected integer, got ScalarFloat`（PyYAML 回退路径为 `float`）。属解析引擎边界（与第 2 条 ajv if/then 差异同类），不做解析器浮点标记改造。

## 来源与同步

- 规则与 schema 来源：`ontology-specification` 仓库 `tools/aol-validator`（包版本 0.1.0，AOL 核心规范 v0.11.0 / 数据绑定规范 v0.7.0）。`src/schemas/aol.schema.json` 与 `src/schemas/aol.binding.schema.json` 复制自该仓库 `schemas/`。规则计 49 条（23 条本体规则 + 26 条绑定规则）。
- **手动同步**：本包为独立实现，没有 TS↔Python 自动同步机制。Python 侧规则或 schema 变更后需手动移植到本包并回归对拍；同步时先核对上文「已知差异」是否仍成立，并更新本节的源版本标注。
- **本地有意偏离上游**：`src/schemas/aol.binding.schema.json` 里 `datasources.<D>.connection` 的 `description` 已改写为本平台数据源登记名（`npx aol-db connections` 可见），与上游 schema 的说明措辞不同。此改动只影响描述文本，不改变任何校验行为（`type` / `minLength` / `pattern` 均未动，`connection` 契约测试全通过）。从上游同步 schema 时需重新应用这处改写。
- 移植验收：包内 445 条 Vitest 用例（含逐字消息对照与 examples 对拍基线）+ 两侧 CLI 对 `ontology-specification/examples/` 全量 `(rule_id, severity)` 多重集合相等验证（Task 13 / M14）。

## 开发

```bash
npm run build:validator    # tsc 编译 + schema 复制到 dist/schemas
npm run test:validator     # vitest（规则逐字对照 + CLI + 管线）
```
