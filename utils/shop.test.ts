// Shop rule tests: purchase flow, trophies, badges.

import { describe, expect, it } from 'vitest';
import { applyPurchase, earnedBadges, trophiesFor } from './shop';
import { DEFAULT_DEN, DEFAULT_ECONOMY } from './state';

describe('applyPurchase', () => {
  it('takes the price and marks the item owned', () => {
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 100 }, { ...DEFAULT_DEN }, 'trink-coin');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.economy.credits).toBe(70);
    expect(result.den.owned['trink-coin']).toBe(true);
  });

  it('never mutates its inputs', () => {
    const economy = { ...DEFAULT_ECONOMY, credits: 100 };
    const den = { ...DEFAULT_DEN };
    applyPurchase(economy, den, 'trink-coin');
    expect(economy.credits).toBe(100);
    expect(den.owned).toEqual({});
  });

  it('rejects a duplicate purchase', () => {
    const den = { ...DEFAULT_DEN, owned: { 'trink-coin': true as const } };
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 100 }, den, 'trink-coin');
    expect(result).toEqual({ ok: false, reason: 'owned' });
  });

  it('rejects a purchase without enough credits', () => {
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 79 }, { ...DEFAULT_DEN }, 'trink-crystal');
    expect(result).toEqual({ ok: false, reason: 'credits' });
  });

  it('rejects an unknown item id', () => {
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 100 }, { ...DEFAULT_DEN }, 'nope');
    expect(result).toEqual({ ok: false, reason: 'missing' });
  });
});

describe('trophiesFor', () => {
  it('awards trophies at each money-kept milestone', () => {
    expect(trophiesFor(99)).toHaveLength(0);
    expect(trophiesFor(100).map((trophy) => trophy.id)).toEqual(['trophy-brass']);
    expect(trophiesFor(500).map((trophy) => trophy.id)).toEqual(['trophy-brass', 'trophy-silver']);
    expect(trophiesFor(1500)).toHaveLength(3);
  });
});

describe('earnedBadges', () => {
  it('unlocks each badge at its threshold', () => {
    const none = earnedBadges({ ...DEFAULT_ECONOMY });
    expect(none.every((badge) => !badge.earned)).toBe(true);

    const sale = earnedBadges({ ...DEFAULT_ECONOMY, resistedCount: 1 });
    expect(sale.find((badge) => badge.id === 'badge-sale')?.earned).toBe(true);

    const streak = earnedBadges({ ...DEFAULT_ECONOMY, bestStreak: 30 });
    expect(streak.find((badge) => badge.id === 'badge-streak')?.earned).toBe(true);

    const kept = earnedBadges({ ...DEFAULT_ECONOMY, moneyKept: 500 });
    expect(kept.find((badge) => badge.id === 'badge-kept')?.earned).toBe(true);
  });
});
