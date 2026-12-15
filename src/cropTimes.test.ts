import { describe, expect, it } from 'vitest';
import { cropTimesForTower, mergeCropTimes } from './cropTimes';

describe('mergeCropTimes', () => {
  it('takes known crops from the tower level and keeps custom crops as saved', () => {
    const merged = mergeCropTimes([{ item: 'Wheat', growMinutes: 1 }, { item: 'Moonbean', growMinutes: 7 }], 10);
    expect(merged).toEqual([...cropTimesForTower(10), { item: 'Moonbean', growMinutes: 7 }]);
  });

  it('migrates the old "Beets" name to the known "Beet" crop', () => {
    const merged = mergeCropTimes([{ item: 'Beets', growMinutes: 1 }], 0);
    expect(merged.filter((c) => c.item.startsWith('Beet'))).toEqual(cropTimesForTower(0).filter((c) => c.item === 'Beet'));
  });
});
