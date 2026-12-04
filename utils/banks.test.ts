import { describe, expect, it } from 'vitest';
import { banks, findBank, MANUAL_BANK } from './banks';

describe('savings bank directory', () => {
  it('lists unique hostnames and keeps public HTTPS links on those domains', () => {
    expect(new Set(banks.map(bank => bank.host)).size).toBe(banks.length);
    for (const bank of banks) {
      expect(bank.name).not.toBe('');
      expect(bank.host).toMatch(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)+[a-z]{2,}$/);
      const url = new URL(bank.home);
      expect(url.protocol).toBe('https:');
      expect(url.hostname.replace(/^www\./, '')).toBe(bank.host.replace(/^www\./, ''));
      expect(url.search + url.hash + url.username + url.password + url.port).toBe('');
      expect(url.pathname).not.toMatch(/login|sign[-_]?in|transfer/i);
      expect(findBank(bank.host)).toBe(bank);
    }
  });

  it('opens the correct country when the bank serves several markets', () => {
    expect(findBank('ubs.com')?.home).toBe('https://www.ubs.com/ch/en.html');
    expect(findBank('td.com')?.home).toBe('https://www.td.com/ca/en/personal-banking/');
    expect(findBank('bmo.com')?.home).toBe('https://www.bmo.com/en-ca/main/personal/');
  });

  it('rejects unknown or altered destinations', () => {
    for (const value of [
      undefined, null, {}, MANUAL_BANK, 'https://chase.com/', 'chase.com/',
      'chase.com.example.org', 'example.org@chase.com', 'chase.com?amount=50',
    ]) {
      expect(findBank(value)).toBeUndefined();
    }
  });
});
