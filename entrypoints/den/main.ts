import { browser } from 'wxt/browser';
import sceneArt from '../../assets/hollow.svg?raw';
import { formatKept, localizePage, msg } from '../../utils/i18n';
import finds from '../../assets/finds.svg?raw';
import { copy } from '../../utils/copy';
import { bundledSvg, revealFocus } from '../../utils/dom';
import { revealPage } from '../../utils/page-start';
import { applyAppearance, watchAppearance } from '../../utils/settings';
import { showSupport } from '../../utils/support';
import { careFor, CATALOG, CATEGORY_ORDER, DEFAULT_THEME, earnedBadges, sceneObstacles, TROPHIES, TROPHY_SLOTS, trophiesFor, type ShopCategory, type ShopItem } from '../../utils/shop';
import { buyItem, DEN_KEY, DEN_MOTION_KEY, ECONOMY_KEY, getDen, getEconomy, setTheme, shareCare, type DenState, type Economy } from '../../utils/state';
import { bringBanditToLife } from './bandit';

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
const pendingCare = new Set<string>();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const motionButton = el('motion') as HTMLButtonElement;
let paused = false;
let motionReady = false;

// Counting either currency alone earns a trophy. Never add the two totals.
const keptTotal = (economy: Economy): number =>
  Math.max(economy.moneyKept, economy.moneyKeptCAD ?? 0);
const keptCurrency = (economy: Economy): 'USD' | 'CAD' =>
  economy.moneyKeptCAD > economy.moneyKept ? 'CAD' : 'USD';

localizePage();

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
  else if (!lastFind.startsWith('theme-')) flourish(el('scene').querySelector(`[data-find="${lastFind}"]`), 'arrived');
}
el('view-den').addEventListener('click', event => {
  event.preventDefault();
  if (lastFind.startsWith('snack-')) {
    const pantry = el('pantry') as HTMLDetailsElement;
    pantry.open = true;
    const serving = el('servings').querySelector<HTMLButtonElement>(`[data-serving="${lastFind}"]:enabled`);
    revealFocus(serving ?? pantry.querySelector('summary')!, pantry, 'center');
    return;
  }
  revealScene();
  revealFind();
});

el('scene').append(bundledSvg(sceneArt));
document.body.append(bundledSvg(finds));
const pet = bringBanditToLife(saveCare);
const motionReadyTask = loadMotion();
showSupport(el('support'), true);

function selectCategory(next: ShopCategory): void {
  if (category === next) return;
  category = next;
  el('view-den').hidden = true;
  for (const button of el('filters').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  el('receipt').textContent = '';
  renderShop();
}

el('browse-snacks').addEventListener('click', () => {
  selectCategory('snack');
  revealFocus(el('shop-title'));
});
for (const key of CATEGORY_ORDER) {
  const filter = document.createElement('button');
  filter.textContent = ui.categories[key];
  filter.dataset.category = key;
  filter.setAttribute('aria-pressed', String(key === category));
  filter.addEventListener('click', () => selectCategory(key));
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
let renderDay = '';
const appearanceReady = watchAppearance(mode => applyAppearance(document.documentElement, mode));
void revealPage(Promise.allSettled([motionReadyTask, refresh()]), appearanceReady);
window.addEventListener('focus', () => void refresh());
window.setInterval(() => {
  if (!document.hidden && snapshot && careFor(snapshot.den, Date.now()).day !== renderDay) void refresh();
}, 30_000);

async function saveCare(id: string): Promise<boolean> {
  if (pendingCare.has(id)) return false;
  if (id === 'pet' && snapshot && careFor(snapshot.den, Date.now()).shared.includes(id)) return false;
  pendingCare.add(id);
  try {
    const { played } = await shareCare(id);
    if (!played && id.startsWith('snack-')) el('care-notice').textContent = msg('den_shared');
    return played;
  } catch {
    el('care-notice').textContent = ui.writeError;
    return false;
  } finally { pendingCare.delete(id); }
}

function revealScene(control?: HTMLElement): void {
  const bandit = el('bandit') as HTMLButtonElement;
  revealFocus(control ?? (bandit.disabled ? el('toss') : bandit), el('scene'), 'center');
}

function interact(item: ShopItem, showScene = true): void {
  if (!item.care || !snapshot?.den.owned[item.id]) return;
  const notice = el('care-notice');
  notice.textContent = '';
  let control: HTMLElement | undefined;
  if (item.care.act === 'lamp') {
    void saveCare(item.id);
  } else if (item.care.act === 'fetch') {
    control = el('toss');
    control.click();
  } else if (!pet.perform(item.id, item.care)) {
    notice.textContent = msg('den_busy');
    control = notice;
  }
  if (showScene) revealScene(control);
}

async function refresh(): Promise<void> {
  const current = ++request;
  try {
    const [economy, den] = await Promise.all([getEconomy(), getDen()]);
    if (current !== request) return;
    const previous = snapshot;
    const balanceChanged = previous && (previous.economy.credits !== economy.credits
      || previous.economy.moneyKept !== economy.moneyKept
      || previous.economy.moneyKeptCAD !== economy.moneyKeptCAD);
    snapshot = { economy, den };
    if (balanceChanged) flourish(document.querySelector('.credit-balance'), 'just-changed');
    el('credits-chip').textContent = `${economy.credits} ${ui.credits}`;
    el('shop-hint').hidden = economy.totalEarned > 0 || economy.credits > 0;
    if (!previous || previous.den.theme !== den.theme || keptTotal(previous.economy) !== keptTotal(economy)
        || JSON.stringify(previous.den.owned) !== JSON.stringify(den.owned)) renderScene(economy, den);
    const care = careFor(den, Date.now());
    renderDay = care.day;
    el('scene').toggleAttribute('data-lamp', !!den.owned['furn-lamp'] && !care.lampOff);
    (el('joy') as HTMLMeterElement).value = care.joy;
    const comfort = CATALOG.filter(item => item.care?.act === 'sleeping' && den.owned[item.id])
      .sort((a,b) => Number(care.shared.includes(b.id))-Number(care.shared.includes(a.id)) || b.price-a.price)[0];
    pet.setJoy(care.joy, comfort?.care ? { id: comfort.id, cue: comfort.care } : undefined);
    renderPantry(den, care.shared);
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
  const fixtures: Record<string, string> = { 'exp-loft': 'loft-deck', 'furn-hammock': 'hammock-bed',
    'toy-puzzle': 'puzzle-prop', 'toy-tube': 'ground-tube', 'furn-rug': 'rug-mat', 'exp-corner': 'nap-nook' };
  for (const [item, fixture] of Object.entries(fixtures)) {
    el(fixture).setAttribute('display', den.owned[item] ? 'inline' : 'none');
    el(fixture).setAttribute('data-find', item);
  }
  const hasTrinkets = CATALOG.some(item => item.category === 'trinket' && den.owned[item.id]);
  el('trinket-stone').setAttribute('display', hasTrinkets ? 'inline' : 'none');
  el('loft-approach').setAttribute('display', den.owned['exp-loft'] ? 'inline' : 'none');
  const trophies = trophiesFor(keptTotal(economy));
  const ledges = el('display-ledges');
  ledges.setAttribute('display', hasTrinkets || trophies.length ? 'inline' : 'none');
  ledges.toggleAttribute('data-trinkets', hasTrinkets);
  ledges.toggleAttribute('data-trophies', trophies.length > 0);
  pet.setObstacles(sceneObstacles(den.owned, trophies.length > 0));
  pet.setBall(!!den.owned['toy-ball']);
  const hitArea = (box: readonly number[]) => {
    const hit = document.createElementNS(svgNS, 'rect');
    for (const [i, key] of ['x','y','width','height'].entries()) hit.setAttribute(key, String(box[i]));
    hit.setAttribute('rx','6');
    hit.setAttribute('fill','transparent');
    return hit;
  };
  for (const item of CATALOG) {
    if (!den.owned[item.id] || !item.room) continue;
    const layer = item.category === 'toy' ? front : item.category === 'trinket' ? shelf : ground;
    if (item.spot) {
      const find = art(item.id, ...item.spot);
      find.dataset.find = item.id;
      layer.append(find);
    }
    const hit = hitArea(item.room);
    hit.dataset.use = item.id;
    hit.addEventListener('click', () => interact(item, false));
    layer.append(hit);
  }
  trophies.forEach((t, i) => {
    const trophy = art(t.id, ...TROPHY_SLOTS[i]!);
    trophy.dataset.find = t.id;
    const title = document.createElementNS(svgNS, 'title');
    title.textContent = msg('den_trophy', copy.trophies[t.id]!.name,
      copy.money(t.at, keptCurrency(economy)));
    trophy.append(title);
    trophy.addEventListener('click', () => flourish(trophy, 'arrived'));
    shelf.append(trophy);
  });
}

function renderNotes(economy: Economy): void {
  const kept = keptTotal(economy);
  el('kept').textContent = formatKept(economy.moneyKept, economy.moneyKeptCAD);
  const next = TROPHIES.find(t => t.at > kept);
  const progress = el('trophy-progress') as HTMLProgressElement;
  progress.max = next?.at ?? 1500;
  progress.value = Math.min(progress.max, kept);
  el('next-trophy').textContent = next
    ? ui.nextTrophy(copy.trophies[next.id]!.name, copy.money(next.at, keptCurrency(economy)))
    : ui.allTrophies;
  el('badges').replaceChildren(...earnedBadges(economy).map(badge => {
    const li = document.createElement('li');
    const info = copy.badges[badge.id];
    li.title = info.sub;
    const seal = document.createElement('span');
    seal.className = 'seal';
    seal.setAttribute('aria-label', badge.earned ? msg('den_earned') : msg('den_notEarned'));
    seal.setAttribute('role', 'img');
    seal.textContent = badge.earned ? '✓' : '·';
    if (badge.earned) li.className = 'earned';
    li.append(seal, info.name);
    return li;
  }));
}

function renderPantry(den: DenState, shared: string[]): void {
  const items = CATALOG.filter(item => item.category === 'snack' && den.owned[item.id]);
  const box = el('servings');
  const prior = (document.activeElement as HTMLElement | null)?.dataset.serving;
  if (items.length && document.activeElement === el('browse-snacks')) {
    el('pantry').querySelector('summary')!.focus({ preventScroll: true });
  }
  el('pantry').hidden = false;
  el('pantry-empty').hidden = items.length > 0;
  el('pantry-help').hidden = items.length === 0;
  box.replaceChildren();
  for (const item of items) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.dataset.serving = item.id;
    button.textContent = shared.includes(item.id) ? msg('den_serving', nameOf(item.id)) : item.care!.label;
    button.disabled = shared.includes(item.id);
    button.addEventListener('click', () => interact(item));
    box.append(button);
    if (prior === item.id) (button.disabled ? el('pantry').querySelector('summary')! : button).focus({ preventScroll: true });
  }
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
    const served = item.category === 'snack' && careFor(den, Date.now()).shared.includes(item.id);
    const use = owned && !!item.care && !served;
    btn.disabled = !buy && !equip && !use;
    btn.textContent = equip ? ui.equip : owned ? (item.category === 'theme' ? ui.equipped
      : served ? msg('den_served') : item.care?.act === 'lamp' ? (den.care?.lampOff ? msg('den_light') : msg('den_dim')) : item.care?.label ?? ui.owned)
      : buy ? ui.spend(item.price) : `${item.price} ${ui.credits}`;
    btn.setAttribute('aria-label', `${name.textContent}: ${btn.textContent}`);
    btn.addEventListener('click', () => use ? interact(item) : void changeItem(item, equip));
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
    el('view-den').textContent = item.category === 'snack' ? msg('den_openPantry') : msg('den_see');
    el('receipt').textContent = item.category === 'snack' ? msg('den_stocked', nameOf(item.id))
      : (item.category === 'theme' ? ui.applied : ui.added)(nameOf(item.id));
  } catch {
    el('receipt').textContent = ui.writeError;
  } finally {
    await refresh();
    if (saved) revealFind();
    busy = false;
  }
}
