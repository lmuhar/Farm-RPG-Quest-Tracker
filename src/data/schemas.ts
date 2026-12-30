// Runtime schemas for every game data file in src/data/*.json.
//
// `dataIntegrity.test.ts` checks the checked-in files against these, and
// `scripts/sync-buddyfarm.mjs` checks each file before writing it, so a bad
// buddy.farm sync fails instead of quietly shipping broken data. Keep this
// module free of JSON imports: the sync script loads it with Node's type
// stripping.
import { z } from 'zod';

// buddy.farm names an item it doesn't know yet "Unknown(1506)". A real name
// replaces it later, so one in our data means the sync kept a stale copy.
export const PLACEHOLDER_ITEM = /\bUnknown\(\d+\)/;
export const isPlaceholderName = (name: string): boolean => PLACEHOLDER_ITEM.test(name);

const itemName = z
  .string()
  .trim()
  .min(1, 'empty item name')
  .refine((n) => !isPlaceholderName(n), { error: (issue) => `placeholder item name "${String(issue.input)}"` });
const name = z.string().trim().min(1);
const level = z.int().nonnegative();
const positiveInt = z.int().positive();
const numericId = z.string().regex(/^\d+$/, 'id must be digits');

// "5x Drum; 1x Valve", or "None". Never "".
const ITEM_ENTRY = /^(\d+)x (.+)$/;
export const itemList = z.string().superRefine((value, ctx) => {
  if (value === 'None') return;
  if (value === '') return void ctx.addIssue({ code: 'custom', message: 'empty item list (use "None")' });
  for (const entry of value.split('; ')) {
    const m = entry.match(ITEM_ENTRY);
    if (!m || Number(m[1]) <= 0) ctx.addIssue({ code: 'custom', message: `bad item entry "${entry}"` });
    else if (isPlaceholderName(m[2])) ctx.addIssue({ code: 'custom', message: `placeholder item name "${m[2]}"` });
  }
});

// Quest dates are M/D/YYYY with no leading zeros (as the sync writes them and
// quest cards show them), or "" for quests with no dates.
const questDate = z.string().regex(/^(|([1-9]|1[0-2])\/([1-9]|[12]\d|3[01])\/\d{4})$/, 'bad date: use M/D/YYYY');

export const questSchema = z.strictObject({
  id: numericId,
  name,
  npc: z.string(),
  requiredNpcLevel: level,
  itemsRequired: itemList,
  rewardItems: itemList,
  questline: z.string(),
  startDate: questDate,
  endDate: questDate,
  farmingLv: level,
  fishingLv: level,
  craftingLv: level,
  exploringLv: level,
  towerLv: positiveInt.optional(),
  prereqId: numericId.optional(),
  description: z.string(),
});

export const recipeSchema = z.strictObject({
  // Some older recipes kept an "etl_" prefix from an earlier data source.
  id: z.string().regex(/^(etl_)?\d+$/, 'bad recipe id'),
  name: itemName,
  ingredients: z.array(z.strictObject({ item: itemName, quantity: positiveInt })).min(1),
});

// An object keyed by item name. Keys are checked here, not by z.record, so a
// bad key gets the same message as a bad value.
const keyedByItem = <T extends z.ZodType>(value: T) =>
  z.record(z.string(), value).superRefine((record, ctx) => {
    for (const key of Object.keys(record)) {
      const result = itemName.safeParse(key);
      if (!result.success) ctx.addIssue({ code: 'custom', path: [key], message: result.error.issues[0].message });
    }
  });
const byItem = <T extends z.ZodType>(entry: T) => keyedByItem(z.array(entry).min(1, 'no entries'));

export const itemLocationsSchema = byItem(
  z.strictObject({
    name,
    type: z.enum(['explore', 'fishing', 'mining', 'farming']),
    rate: z.number().positive().optional(),
    // Hand-curated: buddy.farm doesn't list it, so the sync's stale report skips it.
    manual: z.literal(true).optional(),
  }),
);

export const itemSourcesSchema = byItem(
  z.strictObject({
    type: z.enum([
      'shop', 'craft', 'farming', 'production', 'npc', 'wishing-well', 'temple',
      'exchange', 'skill', 'quiz', 'password', 'cards', 'quest',
      'tower', 'community-center', 'locksmith',
    ]),
    label: name,
  }),
);

export const wishingWellSchema = byItem(
  z.strictObject({ item: itemName, chance: z.number().positive().max(100) }),
);

export const itemImagesSchema = keyedByItem(z.string().regex(/^\/img\/\S+$/, 'bad image path'));

export const towerLevelsSchema = z.array(
  z.strictObject({
    level: positiveInt,
    silverCost: positiveInt,
    megaMasteries: level,
    items: z.array(z.strictObject({ item: itemName, quantity: positiveInt })).min(1),
  }),
);

export const towerMasteryItemsSchema = z.array(
  z.strictObject({
    level: positiveInt,
    grandMaster: z.array(itemName).min(1).optional(),
    megaMaster: z.array(itemName),
  }),
);

export const npcsSchema = z.array(z.strictObject({ name, items: z.array(itemName) }));

export const petsSchema = z.array(
  z.strictObject({
    id: positiveInt,
    name,
    cost: level,
    order: level,
    requiredFarmingLevel: level,
    requiredFishingLevel: level,
    requiredCraftingLevel: level,
    requiredExploringLevel: level,
    requiredCookingLevel: level,
    loot: z.record(z.string().regex(/^\d+$/), z.array(itemName)),
  }),
);

export const masteriesSchema = z.array(
  z.strictObject({
    name: itemName,
    difficulty: z.int().min(1).max(10),
    method: z.enum(['crafting', 'fishing', 'exploring', 'farming', 'cooking', 'steelworks', 'mining', 'other']),
    estimated: z.boolean().optional(),
  }),
);

export const locksmithItemsSchema = byItem(
  z.strictObject({ name, type: z.enum(['locksmith', 'grab_bag']), key: name.optional() }),
);

export const towerArtifactsSchema = z.array(
  z.strictObject({
    floor: positiveInt,
    name,
    perkName: name,
    perkType: z.enum(['perk_point', 'gold']),
    description: name,
    notes: name.optional(),
  }),
);

export const dataSchemas = {
  'quests.json': z.array(questSchema),
  'recipes.json': z.array(recipeSchema),
  'item-locations.json': itemLocationsSchema,
  'item-sources.json': itemSourcesSchema,
  'wishing-well.json': wishingWellSchema,
  'item-images.json': itemImagesSchema,
  'tower-levels.json': towerLevelsSchema,
  'tower-mastery-items.json': towerMasteryItemsSchema,
  'npcs.json': npcsSchema,
  'pets.json': petsSchema,
  'masteries.json': masteriesSchema,
  'locksmith-items.json': locksmithItemsSchema,
  'tower-artifacts.json': towerArtifactsSchema,
} as const;

export type DataFile = keyof typeof dataSchemas;

// Every problem in `data`, as "path: message" lines (empty when it's valid).
export function dataProblems(file: DataFile, data: unknown): string[] {
  const result = dataSchemas[file].safeParse(data);
  if (result.success) return [];
  return result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
}

// Throws with the first few problems, for the sync script.
export function assertValidData(file: string, data: unknown, shown = 10): void {
  if (!(file in dataSchemas)) throw new Error(`${file}: no schema in src/data/schemas.ts`);
  const problems = dataProblems(file as DataFile, data);
  if (!problems.length) return;
  const more = problems.length > shown ? `\n  … and ${problems.length - shown} more` : '';
  throw new Error(`${file} failed validation (${problems.length} problems):\n  ${problems.slice(0, shown).join('\n  ')}${more}`);
}
