// Quest descriptions are about a third of quests.json but only show in an
// expanded quest card, so the app bundle leaves them out (see the
// quest-descriptions plugin in vite.config.ts) and loads them on first use.

export type QuestDescriptions = Record<string, string>;

interface RawQuest { id: string; description?: string }

// id → description, skipping quests without one
export function buildDescriptionMap(quests: readonly RawQuest[]): QuestDescriptions {
  const map: QuestDescriptions = {};
  for (const q of quests) if (q.description) map[q.id] = q.description;
  return map;
}

// The quest records without their description field
export function stripDescriptions<T extends RawQuest>(quests: readonly T[]): Omit<T, 'description'>[] {
  return quests.map((q) => {
    const rest: Partial<T> = { ...q };
    delete rest.description;
    return rest as Omit<T, 'description'>;
  });
}

export interface DescriptionLoader {
  // The description if it has already loaded, else undefined
  get(id: string): string | undefined;
  // Whether loading has finished (successfully or not)
  isLoaded(): boolean;
  // Starts loading on the first call; later calls share the same request.
  // Resolves to an empty map if loading fails, so callers never see an error.
  load(): Promise<QuestDescriptions>;
}

export function createDescriptionLoader(fetchAll: () => Promise<QuestDescriptions>): DescriptionLoader {
  let loaded: QuestDescriptions | undefined;
  let pending: Promise<QuestDescriptions> | undefined;
  return {
    get: (id) => loaded?.[id],
    isLoaded: () => loaded !== undefined,
    load() {
      pending ??= fetchAll().then(
        (map) => (loaded = map),
        () => (loaded = {}),
      );
      return pending;
    },
  };
}
