// Shop rule tests: purchase flow, trophies, badges.

import { afterEach, describe, expect, it, vi } from 'vitest';
import finds from '../assets/finds.svg?raw';
import clearingArt from '../assets/hollow.svg?raw';
import { applyCare, applyPurchase, careFor, CATALOG, DEFAULT_THEME, earnedBadges, sceneObstacles, TROPHIES, TROPHY_SLOTS, TRINKET_STONE, trophiesFor, type SceneBox } from './shop';
import type { Currency } from './gate';
import { applyGateWrite, buyItem, DEFAULT_DEN, DEFAULT_ECONOMY, ECONOMY_KEY, DECISIONS_KEY, DEN_KEY, readBackupRecords, WAITS_KEY } from './state';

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
  const eur = 'EUR' as Currency; // An unsupported code, to test rejection.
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
    const first = { ...time, host, origin: 'https://shop.test', returnPath: '/checkout', currency: 'USD' as const };
    const second = { ...time, host: 'other.test', origin: 'https://other.test', currency: 'USD' as const };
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
  it('rejects corrupt amounts, null currency, and mismatches with the saved wait', async () => {
    const data = storage();
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 30, currency: 'CAD' as const };
    for (const amount of [Number.NaN, Number.POSITIVE_INFINITY, -30]) {
      await expect(applyGateWrite({ type: 'gate:start', wait: { ...wait, amount } })).resolves.toBeNull();
    }
    await applyGateWrite({ type: 'gate:start', wait: { ...wait, currency: null as never } });
    expect(data[WAITS_KEY]).toBeUndefined();
    await applyGateWrite({ type: 'gate:start', wait });
    for (const amount of [Number.NaN, Number.POSITIVE_INFINITY, -30, 29]) {
      await expect(applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount, waitStartedAt: 100 })).resolves.toBeNull();
    }
    await expect(applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 30, waitStartedAt: 100, currency: null as never })).resolves.toBeNull();
    // A saved wait that carries a corrupt currency is not resolved as USD.
    data[WAITS_KEY] = { [host]: { ...wait, currency: null as never } };
    await expect(applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 30, waitStartedAt: 100 })).resolves.toBeNull();
    expect(data[DECISIONS_KEY]).toBeUndefined();
    expect(data[WAITS_KEY]).toHaveProperty(host);
  });
  it('keeps USD and CAD totals apart on the same economy and earns CAD badges', async () => {
    const data = storage();
    await applyGateWrite({ type: 'gate:start', wait: { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 50, currency: 'USD' as const } });
    await applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 50, waitStartedAt: 100 });
    data['gate:unlocks'] = {};
    await applyGateWrite({ type: 'gate:start', wait: { host, origin: 'https://shop.test', startedAt: 300, endsAt: 400, amount: 60, currency: 'CAD' as const } });
    await applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 60, waitStartedAt: 300 });
    // Both totals are read from one accumulator. No sum mixes the two currencies.
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 50, moneyKeptCAD: 60 });
    expect(data[DECISIONS_KEY]).toEqual([
      expect.objectContaining({ amount: 50, currency: 'USD' as const }),
      expect.objectContaining({ amount: 60, currency: 'CAD' as const }),
    ]);
    // One currency alone can reach the threshold. No sum mixes the two currencies.
    expect(earnedBadges({ ...DEFAULT_ECONOMY, moneyKept: 500 }).find(badge => badge.id === 'badge-kept')?.earned).toBe(true);
    expect(earnedBadges({ ...DEFAULT_ECONOMY, moneyKeptCAD: 500 }).find(badge => badge.id === 'badge-kept')?.earned).toBe(true);
    expect(earnedBadges({ ...DEFAULT_ECONOMY, moneyKept: 400, moneyKeptCAD: 400 }).find(badge => badge.id === 'badge-kept')?.earned).toBe(false);
  });
  it('records CAD and USD lifetime totals separately', async () => {
    const data = storage();
    const cadWait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 50, currency: 'CAD' as const };
    await applyGateWrite({ type: 'gate:start', wait: cadWait });
    const decline = { type: 'gate:decide', kind: 'resisted', host, amount: 50, waitStartedAt: 100 } as const;
    // The saved CAD wait cannot be resolved as USD, and an unknown currency is rejected.
    expect(await applyGateWrite({ ...decline, currency: 'USD' as const })).toBeNull();
    expect(await applyGateWrite({ ...decline, currency: eur })).toBeNull();
    expect(data[DECISIONS_KEY]).toBeUndefined();
    // The caller may omit the currency. The saved CAD wait still resolves as CAD.
    await expect(applyGateWrite(decline)).resolves.toBe(25);
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 50 });
    const usdData = storage();
    const usdWait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 50 };
    await applyGateWrite({ type: 'gate:start', wait: usdWait });
    await applyGateWrite(decline);
    expect(usdData[ECONOMY_KEY]).toMatchObject({ moneyKept: 50, moneyKeptCAD: 0 });
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 50 });
  });
  it('records CAD passes and decisions with the saved wait currency', async () => {
    const data = storage(1);
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 12, currency: 'CAD' as const };
    await applyGateWrite({ type: 'gate:start', wait });
    await applyGateWrite({ type: 'gate:decide', kind: 'essential', host, amount: 12, waitStartedAt: 100 });
    expect(data['gate:passLog']).toEqual([{ host, amount: 12, at: expect.any(Number), currency: 'CAD' as const }]);
    expect(data[DECISIONS_KEY]).toEqual([expect.objectContaining({ currency: 'CAD' as const })]);
    // A pass is not a declined purchase. It saves no money-kept total.
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 0 });
    const kept = { ...wait, startedAt: 300, endsAt: 400 };
    data['gate:unlocks'] = {}; // The pass unlocked the site. Clear it to test again.
    await applyGateWrite({ type: 'gate:start', wait: kept });
    await applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 12, waitStartedAt: 300 });
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 12 });
  });
  it('treats a legacy wait without currency as USD', async () => {
    const data = storage();
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 30 };
    await applyGateWrite({ type: 'gate:start', wait });
    expect(data[WAITS_KEY]).toEqual({ [host]: { ...wait, currency: 'USD' as const } });
    await applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 30, waitStartedAt: 100 });
    expect(data[DECISIONS_KEY]).toEqual([expect.objectContaining({ amount: 30, currency: 'USD' as const })]);
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 30, moneyKeptCAD: 0 });
  });
  it('saves an untracked currency, awards credits, and keeps no savings total', async () => {
    const data = storage(1);
    const other = 'other' as const;
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 80, currency: other };
    await applyGateWrite({ type: 'gate:start', wait });
    expect(data[WAITS_KEY]).toEqual({ [host]: wait });
    // A decline still earns credits, but no USD or CAD savings accumulate.
    await expect(applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 80, waitStartedAt: 100 })).resolves.toBe(25);
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 0, totalEarned: 25 });
    expect(data[DECISIONS_KEY]).toEqual([expect.objectContaining({ amount: 80, currency: other })]);
    // A pass records the untracked currency and does not add savings either.
    data['gate:unlocks'] = {};
    await applyGateWrite({ type: 'gate:decide', kind: 'essential', host, amount: 20, currency: other });
    expect(data['gate:passLog']).toEqual([expect.objectContaining({ amount: 20, currency: other })]);
    expect(data[ECONOMY_KEY]).toMatchObject({ moneyKept: 0, moneyKeptCAD: 0 });
    // A mismatched currency never resolves an untracked wait.
    data['gate:unlocks'] = {};
    await applyGateWrite({ type: 'gate:start', wait: { ...wait, startedAt: 300, endsAt: 400 } });
    await expect(applyGateWrite({ type: 'gate:decide', kind: 'resisted', host, amount: 80, waitStartedAt: 300, currency: 'USD' as const })).resolves.toBeNull();
    expect(data[DECISIONS_KEY]).toHaveLength(2);
  });
  it('rejects a start with an unknown currency without saving it', async () => {
    const data = storage();
    const wait = { host, origin: 'https://shop.test', startedAt: 100, endsAt: 200, amount: 12, currency: eur };
    await expect(applyGateWrite({ type: 'gate:start', wait })).resolves.toBeNull();
    expect(data[WAITS_KEY]).toBeUndefined();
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

describe('readBackupRecords', () => {
  const kind = { kind: 'resisted' as const, host: 'shop.test', amount: 40, at: 1000 };
  it('accepts a v2 file with explicit USD or CAD currencies', () => {
    const usd = readBackupRecords(2, [{ ...kind, currency: 'USD' as const }], DEFAULT_ECONOMY);
    expect(usd).not.toBeNull();
    expect(usd!.decisions[0]).toMatchObject({ amount: 40, at: 1000 });
    const cad = readBackupRecords(2, [{ ...kind, currency: 'CAD' as const }], DEFAULT_ECONOMY);
    expect(cad!.decisions[0]!.currency).toBe('CAD');
    const withCad = readBackupRecords(2, [], { ...DEFAULT_ECONOMY, moneyKeptCAD: 25 });
    expect(withCad!.economy.moneyKeptCAD).toBe(25);
  });
  it('treats a legacy v1 file as USD only', () => {
    const result = readBackupRecords(1, [{ ...kind }], { credits: 0, totalEarned: 0, moneyKept: 90, resistedCount: 1, bestStreak: 1 });
    // A v1 balance keeps the new CAD default at zero: the currencies do not mix.
    expect(result!.economy).toMatchObject({ moneyKept: 90, moneyKeptCAD: 0 });
    expect(readBackupRecords(1, [{ ...kind, currency: 'CAD' }], { moneyKept: 90 })).toBeNull();
    expect(readBackupRecords(1, [], { ...DEFAULT_ECONOMY, moneyKeptCAD: 10 })).toBeNull();
  });
  it('accepts a v3 file with an explicit untracked currency', () => {
    const result = readBackupRecords(3, [{ ...kind, at: 2000, currency: 'other' as Currency }], DEFAULT_ECONOMY);
    expect(result!.decisions[0]).toMatchObject({ amount: 40, currency: 'other', at: 2000 });
    expect(result!.economy).toEqual(DEFAULT_ECONOMY);
    expect(readBackupRecords(3, [{ ...kind, currency: 'USD' as Currency }], DEFAULT_ECONOMY)).not.toBeNull();
    // The backup file carries no untracked savings balance: no sum mixes currencies.
    expect(readBackupRecords(3, [], { ...DEFAULT_ECONOMY, moneyKeptCAD: 25 })).not.toBeNull();
    expect(readBackupRecords(3, [{ ...kind, currency: 'EUR' as Currency }], DEFAULT_ECONOMY)).toBeNull();
    expect(readBackupRecords(3, [{ ...kind, currency: 'other', kind: 'nope' }], DEFAULT_ECONOMY)).toBeNull();
  });
  it('rejects a v1 or v2 record with the untracked currency and rejects version 4', () => {
    const other = { ...kind, currency: 'other' as Currency };
    expect(readBackupRecords(1, [other], DEFAULT_ECONOMY)).toBeNull();
    expect(readBackupRecords(2, [other], DEFAULT_ECONOMY)).toBeNull();
    expect(readBackupRecords(4, [{ ...kind, currency: 'USD' as Currency }], DEFAULT_ECONOMY)).toBeNull();
  });
  it('rejects other versions, malformed records, and v1 balances claiming CAD', () => {
    const usdOnly = DEFAULT_ECONOMY;
    expect(readBackupRecords(5, [], usdOnly)).toBeNull();
    expect(readBackupRecords(2, 'nope', usdOnly)).toBeNull();
    expect(readBackupRecords(2, [], [])).toBeNull();
    expect(readBackupRecords(2, [], { ...usdOnly, credits: -1 })).toBeNull();
    expect(readBackupRecords(2, [null], usdOnly)).toBeNull();
    expect(readBackupRecords(2, [{ ...kind, currency: 'USD', kind: 'nope' }], usdOnly)).toBeNull();
    expect(readBackupRecords(2, [], { moneyKept: 20 })).toBeNull();
    expect(readBackupRecords(2, [], { ...DEFAULT_ECONOMY, moneyKeptEUR: 20 })).toBeNull();
    // A v2 record must name its currency explicitly. Unknown codes fail.
    expect(readBackupRecords(2, [{ ...kind }], DEFAULT_ECONOMY)).toBeNull();
    expect(readBackupRecords(2, [{ ...kind, currency: 'EUR' as Currency }], DEFAULT_ECONOMY)).toBeNull();
  });
  it('rejects invalid amounts and times in each record', () => {
    for (const bad of [{ ...kind, amount: Number.NaN }, { ...kind, amount: Number.POSITIVE_INFINITY }, { ...kind, amount: -5 }, { ...kind, at: -1000 }]) {
      expect(readBackupRecords(2, [{ ...bad, currency: 'USD' }], DEFAULT_ECONOMY)).toBeNull();
    }
    expect(readBackupRecords(2, [{ ...kind, currency: 'USD', amount: '40' }], DEFAULT_ECONOMY)).toBeNull();
  });
  it('rejects a token or a full URL as a host', () => {
    for (const host of ['user:token@shop.test', 'https://shop.test/checkout?token=1', 'shop.test/cart']) {
      expect(readBackupRecords(2, [{ ...kind, host, currency: 'USD' }], DEFAULT_ECONOMY)).toBeNull();
    }
    for (const host of ['localhost', '[::1]', '127.0.0.1']) {
      expect(readBackupRecords(2, [{ ...kind, host, currency: 'CAD' }], DEFAULT_ECONOMY)).not.toBeNull();
    }
  });
  it('drops unknown decision fields instead of retaining them', () => {
    const result = readBackupRecords(2, [{ ...kind, currency: 'USD' as const, token: 'secret', extra: true }], DEFAULT_ECONOMY);
    expect(result!.decisions).toEqual([{ ...kind, currency: 'USD' as const }]);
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
