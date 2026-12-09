import { describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { chainLabel, getPrereq, getUnlocks } from './questChains';
import type { Quest } from './types';

const quests = questsData as Quest[];
const byId = new Map(quests.map((q) => [q.id, q]));
const child = quests.find((q) => q.prereqId && byId.has(q.prereqId))!;
const parent = byId.get(child.prereqId!)!;
const stub = (over: Partial<Quest>) => ({ id: 'zz-none', name: 'Stub', questline: '', ...over }) as Quest;

describe('getPrereq / getUnlocks', () => {
  it('finds the quest that unlocks another', () => {
    expect(getPrereq(child)).toBe(parent);
  });

  it('lists a quest among the unlocks of its prerequisite', () => {
    expect(getUnlocks(parent)).toContain(child);
  });

  it('returns undefined / [] for a quest with no prerequisite or unlocks', () => {
    expect(getPrereq(stub({}))).toBeUndefined();
    expect(getUnlocks(stub({}))).toEqual([]);
  });

  it('returns undefined when prereqId points at an unknown quest', () => {
    expect(getPrereq(stub({ prereqId: 'does-not-exist' }))).toBeUndefined();
  });

  it('every quest with a known prereq appears in that prereq\'s unlocks', () => {
    for (const q of quests) {
      const p = getPrereq(q);
      if (p) expect(getUnlocks(p)).toContain(q);
    }
  });
});

describe('chainLabel', () => {
  it('shows just the name inside the same questline', () => {
    expect(chainLabel(stub({ name: 'Sol Good I', questline: 'Sol Good' }), 'Sol Good')).toBe('Sol Good I');
  });

  it('adds the questline when it is a different one', () => {
    expect(chainLabel(stub({ name: 'Sol Good I', questline: 'Sol Good' }), 'Other')).toBe('Sol Good I (Sol Good)');
  });

  it('shows just the name for a quest with no questline', () => {
    expect(chainLabel(stub({ name: 'Hot Peppers', questline: '' }), 'Other')).toBe('Hot Peppers');
  });
});
