import { browser } from 'wxt/browser';
import { copy } from '../../utils/copy';
import { dayStreak } from '../../utils/economy';
import { getDecisions, getEconomy } from '../../utils/state';
import './style.css';

// M3 opens the den in a tab. M2 wires the stat tiles to the ledger.
document.getElementById('open-den')?.addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/den.html') });
  window.close();
});

document.getElementById('open-settings')?.addEventListener('click', () => {
  void browser.runtime.openOptionsPage().catch(() => {});
  window.close();
});

void renderStats();

async function renderStats(): Promise<void> {
  try {
    const [economy, decisions] = await Promise.all([getEconomy(), getDecisions()]);
    const set = (id: string, value: string): void => {
      const tile = document.getElementById(id);
      if (tile) tile.textContent = value;
    };
    set('stat-kept', copy.money(economy.moneyKept));
    set('stat-resisted', String(economy.resistedCount));
    set('stat-streak', String(dayStreak(decisions, Date.now())));
    set('stat-credits', String(economy.credits));
  } catch {
    // Fail open: the tiles keep their placeholder values.
  }
}
