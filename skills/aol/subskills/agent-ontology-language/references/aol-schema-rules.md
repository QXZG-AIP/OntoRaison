# AOL JSON Schema 校验规则详解

> 本文档从 `aol.schema.json`（JSON Schema 2020-12）提取，供需要精确校验的场景参考。

## 1. 顶层结构

```json
{
  "type": "object",
  "required": ["ontology"],
  "additionalProperties": false
}
```

- **`ontology`** 是唯一必填字段（`moduleName` 模式，允许点号）
- `additionalProperties: false`：不允许任何未声明的顶层字段
- `description` 为 `{ "type": "string" }`，可选，本体级别描述
- `displayName` 为 `{ "type": "string", "minLength": 1 }`，可选，本体显示名（任意 UTF-8，禁止空串）
- `aolVersion` 为 `{ "$ref": "#/$defs/aolSemver" }`，可选，面向的 AOL 核心规范版本（advisory，不参与推理 / 绑定）；`aolSemver` 的 pattern 为 `^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$`，不接受 `v` 前缀或范围写法
- `imports` 的每项可为 `moduleName` 短字符串或 `importDef` 完整对象
- 顶层 `metrics`（可选）：`additionalProperties: metricDef`，`propertyNames: termName`
- 顶层 `standards`（可选）：`additionalProperties: standardDef`，`propertyNames: termName`
- 顶层 `individuals`（可选）：`additionalProperties: individualDef`，`propertyNames: termName`

## 2. 术语名规则

```json
{
  "type": "string",
  "pattern": "^[A-Za-z_][A-Za-z0-9_-]*$",
  "not": { "$ref": "#/$defs/datatype" }
}
```

适用于 `classes`、`relationships`、`functions`、`metrics`、`standards`、`individuals` 的键名（类名 / 关系名 / 函数名 / 指标名 / 标准名 / 个体名）。

**允许**：`Person`、`worksFor`、`_private`、`my-prop`
**禁止**：`1stClass`（数字开头）、`has property`（含空格）、`has@prop`（含特殊字符）
**禁止**：数据类型关键字（`string`/`integer`/`number`/`boolean`/`array`/`object`/`date`/`datetime`/`uri`/`enum`）——由 `not: datatype` 强制

## 3. 术语引用：`from` / `to`（refString 单值）

关系 `from` / `to` 用单值 `refString`。属性约束 `type` 只能是数据类型关键字（见 §7 / §8），不再接受类名或 `Prefix:Term`。AOL v0.3 起 `from` / `to` 均为**单值**（不接受数组，`pairs` 已删除）；每个关系名只对应一对 `(from, to)`，残留 `pairs` 或数组端点由 JSON Schema 报未知属性/类型错误。

```json
{
  "type": "string",
  "pattern": "^[A-Za-z_][A-Za-z0-9_-]*$|^[A-Za-z_][A-Za-z0-9_.-]*:[A-Za-z_][A-Za-z0-9_-]*$"
}
```

单个引用字符串支持两种形态：
- **unqualified**：`Term` —— 引用当前模块内的术语
- **qualified**：`Prefix:Term` —— 引用其他模块的术语（`Prefix` 来自 `imports[i].alias` 或 `imports[i].module`）

### 3.1 模块名（moduleName）

```json
{
  "type": "string",
  "pattern": "^[A-Za-z_][A-Za-z0-9_.-]*$"
}
```

用于 `ontology` 字段和 `imports[i].module`。允许点号（如 `qxzg.core`），冒号 `:` 为保留字符。

### 3.2 导入项定义（importDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["module"],
  "properties": {
    "module": { "$ref": "#/$defs/moduleName" },
    "version": { "type": "string" },
    "alias": { "$ref": "#/$defs/termName" },
    "url": { "type": "string", "format": "uri-reference" }
  }
}
```

`imports` 项的完整对象形式。`module` 必填；`alias` 缺省时以 `module` 值作引用前缀。

## 4. 类定义（classDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "instantiable": { "type": "boolean" },
    "description": { "type": "string" },
    "displayName": { "type": "string", "minLength": 1 },
    "aliases": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "labels": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "properties": { "type": "object", "additionalProperties": { "$ref": "#/$defs/propertyConstraint" }, "propertyNames": { "$ref": "#/$defs/termName" } },
    "functions": { "type": "object", "additionalProperties": { "$ref": "#/$defs/functionDef" }, "propertyNames": { "$ref": "#/$defs/termName" } }
  }
}
```

- `additionalProperties: false`：类定义中不允许额外字段（共 7 个允许字段：`instantiable`、`description`、`displayName`、`aliases`、`labels`、`properties`、`functions`）
- `displayName` 为可选显示名，任意 UTF-8（如中文），禁止空串
- `aliases` 为可选术语别名列表（同义词 / 简称），仅供检索命中与呈现，不可作引用名；语义见主文档 §2.3
- `labels` 为可选分类标签列表（业务域归类等），仅供分组与精确过滤，不可作引用名、不进全文索引；语义见主文档 §2.5
- `description` 字段为可选的描述信息，语义见主文档 §2.1
- `properties` 的值约束见下文 `propertyConstraint`
- `functions` 的键名（函数名）也必须匹配 `termName` 模式；值约束见下文 `functionDef`

## 5. 函数定义（functionDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["displayName", "description", "definition"],
  "properties": {
    "displayName": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "definition": { "type": "string" }
  }
}
```

- `additionalProperties: false`：只允许 `displayName`、`description`、`definition` 三个字段，且**三个均必填**（`required` 强制）
- `displayName` 为函数人类可读显示名，禁止空串（`minLength: 1`）
- `description` 为函数简要描述，语义见主文档 §2.1
- `definition` 为函数详细功能定义：多行 Markdown 纯文本，承载调用类型 / 接口签名 / 调用说明 / 约束等
- 函数无结构化 `input` / `output`——参数与返回值收敛于 `definition`，不再产生 propertyConstraint 节点


## 5b. 指标定义（metricDef）

`dimensions` 的项为 `dimensionRef`：

```json
{
  "description": "维度引用：类引用 `Term` / `Prefix:Term`，或数据属性引用 `Term.prop` / `Prefix:Term.prop`（见核心规范 §8）",
  "type": "string",
  "pattern": "^[A-Za-z_][A-Za-z0-9_-]*(\\.[A-Za-z_][A-Za-z0-9_-]*)?$|^[A-Za-z_][A-Za-z0-9_.-]*:[A-Za-z_][A-Za-z0-9_-]*(\\.[A-Za-z_][A-Za-z0-9_-]*)?$"
}
```

`timeDimensions` 的项为 `timeDimensionRef`：

```json
{
  "description": "时间维度引用：数据属性引用 `Term.prop` / `Prefix:Term.prop`，必须指向 date/datetime 数据属性（见核心规范 §8）",
  "type": "string",
  "pattern": "^[A-Za-z_][A-Za-z0-9_-]*\\.[A-Za-z_][A-Za-z0-9_-]*$|^[A-Za-z_][A-Za-z0-9_.-]*:[A-Za-z_][A-Za-z0-9_-]*\\.[A-Za-z_][A-Za-z0-9_-]*$"
}
```

`metricDef`：

```json
{
  "description": "指标定义：displayName + description + guidance（Markdown 计算指南）+ facts（事实类），可选 dimensions（封闭维度）/ timeDimensions（时间维度，date/datetime 数据属性）/ derivedFrom（基础指标）/ judgedBy（评判标准引用）/ aliases（术语别名，仅检索与呈现）/ labels（分类标签，仅分组与过滤）",
  "type": "object",
  "additionalProperties": false,
  "required": ["displayName", "description", "guidance", "facts"],
  "properties": {
    "displayName": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "guidance": { "type": "string" },
    "facts": {
      "type": "array",
      "minItems": 1,
      "uniqueItems": true,
      "items": { "$ref": "#/$defs/refString" }
    },
    "dimensions": {
      "type": "array",
      "uniqueItems": true,
      "items": { "$ref": "#/$defs/dimensionRef" }
    },
    "timeDimensions": {
      "type": "array",
      "uniqueItems": true,
      "items": { "$ref": "#/$defs/timeDimensionRef" }
    },
    "derivedFrom": {
      "type": "array",
      "uniqueItems": true,
      "items": { "$ref": "#/$defs/refString" }
    },
    "judgedBy": {
      "type": "array",
      "uniqueItems": true,
      "items": { "$ref": "#/$defs/refString" }
    },
    "aliases": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "labels": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } }
  }
}
```

- `required: [displayName, description, guidance, facts]`；`facts` 至少 1 项；可选列表 dimensions / timeDimensions / derivedFrom / judgedBy / aliases / labels 均 `uniqueItems`；`aliases` 与 `labels` 另带 `minItems: 1`（空数组不合法）与 item `minLength: 1`、无 pattern
- `facts` / `derivedFrom` / `judgedBy` 用 `refString`；`dimensions` 用 `dimensionRef`（可接 `.property`）；`timeDimensions` 用 `timeDimensionRef`（必须带 `.property`，指向 date/datetime 数据属性）
- `aliases` 项为普通字符串（非 `refString`）：别名不是术语名，不可出现在任何引用位置
- 指标名与类名 / 关系名 / 标准名 / 个体名不得相同（R10 五方唯一）；引用存在性与派生环见 R53–R55，`judgedBy` 引用存在性见 R58；复合指标维度 / 事实覆盖见 R56 / R57；时间维度类型与硬分家见 R61 / R62
- `metrics` 的键名（指标名）必须匹配 `termName` 模式
- 顶层 `standards` 的键名（标准名）同样必须匹配 `termName` 模式；值约束见下文 `standardDef`


## 5c. 顶层评判标准注册表（standards / standardDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["displayName", "description", "definition"],
  "properties": {
    "displayName": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "definition": { "type": "string" },
    "labels": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } }
  }
}
```

- `additionalProperties: false`：只允许 `displayName` / `description` / `definition`（三个均必填）+ 可选 `labels`
- `definition` 为多行 Markdown 评判规则；schema 不拆分、不校验章节结构，也不解析阈值
- `standards` 是本体顶层字段（`additionalProperties: standardDef`、`propertyNames: termName`）；类定义、关系定义、function 定义与 metric 定义写它会被各自的 `additionalProperties: false` 拒绝


## 5d. 顶层命名个体注册表（individuals / individualDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["type"],
  "properties": {
    "type": { "$ref": "#/$defs/refString" },
    "displayName": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "aliases": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "labels": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "properties": { "type": "object" }
  }
}
```

- `required: [type]`；`type` 为单值 `refString`（本体内类名或 `Prefix:Class`）
- `properties` 是取值 map：结构层只查 `object`（任意值）；键须为所属类已声明数据属性、值须符合 `propertyConstraint` 由语义规则 R60 承担
- `individuals` 是本体顶层字段（`additionalProperties: individualDef`、`propertyNames: termName`）
- R59：未限定 `type` 须解析到本模块已声明类；`Prefix:Class` 在 v1 跳过校验与 `individualType` 边
- R60：`properties` 键须为所属类已声明数据属性，值符合其约束，`required` 属性必须有值。v1 只校验标量约束（`type` / `min` / `max` / `minLength` / `maxLength` / `pattern` / `enum`）与 `required` 存在性；数组 `items`、数组长度 / 唯一性、对象嵌套以及 `minCount` / `maxCount` **不校验**
- 个体名与类 / 关系 / 指标 / 标准同一命名空间（R10 五方唯一）；禁 punning（同名不得既是类又是个体）


## 6. 关系定义（relationshipDef）

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["from", "to"],
  "properties": {
    "from": { "$ref": "#/$defs/refString" },
    "to": { "$ref": "#/$defs/refString" },
    "cardinality": { "$ref": "#/$defs/cardinality" },
    "description": { "type": "string" },
    "displayName": { "type": "string", "minLength": 1 },
    "labels": { "type": "array", "minItems": 1, "uniqueItems": true, "items": { "type": "string", "minLength": 1 } },
    "properties": {
      "type": "object",
      "additionalProperties": { "$ref": "#/$defs/propertyConstraint" },
      "propertyNames": { "$ref": "#/$defs/termName" }
    }
  }
}
```

- `additionalProperties: false`：只有上述 7 个字段（含 `displayName` / `labels`）
- `from` 和 `to` 为**必填单值** `refString`（§3），不可出现在类内 `propertyConstraint` 中
- `properties` 为关系边属性 schema（`hasEdgeProperty`），每个键一个 `propertyConstraint`
- `cardinality` / `description` / `displayName` 可选

## 7. 属性约束（propertyConstraint）— 最复杂的定义

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["type"],
  "properties": {
    "type": {
      "description": "数据类型关键字（见核心规范 §3）",
      "$ref": "#/$defs/datatype"
    },
    "required": { "type": "boolean" },
    "min": { "type": "number" },
    "max": { "type": "number" },
    "minLength": { "type": "integer", "minimum": 0 },
    "maxLength": { "type": "integer", "minimum": 0 },
    "pattern": { "type": "string" },
    "values": { "type": "array", "items": {} },
    "items": { "$ref": "#/$defs/propertyConstraint" },
    "unique": { "type": "boolean" },
    "minCount": { "type": "integer", "minimum": 0 },
    "maxCount": { "type": "integer", "minimum": 0 },
    "default": true,
    "description": { "type": "string" }
  },
  "allOf": [
    {
      "if": {
        "required": ["type"],
        "properties": { "type": { "const": "enum" } }
      },
      "then": {
        "required": ["values"]
      }
    }
  ],
  "dependentSchemas": {
    "items": {
      "required": ["type"],
      "properties": { "type": { "const": "array" } }
    }
  }
}
```

**关键特性**：
- `additionalProperties: false`：不允许额外字段
- `type` **必填**，且只能是数据类型关键字（`#/$defs/datatype`）
- 数据属性基数用 `required` / `minCount` / `maxCount`；`cardinality` 只属于 `relationshipDef`
- **`type: enum` 时必须提供 `values`**：通过 `allOf`/`if-then` 约束强制 `values` 字段
- **`items` 存在时 `type` 必须为 `array`**：通过 `dependentSchemas` 约束，防止在非数组类型上误用 `items`

## 8. 数据类型枚举

```json
{
  "type": "string",
  "enum": ["string", "integer", "number", "boolean", "array", "object", "date", "datetime", "uri", "enum"]
}
```

数据类型关键字列表，用于属性类型声明。`propertyConstraint.type` 必须取此枚举之一。

## 9. 基数枚举

```json
{
  "type": "string",
  "enum": ["one-to-one", "one-to-many", "many-to-one", "many-to-many"],
  "default": "many-to-many"
}
```

默认值为 `many-to-many`（通过 JSON Schema `default` 关键字声明）。

## 10. additionalProperties 策略汇总

| 定义 | additionalProperties | 说明 |
|---|---|---|
| 顶层 | `false` | 只有 11 个允许的顶层字段（含 `aolVersion` / `displayName` / `metrics` / `standards` / `individuals`） |
| classDef | `false` | 只有 7 个允许的类字段（含 `displayName` / `aliases` / `labels`） |
| functionDef | `false` | 只有 displayName/description/definition（均必填） |
| metricDef | `false` | displayName / description / guidance / facts（必填）+ 可选 dimensions / timeDimensions / derivedFrom / judgedBy / aliases / labels |
| standardDef | `false` | displayName/description/definition（均必填）+ 可选 labels |
| individualDef | `false` | `type`（必填）+ 可选 displayName / description / aliases / labels / properties（取值 map） |
| relationshipDef | `false` | 只有 7 个允许的关系字段（含 `displayName` / `labels`） |
| propertyConstraint | `false` | 只有 type + 数据约束字段 + description |

## 11. 边界情况

1. **空本体**：只有 `ontology` 字段也是合法的（其他字段均可省略）
2. **空类**：类定义可完全为空（所有字段可选），如 `EmptyClass: {}`
3. **函数三字段必填**：`functions.<name>` 必须同时提供 `displayName` / `description` / `definition`（`functionDef.required` 强制）
4. **指标四字段必填**：`metrics.<name>` 必须提供 `displayName` / `description` / `guidance` / `facts`
5. **评判标准三字段必填**：顶层 `standards.<name>` 必须同时提供 `displayName` / `description` / `definition`（`standardDef.required` 强制）；一份定义可被多个指标 `judgedBy` 引用，未被引用的标准也合法
6. **命名个体 `type` 必填**：顶层 `individuals.<name>` 必须提供单值 `type`；`properties` 是取值 map，结构层不校验键与值（R60）；v1 R60 只校验标量子集
7. **嵌套 items**：`items` 递归引用 `propertyConstraint`，支持多层嵌套数组
8. **default 值类型**：`default: true`（JSON Schema 布尔值 `true`）表示接受任意类型，不是布尔约束
9. **跨模块引用**：关系的 `from` / `to`，个体的 `type`，以及指标的 `facts` / `derivedFrom` / `dimensions` / `timeDimensions` / `judgedBy`，支持 `Prefix:Term` 限定形式（`dimensions` / `timeDimensions` 还可接 `.property`）；`Prefix` 由 `imports[i].alias`（缺省时以 `imports[i].module` 值）提供。`propertyConstraint.type` 只接受 datatype 枚举，不接受类名或限定引用。
10. **`aliases: []` 不合法；别名不可作引用名**：类 / 指标 / 个体的可选 `aliases` 写了至少 1 项（`minItems: 1`）、不重复（`uniqueItems`）、每项非空（`minLength: 1`）；别名仅服务检索与呈现，任何引用位置（`facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` / `from` / `to`）写别名即未定义术语，照旧报错
11. **`labels: []` 不合法；标签不可作引用名**：类 / 关系 / 指标 / 标准 / 个体的可选 `labels` 写了至少 1 项（`minItems: 1`）、不重复（`uniqueItems`）、每项非空（`minLength: 1`）；标签仅服务分组与精确过滤，任何引用位置写标签值即未定义术语，照旧报错；不进全文索引
