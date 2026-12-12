#!/usr/bin/env bash
set -euo pipefail

# Deploy AstryxTube APK to TCL Android TV over ADB
TV_ADDR="${1:-192.168.1.200:5555}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK_PATH="${2:-${ROOT_DIR}/out/AstryxTube-arm-v1.0.10.apk}"
ADB="${ADB:-${HOME}/Library/Android/sdk/platform-tools/adb}"

if [[ ! -x "${ADB}" ]]; then
  ADB="$(command -v adb)"
fi

if [[ ! -f "${APK_PATH}" ]]; then
  echo "APK not found at ${APK_PATH}. Run scripts/build.sh first." >&2
  exit 1
fi

echo "==> Connecting to TCL TV at ${TV_ADDR}..."
"${ADB}" connect "${TV_ADDR}" >/dev/null || true

echo "==> Installing ${APK_PATH}..."
"${ADB}" -s "${TV_ADDR}" install -r "${APK_PATH}"

echo "==> Launching AstryxTube (com.astryxtv.tube)..."
"${ADB}" -s "${TV_ADDR}" shell monkey -p com.astryxtv.tube -c android.intent.category.LEANBACK_LAUNCHER 1 >/dev/null 2>&1 \
  || "${ADB}" -s "${TV_ADDR}" shell am start -n com.astryxtv.tube/dev.cobalt.app.MainActivity

echo "==> Deployed and launched AstryxTube on ${TV_ADDR}!"
