// What to put in a Craftworks slot whose item is full (the game shows its
// Inventory line in red). Suggests items crafted in the Workshop that
// your active quests still need, directly or as a part of something they need,
// that you have the ingredients to craft at least once, and that aren't
// already on the Craftworks list. Furthest from done comes first.
// Shared with the Chrome extension, so no React or DOM here.
import recipesData from './data/recipes.json';
import masteriesData from './data/masteries.json';
import type { ItemNeed } from './itemNeeds';

type Ingredient = { item: string; quantity: number };
const recipeList = recipesData as { id: string; name: string; ingredients: Ingredient[] }[];
const recipes = new Map<string, Ingredient[]>(recipeList.map((r) => [r.name, r.ingredients]));
const recipeIds = new Map(recipeList.map((r) => [r.name, r.id]));

// The game's item id (recipe ids are item ids), for linking to item.php
export const craftItemId = (item: string) => recipeIds.get(item);
// Craftworks only runs Workshop recipes: not cooking or steelworks
const notWorkshop = new Set(
  (masteriesData as { name: string; method: string }[])
    .filter((m) => m.method === 'cooking' || m.method === 'steelworks')
    .map((m) => m.name),
);

export function isWorkshopCraft(item: string): boolean {
  const recipe = recipes.get(item);
  return !!recipe && !notWorkshop.has(item) && !recipe.some((i) => i.item === 'Cooking Pot');
}

export interface CraftSuggestion {
  item: string;
  short: number;       // how many more the quests need
  need: number;        // how many they need in total
  forItems: string[];  // the quest items it ends up in (empty when a quest asks for it directly)
}

export function craftworksSuggestions(
  needs: Map<string, ItemNeed>,
  inventory: Record<string, number>,
  onList: Set<string>,
  limit = 3,
): CraftSuggestion[] {
  const found = new Map<string, CraftSuggestion>();
  // What's left of each item once the quests' own needs are set aside
  const spare = new Map<string, number>();
  const avail = (item: string) => {
    if (!spare.has(item)) spare.set(item, Math.max(0, (inventory[item] ?? 0) - (needs.get(item)?.need ?? 0)));
    return spare.get(item)!;
  };
  const add = (item: string, short: number, need: number, top: string) => {
    const s = found.get(item) ?? { item, short: 0, need: 0, forItems: [] };
    s.short += short;
    s.need += need;
    if (top !== item && !s.forItems.includes(top)) s.forItems.push(top);
    found.set(item, s);
  };
  const visit = (item: string, qty: number, top: string, depth: number) => {
    if (depth > 0) {
      const use = Math.min(avail(item), qty);
      spare.set(item, avail(item) - use);
      if (use >= qty) return;
      add(item, qty - use, qty, top);
      qty -= use;
    }
    if (depth > 6 || !isWorkshopCraft(item)) return;
    for (const ing of recipes.get(item)!) visit(ing.item, ing.quantity * qty, top, depth + 1);
  };
  for (const [item, n] of needs) {
    const short = n.need - n.have;
    if (short <= 0) continue;
    add(item, short, n.need, item);
    visit(item, short, item, 0);
  }

  const canCraftOnce = (item: string) => recipes.get(item)!.every((i) => (inventory[i.item] ?? 0) >= i.quantity);
  return [...found.values()]
    .filter((s) => isWorkshopCraft(s.item) && !onList.has(s.item) && canCraftOnce(s.item))
    .sort((a, b) => b.short / b.need - a.short / a.need || b.short - a.short || a.item.localeCompare(b.item))
    .slice(0, limit);
}
