import { describe, expect, it } from 'vitest';
import {
  getItemTierData, collectingTier, craftUsage, craftFirst, itemTiers, remainingNeeds, gatherHint, baseMaterials,
  locationGroups, rankFocusQuestlines, otherLineRewards, nextBlocked, itemsGatheredPct, overCapItems,
  focusBottlenecks, filterQuests,
} from './questFocus';
import type { ItemData } from './questFocus';
import type { Recipe } from './recipeMap';
import type { PlayerProfile, Quest, QuestStatus } from './types';
import { allQuests } from './data/quests';
import { PET_ONLY_ITEMS, isFarmableItem } from './data/bottlenecks';

const recipe = (name: string, ingredients: [string, number][]): Recipe =>
  ({ id: name, name, ingredients: ingredients.map(([item, quantity]) => ({ item, quantity })) });
const recipes = new Map<string, Recipe>([
  ['board', recipe('Board', [['Wood', 2]])],
  ['plank box', recipe('Plank Box', [['Board', 3], ['Nails', 1]])],
  ['honey', recipe('Honey', [['Radish', 1]])],
]);
const locations = {
  Trout: [{ name: 'Farm Pond', type: 'fishing', rate: 4 }, { name: 'Lake', type: 'fishing', rate: 2 }],
  Feather: [{ name: 'Forest', type: 'explore', rate: 10 }],
  Ore: [{ name: 'Mine', type: 'mining' }],
  Egg: [{ name: 'Coop', type: 'farming' }],
};
const crops = [{ item: 'Carrot', growMinutes: 10 }, { item: 'Pea', growMinutes: 5 }];
const tier = (item: string, quantity: number, inventory: Record<string, number> = {}, plots = 4) =>
  getItemTierData(item, quantity, inventory, crops, plots, recipes, locations);

const npcLevels = Object.fromEntries(allQuests.map((q) => [q.npc, 999]));
const maxed: PlayerProfile = { farmingLv: 999, fishingLv: 999, craftingLv: 999, exploringLv: 999, cookingLv: 999, miningLv: 999, npcLevels };
const novice: PlayerProfile = { farmingLv: 1, fishingLv: 1, craftingLv: 1, exploringLv: 1, cookingLv: 1, miningLv: 1, npcLevels: {} };
const stub = (over: Partial<Quest> = {}): Quest => ({
  id: 'stub', name: 'Stub', npc: 'Thomas', requiredNpcLevel: 0, itemsRequired: '', rewardItems: '', questline: 'Line',
  startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0, ...over,
});
const qs = (quest: Quest, status = 'active') => ({ quest, status });
const PET_ONLY = [...PET_ONLY_ITEMS].find((i) => !isFarmableItem(i, []))!;

describe('getItemTierData', () => {
  it('marks an item done once you hold enough, with nothing left to make', () => {
    const d = tier('Wood', 5, { Wood: 7 });
    expect(d).toMatchObject({ have: 7, deficit: 0, pct: 1, done: true, directIngredients: null, rawMaterials: null, grows: null });
    expect(d.isCraftNow).toBe(false);
  });

  it('treats a zero quantity as fully gathered', () => {
    expect(tier('Wood', 0).pct).toBe(1);
  });

  it('can craft now when every direct ingredient is held', () => {
    const d = tier('Board', 4, { Board: 1, Wood: 6 });
    expect(d.deficit).toBe(3);
    expect(d.directIngredients).toEqual(new Map([['Wood', 6]]));
    expect(d).toMatchObject({ isDirectCraftNow: true, isRawCraftNow: false, isCraftNow: true });
  });

  it('can craft from raw materials when an intermediate is missing', () => {
    const d = tier('Plank Box', 1, { Wood: 6, Nails: 1 });
    expect(d.rawMaterials).toEqual(new Map([['Wood', 6], ['Nails', 1]]));
    expect(d).toMatchObject({ isDirectCraftNow: false, isRawCraftNow: true, isCraftNow: true });
  });

  it('cannot craft when raw materials are short', () => {
    expect(tier('Plank Box', 1, { Wood: 1 })).toMatchObject({ isDirectCraftNow: false, isRawCraftNow: false });
  });

  it('works out grows and seeds to buy for a crop, counting seeds you hold', () => {
    const d = tier('carrot', 10, { 'carrot Seeds': 3 }, 4);
    expect(d).toMatchObject({ grows: 3, totalTime: 30, seedsHave: 3, seedsToBuy: 9 });
    expect(tier('Carrot', 4, { 'Carrot Seeds': 50 }, 4).seedsToBuy).toBe(0);
    expect(tier('Carrot', 1, { Carrot: 1 })).toMatchObject({ grows: null, totalTime: null, seedsHave: 0, seedsToBuy: 0 });
  });

  it('plans Honey temple runs and ignores its recipe', () => {
    const d = tier('Honey', 25, { Radish: 2 });
    expect(d.recipe).toBeUndefined();
    expect(d.honey).not.toBeNull();
    expect(d.honeyRadishHave).toBe(2);
    expect(d.honeyGrows).toBeGreaterThan(0);
    expect(tier('Honey', 1, { Honey: 1 })).toMatchObject({ honey: null, honeyRadishHave: 0, honeyGrows: 0 });
  });

  it('plans Cutlass temple runs', () => {
    const d = tier('Cutlass', 2, { 'Tribal Staff': 4 });
    expect(d.cutlass).not.toBeNull();
    expect(d.cutlassStaffHave).toBe(4);
    expect(tier('Cutlass', 1, { Cutlass: 1 })).toMatchObject({ cutlass: null, cutlassStaffHave: 0 });
  });

  it('lists drop locations by type', () => {
    expect(tier('Trout', 5)).toMatchObject({ fishingSources: ['Farm Pond', 'Lake'], exploreSources: [], miningSources: [], farmingSources: [] });
  });

  it('defaults to the real recipe and location data', () => {
    const d = getItemTierData('Board', 1, {}, [], 1);
    expect(d.recipe?.name).toBe('Board');
  });
});

describe('collectingTier', () => {
  it('groups by temple, then fishing, explore, mining, farming, then other', () => {
    expect(collectingTier(tier('Honey', 5))).toBe('temple');
    expect(collectingTier(tier('Cutlass', 5))).toBe('temple');
    expect(collectingTier(tier('Trout', 5))).toBe('fishing');
    expect(collectingTier(tier('Feather', 5))).toBe('explore');
    expect(collectingTier(tier('Ore', 5))).toBe('mining');
    expect(collectingTier(tier('Egg', 5))).toBe('farming');
    expect(collectingTier(tier('Mystery', 5))).toBe('collecting');
  });
});

describe('craftUsage and craftFirst', () => {
  it('lists which queued crafts each crafted ingredient is for, and makes those first', () => {
    const box = tier('Plank Box', 2);
    const board = tier('Board', 2);
    const wood = tier('Wood', 2);
    const usedBy = craftUsage([box, board, wood]);
    expect(usedBy).toEqual(new Map([['Board', ['Plank Box']]]));
    expect(craftFirst([box, board], usedBy).map((d) => d.item)).toEqual(['Board', 'Plank Box']);
    expect(craftFirst([board, box], usedBy).map((d) => d.item)).toEqual(['Board', 'Plank Box']);
  });

  it('ignores a recipe that lists itself', () => {
    const self = { ...tier('Board', 1), recipe: recipe('Board', [['Board', 1]]) } as ItemData;
    expect(craftUsage([self]).size).toBe(0);
  });
});

describe('itemTiers', () => {
  it('splits items into each tier', () => {
    const inv = { Wood: 100, Nails: 5, Gem: 9 };
    const t = itemTiers([
      tier('Gem', 3, inv), tier('Board', 2, inv), tier('Plank Box', 1, inv), tier('Plank Box', 5, {}),
      tier('Carrot', 9, inv), tier('Pea', 9, inv), tier('Honey', 5, inv), tier('Trout', 2, inv),
    ]);
    expect(t.done.map((d) => d.item)).toEqual(['Gem']);
    expect(t.directCraft.map((d) => d.item)).toEqual(['Board']);
    expect(t.rawCraft.map((d) => d.item)).toEqual(['Plank Box']);
    expect(t.craftingQueue.map((d) => d.quantity)).toEqual([5]);
    expect(t.crops.map((d) => d.item)).toEqual(['Pea', 'Carrot']);
    expect(t.collecting.map((d) => d.item)).toEqual(['Honey', 'Trout']);
    expect(t.usedBy.get('Board')).toEqual(['Plank Box', 'Plank Box']);
  });
});

describe('remainingNeeds', () => {
  it('adds up items from quests that are not completed', () => {
    const need = remainingNeeds([
      qs(stub({ itemsRequired: '2x Wood; Stone' })),
      qs(stub({ itemsRequired: '3x Wood' }), 'locked'),
      qs(stub({ itemsRequired: '50x Wood' }), 'completed'),
    ]);
    expect(need).toEqual(new Map([['Wood', 5], ['Stone', 1]]));
  });
});

describe('gatherHint', () => {
  it('uses the best-rate drop location with an estimate', () => {
    expect(gatherHint('Trout', 10, locations)).toBe('Lake · ~20 catches');
  });

  it('falls back to the first location, then the general source hint', () => {
    expect(gatherHint('Egg', 10, locations)).toBe('Coop');
    expect(gatherHint('Gold Feather', 1, {})).toBe('Forest / Misty Forest / Mt. Banon');
    expect(gatherHint('Not A Real Item', 1, {})).toBeNull();
  });

  it('defaults to the real location data', () => {
    expect(typeof gatherHint('Wood', 1)).toBe('string');
  });
});

describe('baseMaterials', () => {
  it('combines raw materials across crafts, biggest shortfall first, and counts stocked ones', () => {
    const items = [tier('Plank Box', 1), tier('Board', 2), tier('Trout', 3)];
    expect(baseMaterials(items, { Nails: 1 })).toEqual({
      short: [{ item: 'Wood', total: 10, have: 0, shortfall: 10 }],
      stocked: 1,
    });
    expect(baseMaterials(items, {}).short.map((r) => r.item)).toEqual(['Wood', 'Nails']);
    expect(baseMaterials([tier('Board', 1), tier('Plank Box', 9)], {}).short.map((r) => r.item)).toEqual(['Wood', 'Nails']);
  });
});

describe('locationGroups', () => {
  it('groups unstocked items by drop location, busiest first and items by name', () => {
    const groups = locationGroups([
      qs(stub({ itemsRequired: '5x Trout; 2x Feather; 1x Egg; 1x Nowhere' })),
      qs(stub({ itemsRequired: '9x Feather' }), 'completed'),
    ], { Egg: 1 }, { ...locations, Feather: [{ name: 'Lake', type: 'fishing', rate: 3 }] });
    expect(groups).toEqual([
      { name: 'Lake', type: 'fishing', items: [{ item: 'Feather', quantity: 2, have: 0, rate: 3 }, { item: 'Trout', quantity: 5, have: 0, rate: 2 }] },
      { name: 'Farm Pond', type: 'fishing', items: [{ item: 'Trout', quantity: 5, have: 0, rate: 4 }] },
    ]);
  });

  it('defaults to the real location data', () => {
    expect(locationGroups([qs(stub({ itemsRequired: '1x Wood' }))], {}).length).toBeGreaterThan(0);
  });
});

describe('rankFocusQuestlines', () => {
  const base = { player: maxed, towerLevel: 0, trackedQuestline: '', inventory: {}, cropTimes: [], inventoryMax: 100 };
  const lineQuests = [
    stub({ id: 'c1', name: 'Clear I', questline: 'Clear', itemsRequired: '1x Wood' }),
    stub({ id: 'a1', name: 'Alpha I', questline: 'Alpha', itemsRequired: '1x Wood' }),
    stub({ id: 'w1', name: 'Wall I', questline: 'Wall', itemsRequired: '1x Wood' }),
    stub({ id: 'w2', name: 'Wall II', questline: 'Wall', itemsRequired: '1x Gold Feather' }),
    stub({ id: 'n1', name: 'Near I', questline: 'Near', itemsRequired: '1x Gold Feather' }),
    stub({ id: 'm1', name: 'Mid I', questline: 'Mid', itemsRequired: '1x Wood' }),
    stub({ id: 'm2', name: 'Mid II', questline: 'Mid', itemsRequired: `1x ${PET_ONLY}` }),
    stub({ id: 'b1', name: 'Big I', questline: 'Big', itemsRequired: '500x Wood' }),
    stub({ id: 'z1', name: 'Zed I', questline: 'Zed', itemsRequired: '500x Wood' }),
    stub({ id: 'x1', name: 'Idle I', questline: 'Idle' }),
    stub({ id: 'none', name: 'Loose', questline: '' }),
  ];
  const statuses: Record<string, QuestStatus> = { c1: 'active', a1: 'active', w1: 'active', n1: 'active', m1: 'active', b1: 'active', z1: 'active', none: 'active' };

  it('puts clear lines first, then most runway, then over-cap lines, each by name', () => {
    const ranked = rankFocusQuestlines({ ...base, questStatuses: statuses }, lineQuests);
    expect(ranked.map((r) => r.name)).toEqual(['Alpha', 'Clear', 'Mid', 'Wall', 'Near', 'Big', 'Zed']);
    expect(ranked.find((r) => r.name === 'Wall')).toEqual({ name: 'Wall', questsUntilBottleneck: 1, blockedByInventory: false });
  });

  it('ranks the same whichever order the lines come in', () => {
    const reversed = rankFocusQuestlines({ ...base, questStatuses: statuses }, [...lineQuests].reverse());
    expect(reversed.map((r) => r.name)).toEqual(['Alpha', 'Clear', 'Mid', 'Wall', 'Near', 'Big', 'Zed']);
  });

  it('counts a stocked bottleneck item as clear', () => {
    const ranked = rankFocusQuestlines({ ...base, questStatuses: { n1: 'active' }, inventory: { 'Gold Feather': 1 } }, lineQuests);
    expect(ranked).toEqual([{ name: 'Near', questsUntilBottleneck: null, blockedByInventory: false }]);
  });

  it('does not treat a crop as a bottleneck', () => {
    const quests = [stub({ id: 'p', questline: 'Peas', itemsRequired: `1x ${PET_ONLY}` })];
    const ranked = rankFocusQuestlines({ ...base, questStatuses: { p: 'active' }, cropTimes: [{ item: PET_ONLY, growMinutes: 1 }] }, quests);
    expect(ranked[0].questsUntilBottleneck).toBeNull();
  });

  it('always includes the tracked line, even when it has nothing left', () => {
    const quests = [stub({ id: 'd', questline: 'Done' })];
    const ranked = rankFocusQuestlines({ ...base, questStatuses: { d: 'completed' }, trackedQuestline: 'Done' }, quests);
    expect(ranked).toEqual([{ name: 'Done', questsUntilBottleneck: null, blockedByInventory: false }]);
  });

  it('defaults to every quest', () => {
    expect(rankFocusQuestlines({ ...base, player: novice, questStatuses: {} })).toEqual([]);
  });
});

describe('otherLineRewards', () => {
  const quests = [
    stub({ id: 't1', name: 'Mine I', questline: 'Mine', rewardItems: '5x Wood' }),
    stub({ id: 'o1', name: 'Other I', questline: 'Other', rewardItems: '2x Wood; 1x Gem' }),
    stub({ id: 'o2', name: 'Other II', questline: 'Other', rewardItems: '9x Wood', farmingLv: 50 }),
    stub({ id: 'o0', name: 'Other 0', questline: 'Other', rewardItems: '7x Gem' }),
    stub({ id: 'q1', name: 'Quiet I', questline: 'Quiet', rewardItems: '1x Wood' }),
    stub({ id: 'nl', name: 'No Line', questline: '', rewardItems: '1x Wood' }),
  ];
  const ctx = { player: novice, towerLevel: 0, trackedQuestline: 'Mine' };

  it('keys rewards of other active lines by item, active quests first, skipping completed ones', () => {
    const map = otherLineRewards({ ...ctx, questStatuses: { t1: 'active', o1: 'active', o0: 'completed', nl: 'active' } }, quests);
    expect(map.get('Wood')).toEqual([
      { questName: 'Other I', questline: 'Other', quantity: 2, isActive: true },
      { questName: 'Other II', questline: 'Other', quantity: 9, isActive: false },
    ]);
    expect(map.get('Gem')).toEqual([{ questName: 'Other I', questline: 'Other', quantity: 1, isActive: true }]);
  });

  it('defaults to every quest', () => {
    expect(otherLineRewards({ ...ctx, questStatuses: {} }).size).toBe(0);
  });
});

describe('nextBlocked', () => {
  const ctx = { player: maxed, questStatuses: {} as Record<string, QuestStatus>, towerLevel: 0 };

  it('describes what holds back the next quest that is not started', () => {
    const quests = [stub({ id: 'a' }), stub({ id: 'b', name: 'Tall', towerLv: 5 })];
    expect(nextBlocked(quests, { ...ctx, questStatuses: { a: 'completed' } }, 'Line')).toEqual({
      quest: quests[1], steps: ["reach Tower 5 (you're at 0)"],
    });
  });

  it('returns nothing when the next quest is open or every quest is started', () => {
    expect(nextBlocked([stub()], ctx, 'Line')).toBeUndefined();
    expect(nextBlocked([stub({ id: 'a' })], { ...ctx, questStatuses: { a: 'active' } }, 'Line')).toBeUndefined();
  });

  it('skips a prerequisite that is already active', () => {
    const withPrereq = allQuests.find((q) => q.prereqId && !q.towerLv)!;
    const prereq = { [withPrereq.prereqId!]: 'active' as QuestStatus };
    expect(nextBlocked([withPrereq], { ...ctx, questStatuses: prereq }, withPrereq.questline)).toBeUndefined();
    expect(nextBlocked([withPrereq], ctx, withPrereq.questline)?.steps[0]).toMatch(/^finish /);
  });
});

describe('itemsGatheredPct', () => {
  it('averages each item equally', () => {
    const quests = [qs(stub({ itemsRequired: '3000x Wood; 2x Gem' })), qs(stub({ itemsRequired: '9x Ore' }), 'completed')];
    expect(itemsGatheredPct(quests, { Gem: 2 })).toBe(50);
    expect(itemsGatheredPct(quests, { Gem: 5, Wood: 6000 })).toBe(100);
  });

  it('is null when nothing is left to gather', () => {
    expect(itemsGatheredPct([qs(stub())], {})).toBeNull();
  });
});

describe('overCapItems', () => {
  it('lists items in the next unfinished quest above the inventory cap', () => {
    const quests = [qs(stub({ itemsRequired: '999x Wood' }), 'completed'), qs(stub({ name: 'Next', itemsRequired: '200x Wood; 5x Gem' }))];
    expect(overCapItems(quests, 100)).toEqual({ quest: 'Next', items: [{ item: 'Wood', quantity: 200 }] });
    expect(overCapItems(quests, 500)).toBeNull();
    expect(overCapItems([quests[0]], 100)).toBeNull();
  });
});

describe('focusBottlenecks', () => {
  it('lists short rare and pet-only items, most quests first, capped at 10', () => {
    const quests = [
      qs(stub({ itemsRequired: `1x Gold Feather; 2x ${PET_ONLY}; 1x Wood` })),
      qs(stub({ itemsRequired: `1x ${PET_ONLY}; 1x Gold Leaf` })),
      qs(stub({ itemsRequired: '5x Gold Leaf' }), 'completed'),
    ];
    const out = focusBottlenecks(quests, { 'Gold Leaf': 1 }, [], 0);
    expect(out.map((e) => [e.item, e.need, e.questCount, e.location])).toEqual([
      [PET_ONLY, 3, 2, 'Pet drops'],
      ['Gold Feather', 1, 1, 'Forest / Misty Forest / Mt. Banon'],
    ]);
  });

  it('skips farmable items and caps the list', () => {
    const rare = ['Gold Feather', 'Gold Leaf', 'Model Ship', 'Skull Coin', 'Tea Leaves', 'Horned Beetle', 'Lima Bean', 'Spider', 'Orange Gecko', 'Dragon Skull', 'Bacon'];
    expect(focusBottlenecks([qs(stub({ itemsRequired: `1x ${PET_ONLY}` }))], {}, [{ item: PET_ONLY, growMinutes: 1 }], 0)).toEqual([]);
    expect(focusBottlenecks([qs(stub({ itemsRequired: rare.map((r) => `1x ${r}`).join('; ') }))], {}, [], 0)).toHaveLength(10);
  });
});

describe('filterQuests', () => {
  const a = qs(stub({ id: 'a', itemsRequired: '10x Wood' }));
  const b = qs(stub({ id: 'b', itemsRequired: '10x Gem' }));
  const empty = qs(stub({ id: 'e' }));
  const later = qs(stub({ id: 'l' }), 'locked');
  const done = qs(stub({ id: 'd' }), 'completed');
  const all = [a, b, empty, later, done];

  it('sorts active quests closest to done first', () => {
    expect(filterQuests(all, 'active', { Gem: 5, Wood: 1 })).toEqual([empty, b, a]);
    expect(filterQuests(all, 'active', { Gem: 5 })).toEqual([empty, b, a]);
  });

  it('lists upcoming and completed quests in order', () => {
    expect(filterQuests(all, 'upcoming', {})).toEqual([later]);
    expect(filterQuests(all, 'completed', {})).toEqual([done]);
  });
});
