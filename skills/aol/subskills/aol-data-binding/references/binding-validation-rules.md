# AOL 数据绑定 — 校验规则速查

26 条有效绑定规则（ID 保留 1–37；B3、B5、B24、B25 已删除，B26 随数据绑定 v0.7.0 删除，编号均不复用；B35 为运行期告警，不计入静态校验）。本体侧另有 23 条 `R` 规则，合计 49 条。级别说明：

- **Error**：阻塞绑定加载，工具链必须拒绝该文件
- **Warning**：不阻塞，但应输出告警

权威来源：`tools/aol-validator/README.md`；用 `aol-validate <file>` 实际执行。

| # | 规则 | 级别 | 速查位置 / 备注 |
|---|------|:----:|------|
| 1 | `boundOntology` 必须指向存在的本体文件 | Error | 顶层字段，且值要与该本体 `.aol.yaml` 里 `ontology` 一致 |
| 2 | `classBindings` 中的类名必须在目标本体中存在 | Error | `classBindings` 的每个 key |
| 3 | （已移除）原 abstract 类禁入 `classBindings` | — | B3 已删除，ID 不复用 |
| 4 | `mappings` 的 key 不在目标类中定义 | Error | `classBindings.<C>.mappings` 的键 |
| 5 | （已移除）原 mappings 不得映射关系属性（`type: <ClassName>`） | — | B5 已删除，ID 不复用 |
| 6 | `source` 路径各段在 `datasources` 中必须存在 | Error | `classBindings.<C>.source`，形如 `<ds>.(tables\|views\|queries).<name>` |
| 7 | `mappings` 中 required 属性未映射（实例化该字段为 null） | Warning | 对照本体里 `required: true` 的属性 |
| 8 | AOL 属性 `type` 与 `columns.<col>.type` 不兼容 | Warning | 仅当 `columns` 填写时校验 |
| 9 | 实际 DB 列类型与 `columns.<col>.type` 声明不一致 | Warning | 运行时与 DB metadata 对照；静态校验器未实现 |
| 10 | `keys.primary` 无法确定（类级 → 资源级 → DB metadata 三层回退均无效） | Error | `classBindings.<C>.keys.primary` / 资源级 / DB 自动发现 |
| 11 | `relationshipBindings` 的 key 不在本体 `relationships` 中 | Error | `relationshipBindings` 的每个 key |
| 12 | `source.class` 与本体关系的 `from` 不匹配 | Error | 自包含，不读 `classBindings` |
| 13 | `target.class` 与本体关系的 `to` 不匹配 | Error | 同上 |
| 14 | `source.datasource` / `target.datasource` / `bridge.datasource` 路径在 `datasources` 中不存在 | Error | 三段路径各段都要存在 |
| 15 | `source.keys` 或 `target.keys` 为空 | Error | ≥1 |
| 16 | 无 `bridge` 且无 `fromValueMap` 时 `source.joinOn` 缺失或为空 | Error | FK 模式必填；有 `fromValueMap` 时豁免（此时 `target.joinOn` 必填）。静态校验器未单列编号，由结构层强制 |
| 17 | `source.joinOn` 与 `target.joinOn` 长度不一致 | Error | 按位置一一对应 |
| 18 | `bridge` 存在时 `source.joinOn` 也出现 | Error | M2M 与 FK 互斥（由结构层强制） |
| 19 | `bridge.sourceJoinOn` 与 `source.keys` 长度不一致 | Error | 按位置对应 |
| 20 | `bridge.targetJoinOn` 与 `target.keys` 长度不一致 | Error | 按位置对应 |
| 21 | `bridge.sourceJoinOn` 或 `bridge.targetJoinOn` 为空 | Error | ≥1（由结构层强制） |
| 22 | `joinOn` / `sourceJoinOn` / `targetJoinOn`（及 `keys`）中声明的列在对应数据资源中不存在 | Warning / **Error** | 仅当资源声明了 `columns` 时可校验。**queries 资源升为 Error**：命名查询被原样内联为子查询，`columns` 即其投影，joinOn/keys 列缺失会使实例化 JOIN 直接失败；tables/views 的 `columns` 是可选元数据，维持 Warning |
| 23 | 实例化时数据违反本体基数约束 | Warning | 运行时行为，非绑定文件静态检查 |
| 24 | （已移除）绑定结构须与本体关系模式一致（pairs ↔ source/target） | — | B24 已删除，ID 不复用 |
| 25 | （已移除）pairs 绑定组合须精确匹配本体且条目互异 | — | B25 已删除，ID 不复用 |
| 26 | （已移除）`relationshipBindings` 端点类必须可物化 | — | B26 随数据绑定 v0.7.0 删除：`instantiable: false` 的概念类端点**合法**，边不物化、保留 JOIN 语义。编号不复用 |
| 27 | `boundOntologyVersion` 与 `boundOntology` 指向本体的实际 `version` 不一致 | Error | 绑定钉定到具体本体版本；版本号写错会静默绑到错误的 TBox。修复：把 `boundOntologyVersion` 改成目标本体 `version` 字段的实际值 |

### 边属性 `props`（B28–B33）

关系可携带边属性（`relationships.<rel>.properties`），绑定侧写 `relationshipBindings.<rel>.props`。

| # | 规则 | 级别 | 速查位置 / 备注 |
|---|------|:----:|------|
| 28 | `props.datasource` 路径在 `datasources` 中不存在 | Error | `relationshipBindings.<rel>.props.datasource` |
| 29 | `props.mappings` 的 key 不是该关系已声明的边属性 | Error | 对照本体 `relationships.<rel>.properties` |
| 30 | `props.mappings` 的列未在资源中声明 / 投影 | Error / Warning | `queries` 资源 = Error（`columns` 即投影）；`tables`/`views` = Warning |
| 31 | 本体声明 `required: true` 的边属性未出现在 `props.mappings` 中 | Warning | 不阻断，但应提示 |
| 32 | 边属性 `type` 与列声明 `type` 不兼容 | Warning | 仅当写 `columns` 类型时可校验 |
| 33 | `props.datasource` 不等于该关系绑定的拓扑资源之一 | Error | 必须等于 `bridge` / `source` / `target` 的 datasource（同拓扑，零额外 JOIN） |
| 34 | `toValueMap` / `fromValueMap` 的值须为对应端点类的已声明个体 | Error | 映射键值均为非空字符串；静态个体存在性由本规则承担 |
| 35 | 值映射运行期未命中（源列值不在映射中） | Warning | **运行期告警，非静态校验**；该行不建边。静态检查归属 B34 / B36 |
| 36 | 值映射端点 `keys` 须为单列且等于对端 `joinOn`；不得声明 `joinOn`；每条绑定至多一个值映射端点 | Error | target 值映射：`target.keys == source.joinOn`；source 值映射：`source.keys == target.joinOn` |
| 37 | 个体所属类为复合主键（`keys.primary` 长度 > 1）时不可物化 | Error | 仅单主键类支持命名个体物化 |

**B31 的边界**：B31 只在「本体声明 `required: true` 边属性、绑定未写 `props` 或未映射该属性」时报 **Warning**，不报 Error。不要把它升级成阻断。

**独立边实体表**：需要一个额外 JOIN 才能取到边属性的形态暂不支持，这类边属性列为未绑定项。

## 结构层（JSON Schema 强制）补充

除上述编号规则外，以下由 `aol.binding.schema.json` 直接强制（结构校验即 Error）：

- 顶层 `additionalProperties: false`——只允许 `binding` / `boundOntology` / `boundOntologyVersion` / `description` / `datasources` / `classBindings` / `relationshipBindings` 7 个字段
- 必填：`binding`、`boundOntology`、`boundOntologyVersion`、`datasources`（≥1）、`classBindings`（≥1）
- `datasources.<D>.type` 常量 `rdbms`
- `connection` 必填，为 **ontology-platform 登记的数据源 `name`**（与 `aol-db connections` 一致；字母或数字开头，只允许字母、数字、下划线、连字符；不含点、空白或凭证）
- `classBindings.<C>` 必填 `source` + `mappings`（`mappings` ≥1）
- `source` / `datasource` 路径正则：`^[A-Za-z_][A-Za-z0-9_-]*\.(tables|views|queries)\.[A-Za-z_][A-Za-z0-9_-]*$`
- `sourceTargetDef` 必填 `class` + `datasource` + `keys`
- `bridge` 必填 `datasource` + `sourceJoinOn` + `targetJoinOn`
- `props` 必填 `datasource` + `mappings`；`mappings` 的值必须是列名字符串，不允许 null
- 关系绑定互斥：有 `bridge` → `source.joinOn` 禁止；无 `bridge` 且无 `fromValueMap` → `source.joinOn` 必填；有 `fromValueMap` → `target.joinOn` 必填；值映射端点自身写 `joinOn` 由 B36（语义层）拒绝，schema 不拦
- 命名正则：`binding` / `boundOntology` `^[A-Za-z_][A-Za-z0-9_.-]*$`；数据源名 `^[A-Za-z_][A-Za-z0-9_-]*$`
