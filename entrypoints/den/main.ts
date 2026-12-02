// Bandit's den: pet screen, shop, and the one den. See PLAN.md, M3.
// All user-facing strings live in utils/copy.ts.

import { copy } from '../../utils/copy';
import {
  CATALOG,
  CATEGORY_ORDER,
  DEFAULT_THEME,
  earnedBadges,
  trophiesFor,
  type ShopItem,
} from '../../utils/shop';
import { buyItem, getDen, getEconomy, setTheme, type DenState, type Economy } from '../../utils/state';
import './style.css';

// Reduced motion: stop idle sway, bounces, and weather particles.
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
document.body.dataset.motion = REDUCED ? 'off' : 'on';

let petTimer: ReturnType<typeof setTimeout> | null = null;
let bubbleTimer: ReturnType<typeof setTimeout> | null = null;

window.addEventListener('DOMContentLoaded', () => {
  void init();
});

async function init(): Promise<void> {
  el<HTMLButtonElement>('bandit').addEventListener('click', petBandit);
  el<HTMLDivElement>('shop-grid').addEventListener('click', (event) => {
    void onShopClick(event);
  });
  await render();
}

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

// Shop copy is optional per id. Unknown ids fall back to the id itself.
function itemCopy(id: string): { name: string; blurb: string } {
  return copy.shop.items[id] ?? { name: id, blurb: '' };
}

async function render(): Promise<void> {
  try {
    const [economy, den] = await Promise.all([getEconomy(), getDen()]);
    renderHeader(economy);
    renderScene(economy, den);
    renderBadges(economy);
    renderShop(economy, den);
  } catch {
    // Fail open: the den stays in its default state.
  }
}

function renderHeader(economy: Economy): void {
  el('credits-chip').textContent = `${economy.credits} ${copy.den.credits}`;
}

function renderScene(economy: Economy, den: DenState): void {
  const scene = el<HTMLDivElement>('scene');
  const theme = den.theme.replace(/^theme-/, '');
  scene.dataset.theme = theme;
  el('sun').hidden = theme !== 'dusk';
  el('loft').hidden = !den.owned['exp-loft'];
  el('nook').hidden = !den.owned['exp-corner'];
  renderWeather(theme);

  const shelf = el<HTMLDivElement>('shelf');
  shelf.innerHTML = '';
  const props: { glyph: string; title: string }[] = [];
  for (const trophy of trophiesFor(economy.moneyKept)) {
    props.push({ glyph: trophy.glyph, title: copy.trophies[trophy.id]?.name ?? trophy.id });
  }
  for (const item of CATALOG) {
    if (item.category === 'trinket' && den.owned[item.id]) {
      props.push({ glyph: item.glyph, title: itemCopy(item.id).name });
    }
  }
  for (const prop of props) {
    const span = document.createElement('span');
    span.className = 'prop';
    span.textContent = prop.glyph;
    span.title = prop.title;
    shelf.append(span);
  }
  el('shelf-hint').hidden = props.length > 0;

  const floorItems = el<HTMLDivElement>('floor-items');
  floorItems.innerHTML = '';
  for (const item of CATALOG) {
    const onFloor = item.category === 'furniture' || item.category === 'toy' || item.category === 'snack';
    if (!onFloor || !den.owned[item.id]) continue;
    const span = document.createElement('span');
    span.className = 'prop prop-floor';
    span.textContent = item.glyph;
    span.title = itemCopy(item.id).name;
    floorItems.append(span);
  }
}

// Rain and snow are falling dots. Nothing falls when motion is reduced.
function renderWeather(theme: string): void {
  const weather = el<HTMLDivElement>('weather');
  weather.innerHTML = '';
  if (REDUCED) return;
  if (theme !== 'rain' && theme !== 'snow') return;
  const drop = theme === 'rain';
  for (let i = 0; i < 24; i += 1) {
    const particle = document.createElement('span');
    particle.className = drop ? 'drop' : 'flake';
    particle.style.left = `${(i * 41) % 100}%`;
    particle.style.setProperty('--delay', `${(i % 7) * -0.7}s`);
    particle.style.setProperty('--drift', `${(i % 5) * 8 - 16}px`);
    weather.append(particle);
  }
}

function renderBadges(economy: Economy): void {
  const list = el<HTMLUListElement>('badges');
  list.innerHTML = '';
  for (const badge of earnedBadges(economy)) {
    const info = copy.badges[badge.id];
    const item = document.createElement('li');
    item.className = badge.earned ? 'badge' : 'badge locked';
    item.title = `${info.name} — ${info.sub}`;
    const glyph = document.createElement('span');
    glyph.className = 'badge-glyph';
    glyph.textContent =
      badge.id === 'badge-sale' ? '🏅' : badge.id === 'badge-streak' ? '📅' : '💰';
    const text = document.createElement('span');
    text.textContent = info.name;
    item.append(glyph, text);
    list.append(item);
  }
}

function renderShop(economy: Economy, den: DenState): void {
  const grid = el<HTMLDivElement>('shop-grid');
  grid.innerHTML = '';
  for (const category of CATEGORY_ORDER) {
    const heading = document.createElement('h3');
    heading.textContent = copy.den.categories[category];
    grid.append(heading);
    const row = document.createElement('div');
    row.className = 'cards';
    if (category === 'theme') {
      // The default sky is not in the catalog. It is free and always owned.
      row.append(
        makeCard({ id: DEFAULT_THEME, category: 'theme', price: 0, glyph: '✨' }, economy, den),
      );
    }
    for (const item of CATALOG) {
      if (item.category !== category) continue;
      row.append(makeCard(item, economy, den));
    }
    grid.append(row);
  }
}

function makeCard(item: ShopItem, economy: Economy, den: DenState): HTMLElement {
  const info = itemCopy(item.id);
  const owned = !!den.owned[item.id];
  const affordable = economy.credits >= item.price;
  const card = document.createElement('div');
  card.className = 'card';

  const glyph = document.createElement('span');
  glyph.className = 'card-glyph';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = item.glyph;

  const body = document.createElement('div');
  body.className = 'card-body';
  const name = document.createElement('strong');
  name.textContent = info.name;
  const blurb = document.createElement('p');
  blurb.textContent = info.blurb;
  body.append(name, blurb);

  const price = document.createElement('span');
  price.className = item.price === 0 ? 'price free' : 'price';
  price.textContent = item.price === 0 ? copy.den.free : String(item.price);

  let button: HTMLButtonElement;
  if (item.category === 'theme') {
    const equipped = den.theme === item.id;
    const isDefault = item.id === DEFAULT_THEME;
    button = document.createElement('button');
    if (equipped) {
      button.textContent = copy.den.equipped;
      button.disabled = true;
    } else if (owned || isDefault) {
      button.className = 'btn equip';
      button.textContent = copy.den.equip;
      button.dataset.equip = item.id;
    } else if (affordable) {
      button.className = 'btn buy';
      button.textContent = copy.den.buy;
      button.dataset.buy = item.id;
      button.setAttribute('aria-label', `${copy.den.buy} ${info.name}, ${item.price} credits`);
    } else {
      button.textContent = copy.den.locked;
      button.disabled = true;
    }
  } else if (owned) {
    button = document.createElement('button');
    button.textContent = copy.den.owned;
    button.disabled = true;
  } else if (affordable) {
    button = document.createElement('button');
    button.className = 'btn buy';
    button.textContent = copy.den.buy;
    button.dataset.buy = item.id;
    button.setAttribute('aria-label', `${copy.den.buy} ${info.name}, ${item.price} credits`);
  } else {
    button = document.createElement('button');
    button.textContent = copy.den.locked;
    button.disabled = true;
  }
  card.append(glyph, body, price, button);
  return card;
}

async function onShopClick(event: Event): Promise<void> {
  const target = event.target as HTMLElement;
  const buyId = target.closest<HTMLElement>('[data-buy]')?.dataset.buy;
  if (buyId) {
    await buyItem(buyId);
    await render();
    return;
  }
  const equipId = target.closest<HTMLElement>('[data-equip]')?.dataset.equip;
  if (equipId) {
    await setTheme(equipId);
    await render();
  }
}

function petBandit(): void {
  if (REDUCED) {
    showLine();
    return;
  }
  const bandit = el<HTMLButtonElement>('bandit');
  bandit.classList.remove('hop');
  // Restart the bounce even on a quick double click.
  void bandit.offsetWidth;
  bandit.classList.add('hop');
  if (petTimer) clearTimeout(petTimer);
  petTimer = setTimeout(() => bandit.classList.remove('hop'), 700);
  showLine();
}

function showLine(): void {
  const bubble = el<HTMLSpanElement>('bubble');
  const lines = copy.den.petLines;
  bubble.textContent = lines[Math.floor(Math.random() * lines.length)] ?? '';
  bubble.classList.add('show');
  if (bubbleTimer) clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove('show'), 2600);
}
