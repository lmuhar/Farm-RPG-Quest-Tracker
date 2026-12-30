// Sanity checks on the game data that `npm run sync:buddyfarm` writes, so a bad
// sync PR fails CI instead of quietly breaking quest chains or recipes.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import questsData from './quests.json';
import recipesData from './recipes.json';
import itemLocations from './item-locations.json';
import itemSources from './item-sources.json';
import wishingWell from './wishing-well.json';
import itemImages from './item-images.json';
import towerLevels from './tower-levels.json';
import towerMasteryItems from './tower-mastery-items.json';
import npcs from './npcs.json';
import pets from './pets.json';
import masteries from './masteries.json';
import locksmithItems from './locksmith-items.json';
import towerArtifacts from './tower-artifacts.json';
import { dataProblems, dataSchemas, type DataFile } from './schemas';

const quests = questsData as unknown as { id: string; name: string; prereqId?: string }[];
const recipes = recipesData as unknown as { name: string; ingredients: { item: string; quantity: number }[] }[];

const files: Record<DataFile, unknown> = {
  'quests.json': questsData,
  'recipes.json': recipesData,
  'item-locations.json': itemLocations,
  'item-sources.json': itemSources,
  'wishing-well.json': wishingWell,
  'item-images.json': itemImages,
  'tower-levels.json': towerLevels,
  'tower-mastery-items.json': towerMasteryItems,
  'npcs.json': npcs,
  'pets.json': pets,
  'masteries.json': masteries,
  'locksmith-items.json': locksmithItems,
  'tower-artifacts.json': towerArtifacts,
};

describe('schemas', () => {
  it('has a schema for every data file', () => {
    const onDisk = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.json')).sort();
    expect(Object.keys(dataSchemas).sort()).toEqual(onDisk);
  });

  it.each(Object.keys(files) as DataFile[])('%s matches its schema', (file) => {
    // Lists every problem (placeholder names, empty item lists, bad shapes…)
    expect(dataProblems(file, files[file])).toEqual([]);
  });
});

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

  it('has no recipe that needs itself', () => {
    expect(recipes.filter((r) => r.ingredients.some((i) => i.item === r.name)).map((r) => r.name)).toEqual([]);
  });
});

describe('tower-levels.json', () => {
  it('lists every level from 1 up, once', () => {
    const levels = (towerLevels as { level: number }[]).map((l) => l.level);
    expect(levels).toEqual(levels.map((_, i) => i + 1));
  });
});

describe('tower-mastery-items.json', () => {
  it('starts at level 201 and has no gaps', () => {
    const levels = (towerMasteryItems as { level: number }[]).map((l) => l.level);
    expect(levels).toEqual(levels.map((_, i) => i + 201));
  });
});
