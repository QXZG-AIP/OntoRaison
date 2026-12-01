# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| Latest release on [GitHub Releases](https://github.com/QXZG-AIP/OntoRaison/releases) | Yes |
| `main` branch | Yes (pre-release) |
| Older tags | Best effort |

## Reporting a Vulnerability

**Please do not open a public GitHub Issue for security vulnerabilities.**

Report privately through [GitHub Security Advisories](https://github.com/QXZG-AIP/OntoRaison/security/advisories/new)（推荐，支持私密协作）。本仓库不发布邮件地址；请勿在公开 Issue 中披露细节。

请尽量包含：

- 影响范围（组件、版本、攻击场景）
- 复现步骤或 PoC（勿附加真实客户数据）
- 建议修复思路（若有）

我们会在 **5 个工作日内**确认收讫，并在修复可用前避免公开细节。修复后会在 Release Notes / GitHub Advisory 中致谢（除非你要求匿名）。

## Secure Development

贡献者与维护者请遵守：

- 勿提交 API Key、数据库密码、内网域名或 `.env` 真实值；使用 [.env.example](.env.example)。
- 发布前可用 [gitleaks](https://github.com/gitleaks/gitleaks) 或 `git secrets` 扫描历史（见 [docs/OPEN_SOURCE.md](docs/OPEN_SOURCE.md)）。
- 依赖许可证须与 [Apache-2.0](LICENSE) 兼容；审计方法见 [docs/DEPENDENCY_LICENSES.md](docs/DEPENDENCY_LICENSES.md)。

## Out of Scope

- 仅影响本地单机、且需攻击者已具备本机权限的配置问题
- 对未在 Supported Versions 中的旧版分叉（除非经协商）