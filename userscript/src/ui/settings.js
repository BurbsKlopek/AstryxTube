// Minimalist AstryxTube Settings UI:
// Keeps ONLY AdBlock, SponsorBlock, DeArrow, Video Player (Quality/Codec/120fps/FPS Overlay/Speed), Clock, & Shorts.
import { configRead } from '../config.js';
import { showModal, buttonItem, overlayPanelItemListRenderer } from '../utils/ytUI.js';
import resolveCommand from '../utils/router.js';

function getAppVersion() {
  try {
    return window.h5vcc?.astryxtube?.GetVersion?.() || '1.0.13';
  } catch (_) {
    return '1.0.13';
  }
}

export default function showAstryxSettings(update = false, parameters = null) {
  const settings = [
    {
      name: 'AdBlock',
      icon: 'DOLLAR_SIGN',
      value: 'enableAdBlock',
    },
    {
      name: 'SponsorBlock',
      icon: 'MONEY_HAND',
      value: null,
      menuId: 'at-sponsorblock-settings',
      menuHeader: {
        title: 'SponsorBlock',
        subtitle: 'Skip sponsored & unwanted segments automatically',
      },
      options: [
        {
          name: 'Enable SponsorBlock',
          icon: 'MONEY_HAND',
          value: 'enableSponsorBlock',
        },
        {
          name: 'Segments to Skip',
          icon: 'SETTINGS',
          value: null,
          menuId: 'at-sponsorblock-segments',
          menuHeader: {
            title: 'Segments to Skip',
            subtitle: 'Choose which segment categories are active',
          },
          options: [
            { name: 'Sponsor', icon: 'MONEY_HEART', value: 'enableSponsorBlockSponsor' },
            { name: 'Intro', icon: 'PLAY_CIRCLE', value: 'enableSponsorBlockIntro' },
            { name: 'Outro', value: 'enableSponsorBlockOutro' },
            { name: 'Interaction Reminder', value: 'enableSponsorBlockInteraction' },
            { name: 'Self-Promotion', value: 'enableSponsorBlockSelfPromo' },
            { name: 'Recap / Preview', value: 'enableSponsorBlockPreview' },
            { name: 'Filler / Tangent', value: 'enableSponsorBlockFiller' },
            { name: 'Music: Non-Music Section', value: 'enableSponsorBlockMusicOfftopic' },
            { name: 'Highlight Jump Button', icon: 'LOCATION_POINT', value: 'enableSponsorBlockHighlight' },
          ],
        },
        {
          name: 'Manual Skip Prompt',
          icon: 'SKIP_NEXT',
          value: null,
          arrayToEdit: 'sponsorBlockManualSkips',
          menuId: 'at-sponsorblock-manual',
          menuHeader: {
            title: 'Manual Skip Prompt',
            subtitle: 'Prompt instead of auto-skipping for checked categories',
          },
          options: [
            { name: 'Sponsor', icon: 'MONEY_HEART', value: 'sponsor' },
            { name: 'Intro', icon: 'PLAY_CIRCLE', value: 'intro' },
            { name: 'Outro', value: 'outro' },
            { name: 'Interaction Reminder', value: 'interaction' },
            { name: 'Self-Promotion', value: 'selfpromo' },
            { name: 'Recap / Preview', value: 'preview' },
            { name: 'Filler / Tangent', value: 'filler' },
            { name: 'Music: Non-Music Section', value: 'music_offtopic' },
          ],
        },
        {
          name: 'Show Skip Toasts',
          value: 'enableSponsorBlockToasts',
        },
      ],
    },
    {
      name: 'DeArrow',
      icon: 'VISIBILITY_OFF',
      value: null,
      menuId: 'at-dearrow-settings',
      menuHeader: {
        title: 'DeArrow',
        subtitle: 'Replace clickbait titles and thumbnails',
      },
      options: [
        { name: 'Enable DeArrow Titles', icon: 'VISIBILITY_OFF', value: 'enableDeArrow' },
        { name: 'Enable DeArrow Thumbnails', icon: 'TV', value: 'enableDeArrowThumbnails' },
      ],
    },
    {
      name: 'Video Player',
      icon: 'VIDEO_YOUTUBE',
      value: null,
      menuId: 'at-player-settings',
      menuHeader: {
        title: 'Video Player',
        subtitle: 'Quality, 120fps, FPS overlay, codec, and playback speed',
      },
      options: [
        {
          name: 'Preferred Video Quality',
          icon: 'VIDEO_QUALITY',
          value: null,
          menuId: 'at-preferred-quality',
          menuHeader: {
            title: 'Preferred Video Quality',
            subtitle: 'Supports up to 2160p @ 60fps & 1080p @ 120fps',
          },
          options: ['Auto', '2160p', '1440p', '1080p', '720p', '480p', '360p'].map((q) => ({
            name: q,
            key: 'preferredVideoQuality',
            value: q.toLowerCase(),
          })),
        },
        {
          name: 'Preferred Video Codec',
          icon: 'VIDEO_QUALITY',
          value: null,
          menuId: 'at-preferred-codec',
          menuHeader: {
            title: 'Preferred Video Codec',
            subtitle: 'TCL MT5896 supports hardware AV1, VP9, and AVC (H.264)',
          },
          options: [
            { name: 'Any (Automatic)', key: 'preferredVideoCodec', value: 'any' },
            { name: 'AV1 (Hardware)', key: 'preferredVideoCodec', value: 'av01' },
            { name: 'VP9 (Hardware)', key: 'preferredVideoCodec', value: 'vp9' },
            { name: 'H.264 / AVC (Hardware)', key: 'preferredVideoCodec', value: 'avc1' },
          ],
        },
        {
          name: 'Playback Speed',
          icon: 'SPEEDOMETER',
          value: null,
          action: { customAction: { action: 'AT_SPEED_SETTINGS_SHOW' } },
        },
        {
          name: 'Speed Step Increment',
          icon: 'SLOW_MOTION_VIDEO',
          value: null,
          menuId: 'at-speed-increment',
          menuHeader: {
            title: 'Speed Step Increment',
            subtitle: 'Step size in the Playback Speed menu',
          },
          options: [0.1, 0.25, 0.5].map((inc) => ({
            name: `${inc}x`,
            key: 'speedSettingsIncrement',
            value: inc,
          })),
        },
        {
          name: 'Show FPS Overlay',
          subtitle: 'Live video FPS, display Hz, resolution & dropped frames',
          icon: 'SPEEDOMETER',
          value: 'enableFpsOverlay',
        },
        {
          name: '120fps High Frame Rate',
          subtitle: 'Allow 120fps streams & 120Hz display refresh when supported',
          icon: 'VIDEO_QUALITY',
          value: 'enable120Fps',
        },
      ],
    },
    {
      name: 'Clock',
      icon: 'TIMER',
      value: null,
      menuId: 'at-clock-settings',
      menuHeader: {
        title: 'Clock',
        subtitle: 'Display an on-screen clock overlay',
      },
      options: [
        { name: 'Enable Clock', icon: 'TIMER', value: 'enableClock' },
        { name: 'Use 12-Hour Format', icon: 'TIMER', value: 'isClock12HourFormat' },
        { name: 'Show Seconds', icon: 'TIMER', value: 'clockShowSeconds' },
        { name: 'Hide While Video is Playing', icon: 'EYE_OFF', value: 'clockHideWhenVideoPlaying' },
      ],
    },
    {
      name: 'Glass Theme',
      subtitle: 'Frosted glass for Settings & quick menus',
      icon: 'SPARKLE',
      value: 'enableGlassTheme',
    },
    {
      name: 'Show YouTube Shorts',
      subtitle: 'Hides Shorts shelves, grids & sidebar tab when off',
      icon: 'YOUTUBE_SHORTS_FILL_24',
      value: 'enableShorts',
    },
    {
      name: 'Check for Updates',
      subtitle: `Current version v${getAppVersion()} • GitHub Releases`,
      icon: 'SETTINGS',
      value: null,
      action: { customAction: { action: 'CHECK_UPDATES' } },
    },
  ];

  const buttons = settings.map((setting, idx) => {
    const isToggle = setting.value !== null;
    const currentVal = isToggle ? configRead(setting.value) : null;
    return buttonItem(
      { title: setting.name, subtitle: setting.subtitle },
      {
        icon: setting.icon || 'SETTINGS',
        secondaryIcon: isToggle
          ? currentVal
            ? 'CHECK_BOX'
            : 'CHECK_BOX_OUTLINE_BLANK'
          : 'CHEVRON_RIGHT',
      },
      isToggle
        ? [
            {
              setClientSettingEndpoint: {
                settingDatas: [
                  {
                    clientSettingEnum: { item: setting.value },
                    boolValue: !currentVal,
                  },
                ],
              },
            },
            {
              customAction: {
                action: 'SETTINGS_UPDATE',
                parameters: [idx],
              },
            },
          ]
        : [
            {
              customAction: {
                action: 'OPTIONS_SHOW',
                parameters: {
                  options: setting.options,
                  selectedIndex: 0,
                  update: false,
                  menuId: setting.menuId,
                  arrayToEdit: setting.arrayToEdit,
                  menuHeader: setting.menuHeader,
                  action: setting.action,
                },
              },
            },
          ]
    );
  });

  showModal(
    {
      title: 'AstryxTube Settings',
      subtitle: `AstryxTube v${getAppVersion()} • Optimized for TCL TV`,
    },
    overlayPanelItemListRenderer(buttons, parameters?.length ? parameters[0] : 0),
    'at-settings',
    update
  );
}

export function optionShow(parameters, update = false) {
  if (!parameters) return;
  if (parameters.action) {
    return resolveCommand(parameters.action);
  }

  const buttons = [];
  const isArrayMode = parameters.arrayToEdit !== undefined;

  if (isArrayMode) {
    const selectedArr = configRead(parameters.arrayToEdit) || [];
    for (let i = 0; i < parameters.options.length; i++) {
      const opt = parameters.options[i];
      buttons.push(
        buttonItem(
          { title: opt.name, subtitle: opt.subtitle },
          {
            icon: opt.icon || 'CHEVRON_DOWN',
            secondaryIcon: selectedArr.includes(opt.value)
              ? 'CHECK_BOX'
              : 'CHECK_BOX_OUTLINE_BLANK',
          },
          [
            {
              setClientSettingEndpoint: {
                settingDatas: [
                  {
                    clientSettingEnum: { item: parameters.arrayToEdit },
                    arrayValue: opt.value,
                  },
                ],
              },
            },
            {
              customAction: {
                action: 'OPTIONS_SHOW',
                parameters: {
                  ...parameters,
                  selectedIndex: i,
                  update: true,
                },
              },
            },
          ]
        )
      );
    }
  } else {
    let idx = 0;
    for (const opt of parameters.options) {
      if (!opt) continue;
      const isRadio = opt.key !== undefined && opt.key !== null;
      const isSubmenu = opt.value === null;
      const currentVal = isSubmenu ? undefined : configRead(isRadio ? opt.key : opt.value);

      const secondaryIcon = isRadio
        ? currentVal === opt.value
          ? 'RADIO_BUTTON_CHECKED'
          : 'RADIO_BUTTON_UNCHECKED'
        : isSubmenu
        ? 'CHEVRON_RIGHT'
        : currentVal
        ? 'CHECK_BOX'
        : 'CHECK_BOX_OUTLINE_BLANK';

      let commands;
      if (isSubmenu) {
        commands = [
          {
            customAction: {
              action: 'OPTIONS_SHOW',
              parameters: {
                options: opt.options,
                selectedIndex: 0,
                update: false,
                menuId: opt.menuId,
                arrayToEdit: opt.arrayToEdit,
                menuHeader: opt.menuHeader,
                action: opt.action,
              },
            },
          },
        ];
      } else if (isRadio) {
        const valueProp = typeof opt.value === 'number' ? 'intValue' : 'stringValue';
        commands = [
          {
            setClientSettingEndpoint: {
              settingDatas: [
                {
                  clientSettingEnum: { item: opt.key },
                  [valueProp]: opt.value,
                },
              ],
            },
          },
          {
            customAction: {
              action: 'OPTIONS_SHOW',
              parameters: { ...parameters, selectedIndex: idx, update: true },
            },
          },
        ];
      } else {
        commands = [
          {
            setClientSettingEndpoint: {
              settingDatas: [
                {
                  clientSettingEnum: { item: opt.value },
                  boolValue: !currentVal,
                },
              ],
            },
          },
          {
            customAction: {
              action: 'OPTIONS_SHOW',
              parameters: { ...parameters, selectedIndex: idx, update: true },
            },
          },
        ];
      }

      buttons.push(
        buttonItem(
          { title: opt.name, subtitle: opt.subtitle },
          { icon: opt.icon || 'CHEVRON_DOWN', secondaryIcon },
          commands
        )
      );
      idx++;
    }
  }

  showModal(
    parameters.menuHeader || 'AstryxTube Settings',
    overlayPanelItemListRenderer(buttons, parameters.selectedIndex || 0),
    parameters.menuId || 'at-settings-options',
    update
  );
}
