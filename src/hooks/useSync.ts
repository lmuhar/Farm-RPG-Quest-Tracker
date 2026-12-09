import { useEffect, useRef, useState, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useStore } from '../store';
import type { AppState } from '../types';
import { mergeStates, same, type Json } from '../syncMerge';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

function pick(s: ReturnType<typeof useStore.getState>): AppState {
  return {
    questStatuses: s.questStatuses,
    inventory: s.inventory,
    player: s.player,
    cropTimes: s.cropTimes,
    plotCount: s.plotCount,
    inventoryMax: s.inventoryMax,
    craftingRecipes: s.craftingRecipes,
    growQueue: s.growQueue,
    questNotes: s.questNotes,
    pinnedQuestline: s.pinnedQuestline,
    towerLevel: s.towerLevel,
    trackedQuestline: s.trackedQuestline,
    mastered: s.mastered,
    grandMastered: s.grandMastered,
    megaMastered: s.megaMastered,
    craftworksSlots: s.craftworksSlots,
    inventoryGoal: s.inventoryGoal,
    dailyGain: s.dailyGain,
    dailyResetTime: s.dailyResetTime,
    masteryLevels: s.masteryLevels,
    masteryProgress: s.masteryProgress,
    borgenShops: s.borgenShops,
  };
}

function snapshotState(): AppState {
  return pick(useStore.getState());
}

// What an account with no saved row is taken to hold: the app's defaults. It is
// the base when edits made before the row existed are merged onto a row another
// device created meanwhile.
function defaultState(): AppState {
  return pick(useStore.getInitialState());
}

export function useSync() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  // True once the initial session check (and, for a signed-in user, the initial
  // Supabase data load) has finished — the only signal App.tsx should gate on.
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef<User | null>(null);
  const initializedRef = useRef(false);
  const initUserPromiseRef = useRef<Promise<void> | null>(null);
  // The saved row as this tab last read or wrote it: its content and timestamp.
  // Saves only go through if the row still has that timestamp.
  const baseRef = useRef<{ state: Json; updatedAt: string } | null>(null);
  const savingRef = useRef<Promise<void> | null>(null);
  // True once a read of this user's row has succeeded (a row found, or genuinely
  // none). Nothing is written to the cloud before that, so a failed or slow read
  // can never lead to the local state overwriting saved data.
  const loadedRef = useRef(false);
  // The store as it was when loading for this user began: the base for edits made
  // before the first successful read, so they can be merged onto the saved row.
  const localBaseRef = useRef<Json | null>(null);
  // The read under way, so overlapping loads (pullNow, tab switch, retry) share it.
  const loadingRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  // Bumped whenever the signed-in user changes or signs out, so a read that
  // started before that can never be applied afterwards (even for the same user).
  const genRef = useRef(0);
  // Whose data the in-memory store holds. Another user signing in on this page
  // (with or without a sign-out in between) must start from an empty store, or
  // the previous user's data would merge into theirs and be saved to their row.
  const storeOwnerRef = useRef<string | null>(null);

  const saveToCloud = useCallback(async (userId: string, state: AppState) => {
    setSyncStatus('syncing');
    const gen = genRef.current;
    let next = state as unknown as Json;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const updated_at = new Date().toISOString();
        const base = baseRef.current;
        if (!base) {
          // No row was seen when this tab read, so create it. Insert, not upsert: if another
          // device or the extension created the row since, an upsert would overwrite it.
          const { error } = await supabase.from('user_data').insert({ user_id: userId, state: next, updated_at });
          if (error && error.code === '23505') {
            // The row exists now: merge what this tab changed onto it and save that
            const { data: row, error: readError } = await supabase
              .from('user_data').select('state, updated_at').eq('user_id', userId).single();
            if (readError || !row) throw new Error(readError?.message ?? 'Could not re-read saved data');
            if (genRef.current !== gen) return;
            const remote = (row.state ?? {}) as Json;
            // (A row with no state counts as empty: keep everything local.)
            // Like the first read, the saved row wins over what was in memory before sign-in; edits since then win
            next = !row.state ? next : mergeStates(localBaseRef.current ?? (defaultState() as unknown as Json), next, remote);
            baseRef.current = { state: remote, updatedAt: row.updated_at as string };
            useStore.getState().importState(next as unknown as AppState);
            continue;
          }
          if (error) throw new Error(error.message);
        } else {
          const { data, error } = await supabase
            .from('user_data')
            .update({ state: next, updated_at })
            .eq('user_id', userId)
            .eq('updated_at', base.updatedAt)
            .select('user_id');
          if (error) throw new Error(error.message);
          if (!data?.length) {
            // Saved elsewhere since we read it: merge their changes in and retry
            const { data: row, error: readError } = await supabase
              .from('user_data').select('state, updated_at').eq('user_id', userId).single();
            if (readError || !row) throw new Error(readError?.message ?? 'Could not re-read saved data');
            if (genRef.current !== gen) return; // signed out or switched user meanwhile: don't touch the new session
            const remote = row.state as Json;
            next = mergeStates(base.state, next, remote);
            baseRef.current = { state: remote, updatedAt: row.updated_at as string };
            useStore.getState().importState(next as unknown as AppState);
            continue;
          }
        }
        if (genRef.current !== gen) return;
        baseRef.current = { state: next, updatedAt: updated_at };
        setSyncStatus('synced');
        setLastSynced(new Date());
        return;
      }
      throw new Error('Saved data kept changing while saving');
    } catch (e) {
      console.error('[sync] save error:', (e as Error).message);
      if (genRef.current === gen) setSyncStatus('error');
    }
  }, []);

  const loadAndApply = useCallback((userId: string, migrateIfEmpty: boolean): Promise<void> => {
    if (loadingRef.current?.userId === userId) return loadingRef.current.promise;
    const gen = genRef.current;
    const promise: Promise<void> = (async () => {
      try {
        const { data, error } = await supabase
          .from('user_data')
          .select('state, updated_at')
          .eq('user_id', userId)
          .single();
        if (userRef.current?.id !== userId || genRef.current !== gen) return; // signed out or switched user while reading

        // Only PGRST116 means "no row". Any other error is a failed read, which
        // must not be mistaken for an empty account: write nothing, stay unloaded.
        if (error && error.code !== 'PGRST116') {
          console.error('[sync] load error:', error.message);
          setSyncStatus('error');
          return;
        }

        const wasLoaded = loadedRef.current;
        if (!error && data?.state) {
          const remote = data.state as Json;
          const local = snapshotState() as unknown as Json;
          const pre = localBaseRef.current;
          // Edits made before the first successful read go on top of the saved row
          const next = !wasLoaded && pre && !same(local, pre) ? mergeStates(pre, local, remote) : remote;
          useStore.getState().importState(next as unknown as AppState);
          // Only now is this user's row known and applied, so saving may begin. If the
          // merge or import above threw, saving stays off and the next read retries.
          baseRef.current = { state: remote, updatedAt: data.updated_at as string };
          loadedRef.current = true;
          setSyncStatus('synced');
          setLastSynced(new Date());
        } else {
          loadedRef.current = true;
          if (migrateIfEmpty || !wasLoaded) {
            // First sign-in with no existing cloud row yet: seed it from whatever is
            // currently in the in-memory store (this session only — never a browser
            // storage read). Only runs when Supabase has nothing for this user, so
            // it can't clobber real cloud data.
            const local = snapshotState();
            const hasData =
              Object.keys(local.questStatuses).length > 0 ||
              Object.keys(local.inventory).length > 0;
            if (hasData) {
              await saveToCloud(userId, local);
            }
          }
        }
      } catch (e) {
        console.error('[sync] load error:', (e as Error).message);
        if (userRef.current?.id === userId && genRef.current === gen) setSyncStatus('error');
      }
    })();
    loadingRef.current = { userId, promise };
    // Cleared after the entry is stored, so a throw before the first await can't leave it stuck
    void promise.then(() => { if (loadingRef.current?.promise === promise) loadingRef.current = null; });
    return promise;
  }, [saveToCloud]);

  const initUser = useCallback(async (signedInUser: User) => {
    // getSession() and onAuthStateChange's initial firing both call this on
    // load; the second caller must await the same in-flight load rather than
    // returning early, or initialLoadDone can flip true before the real
    // cloud data has finished applying.
    if (initializedRef.current && userRef.current?.id === signedInUser.id) {
      if (initUserPromiseRef.current) await initUserPromiseRef.current;
      return;
    }
    initializedRef.current = true;
    userRef.current = signedInUser;
    genRef.current++;
    loadingRef.current = null;
    baseRef.current = null; // never filter a save on another user's row
    loadedRef.current = false;
    // A different account than the one whose data is in memory: start from empty
    if (storeOwnerRef.current && storeOwnerRef.current !== signedInUser.id) useStore.getState().resetAll();
    storeOwnerRef.current = signedInUser.id;
    localBaseRef.current = snapshotState() as unknown as Json;
    setSyncStatus('idle'); // clears a 'syncing' left by a save that was cut off by the switch
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    setUser(signedInUser);
    const p = loadAndApply(signedInUser.id, true);
    initUserPromiseRef.current = p;
    await p;
  }, [loadAndApply]);

  // Auth state listener
  useEffect(() => {
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (session?.user) await initUser(session.user);
      })
      .catch((e) => console.error('[sync] session error:', (e as Error).message))
      .finally(() => {
        setAuthLoading(false);
        setInitialLoadDone(true);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        initUser(session.user);
      } else {
        setUser(null);
        userRef.current = null;
        baseRef.current = null;
        genRef.current++;
        loadedRef.current = false;
        localBaseRef.current = null;
        loadingRef.current = null;
        initializedRef.current = false;
        setSyncStatus('idle');
        setAuthLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, [initUser]);

  // Runs 2s after an edit (and after a reload was skipped because a save failed)
  const autoSave = useCallback(() => {
    saveTimerRef.current = null;
    const u = userRef.current;
    if (!u) return;
    if (!loadedRef.current) {
      // No successful read yet: never write. Join or retry the read; it merges these edits in.
      void loadAndApply(u.id, false);
      return;
    }
    const snap = snapshotState();
    // Nothing changed since the last read or save: don't write
    if (baseRef.current && same(snap, baseRef.current.state)) return;
    savingRef.current = saveToCloud(u.id, snap);
  }, [saveToCloud, loadAndApply]);

  // Debounced auto-save on every store change
  useEffect(() => {
    if (!user) return;
    const unsub = useStore.subscribe(() => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(autoSave, 2000);
    });
    return () => {
      unsub();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [user, autoSave]);

  // Reload from the cloud without losing local edits: an edit still waiting for
  // its 2s save goes out first (the save merges with whatever changed elsewhere),
  // and a save already under way finishes, or the reload could put the old
  // counts back in the app and the next save would write them out again.
  // Used by the tab-switch reload and the Pull latest button.
  const flushAndReload = useCallback(async (onlyIfVisible: boolean) => {
    const userId = userRef.current?.id;
    if (!userId) return;
    const gen = genRef.current;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      if (loadedRef.current) {
        const snap = snapshotState();
        if (!baseRef.current || !same(snap, baseRef.current.state)) savingRef.current = saveToCloud(userId, snap);
      }
    }
    if (savingRef.current) await savingRef.current;
    // Signed out or switched user while waiting: nothing to reload for
    if (userRef.current?.id !== userId || genRef.current !== gen) return;
    if (onlyIfVisible && document.visibilityState !== 'visible') return;
    // The save failed, or an edit was made while waiting for it: the app still has
    // changes the cloud doesn't, and reloading now would replace them. Try once
    // more to send them (the save merges with whatever changed elsewhere); if they
    // still aren't saved, keep them and skip the reload.
    const unsaved = () => loadedRef.current && !same(snapshotState(), baseRef.current ? baseRef.current.state : defaultState());
    if (unsaved()) {
      savingRef.current = saveToCloud(userId, snapshotState());
      await savingRef.current;
      if (userRef.current?.id !== userId || genRef.current !== gen) return;
      if (unsaved()) {
        // Keep the edit and try again later without waiting for another edit
        if (!saveTimerRef.current) saveTimerRef.current = setTimeout(autoSave, 2000);
        return;
      }
    }
    await loadAndApply(userId, false);
  }, [loadAndApply, saveToCloud, autoSave]);

  // Pull latest when switching back to this tab (handles switching devices)
  useEffect(() => {
    if (!user) return;
    const onVisible = () => { void flushAndReload(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user, flushAndReload]);

  const signIn = useCallback(
    () => supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    }),
    [],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setUser(null);
    userRef.current = null;
    baseRef.current = null;
    genRef.current++;
    loadedRef.current = false;
    localBaseRef.current = null;
    loadingRef.current = null;
    initializedRef.current = false;
    setSyncStatus('idle');
  }, []);

  const pullNow = useCallback(() => {
    void flushAndReload(false);
  }, [flushAndReload]);

  return { user, authLoading, initialLoadDone, syncStatus, lastSynced, signIn, signOut, pullNow };
}
