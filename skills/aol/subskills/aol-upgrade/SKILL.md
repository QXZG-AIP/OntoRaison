---
name: aol-upgrade
description: "Upgrade an existing OntoRaison checkout and the installed aol skill pack to the latest main. Use only when the user explicitly asks to upgrade, update, or check for a newer version (升级到最新版、更新 OntoRaison、有没有新版本、检查更新、升级技能). Never runs in the background."
version: 1.0.0
author: QXZG
license: Apache-2.0
platforms: [linux, macos, windows]
---

# OntoRaison 版本升级

> **本包内引用约定**：本文件属于 `aol` 技能包，与其他子技能平级。文中「`aol` §x」指包根 `../../SKILL.md` 的对应章节；文中其他子技能名（如 `aol-upgrade`）指同级 `../<名字>/SKILL.md`。一律用文件读取工具按路径读取，不要按技能名加载。

只在用户**主动要求**升级或检查新版本时使用本子技能；不做后台检查、不主动提醒升级。升级目标是仓库的**最新 `main`**：允许覆盖本地代码修改，不保留本地提交。用户只是问「怎么升级」时，直接告诉他可以说「升级到最新版」，由你按本流程执行，不需要他记命令。

## 1. 找到仓库和安装范围

1. 当前工作目录同时有 `skills/aol/SKILL.md` 和 `scripts/install.mjs` 时，仓库根 `$ROOT` 就是当前目录，不读指针。
2. 否则读取本技能目录往上**四**级的 `.ontology-checkout`。本技能目录是本文件 `SKILL.md` 所在目录；已安装副本路径是 `<宿主根>/skills/aol/subskills/aol-upgrade/SKILL.md`，往上四级（aol-upgrade → subskills → aol → skills → 宿主根）就是 `<宿主根>/.ontology-checkout`。
3. 指针不存在、读不到，或内容不能当成仓库根时，只报实际原因，请用户在 OntoRaison 仓库根目录重新开始；不要扫磁盘找仓库。

解析指针：跳过空行和去掉首尾空白（含回车）后以 `#` 开头的行；剩下的第一行去掉首尾空白，整行当作 `$ROOT`；后面的行里以 `project-data:` 开头的，去掉前缀与首尾空白得到项目数据目录（记作 `$DATA`）。`$ROOT` 必须是绝对路径，且 `<路径>/skills/aol/SKILL.md`、`<路径>/scripts/install.mjs` 必须存在。

- 指针里**没有** `project-data:` → 用户级安装。执行升级和安装命令时**不传** `--project`，由安装器自动检测本机已安装的宿主，同时更新它们的技能。
- 指针里**有** `project-data:` → 项目级安装。`$DATA` 形如 `<项目>/.ontoraison/data`，项目目录就是 `$DATA` 往上两级（`<项目>`）。执行升级时传 `--project "<项目>"`，只更新这个项目里的技能，不碰家目录。

## 2. 检查是否有更新（只读）

用户问「有没有新版本」「检查更新」时，在 `$ROOT` 下执行：

```bash
node "$ROOT/scripts/upgrade.mjs" check
```

脚本会拉取最新 `main`（`origin` 失败时自动试 Gitee 镜像），**不改动工作区**，stdout 只返回是否有更新和版本号：

- `ok: false` → 只回一句检查失败，并给一个恢复动作（通常是检查网络后重试）。
- `updateAvailable: true` → 只回「有新版本 vX.Y.Z」。
- `updateAvailable: false` → 只回「已是最新版本，无需升级」。

不要输出当前版本/提交号、提交数量、变更摘要或备份路径。检查更新本身不执行升级。

## 3. 执行升级

用户主动要求升级（例如「升级到最新版」「更新到最新」）时，在 `$ROOT` 下执行：

```bash
node "$ROOT/scripts/upgrade.mjs" apply
node "$ROOT/scripts/upgrade.mjs" apply --project "<项目>"
```

项目级安装（指针里有 `project-data:`）才加 `--project "<项目>"`。用户已经明确要求升级，不需要再展示预览或二次确认。执行前可以只说一句「正在升级，可能需要几分钟」。

- 进度和安装器日志在 stderr，结果 JSON 在 stdout；以结果 JSON 为准。
- 结果里的 `platform.wasRunning` 表示升级前本地平台是否在运行；脚本会在升级前停掉它。
- 如果脚本或安装器提示没有检测到宿主/目标目录，可追加 `--tool <宿主 id>`（取值见 `$ROOT/scripts/hosts.mjs` 或 `node "$ROOT/scripts/install.mjs" --hosts-json`）；项目级同理。

## 4. 根据结果收尾

**成功**（`ok: true`）：

- `updated: false`：只回「已是最新版本，无需升级」。
- `updated: true`：
  1. 若 `platform.wasRunning` 为真，按 `aol` 的 `../../references/runtime.md` §0.2 重新启动本地平台（项目级用 `node "$ROOT/scripts/dev.mjs" local --data-dir "<dataDir>"`，用户级用 `node "$ROOT/scripts/dev.mjs" local`），按 §0.2 探活 `/health`。启动失败时回「升级成功，当前版本 vX.Y.Z，但本地平台没能重启」并给一个恢复动作。
  2. 若 `platform.wasRunning` 为假，不要为了验证而启动平台。
  3. 正常情况只回一句：**升级成功，当前版本 vX.Y.Z。** 不要附带提交号、变更摘要、备份路径、平台状态等其他信息。
  4. 原平台若是 Docker 栈（没有本地 pid、由容器运行），还需要在 `$ROOT` 下执行 `docker compose build api web`，再执行 `docker compose up -d`；这一条只在检测到 Docker 部署时提醒。

**失败**（`ok: false` 或命令退出码非 0）：

- 只回一句用户能懂的原因 + 一个恢复动作，不展开提交号或安装日志；用户追问再给技术细节。
- 若 `rolledBack: true`，可以补一句「已恢复到升级前版本」。
- Windows 宿主占用旧技能目录导致安装失败时（`EPERM`、`EBUSY`、`operation not permitted` 或安装器的占用提示），只让用户做一件事：关闭或重启占用该目录的宿主应用后再说一次「升级到最新版」。不要自动加 `--force`。
- 若升级前 `platform.wasRunning` 为真且失败，提醒平台当前已停止，需要的话可以重新启动。

## 5. 边界

- 只在用户主动要求时升级；不轮询、不后台检查新版本、不主动弹升级提醒。
- 只升到最新 `main`，不提供降级或切回历史版本；不切换远端（原 `origin` 失败时脚本自动用 Gitee 镜像拉取同一 `main`）。
- 直接覆盖本地代码修改，不要求用户先提交；不删未跟踪的业务文件或数据文件。
- 业务数据（本体、绑定、数据源、交付文件）不随代码升级删除；只做升级前数据库备份，备份目录 `.upgrade-backups/` 不自动清理。
- 不用 `--force` 覆盖安装器保护的非托管技能或启动器；安装器自己会拒绝并报错。
