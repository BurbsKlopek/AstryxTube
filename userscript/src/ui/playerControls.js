// Zero-dependency player toolbar customizer for AstryxTube.
// Replaces esprima+estraverse (~300KB AST parser) with a one-time cached property scanner.
import { ButtonRenderer } from '../utils/ytUI.js';

let cachedPropNames = null;

/**
 * Extracts `this.<prop> = <expr>` top-level property assignments from a constructor's
 * stringified source once and caches the matching obfuscated method names.
 */
function scanAssignedMethods(src) {
  const assignments = [];
  const regex = /this\.([A-Za-z0-9_$]+)\s*=\s*/g;
  let match;
  while ((match = regex.exec(src)) !== null) {
    const prop = match[1];
    const startIdx = regex.lastIndex;
    // Scan forward balancing (), {}, [] until ';' or unnested newline/brace end
    let depthParen = 0;
    let depthBrace = 0;
    let depthBracket = 0;
    let inStr = null;
    let escaped = false;
    let endIdx = startIdx;

    for (let i = startIdx; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === inStr) {
          inStr = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '(') depthParen++;
      else if (ch === ')') {
        if (depthParen === 0) { endIdx = i; break; }
        depthParen--;
      } else if (ch === '{') depthBrace++;
      else if (ch === '}') {
        if (depthBrace === 0) { endIdx = i; break; }
        depthBrace--;
      } else if (ch === '[') depthBracket++;
      else if (ch === ']') {
        if (depthBracket === 0) { endIdx = i; break; }
        depthBracket--;
      } else if (depthParen === 0 && depthBrace === 0 && depthBracket === 0 && (ch === ';' || ch === ',')) {
        endIdx = i;
        break;
      }
      endIdx = i + 1;
    }

    assignments.push({ prop, rhs: src.slice(startIdx, endIdx) });
  }

  let engagementProp = null;
  let prevProp = null;
  let nextProp = null;

  for (const { prop, rhs } of assignments) {
    if (!engagementProp && rhs.includes('props.data.engagementActions')) {
      engagementProp = prop;
    }
    if (rhs.includes('skipNextButton') && rhs.includes('skipPreviousButton')) {
      const nextIdx = rhs.indexOf('skipNextButton');
      const prevIdx = rhs.indexOf('skipPreviousButton');
      if (prevIdx > nextIdx && !prevProp) {
        prevProp = prop;
      } else if (nextIdx > prevIdx && !nextProp) {
        nextProp = prop;
      }
    }
  }

  return { engagementProp, prevProp, nextProp };
}

const REMOVED_ENGAGEMENT_TYPES = new Set([
  'TRANSPORT_CONTROLS_BUTTON_TYPE_SUPER_THANKS',
  'TRANSPORT_CONTROLS_BUTTON_TYPE_SHOPPING',
  'TRANSPORT_CONTROLS_BUTTON_TYPE_YOUCHAT_BUTTON',
]);

let patchAttempts = 0;

function applyPlayerControlPatches() {
  if (!window._yttv || !document.querySelector('video')) {
    if (++patchAttempts < 80) setTimeout(applyPlayerControlPatches, 250);
    return;
  }

  const targetKey = Object.keys(window._yttv).find(
    (key) =>
      typeof window._yttv[key] === 'function' &&
      window._yttv[key].toString().includes('TRANSPORT_CONTROLS_BUTTON_TYPE_FEATURED_ACTION')
  );

  if (!targetKey) {
    if (++patchAttempts < 80) setTimeout(applyPlayerControlPatches, 250);
    return;
  }

  const origCtor = window._yttv[targetKey];
  if (origCtor.__astryxPatched) return;

  const src = origCtor.toString();
  const isClass = /^class\s/.test(src);
  cachedPropNames = scanAssignedMethods(src);

  function AstryxPlayerActionsContainer(...args) {
    if (!(this instanceof AstryxPlayerActionsContainer)) {
      if (isClass) return Reflect.construct(origCtor, args, AstryxPlayerActionsContainer);
      return origCtor.apply(this, args);
    }

    const inst = isClass
      ? Reflect.construct(origCtor, args, AstryxPlayerActionsContainer)
      : (origCtor.apply(this, args), this);

    try {
      const { engagementProp, prevProp, nextProp } = cachedPropNames;

      if (engagementProp && typeof inst[engagementProp] === 'function') {
        const origEngagement = inst[engagementProp];
        inst[engagementProp] = function (...eArgs) {
          const res = origEngagement.apply(this, eArgs);
          if (!Array.isArray(res)) return res;

          const cleaned = res.filter((item) => !REMOVED_ENGAGEMENT_TYPES.has(item?.type));
          if (!cleaned.some((item) => item?.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED')) {
            cleaned.push({
              type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED',
              button: {
                buttonRenderer: ButtonRenderer(false, 'Playback Speed', 'SPEEDOMETER', {
                  customAction: { action: 'AT_SPEED_SETTINGS_SHOW' },
                }),
              },
            });
          }
          return cleaned;
        };
      }

      if (prevProp && nextProp) {
        inst[prevProp] = function () {
          return ButtonRenderer(false, 'Previous', 'SKIP_PREVIOUS', {
            signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' },
          });
        };
        inst[nextProp] = function () {
          return ButtonRenderer(false, 'Next', 'SKIP_NEXT', {
            signalAction: { signal: 'PLAYER_PLAY_NEXT' },
          });
        };
      }
    } catch (_) {}

    return inst;
  }

  AstryxPlayerActionsContainer.prototype = origCtor.prototype;
  AstryxPlayerActionsContainer.__astryxPatched = true;
  window._yttv[targetKey] = AstryxPlayerActionsContainer;
}

if (document.readyState === 'complete' || document.readyState === 'interactive') {
  applyPlayerControlPatches();
} else {
  window.addEventListener('DOMContentLoaded', applyPlayerControlPatches, { once: true });
}
