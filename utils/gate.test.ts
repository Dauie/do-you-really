// Pure gate logic tests. See PLAN.md, M1 acceptance:
// the ladder, the phases, the pass window, and fail-open.

import { describe, expect, it, vi } from 'vitest';
import { copy } from './copy';
import {
  DEFAULT_SETTINGS,
  bucketFor,
  cartReturnUrl,
  checkoutReturnPath,
  completePurchase,
  evaluateGate,
  isAllowlisted,
  isOrderLabel,
  largestUsdAmount,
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
  it.each(['Place order', 'Confirm your order', 'Complete the purchase', 'Buy now', ' Pay   now ', 'Pay $1,234.50'])(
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
    expect(largestUsdAmount(String(text))).toBe(expected);
  });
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

describe('tryLoad (fail open)', () => {
  it('returns null when state cannot load', async () => {
    await expect(
      tryLoad(async () => {
        throw new Error('storage down');
      }),
    ).resolves.toBeNull();
  });
});
