// The background owns alarms, the badge, and notifications. All gate
// state lives in storage, so the service worker can sleep freely.

import { browser } from 'wxt/browser';
import type { BackgroundMessage } from '../../utils/messages';
import { getWaits } from '../../utils/state';

const WAIT_ALARM = 'gate:wait:';
const NOTIF = 'gate:notif:';

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => void refreshBadge());
  browser.runtime.onStartup.addListener(() => void refreshBadge());

  browser.runtime.onMessage.addListener((message: BackgroundMessage) => {
    if (message.type === 'gate:waitStarted') {
      void browser.alarms
        .create(WAIT_ALARM + message.host, { when: message.endsAt })
        .catch(() => {});
      void refreshBadge();
    } else if (message.type === 'gate:waitCleared') {
      void browser.alarms.clear(WAIT_ALARM + message.host).catch(() => {});
      void refreshBadge();
    }
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    void handleWaitAlarm(alarm.name);
  });

  // Clicking the notice opens the store. The user decides on the page.
  browser.notifications.onClicked.addListener((id) => {
    if (!id.startsWith(NOTIF)) return;
    void browser.tabs.create({ url: id.slice(NOTIF.length) }).catch(() => {});
  });

  // Keep the badge honest when decisions happen in other tabs.
  browser.storage.onChanged.addListener((_changes, area) => {
    if (area === 'local') void refreshBadge();
  });
});

async function handleWaitAlarm(name: string): Promise<void> {
  if (!name.startsWith(WAIT_ALARM)) return;
  const host = name.slice(WAIT_ALARM.length);
  const waits = await getWaits();
  const wait = waits[host];
  // The user may have decided before the alarm fired.
  if (!wait || wait.endsAt > Date.now()) return;
  await setBadge('!', true);
  // WXT cannot type generated icon paths. The icons exist in the build output.
  const getURL = browser.runtime.getURL as (path: string) => string;
  await browser.notifications
    .create(NOTIF + wait.origin, {
      type: 'basic',
      iconUrl: getURL('icons/128.png'),
      title: 'The wait is over',
      message: `Still want your cart from ${host}? Decide now.`,
    })
    .catch(() => {});
}

async function refreshBadge(): Promise<void> {
  try {
    const waits = await getWaits();
    const entries = Object.values(waits);
    const now = Date.now();
    if (entries.some((wait) => wait.endsAt <= now)) {
      await setBadge('!', true);
      return;
    }
    if (entries.length > 0) {
      await setBadge('•', false);
      return;
    }
    await setBadge('', false);
  } catch {
    // A badge is cosmetic. Never throw here.
  }
}

async function setBadge(text: string, highlight: boolean): Promise<void> {
  await browser.action.setBadgeText({ text: text || '' });
  await browser.action.setBadgeBackgroundColor({
    color: highlight ? '#f0a531' : '#8d8d93',
  });
}
