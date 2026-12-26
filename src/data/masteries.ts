import masteriesData from './masteries.json';

// One entry per masterable item. `estimated` marks a difficulty that was guessed
// rather than read from the game.
export interface Mastery { name: string; difficulty: number; method: string; estimated?: boolean }

export const allMasteries = masteriesData as Mastery[];
