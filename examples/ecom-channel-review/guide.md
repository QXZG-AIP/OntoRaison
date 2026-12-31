# 手把手走完「电商渠道复盘」

想直接体验时，在装好技能的对话里说【带我做案例】，选【电商渠道复盘】。向导会准备练习数据并给出初算，等你回复【对照实际业务口径】，再生成工作区里的本体。看完后可以重算同一组问题，再沿本体中的业务关系继续探索。

下文是带参考答案的手动走查。复盘的主要问题是：

> **复盘月（2026-10）哪个渠道没有完成销售目标？原因是什么？**

> 本指南**含参考答案**（渠道结论、业务口径、本体内容）。想自己先做一遍的，只看 [`brief/brief.md`](brief/brief.md) 和 [`brief/scenarios.md`](brief/scenarios.md)，做完再回来对照。

---

## 0. 全流程一览

| 步骤 | 在哪里做 | 做什么 |
|---|---|---|
| 1 装并启动平台 | 终端（仓库根） | `./install.sh` → `./start.sh` |
| 2 起练习库 | 终端（仓库根） | `examples/ecom-channel-review/up.sh` |
| 3 打开平台界面 | 浏览器 | `http://localhost:3091` |
| 4 确认数据源 | 平台「数据源」页 | 已由 `up.sh` 登记，确认连接正常 |
| 5 先问一次（还没有本体） | 智能体对话 | 记下「无本体」时它靠猜口径给出的答案，第 10 节「为什么本体让答案可复现」用来对比 |
| 6 建本体 | 智能体对话 | 交给 `aol`（按 §9 读 `subskills/aol-creator/SKILL.md`），逐步确认 |
| 7 校验与发布 | 平台界面 / 终端 | 校验 → 发布 |
| 8 做分析 | 智能体对话 | 交给 `aol`（按 §9 读 `subskills/aol-analyzer/SKILL.md`） |

---

## 1. 装并启动平台（终端）

在仓库根目录 `OntoRaison/` 执行（Windows 换成 `install.bat`、`start.bat`）：

```bash
./install.sh
./start.sh
```

`./start.sh` 会一直占着这个终端（这是正常的，别关它）。它把实际端口写进 `.dev.local.ports`：API 默认 `3088`、Web 默认 `3091`；端口被占用时会自动后移。

**平台界面地址**：[http://localhost:3091](http://localhost:3091)（端口被占用后移时，以 `.dev.local.ports` 里的 `web` 值为准）。

**粘贴小提醒**：别把行尾的 `#` 注释跟着命令一起粘进去。交互式 zsh 默认不把 `#` 当注释，会报 `export: not valid in this context`。本指南的命令块一律不加行尾注释。

---

## 2. 起练习库（终端）

**另开一个终端**（第一个被 `start.sh` 占着），还是在仓库根执行：

```bash
examples/ecom-channel-review/up.sh
```

（Windows 用 `examples\ecom-channel-review\up.bat`。）

`up.sh` 生成 `data/datasources/examples/ecom-channel-review.sqlite`，写入五个渠道两个月的固定数据（1440 条订单、2302 条订单明细），再以只读数据源登记，名称为 `ecom-channel-review`。

练习库包含这些表：

| 表 | 内容 |
|---|---|
| `channels` | 渠道：渠道代号、名称、类型 |
| `products` | 商品：品类、标价、是否在售 |
| `orders` | 订单：渠道、状态、是否压测单、是否赠品、下单时间、支付时间、下单毛额、实付金额、退款金额、现成均价 |
| `order_items` | 订单明细：商品、数量、明细金额 |
| `channel_targets` | 渠道月度销售目标 |

**命令行小贴士**：`aol-db` / `aol-validate` 是启动器脚本，装在 `~/.local/bin`。若提示 `command not found`，先执行下面这行（只对当前终端生效；想永久生效就写进 `~/.zshrc`），或者后面直接用绝对路径 `~/.local/bin/aol-validate`：

```bash
export PATH="$HOME/.local/bin:$PATH"
```

---

## 3. 打开平台界面（浏览器）

打开 [http://localhost:3091](http://localhost:3091)。整个平台只有一个页面：

- **左上角**：logo（点击跳项目主页）。
- **左中**：实体树（本体建好后，这里列出实体、属性、关系、指标、评判标准）。
- **底部两个 Tab**：
  - **本体** —— 本体编辑器（首页默认）。
  - **数据源** —— 数据源列表。
- **顶部工具栏**（编辑器里）：`文本` / `图谱` 模式切换、`导入本体文件` / `导出本体文件`、`校验`、`发布`。

---

## 4. 确认数据源（「数据源」页）

点左侧底部 **「数据源」** Tab，进入数据源列表页。第 2 步的 `up.sh` **已经把这条连接登记好了**，这里只是确认一眼。

点击 `ecom-channel-review` 行右侧的 **「⋮」→ 测试连接**。若需要手动添加，类型选 **SQLite**，文件路径填 `examples/ecom-channel-review.sqlite`。路径相对于 API 服务端的 `data/datasources`，可通过 `SQLITE_DATASOURCE_ROOT` 调整。

---

## 5. 先问一次（还没有本体）

**趁现在还没有本体，先问一次这个问题**，把答案原样留下来。第 10 节「为什么本体让答案可复现」就是拿这份「无本体」的答案，和建好本体后的答案逐条对比——没有这份记录，后面就看不出口径被固定下来的价值。

案例向导先交代运营角色并列出复盘问题，接着用表格展示查到的一笔订单，再讲它对字段和业务口径的推断。最后按开头的题目编号逐题给出初算结果。

### 5.1 怎么问

在一个没有看过本案例本体、公司规则或参考答案的对话中开始。任选下面一段提示发给智能体，让它连接 `ecom-channel-review` 取数。初算完成后，再把公司规则和建模材料交给它。

**主提问（复制这一段）**

```text
请只根据下面的问题和练习库里的表、字段与数据完成初算。本体、绑定、业务简报和参考答案留到我看完初算之后。
只连已登记的数据源 ecom-channel-review（SQLite）直接查库，看表结构和列名自己定口径，
回答：复盘月哪个渠道没有完成销售目标？原因是什么？
取数用：aol-db query "<SQL>" --connection ecom-channel-review
（aol-db 提示 command not found 时，用 ~/.local/bin/aol-db，或先 export PATH="$HOME/.local/bin:$PATH"）
```

**只看某个口径？从下面挑一条（每条都完整、可直接复制）**

1）销售额怎么算 —— 它会挑哪一列

```text
这轮只根据问题和练习库数据作答。本体、绑定、业务简报和参考答案留到下一轮。
只连已登记的数据源 ecom-channel-review（SQLite）直接查库，取数用：
aol-db query "<SQL>" --connection ecom-channel-review
（aol-db 提示 command not found 时用 ~/.local/bin/aol-db，或先 export PATH="$HOME/.local/bin:$PATH"。）

复盘月各渠道的销售额是多少？你用的是哪张表、哪一列，为什么选它？
```

> 正确口径：有效订单的实付金额扣退款（见 7.3）。

2）哪些订单算数

```text
这轮只根据问题和练习库数据作答。本体、绑定、业务简报和参考答案留到下一轮。
只连已登记的数据源 ecom-channel-review（SQLite）直接查库，取数用：
aol-db query "<SQL>" --connection ecom-channel-review
（aol-db 提示 command not found 时用 ~/.local/bin/aol-db，或先 export PATH="$HOME/.local/bin:$PATH"。）

算销售额时哪些订单算数？压测单、赠品单、未支付/取消/退款单，你算不算，为什么？
```

> 正确口径：排除压测单、赠品单、未支付/已取消/已退款（见 7.3）。

3）归属哪个月

```text
这轮只根据问题和练习库数据作答。本体、绑定、业务简报和参考答案留到下一轮。
只连已登记的数据源 ecom-channel-review（SQLite）直接查库，取数用：
aol-db query "<SQL>" --connection ecom-channel-review
（aol-db 提示 command not found 时用 ~/.local/bin/aol-db，或先 export PATH="$HOME/.local/bin:$PATH"。）

复盘月的数据你怎么界定？按哪个时间字段归到某个月，为什么用它？
```

> 正确口径：按 `paid_at`（见 7.3）。

4）客单价怎么来

```text
这轮只根据问题和练习库数据作答。本体、绑定、业务简报和参考答案留到下一轮。
只连已登记的数据源 ecom-channel-review（SQLite）直接查库，取数用：
aol-db query "<SQL>" --connection ecom-channel-review
（aol-db 提示 command not found 时用 ~/.local/bin/aol-db，或先 export PATH="$HOME/.local/bin:$PATH"。）

复盘月各渠道的客单价是多少？怎么算的，用了哪张表哪一列？
```

> 正确口径：结算销售额 ÷ 有效订单数（见 7.3）。

### 5.2 这些口径没有唯一答案

上面四条问的，正是这个案例**故意留出的四种分歧**——同一件事，库里支持不止一种读法，而**没有本体时哪种读法都说得通**，全看它这次怎么猜（第 10 节逐条对比）：

| # | 分歧点 | 它可能这么做 | 正确口径（见 7.3） |
|---|---|---|---|
| 1 | 「销售额」是什么 | 挑 `orders.gmv`（下单毛额） | 有效订单的实付金额 **扣退款**（`paid_amount − refund_amount`） |
| 2 | 「一单」算不算 | 全部订单一起算 | 排除压测单、赠品单、未支付 / 已取消 / 已退款 |
| 3 | 归属哪个月 | 按 `created_at`（下单时间） | 按 `paid_at`（支付时间） |
| 4 | 客单价怎么来 | 对现成的均价列取平均 | 结算销售额 ÷ 有效订单数 |

注意，这不是「必踩」：`is_test_order`、`is_gift`、`paid_at` 这些列就摆在表里，它**完全可能自己猜对**（比如顺手就把压测单排除了）。问题不在它这次猜对猜错，而在于：

- 挑哪一列、按哪个时间、怎么算客单价，**没有唯一答案**，全看它这次怎么猜；
- 就算这次猜对了，**对错也不由你控制、没法复现**——换个模型或换个问法，结论可能就变了。

所以两步都要做：把它的答案记下来，再让它把口径写明（复制下面这句），第 10 节连口径一起对比。

```text
先别急着下结论：把你这次用的口径逐条写清楚——销售额取的是哪张表哪一列、月份按哪个时间字段、
哪些订单算数（是否排除压测单、赠品单、未支付/已取消/已退款）、客单价怎么算，
并说明你是从哪些列名推断出来的。然后再给结论。
```

### 5.3 常见的「朴素口径」答案（供对比）

一个「无本体」的智能体最常见的猜法是：销售额取 `gmv`、月份按 `created_at`、所有订单一起算。按这个朴素口径会得到：

| 渠道 | 目标 | 销售额(gmv) | 达成率 | 是否达标 |
|---|---|---|---|---|
| 直播 | 120,000 | 145,001 | 1.21 | ✅ |
| 搜索 | 130,000 | 213,296 | 1.64 | ✅ |
| 社区团购 | 27,000 | 46,600 | 1.73 | ✅ |
| 私域 | 43,000 | 54,315 | 1.26 | ✅ |
| 内容社区 | 43,000 | 62,011 | 1.44 | ✅ |

**结论（错的）：五个渠道全部达标，复盘会没什么问题。** 顺带问到的直播客单价 ≈ 501。

> 注意：这只是「最常见」的一种猜法，不是「无本体就必然这么答」。它要是猜成别的口径（比如结算口径），可能直接得出第 10 节的正确答案——**这恰恰说明没有本体时口径不可控、结果不可复现**。第 10 节就拿这份朴素口径的结果做对照。

---

## 6. 让智能体建本体

跟着向导时，初算出来后回复【对照实际业务口径】。向导会读业务简报和能力问题，检查练习库结构，生成并校验本体与数据绑定。向导先介绍已建好的本体，并给出工作区的「查看本体」链接，再逐项对照实际业务口径和它最初的推测。回复【按照本体规则重算】，向导会根据本体中定义的业务关系重跑同一组问题，逐题对照两次结果和差异来源。

想自己审阅建模过程时，可以请 `aol`（按 §9 读 `subskills/aol-creator/SKILL.md`）用 `brief.md`、`scenarios.md` 和数据源 `ecom-channel-review` 来建本体。这个流程会逐步确认草稿，并交付 `.aol.yaml` 和 `.aol.binding.yaml` 文件。

---

## 7. 本体里要写什么（照着这份清单审）

本体审的是**内容**，不是形式。下面列清该有的类、关系、指标和口径。

### 7.1 五个类（表 → 类）

| 类 | 对应表 | 关键属性（← 列） |
|---|---|---|
| `Channel` 渠道 | `channels` | `channelCode`←`channel_code`、`channelName`、`channelType` |
| `Product` 商品 | `products` | `productId`←`product_id`、`productName`、`category` 品类、`listPrice` 标价、`isAvailable` 是否在售 |
| `Order` 订单 | `orders` | `orderId`、`status` 状态、`isTestOrder` 是否压测单、`isGift` 是否赠品、`createdAt` 下单时间、`paidAt` 支付时间、`gmv` 下单毛额、`paidAmount` 实付金额、`refundAmount` 退款金额 |
| `OrderItem` 订单明细 | `order_items` | `quantity` 数量、`itemAmount` 明细金额 |
| `ChannelTarget` 渠道月度目标 | `channel_targets` | `targetMonth` 目标月份、`targetAmount` 目标额 |

### 7.2 四条关系（按外键方向：子表 → 父表）

| 关系 | 从 → 到 | 基数 |
|---|---|---|
| 订单所属渠道 | `Order` → `Channel` | many-to-one |
| 明细所属订单 | `OrderItem` → `Order` | many-to-one |
| 明细对应商品 | `OrderItem` → `Product` | many-to-one |
| 目标所属渠道 | `ChannelTarget` → `Channel` | many-to-one |

有了它，就能从「渠道」沿关系链下钻到「订单 → 明细 → 商品」，定位缺口来自哪个品类。

### 7.3 关键口径（必须写进指标，缺一个结论就会错）

1. **有效订单** = 非压测单、非赠品单，且 `status ∈ {paid, shipped, done}`。排除 `created`（未支付）、`cancelled`、`refunded`。
2. **结算销售额** = 有效订单的**实付金额扣退款**（`paidAmount − refundAmount`）。**不能**用 `gmv`（下单毛额，含未支付/取消/压测/赠品），也不能用未扣退款的 `paidAmount`。
3. **归属月份** = 按 **`paidAt`**（支付时间），不是 `createdAt`（下单时间）。月末两天下单的单里约 60% 是次月才付款。
4. **客单价** = 结算销售额 ÷ 有效订单数。**不能**对表里现成的 `avg_item_price` 取平均。

### 7.4 指标与评判标准

| 指标（key / 显示名） | 从哪算 | 口径要点 |
|---|---|---|
| `settlementSales` 结算销售额 | `Order` | 有效订单实付扣退款 |
| `effectiveOrderCount` 有效订单数 | `Order` | 按口径 1 过滤后计数 |
| `averageOrderValue` 客单价 | 由上面两个组合 | 结算销售额 ÷ 有效订单数 |
| `refundRate` 退款率 | `Order` | 全额退款订单 ÷ 发生支付的订单 |

维度至少要有**渠道**（`Channel`）和**时间**（`Order.paidAt`，支持按月）。评判标准 `targetAttainment`（渠道目标达成分档）：达成率 = 结算销售额 ÷ 目标额，`≥1` 达标、`<1` 未达标（缺口 = 目标额 − 结算销售额）。

### 7.5 一份参考本体

下面是这份本体的样子（智能体生成的会与此接近，你审内容即可）：

```yaml
ontology: qxzg.ecom-review
version: 0.1.0
displayName: 电商渠道复盘
description: 电商渠道月度业绩复盘：按有效订单口径计算结算销售额，对照渠道月度目标判定达标，并沿关系链下钻缺口原因。

classes:
  Channel:
    displayName: 渠道
    description: 一个销售渠道（直播、搜索、社区团购、私域、内容社区）
    properties:
      channelCode: { type: string, required: true, description: 渠道代号（唯一标识） }
      channelName: { type: string, required: true, description: 渠道名称 }
      channelType: { type: string, description: 渠道类型 }
  Product:
    displayName: 商品
    description: 一个在售或已下架的商品
    properties:
      productId: { type: string, required: true, description: 商品编号（唯一标识） }
      productName: { type: string, required: true, description: 商品名称 }
      category: { type: string, description: 商品品类 }
      listPrice: { type: integer, description: 标价 }
      isAvailable: { type: boolean, description: 当前是否在售 }
  Order:
    displayName: 订单
    description: 一条订单，含压测单、赠品单与各种状态
    properties:
      orderId: { type: string, required: true, description: 订单号（唯一标识） }
      status:
        { type: enum, values: [created, paid, shipped, done, cancelled, refunded], required: true, description: 订单状态 }
      isTestOrder: { type: boolean, description: 是否内部压测单 }
      isGift: { type: boolean, description: 是否营销赠品单 }
      createdAt: { type: datetime, description: 下单时间 }
      paidAt: { type: datetime, description: 支付时间 }
      gmv: { type: integer, description: 下单毛额 }
      paidAmount: { type: integer, description: 实付金额 }
      refundAmount: { type: integer, description: 退款金额 }
  OrderItem:
    displayName: 订单明细
    description: 订单里的一条商品明细
    properties:
      quantity: { type: integer, description: 数量 }
      itemAmount: { type: integer, description: 明细金额 }
  ChannelTarget:
    displayName: 渠道月度目标
    description: 某渠道某月的销售目标
    properties:
      targetMonth: { type: string, description: 目标月份（YYYY-MM） }
      targetAmount: { type: integer, description: 月度销售目标 }

relationships:
  orderInChannel:
    displayName: 订单所属渠道
    from: Order
    to: Channel
    cardinality: many-to-one
  itemOfOrder:
    displayName: 明细所属订单
    from: OrderItem
    to: Order
    cardinality: many-to-one
  itemForProduct:
    displayName: 明细对应商品
    from: OrderItem
    to: Product
    cardinality: many-to-one
  targetOfChannel:
    displayName: 目标所属渠道
    from: ChannelTarget
    to: Channel
    cardinality: many-to-one

metrics:
  settlementSales:
    displayName: 结算销售额
    description: 有效订单的实付金额扣除退款后的金额
    facts: [Order]
    dimensions: [Channel, Product]
    timeDimensions: [Order.paidAt]
    judgedBy: [targetAttainment]
    guidance: |
      # 结算销售额计算指南

      ## 回答什么问题

      - 某渠道某月的结算销售额是多少
      - 结算销售额对照渠道月度目标是否达标

      ## 计算方法

      仅统计有效订单（非压测单、非赠品单，且状态为 paid/shipped/done）；每单取「实付金额 − 退款金额」后，按渠道、按归属月求和。不得使用下单毛额 gmv，也不得使用未扣退款的实付金额。

      ## 分析维度

      - 渠道：Channel
      - 品类 / 商品：Product
      - 时间：Order.paidAt（datetime，支持按月）

      ## 约束或注意事项

      归属月份按 paidAt，不按 createdAt。压测单、赠品单、未支付、已取消、已退款订单一律不计入。
  effectiveOrderCount:
    displayName: 有效订单数
    description: 满足有效订单口径的订单数量
    facts: [Order]
    dimensions: [Channel, Product]
    timeDimensions: [Order.paidAt]
    guidance: |
      # 有效订单数计算指南

      ## 回答什么问题

      - 某渠道某月有多少条有效订单

      ## 计算方法

      有效订单 = 非压测单、非赠品单，且状态为 paid/shipped/done。按渠道、按归属月（paidAt）计数。

      ## 约束或注意事项

      客单价以本指标为分母，必须回到事实重算。
  averageOrderValue:
    displayName: 客单价
    description: 结算销售额 ÷ 有效订单数
    facts: [Order]
    dimensions: [Channel]
    timeDimensions: [Order.paidAt]
    derivedFrom: [settlementSales, effectiveOrderCount]
    guidance: |
      # 客单价计算指南

      ## 计算方法

      客单价 = 结算销售额 ÷ 有效订单数，两个量按同一渠道、同一月份计算后再相除。不得使用表里现成的 avg_item_price 列，也不得对该列取平均。
  categoryOrderCount:
    displayName: 品类订单量
    description: 涉及指定品类或商品的订单数
    facts: [Order, OrderItem]
    dimensions: [Channel, Product]
    timeDimensions: [Order.createdAt]
    guidance: |
      沿订单和订单明细关联到商品，按下单时间归月。分渠道、品类或商品统计时，对订单号去重后计数。
  refundRate:
    displayName: 退款率
    description: 全额退款订单占发生支付的订单的比例
    facts: [Order]
    dimensions: [Channel]
    timeDimensions: [Order.paidAt]
    guidance: |
      # 退款率计算指南

      ## 计算方法

      按渠道和付款月份，状态为 refunded 的订单数除以状态为 paid、shipped、done 或 refunded 的订单数。

standards:
  targetAttainment:
    displayName: 渠道目标达成分档
    description: 按结算销售额相对渠道月度目标划分达标与否
    definition: |
      # 渠道目标达成分档

      ## 适用范围

      某渠道某月的结算销售额相对该渠道该月目标额（ChannelTarget.targetAmount）。

      ## 分档

      - 达成率 = 结算销售额 ÷ 目标额
      - 达成率 ≥ 1 → 达标
      - 达成率 < 1 → 未达标，缺口 = 目标额 − 结算销售额

      ## 边界与例外

      目标额缺失时，该渠道该月不参与分档。
```

数据绑定文件（`<name>.sqlite.aol.binding.yaml`）将本体的类、属性和关系分别映射到表、列和外键。类引用写作 `ecom.tables.orders`，其中 `ecom` 是绑定里的数据源别名，`orders` 通过 SQLite 的主数据库解析。

---

## 8. 校验与发布

### 8.1 校验（两种方式都行）

- **平台界面**：切到「文本」模式，点顶部 **校验** 按钮。
- **终端**：

```bash
aol-validate ontologies/<name>.aol.yaml
aol-validate ontologies/<name>.sqlite.aol.binding.yaml
```

两份都应返回**退出码 0**（warning 允许，error 不行）。

### 8.2 发布 / 保存

- 在「文本」或「图谱」模式下改完，点顶部 **发布**（保存为平台版本）。
- 也可以点 **导入本体文件** 上传 `.aol.yaml`（支持拖拽），或 **导出本体文件** 把平台上的版本存到本地。

发布成功后，打开 `http://localhost:3091/?ontology=<id>` 就能在左侧实体树里看到这份本体。

---

## 9. 用本体做分析（智能体对话）

跟着向导时，按公司规则重算后会看到逐题对照。手动走查时，把本体路径、绑定路径和下面的问题交给 `aol`（按 §9 读 `subskills/aol-analyzer/SKILL.md`）：

```text
复盘月哪个渠道没有完成销售目标？原因是什么？
```

它不再靠猜列名，而是沿本体的概念和口径走：先按渠道算「结算销售额」「有效订单数」，对照「渠道月度目标」判达标；再对未达标渠道沿「渠道 → 订单 → 明细 → 商品」下钻到品类和 SKU；同时算出「退款率」作为干扰项说明它不是原因。

报告给出的结论：

1. **直播是唯一未达标的渠道**：结算销售额 88,572，目标 120,000，**达成 0.74，缺口 31,428**。
2. 缺口**不是**因为整体卖得差，而是**美妆断货**：`P101`、`P102`、`P103` 自 2026-10-16 起不在售，直播美妆订单 128 → 66 单。
3. **退款率最高的社区团购不是原因**：它退款率最高（约 18.8%），但按结算口径仍然达标（29,500 / 27,000）。
4. 若用下单毛额 `gmv` 当销售额，直播会显示达标（145,001 / 120,000）——这个缺口会被完全掩盖。

---

## 10. 为什么本体让答案可复现

同一个库、同一句提问，**口径不同，结论完全相反**。但要点不在「没有本体就蠢」，而在：**口径是决定结论的东西，而口径必须被固定下来**。

拿第 5 节记下的那份答案，和建好本体后的答案并排看。第 5 节里智能体只能靠猜口径——最常见的猜法（销售额取 `gmv`、月份按 `created_at`、所有订单一起算）会得到：

| 渠道 | 目标 | 销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| 直播 | 120,000 | 145,001 | 1.21 | ✅ |
| 搜索 | 130,000 | 213,296 | 1.64 | ✅ |
| 社区团购 | 27,000 | 46,600 | 1.73 | ✅ |
| 私域 | 43,000 | 54,315 | 1.26 | ✅ |
| 内容社区 | 43,000 | 62,011 | 1.44 | ✅ |

**结论（错的）：五个渠道全部达标，复盘会没什么问题。**

按本体里的正确口径重算：

| 渠道 | 目标 | 结算销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| **直播** | 120,000 | **88,572** | **0.74** | ❌ **缺 31,428** |
| 搜索 | 130,000 | 152,583 | 1.17 | ✅ |
| 社区团购 | 27,000 | 29,500 | 1.09 | ✅ |
| 私域 | 43,000 | 45,587 | 1.06 | ✅ |
| 内容社区 | 43,000 | 48,073 | 1.12 | ✅ |

差的四个地方：

| 维度 | 无本体（靠猜） | 有本体（固定口径） |
|---|---|---|
| 「销售额」怎么理解 | 猜成 `gmv` | 有效订单实付 **扣退款** |
| 「一单」怎么算 | 全部订单一起算 | 排除压测 / 赠品 / 未支付 / 取消 / 退款 |
| 归属哪个月 | 猜成 `created_at` | 按 `paid_at` |
| 客单价 | 对现成的均价列再取平均 = 501 | 结算销售额 ÷ 有效订单数 = 697 |

---

## 11. 用同一个本体继续探索

接下来，你可以沿着这些业务关系自由探索数据，并且始终不偏离你在本体中定义好的业务口径。你可以直接问下面任意一题。

- 【现在已停售的商品里，哪些在 10 月有有效订单？它们曾通过哪些渠道售出？】
- 【10 月有多少笔有效订单同时买了两种及以上商品？最常一起购买的是哪两款商品？】
- 【10 月在直播和搜索都卖出的商品里，哪一款在两个渠道的销量差最大？各卖了多少件？】

你也可以直接问自己感兴趣的问题。每次回答后，向导会附一段「业务口径」，说明这次用了本体中的哪些业务关系和口径，让你看得出答案是怎么查出来的。

接着，向导会在「接下来可以问」里列出一到两个能用同一本体回答的问题。比如查完已停售商品及其销售渠道后，可以继续问【这些已停售商品里，哪款在 10 月的有效订单数最多？各渠道分别有多少单？】。

---

## 12. 再做一遍

重新运行案例的 `up.sh`（Windows 用 `up.bat`）即可恢复固定练习数据。SQLite 文件由平台按需打开。
