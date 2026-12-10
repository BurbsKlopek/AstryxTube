// AstryxTube Clock Overlay: CSP-safe, zero timer leaks, instant reactive settings updates.
import { configChangeEmitter, configRead } from '../config.js';

const CLOCK_ID = 'astryxtube-clock';
const CLOCK_KEYS = new Set([
  'enableClock',
  'isClock12HourFormat',
  'clockShowSeconds',
  'clockHideWhenVideoPlaying',
]);

let clockEl = null;
let clockTimer = null;
let lastText = '';

function formatClockText(now) {
  const is12Hour = configRead('isClock12HourFormat');
  const showSeconds = configRead('clockShowSeconds');

  const rawHours = now.getHours();
  const hours = is12Hour
    ? String(rawHours % 12 || 12)
    : String(rawHours).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = showSeconds ? `:${String(now.getSeconds()).padStart(2, '0')}` : '';
  const suffix = is12Hour ? (rawHours >= 12 ? ' PM' : ' AM') : '';

  return `${hours}:${minutes}${seconds}${suffix}`;
}

function updateClock() {
  if (!clockEl) return;

  const hideWhilePlaying = configRead('clockHideWhenVideoPlaying');
  if (hideWhilePlaying) {
    const watchEl = document.querySelector('ytlr-watch-default');
    const isWatchActive = watchEl?.getAttribute('hybridnavfocusable') === 'true';
    clockEl.classList.toggle('at-clock-hidden', Boolean(isWatchActive));
  } else {
    clockEl.classList.remove('at-clock-hidden');
  }

  const text = formatClockText(new Date());
  if (text !== lastText) {
    lastText = text;
    clockEl.textContent = text;
  }
}

function teardownClock() {
  if (clockTimer !== null) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
  if (clockEl) {
    clockEl.remove();
    clockEl = null;
  }
  const stale = document.getElementById(CLOCK_ID);
  if (stale) stale.remove();
  lastText = '';
}

function mountClock() {
  if (!configRead('enableClock')) {
    teardownClock();
    return;
  }

  const container = document.body || document.documentElement;
  if (!container) {
    document.addEventListener('DOMContentLoaded', mountClock, { once: true });
    return;
  }

  if (!clockEl || !clockEl.isConnected) {
    const stale = document.getElementById(CLOCK_ID);
    if (stale) stale.remove();
    clockEl = document.createElement('div');
    clockEl.id = CLOCK_ID;
    container.appendChild(clockEl);
    lastText = '';
  }

  updateClock();
  if (clockTimer === null) {
    clockTimer = setInterval(updateClock, 1000);
  }
}

configChangeEmitter.addListener((key) => {
  if (!CLOCK_KEYS.has(key)) return;
  if (key === 'enableClock') {
    mountClock();
  } else if (clockEl) {
    updateClock();
  }
});

mountClock();
