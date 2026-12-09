// AstryxTube Playback Speed selector and persistence.
import { configRead } from '../config.js';
import { showModal, buttonItem, overlayPanelItemListRenderer } from '../utils/ytUI.js';

let speedInitAttempts = 0;

function initSpeedHooks() {
  const video = document.querySelector('video');
  if (!video) {
    if (++speedInitAttempts < 60) setTimeout(initSpeedHooks, 500);
    return;
  }

  video.addEventListener('canplay', () => {
    const v = document.querySelector('video');
    const saved = Number(configRead('videoSpeed')) || 1;
    if (v && v.playbackRate !== saved) {
      v.playbackRate = saved;
    }
  });

  // Blue TV remote button (406 / 191) opens Playback Speed modal
  document.addEventListener(
    'keydown',
    (evt) => {
      if (evt.keyCode === 406 || evt.keyCode === 191) {
        evt.preventDefault();
        evt.stopPropagation();
        speedSettings();
      }
    },
    true
  );
}

initSpeedHooks();

export function speedSettings() {
  const currentSpeed = Number(configRead('videoSpeed')) || 1;
  const increment = Number(configRead('speedSettingsIncrement')) || 0.25;
  const maxSpeed = 3.0;
  const buttons = [];
  let selectedIndex = 0;

  for (let speed = increment; speed <= maxSpeed + 0.001; speed += increment) {
    const fixed = Math.round(speed * 100) / 100;
    const isSelected = Math.abs(currentSpeed - fixed) < 0.005;
    if (isSelected) selectedIndex = buttons.length;

    buttons.push(
      buttonItem(
        { title: `${fixed}x` },
        {
          secondaryIcon: isSelected ? 'RADIO_BUTTON_CHECKED' : 'RADIO_BUTTON_UNCHECKED',
        },
        [
          { signalAction: { signal: 'POPUP_BACK' } },
          {
            setClientSettingEndpoint: {
              settingDatas: [
                {
                  clientSettingEnum: { item: 'videoSpeed' },
                  intValue: fixed.toString(),
                },
              ],
            },
          },
          {
            customAction: {
              action: 'SET_PLAYER_SPEED',
              parameters: fixed.toString(),
            },
          },
        ]
      )
    );
  }

  showModal(
    { title: 'Playback Speed', subtitle: `Current: ${currentSpeed}x` },
    overlayPanelItemListRenderer(buttons, selectedIndex),
    'at-speed'
  );
}
