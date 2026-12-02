// The gate overlay. It renders inside a closed shadow root, so page
// styles cannot touch it and it cannot leak into the page.

import { copy } from '../../utils/copy';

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
    host.remove();
    host = null;
    shadow = null;
    document.removeEventListener('keydown', onKeydown);
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    ctx?.onDismiss();
    closeGate();
  }
}

function ensureHost(): void {
  if (host) return;
  host = document.createElement('div');
  host.id = 'doyoureally-gate';
  host.style.cssText = 'all: initial;';
  shadow = host.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(host);
  document.addEventListener('keydown', onKeydown);
}

function render(view: GateViewKind): void {
  if (!shadow || !ctx) return;
  kind = view;
  shadow.innerHTML = `
    <style>${STYLE}</style>
    <div class="overlay">
      <div class="card" role="dialog" aria-modal="true" aria-label="${copy.brand}">
        <header>
          <span class="brand">${copy.brand} 🦝</span>
          <button class="x" data-action="dismiss" aria-label="Close">&times;</button>
        </header>
        ${bodyHtml(view)}
      </div>
    </div>`;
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
                 inputmode="decimal" value="${amountText.replace('$', '')}">
        </label>
        <p class="hint" data-hint hidden>${copy.initial.invalidAmount}</p>
        <div class="btns">
          <button class="btn primary" data-decline>${copy.initial.decline}</button>
          <button class="btn" data-still>${copy.initial.stillWant}</button>
          <button class="btn ghost" data-essential>${copy.initial.essential}</button>
        </div>`;
    case 'reflection':
      return `
        <div class="raccoon">🦝</div>
        <h2>${copy.reflection.title}</h2>
        <p class="sub">${copy.reflection.sub}</p>
        <div class="count" data-count></div>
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
          <button class="btn primary" data-decline>${copy.waiting.decline}</button>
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
    root.querySelector(selector)?.addEventListener('click', () => {
      void (async () => {
        try {
          await fn();
        } catch {
          closeGate();
        }
      })();
    });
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
    tick = setInterval(() => {
      const left = seconds * 1000 - (Date.now() - startedAt);
      if (left <= 0) {
        stopTick();
        if (countEl) countEl.textContent = '0';
        if (unlockBtn) unlockBtn.disabled = false;
        return;
      }
      if (countEl) countEl.textContent = String(Math.ceil(left / 1000));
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
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

const STYLE = `
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    display: grid;
    place-items: center;
    background: rgba(18, 14, 11, 0.82);
    font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    color: #f4ead9;
  }
  .card {
    width: min(420px, calc(100vw - 32px));
    background: #2e251e;
    border: 1px solid #46392d;
    border-radius: 16px;
    padding: 20px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
  }
  .brand {
    font-size: 12px;
    letter-spacing: 0.5px;
    color: #bfa78e;
    text-transform: uppercase;
  }
  .x {
    background: none;
    border: none;
    color: #bfa78e;
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
  }
  h2 {
    font-size: 20px;
    margin: 4px 0 8px;
  }
  .sub {
    color: #bfa78e;
    font-size: 14px;
    margin: 0 0 12px;
  }
  .count {
    font-size: 30px;
    font-weight: 700;
    color: #f0a531;
    margin: 8px 0 16px;
    font-variant-numeric: tabular-nums;
  }
  .raccoon {
    font-size: 56px;
    text-align: center;
    margin: 8px 0;
  }
  .btns {
    display: grid;
    gap: 8px;
  }
  .btn {
    width: 100%;
    padding: 11px 12px;
    border-radius: 10px;
    border: 1px solid #46392d;
    background: #241d18;
    color: #f4ead9;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .btn.primary {
    background: #f0a531;
    color: #241d18;
    border-color: #f0a531;
    font-weight: 600;
  }
  .btn.ghost {
    background: transparent;
    color: #bfa78e;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .amount {
    display: grid;
    gap: 6px;
    margin: 4px 0 12px;
    color: #bfa78e;
    font-size: 13px;
  }
  .amount input {
    padding: 10px;
    border-radius: 10px;
    border: 1px solid #46392d;
    background: #241d18;
    color: #f4ead9;
    font-size: 16px;
  }
  .hint {
    color: #e2626b;
    font-size: 12px;
    margin: -6px 0 10px;
  }
`;
