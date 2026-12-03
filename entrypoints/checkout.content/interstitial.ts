// The gate overlay. It renders inside a closed shadow root, so page
// styles cannot touch it and it cannot leak into the page.

import { copy } from '../../utils/copy';
import paper from '../../assets/paper.css?inline';
import mark from '../../assets/icon.svg?raw';

export type GateViewKind =
  | 'initial'
  | 'reflection'
  | 'waiting'
  | 'reask'
  | 'pass'
  | 'noPass';

export type StillWantResult =
  | { kind: 'reflect'; seconds: number }
  | { kind: 'wait'; endsAt: number };

export interface GateContext {
  amountGuess: number | null;
  pauseMs: (amount: number) => number;
  waitEndsAt?: number;
  waitAmount?: number;
  passesLeft: number;
  reflectionSeconds: number;
  onDecline: (amount: number) => Promise<void>;
  onStillWant: (amount: number) => Promise<StillWantResult>;
  onReflectionUnlock: (amount: number) => Promise<void>;
  onReaskYes: (amount: number) => Promise<void>;
  onReaskNo: (amount: number) => Promise<void>;
  onPassUse: (amount: number) => Promise<void>;
  onDismiss: () => void;
}

let host: HTMLDivElement | null = null;
let shadow: ShadowRoot | null = null;
let ctx: GateContext | null = null;
let kind: GateViewKind | null = null;
let amount: number | null = null;
let busy = false;
let tick: ReturnType<typeof setInterval> | null = null;

export function gateIsOpen(): boolean {
  return kind !== null;
}

export function openGate(view: GateViewKind, context: GateContext): void {
  ctx = context;
  amount = context.waitAmount ?? context.amountGuess;
  ensureHost();
  render(view);
}

export function closeGate(): void {
  stopTick();
  kind = null;
  ctx = null;
  amount = null;
  if (host) {
    shadow?.querySelector('dialog')?.close();
    host.remove();
    host = null;
    shadow = null;
  }
}

function ensureHost(): void {
  if (host) return;
  host = document.createElement('div');
  host.id = 'doyoureally-gate';
  host.style.cssText = 'all: initial;';
  shadow = host.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(host);
}

function render(view: GateViewKind): void {
  if (!shadow || !ctx) return;
  kind = view;
  shadow.querySelector('dialog')?.close();
  shadow.innerHTML = `
    <style>${paper}\n${STYLE}</style>
    <dialog class="card" aria-labelledby="gate-title">
      <header>
        <span class="brand">${mark} ${copy.brand}</span>
        <button class="x" data-action="dismiss" aria-label="Close">×</button>
      </header>
      <p class="kicker">Checkout pause</p>
      ${bodyHtml(view)}
    </dialog>`;
  const title = shadow.querySelector('h2')!;
  title.id = 'gate-title';
  title.tabIndex = -1;
  const dialog = shadow.querySelector('dialog')!;
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (busy) return;
    ctx?.onDismiss();
    closeGate();
  });
  dialog.showModal();
  title.focus();
  wire(view);
  startTick(view);
}

function bodyHtml(view: GateViewKind): string {
  const amountText = amount != null ? copy.money(amount) : '';
  switch (view) {
    case 'initial':
      return `
        <h2>${copy.initial.title}</h2>
        <label class="amount"><span>${copy.initial.amountLabel}</span>
          <input id="gate-amount" type="number" min="0" step="0.01"
                 inputmode="decimal" aria-describedby="pause-preview" value="${amountText.replace('$', '')}">
        </label>
        <p class="sub preview" id="pause-preview"></p>
        <p class="hint" data-hint role="alert" hidden>${copy.initial.invalidAmount}</p>
        <div class="btns">
          <button class="btn primary" data-decline>${copy.initial.decline}</button>
          <button class="btn" data-still>${copy.initial.stillWant}</button>
          <button class="btn ghost" data-essential>${copy.initial.essential}</button>
        </div>`;
    case 'reflection':
      return `
        <h2>${copy.reflection.title}</h2>
        <p class="sub">${copy.reflection.sub}</p>
        <div class="count" data-count></div>
        <div class="track" aria-hidden="true"><span></span></div>
        <div class="btns">
          <button class="btn primary" data-unlock disabled>${copy.reflection.unlock}</button>
          <button class="btn ghost" data-action="dismiss">Not now</button>
        </div>`;
    case 'waiting':
      return `
        <h2>${copy.waiting.title}</h2>
        <p class="sub">${copy.waiting.sub} ${amountText ? 'Cart: ' + amountText : ''}</p>
        <div class="count" data-count></div>
        <div class="btns">
          <button class="btn primary" data-action="dismiss">Leave cart on ice</button>
          <button class="btn" data-decline>${copy.waiting.decline}</button>
        </div>`;
    case 'reask':
      return `
        <h2>${copy.reask.title}</h2>
        <p class="sub">${copy.reask.sub} ${amountText ? copy.reask.cart + ': ' + amountText : ''}</p>
        <div class="btns">
          <button class="btn primary" data-reask-yes>${copy.reask.yes}</button>
          <button class="btn" data-reask-no>${copy.reask.no}</button>
        </div>`;
    case 'pass':
      return `
        <h2>${copy.pass.title}</h2>
        <p class="sub">${ctx!.passesLeft} ${ctx!.passesLeft === 1 ? 'pass' : 'passes'} left this week.</p>
        <div class="btns">
          <button class="btn primary" data-pass>${copy.pass.use}</button>
          <button class="btn ghost" data-back>${copy.pass.back}</button>
        </div>`;
    case 'noPass':
      return `
        <h2>${copy.noPass.title}</h2>
        <p class="sub">${copy.noPass.sub}</p>
        <div class="btns">
          <button class="btn primary" data-still>${copy.noPass.wait}</button>
          <button class="btn" data-decline>${copy.noPass.decline}</button>
        </div>`;
  }
}

// Every button handler is wrapped. On an error the overlay closes, so the
// gate can never trap a user on a broken page.
function wire(view: GateViewKind): void {
  const root = shadow!;
  const on = (selector: string, fn: () => Promise<void> | void): void => {
    root.querySelectorAll(selector).forEach(button => button.addEventListener('click', () => {
      void (async () => {
        if (busy) return;
        busy = true;
        try {
          await fn();
        } catch {
          closeGate();
        } finally {
          busy = false;
        }
      })();
    }));
  };

  on('[data-action="dismiss"]', () => {
    ctx?.onDismiss();
    closeGate();
  });

  if (view === 'initial' || view === 'noPass') {
    on('[data-decline]', async () => {
      const value = readAmount();
      if (value == null) return;
      await ctx!.onDecline(value);
      closeGate();
    });
    on('[data-still]', async () => {
      const value = readAmount();
      if (value == null) return;
      const result = await ctx!.onStillWant(value);
      if (result.kind === 'reflect') {
        render('reflection');
      } else {
        ctx!.waitEndsAt = result.endsAt;
        ctx!.waitAmount = value;
        render('waiting');
      }
    });
  }
  if (view === 'initial') {
    const input = root.querySelector<HTMLInputElement>('#gate-amount')!;
    const preview = root.querySelector('#pause-preview')!;
    const updatePreview = (): void => {
      const value = input.valueAsNumber;
      preview.textContent = Number.isFinite(value) && value >= 0
        ? copy.initial.preview(formatLeft(ctx!.pauseMs(value))) : copy.initial.noAmount;
      root.querySelector<HTMLElement>('[data-hint]')!.hidden = true;
      input.removeAttribute('aria-invalid');
    };
    input.addEventListener('input', updatePreview);
    updatePreview();
    on('[data-essential]', () => {
      const value = readAmount();
      if (value == null) return;
      render(ctx!.passesLeft > 0 ? 'pass' : 'noPass');
    });
  }
  if (view === 'reflection') {
    on('[data-unlock]', async () => {
      const value = amount ?? 0;
      await ctx!.onReflectionUnlock(value);
      closeGate();
    });
  }
  if (view === 'waiting') {
    on('[data-decline]', async () => {
      const value = amount ?? ctx?.waitAmount ?? 0;
      await ctx!.onDecline(value);
      closeGate();
    });
  }
  if (view === 'reask') {
    on('[data-reask-yes]', async () => {
      const value = amount ?? 0;
      await ctx!.onReaskYes(value);
      closeGate();
    });
    on('[data-reask-no]', async () => {
      const value = amount ?? 0;
      await ctx!.onReaskNo(value);
      closeGate();
    });
  }
  if (view === 'pass') {
    on('[data-pass]', async () => {
      const value = amount ?? 0;
      await ctx!.onPassUse(value);
      closeGate();
    });
    on('[data-back]', () => render('initial'));
  }
}

function readAmount(): number | null {
  const input = shadow?.querySelector('#gate-amount') as HTMLInputElement | null;
  if (input) {
    const value = Number.parseFloat(input.value);
    if (!Number.isFinite(value) || value < 0) {
      const hint = shadow?.querySelector('[data-hint]') as HTMLElement | null;
      if (hint) hint.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return null;
    }
    amount = value;
  }
  return amount;
}

function startTick(view: GateViewKind): void {
  stopTick();
  if (view === 'waiting') {
    const countEl = shadow?.querySelector('[data-count]');
    if (countEl && ctx?.waitEndsAt) countEl.textContent = formatLeft(ctx.waitEndsAt - Date.now());
    tick = setInterval(() => {
      if (!ctx?.waitEndsAt) {
        stopTick();
        return;
      }
      const left = ctx.waitEndsAt - Date.now();
      if (left <= 0) {
        stopTick();
        render('reask');
        return;
      }
      if (countEl) countEl.textContent = formatLeft(left);
    }, 250);
  } else if (view === 'reflection') {
    const startedAt = Date.now();
    const seconds = ctx?.reflectionSeconds ?? 10;
    const countEl = shadow?.querySelector('[data-count]');
    const unlockBtn = shadow?.querySelector('[data-unlock]') as HTMLButtonElement | null;
    if (countEl) countEl.textContent = formatLeft(seconds * 1000);
    const progress = shadow?.querySelector<HTMLElement>('.track span');
    tick = setInterval(() => {
      const left = seconds * 1000 - (Date.now() - startedAt);
      if (progress) progress.style.transform = `scaleX(${1 - Math.max(0, left) / (seconds * 1000)})`;
      if (left <= 0) {
        stopTick();
        if (countEl) countEl.textContent = 'Ready to decide';
        if (unlockBtn) unlockBtn.disabled = false;
        return;
      }
      if (countEl) countEl.textContent = formatLeft(left);
    }, 250);
  }
}

function stopTick(): void {
  if (tick) {
    clearInterval(tick);
    tick = null;
  }
}

function formatLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

const STYLE = `
  .card { width: min(410px, calc(100vw - 28px)); max-height: calc(100dvh - 24px); overflow: auto; padding: 21px 24px 24px; margin: auto; border-radius: 16px; border: 1px solid #a9b59e; background: var(--sheet); color: var(--ink); box-shadow: 0 18px 70px #182d2540; font: 15px/1.5 var(--sans); text-align: start }
  .card::backdrop { background: #142c26ac }
  header { display: flex; align-items: center; justify-content: space-between; padding-bottom: 13px; border-bottom: 1px solid var(--line); margin-bottom: 21px }
  .brand svg { width: 32px; height: 32px }
  .x { border: 1px solid var(--line); background: var(--paper); width: 34px; height: 34px; border-radius: 50%; font: 22px/1 var(--sans) }
  h2 { font-size: 36px; margin: 6px 0 16px; outline: 0 }
  .card h2:focus { outline: none }
  .sub { color: var(--muted); margin: 8px 0 15px }
  .preview { min-height: 40px; font-size: 14px }
  .count { font: 600 23px var(--serif); color: var(--pine); background: var(--pale); border-radius: 8px; padding: 12px 15px; margin-bottom: 16px; font-variant-numeric: tabular-nums }
  .btns { display: grid; gap: 8px }
  .btn.ghost { background: transparent; border-color: transparent; text-decoration: underline; text-underline-offset: 3px }
  .amount { display: grid; gap: 5px; font: 600 14px var(--sans) }
  .amount input { width: 100%; font: 600 20px var(--sans); border: 1px solid #869a88; background: white; color: var(--ink); border-radius: 8px; padding: 10px 12px }
  .hint { color: var(--clay); margin-bottom: 12px }
  .track { height: 4px; margin: -8px 0 16px; background: var(--pale); border-radius: 2px; overflow: hidden }
  .track span { display: block; height: 100%; background: var(--pine); transform-origin: left; transform: scaleX(0) }
  @media (prefers-reduced-motion: no-preference) {
    .card { animation: open-note .16s ease-out }
    .track span { transition: transform .25s linear }
    @keyframes open-note { from { opacity: .5; transform: translateY(5px) } }
  }
  @media (prefers-reduced-motion: reduce) { .track { display: none } }
`;
