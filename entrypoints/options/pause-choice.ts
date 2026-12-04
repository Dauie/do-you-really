import { node } from '../../utils/dom';
import { msg, uiLocale } from '../../utils/i18n';

const DAY = 1440;
const HOUR = 60;
const waits = [1, 5, 15, 30, HOUR, 4 * HOUR, 12 * HOUR, DAY, 2 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
const clocks = {
  reflection: { units: ['minute', 'second'] as const, factors: [60, 1], min: 5, max: 300, presets: [5, 10, 15, 30, 45, 60, 120, 180, 300] },
  standard: { units: ['day', 'hour', 'minute'] as const, factors: [DAY, HOUR, 1], min: 1, max: 30 * DAY, presets: waits },
  long: { units: ['day', 'hour', 'minute'] as const, factors: [DAY, HOUR, 1], min: 1, max: 60 * DAY, presets: waits },
  unlock: { units: ['hour', 'minute'] as const, factors: [HOUR, 1], min: 1, max: 60, presets: [1, 5, 10, 15, 30, 45, 60] },
};
type Clock = keyof typeof clocks;

export function durationParts(value: number, clock: Clock): number[] {
  return clocks[clock].factors.map(factor => {
    const part = Math.floor(value / factor);
    value %= factor;
    return part;
  });
}

export function durationValue(parts: number[], clock: Clock): number {
  return parts.reduce((total, part, index) => total + part * clocks[clock].factors[index]!, 0);
}

type Unit = 'day' | 'hour' | 'minute' | 'second';

function unitLabel(unit: Unit, count: number): string {
  const plural = new Intl.PluralRules(uiLocale() || 'en').select(count);
  return msg(`opt.${unit}${plural === 'one' ? '' : 's'}`, count);
}

function durationLabel(value: number, clock: Clock): string {
  return durationParts(value, clock).flatMap((part, i) =>
    part ? [unitLabel(clocks[clock].units[i]!, part)] : []).join(' ');
}

// Keep the storage units. Show familiar presets and exact custom durations.
export function pauseChoice(select: HTMLSelectElement, clock: Clock) {
  const { units, factors, min, max, presets } = clocks[clock];
  const group = node('fieldset', { class: 'custom-duration', hidden: '' }, node('legend', {}, msg('opt.customDuration')));
  const inputs = units.map((label, i) => {
    const limit = i === 0 ? max / factors[i]! : factors[i - 1]! / factors[i]! - 1;
    const field = node('input', { type: 'number', inputmode: 'numeric', min: '0', step: '1', max: String(limit), placeholder: '0' });
    group.append(node('label', {}, msg(`opt.${label}Plural`), field));
    return field;
  });
  select.after(group);
  for (const time of presets) select.add(new Option(durationLabel(time, clock), String(time)));
  select.add(new Option(msg('opt.customOption'), 'custom'));
  let lastPreset = min;
  let hasCustom = false;
  const setParts = (value: number) => durationParts(value, clock).forEach((n, i) => { inputs[i]!.value = String(n); });
  const read = () => select.value === 'custom'
    ? durationValue(inputs.map(input => input.valueAsNumber || 0), clock)
    : Number(select.value);
  const toggle = () => {
    const custom = select.value === 'custom';
    group.hidden = group.disabled = !custom;
    if (!custom) lastPreset = read();
    else if (!hasCustom) { setParts(lastPreset); hasCustom = true; }
  };
  select.addEventListener('change', toggle);
  return {
    read,
    set(value: number) {
      hasCustom = !presets.includes(value);
      select.value = hasCustom ? 'custom' : String(value);
      if (hasCustom) setParts(value);
      toggle();
    },
    validate() {
      const value = read();
      const error = value < min ? msg('opt.minDuration', durationLabel(min, clock)) : value > max ? msg('opt.maxDuration', durationLabel(max, clock)) : '';
      select.setCustomValidity(error);
      return !error;
    },
  };
}
