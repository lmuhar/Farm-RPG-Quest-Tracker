import type { Quest } from './types';
import { parseItems, calcGrowsNeeded } from './utils';

interface RecipeLike { ingredients: { item: string; quantity: number }[] }

export interface CraftingCropNeed {
  item: string;
  have: number;
  totalNeeded: number;
  grows: number;
  growMinutes: number;
  totalMinutes: number;
  /** 'active' if any active quest needs it, otherwise 'nextup' */
  priority: 'active' | 'nextup';
  /** Quests whose crafted items use this crop, active quests first */
  quests: string[];
}

/**
 * Crops that go into crafting the items required by the active and next-up
 * quests, the same two tiers the Bottlenecks panel uses. Quests further down
 * a questline are left out on purpose: summing a whole questline made the list
 * too long to act on.
 */
export function craftingCropNeeds(
  activeQuests: Quest[],
  nextUpQuests: Quest[],
  inventory: Record<string, number>,
  cropTimes: { item: string; growMinutes: number }[],
  plotCount: number,
  recipeMap: Map<string, RecipeLike>,
): CraftingCropNeed[] {
  const cropByName = new Map(cropTimes.map(c => [c.item.toLowerCase(), c]));
  const activeIds = new Set(activeQuests.map(q => q.id));
  const agg = new Map<string, { totalNeeded: number; priority: 'active' | 'nextup'; quests: string[] }>();

  // Active first, so a crop needed by both keeps 'active' and lists active quests first
  const tiers: [Quest[], 'active' | 'nextup'][] = [
    [activeQuests, 'active'],
    [nextUpQuests.filter(q => !activeIds.has(q.id)), 'nextup'],
  ];
  for (const [quests, tier] of tiers) {
    for (const quest of quests) {
      for (const { item, quantity } of parseItems(quest.itemsRequired)) {
        if (cropByName.has(item.toLowerCase())) continue; // the crop itself is shown under crop grows
        const recipe = recipeMap.get(item.toLowerCase());
        if (!recipe) continue;
        for (const { item: ing, quantity: ingQty } of recipe.ingredients) {
          if (!cropByName.has(ing.toLowerCase())) continue;
          const existing = agg.get(ing) ?? { totalNeeded: 0, priority: tier, quests: [] };
          existing.totalNeeded += ingQty * quantity;
          existing.quests.push(quest.name);
          agg.set(ing, existing);
        }
      }
    }
  }

  return [...agg.entries()]
    .flatMap(([item, { totalNeeded, priority, quests }]) => {
      const have = inventory[item] ?? 0;
      const deficit = totalNeeded - have;
      if (deficit <= 0) return [];
      const crop = cropByName.get(item.toLowerCase())!;
      const grows = calcGrowsNeeded(deficit, plotCount);
      return [{ item, have, totalNeeded, grows, growMinutes: crop.growMinutes, totalMinutes: grows * crop.growMinutes, priority, quests }];
    })
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority === 'active' ? -1 : 1;
      return a.totalMinutes - b.totalMinutes;
    });
}
