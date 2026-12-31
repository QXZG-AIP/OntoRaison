# 通用建模规则（§8.1–8.3、8.5、8.7–8.12）

> §8.4 见 `schema.md`，§8.6 见 `metrics.md`。绑定校验见 `aol-data-binding`，语法见 `agent-ontology-language`。

---

## 8. 建模规则

**内容边界**：换一份同结构数据后仍适用的业务定义才入本体。口径写 guidance，判断写 standards，稳定参考知识见 §8.12，持久映射归绑定。临时筛选、文件名、列映射随任务或独立配置，代码归脚本，结果归报告。交付前查类、属性、说明、个体及标准，禁止包装运行配置或依赖说明文本解析列名。

### 8.1 领域本体构建核心原则

> 浓缩自 `core-principles-for-constructing-the-domain-ontology-data-model.md`（16 条原则全文 + 实例化决策框架）。按原则名引用，不依赖源文档编号。多数原则已由本节约 8.2–8.8 与各 Stage 实现，只有「身份与生命周期」「时间维度」「实例化决策」需按下方新增指引主动应用。

| 原则 | 简要说明 |
|---|---|
| 领域边界 | 明确本体描述什么领域、不描述什么，控制领域范围 |
| 概念独立性 | 概念因领域语义而存在，不因数据库有表而存在 |
| 分类适度 | 分类为表达稳定语义、避免过度分类；AOL 无类继承，分类语义用普通关系或枚举表达（§8.8） |
| 类与实例分离 | 严格区分 Class 与 Instance 两个层次 |
| 关系优先 | 先识别核心关系、再补属性；关系是领域知识骨架 |
| Relationship 与 Data Property 区分 | 区分实体间关系（实体→实体）与数据属性（实体→数据值） |
| 语义明确 | 关系名称与方向语义清晰、无歧义，可被机器理解 |
| 属性 vs 实体 | 具独立语义的对象（国家/品牌/分类）建模为实体，不塞成字符串 |
| 复用标准本体 | Reuse before reinvent：优先复用/对齐成熟标准本体与通用词汇 |
| 开放世界 | 未声明不等于不存在（开放世界）；§8.4 的 NOT NULL→required 仅作机械起点，语义以业务复核为准 |
| 约束与逻辑一致性 | 描述「什么情况下合理」，用基数/domain/range 约束保证一致 |
| 业务规则与本体分离 | 不把业务逻辑塞进模型结构，规则独立分层表达 |
| 可扩展性 | 模型支持业务持续演进，用结构扩展而非写死逻辑 |
| 语义与技术解耦 | 领域本体、业务规则、数据实现三层分离，各司其职 |
| **身份与生命周期** | 核心实体考虑业务/系统/全局/外部 ID，处理跨系统身份映射 |
| **时间维度** | 关系与属性可能随时间变化，考虑 validFrom/validTo 等时态建模 |
| **实例化决策（instantiable）** | 类是否物化为实例按业务价值判定；海量交易/事件数据默认不直接全量物化，概念类标 `instantiable: false` 只查不物化 |

**新增指引**（现有规则未覆盖，建模时主动应用）：

- **身份与生命周期**：核心实体类确保含稳定唯一标识属性（`id`/`code`）；涉及多系统/多平台身份（如多来源 orderId）时考虑全局标识属性；缺失则标 `# TODO: 待确认唯一标识`。
- **时间维度**：领域涉及时态（价格/状态/汇率等随时间变化）时，提示是否建模时态属性（`validFrom`/`validTo` 等）或状态类，标 `# TODO` 交用户定夺。
- **实例化决策（instantiable）**：对每个类判定是否物化——需推理/跨域关联/知识沉淀且数量可控（客户、供应商、设备、组织架构、标准分类）→ 物化（默认）；纯过程性/瞬态/海量事件数据（订单明细、日志、传感器流）→ 概念类标 `instantiable: false`，保留绑定供直查；孤立标量 → 数据属性或枚举。存疑项标 `# TODO` 纳入「关键推断点」。`instantiable` 默认 true；`false` = 可绑定直查不物化（aol-instantiate 跳过）；概念类可作关系绑定端点，含概念类端点的边整条不物化（结果标 `query_only`），绑定保留完整 JOIN 语义；语法见 agent-ontology-language §4.4。

**方法论参照**：源文档另有「7 个问题」「15 步检查清单」作为骨架检查参照，四层本体架构供领域需要模块化拆分时参考——skill 默认单文件交付；类平铺无继承（§8.8），不强制引入。

### 8.2 中文 displayName 与 description

- 本体顶层 + 每个类 + 每个关系：写中文 `displayName`（术语名保持英文不变，displayName 只负责"给人看"）
- 每个属性：写一行中文 `description` 表达字段语义；属性**不加** `displayName`
- 中文名来源优先级：资料/DB 注释 → 用户对话中的中文术语 → agent 拟名（拟名标 `# TODO`）
- 关键类可加多行 `description` 传达正式语义；函数（functions）的详细说明写入 `definition`，指标（metrics）的计算口径写入 `guidance`、事实来源与可切维度声明为结构化字段 `facts` / `dimensions` / `timeDimensions`（不再只靠 guidance 散文承载），评判标准（standards，本体顶层，指标以 `judgedBy` 引用）的档位与阈值规则写入其 `definition`，各自的 `description` 保持简要（见 §8.5、`metrics.md` §8.6）；函数、指标与评判标准定义内的 `displayName` 均为必填且非空

### 8.3 命名归一化

表/列名若为简称缩写（`emp`、`dept_cd`、`purchase_ord`）**不直接采用**：

- 展开为自然可读英文名：类名 UpperCamelCase（`Employee`），属性名 lowerCamelCase（`departmentCode`），保留完整单词、语义自然
- 展开属推断性内容 → 标 `# TODO: 待确认`，纳入「关键推断点」
- 属性 `description` 注明原 DB 列名（如"对应数据库列 dept_cd"）、类 `description` 注明原表名，便于追溯核对
- 非英文字段名 → agent 拟英文可读名 + `# TODO`（AOL 术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$` 只允许 ASCII）；类 / 指标 / 命名个体的别名 `aliases`（§8.10）与五类术语的标签 `labels`（§8.11）不受此正则约束，可用中文

### 8.5 函数定义 functions（可选）

`functions` 声明类暴露给智能体的**调用接口（函数）定义**：入参与返回值不拆结构化 schema，调用签名与业务约束收敛为多行 Markdown 纯文本 `definition`（承载调用类型 / 接口签名 / 调用说明 / 约束），适配外部服务库提供的繁杂多变接口。带前置/后置条件的动作（STRIPS 风格）属于 P2 `actions`，不在当前范围。`methods` 与结构化 `input`/`output` 已随 AOL v0.4 废除，残留键由 JSON Schema 报结构错误。

标准交互建模仅当 Stage 4 用户确认需要时建模。每个函数必填 3 字段：`displayName`（非空，对齐类/关系命名规范）、`description`（简要描述）、`definition`（多行 Markdown 详细定义）；函数名（map 键）遵循术语名正则 `^[A-Za-z_][A-Za-z0-9_-]*$`。示例：

```yaml
functions:
  countOpenTickets:
    displayName: 统计未结工单
    description: 统计该服务级别下未结工单数量
    definition: |
      # 功能定义说明

      ## 调用类型

      直接调用客服工单服务的统计接口

      ## 调用接口

      count_open_tickets(service_level_id: string, urgent_only: boolean) -> integer

      ## 调用说明

      统计该服务级别下状态为 open 的工单数。

      ## 约束

      仅统计状态为 open 的工单；返回 0 表示无未结工单。
```

`functions` 在类内、`metrics` 在本体顶层（见 `metrics.md` §8.6），两者互不引用：metric 不写 `uses:`，function 不写 `computes:`。类内同名互斥规则 R52 已随 AOL v0.7 指标顶层化删除；指标名、标准名与个体名现与类名、关系名同一命名空间（R10 五方唯一）。

### 8.7 关系声明

- **一个关系一对端点（硬规则）**：`from`/`to` 均为单值 `refString`，不接受数组；一个关系名恰好对应一对 (来源类, 目标类)。数组端点与 `pairs` 键已随 AOL v0.3 删除，残留由 JSON Schema 报结构错误
- **全局声明（硬规则）**：关系（无论几个类使用）一律在 `relationships` 中全局声明；类 `properties` 不定义也不引用关系——就地关系已随 AOL v0.5 删除，`type` 写类名或省略 `type` 均由 JSON Schema 报结构错误
- **类属性只写数据属性**：类 `properties` 每项必填 `type` 且只能是数据类型关键字（十类之一）；数据属性的基数用 `minCount`/`maxCount` 表达，`cardinality` 只属于关系定义
- **边属性（可选）**：关系自身携带的附加数据（如雇佣关系的入职日期、角色）写在关系定义的 `properties` 下，结构同类属性约束——每项必填 `type`，可用 `description` / `required` / `minCount` 等；不填时关系是纯连接。先把附加数据当边属性，只有边具备独立身份/生命周期、需要再挂关系或属性较多时才升格为独立类，不要为一个标量属性造类。绑定经 `relationshipBindings.<rel>.props` 映射到同拓扑资源列（`binding.md` §7.3），独立边实体表暂不支持。
- `to` 应对值域有实际约束，不指向与关系语义无关的宽泛类
- **多组合按语义拆分**：同一语义边在不同 (from, to) 组合下基数或语义不同（如 `hasPaypoint` 在 `Line → Station` 一对多、`Station → Asset` 一对一）→ 按语义拆成多个关系（如 `hasStationPaypoint` / `hasAssetPaypoint`），各写各的 `cardinality`/`description`/`displayName`/`properties`；同一对类允许多条关系并存
- **单方向声明（硬规则）**：一个业务关系只声明一个方向，禁止为同一语义边声明第二个（逆）关系名，datasource binding 一个 FK 只能绑定一个方向，逆关系会成为孤儿；反向查询由查询层反向遍历提供（如 tbox `GET /classes/{class}/references`），不因能力问题反方向提问而新增关系。
- **方向选择**：优先贴合主能力问题的自然读法；DB 派生时默认外键方向（子表→父表），与能力问题读法冲突时标入「关键推断点」。对称关系（`friendOf`、`adjacentTo`）天然单方向，无需逆。
- 每个关系写中文 `displayName`（见 §8.2）

### 8.8 类分类与重构

AOL 类全部平铺：v0.3.0 起 `subclassOf`/`abstract` 已删除，残留键由 JSON Schema 报结构错误。分类语义用普通 `relationships` 表达（同一套单值 from/to，见 §8.7），稳定封闭、无独立属性/关系的区分用枚举属性（§8.9）。公共属性在每个类上显式写全——同名属性是两份独立约束，互不影响。Stage 4 重构请求（合并重复类、消除重复声明、拆分职责过重的类）通过合并/拆分类本身完成，不引入父类。

### 8.9 类 vs 属性值决策

业务数据实例不写进本体文件。需要表示具体业务实体时，通过带唯一标识属性（如 `id`、`code`）的类来表达。对某个区分（如"在职/离职"）：

- 对其他类/关系没有特殊约束或独立属性 → 建模为**枚举属性值**（`type: enum`）
- 有独立属性或参与不同关系 → 建模为**独立类**
- 需要稳定语义身份的参考知识（状态码、币种等），且业务值要映射到这些名字 → 建模为顶层**命名个体** `individuals`（见 §8.12 与 Stage 4 确认轮）；个体 `type` 指向该类，`properties` 写该类属性取值

### 8.10 术语别名 `aliases`

`aliases` 是类、指标与命名个体的**可选**术语别名列表（同义词 / 简称 / 行话，如「标准销量」也叫「标销」），对标 SKOS `skos:altLabel`，只服务检索命中与呈现层同义词提示。

- **可写位置**：仅类、指标与命名个体；关系、函数、评判标准、属性约束内写了由 JSON Schema 按未知属性报错；
- **结构**：`string[]`，至少 1 项、不重复、每项非空；任意 UTF-8（中文可用），不裁剪空白；`aliases: []` 非法；
- **仅别名（硬规则）**：别名不可作引用名——`facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` 及跨本体引用一律写规范术语名；别名不进 R10 五方命名空间（不参与类/关系/指标/标准/个体撞名检查）、不参与推理、不进 `displayName` 回退链、不进数据绑定；
- **采集姿态**：Stage 3 生成类时，从用户术语、简称、行业行话提出候选别名（不确定标 `# TODO`），用户可整体跳过；Stage 4 确认指标时顺带提议指标别名，不另起一轮提问。

```yaml
classes:
  Employee:
    displayName: 员工
    aliases: [职工, 雇员]        # 类可用
# 指标同理：metrics.<metricName>.aliases（如 [标销, 标准销售量]）
```

### 8.11 分类标签 `labels`

`labels` 是类 / 关系 / 指标 / 评判标准 / 命名个体的**可选**分类标签列表（业务域归类是典型用法，如 `Product → [商品]`、`paidVia → [支付]`），对标 LPG tag 惯例，只服务按域分组浏览与精确过滤——**刻意区别于 `aliases`（同义词，§8.10）**：aliases 管「还叫什么」，labels 管「属于哪个域」。

- **可写位置**：类 / 关系 / 指标 / 评判标准 / 命名个体；函数、属性约束与顶层写了由 JSON Schema 按未知属性报错；
- **结构**：`string[]`，至少 1 项、不重复、每项非空；任意 UTF-8（中文域名可用），不裁剪空白；`labels: []` 非法；
- **仅标签（硬规则）**：标签值不可作引用名——引用一律写规范术语名；不进 R10 五方命名空间（跨术语共用同一标签合法）、不参与推理、不进 `displayName` 回退链、不进数据绑定、不进全文检索；
- **采集姿态**：Stage 3 生成类/关系时按材料里的业务分域顺带提议短域名标签（如 `商品` / `支付`，不确定标 `# TODO`），用户可整体跳过；Stage 4 提议指标/标准时顺带沿用同一套域名，不另起一轮提问。

```yaml
classes:
  Product:
    displayName: 商品
    labels: [商品]              # 商品域
relationships:
  paidVia:
    from: Order
    to: PaymentMethod
    labels: [支付]              # 关系同样可归类
# 指标 / 标准同理：metrics.<name>.labels、standards.<name>.labels
```

### 8.12 命名个体 individuals（可选）

`individuals` 是本体顶层字段（个体名 → 定义）。命名个体是本体显式命名、带稳定语义身份的**参考知识**（如订单状态 `Pending` / `Approved` / `Closed`、币种 `CNY` / `USD`），不是类定义，也不是随业务数据同步的 ABox 实例。语法、字段与校验规则以 `agent-ontology-language` §11 为准；与数据的连接由 `aol-data-binding` 的值映射（`toValueMap` / `fromValueMap`）维护。

- **何时建**：需稳定语义身份的参考知识且业务列值要映射到这些名字时；普通封闭取值仍用 `enum` 属性（§8.9）。
- **字段**：`type`（所属类，单值，必填）、`displayName`（可选，回退个体名）、`description`、`aliases`、`labels`、`properties`（可选；该类数据属性的**取值** map，非约束 map；`required` 属性必须给值）。
- **命名空间**：个体名与类/关系/指标/标准同处 R10 五方唯一，两两不得重名，且不得与类同名（禁 punning）。
- **确认时机**：标准交互建模仅当 Stage 4 用户确认需要时建模，一次性提议顶层个体清单请用户删改，可整体跳过。
- **下游**：`instantiable: true`（默认）类的个体可物化（复合主键类不可物化，B37）；`instantiable: false` 类的个体不物化；v1 关系端点仍只引用类；指标与标准不引用个体。

---

**边界**：本文件不列出 AOL 字段的合法值与校验规则（见 `agent-ontology-language`），也不列出绑定语法与 B-rule 目录（见 `aol-data-binding`）；需要解释具体 AOL 或绑定规则时引用对应文件的当前章节。
