# AOL 长示例与分步教程（按需读取）

> 从 `../SKILL.md` 按需读取。字段合法性、核心语言规则与必填/可选约束以该入口为准。

---

## 指标与评判标准完整示例（原 §10 示例）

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
