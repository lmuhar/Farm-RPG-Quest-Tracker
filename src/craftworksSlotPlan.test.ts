import { describe, expect, it } from 'vitest';
import type { Quest } from './types';
import {
  buildCraftworksRecipeMap,
  planCraftworksSlots,
  type CraftworksCandidate,
  type CraftworksPlanInput,
  type Recipe,
} from './craftworksSlotPlan';

// Characterisation tests: these pin what the Craftworks panel suggested before
// the calculation moved out of the component, so the move can't change it.
// A small hand-made recipe book keeps them independent of the weekly
// buddy.farm sync. Wood, Stone, Iron, Nails and Straw are passive inputs;
// Glass and Ruby are not.
const RECIPES: Recipe[] = [
  { id: '1', name: 'Plank', ingredients: [{ item: 'Wood', quantity: 2 }] },
  { id: '2', name: 'Board', ingredients: [{ item: 'Plank', quantity: 1 }, { item: 'Stone', quantity: 1 }] },
  { id: '3', name: 'Iron Ring', ingredients: [{ item: 'Iron', quantity: 2 }] },
  { id: '4', name: 'Fancy Pipe', ingredients: [{ item: 'Iron Ring', quantity: 1 }, { item: 'Glass', quantity: 3 }] },
  { id: '5', name: 'Glass Jar', ingredients: [{ item: 'Glass', quantity: 2 }] },
  { id: '6', name: 'Rope', ingredients: [{ item: 'Straw', quantity: 3 }] },
  { id: '7', name: 'Lemonade', ingredients: [{ item: 'Lemon', quantity: 2 }] }, // a cooking mastery item
  { id: '8', name: 'Stew', ingredients: [{ item: 'Cooking Pot', quantity: 1 }, { item: 'Meat', quantity: 1 }] },
  { id: '9', name: 'Nail Box', ingredients: [{ item: 'Nails', quantity: 5 }] },
  { id: '10', name: 'Stone Block', ingredients: [{ item: 'Stone', quantity: 4 }] },
  { id: '11', name: 'Shiny Gem', ingredients: [{ item: 'Ruby', quantity: 1 }] },
];
const recipeMap = new Map(RECIPES.map((r) => [r.name.toLowerCase(), r]));

let nextId = 1;
const quest = (name: string, itemsRequired: string): Quest => ({
  id: String(nextId++), name, npc: 'Rosalie', requiredNpcLevel: 0, itemsRequired, rewardItems: '',
  questline: '', startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0, description: '',
});

const plan = (over: Partial<CraftworksPlanInput>) =>
  planCraftworksSlots({
    quests: [], nextUpQuests: [], directItems: [], inventory: {}, inventoryMax: 100, recipeMap,
    craftworksSlots: 3, questlineOnly: false, noFiller: false, ...over,
  });

const summary = (cs: CraftworksCandidate[]) =>
  cs.map((c) => [
    c.item, c.priority, `${c.have}/${c.needed} (-${c.deficit})`, c.isIntermediate ? 'intermediate' : '',
    `q:${c.questNames.join('|')}`, `anchor:${c.anchorMaterial}`, `passive:${c.passiveScore.toFixed(2)}[${c.passiveInputs.join(',')}]`,
    `comp:${c.componentId}`, `feeds:${c.feedsInto.join(',')}`, `mats:${c.componentMaterials.join(',')}`,
  ].join(' '));

describe('planCraftworksSlots', () => {
  it('returns nothing when there is nothing to make and filler is off', () => {
    expect(plan({ noFiller: true })).toEqual([]);
  });

  it('plans active quest items and pulls in craftable intermediates, ingredients first', () => {
    const result = plan({
      quests: [quest('Build a shed', '10x Board; 2x Fancy Pipe'), quest('Tie it down', '4x Rope; 1x Fancy Pipe')],
      inventory: { Board: 4, Plank: 1 },
      noFiller: true,
    });
    expect(summary(result)).toMatchInlineSnapshot(`
      [
        "Plank active 1/6 (-5) intermediate q: anchor:Wood passive:1.00[Wood] comp:board feeds:Board mats:Wood",
        "Board active 4/10 (-6)  q:Build a shed anchor:Wood passive:1.00[Wood,Stone] comp:board feeds: mats:Wood",
        "Iron Ring active 0/2 (-2) intermediate q: anchor:Iron passive:1.00[Iron] comp:fancy pipe feeds:Fancy Pipe mats:Iron",
        "Fancy Pipe active 0/2 (-2)  q:Build a shed|Tie it down anchor:Iron passive:0.40[Iron] comp:fancy pipe feeds: mats:Iron",
        "Rope active 0/4 (-4)  q:Tie it down anchor:null passive:1.00[Straw] comp:rope feeds: mats:",
      ]
    `);
  });

  it('skips items with no recipe, cooking items, cooking-pot recipes and items already at the cap', () => {
    const result = plan({
      quests: [quest('Mixed bag', '3x Lemonade; 1x Stew; 5x Apple; 2x Rope; 1x Shiny Gem; 7x Nail Box')],
      inventory: { 'Shiny Gem': 1, 'Nail Box': 100 },
      noFiller: true,
    });
    expect(result.map((c) => c.item)).toEqual(['Rope']);
  });

  it('orders next-up items after active ones, earlier next-up quests first', () => {
    const result = plan({
      quests: [quest('Now', '1x Shiny Gem')],
      nextUpQuests: [quest('Later', '2x Glass Jar'), quest('Much later', '1x Fancy Pipe; 1x Glass Jar; 1x Shiny Gem')],
      noFiller: true,
    });
    expect(summary(result)).toMatchInlineSnapshot(`
      [
        "Shiny Gem active 0/1 (-1)  q:Now anchor:null passive:0.00[] comp:shiny gem feeds: mats:",
        "Iron Ring nextup 0/1 (-1) intermediate q: anchor:Iron passive:1.00[Iron] comp:fancy pipe feeds:Fancy Pipe mats:Iron",
        "Fancy Pipe nextup 0/1 (-1)  q:Much later anchor:Iron passive:0.40[Iron] comp:fancy pipe feeds: mats:Iron",
        "Glass Jar nextup 0/2 (-2)  q:Later anchor:Glass passive:0.00[] comp:glass jar feeds: mats:",
      ]
    `);
  });

  it('adds direct items after quest items, with next-up ones ranked after next-up quests', () => {
    const result = plan({
      quests: [quest('Now', '2x Rope')],
      nextUpQuests: [quest('Later', '1x Glass Jar')],
      directItems: [
        { item: 'Rope', quantity: 50, label: 'Rope mastery' },
        { item: 'Fancy Pipe', quantity: 3, label: 'Pipe mastery', priority: 'nextup' },
        { item: 'Shiny Gem', quantity: 9, label: 'Gem mastery' },
      ],
      noFiller: true,
    });
    expect(summary(result)).toMatchInlineSnapshot(`
      [
        "Rope active 0/2 (-2)  q:Now anchor:null passive:1.00[Straw] comp:rope feeds: mats:",
        "Shiny Gem active 0/9 (-9)  q:Gem mastery anchor:null passive:0.00[] comp:shiny gem feeds: mats:",
        "Iron Ring nextup 0/3 (-3) intermediate q: anchor:Iron passive:1.00[Iron] comp:fancy pipe feeds:Fancy Pipe mats:Iron",
        "Fancy Pipe nextup 0/3 (-3)  q:Pipe mastery anchor:Iron passive:0.40[Iron] comp:fancy pipe feeds: mats:Iron",
        "Glass Jar nextup 0/1 (-1)  q:Later anchor:Glass passive:0.00[] comp:glass jar feeds: mats:",
      ]
    `);
  });

  it('raises a repeated active item to its largest need, listing the quests still short of it', () => {
    const result = plan({
      quests: [quest('Small', '2x Plank'), quest('Big', '6x Plank; 6x Board'), quest('Small again', '1x Plank')],
      nextUpQuests: [quest('Later', '20x Plank')],
      inventory: { Plank: 1 },
      noFiller: true,
    });
    expect(summary(result)).toMatchInlineSnapshot(`
      [
        "Plank active 1/6 (-5)  q:Small|Big anchor:Wood passive:1.00[Wood] comp:board feeds:Board mats:Wood",
        "Board active 0/6 (-6)  q:Big anchor:Wood passive:1.00[Wood,Stone] comp:board feeds: mats:Wood",
      ]
    `);
  });

  it('fills spare slots with fully passive recipes up to the cap', () => {
    const result = plan({
      quests: [quest('Just one', '1x Shiny Gem')],
      inventory: { Rope: 30, 'Stone Block': 100 },
      craftworksSlots: 3,
    });
    expect(summary(result)).toMatchInlineSnapshot(`
      [
        "Shiny Gem active 0/1 (-1)  q:Just one anchor:null passive:0.00[] comp:shiny gem feeds: mats:",
        "Plank filler 0/100 (-100)  q: anchor:Wood passive:1.00[Wood] comp:board feeds:Board mats:Wood",
        "Board filler 0/100 (-100)  q: anchor:Wood passive:1.00[Wood,Stone] comp:board feeds: mats:Wood",
        "Iron Ring filler 0/100 (-100)  q: anchor:null passive:1.00[Iron] comp:iron ring feeds: mats:",
        "Nail Box filler 0/100 (-100)  q: anchor:null passive:1.00[Nails] comp:nail box feeds: mats:",
        "Rope filler 30/100 (-70)  q: anchor:null passive:1.00[Straw] comp:rope feeds: mats:",
      ]
    `);
  });

  it('stops adding filler five past the slot count', () => {
    const result = plan({ craftworksSlots: 1 });
    expect(result.map((c) => c.item)).toMatchInlineSnapshot(`
      [
        "Plank",
        "Board",
        "Iron Ring",
        "Nail Box",
        "Rope",
        "Stone Block",
      ]
    `);
    expect(result.length).toBeLessThanOrEqual(6);
  });

  it('adds no filler when quests already fill the slots', () => {
    const result = plan({
      quests: [quest('Busy', '1x Shiny Gem; 1x Glass Jar; 1x Fancy Pipe')],
      craftworksSlots: 2,
    });
    expect(result.every((c) => c.priority !== 'filler')).toBe(true);
  });

  it('adds no filler with noFiller or questlineOnly', () => {
    const quests = [quest('One', '1x Shiny Gem')];
    expect(plan({ quests, noFiller: true }).map((c) => c.item)).toEqual(['Shiny Gem']);
    expect(plan({ quests, questlineOnly: true }).map((c) => c.item)).toEqual(['Shiny Gem']);
  });

  it('matches custom recipes case-insensitively', () => {
    const custom = new Map(recipeMap);
    custom.set('mystery box', { id: 'custom', name: 'Mystery Box', ingredients: [{ item: 'Stone', quantity: 1 }] });
    const result = plan({ quests: [quest('Box', '2x mystery box')], recipeMap: custom, noFiller: true });
    expect(result.map((c) => [c.item, c.recipe.name])).toEqual([['mystery box', 'Mystery Box']]);
  });
});

describe('buildCraftworksRecipeMap', () => {
  it('includes the built-in recipes, keyed by lower-cased name', () => {
    const map = buildCraftworksRecipeMap({});
    expect(map.size).toBeGreaterThan(0);
    for (const [key, recipe] of map) expect(key).toBe(recipe.name.toLowerCase());
  });

  it('layers custom recipes over the built-in ones', () => {
    const builtIn = buildCraftworksRecipeMap({});
    const [key, original] = [...builtIn][0];
    const map = buildCraftworksRecipeMap({
      [original.name]: [{ item: 'Stone', quantity: 9 }],
      'Brand New Thing': [{ item: 'Wood', quantity: 1 }],
    });
    expect(map.get(key)).toEqual({ id: 'custom', name: original.name, ingredients: [{ item: 'Stone', quantity: 9 }] });
    expect(map.get('brand new thing')?.name).toBe('Brand New Thing');
    expect(map.size).toBe(builtIn.size + 1);
  });
});

describe('planCraftworksSlots edge cases', () => {
  it('returns every candidate, even past the slot count; the caller takes the first craftworksSlots', () => {
    const result = plan({
      quests: [quest('Lots', '1x Shiny Gem; 1x Glass Jar; 1x Rope; 1x Nail Box')],
      craftworksSlots: 2,
    });
    expect(result).toHaveLength(4);
    expect(result.every((c) => c.priority === 'active')).toBe(true);
  });

  it('lists a quest once when it asks for the same item twice, keeping the larger amount', () => {
    const [rope] = plan({ quests: [quest('Twice', '2x Rope; 5x Rope')], noFiller: true });
    expect(rope.questNames).toEqual(['Twice']);
    expect(rope.needed).toBe(5);
  });

  it('keeps the first need when a later quest asks for less', () => {
    const [rope] = plan({ quests: [quest('Big', '5x Rope'), quest('Small', '2x Rope')], noFiller: true });
    expect(rope.needed).toBe(5);
    expect(rope.questNames).toEqual(['Big', 'Small']);
  });

  it('gives a direct item with no label no quest names', () => {
    const [rope] = plan({ directItems: [{ item: 'Rope', quantity: 3, label: '' }], noFiller: true });
    expect(rope.questNames).toEqual([]);
    expect(rope.priority).toBe('active');
  });

  it('scores a recipe with no ingredients as not passive, with no anchor', () => {
    const custom = new Map(recipeMap);
    custom.set('air', { id: 'x', name: 'Air', ingredients: [] });
    const [air] = plan({ quests: [quest('Breathe', '1x Air')], recipeMap: custom, noFiller: true });
    expect(air).toMatchObject({ item: 'Air', passiveScore: 0, passiveInputs: [], anchorMaterial: null });
  });

  it('within a shared component, puts active before next-up and quest items before intermediates', () => {
    const custom = new Map(recipeMap);
    custom.set('wood frame', { id: 'x', name: 'Wood Frame', ingredients: [{ item: 'Wood', quantity: 3 }] });
    const result = plan({
      quests: [quest('Now', '1x Board')],
      nextUpQuests: [quest('Later', '1x Wood Frame')],
      recipeMap: custom,
      noFiller: true,
    });
    // All three share the Wood anchor, so they form one component.
    expect(new Set(result.map((c) => c.componentId)).size).toBe(1);
    expect(result.map((c) => [c.item, c.priority, c.isIntermediate])).toEqual([
      ['Plank', 'active', true],
      ['Board', 'active', false],
      ['Wood Frame', 'nextup', false],
    ]);
  });

  it('ranks next-up items in one component by their quest, unranked intermediates last', () => {
    const custom = new Map(recipeMap);
    custom.set('wood frame', { id: 'x', name: 'Wood Frame', ingredients: [{ item: 'Wood', quantity: 3 }] });
    custom.set('wood chair', { id: 'x', name: 'Wood Chair', ingredients: [{ item: 'Wood', quantity: 5 }] });
    const result = plan({
      nextUpQuests: [quest('Soon', '1x Wood Chair'), quest('Later', '1x Board; 1x Wood Frame')],
      recipeMap: custom,
      noFiller: true,
    });
    expect(new Set(result.map((c) => c.componentId)).size).toBe(1);
    const order = result.map((c) => c.item);
    expect(order.indexOf('Wood Chair')).toBeLessThan(order.indexOf('Wood Frame'));
    expect(order.indexOf('Plank')).toBeLessThan(order.indexOf('Board')); // ingredients still come first
  });

  it('puts fully passive items before part-passive ones in the same component', () => {
    const custom = new Map(recipeMap);
    custom.set('glass board', { id: 'x', name: 'Glass Board', ingredients: [{ item: 'Wood', quantity: 1 }, { item: 'Glass', quantity: 1 }] });
    custom.set('wood frame', { id: 'x', name: 'Wood Frame', ingredients: [{ item: 'Wood', quantity: 3 }] });
    for (const items of ['1x Glass Board; 1x Wood Frame', '1x Wood Frame; 1x Glass Board']) {
      const result = plan({ quests: [quest('Mix', items)], recipeMap: custom, noFiller: true });
      expect(result.map((c) => c.item)).toEqual(['Wood Frame', 'Glass Board']);
    }
  });

  it('orders unrelated components of the same priority by name', () => {
    const result = plan({ quests: [quest('Two', '1x Shiny Gem; 1x Glass Jar')], noFiller: true });
    expect(result.map((c) => c.componentId)).toEqual(['glass jar', 'shiny gem']);
  });

  it('skips a next-up item that two quests need when it cannot be made', () => {
    const result = plan({ nextUpQuests: [quest('A', '1x Apple'), quest('B', '2x Apple; 1x Rope')], noFiller: true });
    expect(result.map((c) => c.item)).toEqual(['Rope']);
  });

  it('lists every candidate an ingredient feeds into', () => {
    const custom = new Map(recipeMap);
    custom.set('plank shelf', { id: 'x', name: 'Plank Shelf', ingredients: [{ item: 'Plank', quantity: 2 }] });
    const result = plan({ quests: [quest('Both', '1x Board; 1x Plank Shelf')], recipeMap: custom, noFiller: true });
    expect(result.find((c) => c.item === 'Plank')?.feedsInto).toEqual(['Board', 'Plank Shelf']);
  });
});
