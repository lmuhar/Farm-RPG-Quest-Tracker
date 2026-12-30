# buddy.farm page fixtures

Real `page-data.json` results recorded from buddy.farm on 30 Dec 2026 for the
tests in `src/data/sync/`. Every list is cut to its first 3 entries (8 for an
item's `dropRatesItems`) to keep them small; nothing else was changed.

- `items.json`: `/i/<slug>` results for Apple, Wooden Box, Wooden Plank, Nails, Carrot and Iron, keyed by slug.
- `quest-listing.json`: three entries of `/quests` (Fake Fishing I, Hot Peppers, The Rocket’s Red Glare XI).
- `quest-page.json`: `/q/the-rocket-s-red-glare-xi`.
- `tower.json`: the `/tower` rewards for levels 1, 2, 101 and 102.

To re-record one, fetch `https://buddy.farm/page-data/<path>/page-data.json`
and keep its `result`, trimmed the same way.
