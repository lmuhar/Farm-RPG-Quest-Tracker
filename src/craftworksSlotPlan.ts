// Plans the Craftworks slots: which recipes to queue, in what order, for the
// app's Craftworks suggestions panel. Pure logic, moved out of the component so
// it can be tested; the extension's own suggestion engine is craftworksSuggest.ts.
import type { Quest } from './types';
import { parseItems, resolveRawIngredients } from './utils';
import recipesData from './data/recipes.json';
import masteriesData from './data/masteries.json';
import { PASSIVE_INPUTS } from './data/passiveMaterials';

export interface Recipe {
  id: string;
  name: string;
  ingredients: { item: string; quantity: number }[];
}

interface Mastery { name: string; difficulty: number; method: string }
const allMasteries = masteriesData as Mastery[];
const cookingItemNames = new Set(
  allMasteries.filter((m) => m.method === 'cooking').map((m) => m.name.toLowerCase())
);

const allRecipes = recipesData as Recipe[];
const builtInRecipeMap = new Map<string, Recipe>(allRecipes.map((r) => [r.name.toLowerCase(), r]));

export interface CraftworksCandidate {
  item: string;
  needed: number;
  have: number;
  deficit: number;
  priority: 'active' | 'nextup' | 'filler';
  isIntermediate: boolean;
  questNames: string[];
  recipe: Recipe;
  anchorMaterial: string | null;
  passiveScore: number;   // 0–1: fraction of raw ingredient qty from passive inputs
  passiveInputs: string[]; // which passive materials this item uses
  componentId: string;       // union-find group key
  feedsInto: string[];       // other candidates that use this as a direct ingredient
  componentMaterials: string[]; // raw mats shared by 2+ items in the same component
}

export interface DirectItem {
  item: string;
  quantity: number;
  label: string;
  priority?: 'active' | 'nextup';
}

export interface CraftworksPlanInput {
  quests: Quest[];
  nextUpQuests: Quest[];
  directItems: DirectItem[];
  inventory: Record<string, number>;
  inventoryMax: number;
  recipeMap: Map<string, Recipe>;
  craftworksSlots: number;
  questlineOnly: boolean;
  noFiller: boolean;
}

// Built-in recipes keyed by lower-cased name, with the user's own crafting
// recipes layered on top.
export function buildCraftworksRecipeMap(
  customRecipes: Record<string, { item: string; quantity: number }[]>,
): Map<string, Recipe> {
  const map = new Map<string, Recipe>(builtInRecipeMap);
  Object.entries(customRecipes).forEach(([item, ings]) => {
    map.set(item.toLowerCase(), { id: 'custom', name: item, ingredients: ings });
  });
  return map;
}

// Every candidate, ingredients before the things they feed, related items
// grouped together. The caller takes the first `craftworksSlots` as the slots.
export function planCraftworksSlots({
  quests, nextUpQuests, directItems, inventory, inventoryMax, recipeMap, craftworksSlots, questlineOnly, noFiller,
}: CraftworksPlanInput): CraftworksCandidate[] {
  const candidateMap = new Map<string, Omit<CraftworksCandidate, 'anchorMaterial' | 'passiveScore' | 'passiveInputs' | 'componentId' | 'feedsInto' | 'componentMaterials'>>();

  const addCandidate = (
    item: string,
    needed: number,
    priority: 'active' | 'nextup' | 'filler',
    questName: string,
    isIntermediate: boolean
  ) => {
    const recipe = recipeMap.get(item.toLowerCase());
    if (!recipe) return;
    if (cookingItemNames.has(item.toLowerCase())) return;
    if (recipe.ingredients.some((ing) => ing.item.toLowerCase() === 'cooking pot')) return;
    const have = inventory[item] ?? 0;
    if (have >= inventoryMax) return;
    const deficit = needed - have;
    if (deficit <= 0) return;

    const existing = candidateMap.get(item);
    if (existing) {
      if (!isIntermediate && questName && !existing.questNames.includes(questName)) {
        existing.questNames.push(questName);
      }
      if (priority === 'active') existing.priority = 'active';
      else if (priority === 'nextup' && existing.priority === 'filler') existing.priority = 'nextup';
      if (needed > existing.needed) {
        existing.needed = needed;
        existing.deficit = needed - existing.have;
      }
    } else {
      candidateMap.set(item, {
        item, needed, have, deficit, priority, isIntermediate,
        questNames: isIntermediate ? [] : questName ? [questName] : [],
        recipe,
      });
    }
  };

  for (const quest of quests) {
    for (const { item, quantity } of parseItems(quest.itemsRequired)) {
      addCandidate(item, quantity, 'active', quest.name, false);
    }
  }

  // nextupRank: item → index of the quest in nextUpQuests (earlier quests = lower rank = higher priority)
  const nextupRankMap = new Map<string, number>();
  for (let qi = 0; qi < nextUpQuests.length; qi++) {
    for (const { item, quantity } of parseItems(nextUpQuests[qi].itemsRequired)) {
      if (!candidateMap.has(item)) {
        addCandidate(item, quantity, 'nextup', nextUpQuests[qi].name, false);
        if (!nextupRankMap.has(item)) nextupRankMap.set(item, qi);
      }
    }
  }

  // Direct items (e.g. mastery targets) — added after quest items so quests take precedence
  for (let di = 0; di < directItems.length; di++) {
    const { item, quantity, label, priority = 'active' } = directItems[di];
    if (!candidateMap.has(item)) {
      addCandidate(item, quantity, priority, label, false);
      if (priority === 'nextup' && !nextupRankMap.has(item)) {
        nextupRankMap.set(item, nextUpQuests.length + di);
      }
    }
  }

  // Pull in craftable intermediate ingredients
  const directCandidates = [...candidateMap.values()];
  for (const c of directCandidates) {
    for (const { item: ing, quantity: ingQty } of c.recipe.ingredients) {
      if (!candidateMap.has(ing)) {
        addCandidate(ing, ingQty * c.deficit, c.priority, '', true);
      }
    }
  }

  // ── Resolve raw ingredients for every candidate ───────────────────────
  const candidateRawMap = new Map<string, Map<string, number>>();
  for (const c of candidateMap.values()) {
    candidateRawMap.set(c.item, resolveRawIngredients(c.item, 1, recipeMap));
  }

  // Passive score helpers
  const passiveScoreOf = (item: string): number => {
    const rawMats = candidateRawMap.get(item);
    if (!rawMats) return 0;
    let passiveQty = 0, totalQty = 0;
    for (const [raw, qty] of rawMats) {
      totalQty += qty;
      if (PASSIVE_INPUTS.has(raw)) passiveQty += qty;
    }
    return totalQty > 0 ? passiveQty / totalQty : 0;
  };

  const passiveInputsOf = (item: string): string[] => {
    const rawMats = candidateRawMap.get(item);
    if (!rawMats) return [];
    return [...rawMats.keys()].filter((r) => PASSIVE_INPUTS.has(r));
  };

  // ── Passive filler: fully passive items to fill remaining slots ───────
  // Skipped when questlineOnly — craftworks should only surface questline items.
  if (!questlineOnly && !noFiller) {
    const questCount = candidateMap.size;
    if (questCount < craftworksSlots) {
      for (const [, recipe] of recipeMap) {
        if (candidateMap.has(recipe.name)) continue;
        const rawMats = resolveRawIngredients(recipe.name, 1, recipeMap);
        const fullyPassive = [...rawMats.keys()].every((r) => PASSIVE_INPUTS.has(r));
        if (!fullyPassive) continue;
        const have = inventory[recipe.name] ?? 0;
        if (have >= inventoryMax) continue;
        candidateMap.set(recipe.name, {
          item: recipe.name,
          needed: inventoryMax,
          have,
          deficit: inventoryMax - have,
          priority: 'filler',
          isIntermediate: false,
          questNames: [],
          recipe,
        });
        candidateRawMap.set(recipe.name, rawMats);
        if (candidateMap.size >= craftworksSlots + 5) break;
      }
    }
  }

  // ── Raw frequency + cluster helpers ──────────────────────────────────
  const rawFreq = new Map<string, number>();
  for (const rawMats of candidateRawMap.values()) {
    for (const raw of rawMats.keys()) {
      rawFreq.set(raw, (rawFreq.get(raw) ?? 0) + 1);
    }
  }

  const clusterScore = (item: string) => {
    const rawMats = candidateRawMap.get(item);
    if (!rawMats) return 0;
    return [...rawMats.keys()].reduce((s, raw) => s + (rawFreq.get(raw) ?? 0), 0);
  };

  const anchorOf = (item: string): string | null => {
    const rawMats = candidateRawMap.get(item);
    if (!rawMats) return null;
    let bestPassive = '', bestPassiveFreq = 1;
    for (const raw of rawMats.keys()) {
      if (!PASSIVE_INPUTS.has(raw)) continue;
      const f = rawFreq.get(raw) ?? 0;
      if (f > bestPassiveFreq) { bestPassiveFreq = f; bestPassive = raw; }
    }
    if (bestPassive) return bestPassive;
    let best = '', bestFreq = 1;
    for (const raw of rawMats.keys()) {
      const f = rawFreq.get(raw) ?? 0;
      if (f > bestFreq) { bestFreq = f; best = raw; }
    }
    return best || null;
  };

  // ── Union-find component grouping ─────────────────────────────────────
  const ufParent = new Map<string, string>();
  const candidateKeys = new Set([...candidateMap.keys()].map((k) => k.toLowerCase()));

  const ufFind = (x: string): string => {
    if (!ufParent.has(x)) ufParent.set(x, x);
    const p = ufParent.get(x)!;
    if (p !== x) { const root = ufFind(p); ufParent.set(x, root); return root; }
    return p;
  };
  const ufUnion = (a: string, b: string) => {
    const ra = ufFind(a), rb = ufFind(b);
    if (ra !== rb) ufParent.set(rb, ra);
  };

  for (const c of candidateMap.values()) ufFind(c.item.toLowerCase());

  // Edge type 1: A is a direct ingredient in B's recipe → same component
  for (const c of candidateMap.values()) {
    for (const { item: ing } of c.recipe.ingredients) {
      if (candidateKeys.has(ing.toLowerCase())) {
        ufUnion(c.item.toLowerCase(), ing.toLowerCase());
      }
    }
  }

  // Edge type 2: items share the same anchor material → same component
  const anchorGroupMap = new Map<string, string[]>();
  for (const c of candidateMap.values()) {
    const a = anchorOf(c.item);
    if (a) {
      if (!anchorGroupMap.has(a)) anchorGroupMap.set(a, []);
      anchorGroupMap.get(a)!.push(c.item.toLowerCase());
    }
  }
  for (const [, members] of anchorGroupMap) {
    for (let i = 1; i < members.length; i++) ufUnion(members[0], members[i]);
  }

  // feedsInto: for each candidate, which other candidates directly use it as ingredient
  const feedsIntoMap = new Map<string, string[]>();
  for (const c of candidateMap.values()) {
    for (const { item: ing } of c.recipe.ingredients) {
      const ingKey = ing.toLowerCase();
      if (candidateKeys.has(ingKey)) {
        if (!feedsIntoMap.has(ingKey)) feedsIntoMap.set(ingKey, []);
        feedsIntoMap.get(ingKey)!.push(c.item);
      }
    }
  }

  // componentMaterials: raw mats shared by 2+ candidates in the same component
  const compRawCount = new Map<string, Map<string, number>>();
  for (const c of candidateMap.values()) {
    const compId = ufFind(c.item.toLowerCase());
    if (!compRawCount.has(compId)) compRawCount.set(compId, new Map());
    const rawMats = candidateRawMap.get(c.item);
    if (rawMats) {
      for (const raw of rawMats.keys()) {
        const m = compRawCount.get(compId)!;
        m.set(raw, (m.get(raw) ?? 0) + 1);
      }
    }
  }
  const componentMaterialsMap = new Map<string, string[]>();
  for (const [compId, rawCount] of compRawCount) {
    componentMaterialsMap.set(
      compId,
      [...rawCount.entries()].filter(([, n]) => n >= 2).map(([r]) => r)
    );
  }

  const allCandidates: CraftworksCandidate[] = [...candidateMap.values()].map((c) => {
    const compId = ufFind(c.item.toLowerCase());
    return {
      ...c,
      anchorMaterial: anchorOf(c.item),
      passiveScore: passiveScoreOf(c.item),
      passiveInputs: passiveInputsOf(c.item),
      componentId: compId,
      feedsInto: feedsIntoMap.get(c.item.toLowerCase()) ?? [],
      componentMaterials: componentMaterialsMap.get(compId) ?? [],
    };
  });

  // ── Topological sort (ingredients before products) ────────────────────
  const itemKeys = new Set(allCandidates.map((c) => c.item.toLowerCase()));
  const visited = new Set<string>();
  const result: CraftworksCandidate[] = [];

  const visit = (c: CraftworksCandidate) => {
    const key = c.item.toLowerCase();
    if (visited.has(key)) return;
    visited.add(key);
    for (const { item: dep } of c.recipe.ingredients) {
      if (itemKeys.has(dep.toLowerCase())) {
        const depCand = allCandidates.find((x) => x.item.toLowerCase() === dep.toLowerCase());
        if (depCand) visit(depCand);
      }
    }
    result.push(c);
  };

  // Sort: component priority first (keeps related items together), then within component
  const priorityOrder = { active: 0, nextup: 1, filler: 2 };
  const compPriorityMap = new Map<string, number>();
  for (const c of allCandidates) {
    const cur = compPriorityMap.get(c.componentId) ?? 999;
    compPriorityMap.set(c.componentId, Math.min(cur, priorityOrder[c.priority]));
  }

  const presorted = [...allCandidates].sort((a, b) => {
    const cpA = compPriorityMap.get(a.componentId) ?? 2;
    const cpB = compPriorityMap.get(b.componentId) ?? 2;
    if (cpA !== cpB) return cpA - cpB;
    // Keep same-component items adjacent
    if (a.componentId !== b.componentId) return a.componentId.localeCompare(b.componentId);
    // Within component: individual priority then nextup quest rank (earlier quest = higher priority)
    const pDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
    if (pDiff !== 0) return pDiff;
    if (a.priority === 'nextup' && b.priority === 'nextup') {
      const rA = nextupRankMap.get(a.item) ?? 999;
      const rB = nextupRankMap.get(b.item) ?? 999;
      if (rA !== rB) return rA - rB;
    }
    if (a.isIntermediate !== b.isIntermediate) return a.isIntermediate ? 1 : -1;
    const aPure = a.passiveScore >= 1;
    const bPure = b.passiveScore >= 1;
    if (aPure !== bPure) return aPure ? -1 : 1;
    return clusterScore(b.item) - clusterScore(a.item);
  });
  for (const c of presorted) visit(c);

  return result;
}
