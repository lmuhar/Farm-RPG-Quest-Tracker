import { describe, expect, it } from 'vitest';
import towerMasteryData from './data/tower-mastery-items.json';
import { MASTERY_COUNT, isPassiveMasteryItem, towerMasteryByLevel, upcomingPassiveTowerMasteries, upcomingTowerMasteries } from './towerMastery';

type Entry = { level: number; grandMaster?: string[]; megaMaster: string[] };
const data = towerMasteryData as Entry[];
// A level that only needs Mega masteries, and one that also needs Grand
const megaOnly = data.find((l) => !l.grandMaster?.length)!;
const withGrand = data.find((l) => l.grandMaster?.length)!;

function only(level: number, masteryLevels = {}, masteryProgress = {}) {
  return towerMasteryByLevel(masteryLevels, masteryProgress).get(level)!;
}

describe('towerMasteryByLevel', () => {
  it('has an entry for every level in the data file', () => {
    expect(towerMasteryByLevel({}, {}).size).toBe(data.length);
  });

  it('lists Grand items before Mega items, each with its own target', () => {
    const rows = only(withGrand.level);
    expect(rows.length).toBe(withGrand.grandMaster!.length + withGrand.megaMaster.length);
    const grand = rows.slice(0, withGrand.grandMaster!.length);
    expect(grand.every((r) => r.tier === 2 && r.target === MASTERY_COUNT[2])).toBe(true);
    expect(rows.slice(grand.length).every((r) => r.tier === 3 && r.target === MASTERY_COUNT[3])).toBe(true);
  });

  it('starts at zero when nothing is known about an item', () => {
    const [row] = only(megaOnly.level);
    expect(row).toMatchObject({ count: 0, estimated: false, done: false, pct: 0 });
  });

  it('uses a synced count for progress', () => {
    const item = megaOnly.megaMaster[0];
    const [row] = only(megaOnly.level, {}, { [item]: 250_000 });
    expect(row).toMatchObject({ count: 250_000, estimated: false, done: false, pct: 0.25 });
  });

  it('falls back to the floor of your mastery level and flags it as estimated', () => {
    const item = megaOnly.megaMaster[0];
    expect(only(megaOnly.level, { [item]: 1 })[0]).toMatchObject({ count: 10_000, estimated: true });
    expect(only(megaOnly.level, { [item]: 2 })[0]).toMatchObject({ count: 100_000, estimated: true });
  });

  it('prefers a synced count above the floor and drops the estimate flag', () => {
    const item = megaOnly.megaMaster[0];
    const [row] = only(megaOnly.level, { [item]: 2 }, { [item]: 400_000 });
    expect(row).toMatchObject({ count: 400_000, estimated: false });
  });

  it('marks a Mega item done at mastery level 3 even with no synced count', () => {
    const item = megaOnly.megaMaster[0];
    expect(only(megaOnly.level, { [item]: 3 })[0]).toMatchObject({ done: true, pct: 1 });
  });

  it('marks an item done once the count reaches the target, and caps pct at 1', () => {
    const item = megaOnly.megaMaster[0];
    expect(only(megaOnly.level, {}, { [item]: 1_000_000 })[0]).toMatchObject({ done: true, pct: 1 });
    expect(only(megaOnly.level, {}, { [item]: 5_000_000 })[0].pct).toBe(1);
  });

  it('counts a Grand item as done at mastery level 2 but not a Mega item', () => {
    const grandItem = withGrand.grandMaster![0];
    const row = only(withGrand.level, { [grandItem]: 2 }).find((r) => r.item === grandItem && r.tier === 2)!;
    expect(row.done).toBe(true);
    // level 2 floor is 100K, only a tenth of the Mega target
    const mega = only(megaOnly.level, { [megaOnly.megaMaster[0]]: 2 })[0];
    expect(mega.done).toBe(false);
    expect(mega.pct).toBeCloseTo(0.1);
  });
});

describe('upcomingTowerMasteries', () => {
  const none = { masteryLevels: {}, masteryProgress: {} };

  it('only includes levels above the one you have reached', () => {
    const upcoming = upcomingTowerMasteries({ towerLevel: 250, ...none });
    expect(upcoming.length).toBeGreaterThan(0);
    expect(upcoming.every((r) => r.level > 250)).toBe(true);
    expect(upcoming.some((r) => r.level === 250)).toBe(false);
  });

  it('is ordered nearest floor first', () => {
    const levels = upcomingTowerMasteries({ towerLevel: 0, ...none }).map((r) => r.level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('leaves out requirements you have already finished', () => {
    const next = data.find((l) => l.level > 0)!;
    const doneItem = next.megaMaster[0];
    const upcoming = upcomingTowerMasteries({ towerLevel: next.level - 1, masteryLevels: { [doneItem]: 3 }, masteryProgress: {} });
    expect(upcoming.some((r) => r.level === next.level && r.item === doneItem && r.tier === 3)).toBe(false);
  });

  it('is empty once you are above every level in the data', () => {
    const top = Math.max(...data.map((l) => l.level));
    expect(upcomingTowerMasteries({ towerLevel: top, ...none })).toEqual([]);
  });
});

describe('isPassiveMasteryItem', () => {
  it('accepts items made only from passive materials, and the materials themselves', () => {
    for (const item of ['Board', 'Twine', 'Iron Ring', 'Wooden Box', 'Wood', 'Nails']) {
      expect(isPassiveMasteryItem(item), item).toBe(true);
    }
  });

  it('rejects items that need a farmed or dropped ingredient', () => {
    for (const item of ['Skipjack', 'Mushroom', 'Crab', 'Purple Butterfly Fish']) {
      expect(isPassiveMasteryItem(item), item).toBe(false);
    }
  });
});

describe('upcomingPassiveTowerMasteries', () => {
  const state = (towerLevel: number, masteryLevels = {}, masteryProgress = {}) => ({ towerLevel, masteryLevels, masteryProgress });

  it('returns only passive items above your floor, nearest first, up to the limit', () => {
    const rows = upcomingPassiveTowerMasteries(state(200), 5);
    expect(rows.length).toBe(5);
    expect(rows.every((r) => r.level > 200 && isPassiveMasteryItem(r.item))).toBe(true);
    expect(rows.map((r) => r.level)).toEqual([...rows.map((r) => r.level)].sort((a, b) => a - b));
    expect(rows[0].item).toBe('Board');
  });

  it('leaves out finished items and anything the skip check matches', () => {
    const rows = upcomingPassiveTowerMasteries(state(200, { Board: 3 }), 5, (m) => m.level <= 202);
    expect(rows.some((r) => r.item === 'Board' || r.level <= 202)).toBe(false);
    expect(rows[0].item).toBe('Iron Ring');
  });
});
