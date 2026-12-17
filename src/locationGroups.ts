import { itemLocations as locations } from './data/itemSources';
import petsData from './data/pets.json';
import locksmithData from './data/locksmith-items.json';

type LocksmithEntry = { name: string; type: string; key?: string };
export const locksmithSources = locksmithData as Record<string, LocksmithEntry[]>;

// All pets are level 6, so every loot tier counts
export const petLootMap: Record<string, { petName: string }[]> = {};
for (const pet of petsData as { name: string; loot: Record<string, string[]> }[]) {
  for (const item of new Set(Object.values(pet.loot).flat())) {
    if (!petLootMap[item]) petLootMap[item] = [];
    petLootMap[item].push({ petName: pet.name });
  }
}

// For a set of needed items, group them by location → items at that location
export function getLocationGroups(neededItems: string[]): Map<string, { type: string; items: string[] }> {
  const groups = new Map<string, { type: string; items: string[] }>();
  for (const item of neededItems) {
    const locs = locations[item] ?? [];
    for (const loc of locs) {
      if (!groups.has(loc.name)) groups.set(loc.name, { type: loc.type, items: [] });
      groups.get(loc.name)!.items.push(item);
    }
    const pets = petLootMap[item] ?? [];
    for (const { petName } of pets) {
      const key = `${petName} (pet)`;
      if (!groups.has(key)) groups.set(key, { type: 'pet', items: [] });
      if (!groups.get(key)!.items.includes(item)) groups.get(key)!.items.push(item);
    }
    const chests = locksmithSources[item] ?? [];
    for (const loc of chests) {
      if (!groups.has(loc.name)) groups.set(loc.name, { type: loc.type, items: [] });
      if (!groups.get(loc.name)!.items.includes(item)) groups.get(loc.name)!.items.push(item);
    }
  }
  return groups;
}
