---
name: aol-creator
description: Build a business-domain ontology from descriptions, documents, DDL or a database, and bind it to RDBMS data. Includes first-build, practice and edit modes loaded by `aol`. Use for 构建领域本体, 知识建模, 领域建模, DDL/schema to AOL. Pure AOL syntax or standalone binding files use `agent-ontology-language` or `aol-data-binding`.
version: 3.5.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# Ontology Creator — 场景驱动的本体构建智能体

> **读取完整性**：遇到预览、截断或部分读取，按缺失范围补读。用 `offset` / `limit` 续读，末行不完整就从该行重读。未覆盖必读范围不得执行。

> **本包内引用约定**：由包入口 `../../SKILL.md`（`aol`）按路径加载。同级子技能在 `../<名字>/SKILL.md`，不要按技能名加载。先给完整草稿再引导修正，避免逐段盘问。核心原则见 `references/modeling.md` §8.1，原文见 `references/core-principles-for-constructing-the-domain-ontology-data-model.md`。

> **从零新建**：先读 `create.md`、`modeling.md` 全文。产出指标、维度或标准还要读 `metrics.md` 全文（含定义、引用和生成时机），写 AOL 前读 `../agent-ontology-language/SKILL.md`。路径与其余场景见 §0.2。

> **新建模选库**：探查前先读 `references/schema.md`。未确认连接只列候选并停下。限表时只查指定表，限文件时只用指定材料。写入前按 `../../references/runtime.md` §0.1 解析指定输出文件的绝对路径，校验同一文件。

## 0. 读取规则、场景路由与运行入口

### 0.1 读取完整性（开始任何场景前必做）

检查实际返回内容和行号，**调用成功不等于内容完整**。必要时缩小每页行数或按宿主提示续读，直到本入口和 §0.2 所选文件的**必读范围全部覆盖**。文件缺失、续读无进展或无法确认范围时停下说明缺失文件与段落，**不要自行编造流程**。

首次写入本体或生成器前，逐项对照场景、必读文件、实际返回首末行及中间缺口。只命中标题、目录、搜索片段或预览存盘均不算读完。批量可共用本会话中同一版本已完整读取的规范，各项独立判定条件、审查内容边界并校验。新增建模内容先补读对应规则。

### 0.2 前置场景必读表（按场景加载，不要无条件全读）

下表短文件名均在 `references/` 下。每行先读无条件项，再叠加命中的条件项。

| 场景 | 必读与条件 |
| --- | --- |
| 从零新建 | `create.md` + `modeling.md`；DB → `schema.md`；指标/维度/标准 → `metrics.md`；绑定 → `binding.md`；发布 → `publish.md` |
| 首次建档 | §2.2 + `modeling.md`；有库 → `schema.md`、`binding.md`；指标/维度/标准 → `metrics.md`；发布 → `publish.md` |
| 练习案例 | `aol-guide` 的「练习案例模式」+ `modeling.md`；指标/维度/标准 → `metrics.md`；有绑定 → `schema.md`、`binding.md`；发布 → `publish.md` |
| 编辑已有本体 | `edit.md`；实体/关系/别名/标签 → `modeling.md`；指标/维度/标准 → `metrics.md`；DDL/映射 → `schema.md`；绑定 → `binding.md`；写回 → `publish.md` |
| 仅改文案 | `edit.md`；跳过业务重建与建模检查；写回 → `publish.md` |
| 指标/维度/标准（建改审） | `metrics.md`；引用关系 → `modeling.md` §8.7–8.11 |
| DDL/数据库 | `schema.md` |
| 绑定编排 | `binding.md`；绑定结构/映射/配对校验/修复以 `aol-data-binding` 为准 |
| 发布/回读 | `publish.md` |
| 只改绑定 | 移交 `aol-data-binding` 主导 |

**按阶段加载同级技能**，不要一次性全读，具体职责见 §10。

### 0.3 运行环境与默认动作

- 先按 `../../references/runtime.md` §0.1 解析项目并继承本地交付限制。只出本地文件不启动平台，不探测发布接口。确认稿件不解除限制。
- **默认动作**：普通在线建模先按该文件 §0.2 启动，已有明确目标时打开对应编辑页，无目标时不打开空白页。仅离线处理时跳过。编辑沿用 `aol` 锁定的 `$BASE` 和目标，不打开根页面。首次建档模式例外，由 `aol` §1.1 在发布后打开 `?ontology=`。
- **校验与证据纪律**：按该文件 §0.3 记录本次命令、退出码与关键输出，无证据标「待运行」。本体用 `node "$ROOT/tools/aol-validator/dist/bin.js" <file>`，有绑定须用 `validatePair` 配对校验。面向业务用户按 `aol` §7 和 `../../references/first-run.md` 表达。

---

## 1. 目标与定位

产出 `.aol.yaml`，有已确认且可连接的 RDBMS 数据源时追加 `.aol.binding.yaml`。默认目标为支持推理、问答、分析和编程的知识底座，收集确认时声明。用能力问题验收本体，用覆盖矩阵与校验报告验收绑定。

## 2. 流程总览与模式

```
[标准交互建模] 按 §0.3 判断是否需要平台。
[Stage 1] 信息收集（create.md §3）→ [Stage 2] 数据源探查（schema.md §4）
→ [Stage 3] 生成草稿（create.md §5）→ [Stage 4] 迭代优化（create.md §6）
→ [Stage 5] 数据绑定（条件式；binding.md §7.1–7.6；发布见 publish.md §7.7/§7.9）
      ↑________________________|  （Stage 5 发现模型冲突，经用户同意可回退 Stage 4）
```

### 2.1 编辑模式入口（由 `aol` 进入）

修改已存在本体必读 `references/edit.md` §2.1，不重走新建流程。平台编辑沿用入口定位的对象与基线，只改本次范围，纯文案保留术语键和引用。保留旧稿中无关的历史配置，涉及脚本依赖时按 `edit.md` 核对兼容性。按 §0.2 加载受影响规则。默认校验通过后发布新版本并回读，本地稿只交付候选文件与差异。

### 2.2 首次建档模式（由 `aol` 首启流程进入）

> 承接 `aol` §1.1 的推断结果、top 3 推测和 onboarding 骨架，一次建立最小可用本体。不逐阶段确认，不重问已有答案。

交接缺项先补齐，不猜测。接收 `assumptions[]`（口径、字段/做法、原因、待确认点、`confirmed: false`）、逐条标注确认状态的骨架、本次问题与结果及所用口径、去重后的待补充项、文件说明与样本字段或已测通的数据源、`$ROOT`、交付限制和适用的平台地址与端口。

只建本次问题所需对象、关系和指标。推断口径标 `待补充` / `# TODO: 待确认`，不猜补缺失字段。无数据源跳过 Stage 5，有库按 `binding.md` 生成绑定并配对校验。0 ERROR 后，本地稿交付文件并说明未发布。其余按 `publish.md` §7.9 直接发布并回读，返回 `id`、`ontologyKey`、版本、`?ontology=` 链接。摘要说明对象、关系、口径与待确认项，后续修改走 `edit.md` §2.1。

### 本地先建再算

用户明确要求交付本地稿并分析文件时，每份按 §0.2 新建，核对 `modeling.md` §8 的内容边界，逐份实际校验。只将通过的文件、对应输入和待核口径交给 `../aol-analyzer/SKILL.md` Stage 0b。先完成分析规范读取，再写计算部分。校验失败记录原因，继续独立项。仅建模或仅首次推断保持原路径。

### 交互原则

标准交互建模按 `create.md` 逐阶段汇总，用户确认后再继续。尽量一次只问一个问题，同一对象细化可合问，产物整体展示。阶段确认不改变发布权限。

### 练习案例模式

只在 `aol-guide` 完成初算后，用户选择查看或修改本轮打包案例时进入。必读 `../aol-guide/SKILL.md` 的「练习案例模式（完整规则）」。使用本轮独立标识、同名文件对与向导传入的本机连接，合并阶段确认，不混用历史数据。指标按 `metrics.md` §8.6.2，校验后按交付范围只交本地文件对或按 `publish.md` §7.9 发布并核验。用户亲自做建模决定时走标准流程。

### 记忆隔离（构建新本体时）

新建含绑定只用本次会话的陈述、材料、已确认 schema 与样例。默认不读取、推断或提及历史会话和 `$DELIVERY/` 旧稿。用户明确指定才作为材料，仍须确认。允许通用知识、同会话前文及写入交付目录。编辑、讲解和审查不受此限。完整规则见 `../../references/first-run.md` 的「构建新本体时的记忆隔离」。

## 9. 处理不确定性

回答不明确时：1）给出理解和推理，然后确认；2）给 2-3 个可能选项，说明差异；3）暂时无法确定的用 `# TODO` 注释标记，后续迭代补充——允许不完整，禁止不准确。

## 10. 技能协作

按阶段实际读取对应子技能，禁止凭记忆复述：

- `agent-ontology-language`：字段合法值、类型、约束、命名、关系、边属性、别名、标签、命名个体；长示例按需读其 `../agent-ontology-language/references/examples.md`。
- `aol-db`：Stage 2 / 5 连接确认、tables/views/schema 探查与必要的只读查询。
- `aol-data-binding`：绑定生成、审查、修订及配对校验、修复规范（含边属性、概念类端点、值映射）。
- `aol`：入口与对象定位；编辑时传入平台、目标、revision 与是否发布，按 `edit.md` §2.1 执行；数据源管理归它。
- `aol-virtual-abox` / `aol-analyzer`：本体与绑定就位后，分别用于单实例/单指标查询与多步业务分析。
- 校验规则按本次输出，在用户允许的范围内参照 `tools/aol-validator/README.md`，不要自行扩大读取范围。持久化见 `publish.md` §7.7，服务端写入见 `apps/api/src/modules/ontology/documentService.ts`。

不要内嵌绑定语法全集或 B-rule 目录；解释具体规则时引用对应 companion skill 当前章节。
