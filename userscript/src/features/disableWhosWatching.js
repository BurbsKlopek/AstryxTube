// Silently suppress YouTube TV's "Who's Watching" startup prompt with safe storage guards.
import { origJsonParse, origJsonStringify } from '../config.js';

const STORAGE_KEY = 'yt.leanback.default::recurring_actions';

function suppressWhosWatching() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = origJsonParse(raw);
    const actions = data?.data?.data;
    if (!actions || typeof actions !== 'object') return;

    const futureTs = Date.now() + 7 * 24 * 60 * 60 * 1000;
    if (actions['startup-screen-account-selector-with-guest']) {
      actions['startup-screen-account-selector-with-guest'].lastFired = futureTs;
    }
    if (actions.whos_watching_fullscreen_zero_accounts) {
      actions.whos_watching_fullscreen_zero_accounts.lastFired = futureTs;
    }
    if (actions['startup-screen-signed-out-welcome-back']) {
      actions['startup-screen-signed-out-welcome-back'].lastFired = futureTs;
    }
    window.localStorage.setItem(STORAGE_KEY, origJsonStringify(data));
  } catch (_) {}
}

suppressWhosWatching();
