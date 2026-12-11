// The checkout guard. It intercepts order clicks and form submits, then
// runs the gate. Fail open: an error must never block a real purchase.

import { browser } from 'wxt/browser';
import {
  bucketFor,
  checkoutReturnPath,
  completePurchase,
  sameReceipt,
  evaluateGate,
  isAllowlisted,
  isOrderLabel,
  checkoutTotalIn,
  type CartMoney,
  type Currency,
  passesUsedInWindow,
  tryLoad,
  waitMinutesFor,
  type GateSettings,
  type Wait,
} from '../../utils/gate';
import { copy } from '../../utils/copy';
import { msg, uiLocale } from '../../utils/i18n';
import { bundledSvg, node } from '../../utils/dom';
import paper from '../../assets/paper.css?inline';
import mark from '../../assets/icon.svg?raw';
import { applyAppearance, getSettings, watchAppearance, type Appearance } from '../../utils/settings';
import { writeGate } from '../../utils/messages';
import {
  getPassLog,
  getUnlocks,
  getWaits,
  UNLOCKS_KEY,
  WAITS_KEY,
  type DecisionKind,
  type PassUse,
} from '../../utils/state';
import { closeGate, gateIsOpen, openGate, setGateAppearance, type GateContext } from './interstitial';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  // Payment providers are out of reach. The gate never touches them.
  // See PLAN.md, section 4.
  excludeMatches: [
    '*://*.paypal.com/*',
    '*://*.stripe.com/*',
    '*://*.adyen.com/*',
    '*://*.braintreegateway.com/*',
    '*://*.checkout.com/*',
    '*://*.klarna.com/*',
    '*://*.affirm.com/*',
  ],
  allFrames: false,
  runAt: 'document_idle',
  main() {
    installInterception();
    void watchAppearance(mode => {
      appearance = mode;
      setGateAppearance(mode);
      if (reminder) applyAppearance(reminder.surface, mode);
      if (awardToast) applyAppearance(awardToast.surface, mode);
    });
    void showReaskBannerIfDue();
  },
});

let appearance: Appearance = 'system';
let reminder: { surface: HTMLElement; remove: () => void } | undefined;
let unlockUntil = 0;
let revision = 0;
let opening = false;
let bypassTarget: HTMLElement | null = null;
let bypassForm: HTMLFormElement | null = null;

function installInterception(): void {
  const host = location.hostname;
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const unlock = changes[UNLOCKS_KEY];
    const wait = changes[WAITS_KEY];
    const before = (unlock?.oldValue as Record<string, number> | undefined)?.[host] ?? 0;
    const after = (unlock?.newValue as Record<string, number> | undefined)?.[host] ?? 0;
    const oldWait = (wait?.oldValue as Record<string, Wait> | undefined)?.[host]?.startedAt;
    const newWait = (wait?.newValue as Record<string, Wait> | undefined)?.[host]?.startedAt;
    if (before === after && oldWait === newWait) return;
    revision++;
    if (before !== after) unlockUntil = after;
    if (unlockUntil > Date.now() || (oldWait !== undefined && newWait !== oldWait)) {
      // Discard the old prompt. Only the tab that confirmed may replay its held action.
      closeGate();
      reminder?.remove();
    }
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    revision++;
    unlockUntil = 0;
    closeGate();
    reminder?.remove();
    void showReaskBannerIfDue();
  });
  document.addEventListener('click', (event) => void interceptClick(event), {
    capture: true,
  });
  document.addEventListener('submit', (event) => void interceptSubmit(event), {
    capture: true,
  });
}

// A bypassed element passes the next event without a gate check.
function isBypass(target: EventTarget | null): boolean {
  if (target === bypassTarget) {
    bypassTarget = null;
    return true;
  }
  if (target === bypassForm) {
    bypassForm = null;
    return true;
  }
  return false;
}

async function interceptClick(event: Event): Promise<void> {
  if (isBypass(event.target) || unlockUntil > Date.now() || !event.cancelable || event.defaultPrevented) return;
  const target = findOrderTarget(event.target);
  if (!target) return;
  // Block first, ask later. The flow re-clicks the target when it allows.
  event.preventDefault();
  event.stopPropagation();
  if (gateIsOpen()) return;
  await runGate(() => {
    // A submit button produces both a click and a submit during this replay.
    bypassTarget = target;
    if ((target instanceof HTMLButtonElement || target instanceof HTMLInputElement) &&
        (target.type === 'submit' || target.type === 'image')) bypassForm = target.form;
    try { target.click(); return bypassTarget === null; } finally { bypassTarget = bypassForm = null; }
  }, target);
}

async function interceptSubmit(event: SubmitEvent): Promise<void> {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || isBypass(form) || unlockUntil > Date.now() || !event.cancelable || event.defaultPrevented) return;
  const submitter = event.submitter;
  // A form without an explicit submitter must have a single order control.
  let control: HTMLElement | null = submitter;
  if (!control) {
    const controls = new Set(Array.from(form.elements).filter(isSubmitControl));
    // HTMLFormControlsCollection omits image submit buttons, including external ones.
    const root = form.getRootNode() as Document | ShadowRoot;
    for (const image of root.querySelectorAll<HTMLInputElement>('input[type="image"]')) {
      if (image.form === form && !image.matches(':disabled')) controls.add(image);
    }
    if (controls.size !== 1) return;
    control = [...controls][0] as HTMLElement;
  }
  if (!isOrderLabel(elementText(control))) return;
  event.preventDefault();
  event.stopPropagation();
  if (gateIsOpen()) return;
  await runGate(() => {
    // requestSubmit can dispatch even if the merchant has since disabled the submitter.
    if (!form.isConnected || !isSubmitControl(control) || control.form !== form || control.getAttribute('aria-disabled') === 'true') return false;
    bypassForm = form;
    try {
      form.requestSubmit(submitter ?? undefined);
      return bypassForm === null;
    } finally {
      // Validation can stop requestSubmit before it dispatches a submit event.
      bypassForm = null;
    }
  }, control);
}

function findOrderTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const candidate = target.closest(
    'button, a, input[type="submit"], input[type="button"], input[type="image"], [role="button"]',
  );
  if (!(candidate instanceof HTMLElement)) return null;
  return isOrderLabel(elementText(candidate)) ? candidate : null;
}

function isSubmitControl(element: Element): element is HTMLButtonElement | HTMLInputElement {
  return (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) &&
    (element.type === 'submit' || element.type === 'image') && !element.matches(':disabled');
}

function elementText(element: HTMLElement): string {
  const root = element.getRootNode() as Document | ShadowRoot;
  const ids = element.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
  const referenced = ids.map(id => root.getElementById?.(id)?.textContent?.trim()).filter(Boolean).join(' ');
  const name = referenced || element.getAttribute('aria-label')?.trim();
  if (name) return name;
  if (element instanceof HTMLInputElement) {
    const labels = Array.from(element.labels ?? [], label => label.textContent?.trim()).filter(Boolean).join(' ');
    return (element.type === 'image' ? element.alt : element.value)?.trim() || labels || element.title;
  }
  return element.textContent?.trim() || element.title;
}

interface GateLoad {
  settings: GateSettings;
  waits: Record<string, Wait>;
  unlocks: Record<string, number>;
  passLog: PassUse[];
}

async function runGate(allow: () => boolean, control: HTMLElement): Promise<void> {
  if (opening || gateIsOpen()) return;
  opening = true;
  try {
    await loadGate(allow, control);
  } finally {
    opening = false;
  }
}

async function loadGate(allow: () => boolean, control: HTMLElement): Promise<void> {
  const host = location.hostname;
  const started = revision;
  // Fail open. If state cannot load, let the purchase pass.
  const load = await tryLoad(async () => {
    const settings = await getSettings();
    const [waits, unlocks, passLog] = await Promise.all([
      getWaits(),
      getUnlocks(),
      getPassLog(),
    ]);
    return { settings, waits, unlocks, passLog } satisfies GateLoad;
  });
  // Another checkout changed state after this gesture. Wait for a new gesture.
  if (started !== revision) return;
  if (!load) {
    allow();
    return;
  }
  const { settings, waits, unlocks, passLog } = load;
  if (isAllowlisted(host, settings.allowlist)) {
    allow();
    return;
  }
  const wait = waits[host];
  unlockUntil = unlocks[host] ?? 0;
  const phase = evaluateGate({
    now: Date.now(),
    unlockUntil,
    wait,
  });
  if (phase === 'allow') {
    allow();
    return;
  }
  try {
    const readReceipt = () => guessCartTotal(control);
    reminder?.remove();
    openGate(phase === 'gate' ? 'initial' : phase, makeContext(host, settings, passLog, wait, readReceipt, () => control.isConnected && allow()));
  } catch {
    closeGate();
    allow();
  }
}

function makeContext(
  host: string,
  settings: GateSettings,
  passLog: PassUse[],
  wait: Wait | undefined,
  readReceipt: () => CartMoney | null,
  allow: () => boolean,
): GateContext {
  let waitStartedAt = wait?.startedAt;
  const openedAtRevision = revision;
  const returnPath = checkoutReturnPath(location.pathname);
  const guess = wait ? { amount: wait.amount, currency: wait.currency ?? 'USD' as const, displayCode: undefined } : readReceipt();
  const decide = (kind: DecisionKind, amount: number, reviewed = false, replayId?: string) =>
    writeGate({ type: 'gate:decide', kind, host, amount, currency: context.currency!, waitStartedAt,
      ...(reviewed ? { pausedReceipt: { amount: context.waitAmount!, currency: context.waitCurrency! }, replayId } : {}) });
  const finish = (kind: DecisionKind, amount: number) => completePurchase(async () => (await decide(kind, amount)) !== null, allow);
  // Only the originating gesture can answer this one-use request from the background.
  const replayUnderLock = async (receipt: CartMoney | null, stillActive: () => boolean, request: (id: string) => Promise<number | null>) => {
    const replayId = crypto.getRandomValues(new Uint32Array(4)).join('-');
    let used = false;
    let attempted = false;
    const confirm: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (message, sender, respond) => {
      if (sender.id !== browser.runtime.id || message?.type !== 'gate:reviewedReplay' || message.replayId !== replayId) return;
      const valid = !used && stillActive() && sameReceipt(receipt, readReceipt());
      used = true;
      if (valid) attempted = true;
      respond(valid && allow());
    };
    browser.runtime.onMessage.addListener(confirm);
    try { await request(replayId); }
    catch (error) { if (!attempted) throw error; } // A lost final reply must not offer the same action again.
    finally { browser.runtime.onMessage.removeListener(confirm); }
  };
  const context: GateContext = {
    amountGuess: guess?.amount ?? null,
    currency: guess?.currency ?? null,
    displayCode: guess?.displayCode,
    readReceipt,
    waitCurrency: wait ? wait.currency ?? 'USD' : undefined,
    waitEndsAt: wait?.endsAt,
    waitAmount: wait?.amount,
    passesLeft: Math.max(
      0,
      settings.passesPerWeek - passesUsedInWindow(passLog, Date.now()),
    ),
    reflectionSeconds: settings.reflectionSeconds,
    pauseMs: (amount) => {
      const bucket = bucketFor(amount, settings);
      return bucket === 'small' ? settings.reflectionSeconds * 1000 : waitMinutesFor(bucket, settings) * 60_000;
    },
    onDecline: async (amount) => {
      showAward(await decide('declined', amount), amount, context.currency!);
    },
    onStillWant: async (amount) => {
      const bucket = bucketFor(amount, settings);
      if (bucket === 'small') {
        return { kind: 'reflect', seconds: settings.reflectionSeconds };
      }
      const startedAt = Date.now();
      let endsAt: number | null;
      try {
        endsAt = await writeGate({ type: 'gate:start', wait: {
          host, origin: location.origin, amount, currency: context.currency!, startedAt,
          endsAt: startedAt + waitMinutesFor(bucket, settings) * 60_000,
          ...(returnPath ? { returnPath } : {}),
        } });
      } catch {
        return { kind: 'saveFailed' };
      }
      if (endsAt === null) throw new Error('Another tab started a wait.');
      waitStartedAt = startedAt;
      return { kind: 'wait', endsAt };
    },
    onContinueUnsaved: async (receipt, stillActive) => {
      // A lost reply can follow a successful write. Do not bypass that wait or another tab's decision.
      try {
        await replayUnderLock(receipt, () => stillActive() && revision === openedAtRevision,
          replayId => writeGate({ type: 'gate:continueOnce', host, replayId }));
        return true;
      } catch { return false; }
    },
    onReflectionUnlock: amount => finish('reflected', amount),
    onReaskYes: (amount, stillActive) => replayUnderLock(readReceipt(), stillActive, id => decide('unlocked', amount, true, id)),
    onReaskNo: async amount => { showAward(await decide('resisted', amount, true), amount, context.currency!); },
    onPassUse: amount => finish('essential', amount),
    onDismiss: () => {
      // The gate stays armed. The next order click re-opens it.
    },
  };
  return context;
}

function guessCartTotal(control: HTMLElement): CartMoney | null {
  try {
    return checkoutTotalIn(document, control);
  } catch {
    return null;
  }
}

// A corner banner for waits that ended while the tab was closed.
async function showReaskBannerIfDue(): Promise<void> {
  try {
    const host = location.hostname;
    const started = revision;
    const [settings, waits, unlocks] = await Promise.all([getSettings(), getWaits(), getUnlocks()]);
    if (started !== revision || opening || gateIsOpen()) return;
    unlockUntil = unlocks[host] ?? 0;
    if (unlockUntil > Date.now() || isAllowlisted(host, settings.allowlist)) return;
    const wait = waits[host];
    if (!wait || wait.endsAt > Date.now()) return;
    showReaskBanner(host, wait);
  } catch {
    // Fail open: no banner on error.
  }
}

function showReaskBanner(host: string, wait: Wait): void {
  const banner = document.createElement('div');
  banner.id = 'doyoureally-banner';
  banner.style.cssText = 'all: initial;';
  const bannerShadow = banner.attachShadow({ mode: 'closed' });
  const surface = node('section', { class: 'banner', lang: uiLocale(), 'aria-label': msg('gate_reminder') },
    node('span', { class: 'brand' }, copy.brand, bundledSvg(mark)),
    node('h2', {}, copy.reask.title), node('p', {}, `${copy.carts.savedTotal}: ${copy.money(wait.amount, wait.currency)}`),
    node('p', {}, msg('gate_returnReview')),
    node('div', { class: 'row' },
      node('button', { type: 'button', class: 'btn', 'data-close': '' }, msg('gate_close')),
      node('button', { type: 'button', class: 'btn primary', 'data-no': '' }, msg('gate_declineSaved'))));
  applyAppearance(surface, appearance);
  bannerShadow.append(node('style', {}, paper, BANNER_STYLE), surface);
  document.documentElement.appendChild(banner);
  const remove = () => {
    banner.remove();
    if (reminder?.surface === surface) reminder = undefined;
  };
  reminder = { surface, remove };
  let busy = false;
  bannerShadow.querySelector('[data-close]')?.addEventListener('click', remove);
  bannerShadow.querySelector('[data-no]')?.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    try {
      const award = await writeGate({ type: 'gate:decide', kind: 'resisted', host, amount: wait.amount, waitStartedAt: wait.startedAt });
      showAward(award, wait.amount, wait.currency ?? 'USD');
      remove();
    } catch {
      // Leave the reminder available if storage fails.
    } finally { busy = false; }
  });
}

function showAward(award: number | null, amount: number, currency: Currency): void {
  if (award !== null && award > 0) {
    showToast(currency === 'other' ? msg('gate_otherAward', award) : msg('gate_award', award, copy.money(amount, currency)));
  }
}

let awardToast: { host: HTMLElement; surface: HTMLElement } | undefined;

function showToast(text: string): void {
  try {
    const toast = document.createElement('div');
    toast.id = 'doyoureally-toast';
    toast.style.cssText = 'all: initial;';
    const toastShadow = toast.attachShadow({ mode: 'closed' });
    const status = node('span', {}, text);
    const action = node('button', { type: 'button', class: 'btn', 'data-save': '' }, copy.savings.action);
    const dismiss = node('button', { type: 'button', class: 'btn', 'data-close': '', 'aria-label': msg('gate_dismissSavings') }, '×');
    const surface = node('div', { class: 'toast', lang: uiLocale() }, bundledSvg(mark), node('div', { role: 'status' }, status), action, dismiss);
    applyAppearance(surface, appearance);
    toastShadow.append(node('style', {}, paper, TOAST_STYLE), surface);
    const remove = () => {
      toast.remove();
      if (awardToast?.host === toast) awardToast = undefined;
    };
    action.addEventListener('click', async event => {
      if (!event.isTrusted || action.disabled) return;
      action.disabled = true;
      try {
        const reply = await browser.runtime.sendMessage({ type: 'savings:open' });
        if (!reply?.ok) throw new Error(copy.savings.openError);
        remove();
      } catch {
        status.textContent = copy.savings.openError;
        action.disabled = false;
      }
    });
    dismiss.addEventListener('click', remove);
    awardToast?.host.remove();
    awardToast = { host: toast, surface };
    document.documentElement.appendChild(toast);
  } catch {
    // A toast is cosmetic. Never throw here.
  }
}

const BANNER_STYLE = `
  .banner { position: fixed; inset: auto 12px 12px auto; z-index: 2147483647; width: min(340px,calc(100vw - 24px)); background: var(--sheet); border: 1px solid var(--control); border-radius: 12px; padding: 16px; font: 14px/1.45 var(--sans); color: var(--ink); box-shadow: 0 6px 24px #1b382833 }
  .brand svg { width: 24px; height: 24px }
  h2 { margin: 8px 0 4px; font-size: 26px }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px }
`;
const TOAST_STYLE = `
  .toast { position: fixed; inset: auto auto 16px 16px; z-index: 2147483647; max-width: calc(100vw - 32px); display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 11px 16px 11px 10px; border-radius: 12px; border: 1px solid var(--control); background: var(--sheet); box-shadow: 0 6px 24px #1b38282b; color: var(--ink); font: 600 15px/1.4 var(--sans) }
  .toast svg { width: 38px; height: 38px }
`;
