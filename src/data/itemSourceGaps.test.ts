// Items that quests or recipes need but the app can't say where to get. The
// list below can only shrink: a new gap fails the test, and so does a listed
// item that has gained a source (take it off the list).
//
// The weekly sync workflow leaves this file out of its test step, so a gap
// doesn't stop the sync PR from opening. It runs it separately with
// SOURCE_GAPS_REPORT set to a file path, and this test writes what needs
// attention there for the PR description. CI on the PR still fails.
import { writeFileSync } from 'node:fs';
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

const list = (items: string[]) => items.map((item) => `- ${item}`).join('\n');

// Markdown for the sync PR description, or '' when nothing needs attention.
export function gapReport(newGaps: string[], filled: string[]): string {
  if (!newGaps.length && !filled.length) return '';
  const parts = ['## Item source gaps need attention', '', 'CI on this PR fails until `src/data/itemSourceGaps.test.ts` is updated.'];
  if (newGaps.length) {
    parts.push('', 'Needed items with no source. Add a hand note in `RARE_ITEMS` (`src/data/bottlenecks.ts`), or add them to `KNOWN_GAPS`:', '', list(newGaps));
  }
  if (filled.length) parts.push('', 'Now have a source, so take them off `KNOWN_GAPS`:', '', list(filled));
  return parts.join('\n') + '\n';
}

describe('item source gaps', () => {
  const gaps = [...neededItems].filter((item) => !hasSource(item)).sort();
  const newGaps = gaps.filter((item) => !KNOWN_GAPS.includes(item));
  const filled = KNOWN_GAPS.filter((item) => !gaps.includes(item));
  const reportPath = process.env.SOURCE_GAPS_REPORT;
  if (reportPath) writeFileSync(reportPath, gapReport(newGaps, filled));

  it('has no needed item without a source beyond the known gaps', () => {
    expect(newGaps).toEqual([]);
  });

  it('lists only known gaps that still have no source', () => {
    expect(filled).toEqual([]);
  });

  it('reports new and filled gaps for the sync PR', () => {
    expect(gapReport([], [])).toBe('');
    const both = gapReport(['Red Rocket'], ['Pear']);
    expect(both).toMatch(/^## Item source gaps need attention\n/);
    expect(both).toContain('add them to `KNOWN_GAPS`:\n\n- Red Rocket\n');
    expect(both).toContain('take them off `KNOWN_GAPS`:\n\n- Pear\n');
    expect(gapReport([], ['Pear'])).not.toContain('no source');
    expect(gapReport(['Red Rocket'], [])).not.toContain('take them off');
  });

  it('finds sources from Tower rewards, ended event quests, seed pages, Community Center and locksmiths', () => {
    expect(sourceHint('Feed')).toMatch(/^Tower Lv \d+ reward/);
    expect(sourceHint('Pineapple')).toMatch(/^Event quest reward: .+, ended /);
    expect(sourceHint('Sugar Cane')).toBe('Grow from Sugar Cane Seeds (1.5h)');
    expect(sourceHint('Gloorp')).toMatch(/^Community Center: /);
    expect(sourceHint('Detonator')).toBe("Locksmith: open Cid's Minecart 01");
  });
});
