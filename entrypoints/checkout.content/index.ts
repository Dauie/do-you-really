// The checkout guard. It intercepts order clicks and form submits, then
// runs the gate. Fail open: an error must never block a real purchase.

import {
  bucketFor,
  evaluateGate,
  isAllowlisted,
  passesUsedInWindow,
  tryLoad,
  waitMinutesFor,
  type GateSettings,
  type Wait,
} from '../../utils/gate';
import { copy } from '../../utils/copy';
import { getSettings } from '../../utils/settings';
import {
  addPassUse,
  clearWait,
  getPassLog,
  getUnlocks,
  getWaits,
  recordDecision,
  startWait,
  unlockSite,
  type DecisionKind,
  type PassUse,
} from '../../utils/state';
import { closeGate, gateIsOpen, openGate, type GateContext } from './interstitial';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  // Payment providers are out of reach. The gate never touches them.
  // See PLAN.md, section 4.
  excludeMatches: [
    '*://*.paypal.com/*',
    '*://*.stripe.com/*',
    '*://*.adyen.com/*',
    '*://*.braintreegateway.com/*',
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
    bypassTarget = target;
    target.click();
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
    } catch {
      // Older engines: submit the form directly.
      form.submit();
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
  return {
    amountGuess: wait?.amount ?? guessCartTotal(),
    waitEndsAt: wait?.endsAt,
    waitAmount: wait?.amount,
    passesLeft: Math.max(
      0,
      settings.passesPerWeek - passesUsedInWindow(passLog, Date.now()),
    ),
    reflectionSeconds: settings.reflectionSeconds,
    onDecline: async (amount) => {
      if (wait) await clearWait(host);
      await recordAndToast('declined', host, amount);
    },
    onStillWant: async (amount) => {
      const bucket = bucketFor(amount, settings);
      if (bucket === 'small') {
        return { kind: 'reflect', seconds: settings.reflectionSeconds };
      }
      const endsAt = Date.now() + waitMinutesFor(bucket, settings) * 60_000;
      await startWait({
        host,
        origin: location.origin,
        amount,
        startedAt: Date.now(),
        endsAt,
      });
      return { kind: 'wait', endsAt };
    },
    onReflectionUnlock: async (amount) => {
      await unlockSite(host, settings.unlockMinutes);
      await recordDecision('reflected', host, amount);
      allow();
    },
    onReaskYes: async (amount) => {
      await clearWait(host);
      await unlockSite(host, settings.unlockMinutes);
      await recordDecision('unlocked', host, amount);
      allow();
    },
    onReaskNo: async (amount) => {
      await clearWait(host);
      await recordAndToast('resisted', host, amount);
    },
    onPassUse: async (amount) => {
      await addPassUse(host, amount);
      await unlockSite(host, settings.unlockMinutes);
      await recordDecision('essential', host, amount);
      allow();
    },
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
    const money = /(?:[$]|USD\s?)\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?/i;
    let best: number | null = null;
    candidates.forEach((element) => {
      const match = element.textContent?.match(money);
      if (!match) return;
      const whole = match[1] ?? '0';
      const cents = match[2] ? '.' + match[2] : '';
      const value = Number.parseFloat(whole.replace(/,/g, '') + cents);
      if (Number.isFinite(value) && value < 10_000_000) {
        if (best === null || value > best) best = value;
      }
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
    showReaskBanner(host, wait, settings);
  } catch {
    // Fail open: no banner on error.
  }
}

function showReaskBanner(host: string, wait: Wait, settings: GateSettings): void {
  const banner = document.createElement('div');
  banner.id = 'doyoureally-banner';
  banner.style.cssText = 'all: initial;';
  const bannerShadow = banner.attachShadow({ mode: 'closed' });
  bannerShadow.innerHTML = `
    <style>
      .banner {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483647;
        max-width: 320px;
        background: #2e251e;
        border: 1px solid #46392d;
        border-radius: 14px;
        padding: 14px;
        font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
        color: #f4ead9;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
      }
      p { margin: 0 0 10px; font-size: 14px; }
      .row { display: flex; gap: 8px; }
      button {
        flex: 1;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid #46392d;
        background: #241d18;
        color: #f4ead9;
        font: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      .yes { background: #f0a531; border-color: #f0a531; color: #241d18; font-weight: 600; }
    </style>
    <div class="banner">
      <p><strong>The wait is over.</strong> Still want your cart ($${wait.amount.toFixed(2)})?</p>
      <div class="row">
        <button class="yes" data-yes>Yes</button>
        <button data-no>I don't need it</button>
      </div>
    </div>`;
  document.documentElement.appendChild(banner);
  const remove = (): void => banner.remove();
  bannerShadow.querySelector('[data-yes]')?.addEventListener('click', () => {
    void (async () => {
      try {
        await clearWait(host);
        await unlockSite(host, settings.unlockMinutes);
        await recordDecision('unlocked', host, wait.amount);
        remove();
      } catch {
        // Keep the banner if storage fails.
      }
    })();
  });
  bannerShadow.querySelector('[data-no]')?.addEventListener('click', () => {
    void (async () => {
      try {
        await clearWait(host);
        await recordAndToast('resisted', host, wait.amount);
        remove();
      } catch {
        // Keep the banner if storage fails.
      }
    })();
  });
}

// Records the decision, then shows the award. Cosmetic only.
async function recordAndToast(
  kind: DecisionKind,
  host: string,
  amount: number,
): Promise<void> {
  const { award } = await recordDecision(kind, host, amount);
  if (award > 0) {
    showToast(`🦝 +${award} credits — ${copy.money(amount)} kept`);
  }
}

function showToast(text: string): void {
  try {
    const toast = document.createElement('div');
    toast.id = 'doyoureally-toast';
    toast.style.cssText = 'all: initial;';
    const toastShadow = toast.attachShadow({ mode: 'closed' });
    toastShadow.innerHTML = `
      <style>
        .toast {
          position: fixed;
          left: 16px;
          bottom: 16px;
          z-index: 2147483647;
          background: #2e251e;
          border: 1px solid #f0a531;
          border-radius: 12px;
          padding: 12px 16px;
          font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
          color: #f4ead9;
          font-size: 14px;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
          animation: pop-in 180ms ease-out;
        }
        @keyframes pop-in {
          from { transform: translateY(8px); opacity: 0; }
        }
      </style>
      <div class="toast">${text}</div>`;
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 4200);
  } catch {
    // A toast is cosmetic. Never throw here.
  }
}
