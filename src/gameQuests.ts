// Turning Farm RPG's request pages into tracker quest statuses. Used by the
// Chrome extension (which reads the links off the page); kept free of DOM and
// React so it can be tested and shared.
//
// - Completed Requests (questscomp.php): every link carries `from=qc`.
// - Help Needed (quests.php): links under "Active Requests" and "Special
//   Requests" are quests you can turn in now.
// Quest ids are the game's own `quest.php?id=` numbers, same as quests.json.
// A quest the game lists under an id the tracker doesn't have (a re-release,
// say) is matched to the tracker's quest of the same name instead.
import type { QuestStatus } from './types';

export interface QuestLink {
  href: string;     // the link's href
  heading: string;  // text of the section title above its list, e.g. "Active Requests (6)"
  name?: string;    // the quest's title on the page
}

// Names compared without line breaks, case, extra spaces or curly apostrophes
export const questNameKey = (name: string) =>
  name.replace(/<br\s*\/?>/gi, ' ').replace(/[‘’]/g, "'").toLowerCase().split(/\s+/).filter(Boolean).join(' ');

// Maps a game id (and title) to the tracker's quest id, or null when it has none.
// A name shared by several tracker quests matches none of them.
export function questIdResolver(quests: { id: string; name: string }[]): (id: string, name?: string) => string | null {
  const ids = new Set(quests.map((q) => q.id));
  const byName = new Map<string, string | null>();
  for (const q of quests) {
    const key = questNameKey(q.name);
    byName.set(key, byName.has(key) ? null : q.id);
  }
  return (id, name) => (ids.has(id) ? id : name ? byName.get(questNameKey(name)) ?? null : null);
}

export interface GameQuests { completed: string[]; active: string[] }

const ACTIVE_SECTION = /^\s*(Active|Special) Requests\b/i;

export function questIdFrom(href: string): string | null {
  const m = href.match(/quest\.php\?(?:[^#]*&)?id=(\d{1,12})(?:[&#]|$)/);
  return m ? m[1] : null;
}

// `resolve` turns the game's id into the tracker's (see questIdResolver);
// without it ids are kept as they are.
export function readQuestLinks(links: QuestLink[], resolve?: (id: string, name?: string) => string | null): GameQuests {
  const completed = new Set<string>();
  const active = new Set<string>();
  for (const { href, heading, name } of links) {
    const gameId = questIdFrom(href);
    const id = gameId && (resolve ? resolve(gameId, name) : gameId);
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
