#!/usr/bin/env bash
# 一键启动：./start.sh [local|docker]，逻辑全部在 scripts/dev.mjs。
# 安装 Node、依赖和技能请用 ./install.sh；缺失时本脚本只提示，不自行安装。
set -euo pipefail

REQUIRED_NODE="22.13"  # node:sqlite 可用的最低版本
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local v
  v="$(node -v 2>/dev/null)" || return 1
  v="${v#v}"
  [ "$(printf '%s\n%s\n' "$REQUIRED_NODE" "$v" | sort -V | head -n1)" = "$REQUIRED_NODE" ]
}

if ! node_ok; then
  echo "[start] 未检测到 Node >= ${REQUIRED_NODE}，请先运行 ./install.sh 完成环境与依赖安装。" >&2
  exit 1
fi

exec node "$ROOT_DIR/scripts/dev.mjs" "${1:-local}"
