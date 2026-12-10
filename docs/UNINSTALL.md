# OntoRaison 卸载指引

[English](#english)

## 确认卸载范围

使用原安装时的系统环境和用户账号，在已有的 OntoRaison 仓库根目录操作。代用户操作时，可先查看当前助手的用户级宿主根目录中的 `.ontology-checkout`，它记录了安装时的仓库路径。原仓库已移除时，可取回与原安装一致的版本来运行卸载脚本。

用 [宿主表](../scripts/hosts.mjs) 或 `node scripts/install.mjs --hosts-json` 确认 `--tool` 对应的宿主。比如 Codex CLI 对应 `agents`，也可写成 `codex`。DeepSeek Harness 和 Gemini CLI 也会读取 `~/.agents/skills`，卸载这里的技能会影响读取该目录的助手。安装时如果设置过宿主根目录覆盖变量（如 `AGENTS_HOME`）或 `ONTOLOGY_BIN_DIR`，卸载时沿用相同的值。Windows 上安装的技能应在 Windows 上卸载，WSL 内安装的技能应在 WSL 内卸载。

## 执行卸载

从仓库根目录运行与你的卸载范围对应的一条命令。

| 范围 | macOS / Linux | Windows（PowerShell） |
| --- | --- | --- |
| 单个助手（以 Codex 为例） | `./install.sh --uninstall --tool codex` | `.\install.bat --uninstall --tool codex` |
| 指定多个助手 | `./install.sh --uninstall --tool codex --tool workbuddy` | `.\install.bat --uninstall --tool codex --tool workbuddy` |
| 全部已登记宿主 | `./install.sh --uninstall` | `.\install.bat --uninstall` |
| 某个项目里的项目级安装 | `./install.sh --uninstall --project <项目目录> --tool claude` | `.\install.bat --uninstall --project <项目目录> --tool claude` |

代用户操作时，默认传入当前助手的 `--tool`。如果当前助手从另一个宿主的共享目录读取技能，先确认该目录也在用户要求的卸载范围内。用户明确要求卸载全部宿主时才省略 `--tool`。

项目级安装（`--project <项目目录>`）只写项目内的技能目录、`.ontology-checkout` 与数据目录骨架 `<项目>/.ontoraison/data/`，不装共享启动器；对应的卸载命令同样只动技能与指针，**保留 `.ontoraison/` 里的业务数据**（平台库、数据源文件），确认不再需要时手动删除，也不会影响用户级安装。

脚本删除 [安装器中的 `LEGACY_SKILLS`](../scripts/install.mjs) 名单里的旧名字目录，并删除带安装器写入的 `.ontology-checkout` 的 `aol` 目录，最后移除宿主根带安装器标记的 `.ontology-checkout`。旧名字目录按名字删除、不再校验内容；`skills/aol` 不是本仓安装时保留并提示。在这两类目录里手动维护过技能的用户，应先备份自己的内容。只要其他宿主仍有本仓安装的 `aol`，`aol-validate`、`aol-db`、`aol-eq` 的共享启动器就会保留。最后一个宿主的技能卸载后，脚本会移除带安装器标记的启动器。

## 验证结果

命令成功后，检查目标宿主的技能目录，确认旧名字目录和 `aol` 目录已移除，带安装器标记的 `.ontology-checkout` 也已移除。到安装时的命令目录检查共享启动器的状态，默认目录为 macOS / Linux 的 `~/.local/bin` 或 Windows 的 `%LOCALAPPDATA%\ontology-dev\bin`。技能仍显示在助手里时，可刷新技能列表或重启助手。代用户操作后，报告实际处理的宿主和共享命令的状态。

卸载技能会保留 OntoRaison 仓库、`.env`、本体文件、本地数据库和 Docker 数据卷。如还想关闭由 OntoRaison 启动脚本启动的工作区，可在原仓库运行 `./stop.sh`（macOS / Linux）或 `.\stop.bat`（Windows PowerShell），数据卷会保留。 [开发者文档](DEVELOPMENT.md#一键启动推荐)

## English

Use the same OS environment and user account as the original installation. Run the uninstall command from the existing OntoRaison checkout. The `.ontology-checkout` file in the assistant's user-level host directory records the checkout path. If the original checkout is gone, retrieve the version used for the installation.

Find the host ID in the [host registry](../scripts/hosts.mjs) or by running `node scripts/install.mjs --hosts-json`. Codex CLI maps to `agents`, with `codex` as an alias. DeepSeek Harness and Gemini CLI also read `~/.agents/skills`, so removing skills there affects each assistant that reads the directory. Reuse any host directory override such as `AGENTS_HOME`, and the original `ONTOLOGY_BIN_DIR` if one was set. Use Windows for a Windows installation and WSL for a WSL installation.

| Scope | macOS / Linux | Windows (PowerShell) |
| --- | --- | --- |
| One assistant (Codex in this example) | `./install.sh --uninstall --tool codex` | `.\install.bat --uninstall --tool codex` |
| Selected assistants | `./install.sh --uninstall --tool codex --tool workbuddy` | `.\install.bat --uninstall --tool codex --tool workbuddy` |
| Every registered host | `./install.sh --uninstall` | `.\install.bat --uninstall` |
| A project-level install inside one project | `./install.sh --uninstall --project <project-dir> --tool claude` | `.\install.bat --uninstall --project <project-dir> --tool claude` |

When uninstalling on a user's behalf, pass `--tool` for their current assistant by default. If the assistant reads the skills from another host's shared directory, confirm that the user wants to include that directory. Omit `--tool` only when the user explicitly requests every registered host.

A project-level install (`--project <project-dir>`) only writes the skill folder, `.ontology-checkout`, and the project data skeleton at `<project>/.ontoraison/data/` inside the project, and never installs the shared launchers; its uninstall command likewise removes only the skills and pointers and **keeps the business data** under `.ontoraison/` (platform database, datasource files). Delete it manually when it is no longer needed. User-level installs are untouched.

The script removes the old names listed in [`LEGACY_SKILLS`](../scripts/install.mjs), removes the `aol` directory when it carries the `.ontology-checkout` this installer writes, and then removes the installer-marked `.ontology-checkout` at the host root. Legacy names are removed by name alone, without inspecting their content; a `skills/aol` directory this installer did not write is kept with a note. Back up any hand-maintained content in those directories first. The shared `aol-validate`, `aol-db`, and `aol-eq` launchers stay in place while another host still has an installed `aol`. After the last host is uninstalled, the script removes launchers that carry the installer marker.

Check that the legacy directories and the `aol` directory are gone from the target host, and that the installer-marked `.ontology-checkout` is gone too. Check the shared launchers in the original command directory, which defaults to `~/.local/bin` on macOS / Linux and `%LOCALAPPDATA%\ontology-dev\bin` on Windows. Refresh the skill list or restart the assistant if the skills still appear. When acting on a user's behalf, report which hosts were processed and whether the shared launchers remain.

Uninstalling skills preserves the OntoRaison checkout, `.env`, ontology files, local database, and Docker volumes. To also stop a workspace started with a OntoRaison start script, run `./stop.sh` (macOS / Linux) or `.\stop.bat` (Windows PowerShell) from the original checkout. The Docker volumes are preserved. [Developer documentation](DEVELOPMENT.md#一键启动推荐)
