import { browser } from 'wxt/browser';
import { copy } from './copy';
import { uiLocale } from './i18n';
import { node, revealFocus } from './dom';
import { cartReturnUrl, formatWaitLeft, type Wait } from './gate';
import { getWaits, WAITS_KEY } from './state';

const dates = new Intl.DateTimeFormat(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const ui = copy.carts;

export function initCarts(list: HTMLElement, notice: HTMLElement, fallback: HTMLElement, count?: HTMLElement): Promise<void> {
  let statuses: { element: HTMLElement; endsAt: number }[] = [];
  let timer: number | undefined;
  let request = 0;
  let loaded = false;

  function updateCountdowns(): void {
    const now = Date.now();
    let waiting = 0;
    for (const { element, endsAt } of statuses) {
      const left = endsAt - now;
      const label = left > 0 ? ui.remaining(formatWaitLeft(left)) : ui.ready;
      if (element.textContent !== label) element.textContent = label;
      element.classList.toggle('ready', left <= 0);
      if (left > 0) waiting++;
    }
    if (count && loaded) {
      const summary = ui.popupSummary(waiting, statuses.length - waiting);
      if (count.textContent !== summary) count.textContent = summary;
    }
    if (!waiting || document.hidden) {
      window.clearInterval(timer);
      timer = undefined;
    } else {
      timer ??= window.setInterval(updateCountdowns, 1000);
    }
  }

  function row(wait: Wait): HTMLElement {
    const status = node('p', { class: 'ice-status' });
    statuses.push({ element: status, endsAt: wait.endsAt });
    const url = cartReturnUrl(wait);
    const label = url?.pathname === '/' ? ui.openStore : ui.returnToCart;
    const action = url
      ? node('a', { class: count ? 'ice-action' : 'btn', href: url.href, target: '_blank', rel: 'noopener noreferrer',
        'aria-label': `${label}: ${wait.host}` }, label)
      : node('p', { class: 'help' }, ui.linkUnavailable);
    const heading = node('h3', {}, wait.host);
    const amount = copy.money(wait.amount, wait.currency);
    const cart = node('li', { class: 'ice-cart', 'data-host': wait.host });
    if (count) {
      cart.append(node('div', { class: 'ice-summary' }, heading,
        node('div', { class: 'ice-meta' }, node('dl', {}, detail(ui.savedTotalCompact, amount)), status)), action);
    } else {
      cart.append(node('div', { class: 'ice-heading' }, heading, status),
        node('dl', { class: 'ice-details' }, detail(ui.savedTotal, amount),
          detail(ui.pauseStarted, time(wait.startedAt)), detail(ui.pauseEnds, time(wait.endsAt))), action);
    }
    return cart;
  }

  async function refresh(): Promise<void> {
    const current = ++request;
    let waits: Wait[];
    try {
      waits = Object.values(await getWaits()).sort((a, b) => a.endsAt - b.endsAt);
    } catch {
      if (current === request) {
        loaded = false;
        statuses = [];
        list.replaceChildren();
        updateCountdowns();
        notice.classList.remove('empty-state');
        notice.textContent = ui.readError;
        if (count) count.textContent = ui.unavailable;
      }
      return;
    }
    if (current !== request) return;

    const focused = document.activeElement?.closest<HTMLElement>('.ice-cart')?.dataset.host;
    loaded = true;
    statuses = [];
    list.replaceChildren(...waits.map(row));
    notice.classList.toggle('empty-state', waits.length === 0);
    notice.textContent = waits.length ? '' : ui.empty;
    updateCountdowns();

    if (focused) {
      const link = [...list.querySelectorAll<HTMLAnchorElement>('.ice-cart a')]
        .find(link => link.closest<HTMLElement>('.ice-cart')?.dataset.host === focused);
      if (link) revealFocus(link, link, 'nearest');
      else revealFocus(fallback);
    }
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && WAITS_KEY in changes) void refresh();
  });
  document.addEventListener('visibilitychange', updateCountdowns);
  return refresh();
}

function detail(label: string, value: string | HTMLElement): HTMLElement {
  return node('div', {}, node('dt', {}, label), node('dd', {}, value));
}

function time(timestamp: number): HTMLTimeElement | string {
  const date = new Date(timestamp);
  return Number.isFinite(date.valueOf())
    ? node('time', { datetime: date.toISOString() }, dates.format(date))
    : '—';
}
