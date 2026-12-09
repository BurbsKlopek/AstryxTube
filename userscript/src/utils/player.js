// Shared player discovery helper to avoid duplicate DOM polling loops.

const PLAYER_SELECTOR = '.html5-video-player';
const POLL_MS = 120;
const MAX_ATTEMPTS = 250; // ~30s safety cap

let cachedPlayer = null;
let pollTimer = null;
let attempts = 0;
const waiters = [];

function pollForPlayer() {
  const el = document.querySelector(PLAYER_SELECTOR);
  if (el) {
    cachedPlayer = el;
    pollTimer = null;
    for (const cb of waiters.splice(0)) {
      try {
        cb(el);
      } catch (_) {}
    }
    return;
  }
  if (++attempts < MAX_ATTEMPTS) {
    pollTimer = setTimeout(pollForPlayer, POLL_MS);
  } else {
    pollTimer = null;
  }
}

export function onPlayer(callback) {
  if (cachedPlayer && cachedPlayer.isConnected) {
    callback(cachedPlayer);
    return;
  }
  cachedPlayer = null;
  waiters.push(callback);
  if (!pollTimer) {
    attempts = 0;
    pollForPlayer();
  }
}

export function getPlayer() {
  if (cachedPlayer && cachedPlayer.isConnected) return cachedPlayer;
  cachedPlayer = document.querySelector(PLAYER_SELECTOR);
  return cachedPlayer;
}
