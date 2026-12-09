// Certified TCL Smart TV Pro User-Agent fallback if YouTube ever displays an unsupported-device gate.

const TCL_CERTIFIED_UA =
  'Mozilla/5.0 (Linux armeabi-v7a; Android 12) Cobalt/25.lts.30.1034958-gold (unlike Gecko) v8/8.8.278.17-jit gles Starboard/15, TCL_ATV_merak_2023/STT2.221228.001 (TCL, Smart TV Pro) com.google.android.youtube.tv/5.30.301';

const RETRY_GUARD_KEY = 'astryxtube-ua-fallback-tried';

function isValidUserAgent(ua) {
  return typeof ua === 'string' && ua.length > 0 && ua.length <= 512 && /^[\x20-\x7E]+$/.test(ua);
}

function checkUnsupportedGate() {
  if (
    document.querySelector('.content-container') &&
    window.h5vcc?.astryxtube?.SetUserAgent &&
    !window.sessionStorage.getItem(RETRY_GUARD_KEY)
  ) {
    try {
      window.sessionStorage.setItem(RETRY_GUARD_KEY, '1');
      const rawSaved = window.localStorage.getItem('astryxtube-ua');
      const saved = isValidUserAgent(rawSaved) ? rawSaved : TCL_CERTIFIED_UA;
      window.localStorage.setItem('astryxtube-ua', saved);
      window.h5vcc.astryxtube.SetUserAgent(saved);
      location.reload();
    } catch (_) {}
  }
}

checkUnsupportedGate();
