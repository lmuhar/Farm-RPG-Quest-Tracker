# Farm RPG Quest Tracker — Claude Instructions

## Git Workflow

### Development branch

Develop on the branch named in your session's task assignment (each Claude Code session gets its own `claude/...` branch). Never hard-code a branch name here — it changes every session.

Always merge into `main`, always with a squash merge.

### After every squash-merge PR

Reset your session branch to main straight after the squash merge, without attempting a normal push first (it will always fail due to diverged history):

```bash
git fetch origin main
git checkout -B <your-session-branch> origin/main
git push --force-with-lease origin <your-session-branch>
```

### Cleaning up branches

Once a PR is merged, its branch is done. Delete merged branches (GitHub's "Automatically delete head branches" setting does this for you) so stale ones don't pile up.

## Agents (.claude/agents)

Delegate to these instead of doing the work inline:

- **planner**: before implementing any change that touches more than one file, the data pipeline, Supabase, the extension or the widget server. It returns a plan and never edits files.
- **reviewer**: after implementing any change and before opening or merging a PR. Don't skip it for "small" changes; CI fails on things like unused variables (TS6133).
- **tester**: after a change to logic in `src/` or `server/`, alongside the reviewer.
- **dependabot-manager**: whenever asked about Dependabot or dependency PRs. It recommends only; it never merges or closes without Lauren's go-ahead.
- **ci-triager**: whenever a PR check or deploy fails, or when asked why CI failed. It reports the first real error and a fix; it never edits or re-runs anything.
- **sync-pr-reviewer**: whenever the weekly `sync/buddyfarm` PR is open. It checks the generated JSON for signs the scraper broke and runs the tests that workflow skips.

If an agent doesn't seem to be picked up, run `/agents` to check it's loaded, or name it explicitly in the prompt.

## Code Quality

### Always run `tsc -b` before committing

The CI build runs `tsc -b` and will fail on any TypeScript error, including unused variables (`TS6133`). Always run `npx tsc -b` locally before committing and fix any errors. Don't use `tsc --noEmit` at the repo root: `tsconfig.json` only holds project references, so it checks nothing and passes silently.

A Claude Code hook (`.claude/hooks/typecheck-before-commit.mjs`, wired up in `.claude/settings.json`) runs `tsc -b` before any `git commit` Claude makes and blocks the commit if it fails.

Common mistake: replacing a constant's usage in JSX (e.g. swapping `allQuestlineNames` for `activeQuestlineNames`) without also removing the old declaration at the top of the file. The compiler flags it as declared but never read — the build fails even though the app works.

## Game data

### Syncing from buddy.farm

`npm run sync:buddyfarm` adds any quests missing from `src/data/quests.json` (matched by id and name), refreshes each quest's `towerLv` and `prereqId` (other existing quest fields are never modified), and keeps `recipes.json` in line with buddy.farm's crafting/cooking recipes (adds missing ones, including ingredients of ingredients, and corrects changed ones), and regenerates `item-locations.json` (drop locations + rates), `item-sources.json` (shop, crafting, NPC rewards, etc.), `wishing-well.json`, `item-images.json` (item icon paths on farmrpg.com) and `tower-levels.json` (rewards from buddy.farm; silver cost and Mega Masteries from formulas that match levels 1–340). Run `-- quests`, `-- items` or `-- tower` to do just one part. In a cloud sandbox, `buddy.farm` must be allowed by the network policy and the script needs `NODE_USE_ENV_PROXY=1`.

The `Sync from buddy.farm` GitHub Action (`.github/workflows/sync-buddyfarm.yml`) runs this weekly and on demand ("Run workflow" in the Actions tab), builds the app, and opens a PR from `sync/buddyfarm` when anything changed. The script only writes files whose content changed, so a run with nothing new opens no PR.

### Tower mastery items

From level 201 each Tower level also needs specific items mastered: Mega Mastery (1M) for 201–300, then a mix of Grand (100K) and Mega from 301. buddy.farm doesn't list these, so `src/data/tower-mastery-items.json` (`level`, `grandMaster?`, `megaMaster`) is copied by hand from the in-game Library page "Tower Masteries". The sync script never touches it, so update it by hand when the Tower grows.

## Chrome extension

`extension/` is a Chrome extension (Manifest V3) that adds have/need badges on farmrpg.com and writes inventory counts, mastery progress and quest statuses into the same Supabase `user_data` row as the app (only the `inventory`, `masteryLevels`, `masteryProgress` and `questStatuses` keys; quest statuses come from the game's Help Needed and Completed Requests pages and only move forward). It reuses the app's code in `src/` (`questNeeds.ts`, `holdQuests.ts`, `masteryParse.ts`, `gameQuests.ts`, `craftworksSuggest.ts`), so keep those free of React/DOM-only imports. Build with `npm run build:extension` (type-checks `extension/tsconfig.json`, bundles to `extension/dist`); CI uploads that folder as the `farm-rpg-quest-tracker-extension` artifact. The Docker build also builds it and serves the zip at `/extension.zip` with its build id in `/extension.json`; the extension compares that id with its own `build.json` to show "Update available". See `extension/README.md` for install and the one Supabase redirect setting.

## iOS widget

`widget/farm-rpg.js` is a Scriptable widget. It calls the app's `GET /api/widget` with the user's widget key in `X-Widget-Key`. The server (`server/index.ts`, bundled with rolldown by `scripts/build-server.mjs` so it can share `src/` code) passes the key to the Supabase function `widget_state` (see `supabase/migrations/`), which returns that user's saved state only if the key's SHA-256 matches `widget_keys`; `server/widget.ts` turns it into the summary. The server holds no secret. Users create keys in Settings → iOS widget; the build copies the script to `dist/farm-rpg-widget.js` for the "Copy widget script" button.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`gh` CLI; REST via `gh api` in cloud sessions). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root, created lazily. See `docs/agents/domain.md`.
