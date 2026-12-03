// Shop catalog and purchase rules. Pure data and logic, no browser APIs.
// Pricing target, PLAN.md section 3: 2 decisions per day buys a small
// item every few days. A den expansion takes weeks.

import type { DenState, Economy } from './state';

export type ShopCategory = 'snack' | 'toy' | 'furniture' | 'expansion' | 'theme' | 'trinket';

export interface ShopItem {
  id: string;
  category: ShopCategory;
  price: number;
  // The illustration uses a 720 by 354 coordinate system.
  spot?: [x: number, y: number, size: number];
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

// Names and blurbs live in utils/copy.ts, keyed by item id.
export const CATALOG: ShopItem[] = [
  { id: 'snack-toast', category: 'snack', price: 10, spot: [122, 261, 34] },
  { id: 'snack-jam', category: 'snack', price: 12, spot: [150, 259, 31] },
  { id: 'snack-cake', category: 'snack', price: 15, spot: [177, 261, 34] },
  { id: 'toy-tube', category: 'toy', price: 12, spot: [463, 276, 39] },
  { id: 'toy-ball', category: 'toy', price: 15 },
  { id: 'toy-puzzle', category: 'toy', price: 18, spot: [506, 272, 38] },
  { id: 'furn-rug', category: 'furniture', price: 20, spot: [288, 173, 180] },
  { id: 'furn-hammock', category: 'furniture', price: 28, spot: [158, 137, 96] },
  { id: 'furn-lamp', category: 'furniture', price: 36, spot: [605, 196, 62] },
  { id: 'exp-corner', category: 'expansion', price: 60, spot: [89, 177, 91] },
  { id: 'exp-loft', category: 'expansion', price: 90, spot: [456, 86, 84] },
  { id: 'theme-rain', category: 'theme', price: 25 },
  { id: 'theme-snow', category: 'theme', price: 35 },
  { id: 'theme-dusk', category: 'theme', price: 45 },
  { id: 'trink-coin', category: 'trinket', price: 30, spot: [489, 151, 25] },
  { id: 'trink-marble', category: 'trinket', price: 45, spot: [511, 151, 25] },
  { id: 'trink-spoon', category: 'trinket', price: 60, spot: [535, 151, 25] },
  { id: 'trink-crystal', category: 'trinket', price: 80, spot: [554, 152, 25] },
];

export function byId(id: string): ShopItem | undefined {
  return CATALOG.find((item) => item.id === id);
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
    den: { owned: { ...den.owned, [itemId]: true }, theme: item.category === 'theme' ? item.id : den.theme },
  };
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
  return [
    { id: 'badge-sale', earned: economy.resistedCount >= 1 },
    { id: 'badge-streak', earned: economy.bestStreak >= 30 },
    { id: 'badge-kept', earned: economy.moneyKept >= 500 },
  ];
}
