import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealPage } from './page-start';

function startup(url = 'https://extension.test/options.html') {
  const frames: FrameRequestCallback[] = [];
  const splash = {
    hidden: true,
    querySelector: () => ({ decode: async () => {} }),
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    getAnimations: () => [],
  };
  const content = { inert: true };
  const replaceState = vi.fn();
  vi.stubGlobal('location', { href: url });
  vi.stubGlobal('history', { state: null, replaceState });
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
  vi.stubGlobal('document', {
    hidden: false,
    getElementById: () => splash,
    querySelector: () => content,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  const apply = Promise.withResolvers<void>();
  const load = Promise.withResolvers<void>();
  const revealed = revealPage(load.promise, apply.promise);
  return { frames, splash, content, replaceState, apply, load, revealed };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('page splash', () => {
  it('waits for the theme, keeps the splash hold, and waits for the page', async () => {
    const { apply, load, frames, splash, content, revealed } = startup();
    expect(splash.hidden).toBe(true);
    expect(content.inert).toBe(true);

    apply.resolve();
    await vi.waitFor(() => expect(frames).toHaveLength(1));
    expect(splash.hidden).toBe(false);
    frames.shift()!(0);
    frames.shift()!(449);
    expect(splash.setAttribute).not.toHaveBeenCalled();
    frames.shift()!(450);
    expect(splash.hidden).toBe(false);

    load.resolve();
    await revealed;
    expect(splash.setAttribute).toHaveBeenCalledWith('data-fading', '');
    expect(splash.hidden).toBe(true);
    expect(content.inert).toBe(false);
  });

  it('skips the splash during an internal switch, even if the theme read fails', async () => {
    const { apply, load, frames, splash, content, replaceState, revealed } = startup('https://extension.test/options.html?switch=1#savings');
    load.resolve();
    expect(splash.hidden).toBe(true);
    expect(content.inert).toBe(true);
    apply.reject(new Error('Could not load the theme'));
    await revealed;
    expect(String(replaceState.mock.calls[0]?.[2])).toBe('https://extension.test/options.html#savings');
    expect(frames).toHaveLength(0);
    expect(splash.hidden).toBe(true);
    expect(content.inert).toBe(false);
  });
});
