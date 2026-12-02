// Pure gate logic. No browser APIs live here, so unit tests stay simple.

// Gate settings sync across devices through the browser account.
// See PLAN.md, section 5.
export interface GateSettings {
  smallThreshold: number; // Below this: short reflection only.
  largeThreshold: number; // At this: the long wait.
  reflectionSeconds: number;
  midWaitMinutes: number; // 1440 = 24 h.
  largeWaitMinutes: number; // 4320 = 72 h.
  unlockMinutes: number;
  passesPerWeek: number;
  allowlist: string[];
}

export const DEFAULT_SETTINGS: GateSettings = {
  smallThreshold: 25,
  largeThreshold: 250,
  reflectionSeconds: 10,
  midWaitMinutes: 1440,
  largeWaitMinutes: 4320,
  unlockMinutes: 10,
  passesPerWeek: 3,
  allowlist: [],
};

// One wait per site. Timers are timestamps, so waits survive restarts.
export interface Wait {
  host: string;
  origin: string;
  amount: number;
  startedAt: number;
  endsAt: number;
}

export type GateBucket = 'small' | 'mid' | 'large';

export type GatePhase =
  | 'allow' // Pass the click through.
  | 'gate' // No wait yet. Ask for the amount and the first decision.
  | 'waiting' // A wait is running. Show the countdown.
  | 'reask'; // The wait ended. Ask again.

const DAY_MS = 86_400_000;
export const PASS_WINDOW_MS = 7 * DAY_MS;

export function bucketFor(amount: number, settings: GateSettings): GateBucket {
  if (amount < settings.smallThreshold) return 'small';
  if (amount < settings.largeThreshold) return 'mid';
  return 'large';
}

export function waitMinutesFor(bucket: GateBucket, settings: GateSettings): number {
  return bucket === 'large' ? settings.largeWaitMinutes : settings.midWaitMinutes;
}

// An allowlist entry covers the domain and its subdomains.
export function isAllowlisted(host: string, allowlist: string[]): boolean {
  return allowlist.some((entry) => host === entry || host.endsWith('.' + entry));
}

export function passesUsedInWindow(passLog: { at: number }[], now: number): number {
  return passLog.filter((use) => now - use.at < PASS_WINDOW_MS).length;
}

export function evaluateGate(snapshot: {
  now: number;
  unlockUntil: number;
  wait?: Wait;
}): GatePhase {
  if (snapshot.unlockUntil > snapshot.now) return 'allow';
  const wait = snapshot.wait;
  if (wait) return wait.endsAt > snapshot.now ? 'waiting' : 'reask';
  return 'gate';
}

// Fail-open helper. If state cannot load, the caller must let the
// purchase pass. See PLAN.md, section 2: never break a real purchase.
export async function tryLoad<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch {
    return null;
  }
}
