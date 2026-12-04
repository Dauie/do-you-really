import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAppearance, saveAppearance, watchAppearance } from './settings';
import { durationValue, durationParts } from '../entrypoints/options/pause-choice';

type Change = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
const storage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), listen: vi.fn<(fn: Change) => void>() }));
vi.mock('wxt/browser', () => ({ browser: { storage: {
  local: { get: storage.get, set: storage.set },
  onChanged: { addListener: storage.listen },
} } }));

const media = { matches: false, addEventListener: vi.fn<(event: string, notify: () => void) => void>() };
beforeEach(() => {
  vi.resetAllMocks();
  media.matches = false;
  vi.stubGlobal('matchMedia', () => media);
});
afterEach(() => vi.unstubAllGlobals());

describe('custom checkout waits', () => {
  it('preserves every supported whole-minute duration, including imported waits', () => {
    for (const [clock, max] of [['long', 86400], ['standard', 43200], ['unlock', 60], ['reflection', 300]] as const) {
      for (let n = 1; n <= max; n++) {
        if (durationValue(durationParts(n, clock), clock) !== n) throw new Error(`Lost precision at ${clock}: ${n}`);
      }
    }
    expect(durationParts(1440, 'standard')).toEqual([1, 0, 0]);
    expect(durationParts(4320, 'long')).toEqual([3, 0, 0]);
    expect(durationParts(1537, 'long')).toEqual([1, 1, 37]);
  });

  it('combines mixed units without rounding the total', () => {
    expect(durationValue([2, 30], 'reflection')).toBe(150);
    expect(durationValue([1, 0], 'unlock')).toBe(60);
    expect(durationValue([0, 1, 30], 'standard')).toBe(90);
    expect(durationValue([2, 0, 5], 'long')).toBe(2885);
    expect(durationValue([30, 0, 1], 'standard')).toBeGreaterThan(43200);
  });
});

describe('appearance preference', () => {
  it('uses the system theme when no choice exists or the read fails', async () => {
    const apply = vi.fn();
    storage.get.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Read failed'));
    await watchAppearance(apply);
    await watchAppearance(apply);
    expect(apply.mock.calls).toEqual([['system'], ['system']]);
  });

  it('stores every Hey You theme and keeps den weather separate', async () => {
    const names = ['day-shift', 'tidepool', 'rosewood', 'lemon-ink', 'after-hours', 'darkroom', 'low-tide', 'ember'];
    const appearanceCss = readFileSync(new URL('../assets/paper.css', import.meta.url), 'utf8');
    const optionsMarkup = readFileSync(new URL('../entrypoints/options/index.html', import.meta.url), 'utf8');
    storage.set.mockResolvedValue(undefined);
    for (const name of names) {
      await saveAppearance(name);
      expect(storage.set).toHaveBeenLastCalledWith({ 'ui:theme': name });
      expect(appearanceCss).toContain(`[data-ui-theme='${name}']`);
      expect(optionsMarkup).toContain(`<option value="${name}">`);
    }
    await saveAppearance('theme-rain');
    expect(storage.set).toHaveBeenLastCalledWith({ 'ui:theme': 'system' });
  });

  it('maps old light and dark choices to Day Shift and Ember', async () => {
    storage.get.mockResolvedValueOnce({ 'ui:theme': 'light' }).mockResolvedValueOnce({ 'ui:theme': 'dark' });
    const apply = vi.fn();
    await watchAppearance(apply);
    await watchAppearance(apply);
    expect(apply.mock.calls).toEqual([['day-shift'], ['ember']]);
  });

  it('follows device changes only with the System choice', async () => {
    storage.get.mockResolvedValue({ 'ui:theme': 'system' });
    const surface = { dataset: { uiTheme: '' } };
    const apply = vi.fn((mode: Parameters<typeof applyAppearance>[1]) => applyAppearance(surface as unknown as HTMLElement, mode));
    await watchAppearance(apply);
    expect(surface.dataset.uiTheme).toBe('day-shift');
    const deviceChange = media.addEventListener.mock.calls[0]![1];
    media.matches = true;
    deviceChange();
    expect(surface.dataset.uiTheme).toBe('ember');
    storage.listen.mock.calls[0]![0]({ 'ui:theme': { newValue: 'rosewood' } }, 'local');
    expect(surface.dataset.uiTheme).toBe('rosewood');
    apply.mockClear();
    media.matches = false;
    deviceChange();
    expect(apply).not.toHaveBeenCalled();
    expect(surface.dataset.uiTheme).toBe('rosewood');
  });

  it('applies local changes and ignores an older initial read', async () => {
    let finish = (_stored: Record<string, unknown>) => {};
    storage.get.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const apply = vi.fn();
    const ready = watchAppearance(apply);
    const change = storage.listen.mock.calls[0]![0];
    change({ 'ui:theme': { newValue: 'low-tide' } }, 'sync');
    change({ 'gate:den': { newValue: {} } }, 'local');
    expect(apply).not.toHaveBeenCalled();
    change({ 'ui:theme': { newValue: 'low-tide' } }, 'local');
    finish({ 'ui:theme': 'day-shift' });
    await ready;
    expect(apply.mock.calls).toEqual([['low-tide']]);
    change({ 'ui:theme': {} }, 'local');
    expect(apply).toHaveBeenLastCalledWith('system');
  });
});
