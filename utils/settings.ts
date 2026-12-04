// Settings storage. Sync settings follow the browser account.
// The strict-mode sentence stays local, because it is a private guard.

import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, normalizeSettings, type GateSettings } from './gate';

const SETTINGS_KEY = 'gate:settings';
export const STRICT_KEY = 'gate:strict';
const APPEARANCE_KEY = 'ui:theme';

const APPEARANCES = [
  'system', 'day-shift', 'tidepool', 'rosewood', 'lemon-ink', 'after-hours', 'darkroom', 'low-tide', 'ember',
] as const;
const SYSTEM_DARK = '(prefers-color-scheme: dark)';
export type Appearance = typeof APPEARANCES[number];

function appearanceFor(value: unknown): Appearance {
  if (value === 'light') return 'day-shift';
  if (value === 'dark') return 'ember';
  return APPEARANCES.find(mode => mode === value) ?? 'system';
}

export function applyAppearance(element: HTMLElement, mode: Appearance): void {
  element.dataset.uiTheme = mode === 'system'
    ? (matchMedia(SYSTEM_DARK).matches ? 'ember' : 'day-shift')
    : mode;
}

export function watchAppearance(apply: (mode: Appearance) => void): Promise<void> {
  let current: Appearance | undefined;
  const update = (value: unknown) => {
    current = appearanceFor(value);
    apply(current);
  };
  matchMedia(SYSTEM_DARK).addEventListener('change', () => {
    if (current === 'system') apply(current);
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && APPEARANCE_KEY in changes) update(changes[APPEARANCE_KEY]?.newValue);
  });
  return browser.storage.local.get(APPEARANCE_KEY).then(
    stored => { if (current === undefined) update(stored[APPEARANCE_KEY]); },
    () => { if (current === undefined) update('system'); },
  );
}

export async function saveAppearance(value: string): Promise<void> {
  await browser.storage.local.set({ [APPEARANCE_KEY]: appearanceFor(value) });
}

export interface StrictConfig {
  enabled: boolean;
  sentence: string;
}

export async function getSettings(): Promise<GateSettings> {
  const stored = (await browser.storage.sync.get(SETTINGS_KEY)) as Record<
    string,
    unknown
  >;
  const value = stored[SETTINGS_KEY];
  if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS };
  return normalizeSettings(value as Partial<GateSettings>);
}

export async function saveSettings(settings: GateSettings): Promise<void> {
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}

export async function getStrict(): Promise<StrictConfig> {
  const stored = (await browser.storage.local.get(STRICT_KEY)) as Record<
    string,
    unknown
  >;
  const value = stored[STRICT_KEY];
  if (!value || typeof value !== 'object') return { enabled: false, sentence: '' };
  return value as StrictConfig;
}

export async function saveStrict(config: StrictConfig): Promise<void> {
  await browser.storage.local.set({ [STRICT_KEY]: config });
}
