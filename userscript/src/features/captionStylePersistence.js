// Silent caption style persistence across launches.
import { configRead, configWrite, origJsonStringify } from '../config.js';
import { onPlayer } from '../utils/player.js';

const CAPTION_STORAGE_KEY = 'yt-player-caption-display-settings';
const SAVE_DEBOUNCE_MS = 500;
const APPLY_RETRY_MS = 500;
const MAX_ATTEMPTS = 15;

let player = null;
let saveTimer = null;
let applyTimer = null;
let attempts = 0;
let applied = false;

function refreshRawKey() {
  try {
    const backups = configRead('captionRawKeyBackups') || {};
    const live = window.localStorage.getItem(CAPTION_STORAGE_KEY);
    if (live) {
      if (backups[CAPTION_STORAGE_KEY] !== live) {
        backups[CAPTION_STORAGE_KEY] = live;
        configWrite('captionRawKeyBackups', backups);
      }
    } else if (backups[CAPTION_STORAGE_KEY]) {
      window.localStorage.setItem(CAPTION_STORAGE_KEY, backups[CAPTION_STORAGE_KEY]);
    }
  } catch (_) {}
}

function saveStyle() {
  const settings = player?.getSubtitlesUserSettings?.();
  if (!settings) return;
  try {
    const serialized = origJsonStringify(settings);
    if (serialized !== origJsonStringify(configRead('captionStyleSettings'))) {
      configWrite('captionStyleSettings', structuredClone(settings));
    }
    refreshRawKey();
  } catch (_) {}
}

function tryApplyStyle() {
  clearTimeout(applyTimer);
  if (applied || !player) return;

  const saved = configRead('captionStyleSettings');
  if (!saved) return;

  const current = player.getSubtitlesUserSettings?.();
  if (!current) {
    if (attempts < MAX_ATTEMPTS) {
      attempts++;
      applyTimer = setTimeout(tryApplyStyle, APPLY_RETRY_MS);
    }
    return;
  }

  try {
    player.updateSubtitlesUserSettings?.(structuredClone(saved), true);
    applied = true;
  } catch (_) {}
}

refreshRawKey();

onPlayer((el) => {
  player = el;
  player.addEventListener('onCaptionsSettingsChanged', () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveStyle, SAVE_DEBOUNCE_MS);
  });
  player.addEventListener('onCaptionsTrackListChanged', () => {
    attempts = 0;
    tryApplyStyle();
  });
  player.addEventListener('onStateChange', () => {
    if (player?.getPlayerStateObject?.()?.isPlaying) tryApplyStyle();
  });
});
