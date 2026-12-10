---
name: aol-use
description: Use a bound AOL ontology to query instances, analyze metrics, and make authorized business data changes. Use for 按本体查询、用本体分析、按本体新增或修改实例、按本体删除记录、分析后回写.
author: QXZG
license: Apache-2.0
---

# Ontology Use · 用本体查询、分析和操作数据

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-creator`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

> **前置检查**：必须已有可用的本体与已发布绑定。没有本体 → 加载 `aol` §1，由入口判断推断分析或建档；有本体但绑定未发布、用户给的是文件 → 加载 `aol` §1.2 文件模式。不要自行猜字段，也不要直接拒绝。

按用户的业务术语找到本体类、关系和指标，再用对应绑定定位真实数据。先判断用户要查询、分析、预览还是执行。建议、计算结果和写入预览都可以独立交付。用户已明确要求执行、目标和范围已唯一确定时，可以按下列流程提交。对删除等不可逆操作，先出示影响范围并按当前会话的权限要求取得确认。

## 加载本体与选择流程

1. 按 [aol-virtual-abox 的平台取数说明](../aol-virtual-abox/references/platform-retrieval.md) P0–P4 从平台取本体和绑定正文或发布快照——平台是唯一权威来源，工作区上传导入的本体只在平台上，不得以本地目录搜索 `.aol.yaml` 代替。仅当用户明确指定使用本地草稿（如尚未发布的 `.aol.yaml` / `.aol.binding.yaml`）时才读本地文件，并在结果中注明来源。核对 `boundOntology` 和 `boundOntologyVersion`。若多个版本、绑定或同名数据源会导向不同目标，依据用户指定的环境收敛，仍有歧义再请用户选定。
2. 用 [agent-ontology-language](../agent-ontology-language/SKILL.md) 解析 `imports`、类、属性、关系、别名与函数契约。需要确认绑定结构时查 [aol-data-binding](../aol-data-binding/SKILL.md)。
3. 按请求加载所需流程：

| 用户意图 | 使用流程 |
| --- | --- |
| 查实体、沿关系展开、计算单项指标 | [aol-virtual-abox](../aol-virtual-abox/SKILL.md) 的 V1–V6、R1–R3，经 `aol-db query` 取数 |
| 多维分析、异常归因、评判分档 | [aol-analyzer](../aol-analyzer/SKILL.md) 的 A1–A4 和 G1–G5，沿用其口径、偏差及执行证据要求 |
| 新增、修改、删除、关系变更或分析后回写 | [数据库写入流程](references/database-writes.md)，查阅 [aol-db](../aol-db/SKILL.md) 的 PostgreSQL 写入命令 |

分析后回写时，先按原分析口径算完并记录输入和结果，再以本体实例主键确定写入范围。指标、标准、聚合结果、绑定中的视图和查询可用来发现目标。分析结果要回写时，须另有明确的业务操作或已验证的持久化目标。

## 执行证据

报告本体及版本、绑定、逻辑连接、业务对象、操作及核验结果。分析使用其原有证据链。写入区分预览、已提交、回查通过、已回滚和提交结果未知。保留实际命令、退出码及脱敏关键输出作为**内部核验记录**；面向业务用户的回复按 `aol` §7 与 `references/first-run.md` 的语气要求——先给结论和一句人话解释，不主动展示命令、退出码或日志，用户要细节时再给。凭证、连接细节和敏感业务值通过已有配置或密钥注入传递。
