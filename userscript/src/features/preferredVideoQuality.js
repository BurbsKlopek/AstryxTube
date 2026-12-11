// AstryxTube Preferred Video Quality handler: picks closest available quality <= target and supports clean Auto reset.
import { configRead, configChangeEmitter } from '../config.js';
import { onPlayer } from '../utils/player.js';

let player = null;
let lastVideoId = null;
let appliedForVideo = false;

function parseFps(q) {
  if (Number.isFinite(q?.fps) && q.fps > 0) return q.fps;
  if (typeof q?.qualityLabel === 'string') {
    const match = q.qualityLabel.match(/p(\d+)/i);
    if (match) return parseInt(match[1], 10) || 30;
  }
  return 30;
}

function determineQuality(preference) {
  const available = player?.getAvailableQualityData?.();
  if (!Array.isArray(available) || available.length === 0) return 'highres';

  const targetHeight = parseInt(preference, 10) || 0;
  if (!targetHeight) return 'auto';

  const allow120 = configRead('enable120Fps') !== false;
  let parsed = available
    .map((q) => ({
      quality: q.quality,
      height: parseInt(q.qualityLabel, 10) || 0,
      fps: parseFps(q),
    }))
    .filter((q) => q.height > 0);

  if (parsed.length === 0) return 'highres';

  if (!allow120) {
    const standardFps = parsed.filter((q) => q.fps <= 62);
    if (standardFps.length > 0) {
      parsed = standardFps;
    }
  }

  // Exact resolution match first, preferring highest frame rate (120fps > 60fps > 30fps)
  const exact = parsed
    .filter((q) => q.height === targetHeight)
    .sort((a, b) => b.fps - a.fps);
  if (exact.length > 0) return exact[0].quality;

  // Highest available quality <= targetHeight, preferring highest frame rate
  const belowOrEqual = parsed
    .filter((q) => q.height <= targetHeight)
    .sort((a, b) => b.height - a.height || b.fps - a.fps);
  if (belowOrEqual.length > 0) return belowOrEqual[0].quality;

  // Otherwise lowest available quality above target, preferring highest frame rate
  parsed.sort((a, b) => a.height - b.height || b.fps - a.fps);
  return parsed[0].quality;
}

function applyQuality(resetOnAuto = false) {
  if (!player) return;
  const pref = configRead('preferredVideoQuality');
  try {
    if (!pref || pref === 'auto') {
      if (resetOnAuto) {
        player.setPlaybackQualityRange?.('tiny', 'highres');
      }
      return;
    }
    const q = determineQuality(pref);
    if (q) {
      player.setPlaybackQualityRange?.(q, q);
    }
  } catch (_) {}
}

function handleStateChange() {
  if (!player) return;
  const state = player.getPlayerStateObject?.();
  const videoId = player.getVideoData?.()?.video_id ?? null;

  if (videoId !== lastVideoId) {
    lastVideoId = videoId;
    appliedForVideo = false;
  }

  if (!videoId || appliedForVideo) return;

  const stats = player.getVideoStats?.();
  const isShorts = stats && Object.values(stats).includes('shortspage');
  if (isShorts) return;

  const pref = configRead('preferredVideoQuality');
  if (!pref || pref === 'auto') {
    appliedForVideo = true;
    return;
  }

  const available = player.getAvailableQualityData?.();
  if ((Array.isArray(available) && available.length > 0) || state?.isPlaying) {
    applyQuality(false);
    appliedForVideo = true;
  }
}

onPlayer((el) => {
  player = el;
  player.addEventListener('onStateChange', handleStateChange);
  handleStateChange();
});

configChangeEmitter.addListener((key) => {
  if (key === 'preferredVideoQuality' || key === 'enable120Fps') {
    applyQuality(true);
  }
});
