#!/usr/bin/env node
// Sync quest and item-source data from buddy.farm.
//
//   npm run sync:buddyfarm             # quests + items
//   npm run sync:buddyfarm -- quests   # only quests
//   npm run sync:buddyfarm -- items    # only refresh item locations/sources
//   npm run sync:buddyfarm -- tower    # only refresh tower-levels.json
//   npm run sync:buddyfarm -- --dry-run
//
// Quests: diffs buddy.farm's quest listing against src/data/quests.json by id and
// appends any missing quests. Existing quests keep their data — some of our
// questline groupings are deliberately different from buddy.farm's — except for
// two fields refreshed on every quest: `towerLv` (required Tower level) and
// `prereqId` (id of the quest that unlocks it). Both are omitted when unset.
// `itemsRequired` / `rewardItems` are refreshed too when they're empty or hold a
// placeholder name like "Unknown(1506)" that buddy.farm has since filled in. A
// new quest whose items buddy.farm hasn't named yet is held back until it has.
//
// Items: for every item a quest or recipe needs, fetches its buddy.farm page and
//   - merges drop locations (explore / fishing / mining) into item-locations.json,
//     adding a `rate` (average attempts per drop) to each location, and
//   - regenerates item-sources.json with every other way to get the item
//     (shop, crafting, NPC rewards, Wishing Well, Temple, passwords, ...), and
//   - regenerates wishing-well.json (item → what to throw in, with % chance).
//
// Tower: regenerates tower-levels.json from buddy.farm's Tower rewards.
//
// Behind a proxy (e.g. a cloud sandbox) run with NODE_USE_ENV_PROXY=1.
//
// The run fails, and writes nothing more, when buddy.farm's data looks broken:
// a file that doesn't match its schema (src/data/schemas.ts), a page without the
// fields we read, too many missing pages, a regenerated file that loses more
// than 5% of its entries, or a recipe tree that never finishes. Needs Node 22.18+
// (it imports TypeScript modules from src/data).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertValidData, isPlaceholderName } from '../src/data/schemas.ts';
import {
  ITEM_LIST_FIELDS, QUEST_FIELDS, QUEST_LIST_FIELDS, assertFewMissing, assertNoShrink, assertPageShape,
  pageList, parseItemNames, placeholderNames, refreshedItemList,
} from '../src/data/syncChecks.ts';
import { staleDataMarkdown, staleLocations, staleRecipes } from '../src/data/staleData.ts';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');
const BASE = 'https://buddy.farm/page-data';
const CONCURRENCY = 6;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const modes = args.filter(a => !a.startsWith('--'));
const runQuests = modes.length === 0 || modes.includes('quests');
const runItems = modes.length === 0 || modes.includes('items');
const runTower = modes.length === 0 || modes.includes('tower');

const readJson = file => JSON.parse(readFileSync(join(DATA, file), 'utf8'));

// Only files whose content actually changes are written, so an unchanged run
// leaves the repo clean (the scheduled GitHub Action relies on that).
const changedFiles = [];
function writeJson(file, data) {
  assertValidData(file, data);
  const path = join(DATA, file);
  const content = JSON.stringify(data, null, 2) + '\n';
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return;
  changedFiles.push(file);
  if (dryRun) return console.log(`  (dry run) would update ${file}`);
  writeFileSync(path, content);
  console.log(`  updated ${file}`);
}

// buddy.farm page slugs: lowercase, every run of non-alphanumerics becomes "-"
// (trailing dashes are kept, e.g. "What is Halloween?" → "what-is-halloween-").
// A <br/> in a quest name counts as a space.
const slugify = name => name.replace(/<br\s*\/?>/gi, ' ').toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function fetchPage(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${BASE}/${path}/page-data.json`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).result;
    } catch (err) {
      if (attempt >= 4) throw new Error(`${path}: ${err.message}`);
      await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

async function mapPool(list, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i]);
    }
  }));
  return out;
}

// The first entry of a page's `data.farmrpg.<key>` list, checked for the fields we read.
const pageEntry = (result, key, page, lists, fields) => {
  const entry = pageList(result, ['data', 'farmrpg', key], page)[0] ?? null;
  if (entry) assertPageShape(entry, lists, page, fields);
  return entry;
};

// ── Quests ──────────────────────────────────────────────────────────────────

// Quest dates are game-server (US Central) calendar days, e.g. an event ending
// 2026-10-01T04:59:59Z is stored as 09/30/2026.
const centralDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
});
const toDate = iso => (iso ? centralDate.format(new Date(iso)) : '');
const itemList = list => list.map(i => `${i.quantity}x ${i.item.name}`).join('; ') || 'None';

// Rebuild a quest with towerLv / prereqId placed before description (and
// dropped when unset), so the JSON stays in a stable key order.
function withChainFields(quest, towerLv, prereqId) {
  const { towerLv: _t, prereqId: _p, description, ...rest } = quest;
  return {
    ...rest,
    ...(towerLv > 0 ? { towerLv } : {}),
    ...(prereqId ? { prereqId } : {}),
    description,
  };
}

// Markdown table of newly added quests, for the sync PR's description.
const mdCell = text => String(text || '–').replace(/[|[\]<]/g, '\\$&').replace(/\s*\n\s*/g, ' ');
function newQuestsMarkdown(quests) {
  const rows = quests.map(q => {
    const link = `[${mdCell(q.name)}](https://buddy.farm/q/${slugify(q.name)}/)`;
    const dates = q.startDate || q.endDate ? `${q.startDate || '?'} → ${q.endDate || '?'}` : '';
    const needs = q.itemsRequired.split('; ').filter(Boolean).join(', ');
    return `| ${q.id} | ${link} | ${mdCell(q.npc)} | ${mdCell(q.questline)} | ${mdCell(needs)} | ${mdCell(dates)} |`;
  });
  return [
    `### New quests (${quests.length})`,
    '',
    '| ID | Quest | NPC | Questline | Needs | Dates |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

async function syncQuests() {
  console.log('Quests: fetching buddy.farm listing…');
  const listing = pageList(await fetchPage('quests'), ['data', 'farmrpg', 'quests'], 'quests').filter(q => !q.isHidden);
  if (listing.length < 100) throw new Error(`buddy.farm listed only ${listing.length} quests, so its listing probably changed`);
  const quests = readJson('quests.json');
  // Match on name too: some quests were added by hand before buddy.farm had
  // them, under different ids.
  const byId = new Map(quests.map(q => [q.id, q]));
  const byName = new Map(quests.map(q => [q.name.toLowerCase(), q]));
  const localFor = summary => byId.get(String(summary.id)) ?? byName.get(summary.name.toLowerCase());
  const missing = listing.filter(q => !localFor(q));
  console.log(`  buddy.farm ${listing.length}, local ${quests.length}, missing ${missing.length}`);

  console.log(`  fetching ${listing.length} quest pages for tower levels / prerequisites…`);
  const pages = await mapPool(listing, async summary => {
    const path = `q/${slugify(summary.name)}`;
    const page = await fetchPage(path);
    return page ? pageEntry(page, 'quests', path, QUEST_LIST_FIELDS, QUEST_FIELDS) : null;
  });
  const noPage = listing.filter((_, i) => !pages[i]).map(q => q.name);
  if (noPage.length) console.warn(`  ! no quest page for: ${noPage.join(', ')}`);
  assertFewMissing('quest', noPage, listing.length);

  const newQuests = [];
  const heldBack = [];
  listing.forEach((summary, i) => {
    const q = pages[i];
    if (localFor(summary) || !q) return;
    const unnamed = placeholderNames([...q.requiredItems, ...q.rewardItems].map(r => r.item.name));
    if (unnamed.length) return heldBack.push(`${summary.name} (${unnamed.join(', ')})`);
    newQuests.push({
      id: String(summary.id),
      name: q.name,
      npc: q.npc,
      requiredNpcLevel: q.requiredNpcLevel ?? 0,
      itemsRequired: itemList(q.requiredItems),
      rewardItems: itemList(q.rewardItems),
      questline: summary.questlines[0]?.questline.title ?? '',
      startDate: toDate(q.startDate),
      endDate: toDate(q.endDate),
      farmingLv: q.requiredFarmingLevel,
      fishingLv: q.requiredFishingLevel,
      craftingLv: q.requiredCraftingLevel,
      exploringLv: q.requiredExploringLevel,
      miningLv: 0, // buddy.farm has no mining-level requirement field
      description: q.cleanDescription ?? '',
    });
  });
  if (heldBack.length) console.warn(`  ! held back until buddy.farm names their items: ${heldBack.join('; ')}`);
  newQuests.sort((a, b) => Number(a.id) - Number(b.id));
  for (const q of newQuests) {
    console.log(`  + ${q.id} ${q.name}`);
    byId.set(q.id, q);
    byName.set(q.name.toLowerCase(), q);
  }

  // buddy.farm id → local id (they differ for hand-added quests)
  const localId = new Map();
  for (const summary of listing) {
    const local = localFor(summary);
    if (local) localId.set(summary.id, local.id);
  }
  const chain = new Map();
  listing.forEach((summary, i) => {
    const q = pages[i];
    const local = localFor(summary);
    if (!q || !local) return;
    chain.set(local.id, {
      towerLv: q.requiredTowerLevel ?? 0,
      prereqId: q.pred ? localId.get(q.pred.id) : undefined,
      itemsRequired: itemList(q.requiredItems),
      rewardItems: itemList(q.rewardItems),
    });
  });

  let changed = 0, itemsFixed = 0;
  const updated = [...quests, ...newQuests].map(q => {
    const c = chain.get(q.id);
    if (!c) return q;
    const items = {
      ...q,
      itemsRequired: refreshedItemList(q.itemsRequired, c.itemsRequired),
      rewardItems: refreshedItemList(q.rewardItems, c.rewardItems),
    };
    if (items.itemsRequired !== q.itemsRequired || items.rewardItems !== q.rewardItems) itemsFixed++;
    const next = withChainFields(items, c.towerLv, c.prereqId);
    if (JSON.stringify(next) !== JSON.stringify(q)) changed++;
    return next;
  });
  console.log(`  ${newQuests.length} added, ${changed} updated (tower level / prerequisite / ${itemsFixed} item lists)`);
  if (process.env.GITHUB_OUTPUT && newQuests.length) {
    // Used by the scheduled workflow for the PR title and summary
    const delim = `EOF_${Date.now()}`;
    writeFileSync(
      process.env.GITHUB_OUTPUT,
      `new_quests=${newQuests.length}\nnew_quests_md<<${delim}\n${newQuestsMarkdown(newQuests)}\n${delim}\n`,
      { flag: 'a' },
    );
  }
  // Tower levels and prerequisites are refreshed on every quest, so a partial
  // scrape could strip them without changing the number of quests.
  assertNoShrink('quests.json', quests.filter(q => q.towerLv), updated.filter(q => q.towerLv), 0.05, 'quests with a towerLv');
  assertNoShrink('quests.json', quests.filter(q => q.prereqId), updated.filter(q => q.prereqId), 0.05, 'quests with a prereqId');
  if (newQuests.length || changed) writeJson('quests.json', updated);
}

// ── Items ───────────────────────────────────────────────────────────────────

const LOCATION_TYPES = new Set(['explore', 'fishing', 'mining']);
const VARIANT_FLAGS = ['ironDepot', 'manualFishing', 'runecube', 'frozen'];
const round1 = n => Math.round(n * 10) / 10;
const hoursLabel = minutes => (minutes ? ` (${round1(minutes / 60)}h)` : '');
const monthYear = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// Drop locations with the base rate (no Iron Depot / Runecube / frozen / manual
// fishing modifiers). A location only listed with modifiers falls back to its
// best modified rate.
function dropLocations(item) {
  const byLoc = new Map();
  for (const { rate, dropRates } of item.dropRatesItems) {
    const loc = dropRates.location;
    if (!loc || !LOCATION_TYPES.has(loc.type) || !(rate > 0)) continue;
    const isBase = VARIANT_FLAGS.every(f => !dropRates[f]);
    const cur = byLoc.get(loc.name) ?? { type: loc.type, base: Infinity, any: Infinity };
    if (isBase) cur.base = Math.min(cur.base, rate);
    cur.any = Math.min(cur.any, rate);
    byLoc.set(loc.name, cur);
  }
  return [...byLoc.entries()]
    .map(([name, { type, base, any }]) => ({ name, type, rate: round1(Number.isFinite(base) ? base : any) }))
    .sort((a, b) => a.rate - b.rate);
}

// `seeds` maps a crop to the seed buddy.farm doesn't link to it (see cropSeeds).
// `locksmithKnown` holds the items locksmith-items.json already lists, and
// `curated` is true when the app has a source from another file (a recipe, a
// drop location, pet loot or a locksmith entry).
function otherSources(item, recipeNames, now, { seeds = new Map(), locksmithKnown = new Set(), curated = false } = {}) {
  const out = [];
  const add = (type, label) => { if (!out.some(s => s.label === label)) out.push({ type, label }); };

  if (item.canBuy && item.buyPrice > 0) add('shop', `Buy for ${item.buyPrice.toLocaleString()} silver`);
  if (item.canFleaMarket && item.fleaMarketPrice > 0) add('shop', `Flea Market: ${item.fleaMarketPrice.toLocaleString()} gold`);
  if (item.canCraft && !recipeNames.has(item.name) && item.recipeItems.length > 0) {
    const ingredients = item.recipeItems.map(r => `${r.quantity}× ${r.item.name}`).join(', ');
    add('craft', `Craft${item.craftingLevel ? ` (Lv ${item.craftingLevel})` : ''}: ${ingredients}`);
  }
  if (item.canCook) add('craft', `Cook${item.cookingLevel ? ` (Lv ${item.cookingLevel})` : ''}`);
  for (const { dropRates } of item.dropRatesItems) {
    const seed = dropRates.seed?.name;
    if (seed && !out.some(s => s.label.includes(seed))) {
      add('farming', `Grow from ${seed}${hoursLabel(item.baseYieldMinutes)}`);
    }
  }
  const cropSeed = seeds.get(item.name);
  if (cropSeed && !out.some(s => s.type === 'farming')) add('farming', `Grow from ${cropSeed}${hoursLabel(item.baseYieldMinutes)}`);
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
  const ended = r => !!r.quest.endDate && new Date(r.quest.endDate) <= now;
  const quests = item.rewardForQuests.filter(r => !r.quest.isHidden);
  for (const r of quests.filter(r => !ended(r)).slice(0, 3)) add('quest', `Quest reward: ${r.quest.name} (×${r.quantity})`);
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
    const past = quests.filter(ended).sort((a, b) => b.quest.endDate.localeCompare(a.quest.endDate)).slice(0, 3);
    for (const r of past) add('quest', `Event quest reward: ${r.quest.name} (×${r.quantity}, ended ${monthYear(r.quest.endDate)})`);
  }
  return out;
}

// Some crops have no seed drop record on buddy.farm (Sugar Cane), so their
// "<crop> Seeds" page is checked instead. It only counts when it is a seed with
// the same grow time, so a look-alike name never adds a wrong "Grow" line.
async function cropSeeds(pages, fetchItem) {
  const crops = pages.filter(d => d?.baseYieldMinutes && !d.dropRatesItems.some(r => r.dropRates.seed));
  const found = await mapPool(crops.map(d => `${d.name} Seeds`), fetchItem);
  const seeds = new Map();
  crops.forEach((d, i) => {
    const s = found[i];
    if (s?.type === 'seeds' && s.baseYieldMinutes === d.baseYieldMinutes) seeds.set(d.name, s.name);
  });
  console.log(`  ${seeds.size} of ${crops.length} crops without a seed drop record matched a seed page`);
  return seeds;
}

const isRecipe = d => (d.canCraft || d.canCook) && d.recipeItems.length > 0;
const sortIng = list => [...list].sort((a, b) => a.item.localeCompare(b.item));

async function syncItems() {
  const quests = readJson('quests.json');
  const recipes = readJson('recipes.json');
  const names = new Set();
  for (const q of quests) for (const n of parseItemNames(q.itemsRequired, `quest ${q.id} "${q.name}"`)) names.add(n);
  for (const r of recipes) for (const i of r.ingredients) names.add(i.item);

  // Fetch every needed item, then the ingredients of anything craftable or
  // cookable, until the recipe tree is complete.
  const fetched = new Map();
  let pending = [...names];
  const fetchItem = async name => {
    const path = `i/${slugify(name)}`;
    const page = await fetchPage(path);
    return page ? pageEntry(page, 'items', path, ITEM_LIST_FIELDS) : null;
  };
  for (let round = 0; pending.length; round++) {
    if (round >= 6) throw new Error(`recipe tree still growing after 6 rounds, next: ${pending.join(', ')}`);
    console.log(`Items: fetching ${pending.length} buddy.farm item pages…`);
    const got = await mapPool(pending, fetchItem);
    pending.forEach((name, i) => fetched.set(name, got[i]));
    pending = [...new Set(got.flatMap(d => (d && isRecipe(d) ? d.recipeItems.map(r => r.item.name) : [])))]
      .filter(n => !fetched.has(n));
  }
  const list = [...fetched.keys()].sort();
  const pages = list.map(n => fetched.get(n));
  const notFound = list.filter((_, i) => !pages[i]);
  if (notFound.length) console.log(`  not on buddy.farm (keeping their last sources): ${notFound.join(', ')}`);
  assertFewMissing('item', notFound, list.length);

  // Recipes: buddy.farm's ingredients are the source of truth. Existing
  // recipes keep their id and position; new ones use the buddy.farm item id.
  const byName = new Map(recipes.map(r => [r.name, r]));
  let recipesAdded = 0, recipesFixed = 0;
  for (const d of pages) {
    if (!d || !isRecipe(d)) continue;
    const ingredients = d.recipeItems.map(r => ({ item: r.item.name, quantity: r.quantity }));
    if (isPlaceholderName(d.name) || ingredients.some(i => isPlaceholderName(i.item))) {
      console.warn(`  ! recipe ${d.name} skipped: buddy.farm hasn't named all its ingredients yet`);
      continue;
    }
    const existing = byName.get(d.name);
    if (!existing) {
      const r = { id: String(d.id), name: d.name, ingredients };
      recipes.push(r); byName.set(d.name, r); recipesAdded++;
    } else if (JSON.stringify(sortIng(existing.ingredients)) !== JSON.stringify(sortIng(ingredients))) {
      existing.ingredients = ingredients; recipesFixed++;
    }
  }
  console.log(`  recipes: ${recipesAdded} added, ${recipesFixed} corrected`);
  // Recipes and drop locations are never deleted, so check each one still
  // exists upstream. Pages for those no quest or recipe needs are fetched
  // only for this check.
  const locations = readJson('item-locations.json');
  const unchecked = [...new Set([...recipes.map(r => r.name), ...Object.keys(locations)])].filter(n => !fetched.has(n));
  const checkPages = new Map(fetched);
  (await mapPool(unchecked, fetchItem)).forEach((d, i) => checkPages.set(unchecked[i], d));
  const pageOf = n => checkPages.get(n);
  const goneRecipes = staleRecipes(recipes, new Map(recipes.map(r => [r.name, pageOf(r.name) ? isRecipe(pageOf(r.name)) : null])));
  const upstreamLocations = new Map(Object.keys(locations).map(n => [n, pageOf(n) ? dropLocations(pageOf(n)).map(d => d.name) : null]));
  writeJson('recipes.json', recipes);
  const recipeNames = new Set(recipes.map(r => r.name));

  const sources = {};
  const wishingWell = {};
  const now = new Date();
  const seeds = await cropSeeds(pages, fetchItem);
  const locksmithKnown = new Set(Object.keys(readJson('locksmith-items.json')));
  const petLoot = new Set(readJson('pets.json').flatMap(p => Object.values(p.loot).flat()));
  let added = 0;
  // Keep hand-curated entries; add buddy.farm locations and attach rates.
  const mergeDrops = (name, item) => {
    const drops = dropLocations(item);
    if (!drops.length) return;
    const merged = (locations[name] ?? []).map(l => ({ ...l }));
    for (const d of drops) {
      const existing = merged.find(l => l.name === d.name);
      if (existing) existing.rate = d.rate;
      else { merged.push(d); added++; }
    }
    locations[name] = merged;
  };
  // An item whose page is missing keeps what the last sync found, rather than
  // silently losing its sources (it's listed in the log above).
  const oldSources = readJson('item-sources.json');
  const oldWishingWell = readJson('wishing-well.json');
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

    // buddy.farm's chance is a fraction (0.25 = 25%)
    const wishes = item.wishingWellOutputItems
      .filter(w => !isPlaceholderName(w.inputItem.name))
      .map(w => ({ item: w.inputItem.name, chance: round1(w.chance * 100) }))
      .sort((a, b) => b.chance - a.chance || a.item.localeCompare(b.item));
    if (wishes.length) wishingWell[name] = wishes;
  });
  // Items only listed for their drop locations get their rates too.
  for (const name of unchecked) if (locations[name] && pageOf(name)) mergeDrops(name, pageOf(name));

  // Item icons: every item buddy.farm mentions on the fetched pages (the item
  // itself plus drops, recipe parts, rewards…) carries its farmrpg.com image path.
  const images = {};
  const collectImages = node => {
    if (Array.isArray(node)) return node.forEach(collectImages);
    if (!node || typeof node !== 'object') return;
    if (node.__typename === 'FarmRPG_Item' && node.name && node.image && !isPlaceholderName(node.name)) {
      images[node.name] = node.image;
    }
    Object.values(node).forEach(collectImages);
  };
  collectImages([...checkPages.values()]);
  // Icons for the rest of the items the app shows (masteries, drops, pet loot)
  const extra = new Set([
    ...readJson('masteries.json').map(m => m.name),
    ...Object.keys(locations),
    ...readJson('pets.json').flatMap(p => Object.values(p.loot).flat()),
  ]);
  const missing = [...extra].filter(n => !images[n] && !checkPages.has(n));
  if (missing.length) {
    console.log(`  fetching ${missing.length} more item pages for icons…`);
    collectImages(await mapPool(missing, fetchItem));
  }
  // Icons are only ever added or updated, so a missing page never drops one.
  const oldImages = readJson('item-images.json');
  for (const name of Object.keys(oldImages)) images[name] ??= oldImages[name];

  const sortKeys = obj => Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));
  console.log(`  ${Object.keys(images).length} item icons`);
  assertNoShrink('item-sources.json', oldSources, sources);
  assertNoShrink('wishing-well.json', oldWishingWell, wishingWell);
  writeJson('item-images.json', sortKeys(images));
  console.log(`  ${added} new drop locations, ${Object.keys(sources).length} items with other sources`);
  writeJson('item-locations.json', locations); // new items append, existing order kept
  writeJson('item-sources.json', sortKeys(sources));
  writeJson('wishing-well.json', sortKeys(wishingWell));

  // Never deleted, so reported for a person to check (and in the sync PR).
  const goneLocations = staleLocations(locations, upstreamLocations);
  for (const l of goneLocations) {
    console.warn(l.noPage ? `  ! ${l.item} (at ${l.location}) has no buddy.farm page` : `  ! buddy.farm no longer lists ${l.item} at ${l.location}`);
  }
  for (const r of goneRecipes) console.warn(`  ! recipe ${r.name}: ${r.reason} on buddy.farm`);
  const staleMd = staleDataMarkdown(goneLocations, goneRecipes);
  if (process.env.GITHUB_OUTPUT && staleMd) {
    const delim = `EOF_${Date.now()}`;
    writeFileSync(process.env.GITHUB_OUTPUT, `stale_md<<${delim}\n${staleMd}\n${delim}\n`, { flag: 'a' });
  }
  // The run's summary shows it even when nothing changed and no PR opens.
  if (process.env.GITHUB_STEP_SUMMARY && staleMd) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${staleMd}\n`, { flag: 'a' });
}

// ── Tower ───────────────────────────────────────────────────────────────────

// buddy.farm only lists each level's rewards. The climb cost follows fixed
// rules, checked against every level 1–340 of the in-game data:
//   silver: level × 50M × ⌈level / 100⌉   (50M/level to 100, then 100M, 150M, 200M…)
//   Mega Masteries: ⌈(level − 100) / 4⌉ from level 101
const towerSilverCost = level => level * 50_000_000 * Math.ceil(level / 100);
const towerMegaMasteries = level => Math.max(0, Math.ceil((level - 100) / 4));

async function syncTower() {
  console.log('Tower: fetching buddy.farm tower rewards…');
  const rewards = pageList(await fetchPage('tower'), ['data', 'farmrpg', 'towerRewards'], 'tower');
  const byLevel = new Map();
  for (const r of [...rewards].sort((a, b) => a.level - b.level || a.order - b.order)) {
    const reward = r.item ? { item: r.item.name, quantity: r.itemQuantity }
      : r.silver ? { item: 'Silver', quantity: r.silver }
      : r.gold ? { item: 'Gold', quantity: r.gold }
      : null;
    if (!reward) continue;
    if (!byLevel.has(r.level)) byLevel.set(r.level, []);
    byLevel.get(r.level).push(reward);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b).map(level => ({
    level,
    silverCost: towerSilverCost(level),
    megaMasteries: towerMegaMasteries(level),
    items: byLevel.get(level),
  }));
  console.log(`  ${levels.length} levels`);
  assertNoShrink('tower-levels.json', readJson('tower-levels.json'), levels, 0);
  writeJson('tower-levels.json', levels);
}

if (runQuests) await syncQuests();
if (runItems) await syncItems();
if (runTower) await syncTower();

if (!changedFiles.length) console.log('No changes — game data is up to date.');
