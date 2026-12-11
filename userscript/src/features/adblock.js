// AstryxTube JSON interception: AdBlock, DeArrow (cached + throttled), Codec filtering, Shorts filter, SponsorBlock overlays & Settings hook.
import { configRead, origJsonParse, origJsonStringify } from '../config.js';
import { ButtonRenderer, SettingActionRenderer, SettingsCategory, timelyAction } from '../utils/ytUI.js';

const DEARROW_API = 'https://sponsor.ajay.app/api/branding?videoID=';
const DEARROW_THUMB_API = 'https://dearrow-thumb.ajay.app/api/v1/getThumbnail';
const DEARROW_CACHE_MAX = 200;
const DEARROW_MAX_CONCURRENT = 2;
const DEARROW_DEFER_MS = 1500;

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
let deArrowDeferTimer = null;

function isVideoLoadingOrSeeking() {
  const v = document.querySelector('video');
  return Boolean(v && !v.paused && !v.ended && (v.seeking || v.readyState < 3));
}

function drainDeArrowQueue() {
  if (deArrowQueue.length === 0 || deArrowActive >= DEARROW_MAX_CONCURRENT) {
    return;
  }
  if (isVideoLoadingOrSeeking()) {
    if (!deArrowDeferTimer) {
      deArrowDeferTimer = setTimeout(() => {
        deArrowDeferTimer = null;
        drainDeArrowQueue();
      }, DEARROW_DEFER_MS);
    }
    return;
  }
  while (deArrowActive < DEARROW_MAX_CONCURRENT && deArrowQueue.length > 0) {
    const next = deArrowQueue.shift();
    if (next) next();
  }
}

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
          drainDeArrowQueue();
        });
    };

    deArrowQueue.push(run);
    drainDeArrowQueue();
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

function hasReelWatchEndpoint(cmd, depth = 0) {
  if (!cmd || typeof cmd !== 'object' || depth > 4) return false;
  if (cmd.reelWatchEndpoint) return true;
  if (cmd.browseEndpoint?.browseId === 'FEshorts') return true;
  if (
    typeof cmd.browseEndpoint?.params === 'string' &&
    cmd.browseEndpoint.params.startsWith('EgZzaG9ydH')
  ) {
    return true;
  }
  if (cmd.innertubeCommand && hasReelWatchEndpoint(cmd.innertubeCommand, depth + 1)) return true;
  if (cmd.command && hasReelWatchEndpoint(cmd.command, depth + 1)) return true;
  const cmds = cmd.commandExecutorCommand?.commands;
  if (Array.isArray(cmds)) {
    for (let i = 0; i < cmds.length; i++) {
      if (hasReelWatchEndpoint(cmds[i], depth + 1)) return true;
    }
  }
  return false;
}

function isShortItem(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.shortsLockupViewModel || item.reelItemRenderer) return true;
  if (item.richItemRenderer?.content && isShortItem(item.richItemRenderer.content)) return true;

  const tile = item.tileRenderer;
  if (tile) {
    if (
      tile.style === 'TILE_STYLE_YTLR_SHORTS' ||
      tile.contentType === 'TILE_CONTENT_TYPE_SHORTS' ||
      tile.tvhtml5ShelfRendererType === 'TVHTML5_TILE_RENDERER_TYPE_SHORTS'
    ) {
      return true;
    }
    const aspect = tile.header?.tileHeaderRenderer?.aspectRatio;
    if (
      aspect === 'TILE_HEADER_ASPECT_RATIO_SHORT' ||
      aspect === 'TILE_HEADER_ASPECT_RATIO_SHORT_CUSTOM_THUMBNAIL'
    ) {
      return true;
    }
    if (hasReelWatchEndpoint(tile.onSelectCommand)) return true;
  }

  const lockup = item.lockupViewModel;
  if (lockup) {
    if (
      lockup.contentType === 'LOCKUP_CONTENT_TYPE_SHORT' ||
      lockup.contentType === 'LOCKUP_CONTENT_TYPE_SHORTS'
    ) {
      return true;
    }
    if (hasReelWatchEndpoint(lockup.rendererContext?.commandContext?.onTap)) {
      return true;
    }
    const overlays = lockup.contentImage?.thumbnailViewModel?.overlays;
    if (Array.isArray(overlays)) {
      for (let i = 0; i < overlays.length; i++) {
        const badges = overlays[i]?.thumbnailBottomOverlayViewModel?.badges;
        if (!Array.isArray(badges)) continue;
        for (let j = 0; j < badges.length; j++) {
          const sources = badges[j]?.thumbnailBadgeViewModel?.icon?.sources;
          if (
            Array.isArray(sources) &&
            sources.some(
              (s) =>
                typeof s?.clientResource?.imageName === 'string' &&
                s.clientResource.imageName.includes('SHORTS')
            )
          ) {
            return true;
          }
        }
      }
    }
  }

  if (item.gridVideoRenderer && hasReelWatchEndpoint(item.gridVideoRenderer.navigationEndpoint)) {
    return true;
  }
  if (item.videoRenderer && hasReelWatchEndpoint(item.videoRenderer.navigationEndpoint)) {
    return true;
  }

  return false;
}

function isShortShelfEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.reelShelfRenderer) return true;

  const richShelf = entry.richSectionRenderer?.content?.richShelfRenderer;
  if (richShelf) {
    if (richShelf.isShorts) return true;
    if (typeof richShelf.icon?.iconType === 'string' && richShelf.icon.iconType.includes('SHORTS')) {
      return true;
    }
  }

  const shelf = entry.shelfRenderer;
  if (shelf) {
    if (typeof shelf.tvhtml5ShelfRendererType === 'string' && shelf.tvhtml5ShelfRendererType.includes('SHORTS')) {
      return true;
    }
    if (typeof shelf.icon?.iconType === 'string' && shelf.icon.iconType.includes('SHORTS')) {
      return true;
    }
    const headerIcon = shelf.headerRenderer?.shelfHeaderRenderer?.icon?.iconType;
    if (typeof headerIcon === 'string' && headerIcon.includes('SHORTS')) {
      return true;
    }
    if (shelf.content?.gridRenderer?.style === 'GRID_STYLE_TYPE_SHORTS') {
      return true;
    }
  }

  if (entry.gridRenderer?.style === 'GRID_STYLE_TYPE_SHORTS') {
    return true;
  }

  return false;
}

function isShortGuideEntry(entry) {
  const ge = entry?.guideEntryRenderer;
  if (!ge) return false;
  if (hasReelWatchEndpoint(ge.navigationEndpoint)) return true;
  const icon = ge.icon?.iconType;
  if (typeof icon === 'string' && icon.includes('SHORTS')) return true;
  return false;
}

function isShortTab(tab) {
  const tr = tab?.tabRenderer;
  if (!tr) return false;
  if (hasReelWatchEndpoint(tr.endpoint)) return true;
  if (tr.tabIdentifier === 'FEshorts') return true;
  const icon = tr.icon?.iconType;
  if (typeof icon === 'string' && icon.includes('SHORTS')) return true;
  // Base64 protobuf prefix for channel Shorts tab ("\x12\x06shorts" -> "EgZzaG9ydH")
  const params = tr.endpoint?.browseEndpoint?.params;
  if (typeof params === 'string' && params.startsWith('EgZzaG9ydH')) return true;
  return false;
}

function applyDeArrowToItem(item, deArrowThumbs) {
  const videoId = getItemVideoId(item);
  if (!videoId) return;
  if (deArrowCache.has(videoId)) {
    applyDeArrowEntry(item, videoId, deArrowCache.get(videoId), deArrowThumbs);
  } else {
    fetchDeArrow(videoId).then((entry) => applyDeArrowEntry(item, videoId, entry, deArrowThumbs));
  }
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
      applyDeArrowToItem(item, deArrowThumbs);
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
    if (!shortsEnabled && isShortShelfEntry(entry)) continue;

    const shelf = entry.shelfRenderer;
    if (shelf) {
      const list = shelf.content?.horizontalListRenderer;
      if (Array.isArray(list?.items)) {
        const origLen = list.items.length;
        list.items = processItems(list.items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
        if (!shortsEnabled && origLen > 0 && list.items.length === 0) {
          continue;
        }
      }
      const grid = shelf.content?.gridRenderer;
      if (Array.isArray(grid?.items)) {
        const origLen = grid.items.length;
        grid.items = processItems(grid.items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
        if (!shortsEnabled && origLen > 0 && grid.items.length === 0) {
          continue;
        }
      }
    }

    if (entry.gridRenderer && Array.isArray(entry.gridRenderer.items)) {
      const origLen = entry.gridRenderer.items.length;
      entry.gridRenderer.items = processItems(
        entry.gridRenderer.items,
        adBlockEnabled,
        shortsEnabled,
        deArrowEnabled,
        deArrowThumbs
      );
      if (!shortsEnabled && origLen > 0 && entry.gridRenderer.items.length === 0) {
        continue;
      }
    }

    if (Array.isArray(entry.clusterShelfRenderer?.clusters)) {
      const clusters = entry.clusterShelfRenderer.clusters;
      for (let c = 0; c < clusters.length; c++) {
        const cl = clusters[c];
        if (Array.isArray(cl?.items)) {
          cl.items = processItems(cl.items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
        }
      }
    }

    kept.push(entry);
  }
  return kept;
}

function processSurfaceContent(content, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs) {
  if (!content || typeof content !== 'object') return;
  if (content.sectionListRenderer?.contents) {
    content.sectionListRenderer.contents = processShelves(
      content.sectionListRenderer.contents,
      adBlockEnabled,
      shortsEnabled,
      deArrowEnabled,
      deArrowThumbs
    );
  }
  if (content.gridRenderer) {
    if (!shortsEnabled && content.gridRenderer.style === 'GRID_STYLE_TYPE_SHORTS') {
      content.gridRenderer.items = [];
      if (content.gridRenderer.continuations) {
        content.gridRenderer.continuations = [];
      }
    } else if (Array.isArray(content.gridRenderer.items)) {
      content.gridRenderer.items = processItems(
        content.gridRenderer.items,
        adBlockEnabled,
        shortsEnabled,
        deArrowEnabled,
        deArrowThumbs
      );
    }
  }
}

function processContinuationItems(items, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs) {
  if (!Array.isArray(items)) return items;

  const kept = [];
  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (!entry) continue;
    if (adBlockEnabled && entry.adSlotRenderer) continue;
    if (entry.feedNudgeRenderer) continue;
    if (!shortsEnabled && (isShortItem(entry) || isShortShelfEntry(entry))) continue;

    if (entry.shelfRenderer || entry.gridRenderer || entry.clusterShelfRenderer) {
      const processed = processShelves([entry], adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
      if (processed.length > 0) kept.push(processed[0]);
      continue;
    }

    if (deArrowEnabled) {
      applyDeArrowToItem(entry, deArrowThumbs);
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
    'AdBlock, SponsorBlock, DeArrow, Quality, Codec, 120fps, FPS Overlay, Speed, Clock & Shorts',
    'https://www.gstatic.com/ytlr/img/parent_code.png'
  );
  settingsObject.items.unshift(SettingsCategory('astryxtube_category', [openAction]));
}

const processedPayloads = new WeakSet();

function processResponseActions(actions, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs) {
  if (!Array.isArray(actions)) return;
  for (let i = 0; i < actions.length; i++) {
    const act = actions[i];
    if (!act || typeof act !== 'object') continue;
    if (act.appendContinuationItemsAction?.continuationItems) {
      act.appendContinuationItemsAction.continuationItems = processContinuationItems(
        act.appendContinuationItemsAction.continuationItems,
        adBlockEnabled,
        shortsEnabled,
        deArrowEnabled,
        deArrowThumbs
      );
    }
    if (act.reloadContinuationItemsCommand?.continuationItems) {
      act.reloadContinuationItemsCommand.continuationItems = processContinuationItems(
        act.reloadContinuationItemsCommand.continuationItems,
        adBlockEnabled,
        shortsEnabled,
        deArrowEnabled,
        deArrowThumbs
      );
    }
  }
}

export function filterYouTubeResponse(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || processedPayloads.has(r)) {
    return r;
  }
  processedPayloads.add(r);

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
      if (Array.isArray(r.entries)) {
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

    // 3. 120fps gate & preferred video codec filtering (fixed key mismatch + null safety)
    if (Array.isArray(r.streamingData?.adaptiveFormats)) {
      if (configRead('enable120Fps') === false) {
        const hasStandardFps = r.streamingData.adaptiveFormats.some(
          (fmt) =>
            typeof fmt?.mimeType === 'string' &&
            fmt.mimeType.startsWith('video/') &&
            !(Number(fmt?.fps) > 62)
        );
        if (hasStandardFps) {
          r.streamingData.adaptiveFormats = r.streamingData.adaptiveFormats.filter((fmt) => {
            const mime = fmt?.mimeType;
            if (typeof mime !== 'string' || !mime.startsWith('video/')) return true;
            return !(Number(fmt?.fps) > 62);
          });
        }
      }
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

    // 4. Browse shelves, grids, continuations, actions, secondary nav tabs, and guide sidebar
    const tvSurfaceContent = r.contents?.tvBrowseRenderer?.content?.tvSurfaceContentRenderer?.content;
    if (tvSurfaceContent) {
      processSurfaceContent(tvSurfaceContent, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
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

    if (r.continuationContents?.tvSurfaceContentContinuation?.content) {
      processSurfaceContent(
        r.continuationContents.tvSurfaceContentContinuation.content,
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

    if (r.continuationContents?.gridContinuation?.items) {
      r.continuationContents.gridContinuation.items = processItems(
        r.continuationContents.gridContinuation.items,
        adBlockEnabled,
        shortsEnabled,
        deArrowEnabled,
        deArrowThumbs
      );
    }

    if (r.onResponseReceivedActions) {
      processResponseActions(r.onResponseReceivedActions, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
    }
    if (r.onResponseReceivedCommands) {
      processResponseActions(r.onResponseReceivedCommands, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
    }
    if (r.onResponseReceivedEndpoints) {
      processResponseActions(r.onResponseReceivedEndpoints, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
    }
    if (r.onResponseReceivedCommand) {
      processResponseActions([r.onResponseReceivedCommand], adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
    }

    const secondarySections = r.contents?.tvBrowseRenderer?.content?.tvSecondaryNavRenderer?.sections;
    if (Array.isArray(secondarySections)) {
      for (let i = 0; i < secondarySections.length; i++) {
        const sec = secondarySections[i]?.tvSecondaryNavSectionRenderer;
        if (!Array.isArray(sec?.tabs)) continue;
        if (!shortsEnabled && sec.tabs.length > 1) {
          sec.tabs = sec.tabs.filter((tab) => tab?.tabRenderer?.selected || !isShortTab(tab));
        }
        for (let j = 0; j < sec.tabs.length; j++) {
          const tabContent = sec.tabs[j]?.tabRenderer?.content?.tvSurfaceContentRenderer?.content;
          if (tabContent) {
            processSurfaceContent(tabContent, adBlockEnabled, shortsEnabled, deArrowEnabled, deArrowThumbs);
          }
        }
      }
    }

    // 4b. Guide / Sidebar Shorts entry + launchToShorts startup resume suppression
    if (!shortsEnabled) {
      if (Array.isArray(r.items)) {
        for (let i = 0; i < r.items.length; i++) {
          const section = r.items[i]?.guideSectionRenderer;
          if (!Array.isArray(section?.items)) continue;
          section.items = section.items.filter((entry) => !isShortGuideEntry(entry));
        }
      }
      if (Array.isArray(r.startupBehaviours)) {
        r.startupBehaviours = r.startupBehaviours.filter(
          (b) => !b?.launchToShorts && !hasReelWatchEndpoint(b?.launchToShorts?.resumeToShorts)
        );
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
}

function patchJsonParse() {
  const patchedParse = function () {
    const r = origJsonParse.apply(this, arguments);
    return filterYouTubeResponse(r);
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

  // Also intercept fetch() Response.prototype.json() in case any endpoint bypasses window.JSON.parse
  if (typeof Response !== 'undefined' && Response.prototype?.json && !Response.prototype.json.__astryxPatched) {
    const origRespJson = Response.prototype.json;
    const patchedRespJson = function () {
      return origRespJson.apply(this, arguments).then((data) => filterYouTubeResponse(data));
    };
    patchedRespJson.__astryxPatched = true;
    Response.prototype.json = patchedRespJson;
  }

  // Also filter YouTube TV's inline <head> pendingEarlyBrowse response if it resolved before userscript ran
  if (window.pendingEarlyBrowse && typeof window.pendingEarlyBrowse.then === 'function') {
    window.pendingEarlyBrowse = window.pendingEarlyBrowse.then((res) => {
      if (res && typeof res === 'object' && res.response) {
        filterYouTubeResponse(res.response);
      }
      return res;
    });
  }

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
