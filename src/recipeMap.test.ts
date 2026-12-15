import { describe, expect, it } from 'vitest';
import { buildRecipeMap } from './recipeMap';

describe('buildRecipeMap', () => {
  it('adds hand-entered recipes under a lower-case key, overriding built-in ones', () => {
    const map = buildRecipeMap({ 'My Thing': [{ item: 'Corn', quantity: 2 }] });
    expect(map.get('my thing')).toEqual({ id: 'custom', name: 'My Thing', ingredients: [{ item: 'Corn', quantity: 2 }] });
    const [key, builtIn] = [...buildRecipeMap({})][0];
    const over = buildRecipeMap({ [builtIn.name]: [{ item: 'Corn', quantity: 1 }] });
    expect(over.get(key)!.ingredients).toEqual([{ item: 'Corn', quantity: 1 }]);
  });
});
