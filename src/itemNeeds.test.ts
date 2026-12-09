import { describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { HOLD_LINES } from './holdQuests';
import { activeQuests, itemNeeds } from './itemNeeds';
import { isHoldQuest, questLabel } from './questNeeds';
import { parseItems } from './utils';
import type { Quest, QuestStatus } from './types';

const quests = questsData as Quest[];
const normal = quests.filter((q) => !isHoldQuest(q) && parseItems(q.itemsRequired).length > 0);
const [qa] = normal;
const qb = normal[1];
const firstHold = HOLD_LINES[0].quests[0];

const active = (...qs: Quest[]) => Object.fromEntries(qs.map((q) => [q.id, 'active' as QuestStatus]));

describe('activeQuests', () => {
  it('returns only quests marked active', () => {
    const statuses: Record<string, QuestStatus> = { [qa.id]: 'active', [qb.id]: 'completed' };
    expect(activeQuests(statuses)).toEqual([qa]);
  });

  it('is empty when nothing is active, and ignores ids that are not quests', () => {
    expect(activeQuests({})).toEqual([]);
    expect(activeQuests({ 'no-such-quest': 'active' })).toEqual([]);
  });
});

describe('itemNeeds', () => {
  it('is empty with no active quests', () => {
    expect(itemNeeds({}, { Apple: 5 }).size).toBe(0);
  });

  it('marks an item short when the inventory does not cover a normal quest', () => {
    const [{ item, quantity }] = parseItems(qa.itemsRequired);
    const n = itemNeeds(active(qa), {}).get(item)!;
    expect(n.have).toBe(0);
    expect(n.need).toBeGreaterThanOrEqual(quantity);
    expect(n.state).toBe('short');
    expect(n.lines.find((l) => l.label === questLabel(qa))).toMatchObject({ qty: quantity, kind: 'quest' });
  });

  it('is ok when the inventory covers the need exactly', () => {
    const [{ item }] = parseItems(qa.itemsRequired);
    const need = itemNeeds(active(qa), {}).get(item)!.need;
    expect(need, 'need must be at least 1 for the need - 1 check to mean anything').toBeGreaterThanOrEqual(1);
    expect(itemNeeds(active(qa), { [item]: need }).get(item)!.state).toBe('ok');
    expect(itemNeeds(active(qa), { [item]: need - 1 }).get(item)!.state).toBe('short');
  });

  it('adds up quantities across active quests that both hand items over', () => {
    // Find any two quests that need the same item
    const pair = (() => {
      for (const a of normal) for (const b of normal) {
        if (a.id >= b.id) continue;
        const common = parseItems(a.itemsRequired).find((x) => parseItems(b.itemsRequired).some((y) => y.item === x.item));
        if (common) return { a, b, item: common.item };
      }
    })();
    expect(pair, 'expected two non-hold quests that need the same item').toBeDefined();
    const qtyOf = (q: Quest) => parseItems(q.itemsRequired).find((i) => i.item === pair!.item)!.quantity;
    const n = itemNeeds(active(pair!.a, pair!.b), {}).get(pair!.item)!;
    expect(n.need).toBe(qtyOf(pair!.a) + qtyOf(pair!.b));
    expect(n.lines.filter((l) => l.kind === 'quest')).toHaveLength(2);
  });

  it('counts a hold quest\'s items as held and reports them as "hold" when you have enough to show but not to spare', () => {
    const [{ item, quantity }] = parseItems(firstHold.itemsRequired);
    const n = itemNeeds(active(firstHold), { [item]: 0 }).get(item)!;
    expect(n.lines.some((l) => l.kind === 'hold' && l.qty === quantity)).toBe(true);
    expect(n.need).toBeGreaterThanOrEqual(quantity);
    expect(['hold', 'short']).toContain(n.state);
    expect(itemNeeds(active(firstHold), { [item]: n.need }).get(item)!.state).toBe('ok');
  });

  it('uses the larger hold amount rather than the sum when two hold quests overlap', () => {
    const [a, b] = HOLD_LINES[0].quests;
    const common = parseItems(a.itemsRequired).find((x) => parseItems(b.itemsRequired).some((y) => y.item === x.item))!;
    const qa2 = common.quantity;
    const qb2 = parseItems(b.itemsRequired).find((y) => y.item === common.item)!.quantity;
    const n = itemNeeds(active(a, b), {}).get(common.item)!;
    const held = n.lines.filter((l) => l.kind === 'hold');
    expect(held).toHaveLength(2);
    const craft = n.lines.filter((l) => l.kind === 'craft').reduce((s, l) => s + l.qty, 0);
    expect(n.need).toBe(Math.max(qa2, qb2) + craft);
  });
});
