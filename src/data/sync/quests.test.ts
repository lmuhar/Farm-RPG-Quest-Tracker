import { describe, expect, it } from 'vitest';
import { fakeContext } from './fakeContext.ts';
import { slugify } from './pages.ts';
import {
  MIN_LISTED_QUESTS, itemList, newQuest, newQuestsMarkdown, syncQuests, toDate, withChainFields,
  type Quest, type QuestPage, type QuestSummary,
} from './quests.ts';
import listingFixture from './fixtures/quest-listing.json';
import questPageFixture from './fixtures/quest-page.json';

const recordedListing = listingFixture.data.farmrpg.quests as QuestSummary[];
const rocketSummary = recordedListing.find((q) => q.id === 43974)!;
const rocketPage = questPageFixture.data.farmrpg.quests[0] as QuestPage;

const quest = (over: Partial<Quest> = {}): Quest => ({
  id: '1', name: 'Quest', npc: 'Rosalie', requiredNpcLevel: 0, itemsRequired: '1x Corn', rewardItems: '1x Gold',
  questline: '', startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0, exploringLv: 0, miningLv: 0,
  description: '', ...over,
});

// A buddy.farm quest page built on the recorded one.
const page = (over: Partial<QuestPage>): { data: { farmrpg: { quests: QuestPage[] } } } => ({
  data: { farmrpg: { quests: [{ ...rocketPage, pred: null, requiredTowerLevel: 0, startDate: null, endDate: null, ...over }] } },
});

describe('toDate', () => {
  it('stores the US Central calendar day', () => {
    expect(toDate('2026-08-01T04:59:59+00:00')).toBe('07/31/2026');
    expect(toDate('2026-07-01T05:00:00+00:00')).toBe('07/01/2026');
  });

  it('is empty when there is no date', () => {
    expect(toDate(null)).toBe('');
    expect(toDate(undefined)).toBe('');
  });
});

describe('itemList', () => {
  it('writes quantities and names', () => {
    expect(itemList(rocketPage.requiredItems)).toBe('2000x Corn');
    expect(itemList([{ quantity: 5, item: { name: 'Drum' } }, { quantity: 1, item: { name: 'Valve' } }])).toBe('5x Drum; 1x Valve');
  });

  it('is "None" for an empty list', () => {
    expect(itemList([])).toBe('None');
  });
});

describe('withChainFields', () => {
  it('puts towerLv and prereqId just before description', () => {
    const next = withChainFields(quest({ description: 'd' }), 30, '12');
    expect(Object.keys(next).slice(-3)).toEqual(['towerLv', 'prereqId', 'description']);
    expect(next).toMatchObject({ towerLv: 30, prereqId: '12', description: 'd' });
  });

  it('drops them when unset', () => {
    const next = withChainFields(quest({ towerLv: 5, prereqId: '3' }), 0, undefined);
    expect(next).not.toHaveProperty('towerLv');
    expect(next).not.toHaveProperty('prereqId');
  });
});

describe('newQuestsMarkdown', () => {
  it('makes a table row per quest with a buddy.farm link', () => {
    const md = newQuestsMarkdown([quest({
      id: '43974', name: 'The Rocket’s Red Glare XI', questline: 'Fourth of July', itemsRequired: '2000x Corn; 1x Flag',
      startDate: '07/01/2026', endDate: '07/31/2026',
    })]);
    expect(md.split('\n')).toEqual([
      '### New quests (1)',
      '',
      '| ID | Quest | NPC | Questline | Needs | Dates |',
      '| --- | --- | --- | --- | --- | --- |',
      '| 43974 | [The Rocket’s Red Glare XI](https://buddy.farm/q/the-rocket-s-red-glare-xi/) | Rosalie | Fourth of July | 2000x Corn, 1x Flag | 07/01/2026 → 07/31/2026 |',
    ]);
  });

  it('escapes table and link characters, flattens newlines and fills empty cells', () => {
    const md = newQuestsMarkdown([quest({ name: 'A|B [c]<br>d', npc: '', questline: 'line\n  two', itemsRequired: 'None', endDate: '1/2/2027' })]);
    expect(md.split('\n')[4]).toBe(
      '| 1 | [A\\|B \\[c\\]\\<br>d](https://buddy.farm/q/a-b-c-d/) | – | line two | None | ? → 1/2/2027 |',
    );
  });

  it('marks a missing end date and leaves dates empty when there are none', () => {
    const rows = newQuestsMarkdown([quest({ startDate: '1/1/2027' }), quest()]).split('\n');
    expect(rows[4]).toMatch(/\| 1\/1\/2027 → \? \|$/);
    expect(rows[5]).toMatch(/\| – \|$/);
  });
});

describe('newQuest', () => {
  it('turns a recorded buddy.farm quest into a quests.json entry', () => {
    expect(newQuest(rocketSummary, rocketPage)).toEqual({
      id: '43974',
      name: 'The Rocket’s Red Glare XI',
      npc: 'Rosalie',
      requiredNpcLevel: 0,
      itemsRequired: '2000x Corn',
      rewardItems: '1x Corn Prize Bag',
      questline: rocketSummary.questlines[0]?.questline.title ?? '',
      startDate: '07/01/2026',
      endDate: '07/31/2026',
      farmingLv: 99,
      fishingLv: 99,
      craftingLv: 99,
      exploringLv: 99,
      miningLv: 0,
      description: 'Rosalie needs a lot more corn for the refreshments tables. Will you help her get more corn?',
    });
  });

  it('defaults a missing NPC level, questline and description', () => {
    const q = newQuest({ id: 9, name: 'X', questlines: [] }, { ...rocketPage, requiredNpcLevel: null, cleanDescription: null });
    expect(q).toMatchObject({ requiredNpcLevel: 0, questline: '', description: '' });
  });
});

// A listing of the recorded quests plus enough local filler quests to pass the
// minimum, with a page for each filler.
function scenario() {
  const fillers = Array.from({ length: MIN_LISTED_QUESTS }, (_, i): QuestSummary => ({ id: 10_000 + i, name: `Filler ${i}`, questlines: [] }));
  const listing: QuestSummary[] = [
    ...recordedListing,
    { id: 43966, name: 'The Rocket’s Red Glare X', questlines: [] },
    { id: 50_000, name: 'Mystery', questlines: [] },
    { id: 60_000, name: 'Hidden', isHidden: true, questlines: [] },
    ...fillers,
  ];
  const pages: Record<string, unknown> = {
    quests: { data: { farmrpg: { quests: listing } } },
    [`q/${slugify(rocketPage.name)}`]: questPageFixture,
    'q/fake-fishing-i': page({ name: 'Fake Fishing I', requiredTowerLevel: 5, requiredItems: [{ quantity: 10, item: { name: 'Corn' } }] }),
    'q/the-rocket-s-red-glare-x': page({ name: 'The Rocket’s Red Glare X' }),
    'q/mystery': page({ name: 'Mystery', requiredItems: [{ quantity: 1, item: { name: 'Unknown(77)' } }] }),
    'q/hidden': page({ name: 'Hidden' }),
  };
  for (const f of fillers) pages[`q/${slugify(f.name)}`] = page({ name: f.name });
  const local: Quest[] = [
    quest({ id: '1', name: 'Fake Fishing I', itemsRequired: '' }), // stale list, no towerLv yet
    quest({ id: '2', name: 'Hot Peppers', towerLv: 4 }), // no page: left alone
    quest({ id: '900', name: 'The Rocket’s Red Glare X' }), // hand-added under another id
    ...fillers.map((f) => quest({ id: String(f.id), name: f.name })),
  ];
  return { listing, pages, local };
}

describe('syncQuests', () => {
  it('adds missing quests and refreshes tower levels, prerequisites and stale item lists', async () => {
    const { pages, local } = scenario();
    const { ctx, written, logs, warnings, fetched } = fakeContext({ files: { 'quests.json': local }, pages });
    const { newQuests } = await syncQuests(ctx);

    expect(newQuests.map((q) => q.id)).toEqual(['43974']);
    const quests = written['quests.json'] as Quest[];
    expect(quests).toHaveLength(local.length + 1);
    expect(quests.at(-1)).toEqual({ ...newQuest(rocketSummary, rocketPage), towerLv: 30, prereqId: '900', description: rocketPage.cleanDescription });
    expect(quests[0]).toMatchObject({ id: '1', itemsRequired: '10x Corn', towerLv: 5 });
    expect(quests[1]).toEqual(local[1]);
    expect(quests[2]).toEqual(local[2]);

    expect(fetched).not.toContain('q/hidden');
    expect(warnings).toEqual([
      '  ! no quest page for: Hot Peppers',
      '  ! held back until buddy.farm names their items: Mystery (Unknown(77))',
    ]);
    expect(logs).toContain(`  buddy.farm ${MIN_LISTED_QUESTS + 5}, local ${local.length}, missing 2`);
    expect(logs).toContain('  + 43974 The Rocket’s Red Glare XI');
    expect(logs).toContain('  1 added, 2 updated (tower level / prerequisite / 1 item lists)');
  });

  it('adds new quests in id order and reads a null Tower level as none', async () => {
    const { listing, pages, local } = scenario();
    listing.unshift({ id: 70_000, name: 'Zed', questlines: [] });
    pages['q/zed'] = page({ name: 'Zed' });
    pages['q/hot-peppers'] = page({ name: 'Hot Peppers', requiredTowerLevel: null });
    const { ctx, written, warnings } = fakeContext({ files: { 'quests.json': local }, pages });
    const { newQuests } = await syncQuests(ctx);
    expect(newQuests.map((q) => q.id)).toEqual(['43974', '70000']);
    expect((written['quests.json'] as Quest[])[1]).not.toHaveProperty('towerLv');
    expect(warnings.some((w) => w.includes('no quest page'))).toBe(false);
  });

  it('writes nothing when buddy.farm has nothing new', async () => {
    const { pages, local } = scenario();
    const first = fakeContext({ files: { 'quests.json': local }, pages });
    await syncQuests(first.ctx);
    const second = fakeContext({ files: { 'quests.json': first.written['quests.json'] }, pages });
    expect((await syncQuests(second.ctx)).newQuests).toEqual([]);
    expect(second.written).toEqual({});
    expect(second.logs).toContain('  0 added, 0 updated (tower level / prerequisite / 0 item lists)');
  });

  it('fails when the listing is suspiciously short', async () => {
    const { ctx } = fakeContext({ pages: { quests: listingFixture } });
    await expect(syncQuests(ctx)).rejects.toThrow('buddy.farm listed only 3 quests');
  });

  it('fails when too many quest pages are missing', async () => {
    const { pages, local } = scenario();
    for (const path of Object.keys(pages)) if (path.startsWith('q/filler-')) delete pages[path];
    const { ctx } = fakeContext({ files: { 'quests.json': local }, pages });
    await expect(syncQuests(ctx)).rejects.toThrow(/quest pages are missing on buddy.farm/);
  });

  it('fails instead of stripping tower levels when the pages lose them', async () => {
    const { pages, local } = scenario();
    const withTower = local.map((q) => (q.name.startsWith('Filler') ? { ...q, towerLv: 3 } : q));
    const { ctx, written } = fakeContext({ files: { 'quests.json': withTower }, pages });
    await expect(syncQuests(ctx)).rejects.toThrow('quests with a towerLv');
    expect(written).toEqual({});
  });

  it('fails instead of stripping prerequisites when the pages lose them', async () => {
    const { pages, local } = scenario();
    const withPrereq = local.map((q) => (q.name.startsWith('Filler') ? { ...q, prereqId: '2' } : q));
    const { ctx } = fakeContext({ files: { 'quests.json': withPrereq }, pages });
    await expect(syncQuests(ctx)).rejects.toThrow('quests with a prereqId');
  });

  it('fails when a quest page lost a field it reads', async () => {
    const { pages, local } = scenario();
    const broken = page({ name: 'Filler 0' });
    delete (broken.data.farmrpg.quests[0] as Partial<QuestPage>).pred;
    pages['q/filler-0'] = broken;
    const { ctx } = fakeContext({ files: { 'quests.json': local }, pages });
    await expect(syncQuests(ctx)).rejects.toThrow('q/filler-0 has no pred field');
  });
});
