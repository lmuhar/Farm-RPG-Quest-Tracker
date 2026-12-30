#!/usr/bin/env node
// Sync quest and item-source data from buddy.farm.
//
//   npm run sync:buddyfarm             # quests + items + tower
//   npm run sync:buddyfarm -- quests   # only quests
//   npm run sync:buddyfarm -- items    # only refresh recipes, item locations/sources/icons, Wishing Well
//   npm run sync:buddyfarm -- tower    # only refresh tower-levels.json
//   npm run sync:buddyfarm -- --dry-run
//
// The logic lives in typed, tested modules in src/data/sync/ (quests.ts,
// items.ts, tower.ts; see each for what it does). This file only wires them to
// fetch, the files in src/data and the GitHub Actions output.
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
import { assertValidData } from '../src/data/schemas.ts';
import { createFetchPage } from '../src/data/sync/pages.ts';
import { newQuestsMarkdown, syncQuests } from '../src/data/sync/quests.ts';
import { syncItems } from '../src/data/sync/items.ts';
import { syncTower } from '../src/data/sync/tower.ts';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const modes = args.filter(a => !a.startsWith('--'));
const runQuests = modes.length === 0 || modes.includes('quests');
const runItems = modes.length === 0 || modes.includes('items');
const runTower = modes.length === 0 || modes.includes('tower');

// Only files whose content actually changes are written, so an unchanged run
// leaves the repo clean (the scheduled GitHub Action relies on that).
const changedFiles = [];
const ctx = {
  fetchPage: createFetchPage(),
  readJson: file => JSON.parse(readFileSync(join(DATA, file), 'utf8')),
  writeJson(file, data) {
    assertValidData(file, data);
    const path = join(DATA, file);
    const content = JSON.stringify(data, null, 2) + '\n';
    if (existsSync(path) && readFileSync(path, 'utf8') === content) return;
    changedFiles.push(file);
    if (dryRun) return console.log(`  (dry run) would update ${file}`);
    writeFileSync(path, content);
    console.log(`  updated ${file}`);
  },
  log: message => console.log(message),
  warn: message => console.warn(message),
};

if (runQuests) {
  const { newQuests } = await syncQuests(ctx);
  if (process.env.GITHUB_OUTPUT && newQuests.length) {
    // Used by the scheduled workflow for the PR title and summary
    const delim = `EOF_${Date.now()}`;
    writeFileSync(
      process.env.GITHUB_OUTPUT,
      `new_quests=${newQuests.length}\nnew_quests_md<<${delim}\n${newQuestsMarkdown(newQuests)}\n${delim}\n`,
      { flag: 'a' },
    );
  }
}
if (runItems) {
  const { staleMd } = await syncItems(ctx);
  if (process.env.GITHUB_OUTPUT && staleMd) {
    const delim = `EOF_${Date.now()}`;
    writeFileSync(process.env.GITHUB_OUTPUT, `stale_md<<${delim}\n${staleMd}\n${delim}\n`, { flag: 'a' });
  }
  // The run's summary shows it even when nothing changed and no PR opens.
  if (process.env.GITHUB_STEP_SUMMARY && staleMd) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${staleMd}\n`, { flag: 'a' });
}
if (runTower) await syncTower(ctx);

if (!changedFiles.length) console.log('No changes — game data is up to date.');
