import { describe, expect, it } from 'vitest';
import {
  forQuests, questsNeeding, isCookingItem, doNowNeeds, craftNeeds, craftGrowQuests, cookingHints, helpRequestHints,
  COOKING_UNLOCKS, HELP_REQUEST_NPCS,
} from './dashboardNeeds';
import type { DashboardCtx } from './dashboardNeeds';
import type { Recipe } from './recipeMap';
import type { PlayerProfile, Quest } from './types';
import { PET_ONLY_ITEMS, isFarmableItem } from './data/bottlenecks';
import towerLevels from './data/tower-levels.json';

const recipe = (name: string, ingredients: [string, number][]): Recipe =>
  ({ id: name, name, ingredients: ingredients.map(([item, quantity]) => ({ item, quantity })) });
const recipeMap = new Map<string, Recipe>([
  ['board', recipe('Board', [['Wood', 2]])],
  ['box', recipe('Box', [['Board', 2], ['Nails', 1]])],
  ['crate', recipe('Crate', [['Box', 1], ['Carrot', 3], ['Rope', 1]])],
  ['stew', recipe('Stew', [['Cooking Pot', 1], ['Carrot', 2]])],
  ['carrot', recipe('Carrot', [['Seed', 1]])],
  ['rope', recipe('Rope', [['Twine', 1]])],
  ['lucky box', recipe('Lucky Box', [['Gold Feather', 1]])],
]);
const stub = (over: Partial<Quest> = {}): Quest => ({
  id: 'stub', name: 'Stub', npc: 'Thomas', requiredNpcLevel: 0, itemsRequired: '', rewardItems: '', questline: 'Line',
  startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0, ...over,
});
const ctx = (over: Partial<DashboardCtx> = {}): DashboardCtx => ({
  inventory: {}, cropTimes: [{ item: 'Carrot', growMinutes: 10 }, { item: 'Pea', growMinutes: 5 }],
  plotCount: 4, inventoryMax: 100, recipeMap, towerLevel: 0, ...over,
});
const PET_ONLY = [...PET_ONLY_ITEMS].find((i) => !isFarmableItem(i, []))!;
const player = (over: Partial<PlayerProfile> = {}): PlayerProfile => ({
  farmingLv: 1, fishingLv: 1, craftingLv: 1, exploringLv: 1, cookingLv: 1, miningLv: 1, npcLevels: {}, ...over,
});

describe('forQuests', () => {
  it('names up to three unique quests and counts the rest', () => {
    expect(forQuests(['A', 'B', 'A'])).toBe('for A, B');
    expect(forQuests(['A', 'B', 'C', 'D', 'E'])).toBe('for A, B, C +2 more');
    expect(forQuests(['A', 'B'], 1)).toBe('for A +1 more');
  });
});

describe('questsNeeding', () => {
  it('finds quests that need an item, ignoring case', () => {
    const quests = [stub({ name: 'One', itemsRequired: '2x Wood' }), stub({ name: 'Two', itemsRequired: '1x Stone' })];
    expect(questsNeeding('wood', quests)).toEqual(['One']);
  });
});

describe('isCookingItem', () => {
  it('is true only for recipes that need a Cooking Pot', () => {
    expect(isCookingItem(recipeMap.get('stew'))).toBe(true);
    expect(isCookingItem(recipeMap.get('board'))).toBe(false);
    expect(isCookingItem(undefined)).toBe(false);
  });
});

describe('doNowNeeds', () => {
  it('lists quests ready to turn in', () => {
    const ready = stub({ id: 'r', itemsRequired: '2x Wood' });
    const notYet = stub({ id: 'n', itemsRequired: '5x Wood' });
    expect(doNowNeeds([ready, notYet], [], ctx({ inventory: { Wood: 2 } })).readyToTurnIn).toEqual([ready]);
  });

  it('lists items you can craft now from direct ingredients, within the inventory cap', () => {
    const quests = [
      stub({ itemsRequired: '3x Board; 1x Box' }),
      stub({ itemsRequired: '1x Board; 500x Crate; 1x Wood; 1x Mystery' }),
    ];
    const out = doNowNeeds(quests, [], ctx({ inventory: { Wood: 9, Board: 1, Nails: 0 } }));
    expect(out.craftNowItems).toEqual([{ item: 'Board', deficit: 3, totalNeeded: 4 }]);
  });

  it('lists crops to grow for active quests, then next-up ones not already listed, quickest first', () => {
    const active = [stub({ itemsRequired: '9x Carrot; 500x Pea' })];
    const next = [stub({ itemsRequired: '4x Pea; 2x Carrot; 500x Carrot; 1x Wood' }), stub({ itemsRequired: '1x Pea' })];
    const out = doNowNeeds(active, next, ctx({ inventory: { Carrot: 1, Pea: 4 } }));
    expect(out.cropItems).toEqual([
      { item: 'Carrot', have: 1, totalNeeded: 9, grows: 2, growMinutes: 10, totalMinutes: 20, priority: 'active' },
      { item: 'Pea', have: 4, totalNeeded: 5, grows: 1, growMinutes: 5, totalMinutes: 5, priority: 'nextup' },
    ]);
    const twoActive = doNowNeeds([stub({ itemsRequired: '9x Carrot; 9x Pea' })], [], ctx());
    expect(twoActive.cropItems.map((c) => c.item)).toEqual(['Pea', 'Carrot']);
    const mixed = doNowNeeds([stub({ itemsRequired: '99x Carrot' })], [stub({ itemsRequired: '1x Pea' }), stub({ itemsRequired: '1x Seed' })],
      ctx({ cropTimes: [{ item: 'Seed', growMinutes: 1 }, { item: 'Pea', growMinutes: 5 }, { item: 'Carrot', growMinutes: 10 }] }));
    expect(mixed.cropItems.map((c) => c.item)).toEqual(['Carrot', 'Seed', 'Pea']);
    const mixedReversed = doNowNeeds([stub({ itemsRequired: '99x Carrot' })], [stub({ itemsRequired: '1x Seed; 1x Pea' })],
      ctx({ cropTimes: [{ item: 'Pea', growMinutes: 5 }, { item: 'Seed', growMinutes: 1 }, { item: 'Carrot', growMinutes: 10 }] }));
    expect(mixedReversed.cropItems.map((c) => c.item)).toEqual(['Carrot', 'Seed', 'Pea']);
  });

  it('counts rare and pet-only bottlenecks by active and next-up quests, skipping crops', () => {
    const a1 = stub({ id: 'a1', itemsRequired: `1x Gold Feather; 3x ${PET_ONLY}; 1x Wood` });
    const a2 = stub({ id: 'a2', itemsRequired: '2x Gold Feather; 1x Carrot' });
    const n1 = stub({ id: 'n1', itemsRequired: `1x ${PET_ONLY}; 1x Gold Leaf` });
    const out = doNowNeeds([a1, a2], [n1], ctx({ inventory: { [PET_ONLY]: 1 } }));
    expect(out.bottlenecks.map(({ item, activeCount, nextupCount, need, location }) => [item, activeCount, nextupCount, need, location])).toEqual([
      ['Gold Feather', 2, 0, 2, 'Forest / Misty Forest / Mt. Banon'],
      [PET_ONLY, 1, 0, 3, 'Pet drops'],
      ['Gold Leaf', 0, 1, 1, 'Forest'],
    ]);
    const crop = doNowNeeds([stub({ itemsRequired: `1x ${PET_ONLY}` })], [], ctx({ cropTimes: [{ item: PET_ONLY, growMinutes: 1 }] }));
    expect(crop.bottlenecks).toEqual([]);
  });

  it('notes the Tower level that rewards a bottleneck item', () => {
    const row = (towerLevels as { level: number; items: { item: string }[] }[])
      .find((r) => r.items.some((i) => i.item === 'Gold Feather'))!;
    const out = doNowNeeds([stub({ itemsRequired: '1x Gold Feather' })], [], ctx({ towerLevel: row.level - 1 }));
    expect(out.bottlenecks[0].towerLv).toEqual({ level: row.level, levelsAway: 1 });
  });

  it('adds Honey and Cutlass temple runs, pluralised', () => {
    const a = stub({ id: 'a', itemsRequired: '1x Honey; 1x Cutlass' });
    const n = stub({ id: 'n', itemsRequired: '999x Honey; 1x Cutlass' });
    const out = doNowNeeds([a], [n], ctx());
    const honey = out.bottlenecks.find((b) => b.item === 'Honey')!;
    const cutlass = out.bottlenecks.find((b) => b.item === 'Cutlass')!;
    expect(honey).toMatchObject({ activeCount: 1, nextupCount: 1, need: 999, have: 0 });
    expect(honey.location).toMatch(/^Honey Temple · \d+ runs$/);
    expect(cutlass).toMatchObject({ activeCount: 1, nextupCount: 1, need: 1, location: 'Cutlass Temple · 1 run' });
    expect(doNowNeeds([a], [], ctx({ inventory: { Honey: 1, Cutlass: 1 } })).bottlenecks).toEqual([]);
  });

  it('keeps the ten most-needed bottlenecks', () => {
    const rare = ['Gold Feather', 'Gold Leaf', 'Model Ship', 'Skull Coin', 'Tea Leaves', 'Horned Beetle', 'Lima Bean', 'Spider', 'Orange Gecko', 'Dragon Skull', 'Bacon'];
    const out = doNowNeeds([stub({ itemsRequired: rare.map((r) => `1x ${r}`).join('; ') })], [stub({ itemsRequired: '1x Diamond' })], ctx());
    expect(out.bottlenecks).toHaveLength(10);
    expect(out.bottlenecks.some((b) => b.item === 'Diamond')).toBe(false);
  });

  it('lists gold fish by name with the largest need', () => {
    const out = doNowNeeds(
      [stub({ itemsRequired: '2x Gold Trout; 1x Gold Drum' })],
      [stub({ itemsRequired: '5x Gold Trout; 1x Gold Boot' })],
      ctx({ inventory: { 'Gold Boot': 1 } }),
    );
    expect(out.goldFishNeeds).toEqual([
      { item: 'Gold Drum', have: 0, need: 1, location: 'Small Pond' },
      { item: 'Gold Trout', have: 0, need: 5, location: 'Farm Pond' },
    ]);
  });
});

describe('craftNeeds', () => {
  const active = [stub({ name: 'A1', itemsRequired: '2x Box; 1x Board; 1x Stew' }), stub({ name: 'A2', itemsRequired: '1x Box' })];
  const next = [
    stub({ name: 'N1', itemsRequired: '1x Box; 1x Crate; 2x Rope; 1x Carrot; 1x Lucky Box; 500x Board; 1x Stew; 1x Wood' }),
  ];

  it('lists crafts ready first, then active before next-up, then by name, with their ingredients', () => {
    const out = craftNeeds(active, next, ctx({ inventory: { Wood: 2, Board: 1, 'Gold Feather': 1 } }), false);
    expect(out.map((c) => [c.item, c.readiness, c.priority])).toEqual([
      ['Lucky Box', 'now', 'nextup'],
      ['Box', 'soon', 'active'],
      ['Crate', 'soon', 'nextup'],
    ]);
    expect(out[1]).toMatchObject({ deficit: 3, totalNeeded: 3, quests: ['A1', 'A2'] });
    expect(out[1].ingredients).toEqual([
      { item: 'Board', needed: 6, have: 1, ready: false },
      { item: 'Nails', needed: 3, have: 0, ready: false },
    ]);
  });

  it('lists only cooking recipes in cooking mode, crops and rope included', () => {
    const out = craftNeeds(active, next, ctx({ inventory: { 'Cooking Pot': 1, Carrot: 2 } }), true);
    expect(out).toEqual([{
      item: 'Stew', deficit: 1, totalNeeded: 1, priority: 'active', quests: ['A1'], readiness: 'now',
      ingredients: [{ item: 'Cooking Pot', needed: 1, have: 1, ready: true }, { item: 'Carrot', needed: 2, have: 2, ready: true }],
    }]);
  });

  it('puts active before next-up when readiness matches', () => {
    const out = craftNeeds([stub({ itemsRequired: '1x Crate' })], [stub({ itemsRequired: '1x Box' })], ctx(), false);
    expect(out.map((c) => c.item)).toEqual(['Crate', 'Box']);
    const flipped = craftNeeds([stub({ itemsRequired: '1x Box' })], [stub({ itemsRequired: '1x Crate' })], ctx(), false);
    expect(flipped.map((c) => c.item)).toEqual(['Box', 'Crate']);
    expect(craftNeeds([stub({ itemsRequired: '500x Box' })], [], ctx(), false)).toEqual([]);
    const orders = [
      ['1x Lucky Box', '1x Box'], ['1x Box', '1x Lucky Box'], ['1x Crate', '1x Box; 1x Lucky Box'], ['1x Box; 1x Lucky Box', '1x Crate'],
    ];
    for (const [a, n] of orders) {
      const out = craftNeeds([stub({ itemsRequired: a })], [stub({ itemsRequired: n })], ctx({ inventory: { 'Gold Feather': 1 } }), false);
      expect(out[0].readiness).toBe('now');
      expect(out.slice(1).map((r) => r.readiness)).not.toContain('now');
    }
    const sameTier = craftNeeds([stub({ itemsRequired: '1x Crate; 1x Box' })], [], ctx(), false);
    expect(sameTier.map((c) => c.item)).toEqual(['Box', 'Crate']);
  });
});

describe('craftGrowQuests', () => {
  const cropTimes = [{ item: 'Carrot', growMinutes: 10 }, { item: 'Seed', growMinutes: 3 }];
  const c = (over: Partial<DashboardCtx> = {}) => ctx({ cropTimes, ...over });

  it('breaks a quest into crafts (with one nested level) and crops, closest to ready first', () => {
    const q1 = stub({ id: 'q1', itemsRequired: '1x Box; 5x Carrot; 1x Crate' });
    const q2 = stub({ id: 'q2', itemsRequired: '2x Board' });
    const out = craftGrowQuests([q1, q2], c({ inventory: { Carrot: 1, Board: 1, Nails: 1, Wood: 1 } }));
    expect(out.map((r) => [r.quest.id, r.pctReady])).toEqual([['q2', 0.5], ['q1', expect.any(Number)]]);
    expect(out[1].pctReady).toBeLessThan(0.5);
    const first = out[1];
    expect(first.cropItems).toEqual([{ item: 'Carrot', have: 1, need: 5, grows: 1, growMinutes: 10, totalMinutes: 10 }]);
    const box = first.craftItems.find((i) => i.item === 'Box')!;
    expect(box.ingredients).toEqual([
      { item: 'Board', have: 1, needed: 2, ready: false, subIngredients: [{ item: 'Wood', have: 1, needed: 2, ready: false }] },
      { item: 'Nails', have: 1, needed: 1, ready: true },
    ]);
    const crate = first.craftItems.find((i) => i.item === 'Crate')!;
    expect(crate.ingredients).toEqual([
      { item: 'Box', have: 0, needed: 1, ready: false, subIngredients: [
        { item: 'Board', have: 1, needed: 2, ready: false },
        { item: 'Nails', have: 1, needed: 1, ready: true },
      ] },
      { item: 'Carrot', have: 1, needed: 3, ready: false, grows: 1, growMinutes: 10, totalMinutes: 10 },
      { item: 'Rope', have: 0, needed: 1, ready: false, subIngredients: [{ item: 'Twine', have: 0, needed: 1, ready: false }] },
    ]);
    expect(first.closeToReady).toBe(false);
  });

  it('adds grow times to crop sub-ingredients and leaves unknown ingredients bare', () => {
    const recipes = new Map([...recipeMap, ['jar', recipe('Jar', [['Glass', 1], ['Mix', 1]])], ['mix', recipe('Mix', [['Seed', 4], ['Salt', 1]])]]);
    const [row] = craftGrowQuests([stub({ itemsRequired: '1x Jar' })], c({ recipeMap: recipes }));
    expect(row.craftItems[0].ingredients).toEqual([
      { item: 'Glass', have: 0, needed: 1, ready: false, subIngredients: undefined },
      { item: 'Mix', have: 0, needed: 1, ready: false, subIngredients: [
        { item: 'Seed', have: 0, needed: 4, ready: false, grows: 1, growMinutes: 3, totalMinutes: 3 },
        { item: 'Salt', have: 0, needed: 1, ready: false },
      ] },
    ]);
  });

  it('marks a quest close to ready at 75%', () => {
    const [row] = craftGrowQuests([stub({ itemsRequired: '4x Carrot' })], c({ inventory: { Carrot: 3 } }));
    expect(row).toMatchObject({ pctReady: 0.75, closeToReady: true });
  });

  it('skips quests that are empty, over the cap, ready, or have nothing to craft or grow', () => {
    const skipped = [
      stub({ itemsRequired: '' }),
      stub({ itemsRequired: '500x Carrot' }),
      stub({ itemsRequired: '1x Wood' }),
      stub({ itemsRequired: '2x Stone' }),
    ];
    expect(craftGrowQuests(skipped, c({ inventory: { Wood: 1 } }))).toEqual([]);
  });

  it('skips quests blocked by a rare item, directly or deep in a recipe', () => {
    const direct = stub({ itemsRequired: '1x Board; 1x Gold Feather' });
    const nested = stub({ itemsRequired: '1x Lucky Box' });
    expect(craftGrowQuests([direct, nested], c())).toEqual([]);
    const held = craftGrowQuests([nested], c({ inventory: { 'Gold Feather': 1 } }));
    expect(held).toHaveLength(1);
    expect(held[0].pctReady).toBe(1);
  });

  it('keeps a quest whose only missing non-craft item is an ordinary one', () => {
    const [row] = craftGrowQuests([stub({ itemsRequired: '1x Board; 1x Stone; 1x Carrot' })], c());
    expect(row.pctReady).toBe(0);
    expect(row.cropItems).toEqual([{ item: 'Carrot', have: 0, need: 1, grows: 1, growMinutes: 10, totalMinutes: 10 }]);
  });

  it('counts a quest with nothing measurable as fully ready', () => {
    const recipes = new Map([['free', recipe('Free', [])]]);
    const [row] = craftGrowQuests([stub({ itemsRequired: '1x Free' })], c({ recipeMap: recipes }));
    expect(row.pctReady).toBe(1);
  });
});

describe('cookingHints', () => {
  it('lists locked recipes with loved items you hold', () => {
    const out = cookingHints(player({ cookingLv: 20, npcLevels: { Holger: 40 } }), { Milk: 95, Glass: 1, 'Glass Orb': 100 }, 100);
    expect(out.map((h) => h.recipe)).toEqual(COOKING_UNLOCKS.slice(1).map((u) => u.recipe));
    const lorn = out[0];
    expect(lorn).toMatchObject({ npcLv: 0, cookingLv: 20, npcMet: false, cookingMet: false });
    expect(lorn.lovedItemStats.slice(0, 2)).toEqual([
      { item: 'Glass Orb', have: 100, atMax: true, nearMax: true },
      { item: 'Milk', have: 95, atMax: false, nearMax: true },
    ]);
  });

  it('handles a zero inventory cap and a missing cooking level', () => {
    const p = { ...player(), cookingLv: undefined } as unknown as PlayerProfile;
    const [first] = cookingHints(p, {}, 0);
    expect(first.cookingLv).toBe(0);
    expect(first.lovedItemStats[0]).toMatchObject({ atMax: true, nearMax: false });
  });
});

describe('helpRequestHints', () => {
  it('lists NPCs below their next help request, closest first', () => {
    const npcLevels = Object.fromEntries(HELP_REQUEST_NPCS.map((n) => [n.npc, n.nextHelpLv]));
    const out = helpRequestHints(
      player({ npcLevels: { ...npcLevels, Buddy: 85, Geist: 5 } }),
      { Apple: 250, Pear: 10 }, 250,
      new Map([['Buddy', ['Apple', 'Pear', 'Plum']]]),
    );
    expect(out.map((h) => [h.npc, h.gap])).toEqual([['Buddy', 5], ['Geist', 20]]);
    expect(out[0].lovedItemStats).toEqual([
      { item: 'Apple', have: 250, atMax: true, nearMax: true },
      { item: 'Pear', have: 10, atMax: false, nearMax: false },
      { item: 'Plum', have: 0, atMax: false, nearMax: false },
    ]);
    expect(out[1].lovedItemStats).toEqual([]);
  });

  it('defaults to the real NPC loved items', () => {
    expect(helpRequestHints(player(), {}, 100)).toHaveLength(HELP_REQUEST_NPCS.length);
  });
});
