// Pure gate logic tests. See PLAN.md, M1 acceptance:
// the ladder, the phases, the pass window, and fail-open.
// The native message catalogs from public/_locales back the i18n
// messages and the money display in these tests.

import { describe, expect, it, vi } from 'vitest';
import { copy } from './copy';
import { formatKept, formatMoney, msg, uiLocale } from './i18n';
import {
  DEFAULT_SETTINGS,
  bucketFor,
  cartMoneyIn,
  cartReturnUrl,
  checkoutReturnPath,
  completePurchase,
  evaluateGate,
  foreignCartOnly,
  isAllowlisted,
  isOrderLabel,
  normalizeSettings,
  passesUsedInWindow,
  tryLoad,
  waitMinutesFor,
} from './gate';

const settings = { ...DEFAULT_SETTINGS };

describe('bucketFor', () => {
  it('puts small carts below the small threshold', () => {
    expect(bucketFor(0, settings)).toBe('small');
    expect(bucketFor(24.99, settings)).toBe('small');
  });

  it('runs the mid range up to the large threshold', () => {
    expect(bucketFor(25, settings)).toBe('mid');
    expect(bucketFor(249.99, settings)).toBe('mid');
  });

  it('starts the long range at the large threshold', () => {
    expect(bucketFor(250, settings)).toBe('large');
  });

  it('maps buckets to wait minutes', () => {
    expect(waitMinutesFor('mid', settings)).toBe(1440);
    expect(waitMinutesFor('large', settings)).toBe(4320);
  });
});

describe('order labels', () => {
  it.each(['Place order', 'Confirm your order', 'Complete the purchase', 'Buy now', ' Pay   now ', 'Pay', 'Pay $1,234.50'])(
    'recognizes %s as an order', label => expect(isOrderLabel(label)).toBe(true),
  );
  // These merchants name the final control in their US checkout instructions.
  it.each([
    ['Amazon', 'Place your order'], ['Apple', 'Place Order Now'], ['eBay', 'Confirm and pay'],
    ['Costco', 'Place Your Order'], ['Etsy', 'Submit order'], ['Target', 'Place my order'], ['Walgreens', 'Submit Order'],
  ])('recognizes the documented %s order label: %s', (_, label) => {
    expect(isOrderLabel(label)).toBe(true);
  });
  it.each([['JOCO', 'Place order'], ['Nalgene', 'Place order securely']])(
    'recognizes the %s guest checkout button: %s', (_, label) => expect(isOrderLabel(label)).toBe(true),
  );
  it.each(['Sign in', 'Apply coupon', 'Proceed to checkout', 'Go to checkout', 'Checkout now', 'Save payment method',
    'How to place an order', 'Do not pay now', 'Pay at pickup', 'Place order later', 'Check Out Now',
    'Review your order', 'Buy It Now', 'Confirm payment method', 'Confirm and pay later',
    'How do I place my order?', 'Place order now and save', 'Link Account and Place Order', 'Checkout securely now',
    'Save and Continue', 'Continue To Payment', 'Update totals', 'Continue to Review Order'])(
    'does not treat %s as an order', label => expect(isOrderLabel(label)).toBe(false),
  );
  // FakeMart and the localization launch use these Brazilian labels.
  it.each(['Comprar agora', 'Fechar pedido', 'Finalizar pedido', 'Finalizar compra',
    'Confirmar pedido', 'Pagar R$ 1.234,56'])(
    'recognizes the Portuguese order label %s', label => expect(isOrderLabel(label)).toBe(true),
  );
  it.each(['Ir para o carrinho', 'Aplicar cupom', 'Entrar na conta', 'Adicionar método de pagamento',
    'Não pagar agora', 'Pagar na entrega', 'Pagar mais tarde', 'Comprar depois', 'Como comprar agora',
    'Finalizar pedido depois', 'Finalizar o pedido com um cupom', 'Comprar agora e economizar'])(
    'does not treat the Portuguese navigation or negation %s as an order', label => expect(isOrderLabel(label)).toBe(false),
  );
  it.each(['Pay$12', 'Pay $12.00 USD', 'Payer 7,95 $ CA', 'Place order €12,00', 'Payer £12.00', 'Comprar agora — EUR 50'])(
    'recognizes %s with a foreign currency suffix as an order', label => expect(isOrderLabel(label)).toBe(true),
  );
  it.each(['Pay $1.2.3', 'Pay 10', 'Payer plus tard £12.00', 'Não comprar agora €12,00', 'Place order later — €12'])(
    'does not treat %s with a foreign currency suffix as an order', label => expect(isOrderLabel(label)).toBe(false),
  );
});

describe('bundled purchase label catalogs', () => {
  const bundles = [['en', en], ['fr', fr], ['pt_BR', pt]] as const;
  function labelsOf(catalog: NativeCatalog): string[] {
    const message = catalog.purchaseLabels?.message ?? '';
    expect(message, 'purchaseLabels').toBeTruthy();
    const labels = message.split('|').map(label => label.trim());
    expect(labels, message).not.toContain('');
    return labels;
  }
  it.each(bundles)('declares pipe-separated explicit order labels for %s', (_, catalog) => {
    expect(labelsOf(catalog).length).toBeGreaterThan(0);
  });
  it('recognizes every declared label in every bundled catalog', () => {
    for (const [locale, catalog] of bundles) {
      for (const label of labelsOf(catalog)) expect(isOrderLabel(label), `${locale}: ${label}`).toBe(true);
    }
  });
  // The matcher reads all shipped catalogs at once, so a label from one
  // language matches no matter which UI language the browser uses.
  it('matches any language\'s labels under another UI language', () => {
    for (const [uiLanguage, catalog, fallback] of [
      ['pt-BR', pt, en], ['en-US', en, pt], ['fr-CA', fr, en],
    ] as const) {
      const restore = stubI18n(catalog, uiLanguage, fallback);
      try {
        expect(isOrderLabel('Comprar agora'), uiLanguage).toBe(true);
        expect(isOrderLabel('Place order'), uiLanguage).toBe(true);
        expect(isOrderLabel('Passer la commande'), uiLanguage).toBe(true);
      } finally {
        restore();
      }
    }
  });
});

describe('cart return links', () => {
  const wait = { host: 'shop.test', origin: 'https://shop.test' };

  it.each(['/checkout.html', '/en-us/cart', '/basket/', '/gp/cart/view.html', '/checkout/review'])(
    'keeps the public checkout path %s', path => {
      expect(checkoutReturnPath(path)).toBe(path);
      expect(cartReturnUrl({ ...wait, returnPath: path })?.href).toBe(wait.origin + path);
    },
  );

  it.each(['/checkout?session=123', '/cart#step', '/checkout/private-token', '/orders/1234',
    '/account/payment', 'checkout', '//shop.test/checkout', '/cart/%2f', '/checkout/submit', '/'])(
    'uses the store homepage instead of %s', path => {
      expect(checkoutReturnPath(path)).toBeUndefined();
      expect(cartReturnUrl({ ...wait, returnPath: path })?.href).toBe(wait.origin + '/');
    },
  );

  it('keeps older waits usable and retains the original port', () => {
    expect(cartReturnUrl(wait)?.href).toBe('https://shop.test/');
    expect(cartReturnUrl({ host: 'localhost', origin: 'http://localhost:8099', returnPath: '/checkout.html' })?.href)
      .toBe('http://localhost:8099/checkout.html');
  });

  it.each(['https://other.test', 'https://shop.test@other.test', 'file:///checkout.html', 'https://shop.test/checkout',
    'https://guest@shop.test', 'https://shop.test?session=123'])('rejects the invalid store origin %s', origin => {
    expect(cartReturnUrl({ ...wait, origin })).toBeUndefined();
  });
});

describe('checkout totals', () => {
  it.each([
    ['$1234.56', 1234.56], ['$24.50, tax $1.20, total USD 25.70', 25.70],
    ['USD 1,234,567.80', 1234567.80], ['$0.50', 0.5], ['$10, plus tax', 10],
    ['no USD total', null], ['$10000000.00', null],
  ])('reads %s without truncating the amount', (text, expected) => {
    expect(cartMoneyIn(String(text))?.amount ?? null).toBe(expected);
  });
});

describe('cartMoneyIn', () => {
  it.each([
    ['$24.50', 24.5], ['$1,234.56', 1234.56], ['$0.50', 0.5],
    ['$10,000.00 and $12,000.00', 12000],
  ] as const)('reads the plain dollar amount %s with no currency', (text, amount) => {
    expect(cartMoneyIn(text)).toEqual({ amount, currency: null });
  });
  it.each([
    ['US$ 12,50', 12.5], ['25.70 USD', 25.7], ['USD 1,234,567.80', 1234567.8],
    ['Total 1 234,56 USD', 1234.56], ['$ US 12,50', 12.5],
    ['USD $10', 10],
  ] as const)('reads %s with the exact US dollar amount %s', (text, amount) => {
    expect(cartMoneyIn(text)).toEqual({ amount, currency: 'USD' });
  });
  it.each([
    ['CA$ 99,95', 99.95], ['C$ 99,95', 99.95], ['$ CA 99,95', 99.95],
    ['99,95 $ CA', 99.95], ['Total CAD 99,95, taxes comprises', 99.95],
    ['$43 CAD', 43], ['$12.50 CAD', 12.5],
  ] as const)('reads %s as a Canadian dollar amount of %s', (text, amount) => {
    expect(cartMoneyIn(text)).toEqual({ amount, currency: 'CAD' });
  });
  it('keeps the largest same-currency amount', () => {
    expect(cartMoneyIn('Shipping US$ 5,00, total USD 7,25')).toEqual({ amount: 7.25, currency: 'USD' });
    expect(cartMoneyIn('CA$ 20,00 plus CA$ 5,50')).toEqual({ amount: 20, currency: 'CAD' });
  });
  it.each([
    ['1 234,56 $ CA', 1234.56], ['12\u00a0500,75 $ CA', 12500.75],
    ['12\u202f500,75 $ CA', 12500.75], ['$1,234,567.89', 1234567.89],
    ['$1 234,56', 1234.56],
  ] as const)('reads the grouped amount %s as %s', (text, amount) => {
    const money = cartMoneyIn(text);
    expect(money?.amount).toBe(amount);
  });
  it('stays unconfident when a bare dollar amount sits next to a coded one', () => {
    expect(cartMoneyIn('$24.50, total 25.70 USD')).toEqual({ amount: 25.7, currency: null });
  });
  it('returns null for two different explicit currencies', () => {
    expect(cartMoneyIn('US$ 10,00 and CA$ 20,00')).toBeNull();
    expect(cartMoneyIn('Total USD 25.70 or CAD 34.90')).toBeNull();
  });
  it('returns null for foreign currency markers', () => {
    expect(cartMoneyIn('Total \u20ac 12,00')).toBeNull();
    expect(cartMoneyIn('\u00a38.00')).toBeNull();
    expect(cartMoneyIn('Listed in EUR, total 20.00')).toBeNull();
  });
  it('rejects unsupported currency codes without a USD fallback', () => {
    expect(cartMoneyIn('CHF 12.50')).toBeNull();
    expect(cartMoneyIn('Total 20.00 AUD')).toBeNull();
    expect(foreignCartOnly('R$ 189,00')).toBe(true);
    for (const text of ['CAD 120 (also shown in EUR)', '$189.00 or EUR 140', '1 234,00 $ ou 815 €']) {
      expect(foreignCartOnly(text)).toBe(false);
      expect(cartMoneyIn(text)).toBeNull();
    }
  });
  it('rejects malformed grouped numbers instead of matching part of them', () => {
    expect(cartMoneyIn('$12,3456')).toBeNull();
    expect(cartMoneyIn('$1,234,56')).toBeNull();
    expect(cartMoneyIn('$1\u202f23,45')).toBeNull();
  });
  it('returns null when no amount is marked', () => {
    expect(cartMoneyIn('Total 25.70')).toBeNull();
    expect(cartMoneyIn('no amounts here')).toBeNull();
  });
});

describe('French Canadian order labels', () => {
  it.each(['Passer la commande', 'Passer ma commande', 'Confirmer la commande', 'Payer maintenant',
    'Acheter maintenant', 'Confirmer et payer', 'Payer', 'Payer 25,70 $ CA',
    'Passer la commande \u2014 1\u00a0234,56 $ US'])(
    'recognizes %s as an order', label => expect(isOrderLabel(label)).toBe(true),
  );
  it.each(['Payer plus tard', 'Ne pas payer maintenant', 'Passer \u00e0 la caisse', 'Voir le panier',
    'Ajouter un mode de paiement', 'Payer \u00e0 la livraison', 'Payer plus tard \u2014 25,70 $ CA'])(
    'does not treat %s as an order', label => expect(isOrderLabel(label)).toBe(false),
  );
});

describe('gate settings', () => {
  it('applies the same limits to the form, backups, and synced settings', () => {
    expect(normalizeSettings({ smallThreshold: 40.25, largeThreshold: 30, midWaitMinutes: 9,
      largeWaitMinutes: 6, unlockMinutes: 90, reflectionSeconds: 1, passesPerWeek: 1.6 })).toEqual({
      smallThreshold: 40.25, largeThreshold: 40.25, midWaitMinutes: 9, largeWaitMinutes: 9,
      unlockMinutes: 60, reflectionSeconds: 5, passesPerWeek: 2, allowlist: [],
    });
  });
  it('drops invalid domains and removes ports and paths', () => {
    expect(normalizeSettings({ allowlist: ['HTTPS://EXAMPLE.com.:8443/path', 'example.com', 'broken host', 'ftp://x.test', 'localhost:8099'] }).allowlist)
      .toEqual(['example.com', 'localhost']);
    expect(isAllowlisted('SHOP.EXAMPLE.COM.', ['example.com'])).toBe(true);
  });
  it('uses defaults for missing and invalid settings', () => {
    expect(normalizeSettings({ reflectionSeconds: NaN, allowlist: null as unknown as string[] })).toEqual(DEFAULT_SETTINGS);
  });
});

describe('evaluateGate', () => {
  const wait = {
    host: 'shop.test',
    origin: 'https://shop.test',
    amount: 100,
    startedAt: 0,
    endsAt: 1000,
  };

  it('allows while the unlock window is open', () => {
    expect(evaluateGate({ now: 500, unlockUntil: 600, wait })).toBe('allow');
  });

  it('shows the countdown during a wait', () => {
    expect(evaluateGate({ now: 500, unlockUntil: 0, wait })).toBe('waiting');
  });

  it('asks again after the wait ends', () => {
    expect(evaluateGate({ now: 1001, unlockUntil: 0, wait })).toBe('reask');
  });

  it('starts a new gate when no wait exists', () => {
    expect(evaluateGate({ now: 0, unlockUntil: 0 })).toBe('gate');
  });
});

describe('isAllowlisted', () => {
  it('matches the domain and its subdomains', () => {
    expect(isAllowlisted('example.com', ['example.com'])).toBe(true);
    expect(isAllowlisted('grocery.example.com', ['example.com'])).toBe(true);
  });

  it('rejects lookalike domains', () => {
    expect(isAllowlisted('example.com.evil.test', ['example.com'])).toBe(false);
  });
});

describe('passesUsedInWindow', () => {
  it('counts passes from the last 7 days only', () => {
    const day = 86_400_000;
    const now = 7 * day;
    const passLog = [{ at: now - day }, { at: now - 8 * day }];
    expect(passesUsedInWindow(passLog, now)).toBe(1);
  });
});

describe('checkout pass labels', () => {
  it.each([
    [3, 'Use a pass (3 left)', '3 passes left.'],
    [1, 'Use a pass (1 left)', '1 pass left.'],
    [0, '0 passes left', '0 passes left.'],
  ] as const)('shows the remaining count for %i passes', (left, option, balance) => {
    expect(copy.pass.option(left)).toBe(option);
    expect(copy.pass.balance(left)).toBe(balance);
  });
});

describe('an authorized purchase', () => {
  it('continues exactly once when the record saves', async () => {
    const allow = vi.fn();
    await completePurchase(async () => {}, allow);
    expect(allow).toHaveBeenCalledOnce();
  });
  it('does not submit when another tab already used the authorization', async () => {
    const allow = vi.fn();
    await completePurchase(async () => false, allow);
    expect(allow).not.toHaveBeenCalled();
  });
  it('continues exactly once when storage is full', async () => {
    const allow = vi.fn();
    await expect(completePurchase(async () => { throw Error('quota'); }, allow)).rejects.toThrow('quota');
    expect(allow).toHaveBeenCalledOnce();
  });
});

type NativeMessage = { message: string; placeholders?: Record<string, { content: string }> };
type NativeCatalog = Record<string, NativeMessage>;

// Install the i18n stub before copy loads: copy resolves its strings
// once, at module scope. Substitute the native named placeholders
// through their declared $n$ content, like the browser does.
const { en, fr, pt, stubI18n } = await vi.hoisted(async () => {
  const { readFileSync } = await import('node:fs');
  const read = (locale: string): NativeCatalog =>
    JSON.parse(readFileSync(new URL(`../public/_locales/${locale}/messages.json`, import.meta.url), 'utf8'));
  const en = read('en');
  const fr = read('fr');
  const substitute = (entry: NativeMessage, values: string[]): string => {
    let text = entry.message;
    for (const [name, spec] of Object.entries(entry.placeholders ?? {})) {
      const index = /^\$(\d+)$/.exec(spec.content)?.[1];
      const value = index ? (values[Number(index) - 1] ?? '') : spec.content;
      text = text.replaceAll(new RegExp(`\\$${name}\\$`, 'gi'), value);
    }
    return text;
  };
  const stubI18n = (primary: NativeCatalog, uiLanguage: string, fallback?: NativeCatalog) => {
    const environment = globalThis as typeof globalThis & { browser?: unknown; chrome?: unknown };
    const previousBrowser = environment.browser;
    environment.browser = {
      i18n: {
        getMessage: (key: string, values?: string[]) =>
          primary[key] ? substitute(primary[key], values ?? [])
            : fallback?.[key] ? substitute(fallback[key], values ?? []) : '',
        getUILanguage: () => uiLanguage,
      },
    };
    return () => { environment.browser = previousBrowser; };
  };
  // English is the default locale for this test module.
  stubI18n(en, 'en-US');
  return { en, fr, pt: read('pt_BR'), stubI18n };
});

describe('native message catalogs', () => {
  for (const [locale, catalog] of [['en', en], ['fr', fr], ['pt_BR', pt]] as const) {
    it(`matches the English keys and substitutions in ${locale}`, () => {
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
      for (const [key, item] of Object.entries(catalog)) {
        expect(key).toMatch(/^\w+$/);
        expect(item.message.trim(), key).not.toBe('');
        expect(item.placeholders, key).toEqual(en[key]!.placeholders);
        const names = [...item.message.matchAll(/\$(\w+)\$/g)].map(match => match[1]!);
        expect([...new Set(names)].sort(), key).toEqual(Object.keys(item.placeholders ?? {}).sort());
      }
    });
  }

  it('passes the substitution through the native placeholder content', () => {
    expect(copy.pass.option(3)).toBe('Use a pass (3 left)');
    expect(copy.carts.remaining('2 min 30 s')).toBe('2 min 30 s left');
  });
});

describe('French fallback UI', () => {
  it('selects fr-CA for a French UI language and reads the French copy', () => {
    const restore = stubI18n(fr, 'fr-CA', en);
    try {
      expect(uiLocale()).toBe('fr-CA');
      expect(msg('ui.pass.option', 3)).toBe('Utiliser un laissez-passer (solde : 3)');
    } finally {
      restore();
    }
  });

  it('falls back to the English catalog when a key is missing in French', () => {
    const partialFr = { ...fr };
    delete partialFr.ui_pass_option;
    const restore = stubI18n(partialFr, 'fr-CA', en);
    try {
      expect(msg('ui.pass.option', 2)).toBe('Use a pass (2 left)');
    } finally {
      restore();
    }
  });

  it('formats the French totals with the decimal comma and the CAD code', () => {
    const restore = stubI18n(fr, 'fr-CA', en);
    try {
      expect(formatMoney(1234.5, 'CAD')).toMatch(/1[\u00a0\u202f ]234,50[\u00a0\u202f ]CAD/);
      expect(formatKept(100, 25.5)).toMatch(/100,00[\u00a0\u202f ]USD[\u00a0\u202f ]*\u00b7[\u00a0\u202f ]*25,50[\u00a0\u202f ]CAD/);
    } finally {
      restore();
    }
  });
});

describe('Brazilian Portuguese interface', () => {
  it('formats CAD and USD without changing checkout detection', () => {
    const restore = stubI18n(pt, 'pt-BR', en);
    try {
      expect(uiLocale()).toBe('pt-BR');
      expect(msg('gate_currency')).toBe('Moeda');
      expect(msg('ui.pass.option', 2)).toBe('Usar um passe (disponíveis: 2)');
      expect(formatKept(75, 30)).toMatch(/USD\s*75,00 · CAD\s*30,00/);
      expect(isOrderLabel('Finalizar compra')).toBe(true);
      expect(isOrderLabel('Passer la commande')).toBe(true);
      expect(cartMoneyIn('R$ 100,00')).toBeNull();
      expect(cartMoneyIn('R$ 1.234,56')).toBeNull();
      expect(foreignCartOnly('R$ 1.234,56')).toBe(true);
      expect(cartMoneyIn('$12.45')).toEqual({ amount: 12.45, currency: null });
    } finally { restore(); }
  });

  it('uses the English default without a matching regional catalog', () => {
    const restore = stubI18n(en, 'pt-PT');
    try {
      expect(uiLocale()).toBe('en');
      expect(msg('gate_currency')).toBe('Currency');
    } finally { restore(); }
  });
});

describe('money display', () => {
  it('formats USD and CAD totals separately with Intl', () => {
    expect(formatMoney(1234.5, 'USD')).toMatch(/USD[\u00a0\u202f ]1,234\.50/);
    expect(formatMoney(1234.5, 'CAD')).toMatch(/CAD[\u00a0\u202f ]1,234\.50/);
    expect(formatKept(100, 25.5)).toMatch(/USD[\u00a0\u202f ]100\.00[\u00a0\u202f ]*\u00b7[\u00a0\u202f ]*CAD[\u00a0\u202f ]25\.50/);
  });

  it('shows an untracked amount without rounding it to zero or assigning a savings currency', () => {
    expect(formatMoney(0.0001, 'other')).toBe('Other currency: 0.0001');
  });

  it('shows a legacy USD-only total as one amount', () => {
    expect(formatKept(50)).toMatch(/USD[\u00a0\u202f ]50\.00/);
  });
});

describe('checkout regressions', () => {
  it('rejects a malformed grouped CAD amount instead of matching part of it', () => {
    expect(cartMoneyIn('12,3456 CAD')).toBeNull();
    expect(cartMoneyIn('Total CAD 12,3456')).toBeNull();
  });

  it('does not treat a bare dollar marker as an order label', () => {
    expect(isOrderLabel('Pay $')).toBe(false);
  });
});

describe('tryLoad (fail open)', () => {
  it('returns null when state cannot load', async () => {
    await expect(
      tryLoad(async () => {
        throw new Error('storage down');
      }),
    ).resolves.toBeNull();
  });
});
