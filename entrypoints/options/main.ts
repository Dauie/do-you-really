// Settings, the record, and backups. Strict mode guards gate changes with
// the user's own sentence and a 10-second hold. See PLAN.md, sections 2-3.

import { browser } from 'wxt/browser';
import './style.css';
import { copy } from '../../utils/copy';
import { dayStreak } from '../../utils/economy';
import { DEFAULT_SETTINGS, normalizeSettings, type GateSettings } from '../../utils/gate';
import {
  DECISION_CAP,
  DECISIONS_KEY,
  DEFAULT_ECONOMY,
  ECONOMY_KEY,
  getDecisions,
  getEconomy,
  withStateWrite,
  type Decision,
  type Economy,
} from '../../utils/state';
import { getSettings, getStrict, saveSettings, saveStrict, STRICT_KEY } from '../../utils/settings';

const HOLD_MS = 10_000;

interface Backup {
  version: number;
  exportedAt: string;
  settings?: Partial<GateSettings>;
  decisions: Decision[];
  economy?: Partial<Economy>;
}

let current: GateSettings = { ...DEFAULT_SETTINGS };
let onChallengePass: (() => Promise<void>) | null = null;
let holdTimer: ReturnType<typeof setInterval> | null = null;
let holdStartedAt = 0;

window.addEventListener('DOMContentLoaded', () => {
  void init().catch(() => {
    el('saved-msg').textContent = 'Could not load settings. Reopen this page to try again.';
    el<HTMLButtonElement>('save').disabled = true;
  });
});

async function init(): Promise<void> {
  current = await getSettings();
  fill(current);
  await Promise.all([renderStrict(), renderRecord()]);
  wire();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (DECISIONS_KEY in changes || ECONOMY_KEY in changes) void renderRecord();
    if (STRICT_KEY in changes) void renderStrict();
  });
}

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function fill(settings: GateSettings): void {
  const input = (id: string): HTMLInputElement => el<HTMLInputElement>(id);
  input('smallThreshold').value = String(settings.smallThreshold);
  input('largeThreshold').value = String(settings.largeThreshold);
  input('reflectionSeconds').value = String(settings.reflectionSeconds);
  input('midWaitMinutes').value = String(settings.midWaitMinutes);
  input('largeWaitMinutes').value = String(settings.largeWaitMinutes);
  input('unlockMinutes').value = String(settings.unlockMinutes);
  input('passesPerWeek').value = String(settings.passesPerWeek);
  el<HTMLTextAreaElement>('allowlist').value = settings.allowlist.join('\n');
}

// Read the form. Values are clamped to sane ranges.
function read(): GateSettings {
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof GateSettings)[]) {
    if (key === 'allowlist') continue;
    const value = el<HTMLInputElement>(key).valueAsNumber;
    if (Number.isFinite(value)) settings[key] = value;
  }
  settings.allowlist = el<HTMLTextAreaElement>('allowlist').value.split('\n');
  return normalizeSettings(settings);
}

function gateChanged(a: GateSettings, b: GateSettings): boolean {
  const norm = (settings: GateSettings): string =>
    JSON.stringify({ ...settings, allowlist: [...settings.allowlist].sort() });
  return norm(a) !== norm(b);
}

function wire(): void {
  el<HTMLButtonElement>('save').addEventListener('click', () => void save().catch(() => flash('Changes did not save.')));
  el<HTMLButtonElement>('enable-strict').addEventListener('click', () => void enableStrict().catch(() => flash('Strict mode did not change.')));
  el<HTMLButtonElement>('disable-strict').addEventListener('click', () => void disableStrict());
  el<HTMLButtonElement>('challenge-cancel').addEventListener('click', closeChallenge);
  el<HTMLButtonElement>('export').addEventListener('click', () => void exportBackup().catch(() => { el('data-msg').textContent = 'Could not export the backup.'; }));
  el<HTMLButtonElement>('import').addEventListener('click', () => {
    el<HTMLInputElement>('import-file').click();
  });
  el<HTMLInputElement>('import-file').addEventListener('change', () => void applyImport());

  const hold = el<HTMLButtonElement>('challenge-hold');
  hold.addEventListener('pointerdown', event => {
    if (event.button === 0) startHold();
  });
  hold.addEventListener('keydown', event => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (!event.repeat) startHold();
    }
  });
  hold.addEventListener('keyup', event => {
    if (event.key === ' ' || event.key === 'Enter') cancelHold();
  });
  hold.addEventListener('blur', cancelHold);
  el('challenge').addEventListener('cancel', event => {
    event.preventDefault();
    closeChallenge();
  });
  window.addEventListener('blur', cancelHold);
  hold.addEventListener('pointerup', cancelHold);
  hold.addEventListener('pointerleave', cancelHold);
  hold.addEventListener('pointercancel', cancelHold);
}

async function save(): Promise<void> {
  const next = read();
  await guardSettings(next, () => apply(next));
}

async function guardSettings(next: GateSettings, write: () => Promise<void>): Promise<void> {
  if ((await getStrict()).enabled && gateChanged(await getSettings(), next)) {
    openChallenge(write);
  } else {
    await write();
  }
}

async function apply(next: GateSettings): Promise<void> {
  await saveSettings(next);
  current = next;
  fill(next);
  flash('Changes saved.');
}

function flash(text: string): void {
  const message = el<HTMLSpanElement>('saved-msg');
  message.textContent = text;
  setTimeout(() => {
    message.textContent = '';
  }, 2500);
}

async function renderStrict(): Promise<void> {
  const strict = await getStrict();
  el<HTMLParagraphElement>('strict-status').textContent = strict.enabled
    ? 'Strict mode is on. Gate changes need your sentence and a 10-second hold.'
    : 'Strict mode is off.';
  el<HTMLDivElement>('strict-enable').hidden = strict.enabled;
  el<HTMLDivElement>('strict-disable').hidden = !strict.enabled;
}

async function enableStrict(): Promise<void> {
  const sentence = el<HTMLInputElement>('new-sentence').value.trim();
  const error = el<HTMLParagraphElement>('strict-error');
  if (sentence.length < 8) {
    error.textContent = 'Write at least 8 characters.';
    return;
  }
  error.textContent = '';
  await saveStrict({ enabled: true, sentence });
  el<HTMLInputElement>('new-sentence').value = '';
  await renderStrict();
  flash('Strict mode is on.');
}

async function disableStrict(): Promise<void> {
  openChallenge(async () => {
    await saveStrict({ enabled: false, sentence: '' });
    await renderStrict();
    flash('Strict mode is off.');
  });
}

function openChallenge(onPass: () => Promise<void>): void {
  onChallengePass = onPass;
  el<HTMLInputElement>('challenge-sentence').value = '';
  el<HTMLParagraphElement>('challenge-error').textContent = '';
  el<HTMLDivElement>('challenge-bar').style.width = '0%';
  el<HTMLDialogElement>('challenge').showModal();
}

function closeChallenge(): void {
  cancelHold();
  onChallengePass = null;
  el<HTMLDialogElement>('challenge').close();
}

function startHold(): void {
  if (holdTimer) return;
  holdStartedAt = Date.now();
  const bar = el<HTMLDivElement>('challenge-bar');
  holdTimer = setInterval(() => {
    const progress = (Date.now() - holdStartedAt) / HOLD_MS;
    bar.style.width = Math.min(100, progress * 100) + '%';
    if (progress >= 1) {
      cancelHold();
      void completeChallenge();
    }
  }, 100);
}

function cancelHold(): void {
  if (holdTimer) {
    clearInterval(holdTimer);
    holdTimer = null;
  }
  el<HTMLDivElement>('challenge-bar').style.width = '0%';
}

async function completeChallenge(): Promise<void> {
  const strict = await getStrict();
  const typed = el<HTMLInputElement>('challenge-sentence').value.trim();
  if (typed !== strict.sentence) {
    el<HTMLParagraphElement>('challenge-error').textContent =
      'That sentence does not match.';
    return;
  }
  const pass = onChallengePass;
  onChallengePass = null;
  el<HTMLDialogElement>('challenge').close();
  try { await pass?.(); } catch { flash('Changes did not save.'); }
}

async function renderRecord(): Promise<void> {
  try {
    const [economy, decisions] = await Promise.all([getEconomy(), getDecisions()]);
    el('record-kept').textContent = copy.money(economy.moneyKept);
    el('record-resisted').textContent = String(economy.resistedCount);
    el('record-credits').textContent = String(economy.credits);
    el('record-streak').textContent = String(dayStreak(decisions, Date.now()));
    const list = el<HTMLUListElement>('record-list');
    list.replaceChildren();
    const recent = [...decisions].reverse().slice(0, 10);
    if (recent.length === 0) {
      const empty = document.createElement('li');
      empty.textContent = 'Your checkout decisions will appear here.';
      list.append(empty);
    }
    for (const decision of recent) {
      const item = document.createElement('li');
      const label = copy.decisionLabels[decision.kind] ?? decision.kind;
      const when = new Date(decision.at).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      item.textContent = `${label} — ${decision.host} — ${copy.money(decision.amount)} — ${when}`;
      list.append(item);
    }
  } catch {
    // Fail open: the record stays empty.
  }
}

async function exportBackup(): Promise<void> {
  const [settings, decisions, economy] = await Promise.all([
    getSettings(),
    getDecisions(),
    getEconomy(),
  ]);
  const backup: Backup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    decisions,
    economy,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const day = new Date().toISOString().slice(0, 10);
  link.download = `do-you-really-backup-${day}.json`;
  link.click();
  URL.revokeObjectURL(url);
  el('data-msg').textContent = 'Backup downloaded.';
}

async function applyImport(): Promise<void> {
  const input = el<HTMLInputElement>('import-file');
  const file = input.files?.[0];
  const message = el<HTMLParagraphElement>('data-msg');
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text()) as Backup;
    const settings = { ...DEFAULT_SETTINGS, ...backup?.settings };
    const economy = { ...DEFAULT_ECONOMY, ...backup?.economy };
    const validNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const valid =
      backup?.version === 1 &&
      (backup.settings === undefined || (backup.settings !== null && typeof backup.settings === 'object' && !Array.isArray(backup.settings))) &&
      Array.isArray(settings.allowlist) && settings.allowlist.every(entry => typeof entry === 'string') &&
      Object.entries(DEFAULT_SETTINGS).every(([key, value]) =>
        typeof value !== 'number' || validNumber(settings[key as keyof GateSettings])) &&
      Array.isArray(backup.decisions) &&
      backup.decisions.every(
        (decision) =>
          typeof decision?.kind === 'string' && Object.hasOwn(copy.decisionLabels, decision.kind) &&
          typeof decision.host === 'string' && validNumber(decision.amount) && validNumber(decision.at),
      ) &&
      !!backup.economy &&
      typeof backup.economy === 'object' && !Array.isArray(backup.economy) &&
      Object.values(economy).every(validNumber);
    if (!valid) throw new Error('bad shape');
    const normalized = normalizeSettings(settings);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof GateSettings)[]) {
      if (key !== 'allowlist' && settings[key] !== normalized[key]) throw new Error('invalid setting');
    }
    if (!window.confirm('Replace your current record and settings with this backup?')) {
      return;
    }
    await guardSettings(normalized, async () => {
      try {
        await withStateWrite(async () => {
          const previous = await getSettings();
          const changed = gateChanged(previous, normalized);
          if (changed) await saveSettings(normalized);
          try {
            await browser.storage.local.set({
              [DECISIONS_KEY]: backup.decisions.slice(-DECISION_CAP), [ECONOMY_KEY]: economy,
            });
          } catch (error) {
            if (changed) await saveSettings(previous);
            throw error;
          }
        });
        current = normalized;
        fill(current);
        await renderRecord();
        message.textContent = 'Backup imported.';
      } catch {
        message.textContent = 'Import failed. Could not save the backup.';
      }
    });
  } catch {
    message.textContent = 'Import failed. The file is not a valid backup.';
  } finally {
    input.value = '';
  }
}
