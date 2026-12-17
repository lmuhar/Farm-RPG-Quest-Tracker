import { describe, expect, it } from 'vitest';
import { parseInventoryText } from './inventoryText';

// A trimmed copy of what selecting all on the farmrpg.com inventory page and
// pasting gives: page chrome before "Sort Options:", the sort control, one
// block per item (name, flavour text, optional labels, then the quantity),
// and the stats footer.
const PAGE = `
Farm RPG
Chat
Home
Sort Options:
Item Name, Quantity (ASC), Quantity (DESC)
Item Name
Quantity (ASC)
Quantity (DESC)
* Apple
* A crisp red apple.
* 1,234
* Iron
* Used in crafting.
* MAX ON HAND
* Mastery: Grand
* 999
Fishing chevron_down
* Drum
* Found in ponds.
* 12
Inventory Stats
* Fake Item
* 5
`;

describe('parseInventoryText', () => {
  it('reads item names and quantities between the sort header and the stats footer', () => {
    expect(parseInventoryText(PAGE)).toEqual({ Apple: 1234, Iron: 999, Drum: 12 });
  });

  it('returns nothing when the page has no "Sort Options:" header', () => {
    expect(parseInventoryText('Apple\nA crisp red apple.\n5')).toEqual({});
  });

  it('stops at the "Your inventory contains" footer', () => {
    const text = 'Sort Options:\nApple\nRed.\n3\nYour inventory contains 3 items\nIron\n4';
    expect(parseInventoryText(text)).toEqual({ Apple: 3 });
  });

  it('reads to the end when there is no footer', () => {
    expect(parseInventoryText('Sort Options:\nApple\nRed.\n3\nIron\nGrey.\n4')).toEqual({ Apple: 3, Iron: 4 });
  });

  it('drops a half-read item when a category heading interrupts it', () => {
    const text = 'Sort Options:\nApple\nRed.\nFishing chevron_down\nDrum\nPond.\n7';
    expect(parseInventoryText(text)).toEqual({ Drum: 7 });
  });
});
