// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../store';
import { useSync } from './useSync';

// A fake Supabase backed by one in-memory row. The real module throws on import
// without VITE_SUPABASE_URL, so it is always mocked.
const h = vi.hoisted(() => {
  const m = {
    row: null as null | { state: Record<string, unknown> | null; updated_at: string },
    // The user who owns `row`; filters on any other user_id find nothing.
    rowOwner: 'u1',
    sessionError: null as null | string,
    selectFilters: [] as Record<string, unknown>[],
    session: null as null | { user: { id: string } },
    failNext: null as null | { op: 'select' | 'update' | 'insert'; message: string },
    beforeUpdate: null as null | (() => void),
    deferSelect: null as null | Promise<void>,
    deferUpdate: null as null | Promise<void>,
    authCb: null as null | ((event: string, session: { user: { id: string } } | null) => void),
    log: [] as string[],
    updatePayloads: [] as { state: Record<string, unknown>; updated_at: string }[],
    updateFilters: [] as Record<string, unknown>[],
    insertPayloads: [] as { user_id: string; state: Record<string, unknown>; updated_at: string }[],
    unsubscribe: vi.fn(),
    from: vi.fn(),
    signInWithOAuth: vi.fn(),
    signOut: vi.fn(),
    take(op: 'select' | 'update' | 'insert'): string | null {
      if (m.failNext?.op !== op) return null;
      const message = m.failNext.message;
      m.failNext = null;
      return message;
    },
  };
  return m;
});

vi.mock('../lib/supabase', () => {
  const insert = async (payload: { user_id: string; state: Record<string, unknown>; updated_at: string }) => {
    h.log.push('insert');
    h.insertPayloads.push(payload);
    const fail = h.take('insert');
    if (fail) return { error: { message: fail } };
    if (h.row && h.rowOwner === payload.user_id) return { error: { code: '23505', message: 'duplicate key value' } };
    h.row = { state: structuredClone(payload.state), updated_at: payload.updated_at };
    h.rowOwner = payload.user_id;
    return { error: null };
  };
  const update = (payload: { state: Record<string, unknown>; updated_at: string }) => {
    const filters: Record<string, unknown> = {};
    h.updatePayloads.push(payload);
    h.updateFilters.push(filters);
    const q = {
      eq(col: string, val: unknown) {
        filters[col] = val;
        return q;
      },
      async select() {
        h.log.push('update');
        await h.deferUpdate;
        h.beforeUpdate?.();
        const fail = h.take('update');
        if (fail) return { data: null, error: { message: fail } };
        if (h.row && filters.user_id === h.rowOwner && h.row.updated_at === filters.updated_at) {
          h.row = { state: structuredClone(payload.state), updated_at: payload.updated_at };
          return { data: [{ user_id: h.rowOwner }], error: null };
        }
        return { data: [], error: null };
      },
    };
    return q;
  };
  const select = () => ({
    eq: (col: string, val: unknown) => ({
      async single() {
        h.selectFilters.push({ [col]: val });
        h.log.push('select');
        // The server answers with the row as it was when the request was made, even if
        // the response is delayed (so a slow read can be stale by the time it lands).
        const rowAtCall = h.row ? structuredClone(h.row) : null;
        await h.deferSelect;
        const fail = h.take('select');
        if (fail) return { data: null, error: { code: 'X', message: fail } };
        if (!rowAtCall || (col === 'user_id' && val !== h.rowOwner)) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
        return { data: rowAtCall, error: null };
      },
    }),
  });
  h.from.mockImplementation(() => ({ insert, update, select }));
  return {
    supabase: {
      from: h.from,
      auth: {
        getSession: async () => {
          if (h.sessionError) throw new Error(h.sessionError);
          return { data: { session: h.session } };
        },
        onAuthStateChange: (cb: typeof h.authCb) => {
          h.authCb = cb;
          return { data: { subscription: { unsubscribe: h.unsubscribe } } };
        },
        signInWithOAuth: h.signInWithOAuth,
        signOut: h.signOut,
      },
    },
  };
});

const U1 = { id: 'u1' };
const T0 = 'T0-initial-row';
const NOW = new Date('2030-01-01T00:00:00.000Z');

const full = () =>
  Object.fromEntries(Object.entries(useStore.getState()).filter(([, v]) => typeof v !== 'function')) as Record<string, unknown>;
const seedRow = (overrides: Record<string, unknown> = {}, updated_at = T0) => {
  h.row = { state: { ...full(), ...overrides }, updated_at };
};
const inv = () => useStore.getState().inventory;
const count = (op: string) => h.log.filter((l) => l === op).length;

let root: Root | null = null;
let current: ReturnType<typeof useSync> | null = null;
const hook = () => {
  if (!current) throw new Error('hook not mounted');
  return current;
};
function Probe() {
  const r = useSync();
  useEffect(() => {
    current = r;
  });
  return null;
}

const fireAuth = (event: string, session: { user: { id: string } } | null) => {
  if (!h.authCb) throw new Error('onAuthStateChange callback was never registered');
  const cb = h.authCb;
  return act(async () => cb(event, session));
};
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => {});
};
const mount = async () => {
  root = createRoot(document.createElement('div'));
  const r = root;
  await act(async () => {
    r.render(createElement(Probe));
  });
  await settle();
};
const unmount = async () => {
  if (!root) return;
  const r = root;
  root = null;
  await act(async () => r.unmount());
};
const edit = (fn: () => void) => act(async () => fn());
const tick = async (ms: number) => {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await settle();
};
const clearCalls = () => {
  h.log.length = 0;
  h.updatePayloads.length = 0;
  h.updateFilters.length = 0;
  h.insertPayloads.length = 0;
  h.selectFilters.length = 0;
  h.from.mockClear();
};
const setVisibility = (v: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
const fireVisibility = async () => {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await settle();
};
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((r) => {
    release = r;
  });
  return { promise, release };
};
// Signed in with an existing, in-sync row, and the post-load calls cleared.
const mountSignedIn = async () => {
  h.session = { user: U1 };
  seedRow();
  await mount();
  clearCalls();
};

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

beforeEach(() => {
  useStore.getState().resetAll();
  h.row = null;
  h.session = null;
  h.failNext = null;
  h.rowOwner = 'u1';
  h.sessionError = null;
  h.beforeUpdate = null;
  h.selectFilters.length = 0;
  h.deferSelect = null;
  h.deferUpdate = null;
  h.authCb = null;
  h.unsubscribe.mockClear();
  h.signInWithOAuth.mockReset();
  h.signOut.mockReset();
  clearCalls();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(NOW);
  setVisibility('visible');
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await unmount();
  useStore.getState().resetAll();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
  errorSpy.mockRestore();
  current = null;
});

describe('useSync initial load', () => {
  it('with no session: finishes loading signed out and never touches the database', async () => {
    await mount();
    expect(hook().initialLoadDone).toBe(true);
    expect(hook().authLoading).toBe(false);
    expect(hook().user).toBeNull();
    expect(hook().syncStatus).toBe('idle');
    expect(h.from).not.toHaveBeenCalled();
  });

  it('with a session and a saved row: applies the row to the store and reports synced', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 }, towerLevel: 7 });
    await mount();
    expect(inv()).toEqual({ Wood: 5 });
    expect(useStore.getState().towerLevel).toBe(7);
    expect(hook().syncStatus).toBe('synced');
    expect(hook().lastSynced?.getTime()).toBe(NOW.getTime());
    expect(hook().user?.id).toBe('u1');
    expect(hook().initialLoadDone).toBe(true);
    expect(count('insert')).toBe(0);
  });

  it('keeps initialLoadDone false until the cloud read has resolved', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    expect(hook().initialLoadDone).toBe(false);
    expect(hook().authLoading).toBe(true);
    expect(inv()).toEqual({});
    d.release();
    await settle();
    expect(hook().initialLoadDone).toBe(true);
    expect(inv()).toEqual({ Wood: 5 });
  });

  it('does not load twice when onAuthStateChange reports the same user mid-load', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    await fireAuth('SIGNED_IN', { user: U1 });
    d.release();
    await settle();
    expect(count('select')).toBe(1);
    expect(hook().initialLoadDone).toBe(true);
  });

  it('with no row and an empty local store: writes nothing and stays idle', async () => {
    h.session = { user: U1 };
    await mount();
    expect(count('insert')).toBe(0);
    expect(count('update')).toBe(0);
    expect(hook().syncStatus).toBe('idle');
    expect(h.row).toBeNull();
  });

  it('with no row but local data: uploads the local snapshot once, then reports synced', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    await mount();
    expect(h.insertPayloads).toHaveLength(1);
    expect(h.insertPayloads[0].user_id).toBe('u1');
    expect(h.insertPayloads[0].state.inventory).toEqual({ Egg: 2 });
    expect(h.insertPayloads[0].updated_at).toBe(NOW.toISOString());
    expect(h.row?.state?.inventory).toEqual({ Egg: 2 });
    expect(hook().syncStatus).toBe('synced');
    expect(hook().lastSynced?.getTime()).toBe(NOW.getTime());
  });

  it('on a load error with an empty store: shows an error, writes nothing and still finishes loading', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    expect(count('insert')).toBe(0);
    expect(count('update')).toBe(0);
    expect(h.row?.state?.inventory).toEqual({ Wood: 5 });
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] load error:', 'network down');
    expect(hook().initialLoadDone).toBe(true);
  });

  it('a transient load error with local data never writes and keeps the local data on screen', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    expect(count('insert')).toBe(0);
    expect(count('update')).toBe(0);
    expect(h.row?.state?.inventory).toEqual({ Wood: 5 });
    expect(inv()).toEqual({ Egg: 2 });
    expect(hook().syncStatus).toBe('error');
    expect(hook().initialLoadDone).toBe(true);
  });

  it('a non-"no rows" load error with no row at all still does not seed the cloud', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    expect(count('insert')).toBe(0);
    expect(h.row).toBeNull();
    expect(hook().syncStatus).toBe('error');
  });

  it('an edit made during a slow initial load is merged onto the saved row, then saved as an update', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Egg', 2));
    await tick(2000);
    expect(count('insert')).toBe(0);
    expect(count('update')).toBe(0);
    expect(count('select')).toBe(1);
    d.release();
    await settle();
    expect(inv()).toEqual({ Wood: 5, Egg: 2 });
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(count('insert')).toBe(0);
    expect(h.updateFilters[0]).toEqual({ user_id: 'u1', updated_at: T0 });
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Egg: 2 });
  });

  it('recovers via pullNow after a failed first read: cloud wins over pre-sign-in data, then saves normally', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await act(async () => hook().pullNow());
    await settle();
    expect(inv()).toEqual({ Wood: 5 });
    expect(hook().syncStatus).toBe('synced');
    await tick(5000);
    expect(count('update')).toBe(0);
    expect(count('insert')).toBe(0);
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(h.updateFilters[0]).toEqual({ user_id: 'u1', updated_at: T0 });
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Apple: 1 });
  });

  it('keeps edits made during a failed load and merges them in when pullNow recovers', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    h.failNext = { op: 'select', message: 'still down' };
    await tick(2000);
    expect(count('select')).toBe(2);
    expect(count('update') + count('insert')).toBe(0);
    expect(hook().syncStatus).toBe('error');
    await act(async () => hook().pullNow());
    await settle();
    expect(inv()).toEqual({ Wood: 5, Apple: 1 });
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Apple: 1 });
  });

  it('the next edit retries the failed read by itself, then saves the merged result', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await tick(2000);
    expect(count('select')).toBe(2);
    expect(count('update') + count('insert')).toBe(0);
    expect(inv()).toEqual({ Wood: 5, Apple: 1 });
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Apple: 1 });
  });

  it('recovers via a tab switch after a failed first read: applies the row and writes nothing', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await fireVisibility();
    expect(inv()).toEqual({ Wood: 5 });
    expect(hook().syncStatus).toBe('synced');
    await tick(5000);
    expect(count('update') + count('insert')).toBe(0);
  });

  it('after a failed read that turns out to have no row, a later pullNow seeds the cloud', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    expect(count('insert')).toBe(0);
    await act(async () => hook().pullNow());
    await settle();
    expect(count('insert')).toBe(1);
    expect(h.insertPayloads[0].user_id).toBe('u1');
    expect(h.insertPayloads[0].state.inventory).toEqual({ Egg: 2 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('skips the hidden-tab flush before the first successful read', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    setVisibility('hidden');
    await fireVisibility();
    expect(count('update') + count('insert')).toBe(0);
    expect(count('select')).toBe(1);
  });

  it('signing out during a slow load: the late read writes nothing (no row)', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    await fireAuth('SIGNED_OUT', null);
    d.release();
    await settle();
    expect(count('insert') + count('update')).toBe(0);
    expect(h.row).toBeNull();
  });

  it('signing out during a slow load: the late read is not applied (row exists)', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    await fireAuth('SIGNED_OUT', null);
    d.release();
    await settle();
    expect(inv()).toEqual({ Egg: 2 });
    expect(count('insert') + count('update')).toBe(0);
  });

  it('pullNow during a slow initial load shares the read', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    await act(async () => hook().pullNow());
    d.release();
    await settle();
    expect(count('select')).toBe(1);
    expect(inv()).toEqual({ Wood: 5 });
  });

  it('a rejected getSession finishes loading signed out and logs a session error', async () => {
    h.sessionError = 'boom';
    await mount();
    expect(hook().initialLoadDone).toBe(true);
    expect(hook().authLoading).toBe(false);
    expect(hook().user).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith('[sync] session error:', 'boom');
    expect(h.from).not.toHaveBeenCalled();
  });

  it('treats a row whose state is null as missing (empty store: no write)', async () => {
    h.session = { user: U1 };
    h.row = { state: null, updated_at: T0 };
    await mount();
    expect(count('insert')).toBe(0);
    expect(hook().syncStatus).toBe('idle');
  });

  it('treats a row whose state is null as missing (local data: uploads it)', async () => {
    h.session = { user: U1 };
    useStore.getState().setInventoryItem('Egg', 2);
    h.row = { state: null, updated_at: T0 };
    await mount();
    expect(count('insert')).toBe(1);
    expect(h.row?.state?.inventory).toEqual({ Egg: 2 });
  });
});

describe('useSync saving', () => {
  it('debounces: coalesces rapid edits into one update with the final values', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await tick(500);
    await edit(() => useStore.getState().setInventoryItem('Apple', 2));
    await tick(500);
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(1999);
    expect(count('update')).toBe(0);
    await tick(1);
    expect(count('update')).toBe(1);
    expect(h.updatePayloads[0].state.inventory).toEqual({ Apple: 3 });
    expect(h.updateFilters[0]).toEqual({ user_id: 'u1', updated_at: T0 });
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
    expect(count('insert')).toBe(0);
  });

  it('shows syncing while the write is pending, then synced, and chains the next save on the new timestamp', async () => {
    await mountSignedIn();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await tick(2000);
    expect(hook().syncStatus).toBe('syncing');
    d.release();
    await settle();
    expect(hook().syncStatus).toBe('synced');
    // the 2s debounce ran on the fake clock, so the save happened at NOW + 2000
    expect(hook().lastSynced?.getTime()).toBe(NOW.getTime() + 2000);

    const written = h.updatePayloads[0].updated_at;
    h.deferUpdate = null;
    await edit(() => useStore.getState().setInventoryItem('Apple', 2));
    await tick(2000);
    expect(h.updateFilters[1].updated_at).toBe(written);
    expect(count('update')).toBe(2);
  });

  it('does not write when the edit was undone before the timer fired', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await edit(() => useStore.getState().setInventoryItem('Apple', 0));
    expect(inv()).toEqual({});
    await tick(5000);
    expect(count('update')).toBe(0);
    expect(count('insert')).toBe(0);
  });

  it('on a conflict: re-reads, merges base/local/remote, retries and keeps both sides', async () => {
    await mountSignedIn();
    const remoteState = { ...full(), inventory: { Remote: 9 } };
    h.beforeUpdate = () => {
      h.beforeUpdate = null;
      h.row = { state: remoteState, updated_at: 'remote-1' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(count('update')).toBe(2);
    expect(count('select')).toBe(1);
    expect(h.updateFilters[1].updated_at).toBe('remote-1');
    expect(h.row?.state?.inventory).toEqual({ Remote: 9, Apple: 3 });
    expect(inv()).toEqual({ Remote: 9, Apple: 3 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('gives up with an error after three conflicts in a row', async () => {
    await mountSignedIn();
    let n = 0;
    h.beforeUpdate = () => {
      h.row = { state: { ...full(), inventory: { Remote: ++n } }, updated_at: `remote-${n}` };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(count('update')).toBe(3);
    expect(count('select')).toBe(3);
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] save error:', 'Saved data kept changing while saving');
  });

  it('reports an error when the re-read after a conflict fails', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.beforeUpdate = null;
      h.row = { state: { ...full() }, updated_at: 'remote-1' };
      h.failNext = { op: 'select', message: 'read failed' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] save error:', 'read failed');
  });

  it('reports an error when the row disappears during a conflict', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.row = null;
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] save error:', 'no rows');
  });

  it('reports an error when the update itself fails, and leaves the row untouched', async () => {
    await mountSignedIn();
    h.failNext = { op: 'update', message: 'boom' };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] save error:', 'boom');
    expect(h.row?.updated_at).toBe(T0);
  });

  it('reports an error when the first-time insert fails', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    h.failNext = { op: 'insert', message: 'denied' };
    await mount();
    expect(hook().syncStatus).toBe('error');
    expect(errorSpy).toHaveBeenCalledWith('[sync] save error:', 'denied');
    expect(h.row).toBeNull();
  });

  it('does not write again after a conflict merge re-imports state', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.beforeUpdate = null;
      h.row = { state: { ...full(), inventory: { Remote: 9 } }, updated_at: 'remote-1' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(count('update')).toBe(2);
    await tick(2000);
    expect(count('update')).toBe(2);
    expect(count('insert')).toBe(0);
  });

  it('never saves while signed out', async () => {
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(10000);
    expect(h.from).not.toHaveBeenCalled();
  });
});

describe('useSync tab visibility', () => {
  it('when visible with nothing pending: reloads once and applies a changed row', async () => {
    await mountSignedIn();
    h.row = { state: { ...full(), inventory: { Pulled: 4 } }, updated_at: 'remote-1' };
    await fireVisibility();
    expect(count('select')).toBe(1);
    expect(count('update')).toBe(0);
    expect(inv()).toEqual({ Pulled: 4 });
  });

  it('with a pending edit: saves first, then reloads, and the timer does not write again', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await fireVisibility();
    expect(h.log).toEqual(['update', 'select']);
    expect(inv()).toEqual({ Apple: 3 });
    await tick(5000);
    expect(count('update')).toBe(1);
  });

  it('when hidden: flushes the pending edit but does not reload', async () => {
    await mountSignedIn();
    setVisibility('hidden');
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await fireVisibility();
    expect(count('update')).toBe(1);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
    expect(count('select')).toBe(0);
    await tick(5000);
    expect(count('update')).toBe(1);
  });
});

describe('useSync auth actions and cleanup', () => {
  it('pullNow does nothing when signed out', async () => {
    await mount();
    await act(async () => hook().pullNow());
    await settle();
    expect(h.from).not.toHaveBeenCalled();
  });

  it('pullNow reloads once when signed in, filtering on the signed-in user', async () => {
    await mountSignedIn();
    h.row = { state: { ...full(), inventory: { Pulled: 1 } }, updated_at: 'remote-1' };
    await act(async () => hook().pullNow());
    await settle();
    expect(count('select')).toBe(1);
    expect(h.selectFilters).toEqual([{ user_id: 'u1' }]);
    expect(inv()).toEqual({ Pulled: 1 });
  });

  it('pullNow right after an edit saves it first, then reloads, and keeps the edit', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['update', 'select']);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
    expect(inv()).toEqual({ Apple: 3 });
    await tick(5000);
    expect(count('update')).toBe(1);
    expect(count('insert')).toBe(0);
  });

  it('pullNow right after an edit merges with a change made on another device', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.beforeUpdate = null;
      h.row = { state: { ...full(), inventory: { Remote: 9 } }, updated_at: 'remote-1' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(count('update')).toBe(2);
    expect(h.log[h.log.length - 1]).toBe('select');
    expect(h.row?.state?.inventory).toEqual({ Remote: 9, Apple: 3 });
    expect(inv()).toEqual({ Remote: 9, Apple: 3 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('pullNow while a save is in flight waits for it before reading', async () => {
    await mountSignedIn();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['update']);
    d.release();
    await settle();
    expect(h.log).toEqual(['update', 'select']);
    expect(inv()).toEqual({ Apple: 3 });
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
  });

  it('pullNow with a pending edit before the first successful read does not write, it only retries the read', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.failNext = { op: 'select', message: 'network down' };
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await act(async () => hook().pullNow());
    await settle();
    expect(count('update') + count('insert')).toBe(0);
    expect(count('select')).toBe(2);
    expect(inv()).toEqual({ Wood: 5, Apple: 1 });
  });

  it('signing out while pullNow waits for an in-flight save does not read for the old user', async () => {
    await mountSignedIn();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    await act(async () => hook().pullNow());
    await fireAuth('SIGNED_OUT', null);
    d.release();
    await settle();
    expect(count('update')).toBe(1);
    expect(count('select')).toBe(0);
  });

  it('pullNow keeps the edit and skips the reload when the flush save and its retry both fail', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.failNext = { op: 'update', message: 'boom' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['update', 'update']);
    expect(inv()).toEqual({ Apple: 3 });
    expect(h.row?.state?.inventory).toEqual({});
    expect(hook().syncStatus).toBe('error');
  });

  it('pullNow retries a failed flush once, and reloads after the retry succeeds', async () => {
    await mountSignedIn();
    h.failNext = { op: 'update', message: 'boom' };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['update', 'update', 'select']);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
    expect(inv()).toEqual({ Apple: 3 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('an edit made while pullNow waits for an in-flight save is sent before the reload', async () => {
    await mountSignedIn();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    await act(async () => hook().pullNow());
    await edit(() => useStore.getState().setInventoryItem('Bean', 1));
    d.release();
    await settle();
    expect(h.log).toEqual(['update', 'update', 'select']);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3, Bean: 1 });
    expect(inv()).toEqual({ Apple: 3, Bean: 1 });
    await tick(5000);
    expect(count('update')).toBe(2);
  });

  it('a tab switch with a failing save keeps the edit and does not reload', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.failNext = { op: 'update', message: 'boom' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await fireVisibility();
    expect(h.log).toEqual(['update', 'update']);
    expect(inv()).toEqual({ Apple: 3 });
    expect(hook().syncStatus).toBe('error');
  });

  it('signing out while the retry save is in flight does not read afterwards', async () => {
    await mountSignedIn();
    const d = deferred();
    h.beforeUpdate = () => {
      h.beforeUpdate = null;
      h.failNext = { op: 'update', message: 'boom' };
      h.deferUpdate = d.promise; // the retry waits here
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['update', 'update']);
    await fireAuth('SIGNED_OUT', null);
    d.release();
    await settle();
    expect(count('select')).toBe(0);
  });

  it('no row at load, then another device creates one: the first save merges onto it instead of overwriting it', async () => {
    h.session = { user: U1 };
    await mount();
    expect(h.row).toBeNull();
    // Another device (or the extension) creates the row after this tab's read
    h.row = { state: { ...full(), inventory: { Wood: 5 }, masteryLevels: { Fishing: 3 } }, updated_at: 'T-other' };
    h.rowOwner = 'u1';
    clearCalls();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    expect(h.log).toEqual(['insert', 'select', 'update']);
    expect(h.updateFilters[0]).toEqual({ user_id: 'u1', updated_at: 'T-other' });
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Apple: 3 });
    expect(h.row?.state?.masteryLevels).toEqual({ Fishing: 3 });
    expect(inv()).toEqual({ Wood: 5, Apple: 3 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('seeding an empty account does not overwrite a row another device created between the read and the insert (the saved row wins over pre-sign-in data)', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    h.row = { state: { ...full(), inventory: { Wood: 5 } }, updated_at: 'T-other' };
    h.rowOwner = 'u1';
    h.deferSelect = null;
    d.release();
    await settle();
    expect(h.row?.state?.inventory).toEqual({ Wood: 5 });
    expect(inv()).toEqual({ Wood: 5 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('no row at load and the first save fails: Pull latest keeps the edit even if another device created a row meanwhile', async () => {
    h.session = { user: U1 };
    await mount();
    clearCalls();
    h.failNext = { op: 'insert', message: 'boom' };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await tick(2000);
    h.row = { state: { ...full(), inventory: { Wood: 5 } }, updated_at: 'T-other' };
    h.rowOwner = 'u1';
    clearCalls();
    await act(async () => hook().pullNow());
    await settle();
    // The retry merges onto the other device's row, then the reload brings nothing back that overwrites it
    expect(h.row?.state?.inventory).toEqual({ Wood: 5, Apple: 3 });
    expect(inv()).toEqual({ Wood: 5, Apple: 3 });
  });

  it('after a skipped reload, the save is retried on its own with no further edit', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.failNext = { op: 'update', message: 'boom' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(count('select')).toBe(0);
    expect(hook().syncStatus).toBe('error');

    h.beforeUpdate = null;
    h.failNext = null;
    clearCalls();
    await tick(2000);
    expect(h.log).toEqual(['update']);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('a retry that keeps failing does not loop', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.failNext = { op: 'update', message: 'boom' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    clearCalls();
    await tick(2000);
    await tick(10000);
    expect(count('update')).toBe(1);
    expect(inv()).toEqual({ Apple: 3 });
  });

  it('after a skipped reload, the next edit saves everything and a later pullNow reloads normally', async () => {
    await mountSignedIn();
    h.beforeUpdate = () => {
      h.failNext = { op: 'update', message: 'boom' };
    };
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().pullNow());
    await settle();
    expect(count('select')).toBe(0);

    h.beforeUpdate = null;
    h.failNext = null;
    clearCalls();
    await edit(() => useStore.getState().setInventoryItem('Bean', 1));
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(h.row?.state?.inventory).toEqual({ Apple: 3, Bean: 1 });
    expect(hook().syncStatus).toBe('synced');

    clearCalls();
    await act(async () => hook().pullNow());
    await settle();
    expect(h.log).toEqual(['select']);
    expect(inv()).toEqual({ Apple: 3, Bean: 1 });
  });

  it('signIn starts Google OAuth redirecting back to this origin', async () => {
    await mount();
    await act(async () => {
      await hook().signIn();
    });
    expect(h.signInWithOAuth).toHaveBeenCalledTimes(1);
    expect(h.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
  });

  it('signOut clears the user, drops a pending edit, and stops saving later changes', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await act(async () => hook().signOut());
    await settle();
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(hook().user).toBeNull();
    expect(hook().syncStatus).toBe('idle');
    await tick(2000);
    await edit(() => useStore.getState().setInventoryItem('Apple', 4));
    await tick(10000);
    expect(h.from).not.toHaveBeenCalled();
    expect(h.row?.updated_at).toBe(T0);
  });

  it('an auth change to no session cleans up like signOut, and signing back in reloads', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await fireAuth('SIGNED_OUT', null);
    await settle();
    expect(hook().user).toBeNull();
    expect(hook().syncStatus).toBe('idle');
    await tick(10000);
    expect(h.from).not.toHaveBeenCalled();

    h.row = { state: { ...full(), inventory: { Again: 1 } }, updated_at: 'remote-1' };
    await fireAuth('SIGNED_IN', { user: U1 });
    await settle();
    expect(count('select')).toBe(1);
    expect(hook().user?.id).toBe('u1');
    expect(inv()).toEqual({ Again: 1 });
  });

  it('on unmount: unsubscribes once, drops the pending save, and ignores tab switches', async () => {
    await mountSignedIn();
    await edit(() => useStore.getState().setInventoryItem('Apple', 3));
    await unmount();
    expect(h.unsubscribe).toHaveBeenCalledTimes(1);
    await tick(10000);
    expect(h.from).not.toHaveBeenCalled();
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    expect(h.from).not.toHaveBeenCalled();
  });

  it('a synchronous throw from the client during load is reported, and a later pullNow retries', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    h.from.mockImplementationOnce(() => {
      throw new Error('client broke');
    });
    await mount();
    expect(errorSpy).toHaveBeenCalledWith('[sync] load error:', 'client broke');
    expect(hook().syncStatus).toBe('error');
    expect(hook().initialLoadDone).toBe(true);
    expect(count('insert') + count('update')).toBe(0);
    expect(count('select')).toBe(0);

    await act(async () => hook().pullNow());
    await settle();
    expect(count('select')).toBe(1);
    expect(inv()).toEqual({ Wood: 5 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('if applying the loaded row throws, saving stays off until a later read succeeds', async () => {
    useStore.getState().setInventoryItem('Egg', 2);
    h.session = { user: U1 };
    seedRow({ inventory: { Wood: 5 } });
    let failImport = true;
    const realGetState = useStore.getState;
    const spy = vi.spyOn(useStore, 'getState').mockImplementation(() => {
      const st = realGetState();
      return failImport
        ? {
            ...st,
            importState: () => {
              throw new Error('import broke');
            },
          }
        : st;
    });
    try {
      await mount();
      expect(hook().syncStatus).toBe('error');
      expect(errorSpy).toHaveBeenCalledWith('[sync] load error:', 'import broke');
      await edit(() => useStore.getState().setInventoryItem('Apple', 1));
      await tick(5000);
      expect(count('update') + count('insert')).toBe(0);
      expect(h.row?.state?.inventory).toEqual({ Wood: 5 });
      expect(count('select')).toBeGreaterThan(1);

      failImport = false;
      spy.mockRestore();
      await act(async () => hook().pullNow());
      await settle();
    } finally {
      spy.mockRestore();
    }
    expect(inv()).toEqual({ Wood: 5, Apple: 1 });
    expect(hook().syncStatus).toBe('synced');
  });

  it('a read started before a sign-out cannot be applied after signing back in as the same user', async () => {
    h.session = { user: U1 };
    seedRow({ inventory: { Old: 1 } }, 'T-old');
    const d = deferred();
    h.deferSelect = d.promise;
    await mount();
    // The first read was asked while the row was Old; meanwhile the row moved on.
    h.row = { state: { ...full(), inventory: { New: 1 } }, updated_at: 'T-new' };
    h.deferSelect = null;
    await fireAuth('SIGNED_OUT', null);
    await fireAuth('SIGNED_IN', { user: U1 });
    await settle();
    expect(inv()).toEqual({ New: 1 });
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));

    d.release();
    await settle();
    expect(inv()).toEqual({ New: 1, Apple: 1 });
    await tick(2000);
    expect(count('update')).toBe(1);
    expect(h.updateFilters[0]).toEqual({ user_id: 'u1', updated_at: 'T-new' });
    expect(h.row?.state?.inventory).toEqual({ New: 1, Apple: 1 });
  });

  it('switching users without a sign-out starts fresh: no write filtered on the old user, first save is an insert for the new one', async () => {
    await mountSignedIn();
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(count('insert') + count('update')).toBe(0);
    await edit(() => useStore.getState().setInventoryItem('Apple', 1));
    await tick(2000);
    expect(count('update')).toBe(0);
    expect(count('insert')).toBe(1);
    expect(h.insertPayloads[0].user_id).toBe('u2');
  });

  it('switching users without a sign-out does not seed the new user\'s empty account from the previous user\'s data', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow({ inventory: { Wood: 5 } });
    await mount();
    expect(inv()).toEqual({ Wood: 5 });
    clearCalls();
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(count('insert') + count('update')).toBe(0);
    expect(inv()).toEqual({});
    expect(hook().syncStatus).toBe('idle');
  });

  it('switching users without a sign-out shows only the new user\'s saved data, none of the previous user\'s', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow({ inventory: { Wood: 5 }, questStatuses: { Q1: 'active' } });
    await mount();
    const u2State = { ...full(), inventory: { Iron: 2 }, questStatuses: {} };
    h.row = { state: u2State, updated_at: 'T-u2' };
    h.rowOwner = 'u2';
    clearCalls();
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(inv()).toEqual({ Iron: 2 });
    expect(useStore.getState().questStatuses).toEqual({});
    await tick(2000);
    expect(count('update') + count('insert')).toBe(0);
    expect(h.row?.state?.inventory).toEqual({ Iron: 2 });
  });

  it('a different user signing in after a sign-out also starts from an empty store', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow({ inventory: { Wood: 5 } });
    await mount();
    await fireAuth('SIGNED_OUT', null);
    clearCalls();
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(count('insert') + count('update')).toBe(0);
    expect(inv()).toEqual({});
  });

  it('the same user signing out and back in keeps their data', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow({ inventory: { Wood: 5 } });
    await mount();
    await fireAuth('SIGNED_OUT', null);
    expect(inv()).toEqual({ Wood: 5 });
    await fireAuth('SIGNED_IN', { user: U1 });
    await settle();
    expect(inv()).toEqual({ Wood: 5 });
  });

  it('a first sign-in still seeds an empty account from data already in memory', async () => {
    h.session = null;
    await mount();
    await edit(() => useStore.getState().setInventoryItem('Apple', 2));
    clearCalls();
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(count('insert')).toBe(1);
    expect(h.insertPayloads[0].state.inventory).toEqual({ Apple: 2 });
  });

  it('a save cut off by a user switch does not leave the status on syncing when the new user has no row', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow();
    await mount();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Wood', 9));
    await tick(2000);
    expect(hook().syncStatus).toBe('syncing');
    h.deferUpdate = null;
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    d.release();
    await settle();
    expect(hook().syncStatus).toBe('idle');
    expect(inv()).toEqual({});
  });

  it('a save still in flight for the previous user cannot change the new user\'s data or status', async () => {
    h.session = { user: U1 };
    h.rowOwner = 'u1';
    seedRow();
    await mount();
    const d = deferred();
    h.deferUpdate = d.promise;
    await edit(() => useStore.getState().setInventoryItem('Wood', 9));
    await tick(2000);
    h.deferUpdate = null;
    h.row = { state: { ...full(), inventory: { Iron: 2 } }, updated_at: 'T-u2' };
    h.rowOwner = 'u2';
    await fireAuth('SIGNED_IN', { user: { id: 'u2' } });
    await settle();
    expect(inv()).toEqual({ Iron: 2 });
    d.release();
    await settle();
    expect(inv()).toEqual({ Iron: 2 });
    expect(hook().syncStatus).toBe('synced');
    expect(h.row?.state?.inventory).toEqual({ Iron: 2 });
  });
});
