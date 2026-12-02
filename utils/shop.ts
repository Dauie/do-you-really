// Shop catalog and purchase rules. Pure data and logic, no browser APIs.
// Pricing target, PLAN.md section 3: 2 decisions per day buys a small
// item every few days. A den expansion takes weeks.

import type { DenState, Economy } from './state';

export type ShopCategory = 'snack' | 'toy' | 'furniture' | 'expansion' | 'theme' | 'trinket';

export interface ShopItem {
  id: string;
  category: ShopCategory;
  price: number;
  glyph: string;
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
  { id: 'snack-toast', category: 'snack', price: 10, glyph: '🍞' },
  { id: 'snack-jam', category: 'snack', price: 12, glyph: '🫙' },
  { id: 'snack-cake', category: 'snack', price: 15, glyph: '🍰' },
  { id: 'toy-tube', category: 'toy', price: 12, glyph: '🧻' },
  { id: 'toy-ball', category: 'toy', price: 15, glyph: '🎾' },
  { id: 'toy-puzzle', category: 'toy', price: 18, glyph: '🧩' },
  { id: 'furn-rug', category: 'furniture', price: 20, glyph: '🍀' },
  { id: 'furn-hammock', category: 'furniture', price: 28, glyph: '🍁' },
  { id: 'furn-lamp', category: 'furniture', price: 36, glyph: '🍄' },
  { id: 'exp-corner', category: 'expansion', price: 60, glyph: '🛋️' },
  { id: 'exp-loft', category: 'expansion', price: 90, glyph: '🪜' },
  { id: 'theme-rain', category: 'theme', price: 25, glyph: '🌧️' },
  { id: 'theme-snow', category: 'theme', price: 35, glyph: '❄️' },
  { id: 'theme-dusk', category: 'theme', price: 45, glyph: '🌅' },
  { id: 'trink-coin', category: 'trinket', price: 30, glyph: '🪙' },
  { id: 'trink-marble', category: 'trinket', price: 45, glyph: '🔮' },
  { id: 'trink-spoon', category: 'trinket', price: 60, glyph: '🥄' },
  { id: 'trink-crystal', category: 'trinket', price: 80, glyph: '💎' },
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
    den: { owned: { ...den.owned, [itemId]: true }, theme: den.theme },
  };
}

// Money-kept milestone trophies. Derived, never bought.
export interface Trophy {
  id: string;
  at: number;
  glyph: string;
}

export const TROPHIES: Trophy[] = [
  { id: 'trophy-brass', at: 100, glyph: '🥉' },
  { id: 'trophy-silver', at: 500, glyph: '🥈' },
  { id: 'trophy-crystal', at: 1500, glyph: '🏆' },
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
