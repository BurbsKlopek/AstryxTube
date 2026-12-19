<p align="center">
  <img src="assets/astryxtube-banner.png" alt="AstryxTube Banner" width="720" />
</p>

<h1 align="center">AstryxTube</h1>

<p align="center">
  <strong>Minimalist, high-speed, ad-free YouTube TV client built on Cobalt 27 — audited, stripped of bloat, and tuned specifically for TCL Android TV (MT5896 / ARM32 / 2.4 GB RAM / 4K@60Hz HDR).</strong>
</p>

<p align="center">
  Package ID: <code>com.astryxtv.tube</code> &nbsp;•&nbsp; Version: <code>1.0.13</code> &nbsp;•&nbsp; Target ABI: <code>armeabi-v7a</code>
</p>

---

## Why AstryxTube?

AstryxTube is a clean, rebranded, ground-up audited fork of [TizenTube Cobalt](https://github.com/reisxd/TizenTubeCobalt) and [TizenTube](https://github.com/reisxd/TizenTube) designed to fit natively alongside **Astryx Compose Launcher** on TCL 4K Android TV hardware:

- **Zero-Latency Bundled Userscript:** The custom **46 KB** native ES2022 userscript is compiled directly into Blink (`ClassicScript::CreateUnspecifiedScript`), eliminating external `cdn.jsdelivr.net` network requests, cache-busting cold downloads, and startup `HEAD` probes (93% smaller than upstream's 693 KB remote script).
- **Minimalist Settings Only:** No social/donation QR menus, Samsung Tizen legacy switches, screen dimming, sidebar rewriters, unsupported AFR toggles, or 32 unused translation bundles. Only:
  - **AdBlock** (videos, home masthead, shelves, Shorts, inline playback)
  - **SponsorBlock** (categories, manual skip prompts, skip toasts, highlight jump)
  - **DeArrow** (clickbait title & optional thumbnail replacement with 200-entry LRU cache & playback-aware throttled fetch queue)
  - **Video Player** (Preferred Quality, Hardware Codec selector — AV1 / VP9 / H.264, Live FPS Overlay toggle, 120fps High Frame Rate support, Playback Speed & step increment)
  - **Clock** (Enable on-screen clock, quick toggle in the in-player settings menu, 12-hour format, show seconds, hide while video is playing)
  - **Glass Theme** (enabled by default — frosted Obsidian Liquid Glass styling for Settings, submenus, in-player quick menus, and toasts, with zero blur overhead during unobstructed playback)
  - **Show YouTube Shorts** toggle
- **Hardware-Tuned for TCL Smart TV Pro (`mt5896`, ARM32, 2.4 GB RAM, Mali-G52, 4K@60Hz HDR10/DV):**
  - Raised Starboard cache directory budget (`24 MiB → 64 MiB`) and V8 compiled JS bytecode cache (`5 MiB → 12 MiB`) so YouTube TV's JS bundle stays compiled on disk across launches.
  - **Hybrid Resolution- & Route-Aware Playback (`<= 1440p` Non-Tunneled + `4K UHD` Hardware Sideband):** Uses fast non-tunneled `punch-out` on Android `< 14` for all `<= 1440p60` streams (`~0.4 s` instant forward/backward scrubbing with zero Android 12 `BUFFER_FLAG_DECODE_ONLY` spinner freeze and locked 60 fps via `KEY_PRIORITY = 0` + `KEY_OPERATING_RATE >= 60.0` + 4-frame preroll), while automatically engaging Bluetooth-aware `FEATURE_TunneledPlayback` (`C2SideBand`) for `4K UHD` (`>= 3840x2160`, bypassing MediaTek `C2BwManager` non-tunneled `BufferQueue` DRAM throttling for locked 4K60 HDR) and Android `14+`. Also includes atomic `seek_to_time_`, 2 s remote audio preroll cap (down from 10 s), and eager AV1 codec startup.
  - **Clean SurfaceView Transitions & Layout Bounds:** Synchronously swaps `VideoSurfaceView` to a clean BLAST layer before attaching a 4K `SIDEBAND` tunnel stream after non-tunneled previews/videos (preventing Android 12 `SurfaceFlinger` from clamping 4K video to a leftover `528×297`/`720×405` buffer size), and fixes `CobaltActivity.setVideoSurfaceBounds()` margins (`TOP|LEFT`, `right/bottom=0`) and bounds-preservation across surface resets.
  - **120fps / 120Hz High Frame Rate & Live FPS Overlay:** Unlocks 120fps hardware decoding (`MediaCodecUtil` / `MediaCodecBridge`, `kMaxAcceptedOperatingRate = 120.0`, 16-frame decode buffer cache), enables Android TV high-refresh-rate `Display.Mode` selection (`CobaltActivity` / `DisplayUtil`), dynamic VSync & `0.1x` speed cadence in `VideoFrameReleaseTimeHelper`, `Surface.setFrameRate` hinting (`24/25/30/60/120`), and a zero-GPU-overhead live FPS HUD toggleable from Settings or the in-player gear menu.
  - **Realtime VDEC Scheduling:** Set `MediaFormat.KEY_PRIORITY = 0` unconditionally and floored `KEY_OPERATING_RATE` at `>= 60.0` so MediaTek VDEC never underclocks on 24/25/30 fps videos.
  - Explicit **BT.709 limited-range SDR color metadata** for unspecified HD/UHD VP9 streams on `c2.mtk.vp9.decoder` (prevents washed-out BT.601 fallback while preserving HDR10/HLG/BT.2020).
  - Disabled `EnablePerfettoSystemTracing`, `debuggable`, and `profileable` on release builds.
  - Replaced redundant VP9 MediaSource/MediaCodec boot splash decoding with an instant static Cyber Cyan branded splash screen.
  - Uses hardware WebCrypto SHA-256 (`aes pmull sha1 sha2`) for SponsorBlock prefix hashing and zero-dependency player controls (removed `esprima` + `estraverse`, Babel Chrome 47 ES5 transpilation, `core-js`, `whatwg-fetch`, `qrcode-npm`, and global `document.body` MutationObservers).

---

## Key Audit & Bug Fixes

### Userscript (`userscript/`)
- Fixed broken upstream DeArrow guard (`!item?.lockupViewModel?.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO'` always evaluated true).
- Fixed `preferredVideoCodec` vs `videoPreferredCodec` key mismatch.
- Fixed SponsorBlock 404 JSON parse crashes, playback-rate skip timing drift (e.g. 2x speed), seek-into-segment skips, playlist URL `v=` extraction, timer/observer leaks, and 4 Hz `getBoundingClientRect()` forced layout reflows during playback.
- Fixed `PreferredQualityHandler` to select the highest available quality `<= target` before initial preroll (avoiding mid-start ABR resets) and only reset quality ranges when actively switching back to `Auto`.
- Fixed recursive `JSON.parse` / `JSON.stringify` hooks, nested setting-write loops, duplicate popup entries, and `0-9` seeking firing inside search inputs.

### Native Cobalt Runtime (`patches/astryxtube-cobalt.patch`)
- **Security & Permissions:** Scoped CSP strictly to `https://*.youtube.com` documents and `sponsor.ajay.app` / `dearrow-thumb.ajay.app` (`connect-src`/`img-src` only); restricted `window.h5vcc.astryxtube` Blink/Mojo access to outermost main-frame HTTPS YouTube origins with allowlisted system feature checks and printable-ASCII `User-Agent` header validation across Blink, Mojo, `GlobalFeatures`, and `CobaltContentBrowserClient`; removed unused `ShowAlertDialog`, remote arbitrary APK installer (`installAppFromURL`, `REQUEST_INSTALL_PACKAGES`), `android:allowBackup` (set `false`), `QUERY_ALL_PACKAGES`, and AAR-merged `AD_ID` (`tools:node="remove"`); signed releases with a dedicated 4096-bit RSA APK v2+v3 release keystore outside git.
- **DIAL Casting Hardening:** Rebranded casting identity to `AstryxTube`, enforced strict RFC1918 local IP checks (`172.16.0.0/12`, `::ffff:`), added bounded HTTP line reading (4 KiB/line), bounded 4-thread / 16-queue `ThreadPoolExecutor`, 64 KiB body limit, 5s socket timeout, `SO_REUSEADDR`, loopback-only `yumi` writes with strict `Origin` validation and XML 1.0 control-char stripping, async startup off the main UI thread, and local-IP + allowlisted `ST` filtering with dynamic IP refresh in `DiscoveryServer`.
- **Stability, Deep Links & Artwork:** Disarmed `StartupGuard` on destroy; preserved key repeat count & timestamps for smooth D-pad hold-scrolling; disabled Android's default yellow focus highlight overlay; forwarded voice search permission callbacks to `ActivityWindowAndroid`; validated `vnd.youtube:` and HTTPS YouTube deep links and gated `url_params` to non-release builds; filtered `VolumeStateReceiver` strictly to `STREAM_MUSIC`; hardened `ArtworkDownloaderDefault` with HTTPS-only allowlisted thumbnail hosts, private-IP SSRF checks on manual redirects, 4 MiB wire cap, and two-pass `inJustDecodeBounds` decoding (`<= 1920x1080`); made `FontUtil` writes atomic; persisted validated `astryxtube.user_agent_override` thread-safely across restarts.

---

## Repository Layout

```text
AstryxTube/
├── assets/                   # High-res Cyber Cyan icon & 16:9 banner
├── cobalt-overlay/           # Android TV mipmap icons, Leanback banners, splash & generated userscript header
├── patches/
│   └── astryxtube-cobalt.patch  # Clean patchset against upstream reisxd/TizenTubeCobalt main
├── scripts/
│   ├── build.sh              # End-to-end userscript + Cobalt ARM32 gold APK build
│   ├── deploy-tv.sh          # One-command ADB install & launch on TCL TV
│   └── embed_userscript.py   # Compiles minified JS into C++ constexpr header for Blink
└── userscript/               # Minimalist ES2022 AstryxTube userscript source (Rollup + Terser)
```

---

## Quick Start

### Install Prebuilt Release APK
Download `AstryxTube-arm-v1.0.13.apk` from [GitHub Releases](https://github.com/BurbsKlopek/AstryxTube/releases/latest) and install over ADB:

```bash
./scripts/deploy-tv.sh 192.168.1.200:5555 path/to/AstryxTube-arm-v1.0.13.apk
```

### Build Userscript Only
```bash
cd userscript
npm install
npm run build
```

### Full Cobalt ARM32 APK Build (via Colima Docker)
```bash
./scripts/build.sh
./scripts/deploy-tv.sh
```

---

## Credits & License

Built on top of [Cobalt](https://cobalt.dev) (Apache-2.0), [TizenTube Cobalt](https://github.com/reisxd/TizenTubeCobalt), and [TizenTube](https://github.com/reisxd/TizenTube) (GPL-3.0). SponsorBlock and DeArrow powered by [sponsor.ajay.app](https://sponsor.ajay.app/).
