// recipes.json merged with the recipes the user added by hand, keyed by
// lower-case item name. Shared by the Dashboard and the widget server.
import recipesData from './data/recipes.json';
import type { ParsedItem } from './types';

export interface Recipe { id: string; name: string; ingredients: { item: string; quantity: number }[] }

const builtIn = new Map((recipesData as Recipe[]).map((r) => [r.name.toLowerCase(), r]));

export function buildRecipeMap(custom: Record<string, ParsedItem[]>): Map<string, Recipe> {
  const map = new Map(builtIn);
  for (const [item, ingredients] of Object.entries(custom)) {
    map.set(item.toLowerCase(), { id: 'custom', name: item, ingredients });
  }
  return map;
}
