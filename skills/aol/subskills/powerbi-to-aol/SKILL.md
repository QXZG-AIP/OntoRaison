---
name: powerbi-to-aol
description: 将 Power BI 语义模型（PBIP/TMDL、BIM、PBIT、XMLA）自动转换为 AOL 业务本体并在数据源就绪后生成与验证数据绑定。
---

# powerbi-to-aol

> **本包内引用约定**：本文件为 `aol` 技能包内的子技能，由入口 `skills/aol/SKILL.md` 按场景通过文件读取加载；文中引用的 `references/*` 与 `scripts/*` 均相对本目录解析。

将 Power BI 语义模型（PBIP/TMDL、BIM、PBIT、XMLA）自动转换为面向 AI Agent 的 AOL 业务本体，并在数据源就绪后生成并验证数据绑定。

## 核心工作流（编译器模式）

AI 按业务域编写设计文件，程序负责无损提取、字段归并、覆盖核算、规则检查、编译、发布与实际查询验证。**禁止跳过 `check`，禁止在建模阶段逐项征询用户，禁止上传实例数据或创建实例索引。**

```bash
# 1. 提取事实与业务字段
node scripts/pbi2aol.mjs init --input "<模型路径>"

# 2. 按需查看（不整份读取）
node scripts/pbi2aol.mjs show overview --run "<runDir>"
node scripts/pbi2aol.mjs show table "<表名>" --run "<runDir>"
node scripts/pbi2aol.mjs show field "<字段名>" --run "<runDir>"

# 3. 编写 design/_model.yaml 与各业务域设计文件，循环运行 check 直至 0 Error
node scripts/pbi2aol.mjs check --run "<runDir>"

# 4. 第一阶段发布本体草稿、同步待确认核验记录（PUT /api/ontologies/:id/confirmations）并自动检查数据源就绪
node scripts/pbi2aol.mjs publish --run "<runDir>"

# 5. 数据源就绪后执行第二阶段编译、实测与绑定发布
node scripts/pbi2aol.mjs bind --run "<runDir>"
```

## 状态与退出码

- `design_incomplete`（退出码 `10`）：存在未消除的编译 Error，按诊断逐项修复设计文件后重跑 `check`。
- `ontology_published` / `waiting_datasource`（退出码 `20`）：本体草稿已发布，缺少已注册数据源，属于**正常等待**。向用户列出所需数据源类型、库、对象、只读权限与恢复命令。
- `binding_partial`：部分数据源就绪，已完成对应部分的累积绑定，不报告为整体完成。
- `complete`（退出码 `0`）：本体与全部已验证绑定已发布，回读一致。

## 渐进参考

- 概念识别、拆分合并与实例化规则：读 `references/modeling.md`
- 指标设计、可加性与待确认口径标记：读 `references/metrics.md`
- 核验记录登记与锚点规范：读 `../../references/confirmation.md` §1、§9（`check` 会把 `todos[]` 与 `pending` 指标编译为 `out/confirmations.json`，发布时必须同步到 `/api/ontologies/:id/confirmations`，不能只写在说明文本里）
- 数据源就绪、方言限制、权限 `held` 与验证：读 `references/binding.md`
- 中断恢复、增量更新与冲突处理：读 `references/recovery.md`
