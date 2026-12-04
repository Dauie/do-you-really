// Shop rule tests: purchase flow, trophies, badges.

import { afterEach, describe, expect, it, vi } from 'vitest';
import finds from '../assets/finds.svg?raw';
import clearingArt from '../assets/hollow.svg?raw';
import { applyCare, applyPurchase, careFor, CATALOG, DEFAULT_THEME, earnedBadges, sceneObstacles, TROPHIES, TROPHY_SLOTS, TRINKET_STONE, trophiesFor, type SceneBox } from './shop';
import { applyGateWrite, buyItem, DEFAULT_DEN, DEFAULT_ECONOMY, ECONOMY_KEY, DECISIONS_KEY, DEN_KEY, WAITS_KEY } from './state';

import { FLOOR, RADIUS } from './play';

const { local, sync } = vi.hoisted(() => ({ local: { get: vi.fn(), set: vi.fn() }, sync: { get: vi.fn() } }));
vi.mock('wxt/browser', () => ({ browser: { storage: {
  local, sync,
} } }));

describe('den artwork', () => {
  it('provides an illustration for every find, sky, and trophy', () => {
    for (const id of [DEFAULT_THEME, ...CATALOG.map(i=>i.id), ...TROPHIES.map(t=>t.id)]) {
      expect(finds).toContain(`id="art-${id}"`);
    }
  });
  it('resolves each SVG reference to one definition', () => {
    const markup = clearingArt + finds;
    const ids = [...markup.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const [, link] of markup.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) expect(ids).toContain(link);
  });
  it('adds ball obstacles only for fixtures that are present', () => {
    expect(sceneObstacles({}, false)).toEqual([]);
    expect(sceneObstacles({ 'furn-lamp': true }, false)).toEqual([]);
    expect(sceneObstacles({ 'exp-corner': true }, false)).toHaveLength(1);
    const [shelves] = sceneObstacles({ 'trink-coin': true, 'exp-loft': true }, true);
    expect(shelves![1] + shelves![3]).toBeLessThan(FLOOR-2*RADIUS);
  });
  it('assigns each displayed prop its own room', () => {
    for (const item of CATALOG) {
      if (item.category === 'theme' || item.category === 'snack' || item.id === 'toy-ball') {
        expect(item.room).toBeUndefined();
        continue;
      }
      expect(item.room).toBeDefined();
    }
  });

  it('separates every piece, including moving props, with room to spare', () => {
    const boxes: { id: string; room: SceneBox }[] = [
      ...CATALOG.flatMap(item => item.room ? [{ id: item.id, room: item.room }] : []),
      ...TROPHY_SLOTS.map(([x,y,s],i) => ({ id: TROPHIES[i]!.id, room: [x,y,s,s] as const })),
      { id: 'trinket stone', room: TRINKET_STONE },
      { id: 'ground ball path', room: [0,FLOOR-2*RADIUS,720,2*RADIUS] },
    ];
    for (const [i,{ id, room: [x,y,w,h] }] of boxes.entries()) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x+w).toBeLessThanOrEqual(720);
      expect(y+h).toBeLessThanOrEqual(354);
      for (const other of boxes.slice(i+1)) {
        const [a,b,c,d] = other.room;
        const gap = Math.max(x-a-c, a-x-w, y-b-d, b-y-h);
        expect(gap, `${id} and ${other.id}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe('sharing care', () => {
  const now = new Date(2026, 5, 10, 12).getTime();
  const later = now + 86_400_000;
  const den: typeof DEFAULT_DEN = { ...DEFAULT_DEN, owned: { 'snack-jam': true, 'furn-lamp': true, 'toy-ball': true } };
  it('gives every item a care action or a sky change', () => {
    for (const item of CATALOG) {
      if (item.category !== 'theme') expect(item.care?.label).toBeTruthy();
    }
  });
  it('serves each owned recipe once per day without consuming it', () => {
    const first = applyCare(den, 'snack-jam', now);
    expect(first).toMatchObject({ played: true, care: { joy: 10 } });
    const after = { ...den, care: first.care };
    expect(applyCare(after, 'snack-jam', now).played).toBe(false);
    expect(applyCare(after, 'snack-jam', later)).toMatchObject({ played: true, care: { joy: 20 } });
    expect(after.owned['snack-jam']).toBe(true);
  });
  it('never reduces joy after time away', () => {
    const first = applyCare(den, 'pet', now);
    expect(careFor({ ...den, care: first.care }, later + 60*86400000)).toMatchObject({ joy: 4, shared: [] });
  });
  it('permits repeat play but does not repeat the happiness gain', () => {
    const first = applyCare(den, 'toy-ball', now);
    expect(applyCare({ ...den, care: first.care }, 'toy-ball', now)).toEqual({ played: true, care: first.care });
    expect(applyCare(den, 'snack-toast', now).played).toBe(false);
  });
  it('preserves care through purchases and caps joy at 100', () => {
    const first = applyCare(den, 'furn-lamp', now);
    expect(first).toMatchObject({ care: { lampOff: true } });
    const withCare = { ...den, care: { ...first.care, joy: 99 } };
    expect(applyCare(withCare, 'pet', now).care.joy).toBe(100);
    expect(applyPurchase({ ...DEFAULT_ECONOMY, credits: 15 }, withCare, 'snack-toast'))
      .toMatchObject({ ok: true, den: { care: withCare.care } });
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
  function storage(passesPerWeek = 1) {
    const data: Record<string, unknown> = {};
    sync.get.mockResolvedValue({ 'gate:settings': { passesPerWeek } });
    local.get.mockImplementation(async (key: string) => structuredClone({ [key]: data[key] }));
    local.set.mockImplementation(async changes => { Object.assign(data, structuredClone(changes)); });
    let tail: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_: string, write: () => Promise<unknown>) => {
      const result = tail.then(write);
      tail = result.catch(() => {});
      return result;
    } } });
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
  it('stores only public return paths and keeps waits for different stores', async () => {
    const data = storage();
    const time = { startedAt: 100, endsAt: 200, amount: 50 };
    const first = { ...time, host, origin: 'https://shop.test', returnPath: '/checkout' };
    const second = { ...time, host: 'other.test', origin: 'https://other.test' };
    await applyGateWrite({ type: 'gate:start', wait: first });
    await applyGateWrite({ type: 'gate:start', wait: { ...second, returnPath: '/checkout/session-id' } });
    expect(data[WAITS_KEY]).toEqual({ [host]: first, 'other.test': second });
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
  it('charges one pass when two open prompts confirm with three passes available', async () => {
    const data = storage(3);
    const pass = { type: 'gate:decide', kind: 'essential', host, amount: 40 } as const;
    expect(await Promise.all([applyGateWrite(pass), applyGateWrite(pass)])).toEqual([0, null]);
    expect(data['gate:passLog']).toHaveLength(1);
    expect(data[DECISIONS_KEY]).toHaveLength(1);
  });
  it('rejects a stale decline, confirmation, or wait without extending the unlock', async () => {
    const data = storage(3);
    const decide = { type: 'gate:decide', kind: 'reflected', host, amount: 12 } as const;
    await applyGateWrite(decide);
    const saved = structuredClone(data);
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 12 };
    for (const kind of ['declined', 'essential', 'reflected'] as const) {
      await expect(applyGateWrite({ ...decide, kind })).resolves.toBeNull();
    }
    await expect(applyGateWrite({ type: 'gate:start', wait })).resolves.toBeNull();
    expect(data).toEqual(saved);
    await expect(applyGateWrite({ ...decide, host: 'checkout.shop.test' })).resolves.toBe(0);
    data['gate:unlocks'] = { [host]: Date.now() - 1 };
    await expect(applyGateWrite({ type: 'gate:start', wait })).resolves.toBe(200);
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
