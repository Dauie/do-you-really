// Shop catalog and purchase rules. Pure data and logic, no browser APIs.
// Pricing target, PLAN.md section 3: 2 decisions per day buys a small
// item every few days. A den expansion takes weeks.

import { dayKey } from './economy';
import { msg } from './i18n';
import type { DenState, Economy } from './state';

export type ShopCategory = 'snack' | 'toy' | 'furniture' | 'expansion' | 'theme' | 'trinket';

export type SceneBox = readonly [x: number, y: number, width: number, height: number];

export interface ShopItem {
  id: string;
  category: ShopCategory;
  price: number;
  // The illustration uses a 720 by 354 coordinate system.
  spot?: [x: number, y: number, size: number];
  room?: SceneBox;
  care?: CareCue;
}

export const CATEGORY_ORDER: ShopCategory[] = [
  'snack',
  'toy',
  'furniture',
  'expansion',
  'theme',
  'trinket',
];

export const DEFAULT_THEME = 'theme-clear';

export interface CareCue {
  label: string;
  act: 'taste' | 'inspect' | 'resting' | 'sleeping' | 'lamp' | 'fetch';
  target?: [x: number, y: number];
  floor?: number;
  joy: number;
}

// Each room includes the space an item uses while it moves.
export const TRINKET_STONE: SceneBox = [207, 289, 83, 58];
export const TROPHY_SLOTS: ReadonlyArray<readonly [number, number, number]> =
  [[532,153,30],[581,153,30],[630,153,30]];

export const CATALOG: ShopItem[] = [
  { id: 'snack-toast', category: 'snack', price: 10, care: { label: msg('ui.shop.care.snack-toast'), act: 'taste', joy: 8 } },
  { id: 'snack-jam', category: 'snack', price: 12, care: { label: msg('ui.shop.care.snack-jam'), act: 'taste', joy: 10 } },
  { id: 'snack-cake', category: 'snack', price: 15, care: { label: msg('ui.shop.care.snack-cake'), act: 'taste', joy: 12 } },
  { id: 'toy-tube', room: [487, 291, 66, 56], category: 'toy', price: 12, care: { label: msg('ui.shop.care.toy-tube'), act: 'inspect', joy: 4, target: [507, 324], floor: 339 } },
  { id: 'toy-ball', category: 'toy', price: 15, care: { label: msg('ui.shop.care.toy-ball'), act: 'fetch', joy: 5 } },
  { id: 'toy-puzzle', room: [560, 289, 59, 58], category: 'toy', price: 18, care: { label: msg('ui.shop.care.toy-puzzle'), act: 'inspect', joy: 5, target: [588, 323], floor: 339 } },
  { id: 'furn-rug', room: [295, 289, 184, 58], category: 'furniture', price: 20, care: { label: msg('ui.shop.care.furn-rug'), act: 'resting', joy: 4, target: [387, 328], floor: 328 } },
  { id: 'furn-hammock', room: [16, 288, 185, 59], category: 'furniture', price: 28, care: { label: msg('ui.shop.care.furn-hammock'), act: 'sleeping', joy: 5, target: [110, 326], floor: 326 } },
  { id: 'furn-lamp', room: [627, 286, 74, 61], category: 'furniture', price: 36, spot: [633, 290, 61], care: { label: msg('ui.shop.care.furn-lamp'), act: 'lamp', joy: 0 } },
  { id: 'exp-corner', room: [25, 114, 180, 128], category: 'expansion', price: 60, care: { label: msg('ui.shop.care.exp-corner'), act: 'sleeping', joy: 6, target: [111, 215], floor: 215 } },
  { id: 'exp-loft', room: [488, 188, 229, 51], category: 'expansion', price: 90, care: { label: msg('ui.shop.care.exp-loft'), act: 'inspect', joy: 6, target: [597, 208] } },
  { id: 'theme-rain', category: 'theme', price: 25 },
  { id: 'theme-snow', category: 'theme', price: 35 },
  { id: 'theme-dusk', category: 'theme', price: 45 },
  { id: 'trink-coin', room: [516, 116, 32, 33], category: 'trinket', price: 30, spot: [519, 120, 28], care: { label: msg('ui.shop.care.trink-coin'), act: 'inspect', joy: 3, target: [248, 318], floor: 332 } },
  { id: 'trink-marble', room: [558, 116, 32, 33], category: 'trinket', price: 45, spot: [560, 119, 28], care: { label: msg('ui.shop.care.trink-marble'), act: 'inspect', joy: 4, target: [248, 318], floor: 332 } },
  { id: 'trink-spoon', room: [599, 116, 32, 33], category: 'trinket', price: 60, spot: [601, 120, 28], care: { label: msg('ui.shop.care.trink-spoon'), act: 'inspect', joy: 4, target: [248, 318], floor: 332 } },
  { id: 'trink-crystal', room: [639, 116, 32, 33], category: 'trinket', price: 80, spot: [642, 120, 28], care: { label: msg('ui.shop.care.trink-crystal'), act: 'inspect', joy: 5, target: [248, 318], floor: 332 } },
];

export function byId(id: string): ShopItem | undefined {
  return CATALOG.find((item) => item.id === id);
}

export function sceneObstacles(owned: DenState['owned'], hasTrophies: boolean): SceneBox[] {
  const boxes: SceneBox[] = [];
  if (owned['exp-corner']) boxes.push(byId('exp-corner')!.room!);
  const loft = owned['exp-loft'];
  const trinkets = CATALOG.some(item => item.category === 'trinket' && owned[item.id]);
  // The ledges mount on the same trunk. Do not let the ball lodge between them.
  if (loft || trinkets || hasTrophies) {
    const top = trinkets ? 116 : hasTrophies ? 153 : 188;
    const bottom = loft ? 239 : hasTrophies ? 191 : 156;
    boxes.push([loft ? 488 : 506, top, loft ? 229 : 181, bottom - top]);
  }
  return boxes;
}

export type PurchaseResult =
  | { ok: true; economy: Economy; den: DenState }
  | { ok: false; reason: 'missing' | 'owned' | 'credits' };

// Pure purchase check. Never mutates its inputs.
export function applyPurchase(
  economy: Economy,
  den: DenState,
  itemId: string,
): PurchaseResult {
  const item = byId(itemId);
  if (!item) return { ok: false, reason: 'missing' };
  if (den.owned[itemId]) return { ok: false, reason: 'owned' };
  if (economy.credits < item.price) return { ok: false, reason: 'credits' };
  return {
    ok: true,
    economy: { ...economy, credits: economy.credits - item.price },
    den: { ...den, owned: { ...den.owned, [itemId]: true }, theme: item.category === 'theme' ? item.id : den.theme },
  };
}

export interface Care {
  joy: number;
  day: string;
  shared: string[];
  lampOff?: boolean;
}

export const DEFAULT_CARE: Care = { joy: 0, day: '', shared: [] };

export function careFor(den: DenState, now: number): Care {
  const saved = den.care ?? DEFAULT_CARE;
  const day = dayKey(now);
  return { ...saved, day, shared: day === saved.day ? saved.shared : [] };
}

export function applyCare(den: DenState, id: string, now: number): { care: Care; played: boolean } {
  const cue = id === 'pet' ? { joy: 4 } : den.owned[id] && byId(id)?.care;
  const care = careFor(den, now);
  if (!cue) return { care, played: false };
  if ('act' in cue && cue.act === 'lamp') return { care: { ...care, lampOff: !care.lampOff }, played: true };
  if (care.shared.includes(id)) return { care, played: !('act' in cue && cue.act === 'taste') };
  return { care: { ...care, shared: [...care.shared, id], joy: Math.min(100, care.joy + cue.joy) }, played: true };
}

// Money-kept milestone trophies. Derived, never bought.
export interface Trophy {
  id: string;
  at: number;
}

export const TROPHIES: Trophy[] = [
  { id: 'trophy-brass', at: 100 },
  { id: 'trophy-silver', at: 500 },
  { id: 'trophy-crystal', at: 1500 },
];

export function trophiesFor(moneyKept: number): Trophy[] {
  return TROPHIES.filter((trophy) => moneyKept >= trophy.at);
}

export type BadgeId = 'badge-sale' | 'badge-streak' | 'badge-kept';

export function earnedBadges(economy: Economy): { id: BadgeId; earned: boolean }[] {
  // Counting either currency alone earns the badge. Never add the two totals.
  const kept = Math.max(economy.moneyKept, economy.moneyKeptCAD);
  return [
    { id: 'badge-sale', earned: economy.resistedCount >= 1 },
    { id: 'badge-streak', earned: economy.bestStreak >= 30 },
    { id: 'badge-kept', earned: kept >= 500 },
  ];
}
