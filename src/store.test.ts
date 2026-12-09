import { beforeEach, describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { cropTimesForTower, ENRICHED_SOIL_FLOOR, getPendingExpandId, useStore } from './store';
import { compareQuests } from './utils';
import type { Quest } from './types';

const allQuests = questsData as Quest[];
const st = () => useStore.getState();

// A questline with at least 3 quests, in game order
const line = (() => {
  const by = new Map<string, Quest[]>();
  for (const q of allQuests) if (q.questline) by.set(q.questline, [...(by.get(q.questline) ?? []), q]);
  const qs = [...by.values()].find((l) => l.length >= 3)!;
  return [...qs].sort((a, b) => compareQuests(a.name, b.name));
})();

beforeEach(() => {
  st().resetAll();
  getPendingExpandId(); // clear any pending id left by an earlier test
});

describe('cropTimesForTower', () => {
  const byItem = (t: number) => Object.fromEntries(cropTimesForTower(t).map((c) => [c.item, c.growMinutes]));

  it('uses full Farm Supply times before floor 10', () => {
    expect(byItem(0).Rice).toBe(2880);
    expect(byItem(ENRICHED_SOIL_FLOOR - 1).Rice).toBe(2880);
    expect(byItem(0).Corn).toBe(38.4);
  });

  it('halves every crop from floor 10 (inclusive)', () => {
    const before = byItem(ENRICHED_SOIL_FLOOR - 1);
    const after = byItem(ENRICHED_SOIL_FLOOR);
    expect(after.Rice).toBe(1440);
    for (const item of Object.keys(before)) expect(after[item]).toBeCloseTo(before[item] / 2, 3);
    expect(byItem(500).Rice).toBe(1440);
  });

  it('keeps the same crops at every level, with no duplicates', () => {
    const a = cropTimesForTower(0).map((c) => c.item);
    expect(cropTimesForTower(50).map((c) => c.item)).toEqual(a);
    expect(new Set(a).size).toBe(a.length);
  });

  it('rounds to 4 decimal places', () => {
    expect(byItem(10).Peppers).toBe(0.0915);
  });
});

describe('quest status and auto-advance', () => {
  it('stores a status without touching others', () => {
    st().setQuestStatus('a', 'active');
    st().setQuestStatus('b', 'completed');
    expect(st().questStatuses).toEqual({ a: 'active', b: 'completed' });
  });

  it('activates the next quest in the line when one is completed, and remembers it to expand', () => {
    st().setQuestStatus(line[0].id, 'completed');
    expect(st().questStatuses[line[1].id]).toBe('active');
    expect(st().questStatuses[line[2].id]).toBeUndefined();
    expect(getPendingExpandId()).toBe(line[1].id);
  });

  it('consumes the pending expand id only once', () => {
    st().setQuestStatus(line[0].id, 'completed');
    expect(getPendingExpandId()).toBe(line[1].id);
    expect(getPendingExpandId()).toBeNull();
  });

  it('does not overwrite a next quest that already has a status', () => {
    st().setQuestStatus(line[1].id, 'completed');
    getPendingExpandId();
    st().setQuestStatus(line[0].id, 'completed');
    expect(st().questStatuses[line[1].id]).toBe('completed');
    expect(getPendingExpandId()).toBeNull();
  });

  it('does nothing extra when the last quest in a line is completed', () => {
    const last = line[line.length - 1];
    st().setQuestStatus(last.id, 'completed');
    expect(st().questStatuses).toEqual({ [last.id]: 'completed' });
    expect(getPendingExpandId()).toBeNull();
  });

  it('only auto-advances on "completed", not on other statuses', () => {
    st().setQuestStatus(line[0].id, 'active');
    expect(st().questStatuses[line[1].id]).toBeUndefined();
    expect(getPendingExpandId()).toBeNull();
  });

  it('does not auto-advance for an id that is not a known quest or has no questline', () => {
    st().setQuestStatus('no-such-quest', 'completed');
    expect(st().questStatuses).toEqual({ 'no-such-quest': 'completed' });
    expect(getPendingExpandId()).toBeNull();
  });
});

describe('inventory and mastery levels', () => {
  it('sets, updates and removes inventory entries (zero or negative removes)', () => {
    st().setInventoryItem('Apple', 5);
    st().setInventoryItem('Pear', 2);
    expect(st().inventory).toEqual({ Apple: 5, Pear: 2 });
    st().setInventoryItem('Apple', 0);
    expect(st().inventory).toEqual({ Pear: 2 });
    st().setInventoryItem('Pear', -3);
    expect(st().inventory).toEqual({});
    st().setInventoryItem('Never There', 0);
    expect(st().inventory).toEqual({});
  });

  it('sets a mastery level and removes it at level 0', () => {
    st().setMasteryLevel('Corn', 3);
    expect(st().masteryLevels).toEqual({ Corn: 3 });
    st().setMasteryLevel('Corn', 0);
    expect(st().masteryLevels).toEqual({});
  });
});

describe('player and NPC', () => {
  it('sets an NPC level without losing the others', () => {
    st().setNpcLevel('Thomas', 4);
    st().setNpcLevel('Jill', 2);
    st().setNpcLevel('Thomas', 5);
    expect(st().player.npcLevels).toEqual({ Thomas: 5, Jill: 2 });
  });

  it('toggles NPC leveling complete on and off, starting from an unset list', () => {
    expect(st().player.completedNpcLeveling).toBeUndefined();
    st().toggleNpcLevelingComplete('Thomas');
    expect(st().player.completedNpcLeveling).toEqual(['Thomas']);
    st().toggleNpcLevelingComplete('Jill');
    st().toggleNpcLevelingComplete('Thomas');
    expect(st().player.completedNpcLeveling).toEqual(['Jill']);
  });
});

describe('crafting recipes, notes and simple setters', () => {
  it('adds and removes crafting recipes', () => {
    st().setCraftingRecipe('Thing', [{ item: 'Wood', quantity: 2 }]);
    expect(st().craftingRecipes).toEqual({ Thing: [{ item: 'Wood', quantity: 2 }] });
    st().removeCraftingRecipe('Thing');
    st().removeCraftingRecipe('Missing');
    expect(st().craftingRecipes).toEqual({});
  });

  it('stores notes per quest', () => {
    st().setQuestNote('a', 'hello');
    st().setQuestNote('b', 'x');
    st().setQuestNote('a', 'bye');
    expect(st().questNotes).toEqual({ a: 'bye', b: 'x' });
  });

  it('sets plain values', () => {
    st().setPlotCount(10);
    st().setInventoryMax(700);
    st().setPinnedQuestline('X');
    st().setTrackedQuestline('Y');
    st().setMastered(1); st().setGrandMastered(2); st().setMegaMastered(3);
    st().setCraftworksSlots(8); st().setInventoryGoal(2000); st().setDailyGain(20); st().setDailyResetTime('06:00');
    st().setGrowQueue([{ item: 'Corn', grows: 2 }]);
    st().setPlayer({ ...st().player, farmingLv: 50 });
    expect(st()).toMatchObject({
      plotCount: 10, inventoryMax: 700, pinnedQuestline: 'X', trackedQuestline: 'Y',
      mastered: 1, grandMastered: 2, megaMastered: 3, craftworksSlots: 8, inventoryGoal: 2000,
      dailyGain: 20, dailyResetTime: '06:00', growQueue: [{ item: 'Corn', grows: 2 }],
    });
    expect(st().player.farmingLv).toBe(50);
    st().setPinnedQuestline(null);
    expect(st().pinnedQuestline).toBeNull();
  });
});

describe('tower level and crop times', () => {
  it('switches known crops to the halved times when the tower level passes the floor', () => {
    st().setTowerLevel(ENRICHED_SOIL_FLOOR);
    expect(st().cropTimes.find((c) => c.item === 'Rice')!.growMinutes).toBe(1440);
    st().setTowerLevel(ENRICHED_SOIL_FLOOR - 1);
    expect(st().cropTimes.find((c) => c.item === 'Rice')!.growMinutes).toBe(2880);
  });

  it('keeps custom crops as saved across tower level changes', () => {
    st().importState({ cropTimes: [{ item: 'Custom Herb', growMinutes: 7 }] });
    st().setTowerLevel(20);
    expect(st().cropTimes.find((c) => c.item === 'Custom Herb')).toEqual({ item: 'Custom Herb', growMinutes: 7 });
    expect(st().cropTimes.filter((c) => c.item === 'Rice')).toHaveLength(1);
  });
});

describe('importState', () => {
  it('merges quest statuses instead of replacing them', () => {
    st().setQuestStatus('a', 'active');
    st().importState({ questStatuses: { b: 'completed', a: 'completed' } });
    expect(st().questStatuses).toEqual({ a: 'completed', b: 'completed' });
  });

  it('leaves everything alone for an empty import', () => {
    st().setInventoryItem('Apple', 3);
    st().setPlotCount(12);
    const before = st();
    st().importState({});
    expect(st().inventory).toEqual({ Apple: 3 });
    expect(st().plotCount).toBe(12);
    expect(st().questStatuses).toBe(before.questStatuses);
    expect(st().player).toBe(before.player);
    expect(st().towerLevel).toBe(0);
  });

  it('replaces inventory and other plain fields when given', () => {
    st().setInventoryItem('Apple', 3);
    st().importState({ inventory: { Pear: 1 }, plotCount: 20, towerLevel: 15, trackedQuestline: 'Z', mastered: 4 });
    expect(st()).toMatchObject({ inventory: { Pear: 1 }, plotCount: 20, towerLevel: 15, trackedQuestline: 'Z', mastered: 4 });
  });

  it('applies the imported tower level to known crop times in the same import', () => {
    st().importState({ towerLevel: 12, cropTimes: [{ item: 'Rice', growMinutes: 9999 }] });
    expect(st().cropTimes.find((c) => c.item === 'Rice')!.growMinutes).toBe(1440);
  });

  it('migrates the old "Beets" crop to "Beet" and keeps the standard Beet time', () => {
    st().importState({ cropTimes: [{ item: 'Beets', growMinutes: 1 }] });
    expect(st().cropTimes.some((c) => c.item === 'Beets')).toBe(false);
    const beet = st().cropTimes.filter((c) => c.item === 'Beet');
    expect(beet).toHaveLength(1);
    expect(beet[0].growMinutes).toBe(2592);
  });

  it('overrides saved times for known crops but keeps custom crops', () => {
    st().importState({ cropTimes: [{ item: 'Corn', growMinutes: 1 }, { item: 'Moon Melon', growMinutes: 33 }] });
    expect(st().cropTimes.find((c) => c.item === 'Corn')!.growMinutes).toBe(38.4);
    expect(st().cropTimes.find((c) => c.item === 'Moon Melon')!.growMinutes).toBe(33);
  });

  it('merges mastery progress and Borgen shops rather than replacing them', () => {
    st().setMasteryProgress('Corn', 5);
    st().importState({ masteryProgress: { Wheat: 7 }, borgenShops: { camp: { items: [], currency: 'Ancient Coins', capturedAt: 'x' } } });
    st().importState({ borgenShops: { mercantile: { items: [], currency: 'Borgen Bucks', capturedAt: 'y' } } });
    expect(st().masteryProgress).toEqual({ Corn: 5, Wheat: 7 });
    expect(Object.keys(st().borgenShops).sort()).toEqual(['camp', 'mercantile']);
  });

  it('replaces mastery levels wholesale', () => {
    st().setMasteryLevel('Corn', 2);
    st().importState({ masteryLevels: { Wheat: 1 } });
    expect(st().masteryLevels).toEqual({ Wheat: 1 });
  });
});

describe('mastery progress', () => {
  it('sets one item, merging keeps others and overwrites matching keys', () => {
    st().setMasteryProgress('Corn', 10);
    st().mergeMasteryProgress({ Wheat: 20, Corn: 30 });
    expect(st().masteryProgress).toEqual({ Corn: 30, Wheat: 20 });
  });

  it('replace drops anything not in the new data', () => {
    st().setMasteryProgress('Corn', 10);
    st().replaceMasteryProgress({ Wheat: 1 });
    expect(st().masteryProgress).toEqual({ Wheat: 1 });
    st().replaceMasteryProgress({});
    expect(st().masteryProgress).toEqual({});
  });
});

describe('resetAll', () => {
  it('returns every field to its default', () => {
    st().setQuestStatus('a', 'active');
    st().setInventoryItem('Apple', 3);
    st().setTowerLevel(50);
    st().setPlotCount(5);
    st().setNpcLevel('Thomas', 9);
    st().setMasteryProgress('Corn', 1);
    st().setMasteryLevel('Corn', 1);
    st().setGrowQueue([{ item: 'Corn', grows: 1 }]);
    st().setQuestNote('a', 'n');
    st().setPinnedQuestline('P');
    st().resetAll();
    expect(st()).toMatchObject({
      questStatuses: {}, inventory: {}, plotCount: 36, inventoryMax: 654, craftingRecipes: {}, growQueue: [],
      questNotes: {}, pinnedQuestline: null, towerLevel: 0, trackedQuestline: 'A Towering Investment',
      mastered: 0, grandMastered: 0, megaMastered: 0, craftworksSlots: 5, inventoryGoal: 1000,
      dailyGain: 14, dailyResetTime: '00:00', masteryLevels: {}, masteryProgress: {}, borgenShops: {},
    });
    expect(st().player.npcLevels).toEqual({});
    expect(st().player.farmingLv).toBe(1);
    expect(st().cropTimes).toEqual(cropTimesForTower(0));
  });

  it('does not leak the default player object between resets', () => {
    st().setNpcLevel('Thomas', 9);
    st().resetAll();
    expect(st().player.npcLevels.Thomas).toBeUndefined();
  });
});
