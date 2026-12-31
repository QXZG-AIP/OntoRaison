# 指标定义 metrics 与评判标准 standards（§8.6）

> 创建、修改或审查指标 / 维度 / 评判标准时必读全文，内容边界见 `modeling.md` §8；含 §8.6 全文与 `guidance` 编写、生成时机规则。下游按 §8.6.1「下游解释」执行；`agent-ontology-language` 只保留字段合法性。

---

### 8.6 指标定义 metrics 与评判标准 standards（可选）

`metrics` 是**本体顶层字段**，按指标名定义统计量、事实来源和分析维度。调用外部服务用类内 `functions`（见 `modeling.md` §8.5）。
指标身份为 `<ontology>:<metricName>`。指标与标准的键均须符合 `^[A-Za-z_][A-Za-z0-9_-]*$`，避开内置数据类型关键字，建议用名词（如 `throughput`、`gradeLevel`）。跨本体前缀来自 `imports`。

生成时机按 §8.6.2 分场景判断。每个指标必填 4 个字段，可选 `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy`。
- `displayName`：指标的人类可读显示名（string，`minLength: 1`，非空，无回退）；
- `description`：一句话简要描述（string，概括这个量是什么）；
- `guidance`：多行 Markdown 纯文本计算指南（string，承载口径、维度与注意事项；编写规范见 §8.6.1）；
- `facts`：事实类引用（string[]，至少 1 项、不重复）——这个量从哪些业务过程（事实类）计算。复合指标同样必填 `facts`，列出它最终依赖的全部事实类。

可选数组均为不重复字符串：
- `dimensions` 列出可切分或过滤的类和非时间数据属性。
- `timeDimensions` 列出独立时间轴，仅限 `date` / `datetime` 数据属性。
- `derivedFrom` 列出复合指标依赖的基础指标，`judgedBy` 引用顶层评判标准。
- `aliases`（同义词、简称、行话）仅用于检索与呈现，`labels` 仅用于分组和过滤。提供时各至少一项，见 `modeling.md` §8.10、§8.11。

引用写法：

| 字段 | 允许形式 | 例子 |
|---|---|---|
| `facts` | `Class` / `Prefix:Class` | `Cycle`、`Sales:Refund` |
| `dimensions` | `Class` / `Class.property`，均可带 `Prefix:` | `Station`、`Shift` |
| `timeDimensions` | `Class.dateProperty` / `Class.datetimeProperty`，均可带 `Prefix:` | `Cycle.starttime` |
| `derivedFrom` | `Metric` / `Prefix:Metric` | `throughput` |
| `judgedBy` | `Standard` / `Prefix:Standard` | `attainmentGrade`、`Shared:gradeLevel` |

`Class.property` 必须引用该类的数据属性，不能引用关系。校验器不加载导入本体，不检查带前缀引用的存在性。

`guidance` 建议包含以下 5 个小节（规范建议，schema 与 validator 不做章节拆分和强制校验）：
1. 回答什么问题
2. 计算方法
3. 分析维度
4. 约束或注意事项
5. 例子

维度语义：
- `dimensions` 和 `timeDimensions` 分别是封闭列表。切分、过滤限于已列维度，可交叉组合，时间轴可单用或同时用。两者都缺省只算整体，缺 `timeDimensions` 不按时间切片。
- 复合指标的两组维度须分别声明，不能继承，均受 R56 限制。
- 沿 `relationships` 推导事实与维度的连接和上卷、下钻路径。跨类层级逐层列出（如 `[Line, Station, Asset]`），同类层级用属性（如 `Region.province`、`Region.city`）。特殊路径写在 `guidance`。
- `timeDimensions` 中的 `date` 支持年、季、月、周、日，`datetime` 还支持小时。财年、财月、班次或非零点起算的生产日须显式建模为类或非时间属性并列入 `dimensions`，不能自动推导。粒度限制写入 `guidance`「约束或注意事项」。

**可加性**：比率、平均值类指标不能由下层结果直接相加或相平均得到上层结果，必须回到事实重算；此类指标须在 `guidance`「约束或注意事项」中写明。

`standards` 是**本体顶层字段**，以标准名为键，身份为 `<ontology>:<standardName>`。仅在业务方提供等级线、达标线或告警线等判断依据时补充。可省略 `judgedBy`，一个指标可引用多项标准，多指标可共享同一标准。无引用的标准合法但不主动生成。每个标准必填：

- `displayName`：标准的人类可读显示名（string，`minLength: 1`，非空，无回退）；
- `description`：一句话说明这套标准在判什么（string）；
- `definition`：多行 Markdown 纯文本评判规则（string，承载档位 / 阈值 / 分级）。

`definition` 建议包含以下 4 个小节（规范建议，schema 与 validator 不做章节拆分和强制校验；缺节、节名不同、只有一段话、空串均合法）：
1. 适用范围
2. 分档
3. 边界与例外
4. 例子

硬规则与边界：
- **命名空间（R10）**：类名、关系名、指标名、标准名、个体名五方两两不得重名（违反由 aol-validator 报 ERROR）；类内 `functions`/`metrics` 互斥规则 R52 已随 v0.7 顶层化删除；
- **引用规则（R53–R58、R61–R62）**：`facts` 本地引用必须是已声明类（R53，ERROR）；`dimensions` 本地引用必须是已声明类或其非时间数据属性（R54，ERROR）；`derivedFrom` 本地引用必须是已声明指标，不得自引用、不得成环（R55，ERROR）；复合指标的 `dimensions` / `timeDimensions` 须为各本地基础指标对应字段交集的子集（R56，ERROR）；复合指标的 `facts` 应覆盖各本地基础指标 `facts` 的并集（R57，WARNING）；`judgedBy` 本地引用必须是顶层 `standards` 已声明的标准（R58，ERROR），带前缀引用不检查存在性；`timeDimensions` 本地引用必须是已声明类的 `date` / `datetime` 数据属性（R61，ERROR）；`dimensions` 禁止本地 `date` / `datetime` 属性引用（R62，ERROR，须移入 `timeDimensions`）；
- **不互相引用**：metric 不写 `uses:`，function 不写 `computes:`；指标通过 `judgedBy` 单向引用标准；计算口径统一写入 `guidance`，评判口径写入被引用标准的 `definition`；
- **评判标准的归属（硬规则）**：`standards` 是本体顶层字段——类定义、关系定义、function 定义、metric 定义内写 `standards`，由 JSON Schema 按未知属性报结构错误（内嵌形态已随 AOL v0.7 删除）；
- **评判标准不求值**：语言层不给标准任何可执行语义——不定义区间开闭、不定义比较运算、不定义单位与缺测值处理，也不由工具计算等级；阈值怎么写，语义就止于那段文本；
- **评判标准不引用**：标准之间不互相引用，标准也不引用其他术语；
- **下游边界**：指标及其评判标准不进数据绑定、不物化（ABox）、不参与本体推理。

示例（产线域；`Cycle` / `Station` / `Shift` 为已声明类，`starttime` 为 `Cycle` 的数据属性——否则 R53 / R61 报 ERROR；`judgedBy` 引用的标准必须在顶层 `standards` 声明——否则 R58 报 ERROR）：

```yaml
ontology: factory.production
version: 1.0.0

classes:
  Line:
    displayName: 产线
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
  Cycle:
    displayName: 节拍记录
    description: 一次生产节拍的完工记录（事实类）
    properties:
      starttime: { type: datetime, required: true, description: 本次节拍开始时间 }
  Station:
    displayName: 工位
  Shift:
    displayName: 班次

metrics:
  throughput:
    displayName: 产量
    description: 好品数；产线 / 工位各层级按 PayPoint 口径汇总
    facts: [Cycle]
    dimensions: [Line, Station, Shift]
    timeDimensions: [Cycle.starttime]
    guidance: |
      # 产量计算指南

      ## 回答什么问题

      - 某产线 / 某工位在某个班次下的产量
      - 某产线某个班次中每小时的产量
      - 某产线在某月或某年的产量

      ## 计算方法

      产量按 Cycle 的好品数汇总。各层级汇总口径：产线按其下 PayPoint 工位的好品数汇总；工位按其自身好品数汇总。

      ## 分析维度

      - 层级：Line / Station（实体层级逐层列出）
      - 班次：Shift
      - 时间：自然时刻（含每小时）用 timeDimensions 中的 Cycle.starttime（datetime 自动支持年/季/月/周/日/小时）

      ## 约束或注意事项

      仅统计好品数，废品不计入产量。以 8:00 为界的生产日属非自然日历，不自动推导——按 Shift 切分，不要用 Cycle.starttime 的日历粒度。

      ## 例子

      查询一工厂冲压一线下当前班次的总产量。
    judgedBy: [attainmentGrade]   # 可选

standards:
  attainmentGrade:
    displayName: 产量达成等级
    description: 按班次目标产量划分的达成率评判标准
    definition: |
      # 产量达成等级评判

      ## 适用范围

      产线产量 throughput 相对该班次目标产量的达成率。

      ## 分档

      - 达成率 < 90% → 未达标
      - 90% ≤ 达成率 < 100% → 接近达标
      - 达成率 ≥ 100% → 达标

      ## 边界与例外

      该班次目标产量缺失时，该班次不参与分档。

      ## 例子

      某班次目标 1200 件、实际 1140 件，达成率 95% → 接近达标。
```

---

### 8.6.1 `guidance` 编写与下游解释

`guidance` 是**长期业务口径**的书面定义；写口径，不写实现。按需写清：

- **公式**（如 `结算销售额 = Σ 有效订单.实付金额 − Σ 对应退款金额`）与**聚合**（SUM/COUNT/AVG、观察单位、是否去重）；
- **筛选**（状态、渠道、时间、内部压测单、赠品单等）与适用对象/生效范围；
- **去重**（1:N 关联、多对多汇总按什么主键/粒度去重）；
- **业务计算顺序**（如先排除无效单再扣退款、先汇总分子分母再相除）；
- **语义路径**（沿哪些关系汇总，如 PayPoint 计件链 `hasStationPaypoint` / `hasAssetPaypoint`，区别于结构包含链）；
- **时间粒度**（按哪个时间字段归月/归日、支持的自然日历、非自然日历如财年/班次/生产日如何切分）；
- **不可加性**（均值/比率须回事实重算，写明分子分母与上卷规则）；
- **边界与例外**（空值、缺测、无目标值、部分退款、取消/退货、跨期归属）；
- **业务示例**（业务语言 1–2 例，不写本次执行的实际数字）。

**禁止写入 `guidance`**：SQL / Python / Pandas 实现代码或代码围栏；供脚本解析的配置块（JSON / YAML / 字段映射 schema）；文件路径、CLI 命令、脚本名、环境变量；本次会话的查询结果、具体数值快照或运行状态。结构化语义由 `facts` / `dimensions` / `timeDimensions` / `derivedFrom` / `judgedBy` 承载，不得只用 `guidance` 散文替代，也不得与结构化字段矛盾。

**正例（节选，按付款月计算退款订单占比）**：

````markdown
## 计算方法
退款订单占比 = 已成功退款的支付订单数 ÷ 支付订单数。按支付时间归月，排除测试订单。沿订单与退款记录的关联查成功退款，含部分退款。同一订单多次退款只计一次，跨月退款归回支付月，统计截至报告截止日。
## 约束或注意事项
分母为零时不出值。跨月汇总时重新统计订单数后相除，不平均各月占比。
````

**反例（禁止）**：

````markdown
## 计算方法
```sql
SELECT COUNT(DISTINCT order_id) FROM refunds
```
运行 python scripts/calc.py 可得到 12.5%。
## 配置
{"timeField": "paid_at"}
````

**自检清单**：① 对该指标适用的公式/聚合/筛选/去重/顺序/语义路径/时间粒度/不可加性/边界/示例是否写明；② 没有 SQL/Python/Pandas 代码、脚本配置块、路径、命令或本次结果；③ `facts`、`dimensions`、`timeDimensions`、`derivedFrom`、`judgedBy` 已结构化声明且与 `guidance` 一致；④ 维度只列封闭列表内的层级与时间粒度，非自然日历明确不自动推导；⑤ 不可加指标写明回事实重算；⑥ 业务示例不含具体运行结果。

**下游解释（analyzer / virtual-abox 统一遵守）**：

- 按小节语义提取上述要素；不把 `guidance` 当程序配置解析，不执行其中代码块、命令或路径。
- `dimensions` 和 `timeDimensions` 分别封闭；未列出的维度说明当前口径不支持，不自行推导。计算口径以 `guidance` 为最终权威，冲突时按 `guidance` 算并在结果注明冲突点。
- 未写明且影响结果的关键口径（归月字段、去重主键、筛选范围）→ 标「待补充」/ 向用户确认；不得猜表列或放宽只读要求。
- 区分**长期业务规则**与**本次临时分析条件**：`guidance` / `standards` 是长期规则；仅限定本次查询/报表/场景的条件只用于本次并在结果标明，不写回 `guidance`，不混称本体口径（详见 `../../aol-analyzer/references/metric-guardrails.md` §4）。

---

### 8.6.2 指标生成时机

| 场景 | 生成时机与边界 |
|---|---|
| 标准交互建模（Stage 3 / 4） | Stage 3 初始草稿不生成 `metrics` / `standards` / `individuals`；Stage 4 用户确认需要后一次性提议顶层指标/标准/个体清单请用户删改，用户可整体跳过 |
| 首次建档（`../SKILL.md` §2.2） | 只建**覆盖本次问题所需**的最小对象与指标；依赖口径按推断落成结构并标 `待补充` / `# TODO: 待确认`，不杜撰未确认口径，不扩展未提到的指标 |
| 用户明确要求生成 / 新增指标 | 按 §8.6 直接生成完整定义（`facts` / `dimensions` / `timeDimensions` / `guidance`，需要时 `standards`），不重复问"要不要指标"；有业务选择时一次只问一个关键点 |
| 练习案例模式 | 按案例简报/场景/能力问题与 `aol-guide` 明示规则建模，可一次交付；案例明示的指标必须覆盖，不得杜撰材料未给出的口径 |
| 修改已有本体（编辑模式） | 只为本次确认的缺口新增或修改受影响指标/标准，不顺手重写无关指标（见 `edit.md` §2.1） |
