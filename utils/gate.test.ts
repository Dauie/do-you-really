// Pure gate logic tests. See PLAN.md, M1 acceptance:
// the ladder, the phases, the pass window, and fail-open.

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  bucketFor,
  evaluateGate,
  isAllowlisted,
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

describe('tryLoad (fail open)', () => {
  it('returns null when state cannot load', async () => {
    await expect(
      tryLoad(async () => {
        throw new Error('storage down');
      }),
    ).resolves.toBeNull();
  });
});
