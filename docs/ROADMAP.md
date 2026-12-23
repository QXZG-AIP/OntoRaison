# OntoRaison 路线图（Roadmap）

> 中文版本为默认；英文版见 [ROADMAP.en.md](ROADMAP.en.md)。
> 每个版本的详细设计与落点见 [feature-design-2026-12.md](feature-design-2026-12.md)；版本记录以 [CHANGELOG.md](../CHANGELOG.md) 为准。

按「用户价值 ÷ 工作量」排序。每条都能独立发布，不互相阻塞。

## v0.5 已发布（2026-12-23）

| # | 功能 | 一句话 | 依赖 |
| --- | --- | --- | --- |
| 1 | **文件入库与自动绑定** | 只有 Excel/CSV 的用户，首次分析后一键把文件变成长期数据源，从此走本体直查 | 无 |
| 2 | **版本对比（Diff）** | 选两个版本看改了什么，兑现 README「可评审」承诺 | 无 |
| 3 | **本体体检** | 一张清单看出缺绑定、没标准的指标、待确认口径，附健康分 | 无 |
| 4 | **反向生成（读库 → 本体草稿）** | 兑现在 `DEVELOPMENT.md` 挂了很久的 P1；方案见 `docs/property-auto-import-plan.html` | 无（与 1 共用 schema 探查） |
| 5 | **分析存档与重跑** | 分析结果连同口径与 SQL 存进本体，「数字为什么变了」有基线可比 | 无 |

见 [docs/releases/v0.5.0.md](releases/v0.5.0.md) 与 CHANGELOG 0.5.0 段。

远期（不进 v0.5）：本体的 MCP Server 暴露、分析报表导出、查询审计日志、多本体检索。商业版能力（在线共享、检索、企业存储）不走本路线图。

## v0.4 已发布（2026-12-03）

见 [docs/releases/v0.4.0.md](releases/v0.4.0.md) 与 CHANGELOG 0.4.0 段。