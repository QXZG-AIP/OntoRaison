---
name: agent-ontology-language
description: Reference for AOL (Agent Ontology Language) syntax and rules — classes, relationships, cardinality, functions, top-level metrics, standards and named individuals, naming, YAML/JSON format, and JSON Schema validation. Use when AOL syntax, data types, constraints, or validation rules are needed.
version: 1.0.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# AOL — Agent Ontology Language 规范参考与生成指南

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> 对齐规范：`ontology-specification` 仓库 `spec/agent-ontology-language.md` P1 核心部分
> 校验 Schema：`references/aol.schema.json`（JSON Schema 2020-12）
> 复杂示例：`references/production-line.aol.yaml`

---

## 1. 概述

AOL 是面向 AI 智能体的轻量级本体语言，简化 OWL2/RDF/RDFS，以 YAML/JSON 为一等格式，原生支持智能体扩展。

**设计目标**：
- **Token 高效**：短名 + 前缀表代替完整 IRI
- **人机双友好**：自然可读、LLM 易生成易编辑
- **实用优先**：保留有用子集，舍弃晦涩的 DL 公理
- **模块化**：TBox（概念 schema）、规则、动作分离
- **可互操作**：与 RDF/Turtle/OWL2 双向映射
- **动作感知**：一等 Action/Tool/Goal/State 支持（P2，当前未定义）

**当前范围**：P1 核心覆盖 **类（Classes）**、**属性（Properties）**、**关系（Relationships）**、**指标（Metrics）**、**评判标准（Standards）** 与 **命名个体（Individuals）**。业务数据实例不写进本体文件；命名个体是本体显式命名的参考知识实例（见 §11），不是随业务数据同步的 ABox。P2 智能体扩展（Actions/Rules/Goals/States）见 `agent-ext.md`，不在本技能范围。

---

## 2. 文件结构与顶层字段

一个 AOL 文件描述一个本体，只有以下 11 个顶层字段：

| 字段 | 必填 | 类型 | 说明 |
|---|---|---|---|
| `ontology` | ✅ | string | 本体名称，同时作为本体的模块命名空间（见 §4） |
| `version` | ❌ | string | 本体内容版本（semver 约定，见 §2.4） |
| `aolVersion` | ❌ | string | 面向的 AOL 核心规范版本（严格 semver，advisory，见 §2.4） |
| `description` | ❌ | string | 本体的描述（接受任意长度，见 §2.1） |
| `displayName` | ❌ | string | 本体显示名（人类可读，可中文）；缺省回退用 `ontology` 值（见 §2.2） |
| `imports` | ❌ | array | 依赖的其他 AOL 模块 + 引用前缀声明（见 §4.4） |
| `classes` | ❌ | map | 类定义 |
| `relationships` | ❌ | map | 关系定义 |
| `metrics` | ❌ | map | 指标定义（见 §10） |
| `standards` | ❌ | map | 评判标准定义（见 §10） |
| `individuals` | ❌ | map | 命名个体定义（见 §11） |

> ⚠️ **严格模式**：未声明的顶层字段视为错误（`additionalProperties: false`）。

最小有效示例：

```yaml
ontology: qxzg.example
version: 1.0.0

classes:
  Person:
    properties:
      name: { type: string, required: true }
```

### 2.1 `description`

`description` 为可选描述字段，不参与推理。接受任意长度的字符串——短至一行提示，长至多行正式文档。

出现位置：顶层（head）、类、函数定义、指标定义（见 §10）、评判标准定义（见 §10）、命名个体（见 §11）、关系、类内属性约束。

### 2.2 `displayName`（显示名称）

`displayName` 为术语的人类可读显示名（如「采购订单」），供 UI / 智能体对话呈现；术语名（`PurchaseOrder`）是机器规范身份，用于引用，**不可被替代**。可中文、不参与推理；顶层 / 类 / 关系 / 命名个体为可选，函数定义（见 §9）、指标定义与指标评判标准定义（见 §10）内为**必填**（`minLength: 1`）；属性不可用（属性用 `description`）。

**回退规则**：声明了 `displayName` → 用它显示；未声明 → 用术语名（key）显示。

### 2.3 `aliases`（术语别名）

`aliases` 为术语的**别名 / 同义词列表**（同义词 / 简称 / 行话），供检索命中与呈现层同义词提示；对标 SKOS 的 `skos:altLabel`（`displayName` 对标 `rdfs:label`，见 §2.2）。

- **出现位置**：仅类（§6）、指标（§10）与命名个体（§11）可用；关系、函数定义、评判标准定义、属性约束与顶层写了即被 schema 报未知属性。
- **约束**：可选；`string[]`、`minItems: 1`、`uniqueItems: true`，元素 `minLength: 1`；无 pattern（任意 UTF-8，中文可用）；`aliases: []` 不合法（写了至少 1 项）。
- **不可作引用名**：任何引用位置（`facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` / `from` / `to`）写别名即未定义术语，照旧报错；引用一律写规范术语名或 `Prefix:Term`。
- **不进术语命名空间**：别名不是术语名，不参与类 / 关系 / 指标 / 标准 / 个体的五方唯一命名空间（R10）；不同术语共用同一别名合法。
- **不参与推理，不进 `displayName` 回退链**：显示名解析规则（§2.2）不受别名影响。

### 2.4 版本字段（`version` / `aolVersion`）

两个互不替代的版本字段：

| 字段 | 语义 | 消费者 |
|---|---|---|
| `version` | 本体**内容**版本（semver 约定） | 绑定钉定（`boundOntologyVersion`）、`name@version` 寻址、图节点唯一键 |
| `aolVersion` | 文件编写时面向的 **AOL 核心规范**版本 | 人、智能体、迁移 / 审计；advisory |

- `aolVersion` 可选；严格 semver 结构：`MAJOR.MINOR.PATCH`，可带 `-prerelease` / `+build`，不接受 `v` 前缀或范围写法。
- 只做格式校验：校验器不校验自身是否支持该版本，不切换规则集，不产生告警。
- 未声明表示未声明，**不得推断为 latest** 或工具自身版本。
- 不参与推理、不进数据绑定。

### 2.5 `labels`（分类标签）

`labels` 为术语的**分类标签列表**（业务域归类是典型用法，如 `Product → [商品]`、`PaymentMethod → [支付]`），供按域分组浏览与精确过滤；对标 LPG tag 惯例，**刻意区别于 `aliases`（同义词，见 §2.3）**。

- **出现位置**：类（§6）、关系（§7）、指标与评判标准（§10）、命名个体（§11）可用；函数定义（§9）、属性约束（§8）与顶层写了即被 schema 报未知属性。
- **约束**：可选；`string[]`、`minItems: 1`、`uniqueItems: true`，元素 `minLength: 1`；无 pattern（任意 UTF-8，中文可用）；`labels: []` 不合法（写了至少 1 项）。不写完全合法。
- **不可作引用名**：任何引用位置（`facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` / `from` / `to`）写标签值即未定义术语，照旧报错。
- **不进术语命名空间**：不参与 R10 五方唯一；不同术语共用同一标签合法。
- **不参与推理，不进 `displayName` 回退链，不进全文索引**：按域取术语走精确过滤（如 `MATCH (c:Class) WHERE '支付' IN c.labels RETURN c.name`）。
- **与图 Label 区分**：labels 是图节点属性，不是节点 Label（元类名）。

---

## 3. 命名规则

- **术语名正则**：`^[A-Za-z_][A-Za-z0-9_-]*$`
  - 允许：`Person`、`worksFor`、`_private`、`my-prop`
  - 禁止：`1stClass`（数字开头）、`has property`（含空格）
  - **禁止使用数据类型关键字**（`string`/`integer`/`number`/`boolean`/`array`/`object`/`date`/`datetime`/`uri`/`enum`）作为术语名
- **模块名正则**：`^[A-Za-z_][A-Za-z0-9_.-]*$`（用于 `ontology` 字段值与 `imports[i].module`）
- **类名**：大驼峰 UpperCamelCase（如 `Person`、`Organization`、`ProductModel`）
- **属性名**：小驼峰 lowerCamelCase（如 `worksFor`、`hasEmployee`、`age`）
- **模块名**：点分小写路径（如 `qxzg.core`、`qxzg.hr`）
- **保留字符**：冒号 `:` 作为模块–术语分隔符，不允许出现在术语名与模块名中
- **跨模块引用**：`Prefix:Term`（如 `qxzg.core:Agent`、`hr:JobTitle`），`Prefix` 来自 `imports[i].alias` 或 `imports[i].module`（见 §4）

---

## 4. 模块命名空间与引用

AOL 采用模块化命名空间：每个本体文件就是一个模块，`ontology` 字段既是本体名称也是模块命名空间；跨模块引用统一走 `imports` 声明的前缀。

### 4.1 `ontology` 即模块命名空间

`ontology` 值是本体在世界中的唯一标识，同时充当本模块内所有术语（类、关系、指标、评判标准、命名个体）的命名空间。模块内术语的规范身份为 `<ontology>:<localName>`。

### 4.2 引用形态

任何指向类/关系的字符串（如 `type`、`from`、`to`）取以下两种形态之一：

- **不带前缀（unqualified）**：`Term` —— 引用当前模块内定义的术语。
- **带前缀（qualified）**：`Prefix:Term` —— 引用其他模块中定义的术语。

**解析规则**：

1. `Term`：仅在当前模块（`classes` / `relationships`）中查找。未定义即错，绝不隐式回退到 `imports`。
2. `Prefix:Term`：`Prefix` 依次匹配 `imports[i].alias` → `imports[i].module`；命中后再要求 `Term` 存在于目标模块。

### 4.3 模块名命名规则

详见 §3。模块名允许字母、数字、下划线、连字符、点号（如 `qxzg.core`、`qxzg.hr`），冒号 `:` 为保留字符。

### 4.4 `imports`

`imports` 声明本模块依赖的其他 AOL 模块，同时定义可用的引用前缀。每项两种写法：

**短字符串**：等价于 `{ module: <值> }`。

```yaml
imports:
  - qxzg.core
```

**完整对象**：

```yaml
imports:
  - module: qxzg.hr                             # 必填，目标本体的 ontology 值
    version: ">=1.0.0"                          # 可选，semver range
    alias: hr                                   # 可选，本文件内引用前缀
    url: file:///path/to/qxzg.hr.aol.yaml       # 可选，显式解析位置
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `module` | ✅ | 目标本体的 `ontology` 值 |
| `version` | ❌ | semver range，用于校验目标本体的 `version`；缺省时不校验 |
| `alias` | ❌ | 本文件内的引用前缀；**缺省时以 `module` 值作前缀** |
| `url` | ❌ | 显式解析位置（`file://` / `https://` / 相对路径）；缺省时由实现按 catalog 或环境查找 |

引用示例：

```yaml
imports:
  - qxzg.core                                   # 无 alias，用 module 名作前缀
  - { module: qxzg.hr, alias: hr }

relationships:
  hasTitle:
    from: Employee
    to: hr:JobTitle
```

> **注意**：`imports` 中 `alias` 不可重复、不可与本模块 `ontology` 冲突；引用中使用的 `Prefix` 必须在 `imports` 中声明。此类跨字段一致性由 P3 语义校验器负责，不在 JSON Schema 结构校验中检查。

---

## 5. 数据类型与约束

### 10 种内置数据类型

| 类型 | 对应 JSON | 说明 |
|---|---|---|
| `string` | string | 字符串 |
| `integer` | number（整数） | 整数 |
| `number` | number | 任意数值 |
| `boolean` | boolean | 布尔 |
| `array` | array | 数组，元素类型用 `items` 指定 |
| `object` | object | 嵌套对象，结构用 `properties` 指定 |
| `date` | string | ISO 日期 `YYYY-MM-DD` |
| `datetime` | string | ISO 8601 日期时间 |
| `uri` | string | URI/IRI |
| `enum` | string | 枚举，取值用 `values` 指定 |

### 约束关键字

| 关键字 | 适用类型 | 说明 |
|---|---|---|
| `required` | 全部 | 是否必填，默认 false |
| `min` / `max` | number/integer | 数值范围 |
| `minLength` / `maxLength` | string/array | 长度范围 |
| `pattern` | string | 正则约束 |
| `values` | enum | 允许取值列表 |
| `items` | array | 元素类型定义（递归引用属性约束 schema） |
| `unique` | array | 元素是否唯一，默认 false |
| `default` | 全部 | 默认值（任意类型） |
| `minCount` / `maxCount` | 全部 | 基数约束（见 §8.5） |

> **注意**：`min` 不得大于 `max`；`minLength` 不得大于 `maxLength`；`minCount` 不得大于 `maxCount`。此类范围约束由语义校验器负责（P3），不在 JSON Schema 结构校验中检查。

### 约束示例

```yaml
age: { type: integer, min: 0, max: 150 }
email: { type: string, pattern: '^[^@]+@[^@]+$' }
tags: { type: array, items: { type: string }, unique: true }
role: { type: enum, values: [admin, user, guest] }
deadline: { type: datetime }
birthday: { type: date }
website: { type: uri }
```

---

## 6. 类定义（Classes）

`classes` 为类名（大驼峰）到类定义的映射。

### 类字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `instantiable` | boolean | 是否物化为实例，默认 true；`false` = 概念类，可绑定直查不物化 |
| `displayName` | string | 显示名（人类可读，可中文）；缺省回退用类名（见 §2.2） |
| `aliases` | string[] | 可选别名（同义词 / 简称，仅检索与呈现，不可作引用名；见 §2.3） |
| `labels` | string[] | 可选分类标签（业务域归类，仅分组与过滤，不可作引用名；见 §2.5） |
| `description` | string | 描述（接受任意长度，见 §2.1） |
| `properties` | map | 属性约束（见 §8） |
| `functions` | map | 函数定义（见 §9） |

### 示例

```yaml
classes:
  Document:
    instantiable: false
    description: 概念类，只查不物化
    properties:
      docId: { type: string, required: true }

  Person:
    description: 自然人实体
    properties:
      name: { type: string, required: true }
      age: { type: integer, min: 0 }
      email: { type: string, pattern: '^[^@]+@[^@]+$' }

  Organization:
    description: 组织
    properties:
      name: { type: string, required: true }
```

---

## 7. 关系（Relationships）

关系描述类之间的连接，在 `relationships` 中全局声明。

### 字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `from` | string（单值） | 源类，必填；refString 见 §4.2 |
| `to` | string（单值） | 目标类，必填；refString 见 §4.2 |
| `cardinality` | enum | 基数，默认 `many-to-many` |
| `displayName` | string | 显示名；缺省回退用关系名（见 §2.2） |
| `labels` | string[] | 可选分类标签（业务域归类，仅分组与过滤，不可作引用名；见 §2.5） |
| `description` | string | 描述（接受任意长度，见 §2.1） |
| `properties` | map | 边属性（可选）。结构同类内 `properties`（见 §8），见 §7.2 |

### 基数（cardinality）

| 取值 | 含义 | 等价 OWL |
|---|---|---|
| `one-to-one` | 每个 from 至多一个 to，每个 to 至多一个 from | FunctionalProperty + InverseFunctionalProperty |
| `one-to-many` | 每个 from 可多个 to，每个 to 至多一个 from | InverseFunctionalProperty |
| `many-to-one` | 每个 from 至多一个 to，每个 to 可多个 from | FunctionalProperty |
| `many-to-many` | 无基数约束（默认） | — |

### 示例

```yaml
relationships:
  worksFor:
    from: Person
    to: Organization
    cardinality: many-to-one
    description: 表示 Person 受雇于某个 Organization 的雇佣关系。
```

### 7.1 单值端点：一个关系名只对应一对 `from`/`to`

`from` / `to` 均为**单值** refString（见 §4.2），不接受数组；`pairs` 语法已随 AOL v0.3 移除。残留的 `pairs` 键或数组端点由 JSON Schema 报错（未知属性 / 类型错误）。一个关系名**恰好**对应一对 (源类, 目标类)。

需要多组 (源类, 目标类) 组合时，按语义拆成多个关系（各组可各写自己的 `cardinality`/`description`/`properties`）：

```yaml
relationships:
  assignedTo:
    from: Person
    to: Project
    cardinality: many-to-one
  hasStationPaypoint:
    from: Line
    to: Station
    cardinality: one-to-many
    description: 产线→计件工位
  hasAssetPaypoint:
    from: Station
    to: Asset
    cardinality: one-to-many
    description: 工位→计件设备
```

### 7.2 边属性（Edge Properties）

关系（relationships）可以携带 `properties` 字段声明边属性，用于描述关系自身的附加信息（如权重、生效时间、置信度等）。其结构与类内 `properties`（§8）相同，支持全部数据类型与约束关键字。

```yaml
relationships:
  worksFor:
    from: Person
    to: Organization
    cardinality: many-to-one
    properties:
      since: { type: date, description: 入职日期 }
      salary: { type: number, min: 0 }
      confidence: { type: number, min: 0, max: 1, description: 关系置信度 }
```

边属性是可选的。当需要为关系附加结构化元数据时使用，语义上等价于 RDF 具体化（reification）。

---

## 8. 属性约束（类内 properties）

类的 `properties` 字段只声明**数据属性**。每项必须给出 `type`，且 `type` 只能是 §5 的数据类型关键字。关系不得出现在类 `properties` 里，只在 `relationships` 下声明。约束块支持 `description`（语义见 §2.1）。

### 8.1 数据属性

```yaml
classes:
  Person:
    properties:
      age: { type: integer, min: 0 }
      nicknames: { type: array, items: { type: string } }
```

### 8.2 基数约束

| 关键字 | 说明 |
|---|---|
| `required` | 至少一个值（等同于 `minCount: 1`） |
| `minCount` | 最小基数 |
| `maxCount` | 最大基数（`maxCount: 1` = 至多一个值） |

`required: true` 是 `minCount: 1` 的语法糖。若同时指定二者，有效最小基数取 `max(minCount, required ? 1 : 0)`——即 `minCount` 优先级高于 `required`。推荐只使用其中一个以避免歧义。

```yaml
properties:
  email: { type: string, maxCount: 1 }       # 至多一个邮箱
  tags: { type: array, items: { type: string }, minCount: 1 }
```

---

## 9. 函数（Functions）

`functions` 声明类暴露给智能体的**函数（调用接口）定义**。函数定义不拆分结构化的参数 / 返回值 schema——调用签名与约束以**多行 Markdown 纯文本** `definition` 承载（适配外部服务库提供的繁杂多变的接口）。**仅承载纯文本定义，不含前置/后置条件**（STRIPS 风格动作见 P2 `agent-ext.md`）。

函数名（map 键）遵循术语名规则（§3）。每个函数定义**必须包含**以下 3 个字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `displayName` | string | ✅ | 函数人类可读显示名（`minLength: 1`，非空） |
| `description` | string | ✅ | 函数简要描述（见 §2.1） |
| `definition` | string | ✅ | 函数详细功能定义：多行 Markdown 纯文本，承载调用类型 / 接口签名 / 调用说明 / 约束等 |

### 示例

```yaml
classes:
  Line:
    functions:
      get_top_takt_problems:
        displayName: 获取产线top k的节拍问题动作组
        description: 获取产线top k的节拍问题动作组
        definition: |
          # 功能定义说明

          ## 调用类型

          直接使用external-metrics 库的接口

          ## 调用接口

          get_top_takt_problems(shift: Shift, k: integer) -> [Group]

          ## 调用说明

          ## 约束

  Organization:
    functions:
      get_employee_count:
        displayName: 获取员工数量
        description: 返回组织当前在职员工总数
        definition: |
          # 获取员工总数

          get_employee_count() -> integer
```

---

## 10. 指标（metrics）与评判标准（standards）

`metrics` 是本体顶层字段：指标名 → 指标定义。指标是模块级术语，规范身份为 `<ontology>:<metricName>`，与类、关系、评判标准、命名个体同一命名空间（五者不得重名）。指标描述「能回答什么量、从哪些业务过程算、能按什么切」；真正调用外部库仍走类的 `functions`。

指标名遵循术语名规则（§3），不得为数据类型关键字（§5），建议用名词。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `displayName` | string | 是 | 人类可读显示名（`minLength: 1`；无回退，见 §2.2） |
| `description` | string | 是 | 一句话：这个量是什么（见 §2.1） |
| `guidance` | string | 是 | 多行 Markdown 计算指南 |
| `facts` | string[] | 是 | 事实类引用（至少 1 项，不重复）：从哪些业务过程计算 |
| `dimensions` | string[] | 否 | 维度引用（不重复）：可切分 / 过滤的类或非时间数据属性；封闭列表。`date` / `datetime` 属性不得写入本字段 |
| `timeDimensions` | string[] | 否 | 时间维度引用（不重复）：`date` / `datetime` 数据属性，独立时间轴，可单用可同时用；封闭列表 |
| `derivedFrom` | string[] | 否 | 基础指标引用（不重复）：由哪些指标组合而来 |
| `judgedBy` | string[] | 否 | 评判标准引用（不重复）：由哪些标准评判（核心规范 §9） |
| `aliases` | string[] | 否 | 可选别名（同义词 / 简称，仅检索与呈现，不可作引用名；见 §2.3） |
| `labels` | string[] | 否 | 可选分类标签（业务域归类，仅分组与过滤，不可作引用名；见 §2.5） |

复合指标同样必须填 `facts`，列出它最终依赖的全部事实类。

`guidance` 建议包含以下小节（**规范建议，schema 不拆、不校验**）：回答什么问题 / 计算方法 / 分析维度 / 约束或注意事项 / 例子。

**选 `facts`**：写业务过程 / 事实类（订单明细、退款、生产周期），不是分析对象；复合指标列出最终依赖的全部事实类。

**写 `dimensions`**：封闭列表；允许切到哪几层就列哪几层；财年、班次等非自然日历要建成类或属性。

**写 `timeDimensions`**：`date` / `datetime` 属性自动支持年 / 季 / 月 / 周 / 日（`datetime` 加小时）；date/datetime 属性只能写 timeDimensions，写在 dimensions 报错（R62）；多个时间轴可单用可同时用。

**复合指标**：`derivedFrom` 列基础指标；`dimensions` 必须是基础指标维度交集的子集；`timeDimensions` 必须是基础指标 `timeDimensions` 交集的子集；比率 / 平均值在 `guidance` 写明不可加。

```yaml
standards:
  healthLine:
    displayName: 毛利健康线
    description: 毛利率是否达到健康水平
    definition: |
      - 毛利率 ≥ 30% → 健康
      - 毛利率 < 30% → 关注

metrics:
  salesQuantity:
    displayName: 销量
    description: 已支付订单明细的商品件数，扣除退款件数
    facts: [OrderItem, Refund]
    dimensions: [Product, Region, Platform]
    timeDimensions: [Order.orderDate]
    guidance: |
      # 销量计算指南

      ## 回答什么问题
      - 各商品 / 各区域 / 各平台的销量，及其任意组合
      - 例：Amazon 平台上华东地区各商品的销量

      ## 计算方法
      销量 = Σ 已支付 OrderItem.quantity − Σ 对应 Refund.quantity。

      ## 约束或注意事项
      区域取订单收货地址所在区域。

  salesAmount:
    displayName: 销售额
    description: 已支付订单明细金额，扣除退款金额
    facts: [OrderItem, Refund]
    dimensions: [Product, Region, Platform]
    timeDimensions: [Order.orderDate]
    guidance: |
      # 销售额计算指南
      ## 计算方法
      销售额 = Σ 已支付 OrderItem.amount − Σ 对应 Refund.amount。

  grossProfit:
    displayName: 毛利
    description: 销售额减商品成本
    facts: [OrderItem, Refund, ProductCost]
    derivedFrom: [salesAmount]
    dimensions: [Product, Platform]
    timeDimensions: [Order.orderDate]
    guidance: |
      # 毛利计算指南
      ## 计算方法
      毛利 = salesAmount − Σ ProductCost.unitCost × 净销量。

  grossMarginRate:
    displayName: 毛利率
    description: 毛利 / 销售额
    facts: [OrderItem, Refund, ProductCost]
    derivedFrom: [grossProfit, salesAmount]
    dimensions: [Product, Platform]
    guidance: |
      # 毛利率计算指南

      ## 计算方法
      毛利率 = grossProfit / salesAmount，同一维度切片内先分别汇总再相除。

      ## 约束或注意事项
      不可加：上卷到更粗的维度时，须重新汇总毛利与销售额再相除，不能对下层毛利率取平均。
    judgedBy: [healthLine]
```

- **metric**：可切片的量（产量、时长、分布、比率），正文讲口径和维度。
- **function**：类上的可调用入口（返回实体 / 动作列表，或对接外部库），正文讲调用类型和签名。
- 不互相引用：metric 不写 `uses:`，function 不写 `computes:`；指标通过 `judgedBy` 单向引用标准，标准不引用任何术语。
- 不进数据绑定、不物化、不参与推理。

`judgedBy` 指向的标准讲怎么判（`guidance` 讲怎么算）。顶层 `standards` 的每个标准必须包含 `displayName` / `description` / `definition`，可选 `labels`（分类标签，见 §2.5）；一份定义可被多个指标 `judgedBy` 引用，改口径只改一处。语言层不解析阈值：不判区间开闭、不做等级计算。

---

## 11. 命名个体（individuals）

`individuals` 是本体顶层字段：个体名 → 个体定义。命名个体是**由本体显式命名、具有稳定语义身份的参考知识实例**（如订单状态 `Pending` / `Approved` / `Closed`、币种 `CNY` / `USD`），不是类定义，也不是随业务数据同步的 ABox 实例。个体的规范身份为 `<ontology>:<individualName>`。

个体名遵循术语名规则（§3），不得为数据类型关键字，建议用大驼峰（`Approved`）。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `type` | string（refString） | 是 | 所属类引用（本体内类名或 `Prefix:Class`），**单值**——一个个体恰属一个类 |
| `displayName` | string | 否 | 人类可读显示名（`minLength: 1`，缺省回退个体名，见 §2.2） |
| `description` | string | 否 | 描述，不参与推理（见 §2.1） |
| `aliases` | string[] | 否 | 别名，仅检索与呈现，不可作引用名（见 §2.3） |
| `labels` | string[] | 否 | 分类标签，仅分组与精确过滤，不进全文索引（见 §2.5） |
| `properties` | map | 否 | 数据属性**取值** map：键须为所属类已声明的数据属性名，值须符合该属性约束 |

`properties` 是取值 map，不是约束 map。结构校验只查形状（map + 任意值）；键存在性与值合规由语义校验器承担（R60）。`required` 属性必须给出取值。

- **五方唯一**：个体名与类 / 关系 / 指标 / 标准处于同一命名空间，两两不得重名（R10）。
- **禁 punning**：同一个名字不能既是类又是个体（`classes.Approved` 与 `individuals.Approved` 不可共存）。
- **类型引用**：未限定 `type` 须解析到本模块已声明类（R59）；限定引用 `Prefix:Class` 在 v1 跳过校验与 `individualType` 边。`type` 原文恒落 `Individual.type`。
- **v1 关系端点仍只引用类**；个体通过绑定值映射连接业务值（见 `aol-data-binding`）。
- **物化**：`instantiable: true`（默认）类的个体物化为该类 ABox 实例；ABox 身份为 `<ontology>@<version>:<Class>/name=<individualName>`，合并键是保留属性 `name`，值恒为个体名。`instantiable: false` 类的个体合法但不物化。复合主键类不可物化（B37）。本地不落库路径按 `aol-virtual-abox` 的值映射把业务值解读为同身份的虚拟实例。
- **R60 v1 范围**：只校验标量约束（`type` / `min` / `max` / `minLength` / `maxLength` / `pattern` / `enum`）与 `required` 存在性；数组 `items`、数组长度 / 唯一性、对象嵌套以及 `minCount` / `maxCount` 在 v1 **不校验**。

```yaml
individuals:
  Approved:
    type: OrderStatus
    displayName: 已审批
    aliases: [已通过]
    labels: [采购]
    properties:
      code: APPROVED
      sortOrder: 2
```

---

## 12. YAML 简写规则

| 场景 | 完整写法 | 简写 |
|---|---|---|
| 内联约束 | `name:\n  type: string\n  required: true` | `name: { type: string, required: true }` |
| 列表字段 | `imports:\n  - qxzg.core\n  - qxzg.hr` | `imports: [qxzg.core, qxzg.hr]` |

YAML 文件约定：
- 推荐扩展名：`.aol.yaml` 或 `.yaml`
- 编码：UTF-8
- 缩进：2 空格，禁止 Tab
- 字符串含特殊字符时用引号

---

## 13. JSON 格式要点

JSON 与 YAML 语义完全一致，仅语法差异：

| 要点 | YAML | JSON |
|---|---|---|
| 缩进 | 2 空格 | 无（用 `{}` `[]` 嵌套） |
| 字符串 | 多数可省略引号 | 必须双引号 |
| 多值 | `[a, b]` 或块序列 | `["a", "b"]` |
| 注释 | 支持 `#` | 不支持，描述用 `description` 字段 |

推荐扩展名：`.aol.json` 或 `.json`

---

## 14. 保留关键字清单

**顶层**（11 个）：
`ontology`、`version`、`aolVersion`、`displayName`、`description`、`imports`、`classes`、`relationships`、`metrics`、`standards`、`individuals`

**类专属**（3 个）：
`instantiable`、`properties`、`functions`

**类/关系通用**：
`displayName`

**类/指标/个体通用字段**（可选）：
`aliases`（类、指标与命名个体可用，不可作引用名；见 §2.3）

**类/关系/指标/标准/个体通用字段**（可选）：
`labels`（五类术语可用，不可作引用名、不进全文索引；见 §2.5）

**函数定义专属**（3 个，均必填）：
`displayName`、`description`、`definition`

**指标定义专属**（`displayName` / `description` / `guidance` / `facts` 均必填，`dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` 可选）：
`displayName`、`description`、`guidance`、`facts`、`dimensions`、`timeDimensions`、`derivedFrom`、`judgedBy`

**评判标准定义专属**（本体顶层 `standards`，3 个均必填）：
`displayName`、`description`、`definition`

**命名个体定义专属**（本体顶层 `individuals`，`type` 必填）：
`type`、`properties`

**关系专属**（3 个）：
`from`、`to`、`properties`

**`imports` 项专属**（4 个）：
`module`、`version`、`alias`、`url`

**通用约束关键字**（仅可出现在 `propertyConstraint` 中）：
`type`、`required`、`min`、`max`、`minLength`、`maxLength`、`pattern`、`values`、`items`、`unique`、`default`、`minCount`、`maxCount`、`description`

**关系特性关键字**（只出现在 `relationshipDef` 中）：
`cardinality`

**数据类型关键字**（保留，不得用作术语名）：
`string`、`integer`、`number`、`boolean`、`array`、`object`、`date`、`datetime`、`uri`、`enum`

**保留字符**：冒号 `:` 作为模块–术语分隔符，不允许出现在术语名与模块名中。

---

## 15. 校验规则

基于 `references/aol.schema.json`（JSON Schema 2020-12）：

### 核心规则

1. `ontology` 是唯一必填的顶层字段
2. **严格模式**：顶层 `additionalProperties: false`，不允许额外字段
3. 类定义 `classDef`：`additionalProperties: false`，只有 7 个允许字段：`instantiable` / `description` / `displayName` / `aliases` / `labels` / `properties` / `functions`
4. 函数定义 `functionDef`：`additionalProperties: false`，`required: [displayName, description, definition]`——三个字段均必填
5. 指标定义 `metricDef`：`additionalProperties: false`，`required: [displayName, description, guidance, facts]`——`facts` 至少 1 项；`dimensions` 项可写 `Class` 或 `Class.prop`，`timeDimensions` 项必须为 `Class.prop` 且指向 date/datetime 数据属性；可选 `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` / `aliases` / `labels`（六者均为 array，`uniqueItems`；`dimensions` 用 `dimensionRef`，`timeDimensions` 用 `timeDimensionRef`，`derivedFrom` / `judgedBy` 用 `refString`，`aliases` 与 `labels` 为普通字符串且带 `minItems: 1`、item `minLength: 1`）。顶层 `standards`：`additionalProperties: standardDef`、`propertyNames: termName`；`standardDef` 为 `additionalProperties: false`、`required: [displayName, description, definition]`，可选 `labels`
6. 个体定义 `individualDef`：`additionalProperties: false`，`required: [type]`；`type` 为单值 `refString`；可选 `displayName` / `description` / `aliases` / `labels` / `properties`（取值 map，结构层只查 object）。顶层 `individuals`：`additionalProperties: individualDef`、`propertyNames: termName`。语义规则 R59（`type` 引用已声明类）与 R60（`properties` 键与值合规；v1 只校验标量子集）
7. 关系 `relationshipDef`：`additionalProperties: false`，`required: [from, to]`，允许 `from`/`to`/`cardinality`/`displayName`/`description`/`labels`/`properties`（共 7 个字段）。`from` / `to` 均为单值 refString——不接受数组，`pairs` 键会被 `additionalProperties` 判为未知属性
8. 属性约束 `propertyConstraint`：`additionalProperties: false`，包含数据约束 + 关系特性 + 基数
9. 所有术语名（类名、属性名、函数名、指标名、评判标准名、个体名）必须匹配 `^[A-Za-z_][A-Za-z0-9_-]*$`
10. 数据类型必须为 10 种枚举值之一
11. 基数必须为 4 种枚举值之一

> 详细的 Schema 校验规则见 `references/aol-schema-rules.md`。

---

## 16. 本体构建步骤

按以下顺序构建一个完整的 AOL 本体：

1. **定义本体名称和版本**
   ```yaml
   ontology: qxzg.example
   version: 1.0.0
   ```

2. **声明导入**（如需复用其他模块）
   ```yaml
   imports:
     - qxzg.core
     - { module: qxzg.hr, alias: hr }
   ```

3. **定义类**
   ```yaml
   classes:
     Person:
       description: 自然人
       properties:
         name: { type: string, required: true }
   ```

4. **声明全局关系**（from/to/cardinality）
   ```yaml
   relationships:
     worksFor:
       from: Person
       to: Organization
       cardinality: many-to-one
   ```

5. **在类中添加数据属性**
   ```yaml
   classes:
     Person:
       properties:
         age: { type: integer, min: 0 }
         email: { type: string, required: true }
   ```

6. **添加函数定义**
   ```yaml
   functions:
     get_count:
       displayName: 获取数量
       description: 获取数量
       definition: |
         # 获取数量
         get_count() -> integer
   ```

7. **定义顶层指标**（可选）：`facts` 写事实类，`dimensions` 写封闭的可切分列表，`timeDimensions` 写 date/datetime 时间维度
   ```yaml
   metrics:
     salesQuantity:
       displayName: 销量
       description: 已支付订单明细的商品件数
       facts: [OrderItem]
       dimensions: [Product, Region]
       timeDimensions: [Order.orderDate]
       guidance: |
         # 销量
         按已支付明细汇总件数。
   ```

8. **定义顶层评判标准**（可选）：`displayName` / `description` / `definition` 三必填，`definition` 为多行 Markdown 评判规则（见 §10）
   ```yaml
   standards:
     healthLine:
       displayName: 毛利健康线
       description: 毛利率是否达到健康水平
       definition: |
         - 毛利率 ≥ 30% → 健康
         - 毛利率 < 30% → 关注
   ```

9. **定义命名个体**（可选）：`type` 写所属类，`properties` 写该类数据属性的取值；个体名不得与类 / 关系 / 指标 / 标准重名
   ```yaml
   individuals:
     Approved:
       type: OrderStatus
       displayName: 已审批
       properties:
         code: APPROVED
   ```

10. **校验**：使用 `references/aol.schema.json` 进行结构校验

---

## 17. 完整示例

以下示例覆盖 P1 所有核心特性：平铺类、全局关系、类内数据属性、函数定义。

```yaml
ontology: qxzg.example
version: 1.0.0
displayName: 示例本体
description: |
  示例本体，展示 AOL P1 核心特性：
  平铺类、关系、数据属性、函数定义。

classes:
  Person:
    displayName: 个人
    properties:
      name: { type: string, required: true }       # 局部数据属性（未全局声明）
      age: { type: integer, min: 0, max: 150 }
      email: { type: string, pattern: '^[^@]+@[^@]+$', required: true }
      nicknames: { type: array, items: { type: string }, unique: true }  # 局部数据属性

  Organization:
    displayName: 组织
    properties:
      name: { type: string, required: true }
    functions:
      get_employee_count:
        displayName: 获取员工数量
        description: 返回组织当前在职员工总数
        definition: |
          # 获取员工总数
          get_employee_count() -> integer

relationships:
  worksFor:
    from: Person
    to: Organization
    cardinality: many-to-one
    displayName: 雇佣关系
    description: Person 与雇佣其的 Organization 之间的关系。
  # 一个关系名只对应一对单值 (from, to)；多组合按语义拆成多个关系
  manages:
    from: Person
    to: Person
    cardinality: many-to-one
    description: 管理者→下属（Person 管理其他 Person）。
  governs:
    from: Person
    to: Organization
    cardinality: one-to-one
    description: 管理者→组织（Person 管理某个 Organization）。
```

> 更多复杂示例见 `references/production-line.aol.yaml`（汽车白车身产线本体，12 个类、多层级包含关系、大量函数定义）。

---

## 18. 常见错误与最佳实践

### ❌ 常见错误

1. **添加额外顶层字段**：如 `actions`、`rules`（P2 特性，P1 不支持）→ 结构校验失败
2. **放宽已声明约束**：如全局关系约束 `min: 0` 但类内写 `min: -1` → 违反收紧原则
3. **类内使用 `from`/`to`**：这两个字段仅在全局 `relationships` 中有效
4. **`from`/`to` 写成数组或多组合**：`from`/`to` 是单值字符串；多个 (源类, 目标类) 组合请按语义拆成多个关系
5. **在类 `properties` 写关系**：关系只写在 `relationships`，`type` 必须是数据类型关键字
6. **属性名不规范**：如用下划线 `works_for` 而非小驼峰 `worksFor`

### ✅ 最佳实践

1. **关系一律写在 `relationships`**：类 `properties` 只声明数据属性
2. **单方向声明**：一个业务关系只声明一个方向（如 `worksFor`），不声明逆关系——datasource binding 一个 FK 只能绑定一个方向，逆关系会成为孤儿；反向查询由查询层遍历提供，无需第二个关系名
3. **概念类用 `instantiable: false`**：只查不物化，仍可绑定直查
4. **提供 `description`**：用 `description` 提供充分的语义说明，可短至一行提示，可长至多行正式文档
5. **数据属性基数**：用 `required` / `minCount` / `maxCount`，不要在类内写 `cardinality`
6. **善用 `cardinality`**：明确关系的基数约束，提高本体精确度
7. **一个关系名一对端点**：同一关系在不同 (from, to) 组合下语义或基数不同时，按语义拆成多个关系（如 `hasStationPaypoint` / `hasAssetPaypoint`），不用 `pairs`
8. **函数定义完整**：`functions.<name>` 必须同时提供 `displayName`（非空显示名）、`description`（简要描述）、`definition`（Markdown 纯文本：调用类型 / 接口签名 / 调用说明 / 约束）
9. **指标与评判标准定义完整**：顶层 `metrics.<name>` 必须提供 `displayName` / `description` / `guidance` / `facts`；指标名不得与类名 / 关系名 / 标准名 / 个体名相同（R10 五方唯一）；引用必须存在（R53–R55、R58）；顶层 `standards.<name>` 必须提供 `displayName` / `description` / `definition`
10. **命名个体**：顶层 `individuals.<name>` 必须提供单值 `type`；`properties` 写取值而非约束；同名不得既是类又是个体；`required` 属性必须有值（R59 / R60）
11. **提供 `displayName`**：为类、关系和命名个体提供简短中文显示名（如 `采购订单`），UI/智能体呈现更友好；缺省会回退用术语名
