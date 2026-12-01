#!/usr/bin/env bash
# 停止：清理 local 残留进程（按启动时记录的 PID），并 docker compose down（数据卷保留）。
set -euo pipefail
exec node "$(dirname "$0")/scripts/dev.mjs" stop
