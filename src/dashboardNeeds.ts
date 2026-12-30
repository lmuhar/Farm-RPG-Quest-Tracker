// Logic behind the Dashboard's sections: what you can turn in or craft now,
// crops to grow, bottlenecks, gold fish, things to craft or cook, quests that
// only need crafting and growing, and NPC hints.
import type { PlayerProfile, Quest } from './types';
import { parseItems, calcGrowsNeeded, calcHoneyRuns, calcCutlassRuns, resolveRawIngredients } from './utils';
import type { Recipe } from './recipeMap';
import { RARE_ITEMS, PET_ONLY_ITEMS, findTowerLevel, isFarmableItem } from './data/bottlenecks';
import npcsData from './data/npcs.json';

type Inventory = Record<string, number>;
type CropTime = { item: string; growMinutes: number };
type RecipeMap = ReadonlyMap<string, Recipe>;
type Priority = 'active' | 'nextup';

export interface BottleneckEntry {
  item: string;
  have: number;
  need: number;
  location: string;
  towerLv?: { level: number; levelsAway: number };
  /** How many active quests need this item (Dashboard) */
  activeCount?: number;
  /** How many next-up quests need this item (Dashboard) */
  nextupCount?: number;
  /** How many quests in the questline need this item (QuestFocus) */
  questCount?: number;
}

export interface DashboardCtx {
  inventory: Inventory;
  cropTimes: CropTime[];
  plotCount: number;
  inventoryMax: number;
  recipeMap: RecipeMap;
  towerLevel: number;
}

// "for Quest A, Quest B +3 more"
export function forQuests(names: string[], max = 3): string {
  const unique = [...new Set(names)];
  const more = unique.length - max;
  return `for ${unique.slice(0, max).join(', ')}${more > 0 ? ` +${more} more` : ''}`;
}

export function questsNeeding(item: string, quests: Quest[]): string[] {
  const key = item.toLowerCase();
  return quests.filter(q => parseItems(q.itemsRequired).some(p => p.item.toLowerCase() === key)).map(q => q.name);
}

// A cooking item is anything whose recipe needs a Cooking Pot. Some items are
// tagged method 'cooking' in masteries.json without actually requiring one
// (e.g. Peach Juice), so that tag alone isn't a reliable signal.
export function isCookingItem(recipe: Recipe | undefined): boolean {
  return recipe ? recipe.ingredients.some(ing => ing.item.toLowerCase() === 'cooking pot') : false;
}

// Gold fish items catchable only via manual fishing with mealworms, mapped to their fishing location
export const GOLD_FISH = new Map<string, string>([
  ['Gold Drum',     'Small Pond'],
  ['Gold Trout',    'Farm Pond'],
  ['Gold Sea Bass', 'Small Island'],
  ['Gold Catfish',  'Crystal River'],
  ['Gold Flier',    'Lake Tempest'],
  ['Gold Sea Crest','Glacier Lake'],
  ['Gold Jelly',    "Pirate's Cove"],
  ['Gold Coral',    'Large Island'],
  ['Gold Boot',     'Large Island'],
]);

const sumNeeds = (quests: Quest[]) => {
  const map = new Map<string, number>();
  for (const q of quests) {
    for (const { item, quantity } of parseItems(q.itemsRequired)) map.set(item, (map.get(item) ?? 0) + quantity);
  }
  return map;
};

export interface CropNeed { item: string; have: number; totalNeeded: number; grows: number; growMinutes: number; totalMinutes: number; priority: Priority }

// The Dashboard's top sections, from the active quests and the next-up quest
// of each questline.
export function doNowNeeds(activeQuests: Quest[], nextUpQuests: Quest[], ctx: DashboardCtx) {
  const { inventory, cropTimes, plotCount, inventoryMax, recipeMap, towerLevel } = ctx;
  const allQ = [...activeQuests, ...nextUpQuests];
  const itemMap = sumNeeds(activeQuests);

  const readyToTurnIn = activeQuests.filter(q =>
    parseItems(q.itemsRequired).every(({ item, quantity }) => (inventory[item] ?? 0) >= quantity),
  );

  // Craft now: all direct ingredients in inventory, total within inventoryMax
  const craftNowItems: { item: string; deficit: number; totalNeeded: number }[] = [];
  for (const [item, totalNeeded] of itemMap.entries()) {
    if (totalNeeded > inventoryMax) continue; // can't hold this many
    const deficit = totalNeeded - (inventory[item] ?? 0);
    if (deficit <= 0) continue;
    const recipe = recipeMap.get(item.toLowerCase());
    if (!recipe) continue;
    const direct = new Map(recipe.ingredients.map(({ item: ing, quantity: qty }) => [ing, qty * deficit]));
    if ([...direct].every(([ing, qty]) => (inventory[ing] ?? 0) >= qty)) {
      craftNowItems.push({ item, deficit, totalNeeded });
    }
  }

  // Crops to grow: active quests first, then next-up items not already listed;
  // within each, the quickest first
  const cropItems: CropNeed[] = [];
  const addCrops = (needs: Map<string, number>, priority: Priority, skip: Set<string>) => {
    const list: CropNeed[] = [];
    for (const [item, totalNeeded] of needs.entries()) {
      if (skip.has(item.toLowerCase())) continue;
      if (totalNeeded > inventoryMax) continue;
      const have = inventory[item] ?? 0;
      const deficit = totalNeeded - have;
      if (deficit <= 0) continue;
      const crop = cropTimes.find(c => c.item.toLowerCase() === item.toLowerCase());
      if (crop) {
        const grows = calcGrowsNeeded(deficit, plotCount);
        list.push({ item, have, totalNeeded, grows, growMinutes: crop.growMinutes, totalMinutes: grows * crop.growMinutes, priority });
      }
    }
    cropItems.push(...list.sort((a, b) => a.totalMinutes - b.totalMinutes));
  };
  addCrops(itemMap, 'active', new Set());
  addCrops(sumNeeds(nextUpQuests), 'nextup', new Set(cropItems.map(c => c.item.toLowerCase())));

  // Bottleneck items: curated rare items + pet-only drops
  const bottleneckMap = new Map<string, Required<Omit<BottleneckEntry, 'item' | 'questCount' | 'towerLv'>> & { towerLv?: BottleneckEntry['towerLv'] }>();
  for (const q of allQ) {
    const isNextUp = !activeQuests.includes(q);
    for (const { item, quantity } of parseItems(q.itemsRequired)) {
      const have = inventory[item] ?? 0;
      if (have >= quantity) continue;
      if (isFarmableItem(item, cropTimes)) continue;
      let location: string;
      if (RARE_ITEMS.has(item)) location = RARE_ITEMS.get(item)!;
      else if (PET_ONLY_ITEMS.has(item)) location = 'Pet drops';
      else continue;
      const existing = bottleneckMap.get(item) ?? { activeCount: 0, nextupCount: 0, have, need: 0, location, towerLv: findTowerLevel(item, towerLevel) };
      if (isNextUp) existing.nextupCount++;
      else existing.activeCount++;
      existing.need = Math.max(existing.need, quantity);
      bottleneckMap.set(item, existing);
    }
  }
  // Honey and Cutlass come from temples, shown with the runs still needed
  for (const [templeItem, location, calcRuns] of [
    ['Honey', 'Honey Temple', calcHoneyRuns] as const,
    ['Cutlass', 'Cutlass Temple', calcCutlassRuns] as const,
  ]) {
    let activeCount = 0, nextupCount = 0, totalNeed = 0;
    const have = inventory[templeItem] ?? 0;
    for (const q of allQ) {
      const isNextUp = !activeQuests.includes(q);
      for (const { item, quantity } of parseItems(q.itemsRequired)) {
        if (item !== templeItem || have >= quantity) continue;
        totalNeed = Math.max(totalNeed, quantity);
        if (isNextUp) nextupCount++; else activeCount++;
      }
    }
    if (activeCount > 0 || nextupCount > 0) {
      const { runs } = calcRuns(totalNeed - have);
      bottleneckMap.set(templeItem, { activeCount, nextupCount, have, need: totalNeed, location: `${location} · ${runs} run${runs !== 1 ? 's' : ''}` });
    }
  }

  const bottlenecks: BottleneckEntry[] = [...bottleneckMap.entries()]
    .map(([item, { activeCount, nextupCount, have, need, location, towerLv }]) => ({ item, activeCount, nextupCount, have, need, location, towerLv }))
    .sort((a, b) => b.activeCount - a.activeCount || b.nextupCount - a.nextupCount)
    .slice(0, 10);

  // Gold fish needed for active/next-up quests
  const goldFishMap = new Map<string, { have: number; need: number; location: string }>();
  for (const q of allQ) {
    for (const { item, quantity } of parseItems(q.itemsRequired)) {
      const location = GOLD_FISH.get(item);
      if (!location) continue;
      const have = inventory[item] ?? 0;
      if (have >= quantity) continue;
      const existing = goldFishMap.get(item);
      if (!existing) goldFishMap.set(item, { have, need: quantity, location });
      else existing.need = Math.max(existing.need, quantity);
    }
  }
  const goldFishNeeds = [...goldFishMap.entries()]
    .map(([item, { have, need, location }]) => ({ item, have, need, location }))
    .sort((a, b) => a.item.localeCompare(b.item));

  return { readyToTurnIn, craftNowItems, cropItems, bottlenecks, goldFishNeeds };
}

export interface Ingredient { item: string; needed: number; have: number; ready: boolean }
export interface CraftNeed {
  item: string;
  deficit: number;
  totalNeeded: number;
  priority: Priority;
  quests: string[];
  readiness: 'now' | 'soon';
  ingredients: Ingredient[];
}

const CRAFT_EXCLUDED = new Set(['board', 'rope', 'twine']);

// Items with a recipe that active quests (then next-up quests) need. `cooking`
// picks the meals (recipes needing a Cooking Pot) or everything else; the craft
// list also leaves out crops and Board, Rope and Twine. Ready-to-make first.
export function craftNeeds(activeQuests: Quest[], nextUpQuests: Quest[], ctx: Omit<DashboardCtx, 'plotCount' | 'towerLevel'>, cooking: boolean): CraftNeed[] {
  const { inventory, cropTimes, inventoryMax, recipeMap } = ctx;
  const cropSet = new Set(cropTimes.map(c => c.item.toLowerCase()));
  const allItemMap = new Map<string, { totalNeeded: number; priority: Priority; quests: string[] }>();
  for (const q of activeQuests) {
    for (const { item, quantity } of parseItems(q.itemsRequired)) {
      const ex = allItemMap.get(item);
      allItemMap.set(item, { totalNeeded: (ex?.totalNeeded ?? 0) + quantity, priority: 'active', quests: [...(ex?.quests ?? []), q.name] });
    }
  }
  for (const q of nextUpQuests) {
    for (const { item, quantity } of parseItems(q.itemsRequired)) {
      if (allItemMap.has(item)) continue;
      allItemMap.set(item, { totalNeeded: quantity, priority: 'nextup', quests: [q.name] });
    }
  }

  const result: CraftNeed[] = [];
  for (const [item, { totalNeeded, priority, quests }] of allItemMap.entries()) {
    if (!cooking && (CRAFT_EXCLUDED.has(item.toLowerCase()) || cropSet.has(item.toLowerCase()))) continue;
    if (totalNeeded > inventoryMax) continue;
    const deficit = totalNeeded - (inventory[item] ?? 0);
    if (deficit <= 0) continue;
    const recipe = recipeMap.get(item.toLowerCase());
    if (!recipe || isCookingItem(recipe) !== cooking) continue;
    const ingredients = recipe.ingredients.map(({ item: ing, quantity: qty }) => {
      const needed = qty * deficit;
      const have = inventory[ing] ?? 0;
      return { item: ing, needed, have, ready: have >= needed };
    });
    const readiness = ingredients.every(i => i.ready) ? 'now' : 'soon';
    result.push({ item, deficit, totalNeeded, priority, quests, readiness, ingredients });
  }

  const rank = (c: CraftNeed) => (c.readiness === 'now' ? 0 : 2) + (c.priority === 'active' ? 0 : 1);
  return result.sort((a, b) => rank(a) - rank(b) || a.item.localeCompare(b.item));
}

interface Growable { grows?: number; growMinutes?: number; totalMinutes?: number }
export interface CraftGrowIngredient extends Growable {
  item: string;
  have: number;
  needed: number;
  ready: boolean;
  subIngredients?: ({ item: string; have: number; needed: number; ready: boolean } & Growable)[];
}
export interface CraftGrowQuest {
  quest: Quest;
  craftItems: { item: string; have: number; need: number; ingredients: CraftGrowIngredient[] }[];
  cropItems: { item: string; have: number; need: number; grows: number; growMinutes: number; totalMinutes: number }[];
  pctReady: number;
  closeToReady: boolean;
}

// Active quests that are only held up by items with a known recipe and/or
// items that can be grown, excluded only when a real rare/pet-only bottleneck
// sits somewhere in the chain. Closest to ready first.
export function craftGrowQuests(activeQuests: Quest[], ctx: Omit<DashboardCtx, 'towerLevel'>): CraftGrowQuest[] {
  const { inventory, cropTimes, plotCount, inventoryMax, recipeMap } = ctx;
  // isCrop is strict (only crops with a configured grow time) since it needs
  // real growMinutes. isBottleneck uses the broader masteries-backed farmable
  // check, so an untracked crop (e.g. Potato) never wrongly excludes a quest.
  const cropOf = (item: string) => cropTimes.find(c => c.item.toLowerCase() === item.toLowerCase());
  const isBottleneck = (item: string) => (RARE_ITEMS.has(item) || PET_ONLY_ITEMS.has(item)) && !isFarmableItem(item, cropTimes);
  const growTime = (item: string, deficit: number): Growable => {
    const crop = cropOf(item);
    if (!crop) return {};
    const grows = calcGrowsNeeded(deficit, plotCount);
    return { grows, growMinutes: crop.growMinutes, totalMinutes: grows * crop.growMinutes };
  };

  const results: CraftGrowQuest[] = [];
  for (const q of activeQuests) {
    const items = parseItems(q.itemsRequired);
    if (items.length === 0) continue;
    if (items.some(({ quantity }) => quantity > inventoryMax)) continue; // can never hold enough

    const missing = items.filter(({ item, quantity }) => (inventory[item] ?? 0) < quantity);
    if (missing.length === 0) continue; // already ready to turn in

    const craftableMissing = missing.filter(({ item }) => !cropOf(item) && recipeMap.has(item.toLowerCase()));
    const cropMissing = missing.filter(({ item }) => cropOf(item));
    if (craftableMissing.length === 0 && cropMissing.length === 0) continue; // nothing to craft or grow

    const otherMissing = missing.filter(({ item }) => !cropOf(item) && !recipeMap.has(item.toLowerCase()));
    if (otherMissing.some(({ item }) => isBottleneck(item))) continue; // real bottleneck

    // Items to craft, with their direct ingredients and one level of nested
    // breakdown for ingredients that are themselves craftable
    const craftItems: CraftGrowQuest['craftItems'] = [];
    const rawMap = new Map<string, number>();
    for (const { item, quantity } of craftableMissing) {
      const have = inventory[item] ?? 0;
      const deficit = quantity - have;
      const recipe = recipeMap.get(item.toLowerCase())!;
      const ingredients = recipe.ingredients.map(({ item: ing, quantity: ingQty }): CraftGrowIngredient => {
        const needed = ingQty * deficit;
        const haveIng = inventory[ing] ?? 0;
        const ready = haveIng >= needed;
        if (ready) return { item: ing, have: haveIng, needed, ready };
        const ingDeficit = needed - haveIng;
        if (cropOf(ing)) return { item: ing, have: haveIng, needed, ready, ...growTime(ing, ingDeficit) };
        const subRecipe = recipeMap.get(ing.toLowerCase());
        const subIngredients = subRecipe?.ingredients.map(({ item: subIng, quantity: subQty }) => {
          const subNeeded = subQty * ingDeficit;
          const subHave = inventory[subIng] ?? 0;
          const subReady = subHave >= subNeeded;
          return { item: subIng, have: subHave, needed: subNeeded, ready: subReady, ...(subReady ? {} : growTime(subIng, subNeeded - subHave)) };
        });
        return { item: ing, have: haveIng, needed, ready, subIngredients };
      });
      craftItems.push({ item, have, need: quantity, ingredients });
      // Fully-resolved raw materials, used only for readiness and the bottleneck check
      for (const [rawItem, rawQty] of resolveRawIngredients(item, deficit, recipeMap)) {
        rawMap.set(rawItem, (rawMap.get(rawItem) ?? 0) + rawQty);
      }
    }

    let rawBlocked = false;
    let totalNeed = 0, totalHave = 0;
    for (const [rawItem, need] of rawMap) {
      const have = inventory[rawItem] ?? 0;
      if (have < need && isBottleneck(rawItem)) rawBlocked = true;
      totalNeed += need;
      totalHave += Math.min(have, need);
    }
    if (rawBlocked) continue;

    // Items that just need to be grown
    const cropItems: CraftGrowQuest['cropItems'] = [];
    for (const { item, quantity } of cropMissing) {
      const have = inventory[item] ?? 0;
      const grow = growTime(item, quantity - have) as Required<Growable>;
      cropItems.push({ item, have, need: quantity, ...grow });
      totalNeed += quantity;
      totalHave += Math.min(have, quantity);
    }

    const pctReady = totalNeed > 0 ? totalHave / totalNeed : 1;
    results.push({ quest: q, craftItems, cropItems, pctReady, closeToReady: pctReady >= 0.75 });
  }

  return results.sort((a, b) => b.pctReady - a.pctReady);
}

interface LovedItemStat { item: string; have: number; atMax: boolean; nearMax: boolean }

export const COOKING_UNLOCKS = [
  { recipe: 'Mushroom Stew', npc: 'Holger', npcLvRequired: 40, cookingLvRequired: 20,
    lovedItems: ['Wooden Table', 'Gold Trout', 'Mug of Beer', 'Potato'] },
  { recipe: 'Breakfast Boost', npc: 'Lorn', npcLvRequired: 40, cookingLvRequired: 40,
    lovedItems: ['Glass Orb', 'Milk', 'Gold Peas', 'Small Prawn', 'Shrimp'] },
  { recipe: 'Hickory Omelette', npc: 'Mariya', npcLvRequired: 40, cookingLvRequired: 35,
    lovedItems: ['Tomato', 'Shrimp-a-Plenty', 'Onion Soup', 'Over The Moon', 'Quandary Chowder', "Cat's Meow", 'Sea Pincher Special', 'Leather Diary', 'Mushroom Stew'] },
  { recipe: 'Quandary Chowder', npc: 'Jill', npcLvRequired: 50, cookingLvRequired: 25,
    lovedItems: ['Yellow Perch', 'Mushroom Paste', 'MIAB', 'Corn', 'Leather', 'Corn Husk Doll', 'Peach'] },
  { recipe: 'Shrimp-a-Plenty', npc: 'Cecil', npcLvRequired: 60, cookingLvRequired: 0,
    lovedItems: ['MIAB', 'Shiny Beetle', 'Old Boot', 'Yarn', 'Horned Beetle', 'Grasshopper', 'Leather', 'Gold Aquamarine Ring'] },
];

// Cooking recipes you haven't unlocked yet: the NPC and Cooking levels still
// needed, and how many of the NPC's loved items you hold (near max at 90%).
export function cookingHints(player: PlayerProfile, inventory: Inventory, inventoryMax: number) {
  return COOKING_UNLOCKS.flatMap((unlock) => {
    const npcLv = player.npcLevels[unlock.npc] ?? 0;
    const cookingLv = player.cookingLv ?? 0;
    const npcMet = npcLv >= unlock.npcLvRequired;
    const cookingMet = cookingLv >= unlock.cookingLvRequired;
    if (npcMet && cookingMet) return [];
    const lovedItemStats: LovedItemStat[] = unlock.lovedItems.map((item) => {
      const have = inventory[item] ?? 0;
      const pct = inventoryMax > 0 ? have / inventoryMax : 0;
      return { item, have, atMax: have >= inventoryMax, nearMax: pct >= 0.9 };
    });
    return [{ ...unlock, npcLv, cookingLv, npcMet, cookingMet, lovedItemStats }];
  });
}

export const HELP_REQUEST_NPCS = [
  { npc: 'Buddy',          nextHelpLv: 90 },
  { npc: 'Captain Thomas', nextHelpLv: 20 },
  { npc: 'Geist',          nextHelpLv: 25 },
  { npc: 'ROOMBA',         nextHelpLv: 40 },
  { npc: 'Lorn',           nextHelpLv: 60 },
  { npc: 'George',         nextHelpLv: 70 },
  { npc: 'Jill',           nextHelpLv: 96 },
  { npc: 'Gary Bearson V', nextHelpLv: 80 },
  { npc: 'Goostav',        nextHelpLv: 80 },
  { npc: 'Rosalie',        nextHelpLv: 50 },
  { npc: 'Thomas',         nextHelpLv: 40 },
  { npc: 'Vincent',        nextHelpLv: 30 },
  { npc: 'Borgen',         nextHelpLv: 60 },
  { npc: 'Ric Ryph',       nextHelpLv: 30 },
  { npc: 'Mummy',          nextHelpLv: 30 },
  { npc: 'Star Meerif',    nextHelpLv: 30 },
  { npc: 'frank',          nextHelpLv: 40 },
  { npc: 'Mariya',         nextHelpLv: 50 },
  { npc: 'Baba Gec',       nextHelpLv: 30 },
  { npc: 'Cid',            nextHelpLv: 30 },
];

const npcItemsMap = new Map((npcsData as { name: string; items: string[] }[]).map(n => [n.name, n.items]));

// NPCs below the level of their next help request, closest first, with how
// many of their loved items you hold (near max at 200).
export function helpRequestHints(
  player: PlayerProfile, inventory: Inventory, inventoryMax: number,
  npcItems: ReadonlyMap<string, string[]> = npcItemsMap,
) {
  return HELP_REQUEST_NPCS
    .map((entry) => {
      const npcLv = player.npcLevels[entry.npc] ?? 0;
      const lovedItemStats: LovedItemStat[] = (npcItems.get(entry.npc) ?? []).map((item) => {
        const have = inventory[item] ?? 0;
        return { item, have, atMax: have >= inventoryMax, nearMax: have >= 200 };
      });
      return { ...entry, npcLv, met: npcLv >= entry.nextHelpLv, lovedItemStats, gap: entry.nextHelpLv - npcLv };
    })
    .filter(({ met }) => !met)
    .sort((a, b) => a.gap - b.gap);
}
