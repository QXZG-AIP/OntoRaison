# 贡献指南

感谢你有兴趣参与 [OntoRaison](https://github.com/QXZG-AIP/OntoRaison)。本文说明如何提 Issue、提交 Pull Request，以及本仓库的工程约定。

英文版：[CONTRIBUTING.en.md](CONTRIBUTING.en.md)

## 开始前

1. 阅读 [README.md](README.md) 了解项目定位与快速上手。
2. 开发环境见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)；智能体协同见 [AGENTS.md](AGENTS.md)。
3. 行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；安全漏洞见 [SECURITY.md](SECURITY.md)。
4. 发布前自检清单见 [docs/OPEN_SOURCE.md](docs/OPEN_SOURCE.md)。

## 报告问题（Issue）

优先使用 GitHub Issue 模板（Bug / 功能建议），并包含：

- **环境**：操作系统、Node 版本（`node -v`，需 ≥ 22.13）、安装方式（`./install.sh` 或手动）。
- **复现步骤**：从干净状态到出问题的最短路径。
- **期望与实际**：尽量附日志、截图或 AOL 片段（勿含密钥、内网地址或客户数据）。
- **是否可回归**：若知道引入问题的 commit 或版本，请注明。

## 提交代码（Pull Request）

1. **Fork** 仓库并在功能分支上开发（命名建议：`feat/...`、`fix/...`、`docs/...`）。
2. 在仓库根目录执行完整测试（与 CI 一致）：

   ```bash
   npm ci
   npm run test
   ```

3. **提交信息**：使用简明中文或英文，说明「为什么」；推荐 `类型: 摘要` 形式，例如 `fix: 修复绑定校验误报`、`docs: 更新 GitHub 仓库地址`。
4. **PR 描述**：说明变更动机、影响范围、如何验证；关联相关 Issue（`Fixes #123`）。
5. 若修改 **README.md**，请同步 **README.en.md**（反之亦然）。
6. 遵守 [NOTICE](NOTICE) 与 [LICENSE](LICENSE)（Apache-2.0）；勿提交密钥、`.env` 真实值或内部域名。

维护者会在 GitHub 上 Review；请根据反馈迭代，合并前须 CI 通过。

## 代码与测试约定

| 区域 | 约定 |
| --- | --- |
| TypeScript / React | 遵循各包现有风格；Web/API 测试使用 Vitest |
| Shell 安装脚本 | 变更需考虑 `scripts/install.test.mjs` 等用例 |
| 技能（`skills/`） | 路径与 `scripts/hosts.mjs` 保持一致 |
| 依赖 | 使用 `package-lock.json`；新增依赖须与 Apache-2.0 兼容 |

合并前请在本地或通过 [GitHub Actions](.github/workflows/ci.yml) 跑通 `npm run test`。

## 许可证与署名

贡献内容以 [Apache License 2.0](LICENSE) 发布。提交 PR 即表示你拥有相应版权或已获授权，并同意按该许可证授权项目使用。

二次分发请保留 [NOTICE](NOTICE) 并注明 OntoRaison 来源链接。