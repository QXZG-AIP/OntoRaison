# 第三方依赖与许可证

OntoRaison 以 [Apache License 2.0](../LICENSE) 发布。所有直接、传递依赖的许可证须与该主许可证 **兼容**（避免 GPL/AGPL 等与 Apache-2.0 冲突的许可污染分发物）。

## 本仓库现状

- 依赖由根目录 `package-lock.json` 锁定；CI 使用 `npm ci`。
- 生产与开发依赖以 npm workspace（`apps/*`、`packages/*`、`tools/*`）管理。
- 发布前按下方命令重新审计；审计结果不写入仓库。所有 workspace 包已声明 Apache-2.0。

## 审计命令（维护者 / 发布前）

在仓库根目录、已执行 `npm ci` 后：

```bash
# 列出各包声明的 license 字段（需先安装 license-checker）
npx --yes license-checker --summary

# 列出疑似 Copyleft 许可证（需人工复核）
npx --yes license-checker --onlyAllow 'MIT;Apache-2.0;BSD-2-Clause;BSD-3-Clause;ISC;0BSD;CC0-1.0;Unlicense;BlueOak-1.0.0' --excludePackages '' 2>/dev/null || true
```

若 `onlyAllow` 报错，说明存在许可证不在白名单内的依赖，请在发布前逐条评估或替换。

## 不纳入 npm 审计的部分

- 容器基础镜像（见 `Dockerfile`、`Dockerfile.web`）——需在镜像构建流水线单独核对。
- 安装脚本通过 nvm/winget 拉取的 Node 运行时——遵循上游发行许可。

## 记录与变更

重大依赖升级或新增 copyleft 许可组件时，请在 [CHANGELOG.md](../CHANGELOG.md) 或对应 Release Notes 中注明，并在 [docs/OPEN_SOURCE.md](OPEN_SOURCE.md) 自检清单中勾选「依赖许可证兼容」。