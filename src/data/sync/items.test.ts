import { describe, expect, it, vi } from 'vitest';
import { fakeContext } from './fakeContext.ts';
import {
  MAX_RECIPE_ROUNDS, collectImages, cropSeeds, dropLocations, isRecipe, mergeLocations, mergeRecipes, otherSources, round1,
  sortKeys, syncItems, wishes, type ItemPage, type Recipe,
} from './items.ts';
import type { Quest } from './quests.ts';
import fixtures from './fixtures/items.json';

type ItemFixture = keyof typeof fixtures;
const recorded = (slug: ItemFixture) => fixtures[slug].data.farmrpg.items[0] as unknown as ItemPage;
const apple = recorded('apple');

// An item page with nothing on it, for building cases by hand.
const blank = (over: Partial<ItemPage> = {}): ItemPage => ({
  id: 1, name: 'Thing', canBuy: false, buyPrice: 0, canFleaMarket: false, fleaMarketPrice: 0, canCraft: false, canCook: false,
  craftingLevel: 1, cookingLevel: 1, baseYieldMinutes: 0, dropRatesItems: [], recipeItems: [], manualProductions: [],
  npcRewards: [], wishingWellOutputItems: [], templeRewardItems: [], exchangeCenterOutputs: [], skillLevelRewards: [],
  quizRewards: [], passwordItems: [], cardsTrades: [], rewardForQuests: [], towerRewards: [], communityCenterOutputs: [],
  locksmithOutputItems: [], ...over,
});
const asPage = (item: ItemPage) => ({ data: { farmrpg: { items: [{ __typename: 'FarmRPG_Item', ...item }] } } });
const drop = (rate: number | null, location: { name: string; type: string } | null, flags = {}) =>
  ({ rate, dropRates: { location, seed: null, ...flags } });

describe('round1', () => {
  it('rounds to one decimal place', () => {
    expect(round1(1.433)).toBe(1.4);
    expect(round1(72.66)).toBe(72.7);
  });
});

describe('dropLocations', () => {
  it('uses the base rate, falling back to the best modified rate, sorted by rate', () => {
    expect(dropLocations(apple)).toEqual([
      { name: 'Apple Bobbing', type: 'fishing', rate: 1.4 }, // base entry
      { name: 'Whispering Creek', type: 'explore', rate: 72.4 }, // only modified entries
      { name: 'Small Spring', type: 'explore', rate: 72.7 },
    ]);
  });

  it('prefers a base rate over a better modified one', () => {
    const item = { dropRatesItems: [drop(2, { name: 'Pond', type: 'fishing' }, { runecube: true }), drop(5, { name: 'Pond', type: 'fishing' })] };
    expect(dropLocations(item)).toEqual([{ name: 'Pond', type: 'fishing', rate: 5 }]);
  });

  it('skips seeds, other location types and missing or zero rates', () => {
    const item = {
      dropRatesItems: [
        ...recorded('carrot').dropRatesItems, // from seeds, no location
        drop(3, { name: 'Shop', type: 'store' }),
        drop(null, { name: 'Mine', type: 'mining' }),
        drop(0, { name: 'Mine', type: 'mining' }),
        drop(4, { name: 'Mine', type: 'mining' }),
      ],
    };
    expect(dropLocations(item)).toEqual([{ name: 'Mine', type: 'mining', rate: 4 }]);
  });
});

describe('otherSources', () => {
  const now = new Date('2026-12-30T00:00:00Z');

  it('lists every other way to get a recorded item', () => {
    expect(otherSources(apple, new Set(), now)).toEqual([
      { type: 'production', label: 'Orchard (daily)' },
      { type: 'npc', label: 'Charles Horsington III friendship Lv 10 (×25)' },
      { type: 'npc', label: 'Rosalie friendship Lv 20 (×50)' },
      { type: 'npc', label: apple.npcRewards[2] && `${apple.npcRewards[2].npc.name} friendship Lv ${apple.npcRewards[2].level} (×${apple.npcRewards[2].quantity})` },
      { type: 'wishing-well', label: 'Wishing Well: throw Candy (25%)' },
      ...apple.templeRewardItems.map((t) => ({
        type: 'temple',
        label: `Temple: offer ${t.templeReward.inputQuantity.toLocaleString()} ${t.templeReward.inputItem.name} (×${t.quantity})`,
      })),
      { type: 'exchange', label: 'Exchange Center: 100 Arrowhead → 50 (last seen Dec 2026)' }, // newest first
      { type: 'exchange', label: 'Exchange Center: 100 Arrowhead → 50 (last seen May 2022)' },
      { type: 'skill', label: 'Exploring Lv 10 reward (×5)' },
      { type: 'skill', label: 'Exploring Lv 60 reward (×100)' },
      { type: 'quiz', label: 'Getting Started quiz (score 100, ×30)' },
      { type: 'quiz', label: 'Runestones I quiz (score 80, ×50)' },
      { type: 'quiz', label: 'General Studies Trivia quiz (score 80, ×10)' },
      { type: 'password', label: 'Password "snow white" (×5)' },
      { type: 'password', label: 'Password "175000" (×175)' },
      { type: 'password', label: 'Password "charles horsington iii neigh frank" (×5)' },
      ...apple.rewardForQuests.map((r) => ({ type: 'quest', label: `Quest reward: ${r.quest.name} (×${r.quantity})` })),
      { type: 'locksmith', label: 'Locksmith: open Backpack' },
      { type: 'locksmith', label: 'Locksmith: open Treat Bag 04' },
      { type: 'locksmith', label: 'Locksmith: open Gift Basket 01' },
      { type: 'community-center', label: 'Community Center: 6,813,400 4-leaf Clover goal (×100, Aug 2026)' },
      { type: 'community-center', label: 'Community Center: 3,068,700 Axe goal (×100, Jul 2026)' },
      { type: 'community-center', label: 'Community Center: 63,250,600 Stone goal (×100, Mar 2026)' },
      { type: 'tower', label: 'Tower Lv 211 reward (×2,100)' },
      { type: 'tower', label: 'Tower Lv 262 reward (×2,620)' },
      { type: 'tower', label: 'Tower Lv 321 reward (×3,210)' },
    ]);
  });

  it('lists shops with prices', () => {
    expect(otherSources(recorded('iron'), new Set(), now)).toContainEqual({ type: 'shop', label: 'Buy for 50 silver' });
    expect(otherSources(blank({ canFleaMarket: true, fleaMarketPrice: 1500 }), new Set(), now))
      .toEqual([{ type: 'shop', label: 'Flea Market: 1,500 gold' }]);
    expect(otherSources(blank({ canBuy: true, canFleaMarket: true }), new Set(), now)).toEqual([]);
  });

  it('lists a crafting recipe only for items without one in recipes.json', () => {
    const box = recorded('wooden-box');
    const crafts = (item: ItemPage, recipeNames: Set<string>) => otherSources(item, recipeNames, now).filter((s) => s.type === 'craft');
    expect(crafts(box, new Set())).toEqual([{ type: 'craft', label: 'Craft (Lv 1): 6× Wooden Plank, 6× Nails' }]);
    expect(crafts(box, new Set(['Wooden Box']))).toEqual([]);
    expect(crafts({ ...box, craftingLevel: 0 }, new Set())[0].label).toBe('Craft: 6× Wooden Plank, 6× Nails');
    expect(crafts({ ...box, recipeItems: [] }, new Set())).toEqual([]);
  });

  it('lists cooking with its level', () => {
    expect(otherSources(blank({ canCook: true, cookingLevel: 20 }), new Set(), now)).toEqual([{ type: 'craft', label: 'Cook (Lv 20)' }]);
    expect(otherSources(blank({ canCook: true, cookingLevel: null }), new Set(), now)).toEqual([{ type: 'craft', label: 'Cook' }]);
  });

  it('lists each seed once, with the growing time when known', () => {
    const carrot = recorded('carrot');
    // Two drop records (base and Runecube) for the same seed give one line.
    expect(otherSources(carrot, new Set(), now).filter((s) => s.type === 'farming'))
      .toEqual([{ type: 'farming', label: 'Grow from Carrot Seeds (0h)' }]);
    expect(otherSources({ ...carrot, baseYieldMinutes: 90 }, new Set(), now)[0].label).toBe('Grow from Carrot Seeds (1.5h)');
    expect(otherSources({ ...carrot, baseYieldMinutes: null }, new Set(), now)[0].label).toBe('Grow from Carrot Seeds');
  });

  it('handles productions without a value or list', () => {
    expect(otherSources(blank({ manualProductions: [{ lineOne: 'Steam', value: null }] }), new Set(), now))
      .toEqual([{ type: 'production', label: 'Steam' }]);
    expect(otherSources(blank({ manualProductions: null }), new Set(), now)).toEqual([]);
  });

  it('keeps the three most recently seen exchanges', () => {
    const e = (lastSeen: string | null, name: string) => ({ lastSeen, inputQuantity: 1000, outputQuantity: 1, inputItem: { name } });
    const item = blank({ exchangeCenterOutputs: [e(null, 'A'), e('2025-01-15T00:00:00Z', 'B'), e(null, 'E'), e('2026-06-15T00:00:00Z', 'C'), e('2024-01-15T00:00:00Z', 'D')] });
    expect(otherSources(item, new Set(), now).map((s) => s.label)).toEqual([
      'Exchange Center: 1,000 C → 1 (last seen Jun 2026)',
      'Exchange Center: 1,000 B → 1 (last seen Jan 2025)',
      'Exchange Center: 1,000 D → 1 (last seen Jan 2024)',
    ]);
    expect(otherSources(blank({ exchangeCenterOutputs: [e(null, 'A')] }), new Set(), now)[0].label).toBe('Exchange Center: 1,000 A → 1');
  });

  it('lists card trades', () => {
    expect(otherSources(blank({ cardsTrades: [{}] }), new Set(), now)).toEqual([{ type: 'cards', label: 'Card trade' }]);
  });

  it('lists up to three quests that are not hidden or over', () => {
    const q = (name: string, endDate: string | null, isHidden = false) => ({ quantity: 1, quest: { name, endDate, isHidden } });
    const item = blank({
      rewardForQuests: [q('Hidden', null, true), q('Ended', '2026-01-01T00:00:00Z'), q('Running', '2027-01-01T00:00:00Z'), q('A', null), q('B', null), q('C', null)],
    });
    expect(otherSources(item, new Set(), now).map((s) => s.label)).toEqual([
      'Quest reward: Running (×1)', 'Quest reward: A (×1)', 'Quest reward: B (×1)',
    ]);
  });
});

describe('otherSources: sources added for #399', () => {
  const now = new Date('2026-12-30T00:00:00Z');
  const labels = (item: ItemPage, options = {}) => otherSources(item, new Set(), now, options).map((s) => s.label);

  it('never repeats a label', () => {
    const r = { level: 10, quantity: 5, npc: { name: 'Rosalie' } };
    expect(labels(blank({ npcRewards: [r, r] }))).toEqual(['Rosalie friendship Lv 10 (×5)']);
  });

  it('grows a crop from a seed found by name when buddy.farm links none', () => {
    const cane = blank({ name: 'Sugar Cane', baseYieldMinutes: 120 });
    expect(labels(cane, { seeds: new Map([['Sugar Cane', 'Sugar Cane Seeds']]) })).toEqual(['Grow from Sugar Cane Seeds (2h)']);
    const carrot = recorded('carrot');
    expect(labels(carrot, { seeds: new Map([['Carrot', 'Other Seeds']])}).filter((l) => l.startsWith('Grow'))).toEqual(['Grow from Carrot Seeds (0h)']);
  });

  it('lists up to three locksmith items, unless locksmith-items.json has the item', () => {
    const box = (name: string) => ({ item: { name } });
    const item = blank({ locksmithOutputItems: [box('A'), box('B'), box('C'), box('D')] });
    expect(labels(item)).toEqual(['Locksmith: open A', 'Locksmith: open B', 'Locksmith: open C']);
    expect(labels(item, { locksmithKnown: new Set(['Thing']) })).toEqual([]);
  });

  it('lists the three latest Community Center goals', () => {
    const goal = (date: string, name: string) => ({ date, inputQuantity: 1000, outputQuantity: 5, inputItem: { name } });
    const item = blank({ communityCenterOutputs: [goal('2025-01-01T00:00:00Z', 'A'), goal('2026-03-01T00:00:00Z', 'B'), goal('2024-01-01T00:00:00Z', 'C'), goal('2026-01-01T00:00:00Z', 'D')] });
    expect(labels(item)).toEqual([
      'Community Center: 1,000 B goal (×5, Mar 2026)',
      'Community Center: 1,000 D goal (×5, Jan 2026)',
      'Community Center: 1,000 A goal (×5, Jan 2025)',
    ]);
  });

  it('lists the three lowest Tower levels that reward it', () => {
    const item = blank({ towerRewards: [{ level: 300, itemQuantity: 3000 }, { level: 5, itemQuantity: 50 }, { level: 100, itemQuantity: 1000 }, { level: 50, itemQuantity: 500 }] });
    expect(labels(item)).toEqual(['Tower Lv 5 reward (×50)', 'Tower Lv 50 reward (×500)', 'Tower Lv 100 reward (×1,000)']);
  });

  describe('ended event quests', () => {
    const q = (name: string, endDate: string | null, isHidden = false) => ({ quantity: 2, quest: { name, endDate, isHidden } });
    const pineapple = blank({
      name: 'Pineapple',
      rewardForQuests: [q('Summer I', '2024-08-01T04:59:59Z'), q('Summer II', '2026-08-01T04:59:59Z'), q('Spring', '2025-04-01T04:59:59Z'), q('Old', '2023-01-01T00:00:00Z'), q('Secret', '2026-09-01T00:00:00Z', true)],
    });

    it('lists the latest three when they are the only source', () => {
      expect(labels(pineapple)).toEqual([
        'Event quest reward: Summer II (×2, ended Aug 2026)',
        'Event quest reward: Spring (×2, ended Apr 2025)',
        'Event quest reward: Summer I (×2, ended Aug 2024)',
      ]);
    });

    it('leaves them out when the item has another source', () => {
      expect(labels({ ...pineapple, canBuy: true, buyPrice: 10 })).toEqual(['Buy for 10 silver']);
      expect(labels(pineapple, { curated: true })).toEqual([]);
      expect(labels({ ...pineapple, dropRatesItems: [drop(3, { name: 'Beach', type: 'explore' })] })).toEqual([]);
    });
  });
});

describe('cropSeeds', () => {
  it('matches crops without a seed drop record to a seed page with the same grow time', async () => {
    const seed = (name: string, baseYieldMinutes: number, type = 'seeds') => ({ ...blank({ name, baseYieldMinutes }), type });
    const pages: Record<string, ItemPage> = {
      'Sugar Cane Seeds': seed('Sugar Cane Seeds', 120),
      'Bamboo Seeds': seed('Bamboo Seeds', 60), // grows in another time
      'Gold Seeds': seed('Gold Seeds', 30, 'item'), // not a seed
    };
    const fetchItem = vi.fn(async (name: string) => pages[name] ?? null);
    const logs: string[] = [];
    const seeds = await cropSeeds([
      blank({ name: 'Sugar Cane', baseYieldMinutes: 120 }),
      blank({ name: 'Bamboo', baseYieldMinutes: 120 }),
      blank({ name: 'Gold', baseYieldMinutes: 30 }),
      blank({ name: 'Weed', baseYieldMinutes: 10 }), // no seed page
      recorded('carrot'), // has a seed drop record
      blank({ name: 'Rock' }), // not a crop
      null,
    ], fetchItem, (m) => logs.push(m));
    expect([...seeds]).toEqual([['Sugar Cane', 'Sugar Cane Seeds']]);
    expect(fetchItem.mock.calls.map(([n]) => n)).toEqual(['Sugar Cane Seeds', 'Bamboo Seeds', 'Gold Seeds', 'Weed Seeds']);
    expect(logs).toEqual(['  1 of 4 crops without a seed drop record matched a seed page']);
  });
});

describe('wishes', () => {
  it('turns chances into percentages, best first, skipping placeholder names', () => {
    const w = (chance: number, name: string) => ({ chance, inputItem: { name } });
    expect(wishes({ wishingWellOutputItems: [w(0.1, 'B'), w(0.25, 'Candy'), w(0.1, 'A'), w(0.5, 'Unknown(9)')] })).toEqual([
      { item: 'Candy', chance: 25 }, { item: 'A', chance: 10 }, { item: 'B', chance: 10 },
    ]);
  });
});

describe('isRecipe', () => {
  it('is true for craftable or cookable items with ingredients', () => {
    expect(isRecipe(recorded('wooden-box'))).toBe(true);
    expect(isRecipe(blank({ canCook: true, recipeItems: [{ quantity: 1, item: { name: 'Egg' } }] }))).toBe(true);
    expect(isRecipe(recorded('nails'))).toBe(false);
    expect(isRecipe(blank({ canCraft: true }))).toBe(false);
  });
});

describe('mergeRecipes', () => {
  it('adds new recipes, corrects changed ones in place and keeps the rest', () => {
    const recipes: Recipe[] = [
      { id: 'etl_37', name: 'Wooden Box', ingredients: [{ item: 'Nails', quantity: 6 }, { item: 'Wooden Plank', quantity: 6 }] },
      { id: '36', name: 'Wooden Plank', ingredients: [{ item: 'Board', quantity: 1 }] },
      { id: '5', name: 'Hand Made', ingredients: [{ item: 'Wood', quantity: 1 }] },
    ];
    const cooked = blank({ id: 99, name: 'Omelette', canCook: true, recipeItems: [{ quantity: 2, item: { name: 'Egg' } }] });
    const warnings: string[] = [];
    const result = mergeRecipes(recipes, [recorded('wooden-box'), recorded('wooden-plank'), recorded('nails'), null, cooked], (m) => warnings.push(m));
    expect(result).toEqual({ added: 1, fixed: 1 });
    expect(recipes).toEqual([
      { id: 'etl_37', name: 'Wooden Box', ingredients: [{ item: 'Nails', quantity: 6 }, { item: 'Wooden Plank', quantity: 6 }] }, // same, other order
      { id: '36', name: 'Wooden Plank', ingredients: [{ item: 'Nails', quantity: 4 }, { item: 'Board', quantity: 4 }] },
      { id: '5', name: 'Hand Made', ingredients: [{ item: 'Wood', quantity: 1 }] },
      { id: '99', name: 'Omelette', ingredients: [{ item: 'Egg', quantity: 2 }] },
    ]);
    expect(warnings).toEqual([]);
  });

  it('only adds a recipe once when buddy.farm lists it twice', () => {
    const recipes: Recipe[] = [];
    expect(mergeRecipes(recipes, [recorded('wooden-box'), recorded('wooden-box')], () => {})).toEqual({ added: 1, fixed: 0 });
    expect(recipes).toHaveLength(1);
  });

  it('skips recipes with placeholder names', () => {
    const warnings: string[] = [];
    const parts = [{ quantity: 1, item: { name: 'Unknown(5)' } }];
    const result = mergeRecipes([], [
      blank({ name: 'Unknown(4)', canCraft: true, recipeItems: [{ quantity: 1, item: { name: 'Wood' } }] }),
      blank({ name: 'Gizmo', canCraft: true, recipeItems: parts }),
    ], (m) => warnings.push(m));
    expect(result).toEqual({ added: 0, fixed: 0 });
    expect(warnings).toEqual([
      "  ! recipe Unknown(4) skipped: buddy.farm hasn't named all its ingredients yet",
      "  ! recipe Gizmo skipped: buddy.farm hasn't named all its ingredients yet",
    ]);
  });
});

describe('mergeLocations', () => {
  it('keeps hand-curated locations, updates rates and appends new ones', () => {
    const local = [{ name: 'Farm', type: 'farming' as const }, { name: 'Pond', type: 'fishing' as const, rate: 9 }];
    const { merged, added } = mergeLocations(local, [{ name: 'Pond', type: 'fishing', rate: 3 }, { name: 'Mine', type: 'mining', rate: 7 }]);
    expect(merged).toEqual([{ name: 'Farm', type: 'farming' }, { name: 'Pond', type: 'fishing', rate: 3 }, { name: 'Mine', type: 'mining', rate: 7 }]);
    expect(added).toBe(1);
    expect(local[1].rate).toBe(9);
  });

  it('starts a list for an item with none', () => {
    expect(mergeLocations(undefined, [{ name: 'Mine', type: 'mining', rate: 7 }])).toEqual({ merged: [{ name: 'Mine', type: 'mining', rate: 7 }], added: 1 });
  });
});

describe('collectImages', () => {
  it('finds every named item with an image anywhere on a page', () => {
    const images: Record<string, string> = {};
    collectImages(fixtures['wooden-box'], images);
    expect(images).toMatchObject({ 'Wooden Box': expect.stringMatching(/^\/img\//), 'Wooden Plank': '/img/items/5733.PNG', Nails: '/img/items/5860.png' });
  });

  it('skips placeholders, other types and entries without a name or image', () => {
    const images: Record<string, string> = {};
    collectImages([
      { __typename: 'FarmRPG_Item', name: 'Unknown(3)', image: '/img/a.png' },
      { __typename: 'FarmRPG_NPC', name: 'Rosalie', image: '/img/r.png' },
      { __typename: 'FarmRPG_Item', name: 'Blank', image: '' },
      { __typename: 'FarmRPG_Item', image: '/img/b.png' },
      null, 'text', 4,
    ], images);
    expect(images).toEqual({});
  });
});

describe('sortKeys', () => {
  it('sorts an object by key', () => {
    expect(Object.keys(sortKeys({ b: 1, a: 2, C: 3 }))).toEqual(['a', 'b', 'C']);
  });
});

// Local data for an items run: quests needing Wooden Box, Apple and Carrot, a
// recipe for Wooden Box, and old sources for Board (which buddy.farm lacks).
function scenario() {
  const quest: Quest = {
    id: '1', name: 'Build', npc: 'Rosalie', requiredNpcLevel: 0, itemsRequired: '1x Wooden Box; 5x Apple', rewardItems: '1x Gold',
    questline: '', startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, description: '',
  };
  const files: Record<string, unknown> = {
    'quests.json': [quest, { ...quest, id: '2', itemsRequired: '3x Carrot' }],
    'recipes.json': [{ id: 'etl_37', name: 'Wooden Box', ingredients: [{ item: 'Wooden Plank', quantity: 6 }, { item: 'Nails', quantity: 6 }] }],
    'item-locations.json': { Apple: [{ name: 'Orchard', type: 'farming' }, { name: 'Apple Bobbing', type: 'fishing', rate: 2 }] },
    'item-sources.json': { Board: [{ type: 'craft', label: 'Craft (Lv 1): 1× Wood' }] },
    'wishing-well.json': { Board: [{ item: 'Wood', chance: 5 }] },
    'item-images.json': { 'Old Thing': '/img/items/old-thing.png', Apple: '/img/items/old.png' },
    'masteries.json': [{ name: 'Iron' }, { name: 'Apple' }],
    'pets.json': [{ loot: { 1: ['Nails'], 3: ['Mystery Box'] } }],
    'locksmith-items.json': {},
  };
  const pages: Record<string, unknown> = {};
  for (const slug of Object.keys(fixtures) as ItemFixture[]) pages[`i/${slug}`] = fixtures[slug];
  return { files, pages };
}

describe('syncItems', () => {
  it('fetches the recipe tree and regenerates recipes, locations, sources, Wishing Well and icons', async () => {
    const { files, pages } = scenario();
    const { ctx, written, logs, fetched } = fakeContext({ files, pages, now: new Date('2026-12-30T00:00:00Z') });
    await syncItems(ctx);

    // Round 1: quest items and recipe ingredients; round 2: their ingredients; then icons.
    expect(fetched).toEqual([
      'i/wooden-box', 'i/apple', 'i/carrot', 'i/wooden-plank', 'i/nails', 'i/board', 'i/iron', 'i/mystery-box',
    ]);
    expect(logs).toEqual([
      'Items: fetching 5 buddy.farm item pages…',
      'Items: fetching 1 buddy.farm item pages…',
      '  not on buddy.farm (keeping their last sources): Board',
      '  recipes: 1 added, 0 corrected',
      '  0 of 0 crops without a seed drop record matched a seed page',
      '  fetching 2 more item pages for icons…',
      `  ${Object.keys(written['item-images.json'] as object).length} item icons`,
      '  4 new drop locations, 6 items with other sources',
    ]);
    expect(written['recipes.json']).toEqual([
      ...files['recipes.json'] as Recipe[],
      { id: '36', name: 'Wooden Plank', ingredients: [{ item: 'Nails', quantity: 4 }, { item: 'Board', quantity: 4 }] },
    ]);
    const locations = written['item-locations.json'] as Record<string, unknown>;
    expect(locations.Apple).toEqual([
      { name: 'Orchard', type: 'farming' },
      { name: 'Apple Bobbing', type: 'fishing', rate: 1.4 },
      { name: 'Whispering Creek', type: 'explore', rate: 72.4 },
      { name: 'Small Spring', type: 'explore', rate: 72.7 },
    ]);
    expect(Object.keys(locations)).toEqual(['Apple', 'Nails']); // Nails' 2 locations are new too

    const sources = written['item-sources.json'] as Record<string, { type: string; label: string }[]>;
    expect(Object.keys(sources)).toEqual(['Apple', 'Board', 'Carrot', 'Nails', 'Wooden Box', 'Wooden Plank']);
    expect(sources.Board).toEqual((files['item-sources.json'] as typeof sources).Board);
    // Wooden Box has a recipe in recipes.json, so its crafting line is left out; Wooden Plank's is new.
    expect(sources['Wooden Box'].some((s) => s.type === 'craft')).toBe(false);
    expect(sources.Carrot[0]).toEqual({ type: 'farming', label: 'Grow from Carrot Seeds (0h)' });

    expect(written['wishing-well.json']).toEqual({ Apple: [{ item: 'Candy', chance: 25 }], Board: [{ item: 'Wood', chance: 5 }] });

    const images = written['item-images.json'] as Record<string, string>;
    expect(Object.keys(images)).toEqual([...Object.keys(images)].sort((a, b) => a.localeCompare(b)));
    expect(images['Old Thing']).toBe('/img/items/old-thing.png'); // kept from the last sync
    expect(images.Board).toBe('/img/items/5885.png'); // from the Wooden Plank page, though Board has none
    expect(images.Apple).toBe('/img/items/8297.png'); // updated
    expect(images.Iron).toMatch(/^\/img\//); // fetched for the Iron mastery
    expect(images['Mystery Box']).toBeUndefined();
  });

  it('fetches no extra icon pages when every shown item already has one', async () => {
    const { files, pages } = scenario();
    files['masteries.json'] = [];
    files['pets.json'] = [];
    const { ctx, logs } = fakeContext({ files, pages });
    await syncItems(ctx);
    expect(logs.some((l) => l.includes('more item pages for icons'))).toBe(false);
  });

  it('gives an item with no other sources no entry', async () => {
    const { files, pages } = scenario();
    files['quests.json'] = [{ id: '1', name: 'Q', itemsRequired: '1x Plain' }];
    files['recipes.json'] = [];
    files['item-sources.json'] = {};
    files['wishing-well.json'] = {};
    pages['i/plain'] = asPage(blank({ name: 'Plain' }));
    const { ctx, written } = fakeContext({ files, pages });
    await syncItems(ctx);
    expect(written['item-sources.json']).toEqual({});
  });

  it('uses crop seeds and leaves ended event quests out for items the app has another source for', async () => {
    const { files, pages } = scenario();
    const ended = (name: string) => ({ quantity: 1, quest: { name, endDate: '2025-01-01T00:00:00Z', isHidden: false } });
    const eventItem = (name: string) => asPage(blank({ name, rewardForQuests: [ended(`${name} Event`)] }));
    files['quests.json'] = [{ id: '1', name: 'Q', itemsRequired: '1x Cane; 1x Loot; 1x Key Item; 1x Lone; 1x Spot; 1x Wooden Box' }];
    files['pets.json'] = [{ loot: { 1: ['Loot'] } }];
    files['locksmith-items.json'] = { 'Key Item': { name: 'Chest', type: 'locksmith' } };
    files['item-locations.json'] = { Spot: [{ name: 'Farm', type: 'farming' }] };
    files['item-sources.json'] = {};
    files['wishing-well.json'] = {};
    Object.assign(pages, {
      'i/cane': asPage(blank({ name: 'Cane', baseYieldMinutes: 60 })),
      'i/cane-seeds': { data: { farmrpg: { items: [{ ...blank({ name: 'Cane Seeds', baseYieldMinutes: 60 }), type: 'seeds' }] } } },
      'i/loot': eventItem('Loot'),
      'i/key-item': eventItem('Key Item'),
      'i/lone': eventItem('Lone'),
      'i/spot': eventItem('Spot'),
      'i/wooden-box': asPage({ ...recorded('wooden-box'), rewardForQuests: [ended('Box Event')] }),
    });
    const { ctx, written, logs } = fakeContext({ files, pages, now: new Date('2026-12-30T00:00:00Z') });
    await syncItems(ctx);
    expect(written['item-sources.json']).toEqual({
      Cane: [{ type: 'farming', label: 'Grow from Cane Seeds (1h)' }],
      Lone: [{ type: 'quest', label: 'Event quest reward: Lone Event (×1, ended Jan 2025)' }],
      Nails: expect.any(Array),
      'Wooden Plank': expect.any(Array),
    });
    expect(logs).toContain('  1 of 1 crops without a seed drop record matched a seed page');
  });

  it('reports recipes and drop locations buddy.farm no longer has', async () => {
    const { files, pages } = scenario();
    files['recipes.json'] = [
      ...files['recipes.json'] as Recipe[],
      { id: '2', name: 'Iron', ingredients: [{ item: 'Wood', quantity: 1 }] }, // Iron's page has no recipe
      { id: '3', name: 'Old Box', ingredients: [{ item: 'Wood', quantity: 1 }] }, // no page
    ];
    files['item-locations.json'] = {
      Apple: [{ name: 'Orchard', type: 'farming', manual: true }, { name: 'Gone Pond', type: 'fishing', rate: 2 }],
      Nails: [{ name: 'Forest', type: 'explore' }],
      Lost: [{ name: 'Cave', type: 'mining' }],
    };
    const { ctx, written, warnings, fetched } = fakeContext({ files, pages });
    const { staleMd } = await syncItems(ctx);

    // Recipe names and location items no quest needs are fetched only for the check.
    expect(fetched.slice(7, 10)).toEqual(['i/iron', 'i/old-box', 'i/lost']);
    expect(warnings).toEqual([
      '  ! buddy.farm no longer lists Apple at Gone Pond',
      '  ! Lost (at Cave) has no buddy.farm page',
      expect.stringMatching(/^  ! buddy.farm no longer lists Nails at Forest$/),
      '  ! recipe Iron: not a recipe on buddy.farm',
      '  ! recipe Old Box: no page on buddy.farm',
    ]);
    expect(staleMd).toContain('Local data buddy.farm no longer has (5)');
    expect((written['item-locations.json'] as Record<string, unknown[]>).Lost).toEqual([{ name: 'Cave', type: 'mining' }]);
  });

  it('reports nothing when local data matches buddy.farm, and adds rates for items only listed for drops', async () => {
    const { files, pages } = scenario();
    files['item-locations.json'] = { Iron: [] };
    const { ctx, warnings, fetched, written } = fakeContext({ files, pages });
    expect((await syncItems(ctx)).staleMd).toBe('');
    expect(fetched).toContain('i/iron'); // only listed in item-locations.json
    expect((written['item-locations.json'] as Record<string, unknown[]>).Iron).toEqual(dropLocations(recorded('iron')));
    expect(warnings).toEqual([]);
  });

  it('keeps nothing for a missing item that had no sources before', async () => {
    const { files, pages } = scenario();
    files['item-sources.json'] = {};
    files['wishing-well.json'] = {};
    const { ctx, written } = fakeContext({ files, pages });
    await syncItems(ctx);
    expect(written['item-sources.json']).not.toHaveProperty('Board');
    expect(written['wishing-well.json']).not.toHaveProperty('Board');
  });

  it('fails when the recipe tree keeps growing', async () => {
    const pages: Record<string, unknown> = {};
    for (let i = 0; i <= MAX_RECIPE_ROUNDS; i++) {
      pages[`i/part-${i}`] = asPage(blank({ name: `Part ${i}`, canCraft: true, recipeItems: [{ quantity: 1, item: { name: `Part ${i + 1}` } }] }));
    }
    const { files } = scenario();
    files['quests.json'] = [{ itemsRequired: '1x Part 0' }];
    files['recipes.json'] = [];
    const { ctx } = fakeContext({ files, pages });
    await expect(syncItems(ctx)).rejects.toThrow(`recipe tree still growing after ${MAX_RECIPE_ROUNDS} rounds, next: Part 6`);
  });

  it('fails when too many item pages are missing', async () => {
    const { files } = scenario();
    files['quests.json'] = [{ id: '1', name: 'Q', itemsRequired: Array.from({ length: 11 }, (_, i) => `1x Gone ${i}`).join('; ') }];
    files['recipes.json'] = [];
    const { ctx } = fakeContext({ files });
    await expect(syncItems(ctx)).rejects.toThrow('11 of 11 item pages are missing on buddy.farm');
  });

  it('fails on a quest item list it cannot parse', async () => {
    const { files, pages } = scenario();
    files['quests.json'] = [{ id: '7', name: 'Odd', itemsRequired: 'some apples' }];
    const { ctx } = fakeContext({ files, pages });
    await expect(syncItems(ctx)).rejects.toThrow('quest 7 "Odd": can\'t parse item entry');
  });

  it('fails instead of writing sources that shrank', async () => {
    const { files, pages } = scenario();
    files['item-sources.json'] = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`Old ${i}`, [{ type: 'shop', label: 'Buy' }]]));
    const { ctx, written } = fakeContext({ files, pages });
    await expect(syncItems(ctx)).rejects.toThrow('item-sources.json would shrink');
    expect(Object.keys(written)).toEqual(['recipes.json']);
  });

  it('fails when an item page lost a list it reads', async () => {
    const { files, pages } = scenario();
    const broken = structuredClone(fixtures.apple) as { data: { farmrpg: { items: Record<string, unknown>[] } } };
    delete broken.data.farmrpg.items[0].npcRewards;
    pages['i/apple'] = broken;
    const { ctx } = fakeContext({ files, pages });
    await expect(syncItems(ctx)).rejects.toThrow('i/apple has no npcRewards list');
  });
});
