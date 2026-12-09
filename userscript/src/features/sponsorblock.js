// AstryxTube SponsorBlock engine: hardware WebCrypto SHA-256, playback-rate aware skipping,
// seek-into-segment handling, AbortController lifecycle, and zero forced layout reflows on timeupdate.
import { configRead } from '../config.js';
import { showToast } from '../utils/ytUI.js';

const SPONSORBLOCK_API = 'https://sponsor.ajay.app/api';

const MAX_SPONSOR_SEGMENTS = 200;

const BAR_TYPES = Object.freeze({
  sponsor: { color: '#00d400', opacity: '0.75', name: 'sponsor' },
  intro: { color: '#00ffff', opacity: '0.75', name: 'intro' },
  outro: { color: '#0202ed', opacity: '0.75', name: 'outro' },
  interaction: { color: '#cc00ff', opacity: '0.75', name: 'interaction reminder' },
  selfpromo: { color: '#ffff00', opacity: '0.75', name: 'self-promotion' },
  preview: { color: '#008fd6', opacity: '0.75', name: 'recap/preview' },
  filler: { color: '#7300ff', opacity: '0.85', name: 'filler' },
  music_offtopic: { color: '#ff9900', opacity: '0.75', name: 'non-music section' },
  poi_highlight: { color: '#ff2e93', opacity: '0.9', name: 'highlight' },
});

function sanitizeSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) return [];
  const valid = [];
  for (let i = 0; i < rawSegments.length && valid.length < MAX_SPONSOR_SEGMENTS; i++) {
    const seg = rawSegments[i];
    if (!seg || typeof seg !== 'object') continue;
    if (typeof seg.category !== 'string' || !Object.hasOwn(BAR_TYPES, seg.category)) continue;
    if (!Array.isArray(seg.segment) || seg.segment.length < 2) continue;
    const start = seg.segment[0];
    const end = seg.segment[1];
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) continue;
    valid.push({
      UUID: typeof seg.UUID === 'string' ? seg.UUID : `${seg.category}:${start}:${end}`,
      category: seg.category,
      segment: [start, end],
    });
  }
  return valid;
}

const ALL_CATEGORIES = Object.keys(BAR_TYPES);
const ENCODED_CATEGORIES = encodeURIComponent(JSON.stringify(ALL_CATEGORIES));

async function sha256Prefix4(text) {
  const bytes = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const view = new Uint8Array(hashBuf);
  return (
    view[0].toString(16).padStart(2, '0') +
    view[1].toString(16).padStart(2, '0')
  );
}

class SponsorBlockHandler {
  constructor(videoID) {
    this.videoID = videoID;
    this.active = true;
    this.video = null;
    this.segments = null;
    this.skippableCategories = new Set();
    this.manualSkippableCategories = new Set();
    this.skippedCounts = new Map();
    this.abortController = new AbortController();

    this.attachVideoTimer = null;
    this.buildOverlayTimer = null;
    this.sliderInterval = null;
    this.nextSkipTimer = null;
    this.observer = null;
    this.slider = null;
    this.overlay = null;

    this.onPlaybackEvent = () => this.scheduleSkip();
    this.onDurationChange = () => this.buildOverlay();
  }

  async init() {
    try {
      const prefix = await sha256Prefix4(this.videoID);
      if (!this.active) return;

      const resp = await fetch(
        `${SPONSORBLOCK_API}/skipSegments/${prefix}?categories=${ENCODED_CATEGORIES}`,
        { signal: this.abortController.signal }
      );
      if (!this.active || !resp.ok) return;

      const results = await resp.json();
      if (!this.active || !Array.isArray(results)) return;

      const entry = results.find((v) => v && v.videoID === this.videoID);
      const segments = sanitizeSegments(entry?.segments);
      if (segments.length === 0) return;

      this.segments = segments;
      this.manualSkippableCategories = new Set(configRead('sponsorBlockManualSkips') || []);
      this.skippableCategories = this.getSkippableCategories();

      this.attachVideo();
      this.buildOverlay();
    } catch (_) {
      // Expected on abort, 404, or transient offline
    }
  }

  getSkippableCategories() {
    const enabled = new Set();
    if (configRead('enableSponsorBlockSponsor')) enabled.add('sponsor');
    if (configRead('enableSponsorBlockIntro')) enabled.add('intro');
    if (configRead('enableSponsorBlockOutro')) enabled.add('outro');
    if (configRead('enableSponsorBlockInteraction')) enabled.add('interaction');
    if (configRead('enableSponsorBlockSelfPromo')) enabled.add('selfpromo');
    if (configRead('enableSponsorBlockPreview')) enabled.add('preview');
    if (configRead('enableSponsorBlockFiller')) enabled.add('filler');
    if (configRead('enableSponsorBlockMusicOfftopic')) enabled.add('music_offtopic');
    return enabled;
  }

  attachVideo(attempt = 0) {
    if (!this.active) return;
    clearTimeout(this.attachVideoTimer);
    this.attachVideoTimer = null;

    this.video = document.querySelector('video');
    if (!this.video) {
      if (attempt < 50) {
        this.attachVideoTimer = setTimeout(() => this.attachVideo(attempt + 1), 120);
      }
      return;
    }

    this.video.addEventListener('play', this.onPlaybackEvent);
    this.video.addEventListener('pause', this.onPlaybackEvent);
    this.video.addEventListener('seeked', this.onPlaybackEvent);
    this.video.addEventListener('ratechange', this.onPlaybackEvent);
    this.video.addEventListener('timeupdate', this.onPlaybackEvent);
    this.video.addEventListener('durationchange', this.onDurationChange);
    this.scheduleSkip();
  }

  buildOverlay(attempt = 0) {
    if (!this.active || this.overlay) return;
    clearTimeout(this.buildOverlayTimer);
    this.buildOverlayTimer = null;

    if (!this.video || !Number.isFinite(this.video.duration) || this.video.duration <= 0) {
      return;
    }

    const slider = document.querySelector('div[idomkey="slider"]');
    if (!slider) {
      if (attempt < 50) {
        this.buildOverlayTimer = setTimeout(() => this.buildOverlay(attempt + 1), 150);
      }
      return;
    }

    const duration = this.video.duration;
    const overlay = document.createElement('div');
    overlay.classList.add('ytLrProgressBarSlider', 'ytLrProgressBarSliderRectangularProgressBar');
    overlay.style.setProperty('z-index', '10', 'important');
    overlay.style.setProperty('background-color', 'transparent', 'important');
    overlay.style.setProperty('width', '72rem', 'important');
    overlay.style.setProperty('left', '4rem', 'important');

    if (!slider.classList.contains('ytLrProgressBarSlider')) {
      const rect = slider.getBoundingClientRect();
      for (const cls of slider.classList) overlay.classList.add(cls);
      overlay.style.setProperty('height', `${rect.height}px`, 'important');
      overlay.style.setProperty('bottom', `${rect.bottom - rect.top}px`, 'important');
    }

    const frag = document.createDocumentFragment();
    for (const seg of this.segments) {
      const [start, end] = seg.segment;
      const bar = Object.hasOwn(BAR_TYPES, seg.category)
        ? BAR_TYPES[seg.category]
        : { color: '#3b82f6', opacity: '0.7' };
      const leftPct = Math.max(0, Math.min(100, (100 * start) / duration));
      const rawWidth = seg.category === 'poi_highlight' ? 1 : (100 * (end - start)) / duration;
      const widthPct = Math.max(0, Math.min(100 - leftPct, rawWidth));

      const elm = document.createElement('div');
      elm.style.cssText =
        `background-color:${bar.color}!important;opacity:${bar.opacity}!important;` +
        `height:100%!important;width:${widthPct}%!important;left:${leftPct}%!important;position:absolute!important;`;
      frag.appendChild(elm);
    }
    overlay.appendChild(frag);
    this.overlay = overlay;

    const syncVisibility = () => {
      const progressBar = document.querySelector('ytlr-progress-bar');
      if (!progressBar || !this.overlay) return;
      const hidden = progressBar.getAttribute('hybridnavfocusable') === 'false';
      this.overlay.style.setProperty('display', hidden ? 'none' : 'block', 'important');
    };

    this.observer = new MutationObserver((mutations) => {
      if (!this.active || !this.overlay || !this.slider) return;
      for (const m of mutations) {
        if (m.removedNodes) {
          for (const node of m.removedNodes) {
            if (node === this.overlay) {
              this.slider.appendChild(this.overlay);
              break;
            }
          }
        }
      }
      syncVisibility();
    });

    let sliderAttempts = 0;
    this.sliderInterval = setInterval(() => {
      if (!this.active) {
        clearInterval(this.sliderInterval);
        this.sliderInterval = null;
        return;
      }
      const host = document.querySelector('ytlr-redux-connect-ytlr-progress-bar');
      if (host) {
        clearInterval(this.sliderInterval);
        this.sliderInterval = null;
        this.slider = host;
        this.observer.observe(host, { childList: true, subtree: true });
        host.appendChild(this.overlay);
        syncVisibility();
      } else if (++sliderAttempts >= 30) {
        clearInterval(this.sliderInterval);
        this.sliderInterval = null;
      }
    }, 400);
  }

  scheduleSkip() {
    clearTimeout(this.nextSkipTimer);
    this.nextSkipTimer = null;

    if (!this.active || !this.video || this.video.paused || !this.segments?.length) {
      return;
    }

    const now = this.video.currentTime;
    const rate = this.video.playbackRate || 1;

    // Include segments we are currently inside as well as upcoming segments
    let nextSeg = null;
    for (const seg of this.segments) {
      if (!this.skippableCategories.has(seg.category)) continue;
      if (this.manualSkippableCategories.has(seg.category)) continue;
      const [, end] = seg.segment;
      if (end <= now + 0.25) continue;
      if (!nextSeg || seg.segment[0] < nextSeg.segment[0]) {
        nextSeg = seg;
      }
    }

    if (!nextSeg) return;

    const [start, end] = nextSeg.segment;
    const delayMs = Math.max(0, ((start - now) / rate) * 1000);

    this.nextSkipTimer = setTimeout(() => {
      if (!this.active || !this.video || this.video.paused) return;

      // Prevent skip-loop if user intentionally seeks backward into a segment
      const prev = this.skippedCounts.get(nextSeg.UUID);
      const ts = Date.now();
      if (prev) {
        prev.count++;
        prev.last = ts;
        if (ts - prev.first < 1500) {
          return;
        }
      } else {
        this.skippedCounts.set(nextSeg.UUID, { count: 1, first: ts, last: ts });
      }

      if (configRead('enableSponsorBlockToasts')) {
        const label = Object.hasOwn(BAR_TYPES, nextSeg.category)
          ? BAR_TYPES[nextSeg.category].name
          : nextSeg.category;
        showToast('AstryxTube • SponsorBlock', `Skipped ${label}`);
      }

      const targetTime =
        Number.isFinite(this.video.duration) && this.video.duration - end < 1
          ? Math.max(0, end - 0.5)
          : end;
      this.video.currentTime = targetTime;
      this.scheduleSkip();
    }, delayMs);
  }

  destroy() {
    this.active = false;
    this.abortController.abort();

    clearTimeout(this.nextSkipTimer);
    clearTimeout(this.attachVideoTimer);
    clearTimeout(this.buildOverlayTimer);
    clearInterval(this.sliderInterval);
    this.nextSkipTimer = null;
    this.attachVideoTimer = null;
    this.buildOverlayTimer = null;
    this.sliderInterval = null;

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
    if (this.video) {
      this.video.removeEventListener('play', this.onPlaybackEvent);
      this.video.removeEventListener('pause', this.onPlaybackEvent);
      this.video.removeEventListener('seeked', this.onPlaybackEvent);
      this.video.removeEventListener('ratechange', this.onPlaybackEvent);
      this.video.removeEventListener('timeupdate', this.onPlaybackEvent);
      this.video.removeEventListener('durationchange', this.onDurationChange);
      this.video = null;
    }
    this.skippedCounts.clear();
  }
}

function extractVideoIdFromHash() {
  try {
    const hash = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    if (!hash) return null;
    const url = new URL(hash, location.origin);
    return url.searchParams.get('v');
  } catch (_) {
    return null;
  }
}

window.__astryxSponsorBlock = null;

function handleRouteChange() {
  const videoId = extractVideoIdFromHash();
  if (!videoId) {
    if (window.__astryxSponsorBlock) {
      window.__astryxSponsorBlock.destroy();
      window.__astryxSponsorBlock = null;
    }
    return;
  }

  if (window.__astryxSponsorBlock?.videoID === videoId) return;

  if (window.__astryxSponsorBlock) {
    try {
      window.__astryxSponsorBlock.destroy();
    } catch (_) {}
    window.__astryxSponsorBlock = null;
  }

  if (configRead('enableSponsorBlock')) {
    const handler = new SponsorBlockHandler(videoId);
    window.__astryxSponsorBlock = handler;
    handler.init();
  }
}

window.addEventListener('hashchange', handleRouteChange, false);
handleRouteChange();
