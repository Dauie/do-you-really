// Settings storage. Sync settings follow the browser account.
// The strict-mode sentence stays local, because it is a private guard.

import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, normalizeSettings, type GateSettings } from './gate';

const SETTINGS_KEY = 'gate:settings';
export const STRICT_KEY = 'gate:strict';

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
