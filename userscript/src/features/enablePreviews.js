// Enable native YouTube TV previews (bounded retry, zero polling leak).

let attempts = 0;

function enableNativePreviews() {
  if (!window._yttv) {
    if (++attempts < 25) setTimeout(enableNativePreviews, 250);
    return;
  }
  try {
    for (const val of Object.values(window._yttv)) {
      if (val instanceof Map && val.has('ENABLE_PREVIEWS_WITH_SOUND')) {
        val.set('ENABLE_PREVIEWS_WITH_SOUND', true);
        return;
      }
    }
  } catch (_) {}
}

if (document.readyState === 'complete') {
  enableNativePreviews();
} else {
  window.addEventListener('load', enableNativePreviews, { once: true });
}
