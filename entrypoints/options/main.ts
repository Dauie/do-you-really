// Settings. Strict mode guards gate changes with the user's own
// sentence and a 10-second hold. See PLAN.md, section 2.

import { DEFAULT_SETTINGS, type GateSettings } from '../../utils/gate';
import { getSettings, getStrict, saveSettings, saveStrict } from '../../utils/settings';

const HOLD_MS = 10_000;

let current: GateSettings = { ...DEFAULT_SETTINGS };
let onChallengePass: (() => Promise<void>) | null = null;
let holdTimer: ReturnType<typeof setInterval> | null = null;
let holdStartedAt = 0;

window.addEventListener('DOMContentLoaded', () => {
  void init();
});

async function init(): Promise<void> {
  current = await getSettings();
  fill(current);
  await renderStrict();
  wire();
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
  const num = (id: string, min: number, max: number, fallback: number): number => {
    const value = Number.parseFloat(el<HTMLInputElement>(id).value);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  const small = num('smallThreshold', 0, 1_000_000, DEFAULT_SETTINGS.smallThreshold);
  const large = Math.max(small, num('largeThreshold', 0, 1_000_000, DEFAULT_SETTINGS.largeThreshold));
  const mid = num('midWaitMinutes', 1, 43_200, DEFAULT_SETTINGS.midWaitMinutes);
  const largeWait = Math.max(mid, num('largeWaitMinutes', 1, 86_400, DEFAULT_SETTINGS.largeWaitMinutes));
  const allowlist = el<HTMLTextAreaElement>('allowlist')
    .value.split('\n')
    .map((line) =>
      line
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, ''),
    )
    .filter((line) => line.length > 0 && !line.includes(' '));
  return {
    smallThreshold: small,
    largeThreshold: large,
    reflectionSeconds: num('reflectionSeconds', 5, 300, DEFAULT_SETTINGS.reflectionSeconds),
    midWaitMinutes: mid,
    largeWaitMinutes: largeWait,
    unlockMinutes: num('unlockMinutes', 1, 60, DEFAULT_SETTINGS.unlockMinutes),
    passesPerWeek: num('passesPerWeek', 0, 20, DEFAULT_SETTINGS.passesPerWeek),
    allowlist: [...new Set(allowlist)],
  };
}

function gateChanged(a: GateSettings, b: GateSettings): boolean {
  const norm = (s: GateSettings): string =>
    JSON.stringify({ ...s, allowlist: [...s.allowlist].sort() });
  return norm(a) !== norm(b);
}

function wire(): void {
  el<HTMLButtonElement>('save').addEventListener('click', () => void save());
  el<HTMLButtonElement>('enable-strict').addEventListener('click', () => void enableStrict());
  el<HTMLButtonElement>('disable-strict').addEventListener('click', () => void disableStrict());
  el<HTMLButtonElement>('challenge-cancel').addEventListener('click', closeChallenge);

  const hold = el<HTMLButtonElement>('challenge-hold');
  hold.addEventListener('pointerdown', () => startHold());
  hold.addEventListener('pointerup', cancelHold);
  hold.addEventListener('pointerleave', cancelHold);
  hold.addEventListener('pointercancel', cancelHold);
}

async function save(): Promise<void> {
  const next = read();
  const strict = await getStrict();
  if (strict.enabled && gateChanged(current, next)) {
    openChallenge(async () => {
      await apply(next);
    });
    return;
  }
  await apply(next);
}

async function apply(next: GateSettings): Promise<void> {
  await saveSettings(next);
  current = next;
  flash('Saved.');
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
  el<HTMLInputElement>('new-sentence').value = '';
  await saveStrict({ enabled: true, sentence });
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
  el<HTMLDivElement>('challenge').hidden = false;
}

function closeChallenge(): void {
  cancelHold();
  onChallengePass = null;
  el<HTMLDivElement>('challenge').hidden = true;
}

function startHold(): void {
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
  el<HTMLDivElement>('challenge').hidden = true;
  await pass?.();
}
