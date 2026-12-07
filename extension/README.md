# Farm RPG Quest Tracker — Chrome extension

Adds **have / need** badges for your active quests to Farm RPG's Inventory page,
item pages and Craftworks, and keeps the tracker's inventory up to date as you
browse. It only reads the pages; it never clicks anything or sends anything to
Farm RPG.

- **Orange** `412 / 1,000`: you're short. **Green** `✓ 1,200 / 1,000`: you have enough.
  **Purple**: mostly needed to hold for STARMAPS / PAMRATS.
- Tap a badge for which quests need it. Counting matches the tracker's
  STARMAPS & PAMRATS page (held items count the larger amount, not the sum,
  plus anything crafting would use up).
- The **Inventory** page, **item pages** and **Craftworks** send the counts
  that changed in the game since the extension last saw them. A count you
  type into the tracker yourself stays until that item's count changes in the
  game. **Sync now** sends everything the page shows instead (on the
  Inventory page that replaces the whole inventory, like the bookmarklet).
  The tracker app picks the change up when you switch back to it.
- On **Craftworks**, a slot whose Inventory line is red (the item is full)
  gets a suggestion for what to craft instead: something your active quests
  still need (directly or as a part of something they need), made in the
  Workshop, and not already on the list (even if you don't have the
  ingredients yet, so you know what to farm for). Each full slot gets a different item, furthest
  from done first.
- The **Mastery** page sends your mastery levels and progress counts, merged
  into what's saved the same way as the mastery bookmarklet (items not on the
  page are left alone). It gets no badges.
- The **Help Needed** page marks its Active and Special Requests as active in
  the tracker, and the **Completed Requests** page (Request Totals →
  Requests Completed) marks every quest it lists as completed. A quest the
  tracker already has as completed is never moved back to active, and quests
  not on the page are left as they are. A quest the game lists under an id
  the tracker doesn't have (e.g. a re-release) counts as the tracker's quest
  with the same name; one with no match is skipped.
- The dot in the top-right corner opens a small panel: sync status, active
  quests, items still short, the last change sent, and **Sync now**.

The bookmarklet and paste import in the tracker's Settings still work for when
the extension isn't around.

## Install

1. Download the latest build from the tracker app:
   `https://farm-rpg-tracker.fly.dev/extension.zip` (or build it yourself:
   `npm ci && npm run build:extension`, which writes `extension/dist`).
2. Unzip it.
3. In Chrome open `chrome://extensions`, turn on **Developer mode**, click
   **Load unpacked** and pick the unzipped folder.
4. Open farmrpg.com, click the dot in the top-right corner and **Sign in with
   Google** using the account you use for the tracker.

## Updates

Chrome doesn't update unpacked extensions by itself, so the extension checks
the tracker app for a newer build about once an hour (and on **Sync now**).
When there is one, the dot gets a blue ring and the panel shows **Update
available · Download**. Download the zip, unzip it over your extension folder
and click the reload arrow on the extension's card in `chrome://extensions`.

Each build has an id (a hash of its code, shown at the bottom of the panel).
The app's Docker build runs `npm run build:extension` and serves
`extension/release/extension.zip` and `extension.json` from its `dist/`, so a
deploy is what publishes a new version. `EXTENSION_APP_URL` overrides the app
address, which otherwise comes from `fly.toml`'s app name.

## One-time Supabase setting

Google sign-in from the extension returns to the extension's own address, which
Supabase has to allow:

1. Supabase dashboard → your project → **Authentication** → **URL Configuration**.
2. Under **Redirect URLs**, add
   `https://hfjjmfnbflfdnpeajpjhlloaainanpha.chromiumapp.org/**`
3. Save.

The extension ID (`hfjjmfnbflfdnpeajpjhlloaainanpha`) is fixed by the `key` in
`manifest.json`, so this address doesn't change between builds or computers.

## How it fits together

- `src/content.ts` runs on farmrpg.com: reads counts, draws badges and the panel.
- `src/background.ts` signs in to the tracker's Supabase and reads/writes the
  same `user_data` row the app uses, changing only `inventory`.
- `src/needs.ts` works out the numbers using the app's own code in `../src`.
- `build.mjs` bundles it with rolldown into `dist/`.
