import { describe, expect, it } from 'vitest';
import { itemLocations } from './data/itemSources';
import { getLocationGroups, locksmithSources, petLootMap } from './locationGroups';

// These use the real game data, so they check membership rather than exact
// lists: the weekly buddy.farm sync can add locations, pets or chests.
describe('getLocationGroups', () => {
  it('returns no groups for no items', () => {
    expect(getLocationGroups([]).size).toBe(0);
  });

  it('returns no groups for an item with no known source', () => {
    expect(getLocationGroups(['Not A Real Item']).size).toBe(0);
  });

  it('groups items that share a drop location', () => {
    const groups = getLocationGroups(['Iron', 'Nails']);
    expect(groups.get("Santa's Workshop")).toEqual({ type: 'explore', items: ['Iron', 'Nails'] });
    expect(groups.get('Small Cave')).toEqual({ type: 'explore', items: ['Nails'] });
  });

  it('adds a pet group for each pet that can find the item', () => {
    const groups = getLocationGroups(['Large Clam Shell']);
    expect(groups.get('Dog (pet)')).toEqual({ type: 'pet', items: ['Large Clam Shell'] });
    expect(groups.get('Shark (pet)')).toEqual({ type: 'pet', items: ['Large Clam Shell'] });
  });

  it('gives an item that only pets find nothing but pet groups', () => {
    // Picked from the data, so a sync that adds a drop location can't break it.
    const petOnly = Object.keys(petLootMap).find((item) => !itemLocations[item]?.length && !locksmithSources[item]?.length);
    expect(petOnly).toBeDefined();
    const groups = getLocationGroups([petOnly!]);
    expect(groups.size).toBe(petLootMap[petOnly!].length);
    for (const [name, group] of groups) {
      expect(name).toMatch(/ \(pet\)$/);
      expect(group).toEqual({ type: 'pet', items: [petOnly] });
    }
  });

  it('adds locksmith chests that contain the item', () => {
    const groups = getLocationGroups(['Spooky Pie']);
    expect(groups.get('Treat Bag 05')).toEqual({ type: 'locksmith', items: ['Spooky Pie'] });
  });

  it('combines drop locations, pets and chests for one item', () => {
    const groups = getLocationGroups(['Blue Feathers']);
    expect(groups.get('Misty Forest')?.items).toEqual(['Blue Feathers']);
    expect(groups.get('Cat (pet)')?.items).toEqual(['Blue Feathers']);
    expect(groups.get("frank's Basket")?.items).toEqual(['Blue Feathers']);
  });

  it('lists an item once per pet or chest even if it is asked for twice', () => {
    const groups = getLocationGroups(['Blue Feathers', 'Blue Feathers']);
    expect(groups.get('Cat (pet)')?.items).toEqual(['Blue Feathers']);
    expect(groups.get("frank's Basket")?.items).toEqual(['Blue Feathers']);
  });
});

describe('lookups shared with the item location panel', () => {
  it('maps pet loot to the pets that find it', () => {
    expect(petLootMap['Large Clam Shell'].map((p) => p.petName)).toEqual(expect.arrayContaining(['Dog', 'Shark']));
  });

  it('maps items to the chests that contain them', () => {
    expect(locksmithSources['Blue Feathers'].map((c) => c.name)).toContain("frank's Basket");
  });
});
