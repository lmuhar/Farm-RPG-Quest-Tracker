// The quest after the last active one in each questline that has an active
// quest: the "next up" tier used by Bottlenecks and Crops for crafting. Only
// saved 'active'/'completed' statuses matter, so the widget server can work it
// out from the saved state alone.
import questsData from './data/quests.json';
import { compareQuests } from './utils';
import type { Quest, QuestStatus } from './types';

const questlines = new Map<string, Quest[]>();
for (const q of questsData as Quest[]) {
  if (!q.questline) continue;
  questlines.set(q.questline, [...(questlines.get(q.questline) ?? []), q]);
}
for (const qs of questlines.values()) qs.sort((a, b) => compareQuests(a.name, b.name));

export function nextUpQuestsFor(statuses: Record<string, QuestStatus>): Quest[] {
  return [...questlines.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, quests]) => {
    const lastActive = quests.reduce((max, q, i) => (statuses[q.id] === 'active' ? i : max), -1);
    if (lastActive < 0) return [];
    const next = quests.slice(lastActive + 1).find((q) => statuses[q.id] !== 'completed' && statuses[q.id] !== 'active');
    return next ? [next] : [];
  });
}
