// AstryxTube JSON interception: AdBlock, DeArrow (cached + throttled), Codec filtering, Shorts filter, SponsorBlock overlays & Settings hook.
import { configRead, origJsonParse, origJsonStringify } from '../config.js';
import { ButtonRenderer, SettingActionRenderer, SettingsCategory, timelyAction } from '../utils/ytUI.js';

const DEARROW_API = 'https://sponsor.ajay.app/api/branding?videoID=';
const DEARROW_THUMB_API = 'https://dearrow-thumb.ajay.app/api/v1/getThumbnail';
const DEARROW_CACHE_MAX = 200;
const DEARROW_MAX_CONCURRENT = 6;

const SEGMENT_LABELS = {
  sponsor: 'Sponsor',
  intro: 'Intro',
  outro: 'Outro',
  interaction: 'Interaction Reminder',
  selfpromo: 'Self-Promotion',
  preview: 'Recap / Preview',
  filler: 'Filler',
  music_offtopic: 'Non-Music',
};

// Bounded LRU cache for DeArrow responses (videoID -> { title, timestamp } | null)
const deArrowCache = new Map();
const deArrowInFlight = new Map();
const deArrowQueue = [];
let deArrowActive = 0;

function cacheDeArrow(videoId, entry) {
  if (deArrowCache.size >= DEARROW_CACHE_MAX) {
    const oldestKey = deArrowCache.keys().next().value;
    deArrowCache.delete(oldestKey);
  }
  deArrowCache.set(videoId, entry);
}

function fetchDeArrow(videoId) {
  if (deArrowCache.has(videoId)) {
    return Promise.resolve(deArrowCache.get(videoId));
  }
  if (deArrowInFlight.has(videoId)) {
    return deArrowInFlight.get(videoId);
  }

  const promise = new Promise((resolve) => {
    const run = () => {
      deArrowActive++;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      fetch(`${DEARROW_API}${encodeURIComponent(videoId)}`, { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          let entry = null;
          if (data) {
            let bestTitle = null;
            if (Array.isArray(data.titles) && data.titles.length > 0) {
              const voted = data.titles.reduce((a, b) =>
                (Number.isFinite(a?.votes) ? a.votes : 0) >= (Number.isFinite(b?.votes) ? b.votes : 0) ? a : b
              );
              if (typeof voted?.title === 'string' && voted.title.length > 0 && voted.title.length <= 200) {
                bestTitle = voted.title;
              }
            }
            let bestTimestamp = null;
            if (Array.isArray(data.thumbnails) && data.thumbnails.length > 0) {
              const voted = data.thumbnails.reduce((a, b) =>
                (Number.isFinite(a?.votes) ? a.votes : 0) >= (Number.isFinite(b?.votes) ? b.votes : 0) ? a : b
              );
              if (
                typeof voted?.timestamp === 'number' &&
                Number.isFinite(voted.timestamp) &&
                voted.timestamp >= 0 &&
                !voted.original
              ) {
                bestTimestamp = voted.timestamp;
              }
            }
            if (bestTitle || bestTimestamp !== null) {
              entry = { title: bestTitle, timestamp: bestTimestamp };
            }
          }
          cacheDeArrow(videoId, entry);
          resolve(entry);
        })
        .catch(() => {
          cacheDeArrow(videoId, null);
          resolve(null);
        })
        .finally(() => {
          clearTimeout(timeoutId);
          deArrowInFlight.delete(videoId);
          deArrowActive--;
          const next = deArrowQueue.shift();
          if (next) next();
        });
    };

    if (deArrowActive < DEARROW_MAX_CONCURRENT) {
      run();
    } else {
      deArrowQueue.push(run);
    }
  });

  deArrowInFlight.set(videoId, promise);
  return promise;
}

function applyDeArrowEntry(item, videoId, entry, replaceThumbs) {
  if (!entry) return;
  if (entry.title) {
    if (item.tileRenderer?.metadata?.tileMetadataRenderer?.title) {
      item.tileRenderer.metadata.tileMetadataRenderer.title.simpleText = entry.title;
    } else if (item.lockupViewModel?.metadata?.lockupMetadataViewModel?.title) {
      item.lockupViewModel.metadata.lockupMetadataViewModel.title.content = entry.title;
    }
  }
  if (replaceThumbs && entry.timestamp !== null) {
    const thumbUrl = `${DEARROW_THUMB_API}?videoID=${encodeURIComponent(videoId)}&time=${entry.timestamp}`;
    if (item.tileRenderer?.header?.tileHeaderRenderer?.thumbnail) {
      item.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails = [
        { url: thumbUrl, width: 1280, height: 720 },
      ];
    } else if (item.lockupViewModel?.contentImage?.thumbnailViewModel?.image) {
      item.lockupViewModel.contentImage.thumbnailViewModel.image.sources = [
        { url: thumbUrl, width: 1280, height: 720 },
      ];
    }
  }
}

function getItemVideoId(item) {
  if (item?.tileRenderer) {
    return item.tileRenderer.contentId || item.tileRenderer.onSelectCommand?.watchEndpoint?.videoId || null;
  }
  if (item?.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
    return item.lockupViewModel.contentId || null;
  }
  return null;
}

function isShortItem(item) {
  if (!item) return false;
  if (item.tileRenderer?.tvhtml5ShelfRendererType === 'TVHTML5_TILE_RENDERER_TYPE_SHORTS') return true;
  if (item.tileRenderer?.onSelectCommand?.reelWatchEndpoint) return true;
  if (item.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_SHORT') return true;
  if (item.lockupViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand?.reelWatchEndpoint) return true;
  return false;
}

function processItems(items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs) {
  if (!Array.isArray(items)) return items;

  const filtered = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    if (adBlockEnabled && item.adSlotRenderer) continue;
    if (!shortsEnabled && isShortItem(item)) continue;

    if (deArrowEnabled) {
      const videoId = getItemVideoId(item);
      if (videoId) {
        if (deArrowCache.has(videoId)) {
          applyDeArrowEntry(item, videoId, deArrowCache.get(videoId), deArrowThumbs);
        } else {
          fetchDeArrow(videoId).then((entry) => applyDeArrowEntry(item, videoId, entry, deArrowThumbs));
        }
      }
    }
    filtered.push(item);
  }
  return filtered;
}

function processShelves(shelves, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs) {
  if (!Array.isArray(shelves)) return shelves;

  const kept = [];
  for (let i = 0; i < shelves.length; i++) {
    const entry = shelves[i];
    if (!entry) continue;
    if (adBlockEnabled && entry.adSlotRenderer) continue;
    if (entry.feedNudgeRenderer) continue;

    const shelf = entry.shelfRenderer;
    if (shelf) {
      if (!shortsEnabled && shelf.tvhtml5ShelfRendererType === 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS') {
        continue;
      }
      const list = shelf.content?.horizontalListRenderer;
      if (list?.items) {
        list.items = processItems(list.items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
        if (!shortsEnabled && list.items.length === 0) {
          continue;
        }
      }
    }
    kept.push(entry);
  }
  return kept;
}

function patchSettingsMenu(settingsObject) {
  if (!Array.isArray(settingsObject?.items)) return;
  if (settingsObject.items.some((it) => it?.settingCategoryCollectionRenderer?.categoryId === 'astryxtube_category')) {
    return;
  }
  const openAction = SettingActionRenderer(
    'AstryxTube Settings',
    'astryxtube_open_action',
    {
      customAction: {
        action: 'AT_SETTINGS_SHOW',
        parameters: [],
      },
    },
    'AdBlock, SponsorBlock, DeArrow, Quality, Codec, Speed & Shorts',
    'https://www.gstatic.com/ytlr/img/parent_code.png'
  );
  settingsObject.items.unshift(SettingsCategory('astryxtube_category', [openAction]));
}

function patchJsonParse() {
  const patchedParse = function () {
    const r = origJsonParse.apply(this, arguments);
    if (!r || typeof r !== 'object') return r;

    try {
      const adBlockEnabled = configRead('enableAdBlock');
      const shortsEnabled = configRead('enableShorts');
      const deArrowEnabled = configRead('enableDeArrow');
      const deArrowThumbs = deArrowEnabled && configRead('enableDeArrowThumbnails');

      // 1. Ad removal on player payloads
      if (adBlockEnabled) {
        if (r.adPlacements) r.adPlacements = [];
        if (r.playerAds) r.playerAds = false;
        if (r.adSlots) r.adSlots = [];
        if (!Array.isArray(r) && Array.isArray(r.entries)) {
          r.entries = r.entries.filter((elm) => !elm?.command?.reelWatchEndpoint?.adClientParams?.isAd);
        }
      }

      // 2. Hardcoded clean playback defaults: suppress paid promo overlay & "Are you still watching?"
      if (r.paidContentOverlay) {
        r.paidContentOverlay = null;
      }
      if (Array.isArray(r.messages)) {
        r.messages = r.messages.filter((msg) => !msg?.youThereRenderer);
      }

      // 3. Preferred video codec filtering (fixed key mismatch + null safety)
      if (Array.isArray(r.streamingData?.adaptiveFormats)) {
        const preferredCodec = configRead('preferredVideoCodec');
        if (preferredCodec && preferredCodec !== 'any') {
          const hasPreferred = r.streamingData.adaptiveFormats.some(
            (fmt) => typeof fmt?.mimeType === 'string' && fmt.mimeType.startsWith('video/') && fmt.mimeType.includes(preferredCodec)
          );
          if (hasPreferred) {
            r.streamingData.adaptiveFormats = r.streamingData.adaptiveFormats.filter((fmt) => {
              const mime = fmt?.mimeType;
              if (typeof mime !== 'string') return true;
              if (mime.startsWith('audio/')) return true;
              return mime.includes(preferredCodec);
            });
          }
        }
      }

      // 4. Browse shelves, continuations, and secondary nav tabs
      const tvSectionList = r.contents?.tvBrowseRenderer?.content?.tvSurfaceContentRenderer?.content?.sectionListRenderer;
      if (tvSectionList?.contents) {
        tvSectionList.contents = processShelves(
          tvSectionList.contents,
          adBlockEnabled,
          shortsEnabled,
          deArrowEnabled,
          deArrowThumbs
        );
      }

      if (r.contents?.sectionListRenderer?.contents) {
        r.contents.sectionListRenderer.contents = processShelves(
          r.contents.sectionListRenderer.contents,
          adBlockEnabled,
          shortsEnabled,
          deArrowEnabled,
          deArrowThumbs
        );
      }

      if (r.continuationContents?.sectionListContinuation?.contents) {
        r.continuationContents.sectionListContinuation.contents = processShelves(
          r.continuationContents.sectionListContinuation.contents,
          adBlockEnabled,
          shortsEnabled,
          deArrowEnabled,
          deArrowThumbs
        );
      }

      if (r.continuationContents?.horizontalListContinuation?.items) {
        r.continuationContents.horizontalListContinuation.items = processItems(
          r.continuationContents.horizontalListContinuation.items,
          adBlockEnabled,
          shortsEnabled,
          deArrowEnabled,
          deArrowThumbs
        );
      }

      const secondarySections = r.contents?.tvBrowseRenderer?.content?.tvSecondaryNavRenderer?.sections;
      if (Array.isArray(secondarySections)) {
        for (let i = 0; i < secondarySections.length; i++) {
          const tabs = secondarySections[i]?.tvSecondaryNavSectionRenderer?.tabs;
          if (!Array.isArray(tabs)) continue;
          for (let j = 0; j < tabs.length; j++) {
            const sl = tabs[j]?.tabRenderer?.content?.tvSurfaceContentRenderer?.content?.sectionListRenderer;
            if (sl?.contents) {
              sl.contents = processShelves(
                sl.contents,
                adBlockEnabled,
                shortsEnabled,
                deArrowEnabled,
                deArrowThumbs
              );
            }
          }
        }
      }

      // 5. Watch-next pivot shelf cleanup (strip sign-in alerts, ads, shorts)
      const watchPivot = r.contents?.singleColumnWatchNextResults?.pivot?.sectionListRenderer;
      if (watchPivot?.contents) {
        watchPivot.contents = watchPivot.contents.filter((elm) => !elm?.alertWithActionsRenderer);
        watchPivot.contents = processShelves(
          watchPivot.contents,
          adBlockEnabled,
          shortsEnabled,
          deArrowEnabled,
          deArrowThumbs
        );
      }

      // 6. Inject AstryxTube entry into YouTube TV Settings menu
      if (
        r.title?.runs &&
        Array.isArray(r.items) &&
        r.items.some((it) => it?.settingCategoryCollectionRenderer)
      ) {
        patchSettingsMenu(r);
      }

      // 7. Player timely overlays (strip shopping/NFL clutter + add manual SponsorBlock skip prompts)
      const overlay = r.playerOverlays?.playerOverlayRenderer;
      if (overlay) {
        if (Array.isArray(overlay.timelyActionRenderers)) {
          overlay.timelyActionRenderers = overlay.timelyActionRenderers.filter((a) => {
            const type = a?.timelyActionRenderer?.type;
            return type !== 'TIMELY_ACTION_TYPE_SHOPPING' && type !== 'TIMELY_ACTION_TYPE_NFL_WATERMARK';
          });
        } else {
          overlay.timelyActionRenderers = [];
        }

        const manualSkips = configRead('sponsorBlockManualSkips');
        const sbSegments = window.__astryxSponsorBlock?.segments;
        if (configRead('enableSponsorBlock') && Array.isArray(manualSkips) && manualSkips.length > 0 && Array.isArray(sbSegments)) {
          for (const segment of sbSegments) {
            if (
              typeof segment?.category === 'string' &&
              Object.hasOwn(SEGMENT_LABELS, segment.category) &&
              manualSkips.includes(segment.category) &&
              Array.isArray(segment.segment) &&
              Number.isFinite(segment.segment[0]) &&
              Number.isFinite(segment.segment[1])
            ) {
              const label = SEGMENT_LABELS[segment.category];
              overlay.timelyActionRenderers.push(
                timelyAction(
                  `Skip ${label}`,
                  'SKIP_NEXT',
                  {
                    clickTrackingParams: null,
                    showEngagementPanelEndpoint: {
                      customAction: {
                        action: 'SKIP',
                        parameters: { time: segment.segment[1] },
                      },
                    },
                  },
                  segment.segment[0] * 1000,
                  Math.max(1000, (segment.segment[1] - segment.segment[0]) * 1000)
                )
              );
            }
          }
        }
      }

      // 8. SponsorBlock highlight jump button
      const promoted = r.transportControls?.transportControlsRenderer?.promotedActions;
      if (Array.isArray(promoted) && configRead('enableSponsorBlock') && configRead('enableSponsorBlockHighlight')) {
        const sbSegments = window.__astryxSponsorBlock?.segments;
        const highlight = Array.isArray(sbSegments) ? sbSegments.find((s) => s.category === 'poi_highlight') : null;
        if (highlight) {
          promoted.push({
            type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPONSORBLOCK_HIGHLIGHT',
            button: {
              buttonRenderer: ButtonRenderer(false, 'Skip to Highlight', 'SKIP_NEXT', {
                clickTrackingParams: null,
                customAction: {
                  action: 'SKIP',
                  parameters: { time: highlight.segment[0] },
                },
              }),
            },
          });
        }
      }
    } catch (err) {
      console.error('[AstryxTube] JSON hook error:', err);
    }

    return r;
  };

  const patchedStringify = function (value, replacer, space) {
    if (
      value &&
      typeof value === 'object' &&
      value.playbackContext?.contentPlaybackContext &&
      !value.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd &&
      configRead('enableAdBlock')
    ) {
      // Shallow clone only along the playbackContext path (no recursive JSON.parse!)
      const patched = {
        ...value,
        playbackContext: {
          ...value.playbackContext,
          contentPlaybackContext: {
            ...value.playbackContext.contentPlaybackContext,
            isInlinePlaybackNoAd: true,
          },
        },
      };
      return origJsonStringify.call(this, patched, replacer, space);
    }
    return origJsonStringify.call(this, value, replacer, space);
  };

  JSON.parse = patchedParse;
  JSON.stringify = patchedStringify;
  window.JSON.parse = patchedParse;
  window.JSON.stringify = patchedStringify;
  rebindYttvJson();
}

export function rebindYttvJson() {
  if (!window._yttv) return;
  for (const key in window._yttv) {
    if (window._yttv[key]?.JSON?.parse && window._yttv[key].JSON.parse !== JSON.parse) {
      window._yttv[key].JSON.parse = JSON.parse;
    }
  }
}

patchJsonParse();
