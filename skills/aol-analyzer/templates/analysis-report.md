# [分析主题] —— 本体驱动数据分析报告

> **本体与绑定**：`<ontology>@<version>`（`<displayName>`） · 绑定 `<binding>` · 逻辑连接 `<connection>`（方言 `<dbtype>`）
> **分析模式**：[显式指标分析（`metrics` + `standards`） / 即席类聚合分析（`classes` + `relationships`） / 混合下钻分析]

## 1. 核心结论

- **总体表现**：[用 1-2 句话直接回答用户问题，给出关键指标值、对比变化与 `judgedBy` 评判等级]
- **关键异常 / 归因定位**：[指出沿本体关系链定位到的核心责任对象，附虚拟实例身份串 `<ontology>@<version>:<Class>/<pk>=<val>`]
- **行动或后续调用建议**：[若触及类级 `functions` 或外部统计库边界，给出明确调用签名与实参]

## 2. 指标切片与标准分档

| 维度 / 实例身份 | 指标（`displayName` / `term`） | 数值 | 对比 / 占比 | 评判标准（`judgedBy`） | 等级 / 适用性说明 |
| --- | --- | --- | --- | --- | --- |
| `<ontology>@<version>:<Class>/<pk>=<val>` | `<displayName>` (`<metric>`) | `<val>` | `<delta / ratio>` | `<standard>` | `<等级 或 null（注明不适用原因）>` |

## 3. 本体路径下钻与归因发现

- **下钻路径**：`<ParentClass> —[<relationship>]→ <ChildClass> —[<relationship>]→ <LeafClass>`
- **分层发现**：
  1. **顶层切片（`<ParentClass>`）**：[顶层指标分布与异常切片识别]
  2. **中层展开（`<ChildClass>`）**：[沿绑定关系展开后的子层级指标对比与不可加指标重算结果]
  3. **底层定位 / 外部函数边界（`<LeafClass>` / `functions`）**：[具体异常虚拟实例列表，或需调用的类级函数 `<Class>.<function>(...)`]

## 4. 口径、偏差与数据质量注记

- **指标口径依据**：[引用 `metrics.<M>.guidance` 的过滤条件、汇总路径（如 PayPoint）、不可加声明；或声明即席聚合映射来源]
- **回退与偏差声明**：[若走 R3b `guidance` 回退，列出 `aol-db schema` 探查补齐的表/列；若时间日历或维度降级，说明偏差原因]
- **数据质量与截断检查**：[未映射属性（`null`）、`required` 属性空值告警、无边实例（NULL 外键）、或 `warning: RESULT_TRUNCATED` 说明]

## 5. 执行证据链

- **Step 1（[步骤目的]）**：
  - 命令：`aol-db query "<SQL>" --connection <connection> --limit <n>`
  - 状态：`exit 0`（返回 `<N>` 行）/ `待运行（原因：<说明>）`
  - SQL：
    ```sql
    SELECT ...
    ```
