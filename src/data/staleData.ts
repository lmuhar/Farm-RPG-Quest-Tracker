// Local game data that buddy.farm no longer has. The sync adds and corrects
// entries but never deletes them, so `scripts/sync-buddyfarm.mjs` reports
// these instead, for a person to check. Plain functions with no imports: the
// sync script loads this file with Node's type stripping.

export interface LocalLocation { name: string; manual?: boolean }
export interface StaleLocation { item: string; location: string; noPage?: true }

// Drop locations in item-locations.json that buddy.farm doesn't list for the
// item any more. `upstream` maps each checked item to the location names its
// buddy.farm page lists, or to null when the item has no page (renamed or
// removed), which reports all its locations. Unchecked items are skipped, and
// entries tagged `manual: true` are hand-curated and never reported.
export function staleLocations(
  local: Record<string, LocalLocation[]>,
  upstream: Map<string, string[] | null>,
): StaleLocation[] {
  const out: StaleLocation[] = [];
  for (const [item, locations] of Object.entries(local)) {
    const listed = upstream.get(item);
    if (listed === undefined) continue;
    for (const l of locations) {
      if (l.manual || listed?.includes(l.name)) continue;
      out.push(listed ? { item, location: l.name } : { item, location: l.name, noPage: true });
    }
  }
  return out.sort((a, b) => a.item.localeCompare(b.item) || a.location.localeCompare(b.location));
}

export interface StaleRecipe { name: string; reason: 'no page' | 'not a recipe' }

// Recipes in recipes.json that buddy.farm no longer has: the item's page is
// gone (often a rename, which leaves the old recipe behind next to the new
// one), or it's no longer craftable or cookable. `pages` maps an item name to
// `true` when buddy.farm has it as a recipe, `false` when its page has no
// recipe, and `null` when there's no page; names not in the map weren't
// checked and are skipped.
export function staleRecipes(
  recipes: { name: string }[],
  pages: Map<string, boolean | null>,
): StaleRecipe[] {
  const out: StaleRecipe[] = [];
  for (const { name } of recipes) {
    const page = pages.get(name);
    if (page === null) out.push({ name, reason: 'no page' });
    else if (page === false) out.push({ name, reason: 'not a recipe' });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const mdCell = (text: string) => text.replace(/[|[\]<]/g, '\\$&');

// Markdown section for the sync PR's description, or '' when nothing is stale.
export function staleDataMarkdown(locations: StaleLocation[], recipes: StaleRecipe[]): string {
  if (!locations.length && !recipes.length) return '';
  const lines = [
    `### Local data buddy.farm no longer has (${locations.length + recipes.length})`,
    '',
    'The sync never deletes these. Remove each one that is out of date, or tag a',
    'hand-curated drop location with `"manual": true` in item-locations.json.',
  ];
  if (locations.length) {
    lines.push('', '| Item | Drop location |', '| --- | --- |');
    for (const l of locations) {
      lines.push(`| ${mdCell(l.item)}${l.noPage ? ' (no buddy.farm page)' : ''} | ${mdCell(l.location)} |`);
    }
  }
  if (recipes.length) {
    lines.push('', '| Recipe | Why |', '| --- | --- |');
    for (const r of recipes) lines.push(`| ${mdCell(r.name)} | ${r.reason === 'no page' ? 'no buddy.farm page (renamed or removed?)' : 'no longer craftable or cookable'} |`);
  }
  return lines.join('\n');
}
