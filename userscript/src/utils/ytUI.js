// Minimal YouTube Leanback (TV) native renderer helpers for AstryxTube.
import resolveCommand from './router.js';

export function showToast(title, subtitle, thumbnails) {
  const overlayToastRenderer = {
    title: { simpleText: String(title ?? '') },
    subtitle: { simpleText: String(subtitle ?? '') },
  };
  if (thumbnails) {
    overlayToastRenderer.image = { thumbnails };
  }
  resolveCommand({
    openPopupAction: {
      popupType: 'TOAST',
      popup: { overlayToastRenderer },
    },
  });
}

export function showModal(header, content, id, update = false) {
  const headerObj = typeof header === 'string' ? { title: header, subtitle: '' } : header;
  const overlayPanelHeaderRenderer = {
    title: { simpleText: headerObj.title || 'AstryxTube' },
  };
  if (headerObj.subtitle) {
    overlayPanelHeaderRenderer.subtitle = { simpleText: headerObj.subtitle };
  }

  const modalCmd = {
    openPopupAction: {
      popupType: 'MODAL',
      popup: {
        overlaySectionRenderer: {
          overlay: {
            overlayTwoPanelRenderer: {
              actionPanel: {
                overlayPanelRenderer: {
                  header: { overlayPanelHeaderRenderer },
                  content,
                },
              },
              backButton: {
                buttonRenderer: {
                  accessibilityData: {
                    accessibilityData: { label: 'Back' },
                  },
                  command: {
                    signalAction: { signal: 'POPUP_BACK' },
                  },
                },
              },
            },
          },
          dismissalCommand: {
            signalAction: { signal: 'POPUP_BACK' },
          },
        },
      },
      uniqueId: id,
    },
  };

  if (update) {
    modalCmd.openPopupAction.shouldMatchUniqueId = true;
    modalCmd.openPopupAction.updateAction = true;
  }

  resolveCommand(modalCmd);
}

export function overlayPanelItemListRenderer(items, selectedIndex = 0) {
  return {
    overlayPanelItemListRenderer: {
      items,
      selectedIndex,
    },
  };
}

export function buttonItem(title, icon, commands) {
  const compactLinkRenderer = {
    serviceEndpoint: {
      commandExecutorCommand: { commands },
    },
  };
  if (title?.title) {
    compactLinkRenderer.title = { simpleText: title.title };
  }
  if (title?.subtitle) {
    compactLinkRenderer.subtitle = { simpleText: title.subtitle };
  }
  if (icon?.icon) {
    compactLinkRenderer.icon = { iconType: icon.icon };
  }
  if (icon?.secondaryIcon) {
    compactLinkRenderer.secondaryIcon = { iconType: icon.secondaryIcon };
  }
  return { compactLinkRenderer };
}

export function timelyAction(text, icon, command, triggerTimeMs, timeoutMs) {
  return {
    timelyActionRenderer: {
      actionButtons: [
        {
          buttonRenderer: {
            isDisabled: false,
            text: { runs: [{ text }] },
            icon: { iconType: icon },
            trackingParams: null,
            command,
          },
        },
      ],
      triggerTimeMs,
      timeoutMs,
      type: '',
    },
  };
}

export function ButtonRenderer(disabled, text, iconType, command) {
  return {
    isDisabled: disabled,
    text: { runs: [{ text }] },
    icon: { iconType },
    command,
    trackingParams: null,
  };
}

export function SettingsCategory(categoryId, items) {
  return {
    settingCategoryCollectionRenderer: {
      items,
      categoryId,
      focused: false,
      trackingParams: 'null',
    },
  };
}

export function SettingActionRenderer(title, itemId, serviceEndpoint, summary, thumbnail) {
  return {
    settingActionRenderer: {
      title: { runs: [{ text: title }] },
      serviceEndpoint,
      summary: { runs: [{ text: summary }] },
      trackingParams: 'null',
      actionLabel: { runs: [{ text: title }] },
      itemId,
      thumbnail: { thumbnails: [{ url: thumbnail }] },
    },
  };
}
