// Quest part of the buddy.farm sync.
//
// Diffs buddy.farm's quest listing against quests.json by id (and name, for
// quests added by hand under other ids) and appends any missing quests.
// Existing quests keep their data (some of our questline groupings are
// deliberately different from buddy.farm's) except for two fields refreshed on
// every quest: `towerLv` (required Tower level) and `prereqId` (id of the quest
// that unlocks it), both omitted when unset. `itemsRequired` / `rewardItems` are
// refreshed too when they're empty or hold a placeholder name like
// "Unknown(1506)" that buddy.farm has since filled in. A new quest whose items
// buddy.farm hasn't named yet is held back until it has.
import type { z } from 'zod';
import type { questSchema } from '../schemas.ts';
import {
  QUEST_FIELDS, QUEST_LIST_FIELDS, assertFewMissing, assertNoShrink, placeholderNames, refreshedItemList,
} from '../syncChecks.ts';
import { listingOf, mapPool, pageEntry, slugify, type SyncContext } from './pages.ts';

export type Quest = z.infer<typeof questSchema>;

export interface ItemQuantity { quantity: number; item: { name: string } }

// An entry of buddy.farm's quest listing page (only the fields we read).
export interface QuestSummary {
  id: number;
  name: string;
  isHidden?: boolean | null;
  questlines: { questline: { title: string } }[];
}

// A buddy.farm quest page entry (only the fields we read).
export interface QuestPage {
  name: string;
  npc: string;
  requiredNpcLevel: number | null;
  requiredFarmingLevel: number;
  requiredFishingLevel: number;
  requiredCraftingLevel: number;
  requiredExploringLevel: number;
  requiredTowerLevel: number | null;
  pred: { id: number } | null;
  requiredItems: ItemQuantity[];
  rewardItems: ItemQuantity[];
  startDate: string | null;
  endDate: string | null;
  cleanDescription: string | null;
}

// Quest dates are game-server (US Central) calendar days, e.g. an event ending
// 2026-10-01T04:59:59Z is stored as 09/30/2026.
const centralDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const toDate = (iso: string | null | undefined): string => (iso ? centralDate.format(new Date(iso)) : '');

// "5x Drum; 1x Valve", or "None" for an empty list.
export const itemList = (list: ItemQuantity[]): string =>
  list.map((i) => `${i.quantity}x ${i.item.name}`).join('; ') || 'None';

// Rebuild a quest with towerLv / prereqId placed before description (and
// dropped when unset), so the JSON stays in a stable key order.
export function withChainFields(quest: Quest, towerLv: number, prereqId: string | undefined): Quest {
  const { towerLv: _t, prereqId: _p, description, ...rest } = quest;
  return {
    ...rest,
    ...(towerLv > 0 ? { towerLv } : {}),
    ...(prereqId ? { prereqId } : {}),
    description,
  };
}

// Markdown table of newly added quests, for the sync PR's description.
const mdCell = (text: string | undefined): string =>
  String(text || '–').replace(/[|[\]<]/g, '\\$&').replace(/\s*\n\s*/g, ' ');
export function newQuestsMarkdown(quests: Quest[]): string {
  const rows = quests.map((q) => {
    const link = `[${mdCell(q.name)}](https://buddy.farm/q/${slugify(q.name)}/)`;
    const dates = q.startDate || q.endDate ? `${q.startDate || '?'} → ${q.endDate || '?'}` : '';
    const needs = q.itemsRequired.split('; ').filter(Boolean).join(', ');
    return `| ${q.id} | ${link} | ${mdCell(q.npc)} | ${mdCell(q.questline)} | ${mdCell(needs)} | ${mdCell(dates)} |`;
  });
  return [
    `### New quests (${quests.length})`,
    '',
    '| ID | Quest | NPC | Questline | Needs | Dates |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

// A quests.json entry for a quest buddy.farm has and we don't.
export function newQuest(summary: QuestSummary, q: QuestPage): Quest {
  return {
    id: String(summary.id),
    name: q.name,
    npc: q.npc,
    requiredNpcLevel: q.requiredNpcLevel ?? 0,
    itemsRequired: itemList(q.requiredItems),
    rewardItems: itemList(q.rewardItems),
    questline: summary.questlines[0]?.questline.title ?? '',
    startDate: toDate(q.startDate),
    endDate: toDate(q.endDate),
    farmingLv: q.requiredFarmingLevel,
    fishingLv: q.requiredFishingLevel,
    craftingLv: q.requiredCraftingLevel,
    exploringLv: q.requiredExploringLevel,
    miningLv: 0, // buddy.farm has no mining-level requirement field
    description: q.cleanDescription ?? '',
  };
}

// Fewer listed quests than this means buddy.farm's listing page changed.
export const MIN_LISTED_QUESTS = 100;

// Adds missing quests and refreshes chain fields in quests.json. Returns the
// quests it added, for the sync PR's description.
export async function syncQuests(ctx: SyncContext): Promise<{ newQuests: Quest[] }> {
  ctx.log('Quests: fetching buddy.farm listing…');
  const listing = listingOf<QuestSummary>(await ctx.fetchPage('quests'), 'quests', 'quests').filter((q) => !q.isHidden);
  if (listing.length < MIN_LISTED_QUESTS) {
    throw new Error(`buddy.farm listed only ${listing.length} quests, so its listing probably changed`);
  }
  const quests = ctx.readJson<Quest[]>('quests.json');
  // Match on name too: some quests were added by hand before buddy.farm had
  // them, under different ids.
  const byId = new Map(quests.map((q) => [q.id, q]));
  const byName = new Map(quests.map((q) => [q.name.toLowerCase(), q]));
  const localFor = (summary: QuestSummary) => byId.get(String(summary.id)) ?? byName.get(summary.name.toLowerCase());
  const missing = listing.filter((q) => !localFor(q));
  ctx.log(`  buddy.farm ${listing.length}, local ${quests.length}, missing ${missing.length}`);

  ctx.log(`  fetching ${listing.length} quest pages for tower levels / prerequisites…`);
  const pages = await mapPool(listing, async (summary) => {
    const path = `q/${slugify(summary.name)}`;
    const page = await ctx.fetchPage(path);
    return page ? pageEntry<QuestPage>(page, 'quests', path, QUEST_LIST_FIELDS, QUEST_FIELDS) : null;
  });
  const noPage = listing.filter((_, i) => !pages[i]).map((q) => q.name);
  if (noPage.length) ctx.warn(`  ! no quest page for: ${noPage.join(', ')}`);
  assertFewMissing('quest', noPage, listing.length);

  const newQuests: Quest[] = [];
  const heldBack: string[] = [];
  listing.forEach((summary, i) => {
    const q = pages[i];
    if (localFor(summary) || !q) return;
    const unnamed = placeholderNames([...q.requiredItems, ...q.rewardItems].map((r) => r.item.name));
    if (unnamed.length) heldBack.push(`${summary.name} (${unnamed.join(', ')})`);
    else newQuests.push(newQuest(summary, q));
  });
  if (heldBack.length) ctx.warn(`  ! held back until buddy.farm names their items: ${heldBack.join('; ')}`);
  newQuests.sort((a, b) => Number(a.id) - Number(b.id));
  for (const q of newQuests) {
    ctx.log(`  + ${q.id} ${q.name}`);
    byId.set(q.id, q);
    byName.set(q.name.toLowerCase(), q);
  }

  // buddy.farm id → local id (they differ for hand-added quests)
  const localId = new Map<number, string>();
  for (const summary of listing) {
    const local = localFor(summary);
    if (local) localId.set(summary.id, local.id);
  }
  const chain = new Map<string, { towerLv: number; prereqId?: string; itemsRequired: string; rewardItems: string }>();
  listing.forEach((summary, i) => {
    const q = pages[i];
    const local = localFor(summary);
    if (!q || !local) return;
    chain.set(local.id, {
      towerLv: q.requiredTowerLevel ?? 0,
      prereqId: q.pred ? localId.get(q.pred.id) : undefined,
      itemsRequired: itemList(q.requiredItems),
      rewardItems: itemList(q.rewardItems),
    });
  });

  let changed = 0, itemsFixed = 0;
  const updated = [...quests, ...newQuests].map((q) => {
    const c = chain.get(q.id);
    if (!c) return q;
    const items = {
      ...q,
      itemsRequired: refreshedItemList(q.itemsRequired, c.itemsRequired),
      rewardItems: refreshedItemList(q.rewardItems, c.rewardItems),
    };
    if (items.itemsRequired !== q.itemsRequired || items.rewardItems !== q.rewardItems) itemsFixed++;
    const next = withChainFields(items, c.towerLv, c.prereqId);
    if (JSON.stringify(next) !== JSON.stringify(q)) changed++;
    return next;
  });
  ctx.log(`  ${newQuests.length} added, ${changed} updated (tower level / prerequisite / ${itemsFixed} item lists)`);
  // Tower levels and prerequisites are refreshed on every quest, so a partial
  // scrape could strip them without changing the number of quests.
  assertNoShrink('quests.json', quests.filter((q) => q.towerLv), updated.filter((q) => q.towerLv), 0.05, 'quests with a towerLv');
  assertNoShrink('quests.json', quests.filter((q) => q.prereqId), updated.filter((q) => q.prereqId), 0.05, 'quests with a prereqId');
  if (newQuests.length || changed) ctx.writeJson('quests.json', updated);
  return { newQuests };
}
