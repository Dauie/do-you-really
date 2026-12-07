// Settings, the record, and backups. Strict mode guards gate changes with
// the user's own sentence and a 10-second hold. See PLAN.md, sections 2-3.

import { browser } from 'wxt/browser';
import { initCarts } from '../../utils/cart-list';
import { initSavings } from './savings';
import { pauseChoice } from './pause-choice';
import { copy } from '../../utils/copy';
import { revealFocus } from '../../utils/dom';
import { revealPage } from '../../utils/page-start';
import { showSupport } from '../../utils/support';
import { dayStreak } from '../../utils/economy';
import { DEFAULT_SETTINGS, normalizeSettings, type GateSettings } from '../../utils/gate';
import { formatKept, localizePage, msg, uiLocale } from '../../utils/i18n';
import {
  DECISION_CAP,
  DECISIONS_KEY,
  DEFAULT_ECONOMY,
  ECONOMY_KEY,
  getDecisions,
  getEconomy,
  readBackupRecords,
  withStateWrite,
  type Decision,
  type Economy,
} from '../../utils/state';
import { applyAppearance, getSettings, getStrict, saveAppearance, saveSettings, saveStrict, STRICT_KEY, watchAppearance, type Appearance } from '../../utils/settings';

localizePage();

const HOLD_MS = 10_000;

interface Backup {
  version: number;
  exportedAt: string;
  settings?: Partial<GateSettings>;
  decisions: Decision[];
  economy?: Partial<Economy>;
}

let challenge: { sentence: string; write: () => Promise<void> } | null = null;
let checkingChallenge = false;
let saving = false;
let formRevision = 0;
let holdTimer: ReturnType<typeof setInterval> | null = null;
let holdStartedAt = 0;

const waits = {
  reflectionSeconds: pauseChoice(el<HTMLSelectElement>('reflectionSeconds'), 'reflection'),
  midWaitMinutes: pauseChoice(el<HTMLSelectElement>('midWaitMinutes'), 'standard'),
  largeWaitMinutes: pauseChoice(el<HTMLSelectElement>('largeWaitMinutes'), 'long'),
  unlockMinutes: pauseChoice(el<HTMLSelectElement>('unlockMinutes'), 'unlock'),
};

showSupport(el('support'));
const appearanceReady = initAppearance();
void revealPage(init(), appearanceReady).then(wireSectionLinks);

async function init(): Promise<void> {
  const ready = Promise.allSettled([
    initCarts(el('ice-list'), el('ice-notice'), el('carts')),
    initSavings(),
    renderStrict(),
    renderRecord(),
  ]);
  wire();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (DECISIONS_KEY in changes || ECONOMY_KEY in changes) void renderRecord();
    if (STRICT_KEY in changes) void renderStrict();
  });
  try {
    fill(await getSettings());
    el<HTMLButtonElement>('save').disabled = el<HTMLButtonElement>('save-pauses').disabled = false;
  } catch {
    const message = msg('opt.loadError');
    el('pauses-msg').textContent = el('saved-msg').textContent = message;
  }
  await ready;
}

function initAppearance(): Promise<void> {
  const select = el<HTMLSelectElement>('ui-theme');
  const notice = el('theme-status');
  let current: Appearance = 'system';
  let request = 0;
  select.addEventListener('change', () => {
    const latest = ++request;
    notice.textContent = '';
    void saveAppearance(select.value).catch(() => {
      if (request !== latest) return;
      select.value = current;
      notice.textContent = copy.appearance.writeError;
    });
  });
  return watchAppearance(mode => {
    current = mode;
    select.value = mode;
    applyAppearance(document.documentElement, mode);
  });
}

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function wireSectionLinks(): void {
  const contents = document.querySelector('.contents')!;
  const links = contents.querySelectorAll<HTMLAnchorElement>('a');
  const picker = el<HTMLSelectElement>('section-picker');
  picker.add(new Option(msg('opt.chooseSection'), ''));
  for (const link of links) picker.add(new Option(link.textContent!, link.hash));
  picker.closest('label')!.hidden = false;
  const reveal = () => {
    const section = document.getElementById(location.hash.slice(1));
    picker.value = '';
    for (const link of links) {
      if (link.hash === (location.hash || '#pauses')) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    if (section?.matches('.pages section')) revealFocus(section);
  };
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    if (picker.value === location.hash) reveal();
    else location.hash = picker.value;
  });
  window.addEventListener('hashchange', reveal);
  contents.addEventListener('click', event => {
    if (!(event instanceof MouseEvent) || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (link?.hash !== location.hash) return;
    event.preventDefault();
    reveal();
  });
  reveal();
}

function fill(settings: GateSettings): void {
  const input = (id: string): HTMLInputElement => el<HTMLInputElement>(id);
  input('smallThreshold').value = String(settings.smallThreshold);
  input('largeThreshold').value = String(settings.largeThreshold);
  for (const key of Object.keys(waits) as (keyof typeof waits)[]) waits[key].set(settings[key]);
  input('passesPerWeek').value = String(settings.passesPerWeek);
  el<HTMLTextAreaElement>('allowlist').value = settings.allowlist.join('\n');
  clearCheckoutValidation();
  updateRanges();
}

function updateRanges(): void {
  const start = el<HTMLInputElement>('smallThreshold').valueAsNumber;
  const end = el<HTMLInputElement>('largeThreshold').valueAsNumber;
  const valid = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start;
  // Thresholds are amounts, not exchange rates. This label covers both USD and
  // CAD carts; each is compared against the same value in its own currency.
  const amount = (value: number): string => new Intl.NumberFormat(uiLocale()).format(value);
  el('short-range').textContent = valid ? (start ? msg('opt.rangeUnder', amount(start)) : msg('opt.rangeNone')) : msg('opt.bandShort');
  el('standard-range').textContent = valid ? (start < end ? msg('opt.rangeBetween', amount(start), amount(end)) : msg('opt.rangeNone')) : msg('opt.bandStandard');
  el('long-range').textContent = valid ? msg('opt.rangeLong', amount(end)) : msg('opt.bandLong');
}

function clearCheckoutValidation(): void {
  el<HTMLInputElement>('largeThreshold').setCustomValidity('');
  for (const key of Object.keys(waits)) el<HTMLSelectElement>(key).setCustomValidity('');
  el<HTMLTextAreaElement>('allowlist').setCustomValidity('');
}

function validateCheckoutSettings(): boolean {
  const standardAmount = el<HTMLInputElement>('smallThreshold');
  const longAmount = el<HTMLInputElement>('largeThreshold');
  const longPause = el<HTMLSelectElement>('largeWaitMinutes');
  const sites = el<HTMLTextAreaElement>('allowlist');
  if (longAmount.valueAsNumber < standardAmount.valueAsNumber) {
    longAmount.setCustomValidity(msg('opt.errorThresholdOrder'));
  } else if (!Object.values(waits).every(wait => wait.validate())) {
    return el<HTMLFormElement>('checkout-settings').reportValidity();
  } else if (waits.largeWaitMinutes.read() < waits.midWaitMinutes.read()) {
    longPause.setCustomValidity(msg('opt.errorWaitOrder'));
  } else if (sites.value.split('\n').some(line => line.trim() && !normalizeSettings({ allowlist: [line] }).allowlist.length)) {
    sites.setCustomValidity(msg('opt.errorDomain'));
  }
  return el<HTMLFormElement>('checkout-settings').reportValidity();
}
function read(): GateSettings {
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof GateSettings)[]) {
    if (key === 'allowlist') continue;
    const value = Object.hasOwn(waits, key) ? waits[key as keyof typeof waits].read() : el<HTMLInputElement>(key).valueAsNumber;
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
  const checkout = el<HTMLFormElement>('checkout-settings');
  checkout.addEventListener('invalid', event => {
    if (event.target instanceof HTMLElement) {
      const details = event.target.closest('details');
      if (details) details.open = true;
    }
  }, true);
  checkout.addEventListener('submit', event => {
    event.preventDefault();
    const message = el(event.submitter?.id === 'save' ? 'saved-msg' : 'pauses-msg');
    if (!el<HTMLButtonElement>('save').disabled) void save(message);
  });
  checkout.addEventListener('input', () => {
    formRevision++;
    clearCheckoutValidation();
    updateRanges();
    el('pauses-msg').textContent = el('saved-msg').textContent = '';
  });
  el('enable-strict').addEventListener('click', () => void enableStrict().catch(showStrictError));
  el('disable-strict').addEventListener('click', () => void disableStrict().catch(showStrictError));
  el('new-sentence').addEventListener('input', () => { el('strict-error').textContent = ''; });
  el('challenge-sentence').addEventListener('input', () => { el('challenge-error').textContent = ''; });
  el<HTMLButtonElement>('challenge-cancel').addEventListener('click', closeChallenge);
  el<HTMLButtonElement>('export').addEventListener('click', () => void exportBackup().catch(() => { el('data-msg').textContent = msg('opt.exportError'); }));
  el<HTMLButtonElement>('import').addEventListener('click', () => {
    el<HTMLInputElement>('import-file').click();
  });
  el<HTMLInputElement>('import-file').addEventListener('change', () => void applyImport());

  const hold = el<HTMLButtonElement>('challenge-hold');
  hold.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    hold.focus();
    startHold();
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

async function save(message: HTMLElement): Promise<void> {
  if (saving || challenge || !validateCheckoutSettings()) return;
  const next = read();
  const revision = formRevision;
  saving = true;
  try {
    await guardSettings(next, async () => {
      saving = true;
      message.textContent = msg('opt.saving');
      try {
        await saveSettings(next);
        if (revision === formRevision) fill(next);
        message.textContent = revision === formRevision ? msg('opt.saved') : msg('opt.savedStale');
      } catch {
        message.textContent = msg('opt.saveError');
      } finally {
        saving = false;
      }
    });
  } catch {
    message.textContent = msg('opt.saveError');
  } finally {
    saving = false;
  }
}

async function guardSettings(next: GateSettings, write: () => Promise<void>): Promise<void> {
  const strict = await getStrict();
  if (strict.enabled && gateChanged(await getSettings(), next)) openChallenge(strict.sentence, write);
  else await write();
}

async function renderStrict(): Promise<void> {
  const status = el('strict-status');
  try {
    const strict = await getStrict();
    status.textContent = strict.enabled
      ? msg('opt.strictOn')
      : msg('opt.strictOff');
    el('strict-enable').hidden = strict.enabled;
    el('strict-disable').hidden = !strict.enabled;
  } catch {
    status.textContent = msg('opt.strictLoadError');
    el('strict-enable').hidden = el('strict-disable').hidden = true;
  }
}

async function enableStrict(): Promise<void> {
  const sentence = el<HTMLInputElement>('new-sentence').value.trim();
  const error = el<HTMLParagraphElement>('strict-error');
  if (sentence.length < 8) {
    error.textContent = msg('opt.errorSentenceShort');
    revealFocus(el('new-sentence'), el('strict'));
    return;
  }
  error.textContent = '';
  await saveStrict({ enabled: true, sentence });
  el<HTMLInputElement>('new-sentence').value = '';
  await renderStrict();
  revealFocus(el('disable-strict'), el('strict'), 'nearest');
}

async function disableStrict(): Promise<void> {
  el('strict-error').textContent = '';
  const strict = await getStrict();
  if (!strict.enabled) return renderStrict();
  openChallenge(strict.sentence, async () => {
    try {
      await saveStrict({ enabled: false, sentence: '' });
      await renderStrict();
      revealFocus(el('new-sentence'), el('strict'), 'nearest');
    } catch {
      showStrictError();
    }
  });
}

function showStrictError(): void {
  el('strict-error').textContent = msg('opt.errorStrictWrite');
}

function openChallenge(sentence: string, write: () => Promise<void>): void {
  if (challenge) return;
  challenge = { sentence, write };
  el<HTMLInputElement>('challenge-sentence').value = '';
  el<HTMLParagraphElement>('challenge-error').textContent = '';
  el<HTMLDivElement>('challenge-bar').style.width = '0%';
  el<HTMLDialogElement>('challenge').showModal();
}

function closeChallenge(): void {
  cancelHold();
  challenge = null;
  el<HTMLDialogElement>('challenge').close();
}

function startHold(): void {
  if (holdTimer || checkingChallenge || !challenge) return;
  const sentence = el<HTMLInputElement>('challenge-sentence');
  if (sentence.value.trim() !== challenge.sentence) {
    el('challenge-error').textContent = msg('opt.errorSentenceMatch');
    sentence.focus();
    return;
  }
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
  const pending = challenge;
  if (!pending || checkingChallenge) return;
  checkingChallenge = true;
  try {
    const strict = await getStrict();
    if (challenge !== pending) return;
    const typed = el<HTMLInputElement>('challenge-sentence').value.trim();
    if (!strict.enabled || strict.sentence !== pending.sentence || typed !== strict.sentence) {
      el('challenge-error').textContent = msg('opt.errorSentenceStale');
      return;
    }
    closeChallenge();
    await pending.write();
  } catch {
    if (challenge === pending) el('challenge-error').textContent = msg('opt.errorSentenceCheck');
  } finally {
    checkingChallenge = false;
  }
}

async function renderRecord(): Promise<void> {
  try {
    const [economy, decisions] = await Promise.all([getEconomy(), getDecisions()]);
    el('record-kept').textContent = formatKept(economy.moneyKept, economy.moneyKeptCAD);
    el('record-resisted').textContent = String(economy.resistedCount);
    el('record-credits').textContent = String(economy.credits);
    el('record-streak').textContent = String(dayStreak(decisions, Date.now()));
    const list = el<HTMLUListElement>('record-list');
    el('record-status').textContent = '';
    list.replaceChildren();
    const recent = [...decisions].reverse().slice(0, 10);
    if (recent.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = msg('opt.recordEmpty');
      list.append(empty);
    }
    for (const decision of recent) {
      const item = document.createElement('li');
      const label = copy.decisionLabels[decision.kind] ?? decision.kind;
      const when = new Date(decision.at).toLocaleString(uiLocale() || undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      item.textContent = `${label} — ${decision.host} — ${copy.money(decision.amount, decision.currency)} — ${when}`;
      list.append(item);
    }
  } catch {
    el('record-status').textContent = msg('opt.recordError');
  }
}

async function exportBackup(): Promise<void> {
  const [settings, decisions, economy] = await Promise.all([
    getSettings(),
    getDecisions(),
    getEconomy(),
  ]);
  const backup: Backup = {
    version: 3,
    exportedAt: new Date().toISOString(),
    settings,
    decisions: decisions.map(d => ({ ...d, currency: d.currency ?? 'USD' })),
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
  el('data-msg').textContent = msg('opt.exportStarted');
}

async function applyImport(): Promise<void> {
  const input = el<HTMLInputElement>('import-file');
  const file = input.files?.[0];
  const message = el<HTMLParagraphElement>('data-msg');
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text()) as Backup;
    const settings = { ...DEFAULT_SETTINGS, ...backup?.settings };
    const validNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const records = readBackupRecords(backup?.version, backup?.decisions, backup?.economy);
    const valid = records !== null &&
      (backup?.settings === undefined || (backup.settings !== null && typeof backup.settings === 'object' && !Array.isArray(backup.settings))) &&
      Array.isArray(settings.allowlist) && settings.allowlist.every(entry => typeof entry === 'string') &&
      Object.entries(DEFAULT_SETTINGS).every(([key, value]) =>
        typeof value !== 'number' || validNumber(settings[key as keyof GateSettings]));
    if (!valid) throw new Error('bad shape');
    const normalized = normalizeSettings(settings);
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof GateSettings)[]) {
      if (key !== 'allowlist' && settings[key] !== normalized[key]) throw new Error('invalid setting');
    }
    if (!window.confirm(msg('opt.confirmImport'))) {
      message.textContent = msg('opt.importCanceled');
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
              [DECISIONS_KEY]: records.decisions.slice(-DECISION_CAP), [ECONOMY_KEY]: records.economy,
            });
          } catch (error) {
            if (changed) await saveSettings(previous);
            throw error;
          }
        });
        fill(normalized);
        await renderRecord();
        message.textContent = msg('opt.imported');
      } catch {
        message.textContent = msg('opt.importSaveFailed');
      }
    });
  } catch {
    message.textContent = msg('opt.importFailed');
  } finally {
    input.value = '';
  }
}
