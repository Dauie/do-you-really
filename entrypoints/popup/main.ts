import { browser } from 'wxt/browser';
import { initCarts } from '../../utils/cart-list';
import { dayStreak } from '../../utils/economy';
import { getDecisions, getEconomy } from '../../utils/state';
import { applyAppearance, watchAppearance } from '../../utils/settings';
import { showSupport } from '../../utils/support';
import { formatKept, localizePage } from '../../utils/i18n';

localizePage();
showSupport(document.getElementById('support')!, true);
void watchAppearance(mode => applyAppearance(document.documentElement, mode)).then(() => {
  document.body.inert = false;
});

function openPage(path: '/den.html' | '/options.html'): void {
  void browser.tabs.create({ url: browser.runtime.getURL(path) }).then(() => window.close());
}

document.getElementById('open-den')?.addEventListener('click', () => openPage('/den.html'));
document.getElementById('open-settings')?.addEventListener('click', () => openPage('/options.html'));

void renderStats();

void initCarts(document.getElementById('ice-list')!, document.getElementById('ice-notice')!,
  document.getElementById('carts-toggle')!, document.getElementById('cart-count')!);

async function renderStats(): Promise<void> {
  try {
    const [economy, decisions] = await Promise.all([getEconomy(), getDecisions()]);
    const set = (id: string, value: string): void => {
      const tile = document.getElementById(id);
      if (tile) tile.textContent = value;
    };
    set('stat-kept', formatKept(economy.moneyKept, economy.moneyKeptCAD));
    set('stat-resisted', String(economy.resistedCount));
    set('stat-streak', String(dayStreak(decisions, Date.now())));
    set('stat-credits', String(economy.credits));
  } catch {
    // Fail open: the tiles keep their placeholder values.
  }
}
