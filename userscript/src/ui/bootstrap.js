// AstryxTube UI bootstrap: CSP-safe CSS injection, remote shortcuts, and resolveCommand hook.
import css from './ui.css';
import showAstryxSettings from './settings.js';
import { patchResolveCommand } from '../resolveCommand.js';
import { rebindYttvJson } from '../features/adblock.js';
import { findRouterHost } from '../utils/router.js';
import { configChangeEmitter, configRead } from '../config.js';

const DIGIT_KEYS = {
  48: 0, 49: 1, 50: 2, 51: 3, 52: 4,
  53: 5, 54: 6, 55: 7, 56: 8, 57: 9,
};

function injectCss() {
  const existingStyle = document.querySelector('style[nonce]');
  if (existingStyle) {
    existingStyle.textContent += '\n' + css;
    return;
  }
  const style = document.createElement('style');
  style.textContent = css;
  (document.head || document.documentElement)?.appendChild(style);
}

function isTextInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable) return true;
  return Boolean(document.querySelector('ytlr-search-text-box .zylon-focus'));
}

function syncGlassTheme() {
  const enabled = Boolean(configRead('enableGlassTheme'));
  document.documentElement?.classList.toggle('at-glass-theme', enabled);
  document.body?.classList.toggle('at-glass-theme', enabled);
}

configChangeEmitter.addListener((key) => {
  if (key === 'enableGlassTheme') syncGlassTheme();
});

syncGlassTheme();

let uiInitialized = false;
function initUI() {
  if (uiInitialized) return;
  uiInitialized = true;
  syncGlassTheme();
  injectCss();
  rebindYttvJson();
  patchResolveCommand();

  document.addEventListener(
    'keydown',
    (evt) => {
      // Green remote button (404) opens AstryxTube Settings directly
      if (evt.keyCode === 404) {
        evt.preventDefault();
        evt.stopPropagation();
        showAstryxSettings(false);
        return;
      }

      // Digit keys 0-9 seek video to 0%-90% (only when playing a video and not typing)
      if (evt.keyCode in DIGIT_KEYS && !isTextInputFocused()) {
        const video = document.querySelector('video');
        if (video && Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = (DIGIT_KEYS[evt.keyCode] / 10) * video.duration;
        }
      }
    },
    true
  );
}

let bootAttempts = 0;
const bootInterval = setInterval(() => {
  if (window._yttv) {
    rebindYttvJson();
  }
  if (findRouterHost()) {
    clearInterval(bootInterval);
    initUI();
  } else if (++bootAttempts >= 400) {
    clearInterval(bootInterval);
    initUI();
  }
}, 50);
