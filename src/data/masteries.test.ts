import { describe, expect, it } from 'vitest';
import masteriesData from './masteries.json';
import { allMasteries } from './masteries';

describe('allMasteries', () => {
  it('is the mastery list from masteries.json', () => {
    expect(allMasteries).toBe(masteriesData);
    expect(allMasteries.length).toBeGreaterThan(0);
    for (const m of allMasteries) {
      expect(typeof m.name).toBe('string');
      expect(typeof m.method).toBe('string');
      expect(typeof m.difficulty).toBe('number');
    }
  });
});
