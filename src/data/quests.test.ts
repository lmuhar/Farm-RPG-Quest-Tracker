import { describe, expect, it } from 'vitest';
import questsData from './quests.json';
import { allQuests } from './quests';

describe('allQuests', () => {
  it('is the quest list from quests.json', () => {
    expect(allQuests).toBe(questsData);
    expect(allQuests.length).toBeGreaterThan(0);
    expect(allQuests[0]).toHaveProperty('id');
  });
});
