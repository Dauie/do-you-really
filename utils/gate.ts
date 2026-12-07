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

export function normalizeSettings(input: Partial<GateSettings>): GateSettings {
  const number = (key: Exclude<keyof GateSettings, 'allowlist'>) => {
    const n = input[key];
    return typeof n === 'number' && Number.isFinite(n) ? n : DEFAULT_SETTINGS[key];
  };
  const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const smallThreshold = limit(number('smallThreshold'), 0, 1_000_000);
  const midWaitMinutes = limit(Math.round(number('midWaitMinutes')), 1, 43_200);
  const hosts = new Set<string>();
  for (const line of Array.isArray(input.allowlist) ? input.allowlist : []) {
    if (typeof line !== 'string') continue;
    const value = line.trim();
    if (!value || (/^[a-z][\w+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value))) continue;
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
      if (url.username || url.password || !url.hostname) continue;
      hosts.add(url.hostname.toLowerCase().replace(/\.$/, ''));
    } catch { /* Ignore invalid domain names. */ }
  }
  return {
    smallThreshold, largeThreshold: limit(number('largeThreshold'), smallThreshold, 1_000_000),
    reflectionSeconds: limit(Math.round(number('reflectionSeconds')), 5, 300),
    midWaitMinutes, largeWaitMinutes: limit(Math.round(number('largeWaitMinutes')), midWaitMinutes, 86_400),
    unlockMinutes: limit(Math.round(number('unlockMinutes')), 1, 60),
    passesPerWeek: limit(Math.round(number('passesPerWeek')), 0, 20), allowlist: [...hosts],
  };
}

// One wait per site. Timers are timestamps, so waits survive restarts.
// 'other' uses the cart's numeric total for the pause, but never for savings.
export type Currency = 'USD' | 'CAD' | 'other';

export interface Wait {
  host: string;
  origin: string;
  amount: number;
  currency?: Currency;
  startedAt: number;
  endsAt: number;
  returnPath?: string;
}

// Keep only common cart routes. Other paths can contain private checkout IDs.
const CART_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:(?:shop|store|gp)\/)?(?:cart|shopping-cart|basket|checkout)(?:\/(?:cart|checkout|index|view|review))?(?:\.html)?\/?$/i;

export function checkoutReturnPath(path: string | undefined): string | undefined {
  return path && CART_PATH.test(path) ? path : undefined;
}

export function cartReturnUrl(wait: Pick<Wait, 'origin' | 'host' | 'returnPath'>): URL | undefined {
  try {
    const url = new URL(wait.origin);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') ||
        url.origin !== wait.origin || url.hostname !== wait.host) return;
    const path = checkoutReturnPath(wait.returnPath);
    if (path) url.pathname = path;
    return url;
  } catch {
    return undefined;
  }
}

export function formatWaitLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

export type GateBucket = 'small' | 'mid' | 'large';

export type GatePhase =
  | 'allow' // Pass the click through.
  | 'gate' // No wait yet. Ask for the amount and the first decision.
  | 'waiting' // A wait is running. Show the countdown.
  | 'reask'; // The wait ended. Ask again.

const DAY_MS = 86_400_000;
export const PASS_WINDOW_MS = 7 * DAY_MS;

// Match every shipped language. The merchant and the browser need not use the same language.
const catalogLabels = import.meta.glob<{ message: string }>('../public/_locales/*/messages.json', {
  eager: true, import: 'purchaseLabels',
});
const normalizeLabel = (text: string) => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
const orderLabels = new Set(Object.values(catalogLabels).flatMap(entry => entry.message.split('|').map(normalizeLabel)));

export function isOrderLabel(label: string): boolean {
  const text = normalizeLabel(label);
  if (orderLabels.has(text)) return true;
  if (text.length > 256) return false;
  for (const action of orderLabels) {
    if (!text.startsWith(action)) continue;
    const price = PRICE_SUFFIX.exec(text.slice(action.length).trim().replace(/^[:–—-]\s*/, ''));
    if (price && (price.groups!.before || price.groups!.after)) return true;
  }
  return false;
}

export type CartMoney = { amount: number; currency: Currency | null };

const MARKER = String.raw`(?:\b(?:USD|CAD|US|CA|C)\s*\$|\$\s*(?:USD|CAD|CA|US)\b|\b(?:USD|CAD)\b|\$)`;
// Capture the whole number before validating it. Do not read part of a malformed total.
const NUMBER = String.raw`\d+(?:(?:[.,]|[ \u00a0\u202f])\d+)*`;
const TOKEN = `(?:(?<pre>${MARKER})[ \\u00a0\\u202f]*)?(?<num>${NUMBER})(?:[ \\u00a0\\u202f]*(?<suf>${MARKER})(?![ \\u00a0\\u202f]*\\d))?`;
const MONEY = new RegExp(TOKEN, 'gi');
// Price recognition does not require a supported savings currency.
const code = Intl.supportedValuesOf?.('currency').join('|') ?? 'BRL|EUR|GBP|JPY|CHF|AUD|NZD|SEK|DKK|NOK|CNY|INR|MXN';
const priceMark = `(?:${MARKER}|(?:[a-z]{1,3})?\\p{Sc}|(?:${code})\\b)`;
const priceNumber = String.raw`(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)(?:\.\d{1,3})?|(?:\d+|\d{1,3}(?:[. ]\d{3})+)(?:,\d{1,3})?`;
const PRICE_SUFFIX = new RegExp(`^(?<before>${priceMark})?\\s*(?:${priceNumber})\\s*(?<after>${priceMark})?$`, 'iu');
const FOREIGN_MARKER = /[€£¥₹₽]|\b(?:R|A|NZ|HK|MX|SG)\$|\b(?:EUR|GBP|JPY|CHF|AUD|NZD|SEK|DKK|NOK|CNY|INR|MXN|BRL)\b/i;

// A foreign currency in a mixed summary is not proof that checkout uses it.
export function foreignCartOnly(text: string): boolean {
  return FOREIGN_MARKER.test(text) &&
    !/(?:\b(?:USD|CAD)\b|\b(?:US|CA|C)\$|\$\s*(?:CA|US)\b|(?:^|[^\p{L}])\$\s*\d|\d\s*\$)/iu.test(text);
}

function tokenMoney(match: RegExpExecArray): CartMoney | null {
  const { pre, num, suf } = match.groups!;
  if (!pre && !suf) return null;
  const number = num!.replace(/[\u00a0\u202f]/g, ' ');
  let amount: number;
  if (/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(number)) {
    amount = Number(number.replaceAll(',', ''));
  } else if (/^(?:\d+|\d{1,3}(?: \d{3})+)(?:,\d{1,2})?$/.test(number)) {
    amount = Number(number.replaceAll(' ', '').replace(',', '.'));
  } else return null;
  if (amount >= 10_000_000) return null;
  const markers = [pre, suf].join(' ').toUpperCase();
  const usd = markers.includes('US');
  const cad = markers.includes('C');
  return { amount, currency: usd === cad ? null : usd ? 'USD' : 'CAD' };
}

export function cartMoneyIn(text: string): CartMoney | null {
  if (FOREIGN_MARKER.test(text)) return null;
  let best: number | null = null;
  const currencies = new Set<Currency | null>();
  for (const match of text.matchAll(MONEY)) {
    const money = tokenMoney(match);
    if (!money) continue;
    best = Math.max(best ?? 0, money.amount);
    currencies.add(money.currency);
  }
  if (best === null || (currencies.has('USD') && currencies.has('CAD'))) return null;
  return { amount: best, currency: currencies.has(null) ? null : currencies.has('CAD') ? 'CAD' : 'USD' };
}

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
  const domain = host.toLowerCase().replace(/\.$/, '');
  return allowlist.some((entry) => domain === entry || domain.endsWith('.' + entry));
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

// A storage error must not block an authorized order. A stale authorization must not replay it.
export async function completePurchase(save: () => Promise<void | boolean>, allow: () => void): Promise<void> {
  let authorized = true;
  try { authorized = (await save()) !== false; } finally { if (authorized) allow(); }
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
