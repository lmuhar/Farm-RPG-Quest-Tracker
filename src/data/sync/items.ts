// Item part of the buddy.farm sync. For every item a quest or recipe needs, it
// fetches the item's buddy.farm page (and the pages of recipe ingredients,
// until the recipe tree is complete), then:
//   - adds and corrects recipes in recipes.json,
//   - merges drop locations (explore / fishing / mining) into
//     item-locations.json, with a `rate` (average attempts per drop) on each,
//   - regenerates item-sources.json with every other way to get the item
//     (shop, crafting, NPC rewards, Wishing Well, Temple, passwords, ...),
//   - regenerates wishing-well.json (item → what to throw in, with % chance),
//   - adds and updates item-images.json (farmrpg.com icon paths).
import type { z } from 'zod';
import { isPlaceholderName } from '../schemas.ts';
import type { itemLocationsSchema, itemSourcesSchema, recipeSchema, wishingWellSchema } from '../schemas.ts';
import { ITEM_LIST_FIELDS, assertFewMissing, assertNoShrink, parseItemNames } from '../syncChecks.ts';
import { staleDataMarkdown, staleLocations, staleRecipes } from '../staleData.ts';
import { mapPool, pageEntry, slugify, type SyncContext } from './pages.ts';
import type { ItemQuantity, Quest } from './quests.ts';

export type Recipe = z.infer<typeof recipeSchema>;
export type ItemLocations = z.infer<typeof itemLocationsSchema>;
export type ItemLocation = ItemLocations[string][number];
export type ItemSources = z.infer<typeof itemSourcesSchema>;
export type ItemSource = ItemSources[string][number];
export type WishingWell = z.infer<typeof wishingWellSchema>;

// A buddy.farm item page entry (only the fields we read).
export interface ItemPage {
  id: number;
  name: string;
  canBuy: boolean;
  buyPrice: number;
  canFleaMarket: boolean;
  fleaMarketPrice: number;
  canCraft: boolean;
  canCook: boolean;
  craftingLevel: number | null;
  cookingLevel: number | null;
  baseYieldMinutes: number | null;
  dropRatesItems: {
    rate: number | null;
    dropRates: {
      location: { name: string; type: string } | null;
      seed: { name: string } | null;
      ironDepot?: boolean | null;
      manualFishing?: boolean | null;
      runecube?: boolean | null;
      frozen?: boolean | null;
    };
  }[];
  recipeItems: ItemQuantity[];
  manualProductions?: { lineOne: string; value: string | null }[] | null;
  npcRewards: { level: number; quantity: number; npc: { name: string } }[];
  wishingWellOutputItems: { chance: number; inputItem: { name: string } }[];
  templeRewardItems: { quantity: number; templeReward: { inputQuantity: number; inputItem: { name: string } } }[];
  exchangeCenterOutputs: { lastSeen: string | null; inputQuantity: number; outputQuantity: number; inputItem: { name: string } }[];
  skillLevelRewards: { skill: string; level: number; itemQuantity: number }[];
  quizRewards: { quantity: number; score: number; quiz: { name: string } }[];
  passwordItems: { quantity: number; password: { password: string } }[];
  cardsTrades: unknown[];
  rewardForQuests: { quantity: number; quest: { name: string; isHidden: boolean | null; endDate: string | null } }[];
  towerRewards: { level: number; itemQuantity: number }[];
  communityCenterOutputs: { date: string; inputQuantity: number; outputQuantity: number; inputItem: { name: string } }[];
  locksmithOutputItems: { item: { name: string } }[];
  /** "seeds" for a seed. */
  type?: string | null;
}

type LocationType = ItemLocation['type'];
const LOCATION_TYPES = new Set<string>(['explore', 'fishing', 'mining']);
const VARIANT_FLAGS = ['ironDepot', 'manualFishing', 'runecube', 'frozen'] as const;
export const round1 = (n: number): number => Math.round(n * 10) / 10;
const hoursLabel = (minutes: number | null): string => (minutes ? ` (${round1(minutes / 60)}h)` : '');
const monthYear = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// Drop locations with the base rate (no Iron Depot / Runecube / frozen / manual
// fishing modifiers). A location only listed with modifiers falls back to its
// best modified rate.
export function dropLocations(item: Pick<ItemPage, 'dropRatesItems'>): { name: string; type: LocationType; rate: number }[] {
  const byLoc = new Map<string, { type: LocationType; base: number; any: number }>();
  for (const { rate, dropRates } of item.dropRatesItems) {
    const loc = dropRates.location;
    if (!loc || !LOCATION_TYPES.has(loc.type) || !(rate !== null && rate > 0)) continue;
    const isBase = VARIANT_FLAGS.every((f) => !dropRates[f]);
    const cur = byLoc.get(loc.name) ?? { type: loc.type as LocationType, base: Infinity, any: Infinity };
    if (isBase) cur.base = Math.min(cur.base, rate);
    cur.any = Math.min(cur.any, rate);
    byLoc.set(loc.name, cur);
  }
  return [...byLoc.entries()]
    .map(([name, { type, base, any }]) => ({ name, type, rate: round1(Number.isFinite(base) ? base : any) }))
    .sort((a, b) => a.rate - b.rate);
}

export interface OtherSourcesOptions {
  /** Maps a crop to the seed buddy.farm doesn't link to it (see cropSeeds). */
  seeds?: ReadonlyMap<string, string>;
  /** Items locksmith-items.json already lists. */
  locksmithKnown?: ReadonlySet<string>;
  /** True when the app has a source from another file (a recipe, a drop location, pet loot or a locksmith entry). */
  curated?: boolean;
}

// Every way to get an item other than drops, without duplicate labels.
// Crafting is only listed for items without an entry in recipes.json
// (`recipeNames`), which the app shows on its own. Quest rewards skip hidden
// quests and ones that ended before `now`, unless ended event quests are the
// item's only source.
export function otherSources(
  item: ItemPage, recipeNames: ReadonlySet<string>, now: Date,
  { seeds = new Map(), locksmithKnown = new Set(), curated = false }: OtherSourcesOptions = {},
): ItemSource[] {
  const out: ItemSource[] = [];
  const add = (type: ItemSource['type'], label: string) => {
    if (!out.some((s) => s.label === label)) out.push({ type, label });
  };

  if (item.canBuy && item.buyPrice > 0) add('shop', `Buy for ${item.buyPrice.toLocaleString()} silver`);
  if (item.canFleaMarket && item.fleaMarketPrice > 0) add('shop', `Flea Market: ${item.fleaMarketPrice.toLocaleString()} gold`);
  if (item.canCraft && !recipeNames.has(item.name) && item.recipeItems.length > 0) {
    const ingredients = item.recipeItems.map((r) => `${r.quantity}× ${r.item.name}`).join(', ');
    add('craft', `Craft${item.craftingLevel ? ` (Lv ${item.craftingLevel})` : ''}: ${ingredients}`);
  }
  if (item.canCook) add('craft', `Cook${item.cookingLevel ? ` (Lv ${item.cookingLevel})` : ''}`);
  for (const { dropRates } of item.dropRatesItems) {
    const seed = dropRates.seed?.name;
    if (seed && !out.some((s) => s.label.includes(seed))) {
      add('farming', `Grow from ${seed}${hoursLabel(item.baseYieldMinutes)}`);
    }
  }
  const cropSeed = seeds.get(item.name);
  if (cropSeed && !out.some((s) => s.type === 'farming')) add('farming', `Grow from ${cropSeed}${hoursLabel(item.baseYieldMinutes)}`);
  for (const p of item.manualProductions ?? []) add('production', `${p.lineOne}${p.value ? ` (${p.value.toLowerCase()})` : ''}`);
  for (const r of item.npcRewards) add('npc', `${r.npc.name} friendship Lv ${r.level} (×${r.quantity})`);
  for (const w of item.wishingWellOutputItems) add('wishing-well', `Wishing Well: throw ${w.inputItem.name} (${round1(w.chance * 100)}%)`);
  for (const t of item.templeRewardItems) {
    add('temple', `Temple: offer ${t.templeReward.inputQuantity.toLocaleString()} ${t.templeReward.inputItem.name} (×${t.quantity})`);
  }
  const exchanges = [...item.exchangeCenterOutputs]
    .sort((a, b) => (b.lastSeen ?? '').localeCompare(a.lastSeen ?? ''))
    .slice(0, 3);
  for (const e of exchanges) {
    add('exchange', `Exchange Center: ${e.inputQuantity.toLocaleString()} ${e.inputItem.name} → ${e.outputQuantity}${e.lastSeen ? ` (last seen ${monthYear(e.lastSeen)})` : ''}`);
  }
  for (const r of item.skillLevelRewards) add('skill', `${r.skill[0].toUpperCase()}${r.skill.slice(1)} Lv ${r.level} reward (×${r.itemQuantity})`);
  for (const q of item.quizRewards) add('quiz', `${q.quiz.name} quiz (score ${q.score}, ×${q.quantity})`);
  for (const p of item.passwordItems) add('password', `Password "${p.password.password}" (×${p.quantity})`);
  if (item.cardsTrades.length > 0) add('cards', 'Card trade');
  type QuestReward = ItemPage['rewardForQuests'][number];
  const ended = (r: QuestReward) => !!r.quest.endDate && new Date(r.quest.endDate) <= now;
  const quests = item.rewardForQuests.filter((r) => !r.quest.isHidden);
  for (const r of quests.filter((r) => !ended(r)).slice(0, 3)) add('quest', `Quest reward: ${r.quest.name} (×${r.quantity})`);
  // Added after the older source types, so they keep the headline hint.
  if (!locksmithKnown.has(item.name)) {
    for (const l of item.locksmithOutputItems.slice(0, 3)) add('locksmith', `Locksmith: open ${l.item.name}`);
  }
  const goals = [...item.communityCenterOutputs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  for (const c of goals) {
    add('community-center', `Community Center: ${c.inputQuantity.toLocaleString()} ${c.inputItem.name} goal (×${c.outputQuantity}, ${monthYear(c.date)})`);
  }
  const tower = [...item.towerRewards].sort((a, b) => a.level - b.level).slice(0, 3);
  for (const t of tower) add('tower', `Tower Lv ${t.level} reward (×${t.itemQuantity.toLocaleString()})`);
  // An item that only ever came from event quests lists the latest ended ones,
  // since events come back each year. Anything else leaves them out.
  if (!out.length && !curated && !dropLocations(item).length) {
    const endDate = (r: QuestReward) => r.quest.endDate as string; // set on every ended quest
    const past = quests.filter(ended).sort((a, b) => endDate(b).localeCompare(endDate(a))).slice(0, 3);
    for (const r of past) add('quest', `Event quest reward: ${r.quest.name} (×${r.quantity}, ended ${monthYear(endDate(r))})`);
  }
  return out;
}

// Some crops have no seed drop record on buddy.farm (Sugar Cane), so their
// "<crop> Seeds" page is checked instead. It only counts when it is a seed with
// the same grow time, so a look-alike name never adds a wrong "Grow" line.
export async function cropSeeds(
  pages: (ItemPage | null)[], fetchItem: (name: string) => Promise<ItemPage | null>, log: (message: string) => void,
): Promise<Map<string, string>> {
  const crops = pages.filter((d): d is ItemPage => !!d?.baseYieldMinutes && !d.dropRatesItems.some((r) => r.dropRates.seed));
  const found = await mapPool(crops.map((d) => `${d.name} Seeds`), fetchItem);
  const seeds = new Map<string, string>();
  crops.forEach((d, i) => {
    const s = found[i];
    if (s?.type === 'seeds' && s.baseYieldMinutes === d.baseYieldMinutes) seeds.set(d.name, s.name);
  });
  log(`  ${seeds.size} of ${crops.length} crops without a seed drop record matched a seed page`);
  return seeds;
}

// What to throw in the Wishing Well for an item, best chance first.
// buddy.farm's chance is a fraction (0.25 = 25%).
export const wishes = (item: Pick<ItemPage, 'wishingWellOutputItems'>): WishingWell[string] =>
  item.wishingWellOutputItems
    .filter((w) => !isPlaceholderName(w.inputItem.name))
    .map((w) => ({ item: w.inputItem.name, chance: round1(w.chance * 100) }))
    .sort((a, b) => b.chance - a.chance || a.item.localeCompare(b.item));

export const isRecipe = (d: Pick<ItemPage, 'canCraft' | 'canCook' | 'recipeItems'>): boolean =>
  (d.canCraft || d.canCook) && d.recipeItems.length > 0;
const sortIng = (list: Recipe['ingredients']) => [...list].sort((a, b) => a.item.localeCompare(b.item));

// buddy.farm's ingredients are the source of truth. Existing recipes keep their
// id and position (and are updated in place); new ones are appended with the
// buddy.farm item id. A recipe with a placeholder name is skipped.
export function mergeRecipes(recipes: Recipe[], pages: (ItemPage | null)[], warn: (message: string) => void): { added: number; fixed: number } {
  const byName = new Map(recipes.map((r) => [r.name, r]));
  let added = 0, fixed = 0;
  for (const d of pages) {
    if (!d || !isRecipe(d)) continue;
    const ingredients = d.recipeItems.map((r) => ({ item: r.item.name, quantity: r.quantity }));
    if (isPlaceholderName(d.name) || ingredients.some((i) => isPlaceholderName(i.item))) {
      warn(`  ! recipe ${d.name} skipped: buddy.farm hasn't named all its ingredients yet`);
      continue;
    }
    const existing = byName.get(d.name);
    if (!existing) {
      const r = { id: String(d.id), name: d.name, ingredients };
      recipes.push(r); byName.set(d.name, r); added++;
    } else if (JSON.stringify(sortIng(existing.ingredients)) !== JSON.stringify(sortIng(ingredients))) {
      existing.ingredients = ingredients; fixed++;
    }
  }
  return { added, fixed };
}

// Keeps hand-curated locations (and their order), updates the rate of ones
// buddy.farm lists and appends the rest. Returns the merged list and how many
// locations were new.
export function mergeLocations(local: ItemLocation[] | undefined, drops: ItemLocation[]): { merged: ItemLocation[]; added: number } {
  const merged = (local ?? []).map((l) => ({ ...l }));
  let added = 0;
  for (const d of drops) {
    const existing = merged.find((l) => l.name === d.name);
    if (existing) existing.rate = d.rate;
    else { merged.push(d); added++; }
  }
  return { merged, added };
}

// Every item buddy.farm mentions in `node` (an item, its drops, recipe parts,
// rewards…) carries its farmrpg.com image path. Adds them to `images`.
export function collectImages(node: unknown, images: Record<string, string>): void {
  if (Array.isArray(node)) return node.forEach((n) => collectImages(n, images));
  if (!node || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  if (obj.__typename === 'FarmRPG_Item' && typeof obj.name === 'string' && typeof obj.image === 'string' && obj.name && obj.image && !isPlaceholderName(obj.name)) {
    images[obj.name] = obj.image;
  }
  Object.values(obj).forEach((v) => collectImages(v, images));
}

export const sortKeys = <T>(obj: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));

// Rounds of ingredient fetching before the recipe tree is called endless.
export const MAX_RECIPE_ROUNDS = 6;

// Regenerates the item data files. Returns the report of recipes and drop
// locations buddy.farm no longer has (Markdown for the sync PR, '' when there
// are none), since those are never deleted.
export async function syncItems(ctx: SyncContext): Promise<{ staleMd: string }> {
  const quests = ctx.readJson<Quest[]>('quests.json');
  const recipes = ctx.readJson<Recipe[]>('recipes.json');
  const names = new Set<string>();
  for (const q of quests) for (const n of parseItemNames(q.itemsRequired, `quest ${q.id} "${q.name}"`)) names.add(n);
  for (const r of recipes) for (const i of r.ingredients) names.add(i.item);

  // Fetch every needed item, then the ingredients of anything craftable or
  // cookable, until the recipe tree is complete.
  const fetched = new Map<string, ItemPage | null>();
  let pending = [...names];
  const fetchItem = async (name: string) => {
    const path = `i/${slugify(name)}`;
    const page = await ctx.fetchPage(path);
    return page ? pageEntry<ItemPage>(page, 'items', path, ITEM_LIST_FIELDS) : null;
  };
  for (let round = 0; pending.length; round++) {
    if (round >= MAX_RECIPE_ROUNDS) throw new Error(`recipe tree still growing after ${MAX_RECIPE_ROUNDS} rounds, next: ${pending.join(', ')}`);
    ctx.log(`Items: fetching ${pending.length} buddy.farm item pages…`);
    const got = await mapPool(pending, fetchItem);
    pending.forEach((name, i) => fetched.set(name, got[i]));
    pending = [...new Set(got.flatMap((d) => (d && isRecipe(d) ? d.recipeItems.map((r) => r.item.name) : [])))]
      .filter((n) => !fetched.has(n));
  }
  const list = [...fetched.keys()].sort();
  const pages = list.map((n) => fetched.get(n) ?? null);
  const notFound = list.filter((_, i) => !pages[i]);
  if (notFound.length) ctx.log(`  not on buddy.farm (keeping their last sources): ${notFound.join(', ')}`);
  assertFewMissing('item', notFound, list.length);

  const { added: recipesAdded, fixed: recipesFixed } = mergeRecipes(recipes, pages, ctx.warn);
  ctx.log(`  recipes: ${recipesAdded} added, ${recipesFixed} corrected`);
  // Recipes and drop locations are never deleted, so check each one still
  // exists upstream. Pages for those no quest or recipe needs are fetched
  // only for this check.
  const locations = ctx.readJson<ItemLocations>('item-locations.json');
  const unchecked = [...new Set([...recipes.map((r) => r.name), ...Object.keys(locations)])].filter((n) => !fetched.has(n));
  const checkPages = new Map(fetched);
  (await mapPool(unchecked, fetchItem)).forEach((d, i) => checkPages.set(unchecked[i], d));
  const pageOf = (n: string) => checkPages.get(n) ?? null;
  const recipeOnPage = (n: string) => { const d = pageOf(n); return d ? isRecipe(d) : null; };
  const goneRecipes = staleRecipes(recipes, new Map(recipes.map((r) => [r.name, recipeOnPage(r.name)])));
  const upstreamLocations = new Map(Object.keys(locations).map((n) => {
    const d = pageOf(n);
    return [n, d ? dropLocations(d).map((l) => l.name) : null];
  }));
  ctx.writeJson('recipes.json', recipes);
  const recipeNames = new Set(recipes.map((r) => r.name));

  const sources: ItemSources = {};
  const wishingWell: WishingWell = {};
  const now = ctx.now ?? new Date();
  const seeds = await cropSeeds(pages, fetchItem, ctx.log);
  const locksmithKnown = new Set(Object.keys(ctx.readJson<Record<string, unknown>>('locksmith-items.json')));
  const petLoot = new Set(ctx.readJson<{ loot: Record<string, string[]> }[]>('pets.json').flatMap((p) => Object.values(p.loot).flat()));
  let added = 0;
  // Keep hand-curated entries; add buddy.farm locations and attach rates.
  const mergeDrops = (name: string, item: ItemPage) => {
    const drops = dropLocations(item);
    if (!drops.length) return;
    const merge = mergeLocations(locations[name], drops);
    locations[name] = merge.merged;
    added += merge.added;
  };
  // An item whose page is missing keeps what the last sync found, rather than
  // silently losing its sources (it's listed in the log above).
  const oldSources = ctx.readJson<ItemSources>('item-sources.json');
  const oldWishingWell = ctx.readJson<WishingWell>('wishing-well.json');
  list.forEach((name, i) => {
    const item = pages[i];
    if (!item) {
      if (oldSources[name]) sources[name] = oldSources[name];
      if (oldWishingWell[name]) wishingWell[name] = oldWishingWell[name];
      return;
    }

    mergeDrops(name, item);

    const curated = recipeNames.has(name) || locksmithKnown.has(name) || petLoot.has(name) || !!locations[name]?.length;
    const other = otherSources(item, recipeNames, now, { seeds, locksmithKnown, curated });
    if (other.length) sources[name] = other;

    const wish = wishes(item);
    if (wish.length) wishingWell[name] = wish;
  });
  // Items only listed for their drop locations get their rates too.
  for (const name of unchecked) {
    const item = pageOf(name);
    if (locations[name] && item) mergeDrops(name, item);
  }

  // Item icons from the fetched pages, then the rest of the items the app
  // shows (masteries, drops, pet loot).
  const images: Record<string, string> = {};
  collectImages([...checkPages.values()], images);
  const extra = new Set([
    ...ctx.readJson<{ name: string }[]>('masteries.json').map((m) => m.name),
    ...Object.keys(locations),
    ...ctx.readJson<{ loot: Record<string, string[]> }[]>('pets.json').flatMap((p) => Object.values(p.loot).flat()),
  ]);
  const missing = [...extra].filter((n) => !images[n] && !checkPages.has(n));
  if (missing.length) {
    ctx.log(`  fetching ${missing.length} more item pages for icons…`);
    collectImages(await mapPool(missing, fetchItem), images);
  }
  // Icons are only ever added or updated, so a missing page never drops one.
  const oldImages = ctx.readJson<Record<string, string>>('item-images.json');
  for (const name of Object.keys(oldImages)) images[name] ??= oldImages[name];

  ctx.log(`  ${Object.keys(images).length} item icons`);
  assertNoShrink('item-sources.json', oldSources, sources);
  assertNoShrink('wishing-well.json', oldWishingWell, wishingWell);
  ctx.writeJson('item-images.json', sortKeys(images));
  ctx.log(`  ${added} new drop locations, ${Object.keys(sources).length} items with other sources`);
  ctx.writeJson('item-locations.json', locations); // new items append, existing order kept
  ctx.writeJson('item-sources.json', sortKeys(sources));
  ctx.writeJson('wishing-well.json', sortKeys(wishingWell));

  // Never deleted, so reported for a person to check (and in the sync PR).
  const goneLocations = staleLocations(locations, upstreamLocations);
  for (const l of goneLocations) {
    ctx.warn(l.noPage ? `  ! ${l.item} (at ${l.location}) has no buddy.farm page` : `  ! buddy.farm no longer lists ${l.item} at ${l.location}`);
  }
  for (const r of goneRecipes) ctx.warn(`  ! recipe ${r.name}: ${r.reason} on buddy.farm`);
  return { staleMd: staleDataMarkdown(goneLocations, goneRecipes) };
}
