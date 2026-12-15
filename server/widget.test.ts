import { describe, expect, it } from 'vitest';
import { widgetSummary } from './widget';
import { HOLD_LINES, shortQuestName } from '../src/holdQuests';
import questsData from '../src/data/quests.json';
import { isHoldQuest } from '../src/questNeeds';
import { parseItems } from '../src/utils';
import { buildRecipeMap } from '../src/recipeMap';
import { cropTimesForTower } from '../src/cropTimes';
import { nextUpQuestsFor } from '../src/nextUpQuests';
import type { Quest, QuestStatus } from '../src/types';

const UPDATED = '2030-01-01T00:00:00.000Z';
const allQuests = questsData as Quest[];
const normal = allQuests.filter((q) => !isHoldQuest(q) && parseItems(q.itemsRequired).length > 0);
const active = (...qs: Quest[]) => Object.fromEntries(qs.map((q) => [q.id, 'active' as QuestStatus]));
const doneLine = (i: number, n = HOLD_LINES[i].quests.length) =>
  Object.fromEntries(HOLD_LINES[i].quests.slice(0, n).map((q) => [q.id, 'completed' as QuestStatus]));

describe('widgetSummary with empty or missing state', () => {
  it('copes with an empty object and passes updatedAt through', () => {
    const s = widgetSummary({}, UPDATED);
    expect(s).toMatchObject({
      updatedAt: UPDATED, activeQuestCount: 0, itemsShort: 0, needed: [], mastery: [], growQueue: [],
      craftingCrops: [], craftingCropsCount: 0,
    });
    expect(s.holdLines.map((h) => h.line)).toEqual(['STARMAPS', 'PAMRATS']);
  });

  it('is on quest 1 of each hold line on a fresh save', () => {
    const s = widgetSummary({}, UPDATED);
    HOLD_LINES.forEach((line, i) => {
      expect(s.holdLines[i].quest).toBe(shortQuestName(line, line.quests[0]));
      expect(s.holdLines[i].items).toBe(parseItems(line.quests[0].itemsRequired).length);
      // Nothing in inventory, so every item is short
      expect(s.holdLines[i].short).toBe(s.holdLines[i].items);
    });
  });
});

describe('hold lines', () => {
  it('reports quest null with zero items once a line is finished', () => {
    const s = widgetSummary({ questStatuses: doneLine(0) }, UPDATED);
    expect(s.holdLines[0]).toEqual({ line: 'STARMAPS', quest: null, items: 0, short: 0 });
    expect(s.holdLines[1].quest).not.toBeNull();
  });

  it('moves to the next quest as earlier ones complete', () => {
    const s = widgetSummary({ questStatuses: doneLine(1, 2) }, UPDATED);
    expect(s.holdLines[1].quest).toBe(shortQuestName(HOLD_LINES[1], HOLD_LINES[1].quests[2]));
  });

  it('counts how many of the current quest\'s items you are short of', () => {
    const q = HOLD_LINES[0].quests[0];
    const items = parseItems(q.itemsRequired);
    const stocked = Object.fromEntries(items.map((i) => [i.item, 100000]));
    expect(widgetSummary({ inventory: stocked }, UPDATED).holdLines[0].short).toBe(0);
    const [first, ...rest] = items;
    const inv = { ...stocked, [first.item]: 0 };
    expect(widgetSummary({ inventory: inv }, UPDATED).holdLines[0].short).toBe(1);
    expect(rest.length).toBe(items.length - 1);
  });
});

describe('needed items', () => {
  it('counts active quests and lists only items that are not covered', () => {
    const q = normal[0];
    const s = widgetSummary({ questStatuses: active(q) }, UPDATED);
    expect(s.activeQuestCount).toBe(1);
    expect(s.itemsShort).toBe(s.needed.length);
    expect(s.needed.map((n) => n.item)).toEqual(expect.arrayContaining(parseItems(q.itemsRequired).map((i) => i.item)));
    expect(s.needed.every((n) => n.have < n.need || n.hold)).toBe(true);
  });

  it('drops items once the inventory covers them', () => {
    const q = normal[0];
    const inv = Object.fromEntries(parseItems(q.itemsRequired).map((i) => [i.item, 1_000_000]));
    const s = widgetSummary({ questStatuses: active(q), inventory: inv }, UPDATED);
    expect(s.needed).toEqual([]);
    expect(s.itemsShort).toBe(0);
    expect(s.activeQuestCount).toBe(1);
  });

  it('flags items held (not handed over) by a STARMAPS/PAMRATS quest', () => {
    const s = widgetSummary({ questStatuses: active(HOLD_LINES[0].quests[0]) }, UPDATED);
    expect(s.needed.length).toBeGreaterThan(0);
    expect(s.needed.some((n) => n.hold)).toBe(true);
    expect(s.needed.every((n) => n.have === 0)).toBe(true);
  });

  it('caps the list at 8 but still reports the true number short, least covered first', () => {
    const many = normal.slice(0, 40);
    const quests = active(...many);
    // Cover half of each item's quest amount so ratios differ between items
    const inv: Record<string, number> = {};
    many.forEach((q, i) => {
      for (const { item, quantity } of parseItems(q.itemsRequired)) {
        inv[item] = Math.max(inv[item] ?? 0, Math.floor((quantity * (i % 4)) / 4));
      }
    });
    const s = widgetSummary({ questStatuses: quests, inventory: inv }, UPDATED);
    expect(s.itemsShort).toBeGreaterThan(8);
    expect(s.needed).toHaveLength(8);
    for (let i = 1; i < s.needed.length; i++) {
      const a = s.needed[i - 1], b = s.needed[i];
      const ra = a.have / a.need, rb = b.have / b.need;
      expect(ra < rb || (ra === rb && a.need >= b.need)).toBe(true);
    }
  });
});

describe('mastery milestones', () => {
  it('targets 10K, then 100K, then 1M', () => {
    const s = widgetSummary({ masteryProgress: { A: 9_999, B: 10_000, C: 99_999, D: 100_000, E: 500_000 } }, UPDATED);
    const t = Object.fromEntries(s.mastery.map((m) => [m.item, m.target]));
    expect(t).toEqual({ A: 10_000, B: 100_000, C: 100_000, D: 1_000_000, E: 1_000_000 });
  });

  it('hides items that have hit the 1M cap and shows zero-progress items', () => {
    const s = widgetSummary({ masteryProgress: { Done: 1_000_000, Over: 2_000_000, None: 0 } }, UPDATED);
    expect(s.mastery.map((m) => m.item)).toEqual(['None']);
  });

  it('goes by the saved mastery level when the count is out of date', () => {
    const s = widgetSummary({
      masteryProgress: { Mega: 993_716, Grand: 972_802, Mastered: 9_500, Fresh: 9_000 },
      masteryLevels: { Mega: 3, Grand: 2, Mastered: 1 },
    }, UPDATED);
    const t = Object.fromEntries(s.mastery.map((m) => [m.item, m.target]));
    // Mega Mastered items are done, whatever count is left over
    expect(t).toEqual({ Grand: 1_000_000, Mastered: 100_000, Fresh: 10_000 });
    expect(s.mastery[0].item).toBe('Grand');
  });

  it('still trusts a count that is ahead of the saved level', () => {
    const s = widgetSummary({ masteryProgress: { A: 150_000 }, masteryLevels: { A: 1 } }, UPDATED);
    expect(s.mastery[0].target).toBe(1_000_000);
  });

  it('sorts by fraction of the current target, closest to done first, capped at 6', () => {
    const progress: Record<string, number> = {};
    for (let i = 0; i < 9; i++) progress[`Item${i}`] = (i + 1) * 1000;
    const s = widgetSummary({ masteryProgress: progress }, UPDATED);
    expect(s.mastery).toHaveLength(6);
    expect(s.mastery.map((m) => m.item)).toEqual(['Item8', 'Item7', 'Item6', 'Item5', 'Item4', 'Item3']);
    const fr = s.mastery.map((m) => m.count / m.target);
    expect(fr).toEqual([...fr].sort((a, b) => b - a));
  });
});

describe('growQueue', () => {
  it('multiplies grows by the crop time, or gives null for an unknown crop', () => {
    const s = widgetSummary({
      growQueue: [{ item: 'Moonbean', grows: 3 }, { item: 'Mystery', grows: 2 }],
      cropTimes: [{ item: 'Moonbean', growMinutes: 10 }],
    }, UPDATED);
    expect(s.growQueue).toEqual([
      { item: 'Moonbean', grows: 3, totalMinutes: 30 },
      { item: 'Mystery', grows: 2, totalMinutes: null },
    ]);
  });

  it('takes known crops\' times from the tower level, not the saved (maybe stale) time', () => {
    const wheat = (towerLevel: number) => cropTimesForTower(towerLevel).find((c) => c.item === 'Wheat')!.growMinutes;
    const s = widgetSummary({ growQueue: [{ item: 'Wheat', grows: 2 }], cropTimes: [{ item: 'Wheat', growMinutes: 10 }], towerLevel: 10 }, UPDATED);
    expect(s.growQueue[0].totalMinutes).toBe(2 * wheat(10));
    expect(widgetSummary({ growQueue: [{ item: 'Wheat', grows: 1 }] }, UPDATED).growQueue[0].totalMinutes).toBe(wheat(0));
  });

  it('skips entries with zero or negative grows', () => {
    const s = widgetSummary({ growQueue: [{ item: 'A', grows: 0 }, { item: 'B', grows: -2 }, { item: 'C', grows: 1 }] }, UPDATED);
    expect(s.growQueue.map((g) => g.item)).toEqual(['C']);
  });

  it('keeps a known crop with a zero grow time as 0 minutes, not null', () => {
    const s = widgetSummary({ growQueue: [{ item: 'A', grows: 4 }], cropTimes: [{ item: 'A', growMinutes: 0 }] }, UPDATED);
    expect(s.growQueue[0].totalMinutes).toBe(0);
  });

  it('keeps only the first 4, after filtering', () => {
    const queue = [{ item: 'Z', grows: 0 }, ...['A', 'B', 'C', 'D', 'E', 'F'].map((item) => ({ item, grows: 1 }))];
    const s = widgetSummary({ growQueue: queue }, UPDATED);
    expect(s.growQueue.map((g) => g.item)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('crops for crafting', () => {
  // Picked from the data files (regenerated weekly), not hard-coded: a quest that
  // needs a crafted item whose recipe uses a known crop.
  const recipes = buildRecipeMap({});
  const crops = new Set(cropTimesForTower(0).map((c) => c.item.toLowerCase()));
  const cropIngredient = (item: string) =>
    recipes.get(item.toLowerCase())?.ingredients.find((i) => crops.has(i.item.toLowerCase()));
  const usesCrop = (q: Quest) =>
    parseItems(q.itemsRequired).some(({ item }) => !crops.has(item.toLowerCase()) && cropIngredient(item));
  const craftQuests = normal.filter((q) => q.questline && usesCrop(q));
  const q = craftQuests[0];
  const crop = parseItems(q.itemsRequired).map(({ item }) => cropIngredient(item)).find(Boolean)!.item;

  it('lists crops for an active quest\'s crafted items, tagged active', () => {
    const s = widgetSummary({ questStatuses: active(q) }, UPDATED);
    const c = s.craftingCrops.find((x) => x.item === crop)!;
    expect(c).toMatchObject({ have: 0, priority: 'active' });
    expect(c.activeCount).toBeGreaterThan(0);
    expect(c.need).toBeGreaterThan(0);
    expect(c.grows).toBeGreaterThan(0);
    expect(Number.isFinite(c.totalMinutes)).toBe(true);
  });

  it('drops a crop once the inventory covers it', () => {
    const s = widgetSummary({ questStatuses: active(q), inventory: { [crop]: 10_000_000 } }, UPDATED);
    expect(s.craftingCrops.find((x) => x.item === crop)).toBeUndefined();
  });

  it('works out grows from 36 plots by default and never divides by 0 plots', () => {
    const need = widgetSummary({ questStatuses: active(q) }, UPDATED).craftingCrops.find((x) => x.item === crop)!;
    expect(need.grows).toBe(Math.ceil(need.need / 36));
    const zero = widgetSummary({ questStatuses: active(q), plotCount: 0 }, UPDATED).craftingCrops.find((x) => x.item === crop)!;
    expect(zero.grows).toBe(need.need);
    expect(JSON.parse(JSON.stringify(zero)).totalMinutes).not.toBeNull();
  });

  it('halves grow times from Tower floor 10, like the app', () => {
    const base = widgetSummary({ questStatuses: active(q), plotCount: 1 }, UPDATED).craftingCrops.find((x) => x.item === crop)!;
    const fast = widgetSummary({ questStatuses: active(q), plotCount: 1, towerLevel: 10 }, UPDATED).craftingCrops.find((x) => x.item === crop)!;
    expect(fast.totalMinutes).toBeCloseTo(base.totalMinutes / 2, 2);
  });

  it('uses recipes the user added by hand', () => {
    const custom = normal.find((x) => parseItems(x.itemsRequired).every(({ item }) => !recipes.has(item.toLowerCase()) && !crops.has(item.toLowerCase())))!;
    const item = parseItems(custom.itemsRequired)[0].item;
    const s = widgetSummary({ questStatuses: active(custom), craftingRecipes: { [item]: [{ item: 'Corn', quantity: 3 }] } }, UPDATED);
    expect(s.craftingCrops.map((c) => c.item)).toContain('Corn');
  });

  it('puts active crops before next-up ones and caps the list at 6 but counts them all', () => {
    const statuses = active(...craftQuests.slice(0, 15));
    const s = widgetSummary({ questStatuses: statuses }, UPDATED);
    const tiers = s.craftingCrops.map((c) => c.priority);
    expect(tiers).toEqual([...tiers].sort((a, b) => (a === b ? 0 : a === 'active' ? -1 : 1)));
    expect(s.craftingCrops.length).toBe(Math.min(6, s.craftingCropsCount));
  });

  it('counts next-up quests as nextup', () => {
    const line = craftQuests.find((x) => {
      const prev = normal.find((p) => p.questline === x.questline && nextUpQuestsFor(active(p)).some((n) => n.id === x.id));
      return prev && !usesCrop(prev);
    });
    if (!line) return; // no such pair in this week's data
    const prev = normal.find((p) => p.questline === line.questline && nextUpQuestsFor(active(p)).some((n) => n.id === line.id))!;
    const s = widgetSummary({ questStatuses: active(prev) }, UPDATED);
    expect(s.craftingCrops.length).toBeGreaterThan(0);
    expect(s.craftingCrops.every((c) => c.priority === 'nextup' && c.activeCount === 0)).toBe(true);
  });
});
