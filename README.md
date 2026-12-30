# Farm RPG Quest Tracker

A companion web app for [Farm RPG](https://farmrpg.com) that keeps track of your
quests, inventory, masteries and progress up the Tower, and works out what you
still need to farm, craft or hold on to.

It lives at **https://farm-rpg-tracker.fly.dev**. Sign in with Google and your
progress is saved to the cloud, so it follows you between devices.

> This is a fan-made project. It isn't affiliated with or endorsed by Farm RPG
> or its developers. Game data comes from [buddy.farm](https://buddy.farm).

## What it does

- **Dashboard**: your active quests, what they still need, and the items holding
  you back the most.
- **Quest Focus** and **Quest Lines**: follow quest chains, see which quests come
  next and what each one asks for.
- **Inventory**: have/need counts for everything your active quests use,
  including the ingredients of things you'll need to craft.
- **Locations** and **NPCs**: where each item drops, how often, and who gives what.
- **The Tower**: rewards, silver costs and the mastery items each level needs.
- **Craftworks** and **Milestone Plan**: plan your crafting and other
  masteries, with the raw materials and farming each one takes.
- **Stats**: overall quest progress, by skill and by quest line.

### Getting your game data in

The app never logs in to Farm RPG or acts in the game. You bring your data in
one of these ways:

- **Chrome extension**: reads the game pages as you browse, adds have/need badges
  to the Inventory, item and Craftworks pages, and keeps your inventory,
  masteries and quest statuses up to date. See
  [`extension/README.md`](extension/README.md) to install it.
- **Bookmarklets**: one tap on the game's Inventory, Mastery or Borgen shop page
  sends it to the tracker. Drag them to your bookmarks bar from **Settings**.
- **Save / Load** (in **Settings**): export your data to a file, or paste it
  back in.

### iOS widget

A [Scriptable](https://scriptable.app) widget shows a summary of your progress
on your iPhone home screen. Create a widget key in **Settings → iOS widget**,
then use **Copy widget script** there and paste it into a new Scriptable script.
Add a Scriptable widget (Medium or Large) to your home screen, long-press it,
choose **Edit Widget**, pick the script and paste your widget key into
**Parameter**.

## Running it locally

You need **Node.js 24** and a [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/lmuhar/Farm-RPG-Quest-Tracker.git
cd Farm-RPG-Quest-Tracker
npm ci
```

Create `.env.local` with your Supabase project's URL and anon key:

```bash
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

`npm run build:server` and `npm run build:extension` don't read `.env.local`:
they take `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your shell, and
fall back to the values in `fly.toml`.

Then start the dev server:

```bash
npm run dev
```

### Setting up Supabase

1. Run the SQL files in [`supabase/migrations/`](supabase/migrations) in order
   (SQL editor, or `supabase db push` with the Supabase CLI). They create the
   `user_data` table that holds each user's saved state and the `widget_keys`
   table for the iOS widget.
2. Turn on the **Google** provider under **Authentication → Providers**.
3. Under **Authentication → URL Configuration**, add your app's address
   (for example `http://localhost:5173`) to the redirect URLs. The Chrome
   extension needs one more redirect URL, listed in
   [`extension/README.md`](extension/README.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload |
| `npm test` | Run all tests (Vitest) |
| `npm run test:coverage` | Tests plus coverage, as CI runs them |
| `npm run lint` | oxlint; any warning fails |
| `npx tsc -b` | Type-check the app and tests |
| `npm run build` | Build the web app into `dist/` |
| `npm run build:server` | Build the Express server into `dist-server/` |
| `npm run build:extension` | Build the Chrome extension into `extension/dist/` |
| `npm start` | Run the built server on `PORT` (default 8080) |
| `npm run sync:buddyfarm` | Refresh game data from buddy.farm |

## How it's built

- **App**: React 19, Vite, Zustand and Tailwind CSS, in `src/`. Page components
  are in `src/components/`; the quest, item and Tower logic lives in plain
  TypeScript modules at the top of `src/`, each with its own tests.
- **Saving**: Supabase handles sign-in and stores each user's state in one row.
  The app, your other devices and the Chrome extension all write to that row,
  and changes made in two places at once are merged.
- **Game data**: JSON files in `src/data/`, mostly generated from buddy.farm by
  `npm run sync:buddyfarm`. A GitHub Action runs it weekly and opens a pull
  request when anything changed.
- **Server**: a small Express app in `server/` serves the built site and the
  `/api/widget` endpoint for the iOS widget. It runs on [Fly.io](https://fly.io)
  and every push to `main` deploys it.
- **Chrome extension**: in `extension/`, reusing the app's own logic from `src/`.

[`CLAUDE.md`](CLAUDE.md) has more detail on the architecture and the
development workflow.

## Contributing

Pull requests go to `main` and are squash-merged. CI runs lint, tests with
coverage, and all three builds. New or changed logic needs tests in the same
pull request, and coverage mustn't drop.

## Licence

Copyright (c) 2026 lmuhar. All rights reserved. The code is public so it can be
read, but you may not copy, modify or redistribute it without permission. See
[`LICENSE`](LICENSE).
