import { browser } from 'wxt/browser';
import { copy } from '../../utils/copy';
import { idleBandit } from '../../utils/play';
import { dayStreak } from '../../utils/economy';
import sceneArt from '../../assets/hollow.svg?raw';
import { DEN_MOTION_KEY, getDecisions, getEconomy } from '../../utils/state';
import './style.css';

// M3 opens the den in a tab. M2 wires the stat tiles to the ledger.
document.getElementById('open-den')?.addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/den.html') }).then(() => window.close());
});

document.getElementById('open-settings')?.addEventListener('click', () => {
  void browser.runtime.openOptionsPage().catch(() => {});
  window.close();
});

// Frame the same drawing as the den. The postcard has no play controls.
const postcard = document.getElementById('postcard-art')!;
postcard.innerHTML = sceneArt;
const drawing = postcard.querySelector('svg')!;
drawing.setAttribute('viewBox', '251 71 308 267');
const idle = idleBandit(drawing.dataset);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let paused = true;
function updateMotion(): void {
  const awake = !paused && !reduced.matches && !document.hidden;
  postcard.toggleAttribute('data-awake', awake);
  idle(awake);
}
reduced.addEventListener('change', updateMotion);
document.addEventListener('visibilitychange', updateMotion);
void browser.storage.local.get(DEN_MOTION_KEY).then(state => {
  paused = state[DEN_MOTION_KEY] === true;
  updateMotion();
}).catch(() => {});
browser.storage.onChanged.addListener((changes, area) => {
  if (area==='local' && DEN_MOTION_KEY in changes) {
    paused = changes[DEN_MOTION_KEY]?.newValue === true;
    updateMotion();
  }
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
    if (economy.credits >= 10) set('popup-hint', copy.den.balanceHint);
  } catch {
    // Fail open: the tiles keep their placeholder values.
  }
}
