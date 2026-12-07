import { describe, expect, it } from 'vitest';
import { applyGameQuests, questIdFrom, questIdResolver, readQuestLinks } from './gameQuests';

const known = (id: string) => ['1', '2', '3', '4', '5', '635'].includes(id);

describe('questIdFrom', () => {
  it('reads the id from game links', () => {
    expect(questIdFrom('https://farmrpg.com/quest.php?id=4133735&from=qc')).toBe('4133735');
    expect(questIdFrom('quest.php?id=635')).toBe('635');
    expect(questIdFrom('quest.php?from=qc&id=12')).toBe('12');
  });
  it('ignores other links', () => {
    expect(questIdFrom('questscomp.php')).toBeNull();
    expect(questIdFrom('quest.php?id=abc')).toBeNull();
    expect(questIdFrom('quest.php?qid=5')).toBeNull();
  });
});

describe('readQuestLinks', () => {
  it('splits completed and active quests', () => {
    const read = readQuestLinks([
      { href: 'quest.php?id=1&from=qc', heading: 'Completed Requests (1519)' },
      { href: 'quest.php?id=1&from=qc', heading: 'Completed Requests (1519)' }, // the "check" link
      { href: 'quest.php?id=635', heading: 'Special Requests (2)' },
      { href: 'quest.php?id=2', heading: 'Active Requests (6)Sort: Comp%, NPC, Title, Default' },
      { href: 'quest.php?id=3', heading: 'Personal Requests (0)' },
      { href: 'questscomp.php', heading: 'Request Totals' },
    ]);
    expect(read).toEqual({ completed: ['1'], active: ['635', '2'] });
  });
  it('never reports a quest as both', () => {
    const read = readQuestLinks([
      { href: 'quest.php?id=2', heading: 'Active Requests (1)' },
      { href: 'quest.php?id=2&from=qc', heading: 'Completed Requests (1)' },
    ]);
    expect(read).toEqual({ completed: ['2'], active: [] });
  });
});

describe('applyGameQuests', () => {
  it('marks completed and active quests and reports what changed', () => {
    const r = applyGameQuests({ '1': 'active', '2': 'available', '3': 'completed' }, { completed: ['1', '3'], active: ['2', '4'] }, known);
    expect(r.next).toEqual({ '1': 'completed', '2': 'active', '3': 'completed', '4': 'active' });
    expect(r.completed).toEqual(['1']);
    expect(r.activated).toEqual(['2', '4']);
  });
  it('never moves a completed quest back to active', () => {
    const r = applyGameQuests({ '1': 'completed' }, { completed: [], active: ['1'] }, known);
    expect(r.next).toEqual({ '1': 'completed' });
    expect(r.activated).toEqual([]);
  });
  it('leaves quests not on the page and unknown ids alone', () => {
    const r = applyGameQuests({ '5': 'active' }, { completed: ['999'], active: ['998'] }, known);
    expect(r.next).toEqual({ '5': 'active' });
    expect(r.completed).toEqual([]);
  });
});

describe('questIdResolver', () => {
  const resolve = questIdResolver([
    { id: '7547089', name: 'Top Turkey' },
    { id: '197', name: 'Make Life Take<br/>The Lemons Back!' },
    { id: '300', name: 'Twin' },
    { id: '301', name: 'twin' },
  ]);
  it('keeps ids the tracker knows', () => {
    expect(resolve('197', 'Something else')).toBe('197');
  });
  it('matches an unknown id to the quest with the same name', () => {
    expect(resolve('29162513', 'Top Turkey')).toBe('7547089');
    expect(resolve('1', 'make life take  the lemons back!')).toBe('197');
    expect(resolve('2', 'Make Life Take’s')).toBeNull();
  });
  it('skips unknown ids with no name, an unknown name or a shared name', () => {
    expect(resolve('29162513')).toBeNull();
    expect(resolve('9', 'Nope')).toBeNull();
    expect(resolve('9', 'Twin')).toBeNull();
  });
  it('is used by readQuestLinks', () => {
    const read = readQuestLinks([{ href: 'quest.php?id=29162513&from=qc', heading: 'Completed Requests (1)', name: 'Top Turkey' }], resolve);
    expect(read.completed).toEqual(['7547089']);
  });
});
