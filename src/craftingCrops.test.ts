import { describe, expect, it } from 'vitest';
import { craftingCropNeeds } from './craftingCrops';
import type { Quest } from './types';

const quest = (id: string, name: string, itemsRequired: string, questline = 'Line'): Quest => ({
  id, name, itemsRequired, questline,
  npc: '', requiredNpcLevel: 0, rewardItems: '', startDate: '', endDate: '',
  farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0,
} as Quest);

const recipes = new Map([
  ['pizza', { ingredients: [{ item: 'Tomato', quantity: 2 }, { item: 'Flour', quantity: 1 }] }],
  ['salsa', { ingredients: [{ item: 'Tomato', quantity: 3 }, { item: 'Pepper', quantity: 1 }] }],
]);
const crops = [
  { item: 'Tomato', growMinutes: 60 },
  { item: 'Pepper', growMinutes: 30 },
];

describe('craftingCropNeeds', () => {
  it('counts only active and next-up quests', () => {
    const active = [quest('1', 'Pizza Party', '2x Pizza')];
    const nextUp = [quest('2', 'Salsa Night', '1x Salsa')];
    const result = craftingCropNeeds(active, nextUp, {}, crops, 4, recipes);
    // Tomato: 2*2 (active) + 3*1 (next up) = 7; Pepper: 1 (next up only)
    expect(result).toEqual([
      { item: 'Tomato', have: 0, totalNeeded: 7, grows: 2, growMinutes: 60, totalMinutes: 120, priority: 'active', quests: ['Pizza Party', 'Salsa Night'], activeCount: 1, nextupCount: 1,
        breakdown: [{ quest: 'Pizza Party', tier: 'active', need: 4 }, { quest: 'Salsa Night', tier: 'nextup', need: 3 }] },
      { item: 'Pepper', have: 0, totalNeeded: 1, grows: 1, growMinutes: 30, totalMinutes: 30, priority: 'nextup', quests: ['Salsa Night'], activeCount: 0, nextupCount: 1,
        breakdown: [{ quest: 'Salsa Night', tier: 'nextup', need: 1 }] },
    ]);
  });

  it('drops crops already covered by inventory', () => {
    const active = [quest('1', 'Pizza Party', '1x Pizza')];
    expect(craftingCropNeeds(active, [], { Tomato: 5 }, crops, 4, recipes)).toEqual([]);
  });

  it('skips items that are themselves crops or have no recipe', () => {
    const active = [quest('1', 'Raw', '10x Tomato; 3x Mystery')];
    expect(craftingCropNeeds(active, [], {}, crops, 4, recipes)).toEqual([]);
  });

  it('does not double count a quest that is both active and next up', () => {
    const q = quest('1', 'Pizza Party', '1x Pizza');
    const [tomato] = craftingCropNeeds([q], [q], {}, crops, 4, recipes);
    expect(tomato).toMatchObject({ totalNeeded: 2, priority: 'active', quests: ['Pizza Party'], activeCount: 1, nextupCount: 0 });
  });

  it('counts each quest once even when it needs the crop for two items', () => {
    const active = [quest('1', 'Feast', '1x Pizza; 1x Salsa'), quest('2', 'Lunch', '1x Pizza')];
    const tomato = craftingCropNeeds(active, [], {}, crops, 4, recipes).find(c => c.item === 'Tomato');
    expect(tomato).toMatchObject({
      item: 'Tomato', totalNeeded: 7, activeCount: 2, nextupCount: 0,
      breakdown: [{ quest: 'Feast', tier: 'active', need: 5 }, { quest: 'Lunch', tier: 'active', need: 2 }],
    });
  });
});
