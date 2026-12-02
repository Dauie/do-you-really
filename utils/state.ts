// Local gate state: waits, unlock windows, the decision log, and the
// pass log. Timestamps make waits survive browser restarts. See PLAN.md,
// sections 2 and 5.

import { browser } from 'wxt/browser';
import { awardFor, dayStreak, isRewarded } from './economy';
import { applyPurchase, DEFAULT_THEME } from './shop';
import type { Wait } from './gate';
import type { BackgroundMessage } from './messages';

const WAITS_KEY = 'gate:waits';
const UNLOCKS_KEY = 'gate:unlocks';
export const DECISIONS_KEY = 'gate:decisions';
export const ECONOMY_KEY = 'gate:economy';
export const DEN_KEY = 'gate:den';
const PASS_LOG_KEY = 'gate:passLog';

export const DECISION_CAP = 500;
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

// Credit balance and lifetime totals. Stored as accumulators, so they
// survive the decision log cap.
export interface Economy {
  credits: number;
  totalEarned: number;
  moneyKept: number;
  resistedCount: number;
  bestStreak: number;
}

export const DEFAULT_ECONOMY: Economy = {
  credits: 0,
  totalEarned: 0,
  moneyKept: 0,
  resistedCount: 0,
  bestStreak: 0,
};

export async function getEconomy(): Promise<Economy> {
  const stored = (await browser.storage.local.get(ECONOMY_KEY)) as Record<string, unknown>;
  const value = stored[ECONOMY_KEY];
  if (!value || typeof value !== 'object') return { ...DEFAULT_ECONOMY };
  return { ...DEFAULT_ECONOMY, ...(value as Partial<Economy>) };
}

// Logs one decision and applies the credit rules.
// "Money kept" counts rewarded decisions only. See PLAN.md, section 2.
export async function recordDecision(
  kind: DecisionKind,
  host: string,
  amount: number,
): Promise<{ award: number; economy: Economy }> {
  const decisions = await getDecisions();
  const now = Date.now();
  const award = awardFor(kind, host, decisions, now);
  const economy = await getEconomy();
  economy.credits += award;
  economy.totalEarned += award;
  if (isRewarded(kind)) {
    economy.moneyKept += amount;
    economy.resistedCount += 1;
  }
  const withThis = [...decisions, { kind, host, amount, at: now }];
  economy.bestStreak = Math.max(economy.bestStreak, dayStreak(withThis, now));
  decisions.push({ kind, host, amount, at: now });
  while (decisions.length > DECISION_CAP) decisions.shift();
  await browser.storage.local.set({
    [DECISIONS_KEY]: decisions,
    [ECONOMY_KEY]: economy,
  });
  return { award, economy };
}

// Bandit's den: owned items and the equipped weather theme.
// All game state stays device-local in v1. See PLAN.md, section 3.
export interface DenState {
  owned: Record<string, true>;
  theme: string;
}

export const DEFAULT_DEN: DenState = { owned: {}, theme: DEFAULT_THEME };

export async function getDen(): Promise<DenState> {
  const stored = (await browser.storage.local.get(DEN_KEY)) as Record<string, unknown>;
  const value = stored[DEN_KEY];
  if (!value || typeof value !== 'object') return { ...DEFAULT_DEN };
  const den = value as Partial<DenState>;
  return {
    owned: { ...(den.owned ?? {}) },
    theme: den.theme ?? DEFAULT_THEME,
  };
}

export async function saveDen(den: DenState): Promise<void> {
  await browser.storage.local.set({ [DEN_KEY]: den });
}

export type BuyResult =
  | { ok: true; economy: Economy; den: DenState }
  | { ok: false; reason: 'missing' | 'owned' | 'credits' };

export async function buyItem(itemId: string): Promise<BuyResult> {
  const economy = await getEconomy();
  const den = await getDen();
  const result = applyPurchase(economy, den, itemId);
  if (!result.ok) return result;
  await browser.storage.local.set({
    [ECONOMY_KEY]: result.economy,
    [DEN_KEY]: result.den,
  });
  return result;
}

export async function setTheme(themeId: string): Promise<void> {
  const den = await getDen();
  if (themeId !== DEFAULT_THEME && !den.owned[themeId]) return;
  await saveDen({ ...den, theme: themeId });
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
