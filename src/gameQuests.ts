// Turning Farm RPG's request pages into tracker quest statuses. Used by the
// Chrome extension (which reads the links off the page); kept free of DOM and
// React so it can be tested and shared.
//
// - Completed Requests (questscomp.php): every link carries `from=qc`.
// - Help Needed (quests.php): links under "Active Requests" and "Special
//   Requests" are quests you can turn in now.
// Quest ids are the game's own `quest.php?id=` numbers, same as quests.json.
import type { QuestStatus } from './types';

export interface QuestLink {
  href: string;     // the link's href
  heading: string;  // text of the section title above its list, e.g. "Active Requests (6)"
}

export interface GameQuests { completed: string[]; active: string[] }

const ACTIVE_SECTION = /^\s*(Active|Special) Requests\b/i;

export function questIdFrom(href: string): string | null {
  const m = href.match(/quest\.php\?(?:[^#]*&)?id=(\d{1,12})(?:[&#]|$)/);
  return m ? m[1] : null;
}

export function readQuestLinks(links: QuestLink[]): GameQuests {
  const completed = new Set<string>();
  const active = new Set<string>();
  for (const { href, heading } of links) {
    const id = questIdFrom(href);
    if (!id) continue;
    if (/[?&]from=qc(?:[&#]|$)/.test(href)) completed.add(id);
    else if (ACTIVE_SECTION.test(heading)) active.add(id);
  }
  for (const id of completed) active.delete(id);
  return { completed: [...completed], active: [...active] };
}

export interface QuestStatusUpdate {
  next: Record<string, QuestStatus>;
  completed: string[];   // ids newly marked completed
  activated: string[];   // ids newly marked active
}

// What the game shows wins, with one exception: a quest the tracker already
// has as completed is never moved back to active. Quests not on the page are
// left alone (the tracker may mark quests active that you haven't picked up
// yet), and ids the tracker doesn't know are skipped.
export function applyGameQuests(
  statuses: Record<string, QuestStatus>,
  game: GameQuests,
  isKnown: (id: string) => boolean,
): QuestStatusUpdate {
  const next = { ...statuses };
  const completed: string[] = [];
  const activated: string[] = [];
  for (const id of game.completed) {
    if (!isKnown(id) || next[id] === 'completed') continue;
    next[id] = 'completed';
    completed.push(id);
  }
  for (const id of game.active) {
    if (!isKnown(id) || next[id] === 'completed' || next[id] === 'active') continue;
    next[id] = 'active';
    activated.push(id);
  }
  return { next, completed, activated };
}

export function questChangeLabel(completed: number, activated: number): string {
  const parts: string[] = [];
  if (completed) parts.push(`${completed} completed`);
  if (activated) parts.push(`${activated} active`);
  return `Quests: ${parts.join(', ')}`;
}
