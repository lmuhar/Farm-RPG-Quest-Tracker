import questsData from './quests.json';
import type { Quest } from '../types';

// Every quest, typed once. Import this rather than casting quests.json in each module.
export const allQuests = questsData as Quest[];
