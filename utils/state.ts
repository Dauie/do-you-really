// Local gate state: waits, unlock windows, the decision log, and the
// pass log. Timestamps make waits survive browser restarts. See PLAN.md,
// sections 2 and 5.

import { browser } from 'wxt/browser';
import { awardFor, dayStreak, isRewarded } from './economy';
import { applyCare, applyPurchase, DEFAULT_THEME, type Care } from './shop';
import { checkoutReturnPath, passesUsedInWindow, type Currency, type Wait } from './gate';
import { getSettings } from './settings';
import type { GateWrite } from './messages';

export const WAITS_KEY = 'gate:waits';
export const UNLOCKS_KEY = 'gate:unlocks';
export const DECISIONS_KEY = 'gate:decisions';
export const ECONOMY_KEY = 'gate:economy';
export const DEN_KEY = 'gate:den';
export const DEN_MOTION_KEY = 'den:motionPaused';
const PASS_LOG_KEY = 'gate:passLog';

export const DECISION_CAP = 500;
const PASS_LOG_CAP = 1000;

export type DecisionKind = 'declined' | 'resisted' | 'essential' | 'unlocked' | 'reflected';

export interface Decision {
  kind: DecisionKind;
  host: string;
  amount: number;
  at: number;
  // Records before version 0.2.0 have no currency field and use USD.
  currency?: Currency;
}

export interface PassUse {
  host: string;
  amount: number;
  at: number;
  currency?: Currency;
}

export async function getWaits(): Promise<Record<string, Wait>> {
  const stored = (await browser.storage.local.get(WAITS_KEY)) as Record<string, unknown>;
  return (stored[WAITS_KEY] as Record<string, Wait> | undefined) ?? {};
}

export async function getUnlocks(): Promise<Record<string, number>> {
  const stored = (await browser.storage.local.get(UNLOCKS_KEY)) as Record<string, unknown>;
  return (stored[UNLOCKS_KEY] as Record<string, number> | undefined) ?? {};
}

// Run all shared record updates on the extension origin, including checkout messages.
export async function withStateWrite<T>(write: () => Promise<T>): Promise<T> {
  return navigator.locks.request('gate:state', write);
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
  moneyKeptCAD: number;
  resistedCount: number;
  bestStreak: number;
}

export const DEFAULT_ECONOMY: Economy = {
  credits: 0,
  totalEarned: 0,
  moneyKept: 0,
  moneyKeptCAD: 0,
  resistedCount: 0,
  bestStreak: 0,
};

export const DEFAULT_CURRENCY: Currency = 'USD';

// A currency outside this list must not enter a saved record.
export function isCurrency(value: unknown): value is Currency {
  return value === 'USD' || value === 'CAD' || value === 'other';
}

// A saved or imported money amount must be a finite, non-negative number.
function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

// A host is a bare hostname. A full URL or a token in the host field is a
// record from another source, so an import must reject it.
function isHost(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try { return new URL('https://' + value).hostname === value.toLowerCase(); }
  catch { return false; }
}

// Version 1 uses USD. Version 2 requires USD or CAD. Version 3 also accepts untracked amounts.
export function readBackupRecords(
  version: unknown,
  decisions: unknown,
  economy: unknown,
): { decisions: Decision[]; economy: Economy } | null {
  const legacy = version === 1;
  if (!legacy && version !== 2 && version !== 3) return null;
  if (!Array.isArray(decisions) || !economy || typeof economy !== 'object' || Array.isArray(economy)) return null;
  const savedEconomy = economy as Partial<Economy>;
  const cad = savedEconomy.moneyKeptCAD;
  if (Object.keys(savedEconomy).some(key => !Object.hasOwn(DEFAULT_ECONOMY, key))) return null;
  if (legacy ? cad !== undefined : !isAmount(cad) || !isAmount(savedEconomy.moneyKept)) return null;
  const merged: Economy = { ...DEFAULT_ECONOMY, ...savedEconomy };
  if (!Object.values(merged).every(isAmount)) return null;
  const kinds: DecisionKind[] = ['declined', 'resisted', 'essential', 'unlocked', 'reflected'];
  const list: Decision[] = [];
  for (const entry of decisions) {
    if (!entry || typeof entry !== 'object') return null;
    const record = entry as Partial<Decision> & Record<string, unknown>;
    if (typeof record.kind !== 'string' || !kinds.includes(record.kind)) return null;
    if (!isHost(record.host) || !isAmount(record.amount) || !isAmount(record.at)) return null;
    if (version === 2 && record.currency === 'other') return null;
    if (legacy ? record.currency !== undefined && record.currency !== 'USD' : !isCurrency(record.currency)) return null;
    list.push({
      kind: record.kind, host: record.host, amount: record.amount, at: record.at,
      ...(record.currency !== undefined ? { currency: record.currency } : {}),
    });
  }
  return { decisions: list, economy: merged };
}

export async function getEconomy(): Promise<Economy> {
  const stored = (await browser.storage.local.get(ECONOMY_KEY)) as Record<string, unknown>;
  const value = stored[ECONOMY_KEY];
  if (!value || typeof value !== 'object') return { ...DEFAULT_ECONOMY };
  return { ...DEFAULT_ECONOMY, ...(value as Partial<Economy>) };
}

// The background checks the current wait and pass count before it commits a decision.
export function applyGateWrite(message: GateWrite, replayReviewed?: () => Promise<boolean>): Promise<number | null> {
  return withStateWrite(async () => {
    const [waits, unlocks] = await Promise.all([getWaits(), getUnlocks()]);
    const host = message.type === 'gate:start' ? message.wait.host : message.host;
    if (message.type === 'gate:continueOnce') {
      // Wait for any pending START before checking the outcome of a lost reply.
      if (waits[host] || (unlocks[host] ?? 0) > Date.now()) return null;
      return await replayReviewed?.() ? 0 : null;
    }
    // A corrupt or hostile amount must never enter a saved record.
    if (!isAmount(message.type === 'gate:start' ? message.wait.amount : message.amount)) return null;
    const now = Date.now();
    // An older prompt must not spend another pass, start a wait, or award credits.
    if ((unlocks[host] ?? 0) > now) return null;
    if (message.type === 'gate:start') {
      const { returnPath, ...wait } = message.wait;
      if (waits[wait.host]) return null;
      // A null currency is not a legacy omission: reject it.
      if (wait.currency !== undefined && !isCurrency(wait.currency)) return null;
      const saved: Wait = { ...wait, currency: wait.currency ?? DEFAULT_CURRENCY };
      const path = checkoutReturnPath(returnPath);
      waits[wait.host] = path ? { ...saved, returnPath: path } : saved;
      await browser.storage.local.set({ [WAITS_KEY]: waits });
      return wait.endsAt;
    }
    const { kind, amount, waitStartedAt } = message;
    if (waits[host]?.startedAt !== waitStartedAt) return null;
    const wait = waits[host];
    if (message.currency !== undefined && !isCurrency(message.currency)) return null;
    if (wait?.currency !== undefined && !isCurrency(wait.currency)) return null;
    const originalCurrency = wait?.currency ?? DEFAULT_CURRENCY;
    const paused = message.pausedReceipt;
    if (paused !== undefined) {
      // Only a fresh checkout decision can replace an expired wait's original receipt.
      if (!wait || !(wait.endsAt <= now) || (kind !== 'unlocked' && kind !== 'resisted') ||
          !paused || paused.amount !== wait.amount || paused.currency !== originalCurrency || !isCurrency(message.currency)) return null;
    } else if (wait && (amount !== wait.amount || (message.currency !== undefined && message.currency !== originalCurrency))) return null;
    const savedCurrency = (wait && !paused ? originalCurrency : message.currency) ?? DEFAULT_CURRENCY;
    const changes: Record<string, unknown> = {};
    if (waitStartedAt !== undefined) {
      delete waits[host];
      changes[WAITS_KEY] = waits;
    }
    if (!isRewarded(kind)) {
      const settings = await getSettings();
      if (kind === 'essential') {
        const passes = await getPassLog();
        if (passesUsedInWindow(passes, now) >= settings.passesPerWeek) return null;
        changes[PASS_LOG_KEY] = [...passes, { host, amount, at: now, currency: savedCurrency }].slice(-PASS_LOG_CAP);
      }
      changes[UNLOCKS_KEY] = { ...unlocks, [host]: now + settings.unlockMinutes * 60_000 };
    }
    const [decisions, economy] = await Promise.all([getDecisions(), getEconomy()]);
    const award = awardFor(kind, host, decisions, now);
    economy.credits += award;
    economy.totalEarned += award;
    if (isRewarded(kind)) {
      if (savedCurrency === 'CAD') economy.moneyKeptCAD += amount;
      else if (savedCurrency === 'USD') economy.moneyKept += amount;
      economy.resistedCount += 1;
    }
    decisions.push({ kind, host, amount, at: now, currency: savedCurrency });
    economy.bestStreak = Math.max(economy.bestStreak, dayStreak(decisions, now));
    // Hold the state lock until the originating tab checks the live receipt and replays its own action.
    // A stale receipt, detached control, or closed tab must leave the elapsed wait intact.
    if (paused && kind === 'unlocked' && !(await replayReviewed?.())) return null;
    await browser.storage.local.set({
      ...changes, [DECISIONS_KEY]: decisions.slice(-DECISION_CAP), [ECONOMY_KEY]: economy,
    });
    return award;
  });
}

// Bandit's den: owned items and the equipped weather theme.
// All game state stays device-local in v1. See PLAN.md, section 3.
export interface DenState {
  owned: Record<string, true>;
  theme: string;
  care?: Care;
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
    ...(den.care ? { care: den.care } : {}),
  };
}

export function buyItem(itemId: string) {
  return withStateWrite(async () => {
    const [economy, den] = await Promise.all([getEconomy(), getDen()]);
    const result = applyPurchase(economy, den, itemId);
    if (result.ok) {
      await browser.storage.local.set({ [ECONOMY_KEY]: result.economy, [DEN_KEY]: result.den });
    }
    return result;
  });
}

export function shareCare(id: string) {
  return withStateWrite(async () => {
    const den = await getDen();
    const result = applyCare(den, id, Date.now());
    if (result.played && JSON.stringify(den.care) !== JSON.stringify(result.care)) {
      await browser.storage.local.set({ [DEN_KEY]: { ...den, care: result.care } });
    }
    return result;
  });
}

export function setTheme(themeId: string): Promise<void> {
  return withStateWrite(async () => {
    const den = await getDen();
    if (themeId !== DEFAULT_THEME && !den.owned[themeId]) return;
    await browser.storage.local.set({ [DEN_KEY]: { ...den, theme: themeId } });
  });
}

export async function getPassLog(): Promise<PassUse[]> {
  const stored = (await browser.storage.local.get(PASS_LOG_KEY)) as Record<string, unknown>;
  return (stored[PASS_LOG_KEY] as PassUse[] | undefined) ?? [];
}
