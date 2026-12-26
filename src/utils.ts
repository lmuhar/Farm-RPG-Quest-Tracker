import type { Quest, ParsedItem, PlayerProfile, QuestStatus } from './types';

// Longest-match-first Roman numeral table
const ROMAN_MAP: [string, number][] = [
  ['XVIII', 18], ['XVII', 17], ['XVI', 16], ['XIX', 19], ['XV', 15],
  ['XIV', 14], ['XIII', 13], ['XII', 12], ['XI', 11], ['VIII', 8],
  ['VII', 7], ['VI', 6], ['XX', 20], ['XXX', 30], ['XL', 40],
  ['L', 50], ['IV', 4], ['IX', 9], ['III', 3], ['II', 2],
  ['I', 1], ['V', 5], ['X', 10],
];
export function parseRoman(s: string): number {
  let total = 0;
  let i = 0;
  const upper = s.toUpperCase();
  while (i < upper.length) {
    let matched = false;
    for (const [token, val] of ROMAN_MAP) {
      if (upper.startsWith(token, i)) {
        total += val;
        i += token.length;
        matched = true;
        break;
      }
    }
    if (!matched) break;
  }
  return total;
}

export function questSortKey(name: string): [string, number] {
  // Split off a trailing Roman numeral, e.g. "Big Boom III" → ["Big Boom", 3]
  const match = name.match(/^(.*?)\s+([IVXLCDM]+)$/i);
  if (match) {
    const num = parseRoman(match[2]);
    if (num > 0) return [match[1], num];
  }
  return [name, 0];
}

export function compareQuests(a: string, b: string): number {
  const [baseA, numA] = questSortKey(a);
  const [baseB, numB] = questSortKey(b);
  if (baseA !== baseB) return baseA.localeCompare(baseB);
  return numA - numB;
}

export function parseItems(raw: string): ParsedItem[] {
  if (!raw || raw.trim() === 'None' || raw.trim() === '') return [];
  return raw.split(';').map((s) => {
    const trimmed = s.trim();
    const match = trimmed.match(/^(\d+)x\s+(.+)$/);
    if (match) return { quantity: parseInt(match[1]), item: match[2].trim() };
    return { quantity: 1, item: trimmed };
  });
}

export function getQuestStatus(
  quest: Quest,
  player: PlayerProfile,
  statuses: Record<string, QuestStatus>,
  towerLevel: number,
): QuestStatus {
  const saved = statuses[quest.id];
  if (saved === 'completed' || saved === 'active') return saved;

  const npcLevel = player.npcLevels[quest.npc] ?? 0;
  const meetsSkills =
    player.farmingLv >= quest.farmingLv &&
    player.fishingLv >= quest.fishingLv &&
    player.craftingLv >= quest.craftingLv &&
    player.exploringLv >= quest.exploringLv &&
    (player.miningLv ?? 0) >= quest.miningLv;
  const meetsNpc = npcLevel >= quest.requiredNpcLevel;
  const meetsTower = towerLevel >= (quest.towerLv ?? 0);

  if (meetsSkills && meetsNpc && meetsTower) return 'available';
  return 'locked';
}

export function resolveRawIngredients(
  item: string,
  quantity: number,
  recipeMap: ReadonlyMap<string, { ingredients: { item: string; quantity: number }[] }>,
  visited = new Set<string>()
): Map<string, number> {
  const recipe = recipeMap.get(item.toLowerCase());
  if (!recipe || visited.has(item.toLowerCase())) {
    return new Map([[item, quantity]]);
  }
  const nextVisited = new Set(visited);
  nextVisited.add(item.toLowerCase());
  const result = new Map<string, number>();
  for (const { item: ing, quantity: ingQty } of recipe.ingredients) {
    for (const [raw, rawQty] of resolveRawIngredients(ing, ingQty * quantity, recipeMap, nextVisited)) {
      result.set(raw, (result.get(raw) ?? 0) + rawQty);
    }
  }
  return result;
}

export function isLimitedTime(quest: Quest): boolean {
  return quest.startDate !== '' || quest.endDate !== '';
}

// Short count for tight spaces: 1.2M, 45K, 3.4K, 512. Whole K from 10K up.
export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return Math.ceil(n).toLocaleString();
}

export function formatDuration(minutes: number): string {
  // Round once, to whole seconds, so a value like 59.999 minutes carries into
  // the next unit instead of showing "59m 60s".
  const totalSeconds = Math.round(minutes * 60);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  if (totalSeconds < 3600) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  const totalMinutes = Math.round(minutes); // not totalSeconds/60: rounding twice can add a minute
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function calcGrowsNeeded(qty: number, plotCount: number): number {
  return Math.ceil(qty / plotCount);
}

// Honey is obtained by sacrificing 1100 Radishes at the temple once per day → 25 Honey per run
export const HONEY_PER_RUN = 25;
export const HONEY_RADISHES_PER_RUN = 1100;

export function calcHoneyRuns(deficit: number): { runs: number; radishes: number } {
  const runs = Math.ceil(deficit / HONEY_PER_RUN);
  return { runs, radishes: runs * HONEY_RADISHES_PER_RUN };
}

// Cutlass is obtained via the temple daily: 55 Tribal Staff → 3 Cutlass per run
export const CUTLASS_PER_RUN = 3;
export const CUTLASS_TRIBAL_STAFF_PER_RUN = 55;

export function calcCutlassRuns(deficit: number): { runs: number; tribalStaff: number } {
  const runs = Math.ceil(deficit / CUTLASS_PER_RUN);
  return { runs, tribalStaff: runs * CUTLASS_TRIBAL_STAFF_PER_RUN };
}

export function npcColor(npc: string): string {
  const colors: Record<string, string> = {
    Thomas: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
    Rosalie: 'bg-pink-500/20 text-pink-300 border-pink-500/30',
    Holger: 'bg-orange-500/20 text-orange-300 border-orange-500/30',
    Cecil: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
    Beatrix: 'bg-red-500/20 text-red-300 border-red-500/30',
    Jill: 'bg-green-500/20 text-green-300 border-green-500/30',
    George: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30',
    Lorn: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
    Buddy: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
  };
  return colors[npc] ?? 'bg-slate-500/20 text-slate-300 border-slate-500/30';
}

export function formatDoneBy(totalMinutes: number): string {
  const doneAt = new Date(Date.now() + totalMinutes * 60 * 1000);
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const time = doneAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (doneAt.toDateString() === now.toDateString()) return `today ${time}`;
  if (doneAt.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  return `${doneAt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
}

export function statusColor(status: QuestStatus): string {
  switch (status) {
    case 'completed': return 'border-green-500/50 bg-green-500/5';
    case 'active': return 'border-yellow-500/50 bg-yellow-500/5';
    case 'available': return 'border-slate-600 bg-slate-800/50';
    case 'locked': return 'border-slate-700/50 bg-slate-900/30 opacity-60';
  }
}
