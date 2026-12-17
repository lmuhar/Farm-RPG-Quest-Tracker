import { describe, expect, it, vi } from 'vitest';
import quests from './data/quests.json';
import { buildDescriptionMap, createDescriptionLoader, stripDescriptions } from './questDescriptions';

describe('buildDescriptionMap', () => {
  it('maps quest ids to descriptions and skips empty ones', () => {
    expect(buildDescriptionMap([
      { id: '1', description: '<b>Hi</b>' },
      { id: '2', description: '' },
      { id: '3' },
    ])).toEqual({ '1': '<b>Hi</b>' });
  });

  it('covers every quest in quests.json that has a description', () => {
    const map = buildDescriptionMap(quests);
    expect(Object.keys(map).length).toBe(quests.filter((q) => q.description).length);
  });
});

describe('stripDescriptions', () => {
  it('drops only the description field', () => {
    expect(stripDescriptions([{ id: '1', name: 'A', description: 'x' }, { id: '2', name: 'B' }]))
      .toEqual([{ id: '1', name: 'A' }, { id: '2', name: 'B' }]);
  });

  it('leaves no description text in the stripped quests.json', () => {
    const sample = quests.find((q) => q.description.length > 40)!.description;
    expect(JSON.stringify(stripDescriptions(quests))).not.toContain(sample);
  });
});

describe('createDescriptionLoader', () => {
  it('loads once, shares the request, and serves descriptions after', async () => {
    const fetchAll = vi.fn(async () => ({ q1: 'First' }));
    const loader = createDescriptionLoader(fetchAll);
    expect(loader.isLoaded()).toBe(false);
    expect(loader.get('q1')).toBeUndefined();
    await Promise.all([loader.load(), loader.load()]);
    await loader.load();
    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(loader.isLoaded()).toBe(true);
    expect(loader.get('q1')).toBe('First');
    expect(loader.get('q2')).toBeUndefined();
  });

  it('resolves to an empty map when loading fails, without retrying', async () => {
    const fetchAll = vi.fn(async () => { throw new Error('blocked'); });
    const loader = createDescriptionLoader(fetchAll);
    await expect(loader.load()).resolves.toEqual({});
    await loader.load();
    expect(fetchAll).toHaveBeenCalledTimes(1);
    expect(loader.isLoaded()).toBe(true);
    expect(loader.get('q1')).toBeUndefined();
  });
});
