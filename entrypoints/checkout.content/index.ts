// The checkout guard. It intercepts order clicks and form submits, then
// runs the gate. Fail open: an error must never block a real purchase.

import { browser } from 'wxt/browser';
import {
  bucketFor,
  completePurchase,
  evaluateGate,
  isAllowlisted,
  largestUsdAmount,
  passesUsedInWindow,
  tryLoad,
  waitMinutesFor,
  type GateSettings,
  type Wait,
} from '../../utils/gate';
import { copy } from '../../utils/copy';
import paper from '../../assets/paper.css?inline';
import mark from '../../assets/icon.svg?raw';
import { getSettings } from '../../utils/settings';
import { writeGate } from '../../utils/messages';
import {
  getPassLog,
  getUnlocks,
  getWaits,
  WAITS_KEY,
  type DecisionKind,
  type PassUse,
} from '../../utils/state';
import { gateIsOpen, openGate, type GateContext } from './interstitial';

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
    void showReaskBannerIfDue();
  },
});

const ORDER_TEXT =
  /(place\s+(the\s+)?order|buy\s+now|order\s+now|pay\s+now|complete\s+(your\s+|the\s+)?purchase|submit\s+(the\s+)?order|proceed\s+to\s+(checkout|payment)|go\s+to\s+checkout|checkout\s+now)/i;
const CHECKOUT_URL = /(checkout|basket|\/cart|payment|place-?order|order-?review)/i;

let opening = false;
let bypassTarget: HTMLElement | null = null;
let bypassForm: HTMLFormElement | null = null;

function installInterception(): void {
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
  if (isBypass(event.target)) return;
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
    try { target.click(); } finally { bypassTarget = bypassForm = null; }
  });
}

async function interceptSubmit(event: SubmitEvent): Promise<void> {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || isBypass(form)) return;
  const submitter = event.submitter;
  const looksLikeOrder =
    isCheckoutUrl() ||
    (submitter instanceof HTMLElement && ORDER_TEXT.test(elementText(submitter)));
  if (!looksLikeOrder) return;
  event.preventDefault();
  event.stopPropagation();
  if (gateIsOpen()) return;
  await runGate(() => {
    bypassForm = form;
    try {
      form.requestSubmit(submitter ?? undefined);
    } finally {
      // Validation can stop requestSubmit before it dispatches a submit event.
      bypassForm = null;
    }
  });
}

function findOrderTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const candidate = target.closest(
    'button, a, input[type="submit"], input[type="button"], [role="button"]',
  );
  if (!(candidate instanceof HTMLElement)) return null;
  if (candidate instanceof HTMLInputElement) {
    return ORDER_TEXT.test(candidate.value) ? candidate : null;
  }
  return ORDER_TEXT.test(elementText(candidate)) ? candidate : null;
}

function elementText(element: HTMLElement): string {
  return [
    element.textContent,
    element.getAttribute('aria-label'),
    element.getAttribute('title'),
  ]
    .filter(Boolean)
    .join(' ');
}

function isCheckoutUrl(): boolean {
  return CHECKOUT_URL.test(location.pathname + location.search);
}

interface GateLoad {
  settings: GateSettings;
  waits: Record<string, Wait>;
  unlocks: Record<string, number>;
  passLog: PassUse[];
}

async function runGate(allow: () => void): Promise<void> {
  if (opening || gateIsOpen()) return;
  opening = true;
  try {
    await loadGate(allow);
  } finally {
    opening = false;
  }
}

async function loadGate(allow: () => void): Promise<void> {
  const host = location.hostname;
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
  const phase = evaluateGate({
    now: Date.now(),
    unlockUntil: unlocks[host] ?? 0,
    wait,
  });
  if (phase === 'allow') {
    allow();
    return;
  }
  openGate(phase === 'gate' ? 'initial' : phase, makeContext(host, settings, passLog, wait, allow));
}

function makeContext(
  host: string,
  settings: GateSettings,
  passLog: PassUse[],
  wait: Wait | undefined,
  allow: () => void,
): GateContext {
  let waitStartedAt = wait?.startedAt;
  const decide = (kind: DecisionKind, amount: number) =>
    writeGate({ type: 'gate:decide', kind, host, amount, waitStartedAt });
  const finish = (kind: DecisionKind, amount: number) =>
    completePurchase(async () => (await decide(kind, amount)) !== null, allow);
  return {
    amountGuess: wait?.amount ?? guessCartTotal(),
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
      showAward(await decide('declined', amount), amount);
    },
    onStillWant: async (amount) => {
      const bucket = bucketFor(amount, settings);
      if (bucket === 'small') {
        return { kind: 'reflect', seconds: settings.reflectionSeconds };
      }
      const startedAt = Date.now();
      const endsAt = await writeGate({ type: 'gate:start', wait: {
        host, origin: location.origin, amount, startedAt,
        endsAt: startedAt + waitMinutesFor(bucket, settings) * 60_000,
      } });
      if (endsAt === null) throw new Error('Another tab started a wait.');
      waitStartedAt = startedAt;
      return { kind: 'wait', endsAt };
    },
    onReflectionUnlock: amount => finish('reflected', amount),
    onReaskYes: amount => finish('unlocked', amount),
    onReaskNo: async amount => { showAward(await decide('resisted', amount), amount); },
    onPassUse: amount => finish('essential', amount),
    onDismiss: () => {
      // The gate stays armed. The next order click re-opens it.
    },
  };
}

// Best-effort prefill: the largest money value near a "total" or
// "summary" element. The user confirms the amount in the gate.
function guessCartTotal(): number | null {
  try {
    const candidates = document.querySelectorAll<HTMLElement>(
      '[class*="total" i], [id*="total" i], [class*="summary" i], [id*="summary" i]',
    );
    let best: number | null = null;
    candidates.forEach(element => {
      const value = largestUsdAmount(element.textContent ?? '');
      if (value !== null && (best === null || value > best)) best = value;
    });
    return best;
  } catch {
    return null;
  }
}

// A corner banner for waits that ended while the tab was closed.
async function showReaskBannerIfDue(): Promise<void> {
  try {
    const host = location.hostname;
    const [settings, waits] = await Promise.all([getSettings(), getWaits()]);
    if (isAllowlisted(host, settings.allowlist)) return;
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
  bannerShadow.innerHTML = `
    <style>${paper}
      .banner { position: fixed; inset: auto 12px 12px auto; z-index: 2147483647; width: min(340px,calc(100vw - 24px)); background: var(--sheet); border: 1px solid #94a591; border-radius: 12px; padding: 16px; font: 14px/1.45 var(--sans); color: var(--ink); box-shadow: 0 6px 24px #1b382833 }
      .brand svg { width: 24px; height: 24px }
      h2 { margin: 8px 0 4px; font-size: 26px }
      .row { display: flex; gap: 8px; margin-top: 12px }
    </style>
    <section class="banner" aria-label="Checkout reminder">
      <span class="brand">${mark} ${copy.brand}</span>
      <h2>${copy.reask.title}</h2><p>Still want your cart (${copy.money(wait.amount)})?</p>
      <div class="row">
        <button class="btn" data-yes>Unlock checkout</button>
        <button class="btn primary" data-no>${copy.initial.decline}</button>
      </div>
    </section>`;
  document.documentElement.appendChild(banner);
  const remove = () => {
    browser.storage.onChanged.removeListener(watchWait);
    banner.remove();
  };
  const watchWait: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area !== 'local' || !changes[WAITS_KEY]) return;
    const next = changes[WAITS_KEY].newValue as Record<string, Wait> | undefined;
    if (next?.[host]?.startedAt !== wait.startedAt) remove();
  };
  browser.storage.onChanged.addListener(watchWait);
  let busy = false;
  for (const [selector, kind] of [['[data-yes]', 'unlocked'], ['[data-no]', 'resisted']] as const) {
    bannerShadow.querySelector(selector)?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      try {
        const award = await writeGate({ type: 'gate:decide', kind, host, amount: wait.amount, waitStartedAt: wait.startedAt });
        showAward(award, wait.amount);
        remove();
      } catch {
        // Leave the reminder available if storage fails.
      } finally { busy = false; }
    });
  }
}

function showAward(award: number | null, amount: number): void {
  if (award !== null && award > 0) {
    showToast(`+${award} credits · ${copy.money(amount)} kept`);
  }
}

function showToast(text: string): void {
  try {
    const toast = document.createElement('div');
    toast.id = 'doyoureally-toast';
    toast.style.cssText = 'all: initial;';
    const toastShadow = toast.attachShadow({ mode: 'closed' });
    toastShadow.innerHTML = `
      <style>${paper}
        .toast { position: fixed; inset: auto auto 16px 16px; z-index: 2147483647; max-width: calc(100vw - 32px); display: flex; align-items: center; gap: 12px; padding: 11px 16px 11px 10px; border-radius: 12px; border: 1px solid #9eae91; background: var(--sheet); box-shadow: 0 6px 24px #1b38282b; color: var(--ink); font: 600 15px/1.4 var(--sans) }
        .toast svg { width: 38px; height: 38px }
        .kicker { display: block; font-size: 10px }
      </style>
      <div class="toast" role="status">${mark}<div><small class="kicker">Cart let go</small><span></span></div></div>`;
    toastShadow.querySelector('.toast span')!.textContent = text;
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 4200);
  } catch {
    // A toast is cosmetic. Never throw here.
  }
}
