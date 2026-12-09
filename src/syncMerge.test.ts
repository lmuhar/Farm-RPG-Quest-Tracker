import { describe, expect, it } from 'vitest';
import { mergeStates, same } from './syncMerge';

describe('same', () => {
  it('ignores object key order (Postgres jsonb reorders keys)', () => {
    expect(same({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true);
  });

  it('treats a missing key and an undefined value as equal', () => {
    expect(same({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });

  it('keeps array order significant', () => {
    expect(same([1, 2], [2, 1])).toBe(false);
  });

  it('tells null, undefined and empty values apart', () => {
    expect(same(null, undefined)).toBe(false);
    expect(same(undefined, undefined)).toBe(true);
    expect(same({}, [])).toBe(false);
    expect(same(0, '0')).toBe(false);
  });
});

describe('mergeStates', () => {
  it('keeps remote changes to keys this tab did not touch', () => {
    const base = { towerLevel: 1, plotCount: 36 };
    const local = { towerLevel: 1, plotCount: 36 };
    const remote = { towerLevel: 5, plotCount: 36 };
    expect(mergeStates(base, local, remote)).toEqual({ towerLevel: 5, plotCount: 36 });
  });

  it('lets this tab win for keys it changed since base', () => {
    const base = { towerLevel: 1 };
    expect(mergeStates(base, { towerLevel: 2 }, { towerLevel: 9 })).toEqual({ towerLevel: 2 });
  });

  it('merges objects entry by entry so inventory edits from both sides survive', () => {
    const base = { inventory: { Apple: 1, Pear: 1 } };
    const local = { inventory: { Apple: 5, Pear: 1 } };          // this tab changed Apple
    const remote = { inventory: { Apple: 1, Pear: 20, Fig: 3 } }; // extension changed Pear, added Fig
    expect(mergeStates(base, local, remote)).toEqual({ inventory: { Apple: 5, Pear: 20, Fig: 3 } });
  });

  it('does not mutate its inputs', () => {
    const base = { inventory: { A: 1 } };
    const local = { inventory: { A: 2 } };
    const remote = { inventory: { A: 1, B: 1 } };
    const snapshot = JSON.stringify([base, local, remote]);
    mergeStates(base, local, remote);
    expect(JSON.stringify([base, local, remote])).toBe(snapshot);
  });

  it('replaces arrays wholesale rather than merging them', () => {
    const base = { growQueue: [{ item: 'Corn', grows: 1 }] };
    const local = { growQueue: [{ item: 'Corn', grows: 3 }] };
    const remote = { growQueue: [{ item: 'Corn', grows: 1 }, { item: 'Rice', grows: 1 }] };
    expect(mergeStates(base, local, remote).growQueue).toEqual(local.growQueue);
  });

  it('takes this tab\'s value when the remote type differs (object vs scalar)', () => {
    expect(mergeStates({ x: { a: 1 } }, { x: { a: 2 } }, { x: 'oops' }).x).toEqual({ a: 2 });
  });

  it('treats a key that is new on both sides as a merge against an empty base', () => {
    const merged = mergeStates({}, { notes: { a: 'mine' } }, { notes: { b: 'theirs' } });
    expect(merged).toEqual({ notes: { a: 'mine', b: 'theirs' } });
  });

  it('carries over a key this tab added that the remote lacks', () => {
    expect(mergeStates({}, { mastered: 4 }, {})).toEqual({ mastered: 4 });
  });

  it('does not resurrect a key the remote removed and this tab left alone', () => {
    expect(mergeStates({ a: 1, b: 2 }, { a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
  });

  it('drops keys whose merged value is undefined', () => {
    const merged = mergeStates({ a: 1 }, { a: undefined }, { a: 1 });
    expect('a' in merged).toBe(false);
  });

  it('returns the remote state when nothing changed locally', () => {
    const remote = { a: 1, inventory: { X: 2 } };
    expect(mergeStates({ a: 0 }, { a: 0 }, remote)).toEqual(remote);
  });
});
