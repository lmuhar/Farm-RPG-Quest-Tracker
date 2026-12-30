import { describe, expect, it } from 'vitest';
import { fakeContext } from './fakeContext.ts';
import { rewardItem, syncTower, towerLevels, towerMegaMasteries, towerSilverCost, type TowerReward } from './tower.ts';
import towerFixture from './fixtures/tower.json';
import towerLevelsJson from '../tower-levels.json';

const recorded = towerFixture.data.farmrpg.towerRewards as TowerReward[];
const reward = (over: Partial<TowerReward>): TowerReward =>
  ({ level: 1, order: 1, silver: null, gold: null, item: null, itemQuantity: null, ...over });

describe('Tower cost formulas', () => {
  it('charges 50M silver per level to 100, then 100M, 150M…', () => {
    expect(towerSilverCost(1)).toBe(50_000_000);
    expect(towerSilverCost(100)).toBe(5_000_000_000);
    expect(towerSilverCost(101)).toBe(10_100_000_000);
    expect(towerSilverCost(201)).toBe(30_150_000_000);
  });

  it('needs a Mega Mastery per 4 levels from 101', () => {
    expect([1, 100, 101, 104, 105, 340].map(towerMegaMasteries)).toEqual([0, 0, 1, 1, 2, 60]);
  });

  it('matches every level in tower-levels.json', () => {
    for (const l of towerLevelsJson) {
      expect([l.level, towerSilverCost(l.level), towerMegaMasteries(l.level)]).toEqual([l.level, l.silverCost, l.megaMasteries]);
    }
  });
});

describe('rewardItem', () => {
  it('reads items, silver and gold', () => {
    expect(rewardItem(reward({ item: { name: 'Apple' }, itemQuantity: 100 }))).toEqual({ item: 'Apple', quantity: 100 });
    expect(rewardItem(reward({ silver: 1_000_000 }))).toEqual({ item: 'Silver', quantity: 1_000_000 });
    expect(rewardItem(reward({ gold: 100 }))).toEqual({ item: 'Gold', quantity: 100 });
  });

  it('is null for an empty reward', () => {
    expect(rewardItem(reward({}))).toBeNull();
  });
});

describe('towerLevels', () => {
  it('builds levels from recorded rewards', () => {
    expect(towerLevels(recorded)).toEqual([
      { level: 1, silverCost: 50_000_000, megaMasteries: 0, items: [
        { item: 'Apple', quantity: 100 }, { item: 'Orange Juice', quantity: 100 }, { item: 'Gold', quantity: 100 },
      ] },
      { level: 2, silverCost: 100_000_000, megaMasteries: 0, items: [
        { item: 'Apple Cider', quantity: 100 }, { item: 'Ancient Coin', quantity: 100 }, { item: 'Silver', quantity: 1_000_000 },
      ] },
      { level: 101, silverCost: 10_100_000_000, megaMasteries: 1, items: [
        { item: 'Apple', quantity: 1000 }, { item: 'Orange Juice', quantity: 1000 }, { item: 'Lemonade', quantity: 1000 },
      ] },
      { level: 102, silverCost: 10_200_000_000, megaMasteries: 1, items: [
        { item: 'Apple Cider', quantity: 1000 }, { item: 'Ancient Coin', quantity: 1000 }, { item: 'Silver', quantity: 10_000_000 },
      ] },
    ]);
  });

  it('sorts by level and order and skips empty rewards and levels', () => {
    const levels = towerLevels([
      reward({ level: 3, order: 2, gold: 5 }),
      reward({ level: 3, order: 1, silver: 9 }),
      reward({ level: 2, order: 1 }),
    ]);
    expect(levels).toEqual([{ level: 3, silverCost: 150_000_000, megaMasteries: 0, items: [{ item: 'Silver', quantity: 9 }, { item: 'Gold', quantity: 5 }] }]);
  });
});

describe('syncTower', () => {
  it('writes tower-levels.json from buddy.farm', async () => {
    const { ctx, written, logs } = fakeContext({ files: { 'tower-levels.json': [] }, pages: { tower: towerFixture } });
    await syncTower(ctx);
    expect(written['tower-levels.json']).toEqual(towerLevels(recorded));
    expect(logs).toEqual(['Tower: fetching buddy.farm tower rewards…', '  4 levels']);
  });

  it('fails instead of dropping levels', async () => {
    const { ctx, written } = fakeContext({ files: { 'tower-levels.json': towerLevelsJson }, pages: { tower: towerFixture } });
    await expect(syncTower(ctx)).rejects.toThrow(`tower-levels.json would shrink from ${towerLevelsJson.length} to 4`);
    expect(written).toEqual({});
  });

  it('fails when the Tower page moved', async () => {
    const { ctx } = fakeContext({ files: { 'tower-levels.json': [] } });
    await expect(syncTower(ctx)).rejects.toThrow('tower has no data.farmrpg.towerRewards list');
  });
});
