import { describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { describeBlockers, getQuestBlockers, getUnlockSuggestions, nextTowerUnlock } from './questUnlocks';
import type { PlayerProfile, Quest, QuestStatus } from './types';

const quests = questsData as Quest[];
const byId = new Map(quests.map((q) => [q.id, q]));

const npcLevels = Object.fromEntries(quests.map((q) => [q.npc, 999]));
const maxed: PlayerProfile = {
  farmingLv: 999, fishingLv: 999, craftingLv: 999, exploringLv: 999, cookingLv: 999, miningLv: 999, npcLevels,
};
const novice: PlayerProfile = {
  farmingLv: 1, fishingLv: 1, craftingLv: 1, exploringLv: 1, cookingLv: 1, miningLv: 1, npcLevels: {},
};

const stub = (over: Partial<Quest> = {}): Quest => ({
  id: 'stub', name: 'Stub', npc: 'Thomas', requiredNpcLevel: 0, itemsRequired: '', rewardItems: '', questline: 'Line',
  startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0, description: '', ...over,
});
const ctx = (over: Partial<{ player: PlayerProfile; questStatuses: Record<string, QuestStatus>; towerLevel: number }> = {}) =>
  ({ player: maxed, questStatuses: {}, towerLevel: 0, ...over });

describe('getQuestBlockers', () => {
  it('reports nothing for a quest with no requirements', () => {
    expect(getQuestBlockers(stub(), ctx())).toEqual({ tower: undefined, prereq: undefined, skills: [] });
  });

  it('lists every skill the player is short on, and only those', () => {
    const q = stub({ farmingLv: 10, fishingLv: 5, craftingLv: 1, exploringLv: 20, miningLv: 30 });
    const player = { ...novice, farmingLv: 10, fishingLv: 1, craftingLv: 1, exploringLv: 1, miningLv: 1 };
    expect(getQuestBlockers(q, ctx({ player })).skills).toEqual(['Fishing 5', 'Exploring 20', 'Mining 30']);
  });

  it('treats a missing mining level as 0', () => {
    const player = { ...maxed, miningLv: undefined } as unknown as PlayerProfile;
    expect(getQuestBlockers(stub({ miningLv: 1 }), ctx({ player })).skills).toEqual(['Mining 1']);
    expect(getQuestBlockers(stub({ miningLv: 0 }), ctx({ player })).skills).toEqual([]);
  });

  it('flags an NPC level that is too low, including an NPC the player has no level for', () => {
    const q = stub({ npc: 'Rosalie', requiredNpcLevel: 5 });
    expect(getQuestBlockers(q, ctx({ player: { ...maxed, npcLevels: {} } })).skills).toEqual(['Rosalie lv 5']);
    expect(getQuestBlockers(q, ctx({ player: { ...maxed, npcLevels: { Rosalie: 4 } } })).skills).toEqual(['Rosalie lv 5']);
    expect(getQuestBlockers(q, ctx({ player: { ...maxed, npcLevels: { Rosalie: 5 } } })).skills).toEqual([]);
  });

  it('flags the Tower only when the quest needs a higher floor', () => {
    expect(getQuestBlockers(stub({ towerLv: 30 }), ctx({ towerLevel: 29 })).tower).toBe(30);
    expect(getQuestBlockers(stub({ towerLv: 30 }), ctx({ towerLevel: 30 })).tower).toBeUndefined();
    expect(getQuestBlockers(stub({}), ctx({ towerLevel: 0 })).tower).toBeUndefined();
  });

  it('flags an unfinished prerequisite, and clears it once completed', () => {
    const child = quests.find((q) => q.prereqId && byId.has(q.prereqId))!;
    const parent = byId.get(child.prereqId!)!;
    expect(getQuestBlockers(child, ctx()).prereq).toBe(parent);
    expect(getQuestBlockers(child, ctx({ questStatuses: { [parent.id]: 'active' } })).prereq).toBe(parent);
    expect(getQuestBlockers(child, ctx({ questStatuses: { [parent.id]: 'completed' } })).prereq).toBeUndefined();
  });
});

describe('describeBlockers', () => {
  it('returns nothing when there are no blockers', () => {
    expect(describeBlockers({ skills: [] }, 0, 'Line')).toEqual([]);
  });

  it('orders prerequisite, then Tower, then skills', () => {
    const prereq = stub({ name: 'Before', questline: 'Line' });
    expect(describeBlockers({ prereq, tower: 40, skills: ['Farming 50'] }, 12, 'Line')).toEqual([
      'finish Before', "reach Tower 40 (you're at 12)", 'reach Farming 50',
    ]);
  });

  it('names the questline when the prerequisite is in a different one', () => {
    const prereq = stub({ name: 'Before', questline: 'Elsewhere' });
    expect(describeBlockers({ prereq, skills: [] }, 0, 'Line')).toEqual(['finish Before (Elsewhere)']);
  });

  it('does not add a questline suffix when the prerequisite has none', () => {
    const prereq = stub({ name: 'Before', questline: '' });
    expect(describeBlockers({ prereq, skills: [] }, 0, 'Line')).toEqual(['finish Before']);
  });

  it('still reports a Tower requirement of level 0', () => {
    expect(describeBlockers({ tower: 0, skills: [] }, 0, 'Line')).toEqual(["reach Tower 0 (you're at 0)"]);
  });
});

describe('nextTowerUnlock', () => {
  it('returns the nearest floor whose quests are blocked by nothing else', () => {
    const result = nextTowerUnlock(ctx({ towerLevel: 0 }))!;
    expect(result).toBeDefined();
    expect(result.floorsAway).toBe(result.level);
    expect(result.quests.length).toBeGreaterThan(0);
    for (const q of result.quests) {
      expect(q.towerLv).toBe(result.level);
      expect(getQuestBlockers(q, ctx()).prereq).toBeUndefined();
    }
    // nothing pending needs a nearer floor
    const nearer = quests.filter((q) => (q.towerLv ?? 0) > 0 && (q.towerLv ?? 0) < result.level && q.startDate === '' && q.endDate === '');
    for (const q of nearer) {
      const b = getQuestBlockers(q, ctx());
      expect(b.prereq || b.skills.length).toBeTruthy();
    }
  });

  it('measures floors away from the current level', () => {
    const first = nextTowerUnlock(ctx({ towerLevel: 0 }))!;
    const later = nextTowerUnlock(ctx({ towerLevel: first.level - 1 }))!;
    expect(later.level).toBeGreaterThanOrEqual(first.level);
    expect(later.floorsAway).toBe(later.level - (first.level - 1));
  });

  it('skips quests that are already completed or active', () => {
    const first = nextTowerUnlock(ctx())!;
    const statuses = Object.fromEntries(first.quests.map((q) => [q.id, 'completed' as QuestStatus]));
    const after = nextTowerUnlock(ctx({ questStatuses: statuses }));
    expect(first.quests.length).toBeGreaterThan(0);
    // Completing every quest at the first unlock must move the suggestion on (or exhaust it)
    if (after === undefined) {
      expect(after).toBeUndefined();
    } else {
      expect(after.quests.length).toBeGreaterThan(0);
      expect(after.quests.every((q) => !first.quests.includes(q))).toBe(true);
      expect(after.level).toBeGreaterThanOrEqual(first.level);
    }
  });

  it('ignores a quest when a skill is also short', () => {
    // A maxed player is promised quests with no skill blocker or prerequisite
    const maxedResult = nextTowerUnlock(ctx({ towerLevel: 0 }));
    expect(maxedResult).toBeDefined();
    expect(maxedResult!.quests.length).toBeGreaterThan(0);
    for (const q of maxedResult!.quests) {
      const b = getQuestBlockers(q, ctx());
      expect(b.skills).toEqual([]);
      expect(b.prereq).toBeFalsy();
    }
    // A novice is blocked by skills on every Tower-gated quest, so nothing is promised
    const blocked = maxedResult!.quests.filter((q) => getQuestBlockers(q, ctx({ player: novice })).skills.length > 0);
    expect(blocked.length).toBeGreaterThan(0);
    expect(nextTowerUnlock(ctx({ player: novice, towerLevel: 0 }))).toBeUndefined();
  });

  it('returns undefined when the player is above every Tower requirement', () => {
    expect(nextTowerUnlock(ctx({ towerLevel: 100_000 }))).toBeUndefined();
  });
});

describe('getUnlockSuggestions', () => {
  it('suggests finishing an active quest that opens another', () => {
    const child = quests.find((q) => q.prereqId && byId.has(q.prereqId) && (q.towerLv ?? 0) === 0 && !q.startDate && !q.endDate)!;
    const parent = byId.get(child.prereqId!)!;
    const out = getUnlockSuggestions(ctx({ towerLevel: 100_000, questStatuses: { [parent.id]: 'active' } }));
    const hit = out.find((s) => s.kind === 'quest' && s.quest.id === parent.id)!;
    expect(hit).toBeDefined();
    expect(hit.quests).toContain(child);
  });

  it('does not suggest a quest that is not active', () => {
    const out = getUnlockSuggestions(ctx({ towerLevel: 100_000 }));
    expect(out).toEqual([]);
  });

  it('does not count unlocks that still need a skill the player lacks', () => {
    const child = quests.find((q) => q.prereqId && byId.has(q.prereqId) && q.farmingLv > 1)!;
    const parent = byId.get(child.prereqId!)!;
    const out = getUnlockSuggestions(ctx({ player: novice, towerLevel: 100_000, questStatuses: { [parent.id]: 'active' } }));
    expect(getQuestBlockers(child, ctx({ player: novice })).skills.length).toBeGreaterThan(0);
    const hit = out.find((s) => s.kind === 'quest' && s.quest.id === parent.id);
    expect(hit === undefined || !hit.quests.includes(child)).toBe(true);
  });

  it('does not count unlocks that are already completed or active', () => {
    const child = quests.find((q) => q.prereqId && byId.has(q.prereqId) && (q.towerLv ?? 0) === 0 && !q.startDate && !q.endDate)!;
    const parent = byId.get(child.prereqId!)!;
    const out = getUnlockSuggestions(ctx({ towerLevel: 100_000, questStatuses: { [parent.id]: 'active', [child.id]: 'completed' } }));
    const hit = out.find((s) => s.kind === 'quest' && s.quest.id === parent.id);
    expect(hit === undefined || !hit.quests.includes(child)).toBe(true);
    // Sanity: without the completed status the same child is offered
    const control = getUnlockSuggestions(ctx({ towerLevel: 100_000, questStatuses: { [parent.id]: 'active' } }));
    expect(control.find((s) => s.kind === 'quest' && s.quest.id === parent.id)?.quests).toContain(child);
  });

  it('respects the limit and ranks the suggestion opening the most quests first', () => {
    // Every chain root that unlocks something is active, so each one is a candidate suggestion
    const roots = quests.filter((q) => !(q.prereqId && byId.has(q.prereqId)) && quests.some((c) => c.prereqId === q.id));
    const statuses: Record<string, QuestStatus> = Object.fromEntries(roots.map((q) => [q.id, 'active' as QuestStatus]));
    const all = getUnlockSuggestions(ctx({ questStatuses: statuses, towerLevel: 100_000 }), 1000);
    expect(all.length).toBeGreaterThan(3);
    const counts = all.map((s) => s.quests.length);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(getUnlockSuggestions(ctx({ questStatuses: statuses, towerLevel: 100_000 })).length).toBe(3);
    expect(getUnlockSuggestions(ctx({ questStatuses: statuses, towerLevel: 100_000 }), 1)).toEqual(all.slice(0, 1));
  });

  it('puts the Tower suggestion in the list when one exists', () => {
    const out = getUnlockSuggestions(ctx({ towerLevel: 0 }), 100);
    expect(out.some((s) => s.kind === 'tower')).toBe(true);
  });
});
