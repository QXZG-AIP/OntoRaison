#!/usr/bin/env bash
# 一键安装：./install.sh [--tool <host>]。Node、依赖、构建、技能。宿主表见 scripts/hosts.mjs，取值见 ./install.sh --help。
# 干净机器无需预装 Node：node 缺失或 < 22.13 时，本脚本先用 nvm 按 .nvmrc 装好再安装。
set -euo pipefail

REQUIRED_NODE="22.13"  # node:sqlite 可用的最低版本
NVM_VERSION="0.40.3"   # 官方 nvm 钉版
NVM_INSTALL_URL="${NVM_INSTALL_URL:-https://raw.githubusercontent.com/nvm-sh/nvm/v${NVM_VERSION}/install.sh}"
ROOT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
PIN_NODE="$(head -n1 "$ROOT_DIR/.nvmrc")"

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local v
  v="$(node -v 2>/dev/null)" || return 1
  v="${v#v}"
  [ "$(printf '%s\n%s\n' "$REQUIRED_NODE" "$v" | sort -V | head -n1)" = "$REQUIRED_NODE" ]
}

bootstrap_node() {
  echo "[install] 未检测到 node >= ${REQUIRED_NODE}，通过 nvm 安装 Node ${PIN_NODE}（官方源）…"
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # 官方 nvm 安装脚本要求存在 shell profile，裸 HOME（容器/全新用户）下会直接退出
  [ -e "$HOME/.bashrc" ] || [ -e "$HOME/.bash_profile" ] || [ -e "$HOME/.zprofile" ] || [ -e "$HOME/.zshrc" ] || [ -e "$HOME/.profile" ] || touch "$HOME/.bashrc"
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    echo "[install] 下载并安装 nvm ${NVM_VERSION}…"
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL "$NVM_INSTALL_URL" | bash
    elif command -v wget >/dev/null 2>&1; then
      wget -qO- "$NVM_INSTALL_URL" | bash
    else
      echo "[install] 需要 curl 或 wget 拉取 nvm 安装脚本，请先安装其一并重试。" >&2
      exit 1
    fi || {
      echo "[install] 从 ${NVM_INSTALL_URL} 拉取 nvm 安装脚本失败，请检查网络后重试。" >&2
      exit 1
    }
  fi
  set +u
  # 新装 nvm 时其 source 期的 auto-use 会因 .nvmrc 版本未装返回 3，不能让它掐死 set -e
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh" || true
  set -u
  echo "[install] 准备 Node ${PIN_NODE}，首次下载可能需要几分钟…"
  nvm install "$PIN_NODE" || {
    echo "[install] Node 下载失败（官方 nodejs.org）。国内网络可用镜像重试：" >&2
    echo "        NVM_NODEJS_ORG_MIRROR=https://npmmirror.com/mirrors/node ./install.sh" >&2
    exit 1
  }
  nvm use "$PIN_NODE" >/dev/null
}

node_ok || bootstrap_node
exec node "$ROOT_DIR/scripts/install.mjs" "$@"
