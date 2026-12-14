import type { Currency } from './gate';

type ExtensionI18n = { getMessage(key: string, substitutions?: string[]): string; getUILanguage(): string };
function api(): ExtensionI18n | undefined {
  const env = globalThis as typeof globalThis & { chrome?: { i18n?: ExtensionI18n }; browser?: { i18n?: ExtensionI18n } };
  return env.browser?.i18n ?? env.chrome?.i18n;
}

export function uiLocale(): string {
  const language = api()?.getUILanguage() ?? 'en';
  if (/^ro(?:-|$)/i.test(language)) return language;
  if (/^pt-BR(?:-|$)/i.test(language)) return 'pt-BR';
  if (/^fr(?:-|$)/i.test(language)) return 'fr-CA';
  return /^en(?:-|$)/i.test(language) ? language : 'en';
}

export function msg(key: string, ...values: (string | number)[]): string {
  // WXT reads entrypoints with a mock browser before it packages the catalogs.
  if (import.meta.env.SSR && import.meta.env.MODE !== 'test') return key;
  return api()?.getMessage(key.replace(/[.-]/g, '_'), values.map(String)) || key;
}

export function localizePage(): void {
  document.documentElement.lang = uiLocale();
  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = element.dataset.i18n!;
    const label = msg(key);
    if (label !== key) element.textContent = label;
  }
  for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'label']) {
    const attr = `data-i18n-${name}`;
    for (const element of document.querySelectorAll(`[${attr}]`)) {
      const key = element.getAttribute(attr)!;
      const label = msg(key);
      if (label !== key) element.setAttribute(name, label);
    }
  }
}

export function formatMoney(value: number, currency: Currency = 'USD'): string {
  if (currency === 'other') return msg('gate_otherAmount', new Intl.NumberFormat(uiLocale(), { maximumSignificantDigits: 21 }).format(value));
  return new Intl.NumberFormat(uiLocale(), { style: 'currency', currency, currencyDisplay: 'code' }).format(value);
}

export function formatKept(usd: number, cad = 0): string {
  if (!cad) return formatMoney(usd);
  if (!usd) return formatMoney(cad, 'CAD');
  return `${formatMoney(usd)} · ${formatMoney(cad, 'CAD')}`;
}
