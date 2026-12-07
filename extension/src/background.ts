// Service worker: signs in to the tracker's Supabase with Google, reads your
// saved tracker data, and writes inventory counts, mastery and quest statuses
// back into it. Only the `inventory`, `masteryLevels`, `masteryProgress` and
// `questStatuses` keys are changed.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Change, InventorySource, Request, Status, UpdateInfo } from './messages';
import type { Quest, QuestStatus } from '../../src/types';
import questsData from '../../src/data/quests.json';
import { applyGameQuests, questChangeLabel } from '../../src/gameQuests';

const knownQuests = new Set((questsData as Pick<Quest, 'id'>[]).map((q) => q.id));

const storage = {
  getItem: async (key: string) => ((await chrome.storage.local.get(key)) as Record<string, string>)[key] ?? null,
  setItem: (key: string, value: string) => chrome.storage.local.set({ [key]: value }),
  removeItem: (key: string) => chrome.storage.local.remove(key),
};

const supabase: SupabaseClient = createClient(__SUPABASE_URL__, __SUPABASE_ANON_KEY__, {
  auth: { storage, flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

type SavedState = { questStatuses?: Record<string, QuestStatus>; inventory?: Record<string, number> } & Record<string, unknown>;

// Kept in chrome.storage.session so it survives the worker going to sleep
interface Meta { lastSync: number | null; lastRead: Status['lastRead']; lastChanges: Change[] }
async function getMeta(): Promise<Meta> {
  const { meta } = await chrome.storage.session.get('meta');
  return meta ?? { lastSync: null, lastRead: null, lastChanges: [] };
}
async function setMeta(patch: Partial<Meta>) {
  await chrome.storage.session.set({ meta: { ...(await getMeta()), ...patch } });
}

let cache: { userId: string; state: SavedState; updatedAt: string | null; at: number } | null = null;
const CACHE_MS = 30_000;

async function loadRow(userId: string, fresh: boolean): Promise<{ state: SavedState; updatedAt: string | null }> {
  if (!fresh && cache && cache.userId === userId && Date.now() - cache.at < CACHE_MS) return cache;
  const { data, error } = await supabase.from('user_data').select('state, updated_at').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  const row = { state: (data?.state ?? {}) as SavedState, updatedAt: (data?.updated_at as string | undefined) ?? null };
  cache = { userId, ...row, at: Date.now() };
  await setMeta({ lastSync: Date.now() });
  return row;
}
const loadState = async (userId: string, fresh: boolean) => (await loadRow(userId, fresh)).state;

// Only replace the row if nobody (e.g. the app in another tab) saved it since
// we read it; returns false when it changed underneath us.
async function saveRow(userId: string, state: SavedState, prevUpdatedAt: string | null): Promise<boolean> {
  const updated_at = new Date().toISOString();
  if (prevUpdatedAt === null) {
    const { error } = await supabase.from('user_data').insert({ user_id: userId, state, updated_at });
    if (error) {
      if (error.code === '23505') return false; // the row appeared meanwhile
      throw new Error(error.message);
    }
  } else {
    const { data, error } = await supabase.from('user_data')
      .update({ state, updated_at })
      .eq('user_id', userId)
      .eq('updated_at', prevUpdatedAt)
      .select('user_id');
    if (error) throw new Error(error.message);
    if (!data?.length) return false;
  }
  cache = { userId, state, updatedAt: updated_at, at: Date.now() };
  return true;
}

// An Inventory page read that would drop this many items at once probably
// caught the page half-drawn, so it isn't saved unless you press Sync now.
const MAX_REMOVED = (before: number) => Math.max(10, Math.floor(before * 0.25));

// Counts must look like counts: plain item names and whole numbers in range.
const MAX_ITEMS = 5000;
const MAX_QTY = 1_000_000_000;
const SOURCES: InventorySource[] = ['Inventory page', 'Item page', 'Craftworks'];
const validTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0 && t <= Date.now() + 60_000;
const validLevels = (v: unknown): v is Record<string, number> =>
  validInventory(v) && Object.values(v).every((lv) => lv <= 3);
function validInventory(inv: unknown): inv is Record<string, number> {
  if (!inv || typeof inv !== 'object' || Array.isArray(inv)) return false;
  const entries = Object.entries(inv as Record<string, unknown>);
  return entries.length <= MAX_ITEMS && entries.every(([name, qty]) =>
    name.length > 0 && name.length <= 100 && !/[<>\n]/.test(name)
    && typeof qty === 'number' && Number.isInteger(qty) && qty >= 0 && qty <= MAX_QTY);
}

// ── Updates ──────────────────────────────────────────────────────────────────
// The tracker app serves the latest build at /extension.zip with its id in
// /extension.json. Checked at most hourly (or on Sync now).
const UPDATE_EVERY_MS = 60 * 60 * 1000;
async function checkUpdate(force: boolean): Promise<UpdateInfo> {
  const { upd } = await chrome.storage.session.get('upd');
  if (!force && upd && Date.now() - upd.at < UPDATE_EVERY_MS) return upd.info;
  const url = `${__APP_URL__}/extension.zip`;
  let current = '';
  let latest: string | null = null;
  try {
    current = ((await (await fetch(chrome.runtime.getURL('build.json'))).json()) as { id: string }).id;
    const res = await fetch(`${__APP_URL__}/extension.json`, { cache: 'no-store' });
    const id = res.ok ? ((await res.json()) as { id?: unknown }).id : null;
    if (typeof id === 'string' && /^[0-9a-f]{10}$/.test(id)) latest = id;
  } catch {
    // offline or the app is down: try again next time
  }
  const info: UpdateInfo = { current, latest, available: !!latest && !!current && latest !== current, url };
  await chrome.storage.session.set({ upd: { at: Date.now(), info } });
  return info;
}

async function status(refresh = false, error: string | null = null): Promise<Status> {
  return { ...(await syncStatus(refresh, error)), update: await checkUpdate(refresh) };
}

async function syncStatus(refresh: boolean, error: string | null): Promise<Omit<Status, 'update'>> {
  const { data: { session } } = await supabase.auth.getSession();
  const meta = await getMeta();
  if (!session) {
    return { signedIn: false, email: null, questStatuses: {}, inventory: {}, ...meta, error };
  }
  try {
    const state = await loadState(session.user.id, refresh);
    return {
      signedIn: true,
      email: session.user.email ?? null,
      questStatuses: state.questStatuses ?? {},
      inventory: state.inventory ?? {},
      ...(await getMeta()),
      error,
    };
  } catch (e) {
    return { signedIn: true, email: session.user.email ?? null, questStatuses: {}, inventory: {}, ...meta, error: (e as Error).message };
  }
}

async function signIn(): Promise<Status> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: chrome.identity.getRedirectURL(), skipBrowserRedirect: true },
  });
  if (error || !data.url) return status(false, error?.message ?? 'Could not start sign-in');
  const callback: string | undefined = await chrome.identity.launchWebAuthFlow({ url: data.url, interactive: true });
  const code = callback ? new URL(callback).searchParams.get('code') : null;
  if (!code) return status(false, 'Sign-in was cancelled');
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  cache = null;
  return status(true, exchangeError?.message ?? null);
}

// A game page's counts are as old as the page. If the tracker was saved after
// the page appeared (e.g. you edited a count in the app while this page sat
// open), its counts may be out of date, so they're not written.
const STALE_PAGE = 'This page was open from before your tracker was last saved, so its counts weren\'t sent (they could undo newer changes). Reload the page to send fresh counts.';
const pageIsStale = (readAt: number, updatedAt: string | null) => updatedAt !== null && readAt < Date.parse(updatedAt);

// What the game last showed for each item, per signed-in user. Only items
// whose game count moved since then are written, so a count you typed into the
// tracker stays until the game's own count for that item changes (or you press
// Sync now). This also stops an old copy of a page (the game can reshow a page
// it loaded minutes ago) putting back counts that have since been replaced.
interface Seen { counts: Record<string, number>; full: boolean }  // full: an Inventory page was read, so missing items are 0
const seenKey = (userId: string) => `seen:${userId}`;
async function getSeen(userId: string): Promise<Seen> {
  const v = (await chrome.storage.local.get(seenKey(userId)))[seenKey(userId)] as Seen | undefined;
  return v && typeof v === 'object' && v.counts ? v : { counts: {}, full: false };
}
const setSeen = (userId: string, seen: Seen) => chrome.storage.local.set({ [seenKey(userId)]: seen });

async function push(inventory: Record<string, number>, full: boolean, source: InventorySource, syncNow: boolean, readAt: number): Promise<Status> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return status();
  const userId = session.user.id;
  await setMeta({ lastRead: { source, at: Date.now() } });
  try {
    const seen = await getSeen(userId);
    const lastSeen = (item: string) => (item in seen.counts ? seen.counts[item] : seen.full ? 0 : undefined);
    const nextSeen: Seen = full
      ? { counts: { ...inventory }, full: true }
      : { counts: { ...seen.counts, ...inventory }, full: seen.full };
    for (let attempt = 0; attempt < 3; attempt++) {
      // Always write on top of the latest saved state, never a cached copy
      const { state, updatedAt } = await loadRow(userId, true);
      const before = state.inventory ?? {};
      const after = { ...before };
      const onPage = full ? new Set([...Object.keys(inventory), ...Object.keys(before), ...Object.keys(seen.counts)]) : Object.keys(inventory);
      for (const item of onPage) {
        const game = inventory[item] ?? 0;
        if (!syncNow && lastSeen(item) === game) continue; // unchanged in the game: keep the tracker's count
        if (game > 0) after[item] = game;
        else delete after[item];
      }
      const changes: Change[] = [];
      for (const item of new Set([...Object.keys(before), ...Object.keys(after)])) {
        const delta = (after[item] ?? 0) - (before[item] ?? 0);
        if (delta !== 0) changes.push({ item, delta });
      }
      if (!changes.length) {
        await setSeen(userId, nextSeen);
        return status();
      }
      if (pageIsStale(readAt, updatedAt)) return status(false, STALE_PAGE);
      if (full && !syncNow) {
        const had = Object.values(before).filter((q) => q > 0).length;
        const removed = Object.keys(before).filter((item) => (before[item] ?? 0) > 0 && !(item in after)).length;
        if (removed > MAX_REMOVED(had)) {
          return status(false, `Inventory read looked incomplete (it would remove ${removed} items), so it wasn't saved. If that's right, press Sync now on the Inventory page.`);
        }
      }
      if (await saveRow(userId, { ...state, inventory: after }, updatedAt)) {
        await setSeen(userId, nextSeen);
        changes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
        await setMeta({ lastSync: Date.now(), lastChanges: changes });
        return status();
      }
      // Saved elsewhere since we read it: read again and redo the merge
    }
    return status(false, 'The tracker kept changing while saving; try Sync now.');
  } catch (e) {
    return status(false, (e as Error).message);
  }
}

// Mastery page: merged into what's saved, like the mastery bookmarklet (the page
// only lists the items you track, so nothing else is cleared).
async function pushMastery(levels: Record<string, number>, progress: Record<string, number>, readAt: number): Promise<Status> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return status();
  await setMeta({ lastRead: { source: 'Mastery page', at: Date.now() } });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { state, updatedAt } = await loadRow(session.user.id, true);
      const oldLevels = (state.masteryLevels ?? {}) as Record<string, number>;
      const oldProgress = (state.masteryProgress ?? {}) as Record<string, number>;
      const nextLevels = { ...oldLevels, ...levels };
      const nextProgress = { ...oldProgress, ...progress };
      const changed = new Set([
        ...Object.keys(levels).filter((i) => oldLevels[i] !== levels[i]),
        ...Object.keys(progress).filter((i) => oldProgress[i] !== progress[i]),
      ]);
      if (!changed.size) return status();
      if (pageIsStale(readAt, updatedAt)) return status(false, STALE_PAGE);
      const next = { ...state, masteryLevels: nextLevels, masteryProgress: nextProgress };
      if (await saveRow(session.user.id, next, updatedAt)) {
        await setMeta({
          lastSync: Date.now(),
          lastChanges: [{ item: 'Mastery', delta: changed.size, label: `Mastery for ${changed.size} item${changed.size > 1 ? 's' : ''}` }],
        });
        return status();
      }
    }
    return status(false, 'The tracker kept changing while saving; try Sync now.');
  } catch (e) {
    return status(false, (e as Error).message);
  }
}

// Request pages: completed quests are marked completed, the Help Needed page's
// Active and Special Requests are marked active (never undoing a completed
// one). Quests not on the page are left as they are. Unlike counts, these only
// ever move a quest forward, so an older copy of the page can't undo anything
// and isn't refused.
const QUEST_SOURCES = ['Help Needed page', 'Completed requests'] as const;
const MAX_QUEST_IDS = 20_000;
const validIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length <= MAX_QUEST_IDS && v.every((id) => typeof id === 'string' && /^\d{1,12}$/.test(id));

async function pushQuests(completed: string[], active: string[], source: InventorySource): Promise<Status> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return status();
  await setMeta({ lastRead: { source, at: Date.now() } });
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { state, updatedAt } = await loadRow(session.user.id, true);
      const upd = applyGameQuests(state.questStatuses ?? {}, { completed, active }, (id) => knownQuests.has(id));
      if (!upd.completed.length && !upd.activated.length) return status();
      if (await saveRow(session.user.id, { ...state, questStatuses: upd.next }, updatedAt)) {
        const n = upd.completed.length + upd.activated.length;
        await setMeta({
          lastSync: Date.now(),
          lastChanges: [{ item: 'Quests', delta: n, label: questChangeLabel(upd.completed.length, upd.activated.length) }],
        });
        return status();
      }
    }
    return status(false, 'The tracker kept changing while saving; try Sync now.');
  } catch (e) {
    return status(false, (e as Error).message);
  }
}

// Only this extension's own script, running on farmrpg.com, may talk to us
function trustedSender(sender: { id?: string; url?: string }): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;
  try {
    const { protocol, hostname } = new URL(sender.url);
    return protocol === 'https:' && (hostname === 'farmrpg.com' || hostname === 'www.farmrpg.com');
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((req: Request, sender: { id?: string; url?: string }, reply: (s: Status) => void) => {
  if (!trustedSender(sender)) return false;
  const run = async (): Promise<Status> => {
    switch (req.type) {
      case 'status': return status(req.refresh === true);
      case 'signIn': return signIn();
      case 'signOut': await supabase.auth.signOut(); cache = null; return status();
      case 'push':
        if (!validInventory(req.inventory) || typeof req.full !== 'boolean' || !SOURCES.includes(req.source) || !validTime(req.readAt)) {
          return status(false, 'Ignored counts that did not look valid.');
        }
        return push(req.inventory, req.full, req.source, req.syncNow === true, req.readAt);
      case 'pushMastery':
        if (!validLevels(req.levels) || !validInventory(req.progress) || !validTime(req.readAt)) {
          return status(false, 'Ignored mastery data that did not look valid.');
        }
        return pushMastery(req.levels, req.progress, req.readAt);
      case 'pushQuests':
        if (!validIds(req.completed) || !validIds(req.active) || !QUEST_SOURCES.includes(req.source)) {
          return status(false, 'Ignored quest data that did not look valid.');
        }
        return pushQuests(req.completed, req.active, req.source);
      default: return status(false, 'Unknown request');
    }
  };
  run().then(reply, (e) => status(false, (e as Error).message).then(reply));
  return true; // reply comes later
});
