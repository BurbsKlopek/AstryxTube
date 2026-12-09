#!/usr/bin/env bash
set -euo pipefail

# Build AstryxTube ARM32 gold release APK (com.astryxtv.tube)
# Step 1: Compile minimalist ES2022 userscript & generate Blink C++ header
# Step 2: Sync overlay & userscript header into Colima Cobalt workspace
# Step 3: Build AstryxTube.apk inside cobalt-android-builder container

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/out"
COLIMA_SRC="/mnt/lima-colima/cobalt-work/cobalt/src"

echo "==> [1/4] Building minimalist AstryxTube userscript..."
(
  cd "${ROOT_DIR}/userscript"
  npm ci --silent 2>/dev/null || npm install --silent
  npm run build
)

echo "==> [2/4] Generating Blink C++ userscript header..."
python3 "${ROOT_DIR}/scripts/embed_userscript.py" \
  "${ROOT_DIR}/userscript/dist/astryxtube.js" \
  "${ROOT_DIR}/cobalt-overlay/third_party/blink/renderer/core/dom/astryxtube_userscript_data.h"

echo "==> [3/4] Syncing overlay into Colima Cobalt workspace & building APK..."
colima status >/dev/null 2>&1 || colima start

colima ssh -- sudo bash -c "
set -euo pipefail
if ! swapon --show | grep -q swapfile; then
  swapon /mnt/lima-colima/swapfile || true
fi
cp '${ROOT_DIR}/cobalt-overlay/third_party/blink/renderer/core/dom/astryxtube_userscript_data.h' \
   '${COLIMA_SRC}/third_party/blink/renderer/core/dom/astryxtube_userscript_data.h'
for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  cp '${ROOT_DIR}/cobalt-overlay/cobalt/shell/android/java/res/mipmap-'\$d'/ic_app.png' \
     '${COLIMA_SRC}/cobalt/shell/android/java/res/mipmap-'\$d'/ic_app.png'
  cp '${ROOT_DIR}/cobalt-overlay/cobalt/shell/android/java/res/drawable-'\$d'/app_banner.png' \
     '${COLIMA_SRC}/cobalt/shell/android/java/res/drawable-'\$d'/app_banner.png'
done
cp '${ROOT_DIR}/cobalt-overlay/cobalt/shell/embedded_resources/loader_embedded_resources/splash.png' \
   '${COLIMA_SRC}/cobalt/shell/embedded_resources/loader_embedded_resources/splash.png'

docker run --rm --platform linux/amd64 \
  -v /mnt/lima-colima/cobalt-work:/work \
  -w /work/cobalt/src \
  -e PATH='/work/cobalt/depot_tools:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' \
  -e DEPOT_TOOLS_UPDATE=0 \
  cobalt-android-builder:latest \
  bash -c 'gn gen out/android-arm_gold && autoninja -C out/android-arm_gold -j 6 cobalt/android:cobalt_apk'
"

echo "==> [4/4] Exporting built APK..."
mkdir -p "${OUT_DIR}"
colima ssh -- sudo cp "${COLIMA_SRC}/out/android-arm_gold/apks/AstryxTube.apk" "${OUT_DIR}/AstryxTube-arm-v1.0.0.apk"
chmod 644 "${OUT_DIR}/AstryxTube-arm-v1.0.0.apk"
ls -lh "${OUT_DIR}/AstryxTube-arm-v1.0.0.apk"
