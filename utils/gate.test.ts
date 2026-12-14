// Pure gate logic tests. See PLAN.md, M1 acceptance:
// the ladder, the phases, the pass window, and fail-open.
// The native message catalogs from public/_locales back the i18n
// messages and the money display in these tests.

import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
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
  checkoutTotalIn,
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
  const bundles = [['en', en], ['fr', fr], ['pt_BR', pt], ['ro', ro]] as const;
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
      ['pt-BR', pt, en], ['en-US', en, pt], ['fr-CA', fr, en], ['ro-RO', ro, en],
    ] as const) {
      const restore = stubI18n(catalog, uiLanguage, fallback);
      try {
        expect(isOrderLabel('Plasează comanda'), uiLanguage).toBe(true);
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
    ['$24.50', 24.5, null], ['$1,234.56', 1234.56, null], ['$0.50', 0.5, null],
    ['USD 1,234,567.80', 1234567.8, 'USD'], ['US$ 12,50', 12.5, 'USD'], ['25.70 USD', 25.7, 'USD'],
    ['1 234,56 USD', 1234.56, 'USD'], ['$ US 12,50', 12.5, 'USD'], ['USD $10', 10, 'USD'],
    ['CA$ 99,95', 99.95, 'CAD'], ['C$ 99,95', 99.95, 'CAD'], ['$ CA 99,95', 99.95, 'CAD'],
    ['99,95 $ CA', 99.95, 'CAD'], ['$12.50 CAD', 12.5, 'CAD'], ['12\u00a0500,75 $ CA', 12500.75, 'CAD'],
    ['12\u202f500,75 $ CA', 12500.75, 'CAD'], ['USD 0.00', 0, 'USD'], ['189.00', 189, null],
    ['R$ 1.234,56', 1234.56, 'other'], ['BRL 0,05', 0.05, 'other'], ['€ 21,99', 21.99, 'other'],
    ['CHF 0.0001', 0.0001, 'other'], ['1 USD', 1, 'USD'], ['CAD 12 USD', 12, null],
  ] as const)('reads the whole price %s', (text, amount, currency) => {
    expect(cartMoneyIn(text)).toMatchObject({ amount, currency });
  });
  it.each(['$12,3456', '$1,234,56', '$1\u202f23,45', '$10000000.00', '-USD 20', 'USD -20',
    '$10 plus tax', 'USD 10.00 or CAD 20.00', 'USD 12,3456', 'BRL 1.234', '10–20 USD', '2e3 USD',
    'Listed in EUR, total 20.00', 'no amounts here'])('does not take a partial price from %s', text => {
    expect(cartMoneyIn(text)).toBeNull();
  });
  const scan = (html: string, label = '') => {
    const doc = parseHTML('<html><body>' + html + '<button>' + label + '</button></body></html>').document;
    return checkoutTotalIn(doc, doc.querySelector('button')!);
  };
  it('uses the discounted final amount, not a subtotal or crossed-out price', () => {
    expect(scan('<section class="summary"><p>Subtotal: USD 119.99</p><p>Discount: USD 100</p><p id="grand-total">Order total: <strong>USD 19.99</strong></p></section>')).toEqual({ amount: 19.99, currency: 'USD' });
  });
  it.each([['Total de la commande : 1 234,56 $ CA', 1234.56, 'CAD'], ['Valor total: R$ 1.234,56', 1234.56, 'other'],
    ['Grand total: USD 0.00', 0, 'USD'], ['Order total: $189.00', 189, null]])('uses the final receipt row %s', (s, amount, currency) => {
    expect(scan('<p>' + s + '</p>')).toMatchObject({ amount, currency });
  });
  it('distinguishes RON and MDL without guessing the currency of lei', () => {
    expect(scan('<p>Total de plată: 1.234,56 RON</p>')).toEqual({ amount: 1234.56, currency: 'other', displayCode: 'RON' });
    expect(scan('<section class="sumar"><div>Suma de plată: 189,00 lei</div></section>')).toEqual({ amount: 189, currency: null });
    expect(scan('<p>Total produse: 200 RON</p><p>Total reduceri: 20 RON</p><p>Totalul comenzii: 180 RON</p>')?.amount).toBe(180);
    expect(scan('<p data-currency="MDL">Total de plata: 25,50 LEI</p>')).toEqual({ amount: 25.5, currency: 'other', displayCode: 'MDL' });
    expect(scan('', 'Plătește 199,90 lei')).toEqual({ amount: 199.9, currency: null });
    expect(scan('<p>Total: 189 MDL</p>', 'Plătește 189 RON')).toEqual({ amount: 189, currency: null });
    expect(cartMoneyIn('1 leu', 'RON')).toEqual({ amount: 1, currency: 'other', displayCode: 'RON' });
    expect(cartMoneyIn('19 lei', 'USD')).toEqual({ amount: 19, currency: null });
    expect(cartMoneyIn('19 USD', 'lei')).toEqual({ amount: 19, currency: null });
    expect(cartMoneyIn('1.234 lei')).toBeNull();
  });
  it.each(['RON', 'MDL'])('resolves a lei action only against a matching %s receipt', iso => {
    expect(scan('<p>Total de plată: 200 ' + iso + '</p>', 'Plătește 200 de lei')).toEqual({ amount: 200, currency: 'other', displayCode: iso });
    expect(scan('<p>Total: 200 de lei</p>', 'Plătește 200 ' + iso)).toEqual({ amount: 200, currency: 'other', displayCode: iso });
    expect(scan('<p>Total: 201 ' + iso + '</p>', 'Plătește 200 lei')).toEqual({ amount: null, currency: null });
  });
  it('does not resolve lei from missing or incompatible evidence', () => {
    expect(scan('<p>Total: 200 de lei</p>')).toEqual({ amount: 200, currency: null });
    for (const code of ['USD', 'CAD']) expect(scan('<p>Total: 200 ' + code + '</p>', 'Plătește 200 de lei')).toEqual({ amount: 200, currency: null });
    expect(scan('<p>Total: 200 RON</p><p>Total: 200 MDL</p>', 'Plătește 200 de lei')).toEqual({ amount: 200, currency: null });
    expect(scan('<p>Total: 200 RON</p><p data-currency="USD">Total: 200 lei</p>', 'Plătește 200 de lei')).toEqual({ amount: 200, currency: null });
  });
  it('reads adjacent total cells and a currency annotation on that row only', () => {
    expect(scan('<table><tr data-currency="CAD"><th>Total</th><td>$12.00</td></tr></table>')).toEqual({ amount: 12, currency: 'CAD' });
    expect(scan('<meta itemprop="priceCurrency" content="CAD"><p>Total: $12</p>')).toEqual({ amount: 12, currency: null });
    expect(scan('<dl><dt>Total</dt><dd>EUR 1,50</dd></dl>')).toEqual({ amount: 1.5, currency: 'other', displayCode: 'EUR' });
  });
  it('retains only the fields that agree across two payable rows', () => {
    expect(scan('<p>Order total: USD 68</p><p>Total due: USD 92</p>')).toEqual({ amount: null, currency: 'USD' });
    expect(scan('<p>Order total: CAD 68</p><p>Total due: USD 68</p>')).toEqual({ amount: 68, currency: null });
    expect(scan('<p>Order total: EUR 68</p><p>Total due: BRL 68</p>')).toEqual({ amount: 68, currency: null });
  });
  it('checks the price on the actual purchase action and rejects conflicting evidence', () => {
    expect(scan('', 'Pagar R$ 1.234,56')).toEqual({ amount: 1234.56, currency: 'other', displayCode: 'BRL' });
    expect(scan('<p>Total: USD 109</p>', 'Pay USD 19')).toEqual({ amount: null, currency: 'USD' });
    expect(scan('', 'Pay later USD 10')).toBeNull();
  });
  it('does not turn a footnote or negative amount into positive savings', () => {
    for (const p of ['USD 19¹', 'USD 19①', 'USD 19<sup>100</sup>']) {
      expect(scan('<p>Total: ' + p + '</p>')?.amount ?? null).toBeNull();
      expect(scan('', 'Pay ' + p)?.amount ?? null).toBeNull();
    }
    for (const label of ['Pay -19 USD', 'Pay - 19 USD']) {
      expect(isOrderLabel(label)).toBe(true);
      expect(scan('', label)?.amount ?? null).toBeNull();
    }
    expect(scan('', 'Pay — USD 19')).toEqual({ amount: 19, currency: 'USD' });
  });
  it('uses explicit foreign codes and fractional prices without assigning USD or CAD', () => {
    expect(isOrderLabel('Pay CHF 0.0001')).toBe(true);
    expect(scan('', 'Pay CHF 0.0001')).toEqual({ amount: 0.0001, currency: 'other', displayCode: 'CHF' });
    expect(cartMoneyIn('£19.99 GBP')).toEqual({ amount: 19.99, currency: 'other', displayCode: 'GBP' });
    expect(cartMoneyIn('¥19 JPY')?.displayCode).toBe('JPY');
    expect(cartMoneyIn('£19.99 CAD')?.currency).toBeNull();
  });
  it('does not trust an old or hidden price beside the final label', () => {
    for (const html of ['<del>USD 99</del>', '<span hidden>USD 99</span>']) {
      expect(scan('<p><span>Total</span>' + html + '</p>')).toEqual({ amount: null, currency: null });
    }
    expect(scan('<p>Total: <del>USD 199</del><strong>USD 19</strong></p>')).toEqual({ amount: 19, currency: 'USD' });
    expect(scan('<p>Total tax: USD 2</p><p>Total: USD 19</p>')).toEqual({ amount: 19, currency: 'USD' });
  });
  it('requires agreement between currency annotations on the final row', () => {
    expect(scan('<p data-currency="USD">Total: $19<meta itemprop="priceCurrency" content="CAD"></p>')).toEqual({ amount: 19, currency: null });
    expect(scan('<p data-currency="USD">Total:</p>')).toEqual({ amount: null, currency: 'USD' });
    expect(scan('<p>Total: CHF 0.0001</p><p>Total: EUR 0.0001</p>')).toEqual({ amount: 0.0001, currency: null });
  });
  it('ignores another order form and another modal', () => {
    const d = parseHTML('<html><body><form><p>Total: USD 99</p></form><form><button>Pay</button></form><dialog><p>Total: CAD 25</p></dialog></body></html>').document;
    expect(checkoutTotalIn(d, d.querySelector('button')!)).toBeNull();
  });
  it('does not use hidden or discarded purchase-action prices and currency annotations', () => {
    expect(scan('', 'Pay<span hidden> USD 299</span>')).toBeNull();
    expect(scan('', 'Pay<del> USD 299</del>')).toBeNull();
    expect(scan('<p>Total: <del><meta itemprop="priceCurrency" content="CAD">CAD 99</del>$19</p>')).toEqual({ amount: 19, currency: null });
    expect(scan('<aside aria-label="Previous order"><p>Total: USD 299</p></aside>')).toBeNull();
    expect(scan('<div class="order-total"><span>Order total:</span><p>USD 299</p></div>', 'Pay USD 19')).toEqual({ amount: null, currency: 'USD' });
    expect(cartMoneyIn('CAD 0,125')).toBeNull();
  });
  it('ignores hidden totals, taxes, product prices, and unrelated metadata', () => {
    expect(scan('<div hidden><p>Grand total: USD 100</p></div><p>Total tax: USD 2</p><select><option>Total: USD 1</option></select><div class="subtotal">USD 50</div>')).toBeNull();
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
const { en, fr, pt, ro, stubI18n } = await vi.hoisted(async () => {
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
  return { en, fr, pt: read('pt_BR'), ro: read('ro'), stubI18n };
});

describe('native message catalogs', () => {
  for (const [locale, catalog] of [['en', en], ['fr', fr], ['pt_BR', pt], ['ro', ro]] as const) {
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
      expect(cartMoneyIn('R$ 1.234,56')).toEqual({ amount: 1234.56, currency: 'other', displayCode: 'BRL' });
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

describe('Romanian interface and order controls', () => {
  it.each(['ro', 'ro-RO', 'ro-MD'])('uses Romanian copy and number formatting for %s', language => {
    const restore = stubI18n(ro, language, en);
    try {
      expect(uiLocale()).toBe(language);
      expect(msg('gate_currency')).toBe('Monedă');
      expect(msg('ui.pass.option', 2)).toContain('2');
      expect(formatKept(1234.56, 25.5)).toMatch(/1\.234,56\s*USD · 25,50\s*CAD/);
      expect(cartMoneyIn('$19,99')).toEqual({ amount: 19.99, currency: null });
    } finally { restore(); }
  });
  it.each(['Cumpără acum', 'Plaseaza comanda', 'Trimite comanda', 'Confirmă și plătește',
    'PLĂTEȘTE 1.234,56 RON', 'Plateste 199,90 lei', 'Plătește 200 de lei'])('recognizes %s', label => expect(isOrderLabel(label)).toBe(true));
  it.each(['Continuă', 'Mergi la plată', 'Vezi coșul', 'Finalizare comandă', 'Aplică un cupon',
    'Autentificare', 'Alege metoda de plată', 'Plătește la livrare', 'Nu plăti acum', 'Plasează comanda mai târziu',
    'Plătește în rate', 'Plătește 199 lei pe lună', 'Plătește 200 de lei pe lună'])('does not block %s', label => expect(isOrderLabel(label)).toBe(false));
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
