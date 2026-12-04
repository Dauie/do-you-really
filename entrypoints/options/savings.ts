import { browser } from 'wxt/browser';
import { bankDirectory, findBank, MANUAL_BANK, SAVINGS_BANK_KEY } from '../../utils/banks';
import { copy } from '../../utils/copy';
import { revealFocus } from '../../utils/dom';
import { msg, uiLocale } from '../../utils/i18n';

// ISO 3166-1 alpha-2 region code for each bankDirectory country key.
// The option value stays the bankDirectory key.
const REGION_CODES: Record<string, string> = {
  Australia: 'AU', Austria: 'AT', Belgium: 'BE', Canada: 'CA', Czechia: 'CZ',
  Denmark: 'DK', Finland: 'FI', France: 'FR', Germany: 'DE', Greece: 'GR',
  Ireland: 'IE', Italy: 'IT', Netherlands: 'NL', 'New Zealand': 'NZ',
  Norway: 'NO', Poland: 'PL', Portugal: 'PT', Spain: 'ES', Sweden: 'SE',
  Switzerland: 'CH', 'United Kingdom': 'GB', 'United States': 'US',
};
let displayNames: Intl.DisplayNames | null = null;
try {
  displayNames = new Intl.DisplayNames([uiLocale() || 'en'], { type: 'region' });
} catch {
  displayNames = null;
}

function countryLabel(key: string): string {
  const code = REGION_CODES[key];
  try {
    return (code && displayNames?.of(code)) || key;
  } catch {
    return key;
  }
}

export async function initSavings(): Promise<void> {
  const section = document.getElementById('savings')!;
  const picker = document.querySelector<HTMLElement>('#savings-picker')!;
  const choice = document.querySelector<HTMLElement>('#savings-choice')!;
  const country = document.querySelector<HTMLSelectElement>('#savings-country')!;
  const bank = document.querySelector<HTMLSelectElement>('#savings-bank')!;
  const remember = document.querySelector<HTMLButtonElement>('#savings-remember')!;
  const manual = document.querySelector<HTMLButtonElement>('#savings-manual')!;
  const cancel = document.querySelector<HTMLButtonElement>('#savings-cancel')!;
  const open = document.querySelector<HTMLAnchorElement>('#savings-open')!;
  const change = document.querySelector<HTMLButtonElement>('#savings-change')!;
  const destination = document.querySelector<HTMLElement>('#savings-destination')!;
  const status = document.querySelector<HTMLElement>('#savings-status')!;

  let preference: string | undefined;
  let saving = false;

  try {
    const saved: unknown = (await browser.storage.local.get(SAVINGS_BANK_KEY))[SAVINGS_BANK_KEY];
    preference = saved === MANUAL_BANK ? MANUAL_BANK : findBank(saved)?.host;
  } catch {
    status.textContent = copy.savings.readError;
    return;
  }

  country.add(new Option(msg('opt.selectCountry'), ''));
  for (const [name] of bankDirectory) country.add(new Option(countryLabel(name), name));

  function fillBanks(): void {
    const entries = bankDirectory.find(([name]) => name === country.value)?.[1] ?? [];
    bank.replaceChildren(new Option(entries.length ? copy.savings.chooseBank : msg('opt.selectCountryFirst'), ''));
    for (const [name, host] of entries) bank.add(new Option(name, host));
    bank.disabled = saving || entries.length === 0;
    remember.disabled = true;
  }

  function renderChoice(): void {
    const selected = findBank(preference);
    choice.hidden = !preference;
    picker.hidden = !!preference;
    open.hidden = !selected;
    if (selected) {
      open.href = selected.home;
      open.textContent = copy.savings.openBank(selected.name);
      destination.textContent = msg('opt.bankSite', selected.home);
    } else {
      open.removeAttribute('href');
      destination.textContent = msg('opt.bankManual');
    }
  }

  async function save(value: string, source: HTMLButtonElement): Promise<void> {
    if (saving || (value !== MANUAL_BANK && !findBank(value))) return;
    saving = true;
    country.disabled = bank.disabled = remember.disabled = manual.disabled = cancel.disabled = true;
    try {
      await browser.storage.local.set({ [SAVINGS_BANK_KEY]: value });
      preference = value;
      renderChoice();
      status.textContent = copy.savings.saved;
      revealFocus(open.hidden ? change : open, section, 'nearest');
    } catch {
      status.textContent = copy.savings.writeError;
    } finally {
      saving = false;
      country.disabled = manual.disabled = cancel.disabled = false;
      bank.disabled = !country.value;
      remember.disabled = !findBank(bank.value);
      if (!picker.hidden && document.activeElement === document.body) revealFocus(source, section, 'nearest');
    }
  }

  country.addEventListener('change', fillBanks);
  bank.addEventListener('change', () => { remember.disabled = !findBank(bank.value); });
  remember.addEventListener('click', () => void save(bank.value, remember));
  manual.addEventListener('click', () => void save(MANUAL_BANK, manual));
  change.addEventListener('click', () => {
    const currentCountry = bankDirectory.find(([, entries]) =>
      entries.some(([, host]) => host === preference),
    );
    country.value = currentCountry?.[0] ?? '';
    fillBanks();
    if (currentCountry) bank.value = preference ?? '';
    remember.disabled = !findBank(bank.value);
    choice.hidden = true;
    picker.hidden = false;
    cancel.hidden = false;
    status.textContent = '';
    revealFocus(country, section, 'nearest');
  });
  cancel.addEventListener('click', () => {
    renderChoice();
    revealFocus(change, section, 'nearest');
  });
  fillBanks();
  renderChoice();
}
