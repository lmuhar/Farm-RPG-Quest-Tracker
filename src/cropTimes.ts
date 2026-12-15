// Crop grow times, shared by the app's store and the widget server (no React
// or zustand here, so server code can import it).

// Crop grow times with every Farm Supply speed perk (80% off base time), in
// minutes. Tower floor 10's Enriched Soil perk takes off another 10% of base
// time, halving these — see cropTimesForTower.
const farmSupplyCropTimes = [
  { item: 'Peppers',      growMinutes: 0.183 },   // ~11 secs
  { item: 'Gold Peppers', growMinutes: 0.183 },
  { item: 'Carrot',       growMinutes: 0.383 },   // ~23 secs
  { item: 'Gold Carrot',  growMinutes: 0.383 },
  { item: 'Peas',         growMinutes: 0.583 },   // ~35 secs
  { item: 'Gold Peas',    growMinutes: 0.583 },
  { item: 'Cucumber',   growMinutes: 0.783 },   // ~47 secs
  { item: 'Eggplant',   growMinutes: 1 },
  { item: 'Radish',     growMinutes: 2 },
  { item: 'Onion',      growMinutes: 3 },
  { item: 'Hops',       growMinutes: 4 },
  { item: 'Potato',     growMinutes: 5 },
  { item: 'Tomato',     growMinutes: 6 },
  { item: 'Leek',       growMinutes: 12 },
  { item: 'Mushroom',   growMinutes: 18 },
  { item: 'Watermelon', growMinutes: 24 },
  { item: 'Corn',       growMinutes: 38.4 },    // 38m 24s
  { item: 'Sugar Cane', growMinutes: 90 },
  { item: 'Cabbage',    growMinutes: 96 },
  { item: 'Pine Tree',  growMinutes: 96 },
  { item: 'Pumpkin',    growMinutes: 144 },
  { item: 'Wheat',      growMinutes: 288 },     // 4h 48m
  { item: 'Broccoli',   growMinutes: 576 },     // 9h 36m
  { item: 'Cotton',     growMinutes: 1152 },    // 19h 12m
  { item: 'Sunflower',  growMinutes: 1728 },    // 1d 4h 48m
  { item: 'Beet',       growMinutes: 2592 },    // 1d 19h 12m
  { item: 'Rice',       growMinutes: 2880 },    // 2d
];
const knownCrops = new Set(farmSupplyCropTimes.map((c) => c.item));

export const ENRICHED_SOIL_FLOOR = 10;

// Grow times for a tower level: once Enriched Soil (floor 10) is unlocked the
// total reduction goes from 80% to 90% of base time, i.e. every crop grows in
// half the time.
export function cropTimesForTower(towerLevel: number): { item: string; growMinutes: number }[] {
  const factor = towerLevel >= ENRICHED_SOIL_FLOOR ? 0.5 : 1;
  return farmSupplyCropTimes.map((c) => ({ item: c.item, growMinutes: Math.round(c.growMinutes * factor * 10000) / 10000 }));
}

// Known crops always take their time from the tower level (older saves stored
// whichever default was current at the time); only custom crops are kept as saved.
export function mergeCropTimes(
  saved: { item: string; growMinutes: number }[],
  towerLevel: number,
): { item: string; growMinutes: number }[] {
  // Migrate old "Beets" → "Beet" to match quest item names
  const custom = saved
    .map((c) => c.item === 'Beets' ? { ...c, item: 'Beet' } : c)
    .filter((c) => !knownCrops.has(c.item));
  return [...cropTimesForTower(towerLevel), ...custom];
}
