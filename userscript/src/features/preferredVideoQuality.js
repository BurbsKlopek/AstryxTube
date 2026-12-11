// AstryxTube Preferred Video Quality handler: picks closest available quality <= target and supports clean Auto reset.
import { configRead, configChangeEmitter } from '../config.js';
import { onPlayer } from '../utils/player.js';

let player = null;
let lastVideoId = null;
let appliedForVideo = false;

function determineQuality(preference) {
  const available = player?.getAvailableQualityData?.();
  if (!Array.isArray(available) || available.length === 0) return 'highres';

  const targetHeight = parseInt(preference, 10) || 0;
  if (!targetHeight) return 'auto';

  const parsed = available
    .map((q) => ({ quality: q.quality, height: parseInt(q.qualityLabel, 10) || 0 }))
    .filter((q) => q.height > 0);

  if (parsed.length === 0) return 'highres';

  // Exact match first
  const exact = parsed.find((q) => q.height === targetHeight);
  if (exact) return exact.quality;

  // Highest available quality <= targetHeight
  const belowOrEqual = parsed
    .filter((q) => q.height <= targetHeight)
    .sort((a, b) => b.height - a.height);
  if (belowOrEqual.length > 0) return belowOrEqual[0].quality;

  // Otherwise lowest available quality above target
  parsed.sort((a, b) => a.height - b.height);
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
  if (key === 'preferredVideoQuality') {
    applyQuality(true);
  }
});
