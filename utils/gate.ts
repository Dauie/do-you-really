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
    const price = pricedAction(text, action);
    if (price && (price.groups!.before || price.groups!.after)) return true;
  }
  return false;
}

export type CartMoney = { amount: number | null; currency: Currency | null; displayCode?: string };

export function sameReceipt(a: CartMoney | null, b: CartMoney | null): boolean {
  return (a?.amount ?? null) === (b?.amount ?? null) && (a?.currency ?? null) === (b?.currency ?? null) && a?.displayCode === b?.displayCode;
}

const MARKER = String.raw`(?:\b(?:USD|CAD|US|CA|C)\s*\$|\$\s*(?:USD|CAD|CA|US)\b|\b(?:USD|CAD)\b|\$)`;
// Price recognition does not require a supported savings currency.
const code = Intl.supportedValuesOf?.('currency').join('|') ?? 'BRL|EUR|GBP|JPY|CHF|AUD|NZD|SEK|DKK|NOK|CNY|INR|MXN|RON|MDL';
const priceMark = `(?:${MARKER}|(?:[a-z]{1,3})?\\p{Sc}|(?:${code}|lei|leu)\\b)`;
const trailingMark = `(?:de\\s+lei\\b|${priceMark})`;
const priceNumber = String.raw`(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)(?:\.\d+)?|(?:\d+|\d{1,3}(?:[. ]\d{3})+)(?:,\d+)?`;
const decorativeNumber = /[\p{Nl}\p{No}]/u;
const PRICE_SUFFIX = new RegExp(`^[-−]?(?<before>${priceMark})?\\s*(?:${priceNumber})\\s*(?<after>${trailingMark})?$`, 'iu');

function pricedAction(text: string, action: string) {
  return PRICE_SUFFIX.exec(text.slice(action.length).trim().replace(/^(?::\s*|[–—]\s+|-\s+(?=[\p{L}\p{Sc}]))/u, ''));
}

const receiptPrice = new RegExp('^(?:(?<pre>' + priceMark + ')\\s*)?(?<number>\\d+(?:[., ]\\d+)*)(?:\\s*(?<post>' + trailingMark + '))?$', 'iu');
const symbolCodes: Record<string, string> = {
  'US$': 'USD', 'USD$': 'USD', '$US': 'USD', '$USD': 'USD',
  'C$': 'CAD', 'CA$': 'CAD', 'CAD$': 'CAD', '$CA': 'CAD', '$CAD': 'CAD',
  'R$': 'BRL', '€': 'EUR', '₹': 'INR', 'NZ$': 'NZD', 'A$': 'AUD',
  'HK$': 'HKD', 'MX$': 'MXN', 'SG$': 'SGD',
};
const supportedCodes = new Set(['USD', 'CAD', ...code.split('|')]);
function explicitCode(mark: string): string | null {
  const token = mark.replace(/\s/g, '').toUpperCase();
  return symbolCodes[token] ?? (supportedCodes.has(token) ? token : null);
}

// Match the entire final price. Do not choose the largest number in a summary.
type ReceiptPrice = CartMoney & { leuOnly?: true };
export function cartMoneyIn(price: string, ...rowCodes: string[]): ReceiptPrice | null {
  if (decorativeNumber.test(price)) return null;
  const text = price.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const parts = receiptPrice.exec(text)?.groups;
  if (!parts) return null;
  const marks = [parts.pre, parts.post].filter((m): m is string => !!m);
  const codes = new Set([...marks, ...rowCodes].map(explicitCode).filter((c): c is string => !!c));
  const identified = codes.size === 1 ? [...codes][0] : undefined;
  const leu = (m: string) => /^(?:leu|(?:de\s+)?lei)$/i.test(m.trim());
  const units = [...marks, ...rowCodes].filter(Boolean);
  const compatible = (!rowCodes.some(leu) || identified === 'RON' || identified === 'MDL') && marks.every(m => explicitCode(m) || (m === '$' && (!identified || ['USD','CAD','AUD','NZD','MXN','SGD','HKD'].includes(identified))) ||
    (leu(m) && (identified === 'RON' || identified === 'MDL')) ||
    (m === '£' && identified === 'GBP') || (m === '¥' && (identified === 'JPY' || identified === 'CNY')));
  const exact = compatible ? identified : undefined;
  const currency = exact === 'USD' || exact === 'CAD' ? exact : exact ? 'other' : null;
  const n = parts.number!;
  let normalized: string;
  if (/^\d+$/.test(n)) normalized = n;
  else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(n) && (n.includes('.') || currency === 'USD' || currency === 'CAD' || n.split(',').length > 2)) normalized = n.replaceAll(',', '');
  else if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(n)) normalized = n.replaceAll('.', '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(?: \d{3})+(?:[.,]\d+)?$/.test(n)) normalized = n.replaceAll(' ', '').replace(',', '.');
  else if (/^\d+[.,]\d+$/.test(n) && !/^[1-9]\d{0,2}[.,]\d{3}$/.test(n)) normalized = n.replace(',', '.');
  else return null;
  if (currency !== 'other' && (normalized.split('.')[1]?.length ?? 0) > 2) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount >= 10_000_000) return null;
  return { amount, currency, ...(currency === 'other' ? { displayCode: exact } : {}), ...(units.length && units.every(leu) ? { leuOnly: true as const } : {}) };
}

const finalLabel = /^(?:grand total|order total|amount due|total due|balance due|(?:sum[ăa] de plat[ăa]|totalul comenzii)|total (?:de plat[ăa]|comand[ăa]|de la commande|à payer|da compra|do pedido|a pagar|geral)|montant (?:total|à payer)|valor (?:total|a pagar)|total)(?=\s|:|$)\s*:?\s*/iu;
const totalNode = '[id*="total" i], [class*="total" i], [data-testid*="total" i]';
const ignored = 'script,style,template,select,option,[hidden],[aria-hidden="true"],del,s,[itemtype$="/Product"]';

// Read receipt rows and their currency annotations. Do not retain page text.
export function checkoutTotalIn(doc: Document, control?: HTMLElement): CartMoney | null {
  const rows: (ReceiptPrice | null)[] = [];
  const candidates = doc.querySelectorAll<HTMLElement>(totalNode + ', tr, dt, p, [role="row"], [class*="summary" i] > *, [class*="sommaire" i] > *, [class*="resumo" i] > *, [class*="sumar" i] > *, [class*="rezumat" i] > *');
  const visible = (el: HTMLElement) => !el.closest(ignored) && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true }));
  const form = control && ((control as HTMLButtonElement).form ?? control.closest('form'));
  const associated = [control, form].flatMap(el => (el?.getAttribute('aria-describedby') ?? '').split(/\s+/)).filter(Boolean).map(id => doc.getElementById(id));
  const landmark = 'aside, article, nav, footer, [role="complementary"]';
  const modal = control?.closest('dialog,[role="dialog"]');
  const receiptText = (el: HTMLElement): string => Array.from(el.childNodes, child => {
    if (child.nodeType === 3) return child.textContent;
    if (child.nodeType !== 1 || !visible(child as HTMLElement)) return '';
    const text = receiptText(child as HTMLElement);
    // Superscript digits can mark a footnote or cents. Neither proves the amount.
    return (child as Element).matches('sup,sub') && /\p{N}/u.test(text) ? '\uFFFD' : text;
  }).join(' ').replace(/\s+/gu, ' ').trim();
  if (control && visible(control)) {
    const raw = control.matches('input[type="submit"],input[type="button"]') ? (control as HTMLInputElement).value : receiptText(control);
    const purchase = normalizeLabel(raw);
    if (!decorativeNumber.test(raw) && purchase.length <= 256) for (const action of orderLabels) {
      if (!purchase.startsWith(action)) continue;
      const price = pricedAction(purchase, action);
      if (price?.groups?.before || price?.groups?.after) { rows.push(cartMoneyIn(price[0])); break; }
    }
  }
  for (const el of candidates) {
    if (!visible(el) || el.closest('dialog,[role="dialog"]') !== (modal ?? null)) continue;
    const owner = el.closest('form');
    if (control && owner && owner !== form) continue;
    const linked = associated.some(region => region?.contains(el));
    if (control && !linked && el.closest(landmark) !== control.closest(landmark)) continue;
    if (form && !owner && !linked && !form.closest('[data-checkout]')?.contains(el)) continue;
    if (el.querySelector('form, dialog, [role="dialog"]')) continue;
    const text = receiptText(el);
    const label = finalLabel.exec(text);
    const key = [el.id, ...el.classList, el.dataset.testid ?? ''].some(k => /^(grand|order|cart)[-_]?total(?:[-_]?(amount|price))?$/i.test(k));
    if (!label && !key) continue;
    let row = el;
    let price = label ? text.slice(label[0].length) : text;
    if (!price && el.nextElementSibling && (el.matches('dt') ? el.nextElementSibling.matches('dd') :
      el.matches('td,th,span,div') && el.nextElementSibling.matches('td,th,span,div') && el.parentElement?.children.length === 2 && el === el.parentElement.firstElementChild)) {
      row = el.nextElementSibling as HTMLElement;
      if (!visible(row)) continue;
      price = receiptText(row);
    }
    if (/^(?:tax(?:es)?|savings|discount|items?|shipping|des taxes|économies|impostos?|descontos?|frete|taxe|TVA|reduceri|produse|transport|livrare)\b/iu.test(price)) continue;
    const meta = [row.dataset.currency ?? '', ...Array.from(row.querySelectorAll<HTMLElement>('[itemprop="priceCurrency"]'))
      .filter(el => !el.closest(ignored) && el.parentElement && visible(el.parentElement) && (el.tagName === 'META' || visible(el)))
      .map(el => el.getAttribute('content') ?? el.textContent ?? '')].filter(Boolean);
    const value = cartMoneyIn(price, ...meta);
    if (!value && !price.match(/\d/) && (meta.length || explicitCode(price))) {
      const known = cartMoneyIn('0', ...meta, price);
      rows.push(known && { ...known, amount: null });
    } else rows.push(value);
  }
  if (!rows.length) return null;
  const first = rows[0];
  const amount = first && rows.every(r => r?.amount === first.amount) ? first.amount : null;
  // A matching ISO code can identify an otherwise unspecified leu. All rows must agree.
  if (amount !== null && rows.some(r => r?.leuOnly)) {
    const named = rows.find(r => r?.displayCode === 'RON' || r?.displayCode === 'MDL')?.displayCode;
    if (named && rows.every(r => r?.leuOnly || r?.displayCode === named)) return { amount, currency: 'other', displayCode: named };
  }
  const same = first && rows.every(r => r?.currency === first.currency && r?.displayCode === first.displayCode);
  return { amount, currency: same ? first.currency : null, ...(same && first.displayCode ? { displayCode: first.displayCode } : {}) };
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
