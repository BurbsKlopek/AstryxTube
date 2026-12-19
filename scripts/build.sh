#!/usr/bin/env bash
set -euo pipefail

# Build & release-sign AstryxTube ARM32 gold APK (com.astryxtv.tube)
# Step 1: Compile minimalist ES2022 userscript & generate Blink C++ header
# Step 2: Sync overlay & userscript header into Colima Cobalt workspace safely
# Step 3: Build AstryxTube.apk inside cobalt-android-builder container
# Step 4: Export APK and sign with private release keystore (if configured)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${ROOT_DIR}/out"
VERSION="${ASTRYXTUBE_VERSION:-1.0.13}"
APK_OUT="${OUT_DIR}/AstryxTube-arm-v${VERSION}.apk"
COLIMA_SRC="/mnt/lima-colima/cobalt-work/cobalt/src"

KEYSTORE_PATH="${ASTRYXTUBE_KEYSTORE:-${HOME}/.android/astryxtube-release.jks}"
KEYSTORE_ALIAS="${ASTRYXTUBE_KEY_ALIAS:-astryxtube-release}"
KEYSTORE_PASS_FILE="${ASTRYXTUBE_KEYSTORE_PASS_FILE:-${HOME}/.config/astryxtube/keystore.pass}"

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

# Pass paths as base64 arguments into a single-quoted remote script (no eval, no shell injection).
B64_ROOT="$(printf '%s' "${ROOT_DIR}" | base64 | tr -d '\n')"
B64_COLIMA_SRC="$(printf '%s' "${COLIMA_SRC}" | base64 | tr -d '\n')"
colima ssh -- sudo bash -s -- "${B64_ROOT}" "${B64_COLIMA_SRC}" <<'REMOTE_EOF'
set -euo pipefail
ROOT_DIR="$(printf '%s' "$1" | base64 -d)"
COLIMA_SRC="$(printf '%s' "$2" | base64 -d)"

if ! swapon --show | grep -q swapfile; then
  swapon /mnt/lima-colima/swapfile || true
fi

cp -- "${ROOT_DIR}/cobalt-overlay/third_party/blink/renderer/core/dom/astryxtube_userscript_data.h" \
      "${COLIMA_SRC}/third_party/blink/renderer/core/dom/astryxtube_userscript_data.h"
for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  cp -- "${ROOT_DIR}/cobalt-overlay/cobalt/shell/android/java/res/mipmap-${d}/ic_app.png" \
        "${COLIMA_SRC}/cobalt/shell/android/java/res/mipmap-${d}/ic_app.png"
  cp -- "${ROOT_DIR}/cobalt-overlay/cobalt/shell/android/java/res/drawable-${d}/app_banner.png" \
        "${COLIMA_SRC}/cobalt/shell/android/java/res/drawable-${d}/app_banner.png"
done
cp -- "${ROOT_DIR}/cobalt-overlay/cobalt/shell/embedded_resources/loader_embedded_resources/splash.png" \
      "${COLIMA_SRC}/cobalt/shell/embedded_resources/loader_embedded_resources/splash.png"
cp -- "${ROOT_DIR}/cobalt-overlay/cobalt/android/apk/app/src/main/java/dev/cobalt/coat/AstryxTubeUpdater.java" \
      "${COLIMA_SRC}/cobalt/android/apk/app/src/main/java/dev/cobalt/coat/AstryxTubeUpdater.java"
cp -- "${ROOT_DIR}/cobalt-overlay/cobalt/android/apk/app/src/main/java/dev/cobalt/coat/AstryxTubeUpdateReceiver.java" \
      "${COLIMA_SRC}/cobalt/android/apk/app/src/main/java/dev/cobalt/coat/AstryxTubeUpdateReceiver.java"

docker run --rm --platform linux/amd64 \
  -v /mnt/lima-colima/cobalt-work:/work \
  -w /work/cobalt/src \
  -e PATH='/work/cobalt/depot_tools:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' \
  -e DEPOT_TOOLS_UPDATE=0 \
  cobalt-android-builder:latest \
  bash -c 'gn gen out/android-arm_gold && autoninja -C out/android-arm_gold -j 6 cobalt/android:cobalt_apk'
REMOTE_EOF

echo "==> [4/4] Exporting & signing APK..."
mkdir -p "${OUT_DIR}"
TMP_APK="${OUT_DIR}/.AstryxTube-unsigned-${VERSION}.apk"
B64_SRC_APK="$(printf '%s' "${COLIMA_SRC}/out/android-arm_gold/apks/AstryxTube.apk" | base64 | tr -d '\n')"
B64_TMP_APK="$(printf '%s' "${TMP_APK}" | base64 | tr -d '\n')"
colima ssh -- sudo bash -s -- "${B64_SRC_APK}" "${B64_TMP_APK}" <<'COPY_EOF'
set -euo pipefail
SRC_APK="$(printf '%s' "$1" | base64 -d)"
TMP_APK="$(printf '%s' "$2" | base64 -d)"
cp -- "${SRC_APK}" "${TMP_APK}"
COPY_EOF
chmod 644 "${TMP_APK}"

BUILD_TOOLS="$(ls -d "${HOME}/Library/Android/sdk/build-tools/"* 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -f "${KEYSTORE_PATH}" && -f "${KEYSTORE_PASS_FILE}" && -n "${BUILD_TOOLS}" && -x "${BUILD_TOOLS}/apksigner" ]]; then
  echo "==> Aligning and signing with release keystore (${KEYSTORE_ALIAS})..."
  JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
  export PATH="${JAVA_HOME}/bin:${PATH}"
  "${BUILD_TOOLS}/zipalign" -f -p 4 "${TMP_APK}" "${APK_OUT}"
  rm -f "${TMP_APK}"
  "${BUILD_TOOLS}/apksigner" sign \
    --ks "${KEYSTORE_PATH}" \
    --ks-key-alias "${KEYSTORE_ALIAS}" \
    --ks-pass "file:${KEYSTORE_PASS_FILE}" \
    --v1-signing-enabled true \
    --v2-signing-enabled true \
    --v3-signing-enabled true \
    "${APK_OUT}"
  rm -f "${APK_OUT}.idsig"
  "${BUILD_TOOLS}/apksigner" verify --print-certs "${APK_OUT}"
else
  echo "WARNING: Release keystore not found at ${KEYSTORE_PATH}; exporting debug-signed build." >&2
  mv -f "${TMP_APK}" "${APK_OUT}"
fi

ls -lh "${APK_OUT}"
