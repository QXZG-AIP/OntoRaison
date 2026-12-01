#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "✗ 找不到 node。请先在仓库根目录运行 ./install.sh。" >&2
  exit 1
fi

exec node scripts/up.mjs "$@"
