// The gate overlay. It renders inside a closed shadow root, so page
// styles cannot touch it and it cannot leak into the page.

import { copy } from '../../utils/copy';
import { msg, uiLocale } from '../../utils/i18n';
import { bundledSvg, node } from '../../utils/dom';
import { formatWaitLeft, sameReceipt, type CartMoney, type Currency } from '../../utils/gate';
import { applyAppearance, type Appearance } from '../../utils/settings';
import paper from '../../assets/paper.css?inline';
import mark from '../../assets/icon.svg?raw';

export type GateViewKind =
  | 'initial'
  | 'reflection'
  | 'waiting'
  | 'reask'
  | 'saveFailed'
  | 'pass';

export type StillWantResult =
  | { kind: 'reflect'; seconds: number }
  | { kind: 'wait'; endsAt: number }
  | { kind: 'saveFailed' };

export interface GateContext {
  amountGuess: number | null;
  currency: Currency | null;
  displayCode?: string;
  pauseMs: (amount: number) => number;
  waitEndsAt?: number;
  waitAmount?: number;
  waitCurrency?: Currency;
  readReceipt: () => CartMoney | null;
  onContinueUnsaved: (receipt: CartMoney | null, stillActive: () => boolean) => Promise<boolean>;
  passesLeft: number;
  reflectionSeconds: number;
  onDecline: (amount: number) => Promise<void>;
  onStillWant: (amount: number) => Promise<StillWantResult>;
  onReflectionUnlock: (amount: number) => Promise<void>;
  onReaskYes: (amount: number, stillActive: () => boolean) => Promise<void>;
  onReaskNo: (amount: number) => Promise<void>;
  onPassUse: (amount: number) => Promise<void>;
  onDismiss: () => void;
}

let host: HTMLDivElement | null = null;
let shadow: ShadowRoot | null = null;
let ctx: GateContext | null = null;
let kind: GateViewKind | null = null;
let amount: number | null = null;
let observed: CartMoney | null = null;
let busy = false;
let tick: ReturnType<typeof setInterval> | null = null;
let appearance: Appearance = 'system';

export function setGateAppearance(mode: Appearance): void {
  appearance = mode;
  const dialog = shadow?.querySelector('dialog');
  if (dialog) applyAppearance(dialog, mode);
}

export function gateIsOpen(): boolean {
  return kind !== null;
}

export function openGate(view: GateViewKind, context: GateContext): void {
  ctx = context;
  amount = context.waitAmount ?? context.amountGuess;
  observed = { amount, currency: context.currency, displayCode: context.displayCode };
  ensureHost();
  render(view);
}

export function closeGate(): void {
  stopTick();
  kind = null;
  ctx = null;
  amount = null;
  observed = null;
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
  host.lang = uiLocale();
  host.style.cssText = 'all: initial;';
  shadow = host.attachShadow({ mode: 'closed' });
  document.documentElement.appendChild(host);
}

function showReceipt(receipt: CartMoney | null): void {
  observed = receipt;
  amount = receipt?.amount ?? null;
  ctx!.currency = receipt?.currency ?? null;
  ctx!.displayCode = receipt?.displayCode;
}

function render(view: GateViewKind): void {
  if (!shadow || !ctx) return;
  kind = view;
  if (view === 'reask') showReceipt(ctx.readReceipt());
  shadow.querySelector('dialog')?.close();
  const title = node('h2', { id: 'gate-title', tabindex: '-1' }, view === 'saveFailed' ? msg('gate_saveFailed') : copy[view].title);
  const dialog = node('dialog', { class: 'card', 'aria-labelledby': title.id },
    node('header', { class: 'mast' }, node('span', { class: 'brand' }, copy.brand, bundledSvg(mark)),
      node('button', { type: 'button', class: 'icon-button x', 'data-action': 'dismiss', 'aria-label': msg('gate_close') }, '×')),
    node('div', { class: 'gate-body' }, title, ...body(view)));
  applyAppearance(dialog, appearance);
  shadow.replaceChildren(node('style', {}, paper, STYLE), dialog);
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

function body(view: GateViewKind): HTMLElement[] {
  const amountText = amount === null || !ctx?.currency ? '' : copy.money(amount, ctx.currency);
  const sub = (text: string) => node('p', { class: 'sub' }, text);
  const count = () => node('div', { class: 'count', 'data-count': '' });
  const buttons = (...items: HTMLButtonElement[]) => node('div', { class: 'btns' }, ...items);
  const button = (label: string, data: string, style = '', disabled = false) =>
    node('button', { type: 'button', class: `btn ${style}`, [data]: '', ...(disabled ? { disabled: '' } : {}) }, label);
  const dismiss = (label: string, style: string) =>
    node('button', { type: 'button', class: `btn ${style}`, 'data-action': 'dismiss' }, label);
  switch (view) {
    case 'initial':
    case 'reask': {
      const currency = node('select', { id: 'gate-currency', required: '', 'aria-describedby': 'gate-help gate-amount-hint' },
        node('option', { value: '' }, msg('gate_choose')), node('option', { value: 'USD' }, 'USD'), node('option', { value: 'CAD' }, 'CAD'),
        node('option', { value: 'other' }, msg('gate_other')));
      currency.value = ctx!.currency ?? '';
      const changed = view === 'reask' && (amount !== ctx!.waitAmount || ctx!.currency !== ctx!.waitCurrency || ctx!.currency === 'other');
      return [
        ...(changed ? [sub(`${copy.carts.savedTotal}: ${copy.money(ctx!.waitAmount!, ctx!.waitCurrency)}`)] : []),
        node('details', { class: 'receipt', ...(amount == null || !ctx!.currency ? { open: '' } : {}) },
          node('summary', { title: msg('gate_editTotal') }, node('span', {}, copy.initial.amountLabel),
            node('strong', { 'data-total': '' }), node('i', { 'aria-hidden': 'true' })),
          node('p', { class: 'detail-help', id: 'gate-help' }),
          node('label', { class: 'amount' }, node('span', {}, msg('gate_amount')),
          node('input', { id: 'gate-amount', type: 'number', min: '0', step: ctx!.currency === 'USD' || ctx!.currency === 'CAD' ? '0.01' : 'any',
            inputmode: 'decimal', 'aria-describedby': 'gate-help gate-amount-hint', value: amount == null ? '' : ctx!.currency === 'USD' || ctx!.currency === 'CAD' ? amount.toFixed(2) : String(amount) })),
        node('label', { class: 'amount' }, node('span', {}, msg('gate_currency')), currency)),
        node('p', { class: 'detail-help', 'data-untracked': '', hidden: '' }, msg('gate_untracked')),
        node('p', { class: 'hint', id: 'gate-amount-hint', 'data-hint': '', role: 'alert', hidden: '' }, copy.initial.invalidAmount),
        view === 'reask' ? buttons(button(copy.reask.yes, 'data-reask-yes', 'primary'), button(copy.reask.no, 'data-reask-no')) :
        buttons(button(copy.initial.decline, 'data-decline', 'primary'),
          button(copy.initial.stillWant(), 'data-still'),
          button(copy.pass.option(ctx!.passesLeft), 'data-essential', 'ghost', ctx!.passesLeft === 0)),
      ];
    }
    case 'reflection':
      return [count(), node('div', { class: 'track', 'aria-hidden': 'true' }, node('span')),
        buttons(button(copy.reflection.unlock, 'data-unlock', 'primary', true), dismiss(msg('gate_notNow'), 'ghost'))];
    case 'waiting':
      return [sub(copy.waiting.sub + (amountText ? ' ' + msg('gate_cart', amountText) : '')), count(),
        buttons(dismiss(copy.waiting.leave, 'primary'), button(copy.waiting.decline, 'data-decline'))];
    case 'saveFailed':
      return [sub(msg('gate_unsavedHelp')), ...(amountText ? [sub(amountText)] : []),
        buttons(button(msg('gate_retry'), 'data-retry', 'primary'), button(msg('gate_continueOnce'), 'data-once')),
        node('p', { class: 'hint', role: 'alert', 'data-verify-error': '', hidden: '' }, msg('gate_verifyFailed'))];
    case 'pass':
      return [sub(copy.pass.balance(ctx!.passesLeft)),
        buttons(button(copy.pass.use, 'data-pass', 'primary'), button(copy.pass.back, 'data-back', 'ghost'))];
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

  const current = ctx!;
  const stillActive = () => ctx === current && kind === view;
  const unchanged = () => {
    const receipt = current.readReceipt();
    if (sameReceipt(observed, receipt)) return true;
    showReceipt(receipt);
    render(view === 'reask' ? 'reask' : 'initial');
    return false;
  };
  const startWait = async (value: number) => {
    const result = await current.onStillWant(value);
    if (!stillActive()) return;
    if (result.kind === 'wait') {
      current.waitEndsAt = result.endsAt;
      current.waitAmount = value;
      current.waitCurrency = current.currency!;
      render('waiting');
    } else render(result.kind === 'reflect' ? 'reflection' : 'saveFailed');
  };
  if (view === 'saveFailed') {
    on('[data-retry]', async () => { if (unchanged() && amount !== null) await startWait(amount); });
    on('[data-once]', async () => {
      if (!unchanged()) return;
      const done = await current.onContinueUnsaved(observed, stillActive);
      if (!stillActive()) return;
      if (done) closeGate();
      else root.querySelector<HTMLElement>('[data-verify-error]')!.hidden = false;
    });
  }
  if (view === 'initial' || view === 'reask') {
    on('[data-decline]', async () => {
      const value = readAmount();
      if (value == null) return;
      await ctx!.onDecline(value);
      closeGate();
    });
    on('[data-still]', async () => {
      const value = readAmount();
      if (value == null) return;
      await startWait(value);
    });
    const input = root.querySelector<HTMLInputElement>('#gate-amount')!;
    const wait = root.querySelector('[data-still]');
    const currency = root.querySelector<HTMLSelectElement>('#gate-currency')!;
    const updateWait = (): void => {
      const value = input.valueAsNumber;
      const valid = Number.isFinite(value) && value >= 0 && input.validity.valid;
      const unit = currency.value;
      const total = root.querySelector<HTMLElement>('[data-total]')!;
      const number = new Intl.NumberFormat(uiLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 20 });
      total.textContent = !valid ? msg('gate_addTotal') : unit === 'other' && ctx?.displayCode
        ? new Intl.NumberFormat(uiLocale(), { style: 'currency', currency: ctx.displayCode, currencyDisplay: 'code', maximumFractionDigits: 20 }).format(value)
        : unit ? copy.money(value, unit as Currency) : number.format(value);
      const help = root.querySelector<HTMLElement>('#gate-help')!;
      help.textContent = !valid && !unit ? msg('gate_missingBoth') : !valid ? copy.initial.invalidAmount : !unit ? msg('gate_missing') : '';
      help.hidden = !help.textContent;
      root.querySelector<HTMLElement>('[data-untracked]')!.hidden = unit !== 'other';
      if (wait) wait.textContent = valid
        ? copy.initial.stillWant(formatWaitLeft(ctx!.pauseMs(value))) : copy.initial.stillWant();
      root.querySelector<HTMLElement>('[data-hint]')!.hidden = true;
      input.removeAttribute('aria-invalid');
    };
    currency.addEventListener('change', () => {
      ctx!.displayCode = undefined;
      input.step = currency.value === 'USD' || currency.value === 'CAD' ? '0.01' : 'any';
      currency.removeAttribute('aria-invalid');
      updateWait();
    });
    input.addEventListener('input', updateWait);
    updateWait();
    on('[data-essential]', () => {
      const value = readAmount();
      if (value == null) return;
      render('pass');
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
      if (!unchanged()) return;
      const value = readAmount();
      if (value === null) return;
      await current.onReaskYes(value, stillActive);
      closeGate();
    });
    on('[data-reask-no]', async () => {
      if (!unchanged()) return;
      const value = readAmount();
      if (value === null) return;
      await current.onReaskNo(value);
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
    const hint = shadow!.querySelector<HTMLElement>('[data-hint]')!;
    if (!Number.isFinite(value) || value < 0 || !input.validity.valid) {
      hint.textContent = copy.initial.invalidAmount;
      hint.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      shadow!.querySelector('details')!.open = true;
      input.focus();
      return null;
    }
    const field = shadow!.querySelector<HTMLSelectElement>('#gate-currency')!;
    if (field.value !== 'USD' && field.value !== 'CAD' && field.value !== 'other') {
      hint.textContent = msg('gate_missing');
      hint.hidden = false;
      field.setAttribute('aria-invalid', 'true');
      shadow!.querySelector('details')!.open = true;
      field.focus();
      return null;
    }
    ctx!.currency = field.value;
    amount = value;
  }
  return amount;
}

function startTick(view: GateViewKind): void {
  stopTick();
  if (view === 'waiting') {
    const countEl = shadow?.querySelector('[data-count]');
    if (countEl && ctx?.waitEndsAt) countEl.textContent = formatWaitLeft(ctx.waitEndsAt - Date.now());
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
      if (countEl) countEl.textContent = formatWaitLeft(left);
    }, 250);
  } else if (view === 'reflection') {
    const startedAt = Date.now();
    const seconds = ctx?.reflectionSeconds ?? 10;
    const countEl = shadow?.querySelector('[data-count]');
    const unlockBtn = shadow?.querySelector('[data-unlock]') as HTMLButtonElement | null;
    if (countEl) countEl.textContent = formatWaitLeft(seconds * 1000);
    const progress = shadow?.querySelector<HTMLElement>('.track span');
    tick = setInterval(() => {
      const left = seconds * 1000 - (Date.now() - startedAt);
      if (progress) progress.style.transform = `scaleX(${1 - Math.max(0, left) / (seconds * 1000)})`;
      if (left <= 0) {
        stopTick();
        if (countEl) countEl.textContent = copy.carts.ready;
        if (unlockBtn) unlockBtn.disabled = false;
        return;
      }
      if (countEl) countEl.textContent = formatWaitLeft(left);
    }, 250);
  }
}

function stopTick(): void {
  if (tick) {
    clearInterval(tick);
    tick = null;
  }
}

const STYLE = `
  .card { --gate-inset: clamp(14px, 4.5vw, 22px); width: min(410px, calc(100vw - 28px)); max-height: calc(100dvh - 24px); overflow: auto; padding: 0; margin: auto; border-radius: 16px; border: 1px solid var(--line); background: var(--paper); color: var(--ink); box-shadow: 0 18px 70px #2e211c40; font: 15px/1.5 var(--sans); text-align: start }
  .card::backdrop { background: var(--scrim) }
  .x { font: 23px/1 var(--sans) }
  .card .mast { padding-inline: var(--gate-inset) }
  .gate-body { padding: 16px var(--gate-inset) 18px }
  h2 { font-size: clamp(26px, 6vw, 34px); margin: 0 0 14px; outline: 0 }
  .card h2:focus { outline: none }
  .sub { color: var(--muted); margin: 0 0 12px }
  .count { font: 700 24px var(--sans); color: var(--badge-ink); background: var(--pale); border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; font-variant-numeric: tabular-nums }
  .btns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px }
  .btn.ghost { grid-column: 1 / -1; justify-self: center; background: transparent; border-color: transparent; color: var(--accent) }
  .btn.ghost:disabled { color: var(--muted) }
  .receipt { margin-bottom: 16px; border-block: 1px solid var(--line) }
  .receipt summary { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, auto) 14px; align-items: center; gap: 10px; min-height: 52px; padding: 6px 4px; list-style: none; border-radius: 4px; font: 650 14px var(--sans) }
  .receipt summary::-webkit-details-marker { display: none }
  .receipt summary:hover { background: var(--pale) }
  .receipt summary:focus-visible { outline-offset: -3px }
  .receipt summary strong { text-align: end; overflow-wrap: anywhere; font-size: 19px; font-variant-numeric: tabular-nums }
  .receipt summary i { width: 9px; height: 9px; border: solid var(--accent); border-width: 0 2px 2px 0; transform: rotate(-45deg) }
  .receipt[open] summary i { transform: rotate(45deg) }
  .detail-help { margin: 0 0 12px; color: var(--muted); font-size: 14px }
  .amount { display: grid; gap: 5px; margin-bottom: 12px; font: 650 13px var(--sans) }
  .amount :is(input, select) { width: 100%; min-height: 44px; font: 650 18px var(--sans); border: 1px solid var(--control); background: var(--sheet); color: var(--ink); border-radius: 8px; padding: 8px 10px }
  .hint { color: var(--accent); margin-bottom: 12px }
  .track { height: 4px; margin: -6px 0 12px; background: var(--pale); border-radius: 2px; overflow: hidden }
  .track span { display: block; height: 100%; background: var(--action); transform-origin: left; transform: scaleX(0) }
  @media (max-width: 320px) { .btns { grid-template-columns: 1fr } }
  @media (prefers-reduced-motion: no-preference) {
    .card { animation: open-note .16s ease-out }
    .track span { transition: transform .25s linear }
    @keyframes open-note { from { opacity: .5; transform: translateY(5px) } }
  }
  @media (prefers-reduced-motion: reduce) { .track { display: none } }
`;
