// Credit rule tests. PLAN.md, M2 acceptance: credit rules are covered
// by unit tests.

import { describe, expect, it } from 'vitest';
import { awardFor, dayStreak } from './economy';
import type { Decision, DecisionKind } from './state';

// A decision at local noon, N days ago. Local time keeps the test stable.
function at(daysAgo: number): number {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

function decision(kind: DecisionKind, host: string, when: number): Decision {
  return { kind, host, amount: 10, at: when };
}

describe('awardFor', () => {
  it('pays the base rates', () => {
    expect(awardFor('declined', 'a.test', [], at(0))).toBe(10);
    expect(awardFor('resisted', 'a.test', [], at(0))).toBe(25);
  });

  it('pays nothing for unlocks, passes, and reflections', () => {
    for (const kind of ['unlocked', 'essential', 'reflected'] as const) {
      expect(awardFor(kind, 'a.test', [], at(0))).toBe(0);
    }
  });

  it('drops to one token after three rewarded decisions in a day', () => {
    const log = [
      decision('declined', 'a.test', at(0)),
      decision('declined', 'b.test', at(0)),
      decision('declined', 'c.test', at(0)),
    ];
    expect(awardFor('declined', 'd.test', log, at(0))).toBe(1);
  });

  it('halves the second reward on the same site within 24 hours', () => {
    const log = [decision('declined', 'a.test', at(0))];
    expect(awardFor('declined', 'a.test', log, at(0))).toBe(5);
    expect(awardFor('declined', 'b.test', log, at(0))).toBe(10);
  });

  it('adds 10 percent per streak day', () => {
    const log = [decision('declined', 'x.test', at(1))];
    expect(awardFor('resisted', 'y.test', log, at(0))).toBe(27);
  });

  it('caps the streak multiplier at x2', () => {
    const log: Decision[] = [];
    for (let day = 1; day <= 12; day += 1) {
      log.push(decision('resisted', `s${day}.test`, at(day)));
    }
    expect(awardFor('declined', 'z.test', log, at(0))).toBe(20);
  });
});

describe('dayStreak', () => {
  it('returns zero with no decisions', () => {
    expect(dayStreak([], at(0))).toBe(0);
  });

  it('counts today alone', () => {
    expect(dayStreak([decision('declined', 'a.test', at(0))], at(0))).toBe(1);
  });

  it('chains consecutive days', () => {
    const log = [
      decision('declined', 'a.test', at(0)),
      decision('resisted', 'b.test', at(1)),
      decision('declined', 'c.test', at(2)),
    ];
    expect(dayStreak(log, at(0))).toBe(3);
  });

  it('stays alive before the first decision of the day', () => {
    const log = [decision('declined', 'a.test', at(1))];
    expect(dayStreak(log, at(0))).toBe(1);
  });

  it('breaks at a gap', () => {
    const log = [decision('declined', 'a.test', at(1)), decision('declined', 'b.test', at(3))];
    expect(dayStreak(log, at(0))).toBe(1);
  });

  it('ignores passes and unlocks', () => {
    const log = [
      decision('essential', 'a.test', at(0)),
      decision('unlocked', 'b.test', at(1)),
    ];
    expect(dayStreak(log, at(0))).toBe(0);
  });
});
