// AstryxTube command interceptor & custom action dispatcher.
import { configChangeEmitter, configWrite, configRead, isKnownConfigKey } from './config.js';
import showAstryxSettings, { optionShow } from './ui/settings.js';
import { speedSettings } from './ui/speedUI.js';
import { buttonItem, showToast } from './utils/ytUI.js';
import resolveCommand, { findRouterHost } from './utils/router.js';

let shortsReloadTimer = null;
configChangeEmitter.addListener((key, value) => {
  if (key !== 'enableShorts') return;
  queueMicrotask(() => {
    showToast(
      'AstryxTube',
      value ? 'YouTube Shorts enabled — reloading...' : 'YouTube Shorts hidden — reloading...'
    );
  });
  if (shortsReloadTimer) clearTimeout(shortsReloadTimer);
  shortsReloadTimer = setTimeout(() => {
    shortsReloadTimer = null;
    if (findRouterHost()) {
      resolveCommand({ signalAction: { signal: 'RELOAD_PAGE' } });
    } else {
      window.location.reload();
    }
  }, 550);
});

function dispatchCustomAction(action, parameters) {
  switch (action) {
    case 'SETTINGS_UPDATE':
      showAstryxSettings(true, parameters);
      break;
    case 'OPTIONS_SHOW':
      optionShow(parameters, Boolean(parameters?.update));
      break;
    case 'AT_SETTINGS_SHOW':
      showAstryxSettings(false);
      break;
    case 'AT_SPEED_SETTINGS_SHOW':
      speedSettings();
      break;
    case 'SKIP': {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
      const video = document.querySelector('video');
      if (video && typeof parameters?.time === 'number' && Number.isFinite(parameters.time) && parameters.time >= 0) {
        video.currentTime = parameters.time;
      }
      break;
    }
    case 'SET_PLAYER_SPEED': {
      const speed = Number(parameters);
      const video = document.querySelector('video');
      if (video && Number.isFinite(speed) && speed > 0) {
        video.playbackRate = speed;
      }
      break;
    }
    case 'ENTER_PIP':
      window.h5vcc?.astryxtube?.EnterPIP?.();
      break;
    case 'CHECK_UPDATES':
      window.h5vcc?.astryxtube?.OpenUpdater?.();
      break;
    case 'TOGGLE_FPS_OVERLAY': {
      const next = !configRead('enableFpsOverlay');
      configWrite('enableFpsOverlay', next);
      showToast('AstryxTube', next ? 'FPS Overlay: On' : 'FPS Overlay: Off');
      break;
    }
    case 'TOGGLE_CLOCK': {
      const currentlyVisible = Boolean(
        configRead('enableClock') && !configRead('clockHideWhenVideoPlaying')
      );
      if (currentlyVisible) {
        configWrite('enableClock', false);
        showToast('AstryxTube', 'Clock: Off');
      } else {
        if (configRead('clockHideWhenVideoPlaying')) {
          configWrite('clockHideWhenVideoPlaying', false);
        }
        configWrite('enableClock', true);
        showToast('AstryxTube', 'Clock: On');
      }
      break;
    }
    case 'SHOW_TOAST':
      showToast('AstryxTube', parameters);
      break;
  }
}

function extractCustomAction(cmd) {
  return (
    cmd?.customAction ||
    cmd?.signalAction?.customAction ||
    cmd?.showEngagementPanelEndpoint?.customAction ||
    cmd?.playlistEditEndpoint?.customAction ||
    null
  );
}

export function patchResolveCommand() {
  const host = findRouterHost();
  if (!host || host.instance.resolveCommand.__astryxPatched) return;

  const ogResolve = host.instance.resolveCommand;
  const wrapped = function (cmd, ctx) {
    if (!cmd || typeof cmd !== 'object') {
      return ogResolve.call(this, cmd, ctx);
    }

    // 1. Handle AstryxTube custom settings writes (fixed nested loop bug!)
    if (cmd.setClientSettingEndpoint?.settingDatas) {
      let handledAstryxSetting = false;
      for (const setting of cmd.setClientSettingEndpoint.settingDatas) {
        const itemKey = setting?.clientSettingEnum?.item;
        if (!itemKey) continue;

        if (!itemKey.includes('_') && isKnownConfigKey(itemKey)) {
          handledAstryxSetting = true;
          const valKey = Object.keys(setting).find((k) => k.endsWith('Value'));
          if (!valKey) continue;
          const rawVal = setting[valKey];
          if (valKey === 'arrayValue') {
            const arr = Array.isArray(configRead(itemKey)) ? [...configRead(itemKey)] : [];
            const idx = arr.indexOf(rawVal);
            if (idx >= 0) arr.splice(idx, 1);
            else arr.push(rawVal);
            configWrite(itemKey, arr);
          } else if (valKey === 'intValue') {
            configWrite(itemKey, Number(rawVal));
          } else {
            configWrite(itemKey, rawVal);
          }
        }
      }
      if (handledAstryxSetting) return true;
    }

    // 2. Direct custom actions
    const directAction = extractCustomAction(cmd);
    if (directAction) {
      dispatchCustomAction(directAction.action, directAction.parameters);
      return true;
    }

    // 3. Patch playback settings popup: wire Playback Speed to AstryxTube + optional native PiP
    if (cmd.openPopupAction?.uniqueId === 'playback-settings') {
      const items =
        cmd.openPopupAction.popup?.overlaySectionRenderer?.overlay?.overlayTwoPanelRenderer
          ?.actionPanel?.overlayPanelRenderer?.content?.overlayPanelItemListRenderer?.items;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (
            item?.compactLinkRenderer?.__astryxPip ||
            item?.compactLinkRenderer?.__astryxFps ||
            item?.compactLinkRenderer?.__astryxClock
          ) {
            continue;
          }
          const iconType = item?.compactLinkRenderer?.icon?.iconType;
          if (iconType === 'SLOW_MOTION_VIDEO' || iconType === 'SPEEDOMETER') {
            if (item.compactLinkRenderer.subtitle) {
              item.compactLinkRenderer.subtitle.simpleText = 'AstryxTube';
            }
            item.compactLinkRenderer.serviceEndpoint = {
              clickTrackingParams: 'null',
              signalAction: {
                customAction: { action: 'AT_SPEED_SETTINGS_SHOW', parameters: [] },
              },
            };
          }
        }

        // Only add native Android PiP if the TV actually reports PiP support
        const hasNativePip = Boolean(
          window.h5vcc?.astryxtube?.HasSystemFeature?.('android.software.picture_in_picture')
        );
        const alreadyHasPip = items.some((it) => it?.compactLinkRenderer?.__astryxPip);
        if (hasNativePip && !alreadyHasPip) {
          const pipBtn = buttonItem({ title: 'Picture-in-Picture' }, { icon: 'TV' }, [
            { customAction: { action: 'ENTER_PIP' } },
            { signalAction: { signal: 'POPUP_BACK' } },
          ]);
          pipBtn.compactLinkRenderer.__astryxPip = true;
          items.splice(Math.min(2, items.length), 0, pipBtn);
        }

        // Quick in-player toggle for Live FPS Overlay
        const fpsOn = Boolean(configRead('enableFpsOverlay'));
        const existingFps = items.find((it) => it?.compactLinkRenderer?.__astryxFps);
        if (existingFps) {
          if (existingFps.compactLinkRenderer.title) {
            existingFps.compactLinkRenderer.title.simpleText = fpsOn
              ? 'FPS Overlay: On'
              : 'FPS Overlay: Off';
          }
        } else {
          const fpsBtn = buttonItem(
            { title: fpsOn ? 'FPS Overlay: On' : 'FPS Overlay: Off', subtitle: 'AstryxTube' },
            { icon: 'SPEEDOMETER' },
            [
              { customAction: { action: 'TOGGLE_FPS_OVERLAY' } },
              { signalAction: { signal: 'POPUP_BACK' } },
            ]
          );
          fpsBtn.compactLinkRenderer.__astryxFps = true;
          items.push(fpsBtn);
        }

        // Quick in-player toggle for On-Screen Clock
        const clockOn = Boolean(
          configRead('enableClock') && !configRead('clockHideWhenVideoPlaying')
        );
        const existingClock = items.find((it) => it?.compactLinkRenderer?.__astryxClock);
        if (existingClock) {
          if (existingClock.compactLinkRenderer.title) {
            existingClock.compactLinkRenderer.title.simpleText = clockOn
              ? 'Clock: On'
              : 'Clock: Off';
          }
        } else {
          const clockBtn = buttonItem(
            { title: clockOn ? 'Clock: On' : 'Clock: Off', subtitle: 'AstryxTube' },
            { icon: 'TIMER' },
            [
              { customAction: { action: 'TOGGLE_CLOCK' } },
              { signalAction: { signal: 'POPUP_BACK' } },
            ]
          );
          clockBtn.compactLinkRenderer.__astryxClock = true;
          items.push(clockBtn);
        }
      }
    }

    // 4. Command executor batches
    if (Array.isArray(cmd.commandExecutorCommand?.commands)) {
      let hasCustom = false;
      for (const sub of cmd.commandExecutorCommand.commands) {
        if (extractCustomAction(sub)) {
          hasCustom = true;
          break;
        }
      }
      if (hasCustom) {
        for (const sub of cmd.commandExecutorCommand.commands) {
          const act = extractCustomAction(sub);
          if (act) {
            dispatchCustomAction(act.action, act.parameters);
          } else {
            wrapped.call(this, sub, ctx);
          }
        }
        return true;
      }
    }

    // 5. Hardcoded clean exit: skip "Who's Watching" on app exit
    if (
      cmd.requestAccountSelectorCommand?.identityActionContext?.eventTrigger ===
      'ACCOUNT_EVENT_TRIGGER_ON_EXIT'
    ) {
      ogResolve.call(this, { signalAction: { signal: 'EXIT_APP' } });
      return false;
    }

    return ogResolve.call(this, cmd, ctx);
  };

  wrapped.__astryxPatched = true;
  host.instance.resolveCommand = wrapped;
}
