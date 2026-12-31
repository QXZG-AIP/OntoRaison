---
name: aol-data-binding
description: Generate, review, or fix AOL RDBMS data bindings (.aol.binding.yaml / .aol.binding.json) that map an ontology onto datasources. Use when asked to 给本体构建数据源映射, write a PostgreSQL binding for this AOL ontology, check whether a binding is valid, or fix a mapping error.
version: 1.1.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# AOL 数据绑定（Data Binding）——生成 / 审查 / 修复指南

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> 对齐规范：`ontology-specification` 仓库 `spec/data-binding.md` v0.5.0（仅 RDBMS）
> 校验 Schema：`references/aol.binding.schema.json`（JSON Schema 2020-12）
> 配套示例：`references/erp.aol.yaml`（本体）+ `references/erp.pg.aol.binding.yaml`（绑定）
> 服务端文档：用户要求保存、读取或修改 ontology-platform 中的绑定时，加载 `references/binding-storage.md`，使用 `ontology-platform bindings`；仅本地文件交付不默认上传。
> 执行输入：需要将已保存本体与绑定固定为一次执行输入时，加载 `references/execution-snapshot.md`，准备、确认并复核具体快照；服务端更新不自动替换已确认文件。
> 错误码速查：`references/binding-validation-rules.md`（49 条规则：23 条本体规则 `R` + 26 条绑定规则 `B`；B3/B5/B24/B25 已删除，B26 随数据绑定 v0.7.0 删除，编号均不复用）
> 可填充骨架：`templates/standard.yaml`
> 图存储规范：spec/binding-meta-ontology.md（9 元类 / 18 元关系）与设计文档 2026-10-19 / 2026-10-20
> 职责边界：本技能维护**具体的绑定映射、配对校验与修复规范**（`datasources` / `classBindings` / `relationshipBindings` / `props` / 值映射及 `references/binding-validation-rules.md` 的 B-rule 速查与修复表）；`aol-creator` 的 `../aol-creator/references/binding.md` 只编排 Stage 5 流程，不另立一套映射或修复规则。

---

## 0. 什么时候用、什么时候别用

**用本技能**：任务核心是 **`.aol.binding.yaml` / `.aol.binding.json`** 文件本身——
- **生成**：给一份 AOL 本体（`.aol.yaml`）和数据库 schema（表结构 / SQL DDL / 列清单），产出一份完整、可通过 schema 校验的绑定文件
- **审查**：检查已有绑定文件是否符合 `spec/data-binding.md`（结构 + 语义 + 命名），列出 error / warning
- **修复**：根据校验报错、本体变更或 DB schema 变更，把绑定改回合法（映射键修正、source 路径重建、keys 补齐等）

**别用本技能**：
- 定义 **类 / 关系 / 方法** 本身 → 走 `agent-ontology-language`（P1 核心）
- API、文件、NoSQL 等 **非 RDBMS** 数据源（数据绑定规范明确排除，仅预留 `type` 枚举）
- **写入 / 更新** 数据库 → [aol-use](../aol-use/SKILL.md)，按业务操作或已核对的表列执行
- 实例数据（ABox）的序列化——AOL 自 v0.3 起为纯 TBox，实例层不在范围

---

## 1. 绑定文件是什么

一份本体（TBox）可以有零到多份绑定文件，分别对应不同 DB 环境或引擎。绑定文件与本体文件**分离**，靠 `boundOntology` 字段声明对应关系：

```
erp/
├── qxzg.erp.aol.yaml                  # 本体（类/关系，schema-only）
├── qxzg.erp.pg.aol.binding.yaml       # PostgreSQL 绑定
└── qxzg.erp.mysql.aol.binding.yaml    # MySQL 绑定
```

绑定文件顶层**有且只有** 7 个字段（`additionalProperties: false`）：

| 字段 | 必填 | 说明 |
|---|---|---|
| `binding` | ✅ | 绑定标识，建议 `<ontology>.<env>`。正则 `^[A-Za-z_][A-Za-z0-9_.-]*$` |
| `boundOntology` | ✅ | 目标本体 `.aol.yaml` 中的 `ontology` 值（模块名） |
| `boundOntologyVersion` | ✅ | 目标本体的 version 值 |
| `description` | ❌ | 绑定描述（不参与自动化处理） |
| `datasources` | ✅ | 数据源定义 map，≥1 个 |
| `classBindings` | ✅ | 类绑定 map，≥1 个 |
| `relationshipBindings` | ❌ | 关系绑定 map（见 §5） |

**命名规则**：`binding`/模块名允许点；数据源名 **不允许点**（`^[A-Za-z_][A-Za-z0-9_-]*$`）；列名任意。

---

## 2. 三段式结构：datasources → classBindings → relationshipBindings

生成一份绑定文件，**始终按这个顺序**：

### Step 1 — `datasources`：声明数据库有什么

```yaml
datasources:
  erp:                                  # 数据源名（不含点）
    type: rdbms                         # v0.3 唯一合法值
    description: ERP 核心数据库
    connection: erp_prod                # ontology-platform 登记的数据源 name（见 `aol-db connections`）
    tables:                             # 可选；三类资源可并存
      purchase_orders:
        keys: { primary: [billno] }     # 可选，省略则从 DB metadata 发现
        columns:                        # 可选；填写则启用类型校验
          billno: { type: string, description: 订单编号 }
    views: { ... }                      # 结构同 tables，语义只读
    queries:                            # 必须显式给 sql
      supplier_order_summary:
        sql: |
          SELECT s.supplier_code, COUNT(po.billno) AS order_count ...
        keys: { primary: [supplier_code] }
        columns: { ... }
```

**关键点**：
- **连接凭证绝不写进绑定文件**。`connection` 只是逻辑连接名。
- `tables`/`views`/`queries` **都可选**；极简数据源只写 `type` + `connection`。
- `queries` 必须给 `sql`，支持 `${LAST_SYNC_TIME}` 与 `${ENV_VAR}` 变量替换。

### Step 2 — `classBindings`：把类映射到数据源

```yaml
classBindings:
  PurchaseOrder:
    source: erp.tables.purchase_orders  # 点分路径 <ds>.<type>.<name>
    keys:                               # 可选，三层回退：类级 → 资源级 → DB metadata
      primary: [billno]                 #   列名（DB 侧）
      display: billno                   #   属性名（AOL 侧）
      incremental: updated_at           #   列名（DB 侧），增量同步用
    mappings:                           # 必填，≥1 对；键=AOL 属性名，值=DB 列名
      billno: billno
      orgName: org_name                 # camelCase → snake_case
      updatedAt: updated_at
      # tags 未映射 → 实例化时为 null（非 required 则无 warning）
```

> **区分**：绑定 `keys.display`（数据侧展示列名）≠ 本体 `displayName`（概念展示名）。二者互不影响：`keys.display` 决定实例化后某实例展示哪个属性；`displayName` 是 TBox 层面的术语显示名。

**`mappings` 四条铁律**（这是最容易出错的地方）：
1. **只映射数据属性**：key 必须是目标类 `properties` 中已声明的数据属性（`type` 为 datatype 关键字）。
2. **显式映射，无自动 fallback**：没写进 `mappings` 的属性不会自动补同名列。
3. **未映射属性为 null**：若该属性 `required: true`，产生 **Warning（规则 7）**。
4. **key 必须在类中存在**：映射不存在的属性名是 **Error（规则 4）**。值可为 `~`（显式排除）。

**每个类独立绑定**——两个类即使共用一张表，也各自写 `source`/`mappings`，不会从另一个类抄属性映射。

### Step 3 — `relationshipBindings`：把关系映射到外键/中间表

`relationshipBindings` 自包含（不引用 `classBindings`），key 必须是本体 `relationships` 里声明的关系名。

**四种 FK 模式**（选一种）：

| 模式 | 特征 | 写法要点 |
|---|---|---|
| **简单 FK** | 源表一列 → 目标主键 | `source.joinOn: [fk_col]`，`target.joinOn` 省略（默认 = `target.keys`） |
| **组合 FK** | 多列外键 | `joinOn`/`keys` 都写成数组，按位置一一对应 |
| **自引用** | `source.class == target.class`，同一表 | 例：`reportsTo` `joinOn: [manager_id]` → `keys: [employee_id]` |
| **M2M bridge** | 中间表 | 用 `bridge` 字段；`source.joinOn` 必须 **不出现** |

```yaml
relationshipBindings:
  suppliedBy:                       # 本体里 from: PurchaseOrder, to: Supplier
    source:
      class: PurchaseOrder          # 必须匹配关系的 from
      datasource: erp.tables.purchase_orders
      keys: [billno]
      joinOn: [supplier_code]       # 无 bridge 时必填
    target:
      class: Supplier               # 必须匹配关系的 to
      datasource: erp.tables.suppliers
      keys: [supplier_code]         # target.joinOn 省略 = keys
```

M2M 写法：

```yaml
  worksOn:
    bridge:
      datasource: erp.tables.employee_projects
      sourceJoinOn: [employee_id]   # 长度必须 = source.keys
      targetJoinOn: [project_id]    # 长度必须 = target.keys
    source: { class: Employee, datasource: erp.tables.employees, keys: [id] }
    target: { class: Project,  datasource: erp.tables.projects,  keys: [id] }
```

> **`pairs` 语法已移除**：AOL v0.3 中一个关系名只有一对单值 `from`/`to`，故 `relationshipBindings.<rel>` 只接受 `{ source, target, bridge?, props? }`。写 `pairs:` 键是结构错误（schema 报未知属性），无需再镜像本体多组合。

### Step 3.1 — 边属性 `props`：把关系自身的属性映射到列

本体关系可以带边属性（`relationships.<rel>.properties`，如入职日期、角色）。绑定侧写 `relationshipBindings.<rel>.props`：

```yaml
relationshipBindings:
  employedBy:                       # 本体里 from: Employee, to: Company
    source: { class: Employee, datasource: erp.tables.employees, keys: [id], joinOn: [company_id] }
    target: { class: Company,  datasource: erp.tables.companies, keys: [id] }
    props:                          # 可选；边属性名 → 列名
      datasource: erp.tables.employees
      mappings:
        startDate: hired_on
        role: job_role
```

规则要点（B28–B33）：

| 规则 | 级别 | 要求 |
|---|---|---|
| B28 | error | `props.datasource` 路径必须能在 `datasources` 中解析 |
| B29 | error | `props.mappings` 的每个 key 必须是本体里该关系已声明的边属性 |
| B30 | error / warning | 映射列应在该资源的 `columns` 中声明（`queries` 资源 = error，`tables`/`views` = warning） |
| B31 | warning | 本体声明 `required: true` 的边属性未出现在 `props.mappings` 中 |
| B32 | warning | 边属性 `type` 与列声明 `type` 不兼容 |
| B33 | error | `props.datasource` 必须等于该关系绑定的 `bridge` / `source` / `target` 三者之一（同拓扑资源，零额外 JOIN） |

**边界**：`props` 只能指向这条关系绑定已有的同拓扑资源；独立边实体表（需要一个额外 JOIN 才能取到边属性）暂不支持，这类边属性应列为未绑定项，不要硬塞进 `props`。

**概念类端点合法**：`instantiable: false` 的概念类可以作为关系绑定端点，边不物化、绑定保留完整 JOIN 语义。B26（端点类必须可物化）已随数据绑定 v0.7.0 删除——不要为含概念类端点的关系报「不可物化」错误。

### Step 3.2 — 值映射：把业务列值解析到命名个体

业务表里的状态码等原始值，经关系绑定值映射连到本体声明的命名个体（见 `agent-ontology-language` §11）。

- **方向**：`toValueMap` 只写在 **target** 端（source 列值 → target 个体名）；`fromValueMap` 只写在 **source** 端（target 列值 → source 个体名）。一条关系绑定至多一个值映射端点（B36）。
- **值**：映射值须为对应端点类的已声明个体（B34）。键值均为非空字符串。
- **结构**：值映射端点的 `datasource` / `keys` 仍必填。`keys` 是对端资源中**被映射的源列**，不是个体身份；v1 须为单列且等于对端 `joinOn`。值映射端点自身不得声明 `joinOn`（B36）。`datasource` 仅作结构占位。
- **不做目标侧 JOIN**：值映射端点不按个体表 JOIN。个体 ABox 身份恒由保留键 `name` 承载。
- **B35**：源列值不在映射表中时，该行不建边，运行期 warning；**不是静态校验规则**。静态个体存在性由 B34 承担。
- **B37**：个体所属类为复合主键（`keys.primary` 长度 > 1）时不可物化。
- 有 `bridge` 的 M2M 绑定不得声明值映射。值映射端点与 `props` 同时出现时，实例化运行期失败（不物化该边）。

```yaml
relationshipBindings:
  hasStatus:
    source:
      class: PurchaseOrder
      datasource: erp.tables.purchase_orders
      keys: [billno]
      joinOn: [status]
    target:
      class: OrderStatus
      datasource: erp.tables.purchase_orders   # 结构占位
      keys: [status]                           # 被映射的源列，等于 source.joinOn
      toValueMap:
        pending: Pending
        approved: Approved
        closed: Closed
```

| 规则 | 级别 | 要求 |
|---|---|---|
| B34 | error | `toValueMap` / `fromValueMap` 的值须为对应端点类的已声明个体 |
| B35 | warning | 值映射运行期未命中；非静态校验 |
| B36 | error | 值映射端点 `keys` 单列且等于对端 `joinOn`；不得声明 `joinOn`；每条绑定至多一个值映射端点 |
| B37 | error | 个体所属类为复合主键时不可物化 |

---

## 3. 生成一份绑定文件：操作流程

接到「给本体 xxx 构建数据源映射」这类请求时：

1. **读本体**：找到目标 `.aol.yaml`，列出所有 `classes`（每个属性的 `type`/`required`、`instantiable`）和 `relationships`（`cardinality`）。
2. **摸清数据库**：经数据库探查工具探查数据源有哪些表/视图/查询、每张表的主键与列名及类型。若用户给了 DDL 或 ER 描述，直接采用；不确定的列名**问，别猜**。
3. **决定绑定范围**：哪些类要实例化？`instantiable: false` 概念类可绑定但只查不物化。哪些类用 `tables`、哪些用 `views`/`queries`？
4. **写 `datasources`**：每个数据源一个条目，`connection` **只写 ontology-platform 登记的数据源 `name`**（与 `aol-db connections` 输出一致）；连接串与凭证只存在平台侧，不写进绑定。
5. **写 `classBindings`**：每个要实例化的类一条。`source` 点分路径必须真实存在；`mappings` 只挑数据属性，camelCase 属性 → snake_case 列时显式写出。
6. **写 `relationshipBindings`**：每条要实例化的关系一条：`source`/`target` 按四种 FK 模式之一写；注意 `bridge` 与 `source.joinOn` 互斥。业务列值指向命名个体时写 `toValueMap` / `fromValueMap`（见 Step 3.2）。
7. **自检 + 校验**：跑一遍 §4 的审查清单，然后给用户提供校验命令（见 §6）。

**命名默认约定**：
- `binding` = `<boundOntology>.<env>`，如 `qxzg.erp.pg`
- 文件名 = `<ontology>.<env>.aol.binding.yaml`，与本体同目录
- 数据源名用业务域名（如 `erp`、`hr`），不要带点

**服务端保存与已有绑定修改**：按 `references/binding-storage.md` 读取父本体及 binding 全文，确认修改并校验后，使用本体及 binding 各自的 revision 保存带说明的新版本并读回核对。此流程也适用于独立发起的 binding 任务，不要求重走本体创建；不因生成或校验通过自动发布、实例化。

---

## 4. 审查一份绑定文件：检查清单

对照 `references/binding-validation-rules.md` 逐条核对。优先级：

**结构（schema 层，Error）**


- [ ] 顶层只有 7 个字段，无多余
- [ ] `binding`/`boundOntology` 匹配命名正则；数据源名不含点
- [ ] `datasources`/`classBindings` 非空；`connection` 为 ontology-platform 数据源 `name`（可在 `aol-db connections` 中核对）
- [ ] 关系边属性都写进了对应关系的 `props`，且 `props.datasource` 等于该关系绑定的 bridge/source/target 之一（B28–B33）
- [ ] `source` / `datasource` 路径形如 `<ds>.(tables|views|queries).<name>` 且各段存在
- [ ] `classBindings` 每条都有 `source` + `mappings`，`mappings` 非空
- [ ] `relationshipBindings` 无 `bridge` 且无 `fromValueMap` 时 `source.joinOn` 必填；有 `fromValueMap` 时 `target.joinOn` 必填；有 `bridge` 时 `source.joinOn` 不得出现
- [ ] 值映射：`toValueMap` 只在 target、`fromValueMap` 只在 source；映射值是端点类已声明个体（B34）；`keys` 单列且等于对端 `joinOn`；值映射端点无 `joinOn`；每条绑定至多一个值映射端点（B36）；个体类非复合主键（B37）。B35 是运行期未命中 warning，静态审查不把它当文件错误
- [ ] `joinOn`/`sourceJoinOn`/`targetJoinOn` 长度对应

**语义（本体对照层）**


- [ ] `boundOntology` 指向的本体文件存在且 `ontology` 值一致（规则 1）
- [ ] `boundOntologyVersion` 与目标本体的 `version` 一致（B27）
- [ ] `classBindings` 的 key 都在本体 `classes` 中（规则 2）；规则 3 已移除
- [ ] `mappings` 的 key 都在目标类中（规则 4），且都是**数据属性**而非关系属性（规则 5）
- [ ] `required: true` 的属性是否都已映射？未映射 → Warning（规则 7）
- [ ] `keys.primary` 三层回退能否确定？不能 → Error（规则 10）
- [ ] `relationshipBindings` 的 key 在本体 `relationships` 中（规则 11）
- [ ] `source.class` == 关系 `from`、`target.class` == 关系 `to`（规则 12/13）

**类型（Warning 级；queries 端点例外升 Error）**


- [ ] AOL 属性 `type` 与 `columns.<col>.type` 兼容（规则 8）；不兼容只 Warning，不阻塞
- [ ] `joinOn`/`sourceJoinOn`/`targetJoinOn` 引用的列在对应资源中声明了（规则 22）。**若端点资源是 `queries`（命名查询），joinOn 与 `keys` 列必须都在该查询的 `SELECT` 投影（即 `columns` 声明）中——缺失是 Error**，因为命名查询被内联为子查询，只有投影列对外层 JOIN 可见（`target.joinOn` 省略时按 `target.keys` 检查）

**风格/可维护性**


- [ ] 有意义的 `description`（数据源、视图、查询、类绑定）
- [ ] camelCase 属性 → snake_case 列的映射清晰可读
- [ ] 该用 `views` 的只读场景没用 `tables`

输出审查结果时按 **Error → Warning → 建议** 排序，每条注明规则编号与位置（`classBindings.PurchaseOrder.mappings.orgName` 这类路径）。

---

## 5. 修复一份绑定文件：常见报错 → 改法

| 报错 / 现象 | 规则 | 修复思路 |
|---|---|---|
| `mappings` 里出现关系属性（`type: SomeClass`） | 5 | 从 `mappings` 删除；如需建立关系边，改用 `relationshipBindings` |
| `mappings` 的 key 在类中不存在 | 4 | 改成真实属性名；若是列名拼错，修正值一侧；若属性确实缺失，先在本体补属性（走 `agent-ontology-language`） |
| `source: erp.purchase_orders`（少一段） | 6/schema | 补成三段：`erp.tables.purchase_orders` |
| `boundOntology` 与本体 `ontology` 对不上 | 1 | 统一为 `.aol.yaml` 里的 `ontology` 值 |
| 两个类共用一张表却只绑了一个 | §6 | 每个要实例化的类各自写 `source` + `mappings` |
| `required` 属性未映射的 Warning | 7 | 要么补 `mappings`，要么确认该字段允许为 null 并保留 Warning |
| 有 `bridge` 却写了 `source.joinOn` | 18 | M2M 模式删掉 `source.joinOn`；FK 模式删掉 `bridge` |
| `joinOn` 数组长度不一致 | 17/19/20 | 按位置一一对应补齐 |
| 关系端点用命名查询（`queries.X`）却报 B22 Error：`Column(s) [...] ... not projected by resource ...` | 22 | 把 joinOn/keys 引用的列加进该查询的 `SELECT` 与 `columns`——即使不映射为 AOL 属性也要投影，否则实例化 JOIN 报 UNKNOWN_IDENTIFIER（如 `messages` 表连接工位要用 `stationid` 列，但查询忘了 SELECT 它） |
| `keys.primary` 无法确定 | 10 | 在类级或资源级补 `keys.primary` |
| `binding` 名含非法字符 | schema | `binding` 允许点，数据源名不允许点；列名任意 |

本体或 DB schema 变更后的同步修复：
- **本体加了 required 属性** → 检查所有 `classBindings`，要么映射要么接受 Warning
- **本体删了属性** → 同步从 `mappings` 删除（否则规则 4 Error）
- **本体改了关系 from/to** → 同步改 `relationshipBindings` 的 `source.class`/`target.class`
- **DB 列改名** → 只改 `mappings` 的值一侧，键（属性名）不动
- **表 → 视图** → 把 `source` 路径从 `.tables.` 改成 `.views.`，并在 `datasources.views` 下补定义

---

## 6. 校验方式

用本仓库的校验器，一次跑完结构层 + 语义层：

```bash
aol-validate <file>.aol.binding.yaml
```

在 OntoRaison 仓库内且尚未把命令装进 PATH 时，把 `aol-validate` 换成 `node "$ROOT/tools/aol-validator/dist/bin.js"`。不要用 `npx aol-validate`（npm 上没有这个包）。

绑定规则依赖本体，所以校验器会按文件名在**同目录与至多 3 层父目录**内定位本体。要确定性地指定配对，用库 API：

```bash
node -e "
import('@ontology/aol-validator').then(m => {
  const r = m.validatePair('<ontology>.aol.yaml', '<file>.aol.binding.yaml');
  console.log(r.formatText());
  process.exit(r.isValid ? 0 : 1);
});
"
```

退出码：`0` 无 error（warning 允许）、`1` 存在 error、`2` 参数或路径错误、`3` 校验器初始化失败。

`-o json` 给出机器可读结果（`rule_id` / `severity` / `location` / `context`），便于定位到行：

```bash
aol-validate <file>.aol.binding.yaml -o json
```

规则目录与逐条说明见 `references/binding-validation-rules.md`；校验器自身的完整规则表见 `tools/aol-validator/README.md`。

---

## 7. AOL ↔ SQL 类型速查

| AOL Type | PostgreSQL | MySQL | SQLite | MSSQL | Oracle |
|---|---|---|---|---|---|
| `string` | VARCHAR/TEXT | VARCHAR/TEXT | TEXT | NVARCHAR/NTEXT | VARCHAR2/CLOB |
| `integer` | INTEGER/BIGINT | INT/BIGINT | INTEGER | INT/BIGINT | NUMBER |
| `number` | DOUBLE/NUMERIC | DOUBLE/DECIMAL | REAL | FLOAT/DECIMAL | NUMBER |
| `boolean` | BOOLEAN | TINYINT(1) | INTEGER(0/1) | BIT | NUMBER(1) |
| `date` | DATE | DATE | TEXT(ISO) | DATE | DATE |
| `datetime` | TIMESTAMP | DATETIME | TEXT(ISO) | DATETIME2 | TIMESTAMP |
| `enum` | VARCHAR/ENUM | VARCHAR/ENUM | TEXT | NVARCHAR | VARCHAR2 |
| `array` | JSONB/ARRAY | JSON | TEXT | NVARCHAR(MAX) | CLOB(JSON) |
| `object` | JSONB | JSON | TEXT | NVARCHAR(MAX) | CLOB(JSON) |
| `uri` | VARCHAR/TEXT | VARCHAR/TEXT | TEXT | NVARCHAR | VARCHAR2 |

类型不兼容是 **Warning**（不阻塞），因为驱动/版本差异常见。

---

## 8. 常见错误与最佳实践

### ❌ 常见错误

1. **把凭证写进绑定文件** → `connection` 只写 **ontology-platform 数据源 `name`**；凭证与连接参数由平台管理，读取时打码
2. **`mappings` 里映射关系属性** → 关系属性走 `relationshipBindings`，不是 `mappings`
3. **假设同名属性自动映射** → 全部显式写出，`mappings` 之外的属性一律为 null
4. **`source` 路径少一段**（`erp.purchase_orders`）→ 必须三段 `<ds>.<type>.<name>`
5. **有 `bridge` 还写 `source.joinOn`** → 两者互斥
6. **两个类共用一张表只写了一个 classBinding** → 每个要实例化的类各自写 `source` + `mappings`
7. **数据源名带点**（`my.ds`）→ 数据源名不允许点，`binding`/模块名才允许
8. **命名查询端点忘了投影关系连接键** → 关系的 `source`/`target` 用 `queries.X` 时，`joinOn` 与 `keys` 列必须出现在该查询的 `SELECT` 和 `columns` 里（即使不映射为 AOL 属性）；漏了在实例化时 JOIN 直接失败（UNKNOWN_IDENTIFIER），validator 规则 22 会以 Error 抓住
9. **值映射写反方向或把个体名当 JOIN 键** → `toValueMap` 只在 target，`fromValueMap` 只在 source；值映射端点的 `keys` 是被映射的源列，个体身份键是 `name`

### ✅ 最佳实践

1. **一个环境一份绑定**：`qxzg.erp.pg` / `qxzg.erp.mysql` 分开，别混在一个文件里
2. **`binding` 命名 = `<ontology>.<env>`**：一眼看出绑的是哪个本体的哪个环境
3. **尽量填 `columns`**：启用类型校验，及早发现 schema 漂移
4. **写 `description`**：数据源、视图、查询、非常规类绑定都写清语义
5. **只读数据用 `views`/`queries`**：语义准确，为 P4+ 写入阶段留好区分
6. **增量同步补 `incremental`**：大表务必指定 `updated_at` 之类的列，避免全量拉取
7. **关系绑定与类绑定共用表没问题**：同一张表既实例化节点又建立边，是正常用法

---
