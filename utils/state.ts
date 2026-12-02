// Local gate state: waits, unlock windows, the decision log, and the
// pass log. Timestamps make waits survive browser restarts. See PLAN.md,
// sections 2 and 5.

import { browser } from 'wxt/browser';
import type { Wait } from './gate';
import type { BackgroundMessage } from './messages';

const WAITS_KEY = 'gate:waits';
const UNLOCKS_KEY = 'gate:unlocks';
const DECISIONS_KEY = 'gate:decisions';
const PASS_LOG_KEY = 'gate:passLog';

const DECISION_CAP = 500;
const PASS_LOG_CAP = 1000;

export type DecisionKind = 'declined' | 'resisted' | 'essential' | 'unlocked' | 'reflected';

export interface Decision {
  kind: DecisionKind;
  host: string;
  amount: number;
  at: number;
}

export interface PassUse {
  host: string;
  amount: number;
  at: number;
}

export async function getWaits(): Promise<Record<string, Wait>> {
  const stored = (await browser.storage.local.get(WAITS_KEY)) as Record<string, unknown>;
  return (stored[WAITS_KEY] as Record<string, Wait> | undefined) ?? {};
}

export async function getUnlocks(): Promise<Record<string, number>> {
  const stored = (await browser.storage.local.get(UNLOCKS_KEY)) as Record<string, unknown>;
  return (stored[UNLOCKS_KEY] as Record<string, number> | undefined) ?? {};
}

export async function startWait(wait: Wait): Promise<void> {
  const waits = await getWaits();
  waits[wait.host] = wait;
  await browser.storage.local.set({ [WAITS_KEY]: waits });
  notifyBackground({ type: 'gate:waitStarted', host: wait.host, endsAt: wait.endsAt });
}

export async function clearWait(host: string): Promise<void> {
  const waits = await getWaits();
  if (!waits[host]) return;
  delete waits[host];
  await browser.storage.local.set({ [WAITS_KEY]: waits });
  notifyBackground({ type: 'gate:waitCleared', host });
}

export async function unlockSite(host: string, minutes: number): Promise<number> {
  const until = Date.now() + minutes * 60_000;
  const unlocks = await getUnlocks();
  unlocks[host] = until;
  await browser.storage.local.set({ [UNLOCKS_KEY]: unlocks });
  return until;
}

export async function getDecisions(): Promise<Decision[]> {
  const stored = (await browser.storage.local.get(DECISIONS_KEY)) as Record<string, unknown>;
  return (stored[DECISIONS_KEY] as Decision[] | undefined) ?? [];
}

export async function addDecision(
  kind: DecisionKind,
  host: string,
  amount: number,
): Promise<void> {
  const decisions = await getDecisions();
  decisions.push({ kind, host, amount, at: Date.now() });
  while (decisions.length > DECISION_CAP) decisions.shift();
  await browser.storage.local.set({ [DECISIONS_KEY]: decisions });
}

export async function getPassLog(): Promise<PassUse[]> {
  const stored = (await browser.storage.local.get(PASS_LOG_KEY)) as Record<string, unknown>;
  return (stored[PASS_LOG_KEY] as PassUse[] | undefined) ?? [];
}

export async function addPassUse(host: string, amount: number): Promise<void> {
  const passLog = await getPassLog();
  passLog.push({ host, amount, at: Date.now() });
  while (passLog.length > PASS_LOG_CAP) passLog.shift();
  await browser.storage.local.set({ [PASS_LOG_KEY]: passLog });
}

// The background may be asleep. Storage holds the truth, so a lost
// message only delays a badge update.
function notifyBackground(message: BackgroundMessage): void {
  void browser.runtime.sendMessage(message).catch(() => {});
}
