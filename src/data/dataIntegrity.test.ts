// Sanity checks on the game data that `npm run sync:buddyfarm` writes, so a bad
// sync PR fails CI instead of quietly breaking quest chains or recipes.
import { describe, expect, it } from 'vitest';
import questsData from './quests.json';
import recipesData from './recipes.json';

const quests = questsData as unknown as { id: string; name: string; prereqId?: string }[];
const recipes = recipesData as unknown as { name: string; ingredients: { item: string; quantity: number }[] }[];

describe('quests.json', () => {
  it('has unique quest ids', () => {
    const ids = quests.map((q) => q.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('only points prereqId at quests that exist', () => {
    const ids = new Set(quests.map((q) => q.id));
    const broken = quests.filter((q) => q.prereqId && !ids.has(q.prereqId)).map((q) => `${q.name} → ${q.prereqId}`);
    expect(broken).toEqual([]);
  });

  it('never makes a quest its own prerequisite', () => {
    expect(quests.filter((q) => q.prereqId === q.id).map((q) => q.name)).toEqual([]);
  });
});

describe('recipes.json', () => {
  it('has unique recipe names', () => {
    const names = recipes.map((r) => r.name);
    const dupes = names.filter((n, i) => names.indexOf(n) !== i);
    expect(dupes).toEqual([]);
  });

  it('gives every recipe at least one ingredient with a positive quantity', () => {
    const bad = recipes.filter((r) => !r.ingredients.length || r.ingredients.some((i) => !(i.quantity > 0)));
    expect(bad.map((r) => r.name)).toEqual([]);
  });

  it('has no recipe that needs itself', () => {
    expect(recipes.filter((r) => r.ingredients.some((i) => i.item === r.name)).map((r) => r.name)).toEqual([]);
  });
});
