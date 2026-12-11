// The background owns alarms, the badge, and notifications. All gate
// state lives in storage, so the service worker can sleep freely.

import { browser } from 'wxt/browser';
import type { GateWrite } from '../../utils/messages';
import { applyGateWrite, getWaits, WAITS_KEY } from '../../utils/state';
import { cartReturnUrl, type Wait } from '../../utils/gate';
import { msg } from '../../utils/i18n';

const WAIT_ALARM = 'gate:wait:';
const NOTIF = 'gate:notif:';

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => void restoreAlarms());
  browser.runtime.onStartup.addListener(() => void restoreAlarms());

  browser.runtime.onMessage.addListener((message: GateWrite | { type: 'savings:open' }, sender, respond) => {
    if (message?.type === 'savings:open') {
      if (sender.id !== browser.runtime.id || sender.frameId !== 0 || !sender.tab) return;
      void browser.tabs.create({ url: browser.runtime.getURL('/options.html') + '#savings' }).then(
        () => respond({ ok: true }),
        () => respond({ ok: false }),
      );
      return true;
    }
    if (message?.type !== 'gate:start' && message?.type !== 'gate:decide' && message?.type !== 'gate:continueOnce') return;
    const tab = sender.tab?.id;
    const replayId = message.type === 'gate:start' ? undefined : message.replayId;
    const replay = sender.id === browser.runtime.id && sender.frameId === 0 && tab !== undefined && replayId
      ? async () => (await browser.tabs.sendMessage(tab, { type: 'gate:reviewedReplay', replayId }, { frameId: 0 }).catch(() => false)) === true
      : undefined;
    void applyGateWrite(message, replay).then(
      value => respond({ ok: true, value }),
      () => respond({ ok: false }),
    );
    return true;
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    void handleWaitAlarm(alarm.name);
  });

  browser.notifications.onClicked.addListener((id) => {
    if (id.startsWith(NOTIF)) void openWaitingCart(id.slice(NOTIF.length)).catch(() => {});
  });

  // Keep the badge honest when decisions happen in other tabs.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[WAITS_KEY]) return;
    const old = (changes[WAITS_KEY].oldValue ?? {}) as Record<string, Wait>;
    const next = (changes[WAITS_KEY].newValue ?? {}) as Record<string, Wait>;
    for (const host of Object.keys(old)) {
      if (!next[host]) {
        void browser.alarms.clear(WAIT_ALARM + host).catch(() => {});
        void browser.notifications.clear(NOTIF + old[host]!.origin).catch(() => {});
      }
    }
    for (const wait of Object.values(next)) {
      if (wait.endsAt !== old[wait.host]?.endsAt) schedule(wait);
    }
    void refreshBadge();
  });
});

// Open the saved route only while the wait still exists.
async function openWaitingCart(origin: string): Promise<void> {
  const wait = Object.values(await getWaits()).find(wait => wait.origin === origin);
  const url = wait && cartReturnUrl(wait);
  if (url) await browser.tabs.create({ url: url.href });
}

function schedule(wait: Wait): void {
  if (wait.endsAt > Date.now()) {
    void browser.alarms.create(WAIT_ALARM + wait.host, { when: wait.endsAt }).catch(() => {});
  }
}

async function restoreAlarms(): Promise<void> {
  for (const wait of Object.values(await getWaits())) schedule(wait);
  await refreshBadge();
}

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
      title: msg('gate_end'),
      message: msg('gate_endBody', host),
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
