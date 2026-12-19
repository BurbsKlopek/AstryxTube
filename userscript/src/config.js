// AstryxTube minimalist configuration store (uses unpatched JSON to avoid hook recursion).

const CONFIG_KEY = 'astryxtube-config';
const LEGACY_CONFIG_KEY = 'ytaf-configuration';

export const origJsonParse = JSON.parse;
export const origJsonStringify = JSON.stringify;

const defaultConfig = Object.freeze({
  enableAdBlock: true,
  enableSponsorBlock: true,
  enableSponsorBlockToasts: true,
  sponsorBlockManualSkips: ['intro', 'outro', 'filler'],
  enableSponsorBlockSponsor: true,
  enableSponsorBlockIntro: true,
  enableSponsorBlockOutro: true,
  enableSponsorBlockInteraction: true,
  enableSponsorBlockSelfPromo: true,
  enableSponsorBlockPreview: true,
  enableSponsorBlockMusicOfftopic: true,
  enableSponsorBlockFiller: false,
  enableSponsorBlockHighlight: true,
  enableDeArrow: true,
  enableDeArrowThumbnails: false,
  preferredVideoQuality: 'auto',
  preferredVideoCodec: 'any',
  videoSpeed: 1,
  speedSettingsIncrement: 0.25,
  enableShorts: true,
  enableGlassTheme: true,
  enableFpsOverlay: false,
  enable120Fps: true,
  enableClock: false,
  isClock12HourFormat: false,
  clockShowSeconds: false,
  clockHideWhenVideoPlaying: false,
  captionStyleSettings: null,
  captionRawKeyBackups: {},
});

function loadConfig() {
  try {
    const raw =
      window.localStorage.getItem(CONFIG_KEY) ??
      window.localStorage.getItem(LEGACY_CONFIG_KEY);
    if (raw) {
      const parsed = origJsonParse(raw);
      if (parsed && typeof parsed === 'object') {
        const merged = { ...defaultConfig };
        for (const key of Object.keys(defaultConfig)) {
          if (parsed[key] !== undefined) {
            merged[key] = parsed[key];
          }
        }
        // Migrate old upstream misnamed key if present
        if (
          parsed.preferredVideoCodec === undefined &&
          typeof parsed.videoPreferredCodec === 'string'
        ) {
          merged.preferredVideoCodec = parsed.videoPreferredCodec;
        }
        return merged;
      }
    }
  } catch (_) {}
  return { ...defaultConfig, sponsorBlockManualSkips: [...defaultConfig.sponsorBlockManualSkips], captionRawKeyBackups: {} };
}

const localConfig = loadConfig();

const listeners = new Set();

export const configChangeEmitter = {
  addListener(callback) {
    listeners.add(callback);
  },
  removeListener(callback) {
    listeners.delete(callback);
  },
};

export function isKnownConfigKey(key) {
  return typeof key === 'string' && Object.hasOwn(defaultConfig, key);
}

export function configRead(key) {
  if (!isKnownConfigKey(key)) return undefined;
  if (localConfig[key] === undefined) {
    localConfig[key] = defaultConfig[key];
  }
  return localConfig[key];
}

export function configWrite(key, value) {
  if (!isKnownConfigKey(key)) return;
  localConfig[key] = value;
  try {
    window.localStorage.setItem(CONFIG_KEY, origJsonStringify(localConfig));
  } catch (_) {}
  for (const cb of listeners) {
    try {
      cb(key, value);
    } catch (_) {}
  }
}
