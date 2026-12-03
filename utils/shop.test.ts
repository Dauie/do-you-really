// Shop rule tests: purchase flow, trophies, badges.

import { afterEach, describe, expect, it, vi } from 'vitest';
import finds from '../assets/finds.svg?raw';
import { applyPurchase, CATALOG, DEFAULT_THEME, earnedBadges, TROPHIES, trophiesFor } from './shop';
import { applyGateWrite, buyItem, DEFAULT_DEN, DEFAULT_ECONOMY, ECONOMY_KEY, DECISIONS_KEY, DEN_KEY, WAITS_KEY } from './state';

const local = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: {
  local, sync: { get: async () => ({ 'gate:settings': { passesPerWeek: 1 } }) },
} } }));

describe('den artwork', () => {
  it('provides an illustration for every find, sky, and trophy', () => {
    for (const id of [DEFAULT_THEME, ...CATALOG.map(i=>i.id), ...TROPHIES.map(t=>t.id)]) {
      expect(finds).toContain(`id="art-${id}"`);
    }
  });
  it('places each owned prop once and leaves the ball to the fetch controller', () => {
    for (const item of CATALOG) {
      if (item.category==='theme' || item.id==='toy-ball') {
        expect(item.spot).toBeUndefined();
        continue;
      }
      expect(item.spot).toBeDefined();
      const [x,y,size] = item.spot!;
      expect(Math.min(x,y,size)).toBeGreaterThan(0);
      expect(x+size).toBeLessThanOrEqual(720);
      expect(y+size).toBeLessThanOrEqual(354);
    }
  });
});

describe('applyPurchase', () => {
  it('takes the price and marks the item owned', () => {
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 100 }, { ...DEFAULT_DEN }, 'trink-coin');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.economy.credits).toBe(70);
    expect(result.den.owned['trink-coin']).toBe(true);
  });

  it('applies a purchased sky without changing the price', () => {
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 25 }, DEFAULT_DEN, 'theme-rain');
    expect(result).toMatchObject({ ok: true, economy: { credits: 0 },
      den: { theme: 'theme-rain', owned: { 'theme-rain': true } } });
  });

  it('keeps the current sky when Bandit gets a snack', () => {
    const den = { theme: 'theme-snow', owned: { 'theme-snow': true as const } };
    const result = applyPurchase({ ...DEFAULT_ECONOMY, credits: 10 }, den, 'snack-toast');
    expect(result).toMatchObject({ ok: true, den: { theme: 'theme-snow', owned: { 'theme-snow': true } } });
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

describe('saved checkout and shop records', () => {
  const host = 'shop.test';
  function storage() {
    const data: Record<string, unknown> = {};
    local.get.mockImplementation(async (key: string) => structuredClone({ [key]: data[key] }));
    local.set.mockImplementation(async changes => { Object.assign(data, structuredClone(changes)); });
    vi.stubGlobal('navigator', { locks: { request: (_: string, write: () => Promise<unknown>) => write() } });
    return data;
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
  it('consumes a wait and awards its credits in one write', async () => {
    const data = storage();
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 50 };
    await applyGateWrite({ type: 'gate:start', wait });
    expect(await applyGateWrite({ type: 'gate:start', wait: { ...wait, startedAt: 101 } })).toBeNull();
    const decline = { type: 'gate:decide', kind: 'resisted', host, amount: 50, waitStartedAt: 100 } as const;
    await expect(applyGateWrite(decline)).resolves.toBe(25);
    expect(local.set).toHaveBeenLastCalledWith(expect.objectContaining({
      [WAITS_KEY]: {}, [ECONOMY_KEY]: expect.objectContaining({ credits: 25 }), [DECISIONS_KEY]: [expect.objectContaining({ kind: 'resisted' })],
    }));
    await expect(applyGateWrite(decline)).resolves.toBeNull();
    expect(data[DECISIONS_KEY]).toHaveLength(1);
  });
  it('checks the remaining passes when the user confirms', async () => {
    const data = storage();
    const pass = { type: 'gate:decide', host, kind: 'essential', amount: 12 } as const;
    await expect(applyGateWrite(pass)).resolves.toBe(0);
    await expect(applyGateWrite({ ...pass, host: 'other.test' })).resolves.toBeNull();
    expect(data['gate:passLog']).toHaveLength(1);
    expect(data[DECISIONS_KEY]).toHaveLength(1);
    expect(Object.keys(data['gate:unlocks'] as object)).toEqual([host]);
  });
  it('does not unlock a site or consume a pass when storage rejects the write', async () => {
    const data = storage();
    local.set.mockRejectedValueOnce(new Error('quota'));
    await expect(applyGateWrite({ type: 'gate:decide', kind: 'essential', host, amount: 1 })).rejects.toThrow('quota');
    expect(data).toEqual({});
  });
  it('uses the latest wallet and inventory for each purchase', async () => {
    const data = storage();
    data[ECONOMY_KEY] = { ...DEFAULT_ECONOMY, credits: 24 };
    await buyItem('snack-toast');
    await buyItem('snack-jam');
    expect((await buyItem('toy-ball')).ok).toBe(false);
    expect(data[ECONOMY_KEY]).toMatchObject({ credits: 2 });
    expect(data[DEN_KEY]).toMatchObject({ owned: { 'snack-toast': true, 'snack-jam': true } });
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
