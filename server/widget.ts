// What the iOS widget shows, worked out from the saved tracker state with the
// same code the app and the Chrome extension use.
import { itemNeeds, activeQuests } from '../src/itemNeeds';
import { HOLD_LINES, buildHoldPlan, currentIndex, shortQuestName } from '../src/holdQuests';
import { parseItems } from '../src/utils';
import { craftingCropNeeds } from '../src/craftingCrops';
import { nextUpQuestsFor } from '../src/nextUpQuests';
import { buildRecipeMap } from '../src/recipeMap';
import { mergeCropTimes } from '../src/cropTimes';
import type { CropTime, GrowQueueItem, ParsedItem, QuestStatus } from '../src/types';

const MASTERY_TARGETS = [10_000, 100_000, 1_000_000];
const DEFAULT_PLOT_COUNT = 36; // the app's default (store.ts)

interface SavedState {
  questStatuses?: Record<string, QuestStatus>;
  inventory?: Record<string, number>;
  masteryProgress?: Record<string, number>;
  masteryLevels?: Record<string, number>;
  growQueue?: GrowQueueItem[];
  cropTimes?: CropTime[];
  towerLevel?: number;
  plotCount?: number;
  craftingRecipes?: Record<string, ParsedItem[]>;
}

export interface WidgetSummary {
  updatedAt: string;
  activeQuestCount: number;
  holdLines: { line: string; quest: string | null; items: number; short: number }[];
  itemsShort: number;
  needed: { item: string; have: number; need: number; hold: boolean }[];
  mastery: { item: string; count: number; target: number }[];
  growQueue: { item: string; grows: number; totalMinutes: number | null }[];
  craftingCropsCount: number;
  craftingCrops: {
    item: string; have: number; need: number; grows: number; totalMinutes: number;
    priority: 'active' | 'nextup'; activeCount: number; nextupCount: number;
  }[];
}

export function widgetSummary(state: SavedState, updatedAt: string): WidgetSummary {
  const statuses = state.questStatuses ?? {};
  const inventory = state.inventory ?? {};

  // STARMAPS / PAMRATS: the quest you're on and how many of its items are short
  const plan = buildHoldPlan(statuses, inventory);
  const shortBy = new Map(plan.rows.map((r) => [r.item, r.short]));
  const holdLines = HOLD_LINES.map((line) => {
    const idx = currentIndex(line, statuses);
    if (idx === null) return { line: line.short, quest: null, items: 0, short: 0 };
    const quest = line.quests[idx];
    const items = parseItems(quest.itemsRequired);
    return {
      line: line.short,
      quest: shortQuestName(line, quest),
      items: items.length,
      short: items.filter(({ item }) => (shortBy.get(item) ?? 0) > 0).length,
    };
  });

  // Active quests' items, counted like the extension's badges; least covered first
  const short = [...itemNeeds(statuses, inventory)]
    .filter(([, n]) => n.state !== 'ok')
    .map(([item, n]) => ({ item, have: n.have, need: n.need, hold: n.state === 'hold' }))
    .sort((a, b) => a.have / a.need - b.have / b.need || b.need - a.need);

  // Mastery milestones closest to done (10K, 100K, then 1M). The saved level
  // wins over the count: a count stops updating once an item passes 1M (or
  // drops off the tracked list), so an item already mastered can keep an old
  // count. Same rule as the app's Masteries page, which goes by level.
  const levels = state.masteryLevels ?? {};
  const mastery = Object.entries(state.masteryProgress ?? {})
    .flatMap(([item, count]) => {
      const level = Math.max(levels[item] ?? 0, count >= 1_000_000 ? 3 : count >= 100_000 ? 2 : count >= 10_000 ? 1 : 0);
      return level >= 3 ? [] : [{ item, count, target: MASTERY_TARGETS[level] }];
    })
    .filter((m) => m.count < m.target)
    .sort((a, b) => b.count / b.target - a.count / a.target)
    .slice(0, 6);

  // Known crops take their time from the tower level, as in the app
  const cropTimes = mergeCropTimes(state.cropTimes ?? [], state.towerLevel ?? 0);
  const cropMinutes = new Map(cropTimes.map((c) => [c.item, c.growMinutes]));
  const growQueue = (state.growQueue ?? [])
    .filter((g) => g.grows > 0)
    .map((g) => ({ item: g.item, grows: g.grows, totalMinutes: cropMinutes.has(g.item) ? g.grows * cropMinutes.get(g.item)! : null }));

  // Crops for crafting, as on the Dashboard: active quests' crops first, then next up
  const craftingCrops = craftingCropNeeds(
    activeQuests(statuses),
    nextUpQuestsFor(statuses),
    inventory,
    cropTimes,
    Math.max(1, state.plotCount ?? DEFAULT_PLOT_COUNT),
    buildRecipeMap(state.craftingRecipes ?? {}),
  ).map((c) => ({
    item: c.item, have: c.have, need: c.totalNeeded, grows: c.grows, totalMinutes: c.totalMinutes,
    priority: c.priority, activeCount: c.activeCount, nextupCount: c.nextupCount,
  }));

  return {
    updatedAt,
    activeQuestCount: activeQuests(statuses).length,
    holdLines,
    itemsShort: short.length,
    needed: short.slice(0, 8),
    mastery,
    growQueue: growQueue.slice(0, 4),
    craftingCropsCount: craftingCrops.length,
    craftingCrops: craftingCrops.slice(0, 6),
  };
}
