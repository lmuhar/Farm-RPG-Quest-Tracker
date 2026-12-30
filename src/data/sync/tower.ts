// Tower part of the buddy.farm sync: regenerates tower-levels.json from
// buddy.farm's Tower rewards.
import type { z } from 'zod';
import type { towerLevelsSchema } from '../schemas.ts';
import { assertNoShrink } from '../syncChecks.ts';
import { listingOf, type SyncContext } from './pages.ts';

export type TowerLevel = z.infer<typeof towerLevelsSchema>[number];

// An entry of buddy.farm's Tower page: one reward of one level.
export interface TowerReward {
  level: number;
  order: number;
  silver: number | null;
  gold: number | null;
  item: { name: string } | null;
  itemQuantity: number | null;
}

// buddy.farm only lists each level's rewards. The climb cost follows fixed
// rules, checked against every level 1–340 of the in-game data:
//   silver: level × 50M × ⌈level / 100⌉   (50M/level to 100, then 100M, 150M, 200M…)
//   Mega Masteries: ⌈(level − 100) / 4⌉ from level 101
export const towerSilverCost = (level: number): number => level * 50_000_000 * Math.ceil(level / 100);
export const towerMegaMasteries = (level: number): number => Math.max(0, Math.ceil((level - 100) / 4));

// One reward as an item and quantity (Silver and Gold count as items), or null
// for an entry with nothing in it.
export function rewardItem(r: TowerReward): TowerLevel['items'][number] | null {
  if (r.item) return { item: r.item.name, quantity: r.itemQuantity as number };
  if (r.silver) return { item: 'Silver', quantity: r.silver };
  if (r.gold) return { item: 'Gold', quantity: r.gold };
  return null;
}

// tower-levels.json from buddy.farm's rewards: one entry per level that has a
// reward, in level order, with rewards in buddy.farm's order.
export function towerLevels(rewards: readonly TowerReward[]): TowerLevel[] {
  const byLevel = new Map<number, TowerLevel['items']>();
  for (const r of [...rewards].sort((a, b) => a.level - b.level || a.order - b.order)) {
    const reward = rewardItem(r);
    if (!reward) continue;
    const items = byLevel.get(r.level) ?? [];
    items.push(reward);
    byLevel.set(r.level, items);
  }
  return [...byLevel.entries()].map(([level, items]) => ({
    level,
    silverCost: towerSilverCost(level),
    megaMasteries: towerMegaMasteries(level),
    items,
  }));
}

export async function syncTower(ctx: SyncContext): Promise<void> {
  ctx.log('Tower: fetching buddy.farm tower rewards…');
  const rewards = listingOf<TowerReward>(await ctx.fetchPage('tower'), 'towerRewards', 'tower');
  const levels = towerLevels(rewards);
  ctx.log(`  ${levels.length} levels`);
  assertNoShrink('tower-levels.json', ctx.readJson('tower-levels.json'), levels, 0);
  ctx.writeJson('tower-levels.json', levels);
}
