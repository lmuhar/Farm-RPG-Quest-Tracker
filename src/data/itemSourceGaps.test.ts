// Items that quests or recipes need but the app can't say where to get. The
// list below can only shrink: a new gap fails the test, and so does a listed
// item that has gained a source (take it off the list).
import { describe, expect, it } from 'vitest';
import questsData from './quests.json';
import recipesData from './recipes.json';
import wishingWell from './wishing-well.json';
import { itemLocations, sourceHint } from './itemSources';
import { parseItemNames } from './syncChecks';

// None of these have a source on buddy.farm (checked 30 Dec 2026), and Red
// Rocket has no buddy.farm page at all. Fill them in by hand (RARE_ITEMS in
// bottlenecks.ts) once the in-game source is known.
const KNOWN_GAPS = [
  'Adventure Buddy Doll', 'Ancient Treasure Belt', 'Bessi Gan Belt', 'Blueberries', 'Cherries',
  'Cursed Effigy Body', 'Cursed Effigy Head', 'Fuzzy Trout', 'Glass Gem Corn', 'Gold Feed',
  'Inferno Pepper', 'Jester Buddy Doll', 'Lucky Bacon', 'Lucky Corn', 'Lucky Eggs', 'Lucky Potato',
  'Lucky Trout', 'Molasses', 'Pear', 'Red Diamond Fish', 'Red Rocket', 'Slime Buddy Doll',
  'Strawberry Good Goods', 'Twilight Squid', 'Unicorn Shell', 'White Sugar',
];

const quests = questsData as unknown as { id: string; name: string; itemsRequired: string }[];
const recipes = recipesData as unknown as { name: string; ingredients: { item: string }[] }[];
const recipeNames = new Set(recipes.map((r) => r.name));
const wishes = wishingWell as Record<string, unknown>;

const neededItems = new Set([
  ...quests.flatMap((q) => parseItemNames(q.itemsRequired, `quest ${q.id} "${q.name}"`)),
  ...recipes.flatMap((r) => r.ingredients.map((i) => i.item)),
]);

const hasSource = (item: string) =>
  (itemLocations[item]?.length ?? 0) > 0 || recipeNames.has(item) || item in wishes || sourceHint(item) !== null;

describe('item source gaps', () => {
  const gaps = [...neededItems].filter((item) => !hasSource(item)).sort();

  it('has no needed item without a source beyond the known gaps', () => {
    expect(gaps.filter((item) => !KNOWN_GAPS.includes(item))).toEqual([]);
  });

  it('lists only known gaps that still have no source', () => {
    expect(KNOWN_GAPS.filter((item) => !gaps.includes(item))).toEqual([]);
  });

  it('finds sources from Tower rewards, ended event quests, seed pages, Community Center and locksmiths', () => {
    expect(sourceHint('Feed')).toMatch(/^Tower Lv \d+ reward/);
    expect(sourceHint('Pineapple')).toMatch(/^Event quest reward: .+, ended /);
    expect(sourceHint('Sugar Cane')).toBe('Grow from Sugar Cane Seeds (1.5h)');
    expect(sourceHint('Gloorp')).toMatch(/^Community Center: /);
    expect(sourceHint('Detonator')).toBe("Locksmith: open Cid's Minecart 01");
  });
});
