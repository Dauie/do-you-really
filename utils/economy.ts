// Pure credit and streak logic. No browser APIs live here.
// See PLAN.md, section 3: flat rewards, daily cap, same-site decay,
// streak multiplier capped at x2. Rewards never scale with price.

import type { Decision, DecisionKind } from './state';

const DAY_MS = 86_400_000;
export const DAILY_CAP = 3;

export function isRewarded(kind: DecisionKind): boolean {
  return kind === 'declined' || kind === 'resisted';
}

// Local calendar day key. The day boundary follows the user's clock.
export function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

// Consecutive days with at least one rewarded decision.
// If today has none yet, the streak from yesterday stays alive.
export function dayStreak(log: Decision[], now: number): number {
  const days = new Set(
    log.filter((decision) => isRewarded(decision.kind)).map((d) => dayKey(d.at)),
  );
  const cursor = new Date(now);
  cursor.setHours(0, 0, 0, 0);
  if (!days.has(dayKey(cursor.getTime()))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function awardFor(
  kind: DecisionKind,
  host: string,
  log: Decision[],
  now: number,
): number {
  if (!isRewarded(kind)) return 0;
  const base = kind === 'resisted' ? 25 : 10;
  // Daily cap: the first three rewarded decisions of the day pay in full.
  const todayKey = dayKey(now);
  const todayCount = log.filter(
    (decision) => isRewarded(decision.kind) && dayKey(decision.at) === todayKey,
  ).length;
  if (todayCount >= DAILY_CAP) return 1;
  // Streak multiplier: +10% per streak day, capped at x2.
  const withThis = [...log, { kind, host, amount: 0, at: now }];
  const streak = dayStreak(withThis, now);
  const multiplier = Math.min(2, 1 + 0.1 * Math.max(0, streak - 1));
  // Same-site decay: the second reward on one site within 24 h pays half.
  const sameSite = log.some(
    (decision) =>
      isRewarded(decision.kind) && decision.host === host && now - decision.at < DAY_MS,
  );
  return Math.floor(base * multiplier * (sameSite ? 0.5 : 1));
}
