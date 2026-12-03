import { browser } from 'wxt/browser';
import sceneArt from '../../assets/hollow.svg?raw';
import finds from '../../assets/finds.svg?raw';
import { copy } from '../../utils/copy';
import { CATALOG, CATEGORY_ORDER, DEFAULT_THEME, earnedBadges, TROPHIES, trophiesFor, type ShopCategory, type ShopItem } from '../../utils/shop';
import { buyItem, DEN_KEY, DEN_MOTION_KEY, ECONOMY_KEY, getDen, getEconomy, setTheme, type DenState, type Economy } from '../../utils/state';
import { bringBanditToLife } from './bandit';
import './style.css';

const ui = copy.den;
const svgNS = 'http://www.w3.org/2000/svg';
const el = (id: string) => document.getElementById(id)!;
const nameOf = (id: string) => copy.shop.items[id]?.name ?? id;
const freeSky: ShopItem = { id: DEFAULT_THEME, category: 'theme', price: 0 };
let category: ShopCategory = 'snack';
let snapshot: { economy: Economy; den: DenState } | undefined;
let busy = false;
let request = 0;
let lastFind = '';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motionButton = el('motion') as HTMLButtonElement;
let paused = false;
let motionReady = false;

function updateMotion(): void {
  const on = motionReady && !paused && !reduced.matches;
  document.documentElement.dataset.motion = on ? 'on' : 'off';
  pet.setMotion(on);
  motionButton.setAttribute('aria-pressed', String(on));
  motionButton.disabled = !motionReady || reduced.matches;
  motionButton.title = reduced.matches ? ui.systemMotion : '';
  el('motion-label').textContent = on ? ui.motionOn : ui.motionOff;
}

async function loadMotion(): Promise<void> {
  try {
    paused = (await browser.storage.local.get(DEN_MOTION_KEY))[DEN_MOTION_KEY] === true;
  } catch {
    paused = true;
  } finally {
    motionReady = true;
    updateMotion();
  }
}
reduced.addEventListener('change', updateMotion);
motionButton.addEventListener('click', () => {
  paused = !paused;
  updateMotion();
  void browser.storage.local.set({ [DEN_MOTION_KEY]: paused }).catch(() => {
    el('receipt').textContent = ui.motionError;
  });
});

// Restart only the effect that the user requested.
function flourish(node: Element | null, name: string): void {
  if (!node || paused || reduced.matches || !motionReady) return;
  node.classList.remove(name);
  node.getBoundingClientRect();
  node.classList.add(name);
}

function revealFind(): void {
  if (lastFind === 'toy-ball') flourish(el('field-skin'), 'arrived');
  else if (!lastFind.startsWith('theme-')) flourish(el('scene').querySelector(`[href="#art-${lastFind}"]`), 'arrived');
}
el('view-den').addEventListener('click', event => {
  event.preventDefault();
  el('scene').scrollIntoView({ block: 'center' });
  el('bandit').focus({ preventScroll: true });
  revealFind();
});

// Insert only bundled artwork here. Storage values never supply markup.
el('scene').innerHTML = sceneArt;
document.body.insertAdjacentHTML('beforeend', finds);
const pet = bringBanditToLife();
void loadMotion().catch(() => {});
for (const key of CATEGORY_ORDER) {
  const filter = document.createElement('button');
  filter.textContent = ui.categories[key];
  filter.dataset.category = key;
  filter.setAttribute('aria-pressed', String(key === category));
  filter.addEventListener('click', () => {
    if (key === category) return;
    category = key;
    el('view-den').hidden = true;
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-category]')) {
      btn.setAttribute('aria-pressed', String(btn === filter));
    }
    el('receipt').textContent = '';
    renderShop();
  });
  el('filters').append(filter);
}
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (DEN_MOTION_KEY in changes) {
    paused = changes[DEN_MOTION_KEY]?.newValue === true;
    updateMotion();
  }
  if (DEN_KEY in changes || ECONOMY_KEY in changes) void refresh();
});
void refresh();

async function refresh(): Promise<void> {
  const current = ++request;
  try {
    const [economy, den] = await Promise.all([getEconomy(), getDen()]);
    if (current !== request) return;
    const balanceChanged = snapshot && snapshot.economy.credits !== economy.credits;
    snapshot = { economy, den };
    if (balanceChanged) flourish(document.querySelector('.wallet'), 'just-changed');
    el('credits-chip').textContent = `${economy.credits} ${ui.credits}`;
    el('shop-hint').hidden = economy.totalEarned > 0 || economy.credits > 0;
    renderScene(economy, den);
    renderNotes(economy);
    renderShop();
  } catch {
    if (current === request) el('receipt').textContent = ui.readError;
  }
}

function art(id: string, x: number, y: number, size: number): SVGUseElement {
  const use = document.createElementNS(svgNS, 'use');
  use.setAttribute('href', '#art-' + id);
  for (const [key, value] of Object.entries({ x, y, width: size, height: size })) {
    use.setAttribute(key, String(value));
  }
  return use;
}

function renderScene(economy: Economy, den: DenState): void {
  el('scene').dataset.theme = den.theme;
  const ground = el('ground-slot'), front = el('front-slot'), shelf = el('shelf-slot');
  ground.replaceChildren();
  front.replaceChildren();
  shelf.replaceChildren();
  el('snack-board').setAttribute('display', CATALOG.some(i => i.category==='snack' && den.owned[i.id]) ? 'inline' : 'none');
  el('lamp-pool').setAttribute('display', den.owned['furn-lamp'] ? 'inline' : 'none');
  pet.setBall(!!den.owned['toy-ball']);
  for (const item of CATALOG) {
    if (item.id === 'toy-ball' || !den.owned[item.id] || !item.spot) continue;
    const layer = item.category === 'snack' || item.category === 'toy' ? front : ground;
    const find = art(item.id, ...item.spot);
    if (item.category === 'snack') find.dataset.scent = item.id;
    layer.append(find);
  }
  trophiesFor(economy.moneyKept).forEach((t, i) => shelf.append(art(t.id, 539 + 24 * i, 186, 25)));
}

function renderNotes(economy: Economy): void {
  el('kept').textContent = copy.money(economy.moneyKept);
  const next = TROPHIES.find(t => t.at > economy.moneyKept);
  const progress = el('trophy-progress') as HTMLProgressElement;
  progress.max = next?.at ?? 1500;
  progress.value = Math.min(progress.max, economy.moneyKept);
  el('next-trophy').textContent = next
    ? ui.nextTrophy(copy.trophies[next.id]!.name, copy.money(next.at))
    : ui.allTrophies;
  el('badges').replaceChildren(...earnedBadges(economy).map(badge => {
    const li = document.createElement('li');
    const info = copy.badges[badge.id];
    li.title = info.sub;
    const seal = document.createElement('span');
    seal.className = 'seal';
    seal.setAttribute('aria-label', badge.earned ? 'Earned:' : 'Not yet earned:');
    seal.setAttribute('role', 'img');
    seal.textContent = badge.earned ? '✓' : '·';
    if (badge.earned) li.className = 'earned';
    li.append(seal, info.name);
    return li;
  }));
}

function renderShop(): void {
  if (!snapshot) return;
  const { economy, den } = snapshot;
  const grid = el('shop-grid');
  const prior = document.activeElement?.closest<HTMLElement>('[data-item]')?.dataset.item;
  grid.replaceChildren();
  for (const item of [freeSky, ...CATALOG].filter(i => i.category === category)) {
    const card = document.createElement('article');
    card.className = 'find';
    card.tabIndex = -1;
    card.dataset.item = item.id;
    const image = document.createElement('div');
    image.className = 'specimen';
    image.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('fill', 'none');
    svg.append(art(item.id, 0, 0, 64));
    image.append(svg);
    const details = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = nameOf(item.id);
    details.append(name);
    const blurb = copy.shop.items[item.id]?.blurb;
    if (blurb) {
      const desc = document.createElement('p');
      desc.textContent = blurb;
      details.append(desc);
    }
    const owned = item.id === DEFAULT_THEME || !!den.owned[item.id];
    const equip = owned && item.category === 'theme' && den.theme !== item.id;
    const buy = !owned && economy.credits >= item.price;
    const btn = document.createElement('button');
    btn.className = buy || equip ? 'btn primary' : 'btn';
    btn.disabled = !buy && !equip;
    btn.textContent = equip ? ui.equip : owned ? (item.category === 'theme' ? ui.equipped : ui.owned)
      : buy ? ui.spend(item.price) : `${item.price} ${ui.credits}`;
    btn.setAttribute('aria-label', `${name.textContent}: ${btn.textContent}`);
    btn.addEventListener('click', () => void changeItem(item, equip));
    card.append(image, details, btn);
    grid.append(card);
    if (prior === item.id) (btn.disabled ? card : btn).focus({ preventScroll: true });
  }
}

async function changeItem(item: ShopItem, equip: boolean): Promise<void> {
  if (busy) return;
  busy = true;
  let saved = false;
  el('view-den').hidden = true;
  try {
    if (equip) await setTheme(item.id);
    else if (!(await buyItem(item.id)).ok) {
      el('receipt').textContent = ui.changed;
      return;
    }
    saved = true;
    lastFind = item.id;
    el('view-den').hidden = false;
    el('receipt').textContent = (item.category === 'theme' ? ui.applied : ui.added)(nameOf(item.id));
  } catch {
    el('receipt').textContent = ui.writeError;
  } finally {
    await refresh();
    if (saved) revealFind();
    busy = false;
  }
}
