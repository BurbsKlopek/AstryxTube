// AstryxTube Live FPS Overlay & 120Hz/120fps Native Bridge Sync.
// CSP-safe, zero GPU blur overhead, zero rAF loop; polls native MediaCodecBridge stats at 2 Hz only while enabled.
import { configChangeEmitter, configRead, origJsonParse } from '../config.js';

const OVERLAY_ID = 'astryxtube-fps';
const POLL_INTERVAL_MS = 500;

let overlayEl = null;
let pollTimer = null;
let lastText = '';

let prevNow = 0;
let prevRendered = 0;
let prevVideoTime = 0;
let prevTotalVideoFrames = 0;
let smoothedFps = 0;
let wasActive = false;

function syncNativeHighRefreshRate() {
  try {
    window.HTMLMediaElementExtension?.setHighRefreshRateEnabled?.(
      Boolean(configRead('enable120Fps'))
    );
  } catch (_) {}
}

function readNativeStats() {
  try {
    const raw = window.HTMLMediaElementExtension?.getPlaybackStats?.();
    if (typeof raw === 'string' && raw.length > 0) {
      return origJsonParse(raw);
    }
  } catch (_) {}
  return null;
}

function resetSamples() {
  prevNow = 0;
  prevRendered = 0;
  prevVideoTime = 0;
  prevTotalVideoFrames = 0;
  smoothedFps = 0;
  wasActive = false;
}

function setOverlayText(text) {
  if (!overlayEl || text === lastText) return;
  lastText = text;
  overlayEl.textContent = text;
}

function updateOverlay() {
  if (!overlayEl) return;

  const now = performance.now();
  const stats = readNativeStats();
  const displayHz =
    stats && Number.isFinite(stats.hz) && stats.hz > 0 ? Math.round(stats.hz) : 60;

  const video = document.querySelector('video');
  const hasVideoEl = Boolean(video && (video.readyState > 0 || video.videoWidth > 0));
  const isActive = Boolean(stats?.active || (hasVideoEl && !video.ended));

  if (!isActive) {
    if (wasActive) resetSamples();
    setOverlayText(`UI ${displayHz} Hz`);
    return;
  }

  const vpq =
    typeof video?.getVideoPlaybackQuality === 'function'
      ? video.getVideoPlaybackQuality()
      : null;
  const dropped = Number.isFinite(vpq?.droppedVideoFrames) ? vpq.droppedVideoFrames : 0;
  const rendered = Number.isFinite(stats?.rendered) ? stats.rendered : -1;
  const curVideoTime = Number.isFinite(video?.currentTime) ? video.currentTime : -1;
  const curTotalFrames = Number.isFinite(vpq?.totalVideoFrames) ? vpq.totalVideoFrames : -1;

  if (!wasActive || (rendered >= 0 && rendered < prevRendered)) {
    resetSamples();
    wasActive = true;
    prevNow = now;
    prevRendered = rendered >= 0 ? rendered : 0;
    prevVideoTime = curVideoTime >= 0 ? curVideoTime : 0;
    prevTotalVideoFrames = curTotalFrames >= 0 ? curTotalFrames : 0;
    if (!video?.paused && stats?.fps > 0) {
      const rate = Number.isFinite(stats.rate) && stats.rate > 0 ? stats.rate : 1;
      smoothedFps = stats.fps * rate;
    }
  } else {
    const dtSec = (now - prevNow) / 1000;
    if (dtSec >= 0.2) {
      let instFps = null;

      if (rendered >= 0) {
        const dRendered = rendered - prevRendered;
        if (dRendered > 0) {
          instFps = dRendered / dtSec;
        }
      }

      // On Android 12-13 4K sideband tunnel mode, releaseOutputBuffer & onFrameRendered
      // are bypassed by the hardware sideband pipeline; derive cadence from media clock delta.
      if (instFps === null && stats?.tunneled && video && !video.paused && curVideoTime >= 0) {
        const dMedia = curVideoTime - prevVideoTime;
        const streamFps = stats.fps > 0 ? stats.fps : 60;
        if (dMedia > 0 && dMedia < dtSec * 4.5) {
          instFps = (dMedia / dtSec) * streamFps;
        } else {
          instFps = 0;
        }
      }

      if (instFps === null) {
        if (video?.paused) {
          instFps = 0;
        } else if (rendered >= 0 && !stats?.tunneled) {
          instFps = 0;
        } else if (curTotalFrames >= 0 && curTotalFrames >= prevTotalVideoFrames) {
          instFps = (curTotalFrames - prevTotalVideoFrames) / dtSec;
        }
      }

      if (instFps !== null && Number.isFinite(instFps)) {
        if (video?.paused) {
          smoothedFps = 0;
        } else {
          smoothedFps = smoothedFps === 0 ? instFps : smoothedFps * 0.4 + instFps * 0.6;
        }
      }

      prevNow = now;
      if (rendered >= 0) prevRendered = rendered;
      if (curVideoTime >= 0) prevVideoTime = curVideoTime;
      if (curTotalFrames >= 0) prevTotalVideoFrames = curTotalFrames;
    }
  }

  const w = stats?.w > 0 ? stats.w : video?.videoWidth || 0;
  const h = stats?.h > 0 ? stats.h : video?.videoHeight || 0;
  const codec = typeof stats?.codec === 'string' ? stats.codec : '';
  const tunnelTag = stats?.tunneled ? ' HW' : '';
  const resPart = w > 0 && h > 0 ? `${w}×${h}` : '';
  const metaPart = [resPart, codec].filter(Boolean).join(' ') + tunnelTag;
  const fpsDisplay = Math.max(0, Math.round(smoothedFps));

  const text = metaPart
    ? `${fpsDisplay} FPS • ${displayHz} Hz  |  ${metaPart}  |  Drop ${dropped}`
    : `${fpsDisplay} FPS • ${displayHz} Hz  |  Drop ${dropped}`;

  setOverlayText(text);
}

function teardownOverlay() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (overlayEl) {
    overlayEl.remove();
    overlayEl = null;
  }
  const stale = document.getElementById(OVERLAY_ID);
  if (stale) stale.remove();
  lastText = '';
  resetSamples();
}

function mountOverlay() {
  if (!configRead('enableFpsOverlay')) {
    teardownOverlay();
    return;
  }

  const container = document.body || document.documentElement;
  if (!container) {
    document.addEventListener('DOMContentLoaded', mountOverlay, { once: true });
    return;
  }

  if (!overlayEl || !overlayEl.isConnected) {
    const stale = document.getElementById(OVERLAY_ID);
    if (stale) stale.remove();
    overlayEl = document.createElement('div');
    overlayEl.id = OVERLAY_ID;
    container.appendChild(overlayEl);
    lastText = '';
    resetSamples();
  }

  updateOverlay();
  if (pollTimer === null) {
    pollTimer = setInterval(updateOverlay, POLL_INTERVAL_MS);
  }
}

configChangeEmitter.addListener((key) => {
  if (key === 'enableFpsOverlay') {
    mountOverlay();
  } else if (key === 'enable120Fps') {
    syncNativeHighRefreshRate();
  }
});

syncNativeHighRefreshRate();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', syncNativeHighRefreshRate, { once: true });
} else {
  setTimeout(syncNativeHighRefreshRate, 0);
}
mountOverlay();
