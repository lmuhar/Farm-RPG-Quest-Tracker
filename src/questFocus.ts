// Logic behind the Quest Focus page: how each item a questline needs is
// grouped (craft now, crafting queue, crops, still collecting…), how the
// questline picker is ordered, and the summary numbers at the top.
import type { PlayerProfile, Quest, QuestStatus } from './types';
import {
  parseItems, calcGrowsNeeded, compareQuests, calcHoneyRuns, calcCutlassRuns,
  resolveRawIngredients, getQuestStatus,
} from './utils';
import type { ParsedItem } from './types';
import { recipeByName } from './recipeMap';
import type { Recipe } from './recipeMap';
import { itemLocations as defaultItemLocations, sourceHint } from './data/itemSources';
import { RARE_ITEMS, PET_ONLY_ITEMS, findTowerLevel, isFarmableItem } from './data/bottlenecks';
import { allQuests } from './data/quests';
import { getQuestBlockers, describeBlockers } from './questUnlocks';
import type { BottleneckEntry } from './dashboardNeeds';

type Inventory = Record<string, number>;
type CropTime = { item: string; growMinutes: number };
type ItemLocations = Record<string, { name: string; type: string; rate?: number }[]>;
export interface QuestWithStatus { quest: Quest; status: string }
export interface StatusCtx { player: PlayerProfile; questStatuses: Record<string, QuestStatus>; towerLevel: number }

export function getItemTierData(
  item: string,
  quantity: number,
  inventory: Inventory,
  cropTimes: CropTime[],
  plotCount: number,
  recipes: ReadonlyMap<string, Recipe> = recipeByName,
  locations: ItemLocations = defaultItemLocations,
) {
  const have = inventory[item] ?? 0;
  const deficit = Math.max(0, quantity - have);
  const pct = quantity > 0 ? Math.min(1, have / quantity) : 1;
  const done = have >= quantity;
  const isHoney = item.toLowerCase() === 'honey';
  const isCutlass = item.toLowerCase() === 'cutlass';
  const recipe = !isHoney && !isCutlass ? recipes.get(item.toLowerCase()) : undefined;
  const directIngredients = recipe && deficit > 0
    ? new Map(recipe.ingredients.map(({ item: ing, quantity: qty }) => [ing, qty * deficit]))
    : null;
  const isDirectCraftNow = !!directIngredients &&
    [...directIngredients.entries()].every(([ing, qty]) => (inventory[ing] ?? 0) >= qty);
  const rawMaterials = recipe && deficit > 0 ? resolveRawIngredients(item, deficit, recipes) : null;
  const isRawCraftNow = !isDirectCraftNow && !!rawMaterials &&
    [...rawMaterials.entries()].every(([ri, rq]) => (inventory[ri] ?? 0) >= rq);
  const isCraftNow = isDirectCraftNow || isRawCraftNow;
  const cropTime = !isHoney && !isCutlass
    ? cropTimes.find(c => c.item.toLowerCase() === item.toLowerCase())
    : undefined;
  const grows = cropTime && deficit > 0 ? calcGrowsNeeded(deficit, plotCount) : null;
  const totalTime = grows && cropTime ? grows * cropTime.growMinutes : null;
  const seedsHave = grows ? (inventory[`${item} Seeds`] ?? 0) : 0;
  const seedsToBuy = grows ? Math.max(0, grows * plotCount - seedsHave) : 0;
  const honey = isHoney && deficit > 0 ? calcHoneyRuns(deficit) : null;
  const honeyRadishHave = honey ? (inventory['Radish'] ?? 0) : 0;
  const honeyGrows = honey ? calcGrowsNeeded(Math.max(0, honey.radishes - honeyRadishHave), plotCount) : 0;
  const cutlass = isCutlass && deficit > 0 ? calcCutlassRuns(deficit) : null;
  const cutlassStaffHave = cutlass ? (inventory['Tribal Staff'] ?? 0) : 0;
  const allLocs = locations[item] ?? [];
  const sourcesOf = (type: string) => allLocs.filter(l => l.type === type).map(l => l.name);
  return {
    item, quantity, have, deficit, pct, done,
    recipe, directIngredients, rawMaterials,
    isDirectCraftNow, isRawCraftNow, isCraftNow,
    cropTime, grows, totalTime, seedsHave, seedsToBuy,
    isHoney, isCutlass, honey, honeyRadishHave, honeyGrows, cutlass, cutlassStaffHave,
    fishingSources: sourcesOf('fishing'),
    exploreSources: sourcesOf('explore'),
    farmingSources: sourcesOf('farming'),
    miningSources: sourcesOf('mining'),
  };
}

export type ItemData = ReturnType<typeof getItemTierData>;
export type Tier = 'directCraft' | 'rawCraft' | 'craftingQueue' | 'crop' | 'collecting' | 'temple' | 'fishing' | 'explore' | 'mining' | 'farming';

// Which "still collecting" group an item belongs to
export function collectingTier(d: ItemData): Tier {
  if (d.isHoney || d.isCutlass) return 'temple';
  if (d.fishingSources.length > 0) return 'fishing';
  if (d.exploreSources.length > 0) return 'explore';
  if (d.miningSources.length > 0) return 'mining';
  if (d.farmingSources.length > 0) return 'farming';
  return 'collecting';
}

// Crafted items that are ingredients of other items being crafted, mapped to
// the items they're used for, so they can be made first.
export function craftUsage(items: ItemData[]): Map<string, string[]> {
  const crafting = new Set(items.filter((d) => d.recipe).map((d) => d.item));
  const usedBy = new Map<string, string[]>();
  for (const d of items) {
    for (const { item: ing } of d.recipe?.ingredients ?? []) {
      if (ing !== d.item && crafting.has(ing)) usedBy.set(ing, [...(usedBy.get(ing) ?? []), d.item]);
    }
  }
  return usedBy;
}

// Ingredients of other queued items first, then the original order
export function craftFirst(list: ItemData[], usedBy: Map<string, string[]>): ItemData[] {
  return [...list].sort((a, b) => (usedBy.get(b.item)?.length ?? 0) - (usedBy.get(a.item)?.length ?? 0));
}

// Splits items into the page's tiers: stocked, craft now from what you have,
// craft now from raw materials, crafting queue, crops (quickest first) and
// everything else that still has to be collected.
export function itemTiers(all: ItemData[]) {
  const open = all.filter(i => !i.done);
  const usedBy = craftUsage(open);
  return {
    usedBy,
    done:          all.filter(i => i.done),
    directCraft:   craftFirst(open.filter(i => i.isDirectCraftNow), usedBy),
    rawCraft:      craftFirst(open.filter(i => i.isRawCraftNow), usedBy),
    craftingQueue: craftFirst(open.filter(i => !i.isCraftNow && i.recipe && !i.isHoney && !i.isCutlass), usedBy),
    crops:         open.filter(i => !i.isCraftNow && !i.recipe && i.cropTime && !i.isHoney && !i.isCutlass)
                       .sort((a, b) => a.cropTime!.growMinutes - b.cropTime!.growMinutes),
    collecting:    open.filter(i => !i.isCraftNow && !i.recipe && !i.cropTime),
  };
}

// Total of each item still needed by the quests that aren't completed
export function remainingNeeds(questsWithStatus: QuestWithStatus[]): Map<string, number> {
  const need = new Map<string, number>();
  for (const { quest, status } of questsWithStatus) {
    if (status === 'completed') continue;
    for (const { item, quantity } of parseItems(quest.itemsRequired)) need.set(item, (need.get(item) ?? 0) + quantity);
  }
  return need;
}

const LOCATION_NOUN: Record<string, string> = { fishing: 'catches', explore: 'explores', mining: 'digs' };

// Where to gather a base material: its best drop location with an estimate,
// otherwise the general "where to get it" hint.
export function gatherHint(item: string, shortfall: number, locations: ItemLocations = defaultItemLocations): string | null {
  let best: { name: string; type: string; rate: number } | null = null;
  for (const loc of locations[item] ?? []) {
    if (loc.rate && LOCATION_NOUN[loc.type] && (!best || loc.rate < best.rate)) best = { name: loc.name, type: loc.type, rate: loc.rate };
  }
  if (best) return `${best.name} · ~${Math.ceil(shortfall * best.rate).toLocaleString()} ${LOCATION_NOUN[best.type]}`;
  const loc = (locations[item] ?? [])[0];
  return loc ? loc.name : sourceHint(item);
}

// One combined list of the base materials every queued craft still needs,
// minus what's in inventory, biggest shortfall first.
export function baseMaterials(items: ItemData[], inventory: Inventory) {
  const need = new Map<string, number>();
  for (const d of items) for (const [raw, qty] of d.rawMaterials ?? []) need.set(raw, (need.get(raw) ?? 0) + qty);
  const rows = [...need.entries()].map(([item, total]) => {
    const have = inventory[item] ?? 0;
    return { item, total, have, shortfall: Math.max(0, total - have) };
  });
  return {
    short: rows.filter((r) => r.shortfall > 0).sort((a, b) => b.shortfall - a.shortfall),
    stocked: rows.filter((r) => r.shortfall === 0).length,
  };
}

// Items still needed, grouped by the locations that drop them, busiest location first
export function locationGroups(questsWithStatus: QuestWithStatus[], inventory: Inventory, locations: ItemLocations = defaultItemLocations) {
  const locMap = new Map<string, { type: string; items: { item: string; quantity: number; have: number; rate?: number }[] }>();
  for (const [item, quantity] of remainingNeeds(questsWithStatus)) {
    const have = inventory[item] ?? 0;
    if (have >= quantity) continue;
    for (const loc of locations[item] ?? []) {
      if (!locMap.has(loc.name)) locMap.set(loc.name, { type: loc.type, items: [] });
      locMap.get(loc.name)!.items.push({ item, quantity, have, rate: loc.rate });
    }
  }
  return [...locMap.entries()]
    .map(([name, { type, items }]) => ({ name, type, items: items.sort((a, b) => a.item.localeCompare(b.item)) }))
    .sort((a, b) => b.items.length - a.items.length);
}

// Questlines with an active quest (plus the tracked one), ordered: lines with
// no bottleneck first, then bottlenecked lines with the most runway left before
// the wall, then lines whose next quest needs more than the inventory can hold.
// A "bottleneck" is a rare or pet-only item a quest needs that isn't stocked.
export function rankFocusQuestlines(
  ctx: StatusCtx & { trackedQuestline: string; inventory: Inventory; cropTimes: CropTime[]; inventoryMax: number },
  quests: Quest[] = allQuests,
) {
  const { player, questStatuses, towerLevel, trackedQuestline, inventory, cropTimes, inventoryMax } = ctx;
  const status = (q: Quest) => getQuestStatus(q, player, questStatuses, towerLevel);
  const active = new Set<string>();
  for (const q of quests) if (q.questline && status(q) === 'active') active.add(q.questline);
  // Always include the selected questline so the control never has a missing option
  if (trackedQuestline) active.add(trackedQuestline);

  // A crop is never a bottleneck: it can always be grown. PET_ONLY_ITEMS sweeps up
  // ordinary crops, and isFarmableItem also checks masteries.json's farming list.
  const isBottleneck = (item: string) => (RARE_ITEMS.has(item) || PET_ONLY_ITEMS.has(item)) && !isFarmableItem(item, cropTimes);

  const withBottleneckInfo = [...active].map((name) => {
    const lineQuests = quests.filter((q) => q.questline === name).sort((a, b) => compareQuests(a.name, b.name));
    const startIdx = lineQuests.findIndex((q) => status(q) !== 'completed');
    const blockedByInventory = startIdx >= 0 &&
      parseItems(lineQuests[startIdx].itemsRequired).some(({ quantity }) => quantity > inventoryMax);
    let questsUntilBottleneck: number | null = null;
    if (startIdx >= 0) {
      for (let i = startIdx; i < lineQuests.length; i++) {
        const blocked = parseItems(lineQuests[i].itemsRequired).some(
          ({ item, quantity }) => isBottleneck(item) && (inventory[item] ?? 0) < quantity,
        );
        if (blocked) { questsUntilBottleneck = i - startIdx; break; }
      }
    }
    return { name, questsUntilBottleneck, blockedByInventory };
  });

  return withBottleneckInfo.sort((a, b) => {
    if (a.blockedByInventory !== b.blockedByInventory) return a.blockedByInventory ? 1 : -1;
    if (a.blockedByInventory) return a.name.localeCompare(b.name);
    const aNone = a.questsUntilBottleneck === null;
    const bNone = b.questsUntilBottleneck === null;
    if (aNone !== bNone) return aNone ? -1 : 1;
    if (!aNone && a.questsUntilBottleneck !== b.questsUntilBottleneck) {
      return b.questsUntilBottleneck! - a.questsUntilBottleneck!;
    }
    return a.name.localeCompare(b.name);
  });
}

export interface RewardSource { questName: string; questline: string; quantity: number; isActive: boolean }

// Rewards from the unfinished quests of every other questline that has an
// active quest, keyed by item, with rewards from active quests first.
export function otherLineRewards(ctx: StatusCtx & { trackedQuestline: string }, quests: Quest[] = allQuests): Map<string, RewardSource[]> {
  const { player, questStatuses, towerLevel, trackedQuestline } = ctx;
  const status = (q: Quest) => getQuestStatus(q, player, questStatuses, towerLevel);
  const activeLines = new Set<string>();
  for (const q of quests) {
    if (q.questline && q.questline !== trackedQuestline && status(q) === 'active') activeLines.add(q.questline);
  }
  const map = new Map<string, RewardSource[]>();
  const lineQuests = quests.filter((q) => activeLines.has(q.questline)).sort((a, b) => compareQuests(a.name, b.name));
  for (const q of lineQuests) {
    const s = status(q);
    if (s === 'completed') continue;
    for (const { item, quantity } of parseItems(q.rewardItems)) {
      const list = map.get(item) ?? [];
      list.push({ questName: q.name, questline: q.questline, quantity, isActive: s === 'active' });
      map.set(item, list);
    }
  }
  for (const list of map.values()) list.sort((a, b) => Number(b.isActive) - Number(a.isActive));
  return map;
}

// What's holding back the next quest in this line that isn't active yet. An
// active prerequisite is skipped: finishing that is already the plan.
export function nextBlocked(quests: Quest[], ctx: StatusCtx, trackedQuestline: string) {
  const { questStatuses, towerLevel } = ctx;
  const next = quests.find((q) => questStatuses[q.id] !== 'completed' && questStatuses[q.id] !== 'active');
  if (!next) return undefined;
  const blockers = getQuestBlockers(next, ctx);
  if (blockers.prereq && questStatuses[blockers.prereq.id] === 'active') blockers.prereq = undefined;
  const steps = describeBlockers(blockers, towerLevel, trackedQuestline);
  return steps.length > 0 ? { quest: next, steps } : undefined;
}

// Share of the remaining quests' items already gathered. Each item counts
// equally, so one 3,000-stack doesn't drown out everything else.
export function itemsGatheredPct(questsWithStatus: QuestWithStatus[], inventory: Inventory): number | null {
  const need = remainingNeeds(questsWithStatus);
  if (need.size === 0) return null;
  let sum = 0;
  for (const [item, n] of need) sum += Math.min(1, (inventory[item] ?? 0) / n);
  return Math.round((sum / need.size) * 100);
}

// Items in the next unfinished quest that need more than the inventory can hold
export function overCapItems(questsWithStatus: QuestWithStatus[], inventoryMax: number): { quest: string; items: ParsedItem[] } | null {
  const next = questsWithStatus.find(({ status }) => status !== 'completed');
  if (!next) return null;
  const items = parseItems(next.quest.itemsRequired).filter(({ quantity }) => quantity > inventoryMax);
  return items.length ? { quest: next.quest.name, items } : null;
}

// Rare and pet-only items the remaining quests need and you don't have enough
// of, the ones needed by the most quests first (top 10).
export function focusBottlenecks(questsWithStatus: QuestWithStatus[], inventory: Inventory, cropTimes: CropTime[], towerLevel: number): BottleneckEntry[] {
  const itemMap = new Map<string, number>();
  const itemQuestCount = new Map<string, number>();
  for (const { quest, status } of questsWithStatus) {
    if (status === 'completed') continue;
    for (const { item, quantity } of parseItems(quest.itemsRequired)) {
      itemMap.set(item, (itemMap.get(item) ?? 0) + quantity);
      itemQuestCount.set(item, (itemQuestCount.get(item) ?? 0) + 1);
    }
  }
  const entries: BottleneckEntry[] = [];
  for (const [item, totalNeeded] of itemMap.entries()) {
    const have = inventory[item] ?? 0;
    if (have >= totalNeeded) continue;
    if (isFarmableItem(item, cropTimes)) continue;
    let location: string;
    if (RARE_ITEMS.has(item)) location = RARE_ITEMS.get(item)!;
    else if (PET_ONLY_ITEMS.has(item)) location = 'Pet drops';
    else continue;
    entries.push({ item, have, need: totalNeeded, location, questCount: itemQuestCount.get(item)!, towerLv: findTowerLevel(item, towerLevel) });
  }
  return entries.sort((a, b) => b.questCount! - a.questCount!).slice(0, 10);
}

export type QuestFilter = 'active' | 'upcoming' | 'completed';

// The quests shown under each filter. Active quests come closest-to-done first
// (average share of each item already in inventory).
export function filterQuests(questsWithStatus: QuestWithStatus[], filter: QuestFilter, inventory: Inventory): QuestWithStatus[] {
  if (filter === 'upcoming') return questsWithStatus.filter(({ status }) => status !== 'completed' && status !== 'active');
  if (filter === 'completed') return questsWithStatus.filter(({ status }) => status === 'completed');
  const score = (quest: Quest) => {
    const items = parseItems(quest.itemsRequired);
    if (items.length === 0) return 1;
    const total = items.reduce((sum, { item, quantity }) => sum + Math.min(inventory[item] ?? 0, quantity) / quantity, 0);
    return total / items.length;
  };
  return questsWithStatus.filter(({ status }) => status === 'active').sort((a, b) => score(b.quest) - score(a.quest));
}
