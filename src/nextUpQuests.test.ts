import { describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { nextUpQuestsFor } from './nextUpQuests';
import { compareQuests } from './utils';
import type { Quest, QuestStatus } from './types';

const allQuests = questsData as Quest[];
const line = (name: string) => allQuests.filter((q) => q.questline === name).sort((a, b) => compareQuests(a.name, b.name));
// A questline with at least 4 quests to step through
const lineName = [...new Set(allQuests.map((q) => q.questline).filter(Boolean))].find((n) => line(n).length >= 4)!;
const qs = line(lineName);

describe('nextUpQuestsFor', () => {
  it('is empty with no active quests', () => {
    expect(nextUpQuestsFor({})).toEqual([]);
  });

  it('returns the quest after the last active one in its questline', () => {
    expect(nextUpQuestsFor({ [qs[0].id]: 'active' })).toEqual([qs[1]]);
    expect(nextUpQuestsFor({ [qs[0].id]: 'active', [qs[1].id]: 'active' })).toEqual([qs[2]]);
  });

  it('skips quests already completed or active', () => {
    const s: Record<string, QuestStatus> = { [qs[0].id]: 'active', [qs[1].id]: 'completed' };
    expect(nextUpQuestsFor(s)).toEqual([qs[2]]);
  });

  it('returns nothing for a questline whose last quest is active', () => {
    expect(nextUpQuestsFor({ [qs[qs.length - 1].id]: 'active' })).toEqual([]);
  });

  it('ignores quests outside a questline', () => {
    const loose = allQuests.find((q) => !q.questline);
    if (loose) expect(nextUpQuestsFor({ [loose.id]: 'active' })).toEqual([]);
  });
});
