# 开源发布准备清单

本文是 OntoRaison 在 [GitHub QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison) 上公开发布与持续运营的自检清单。英文版：[OPEN_SOURCE.en.md](OPEN_SOURCE.en.md)。

> 开源远不止上传代码，还涉及法律合规、工程质量、文档与社区。请按章节在 **发布前** 与 **每次大版本** 复核。

## 一、法律与合规（最重要，先做）

| 项 | 要求 | 本仓库 |
| --- | --- | --- |
| 选择许可证 | 与商业策略一致；企业友好可选 Apache-2.0（含专利授权） | ✅ 根目录 [LICENSE](../LICENSE)（Apache-2.0） |
| 代码权属 | 确保有权开源；第三方代码已获授权 | ⚠️ 由发布方法务最终确认 |
| 依赖许可证兼容 | 避免 GPL 等污染 Apache 项目 | 📋 流程见 [DEPENDENCY_LICENSES.md](DEPENDENCY_LICENSES.md) |
| 移除敏感信息 | 无 API Key、密码、内网域名、客户数据 | 📋 发布前跑 gitleaks / 人工 review |
| NOTICE / 署名 | 再分发须保留来源说明 | ✅ [NOTICE](../NOTICE) |
| 源文件头版权声明 | 可选但推荐 | 按需逐步补充 |

### 发布前命令（敏感信息）

```bash
# 工作树（当前代码）——测试占位密钥已在 .gitleaks.toml 允许列表
gitleaks detect --no-git --source . --redact

# 公开单提交完成后，再扫描历史
gitleaks detect --source . --redact
```

勿将扫描结果中的真实密钥提交到仓库。

## 二、代码质量与工程化

| 项 | 要求 | 本仓库 |
| --- | --- | --- |
| 清理死代码 / 调试残留 | 移除内部专用逻辑 | 持续在 PR 中审查 |
| 统一风格 | Linter / Formatter | 各包沿用现有 TS/ESLint 配置 |
| 自动化测试 | 核心路径有测试 | ✅ `npm run test`（Vitest + node:test） |
| CI | PR 上自动跑测试 | ✅ GitHub Actions [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)（`test` + `secret-scan`） |
| 锁定依赖 | 可复现安装 | ✅ `package-lock.json` |
| 一键安装运行 | 新环境可按文档跑通 | ✅ `./install.sh`、`./start.sh`，见 [DEVELOPMENT.md](DEVELOPMENT.md) |

## 三、文档建设

| 文件 | 用途 | 本仓库 |
| --- | --- | --- |
| README | 简介、特性、快速开始、示例、贡献、许可证 | ✅ [README.md](../README.md) / [README.en.md](../README.en.md) |
| CONTRIBUTING | Issue / PR、规范 | ✅ [CONTRIBUTING.md](../CONTRIBUTING.md) |
| CODE_OF_CONDUCT | 社区行为准则 | ✅ [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) |
| CHANGELOG | 版本变更 | ✅ [CHANGELOG.md](../CHANGELOG.md) |
| SECURITY | 漏洞报告渠道 | ✅ [SECURITY.md](../SECURITY.md) |
| 架构 / API | 设计与接口 | ✅ [architecture.md](architecture.md)、HTML 架构页、`apps/api` 模块文档 |
| 多语言 README | 扩大受众 | ✅ 中英双 README |

## 四、社区基础设施

| 项 | 本仓库 |
| --- | --- |
| Issue 模板 | ✅ `.github/ISSUE_TEMPLATE/` |
| PR 模板 | ✅ [.github/PULL_REQUEST_TEMPLATE.md](../.github/PULL_REQUEST_TEMPLATE.md) |
| 标签体系 | 📋 在 GitHub 仓库设置中配置：`bug`、`enhancement`、`good first issue`、`help wanted` 等 |
| 语义化版本 | 遵循 SemVer；打 tag 并写 Release Notes | 见 [releases/](releases/) 与 GitHub Releases |
| 沟通渠道 | Discussions / 社群——按运营策略在 GitHub 启用 |

## 五、发布前自检（Blocking）

在 **干净环境**（新机器或容器）中逐项勾选：

- [ ] 按 README 执行 `./install.sh` 与 `./start.sh`（或 Docker 路径）可跑通
- [ ] 根目录存在且正确的 [LICENSE](../LICENSE)
- [ ] 已扫描无敏感信息泄露（gitleaks / 人工）
- [ ] 依赖许可证审计无冲突（见 [DEPENDENCY_LICENSES.md](DEPENDENCY_LICENSES.md)）
- [ ] README 价值主张与示例清晰
- [ ] 公开历史不含内部提交（按下方 orphan 步骤发布）
- [ ] 确认仓库中不含内部 CI 专用文件与下游触发脚本
- [ ] 不推送内部 tags；Release Notes 从 [releases/](releases/) 创建
- [ ] GitHub Actions 的 `test` 与 `secret-scan` 均通过
- [ ] GitHub 仓库为 **Public**；About 描述与 **Topics** 已配置（如 `ontology`、`agents`、`aol`）
- [ ] 官方仓库地址为 **https://github.com/QXZG-AIP/OntoRaison**
- [ ] Security Advisories / Discussions / labels 已按需启用

## 六、发布到 GitHub（公开历史不保留）

内部开发历史保留在内部仓库；公开仓库只发布一个干净的初始提交：

```bash
# 先确认工作区干净，并把内部专用文件从公开树中移除或确认保留
git checkout --orphan public-release
git add -A
git commit -m "Initial public release"
git push --force https://github.com/QXZG-AIP/OntoRaison.git public-release:main
```

- 不要推送现有 `v0.1.0`/`v0.2.0`/`v0.3.0` tags；Release 按 [releases/](releases/) 在 GitHub 上重建。
- 若需要继续从内部仓同步，可在推送前用 `git diff --stat` 对照，避免把内部 CI/下游脚本带进公开树。
- 发布后检查 Actions 两个 job 与 Release 附件，再开启 Discussions / Security Advisories。

## 七、发布后的运营

- 及时响应 Issue / PR（可先回复「已收到，稍后处理」）
- 维护 Roadmap（可在 GitHub Projects 或 `docs/ROADMAP.md` 中维护）
- 为仓库设置合适 Topics，提升可发现性
- 在社区分享、考虑 Awesome 类收录（非必须）

## 相关链接

- [贡献指南](../CONTRIBUTING.md)
- [安全策略](../SECURITY.md)
- [开发者文档](DEVELOPMENT.md)
- [路线图](ROADMAP.md) / [功能开发设计](feature-design-2026-12.md)