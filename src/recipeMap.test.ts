import { describe, expect, it } from 'vitest';
import recipesData from './data/recipes.json';
import { allRecipes, buildRecipeMap, recipeByName } from './recipeMap';

describe('built-in recipes', () => {
  it('lists recipes.json and keys each one by its lower-cased name', () => {
    expect(allRecipes).toBe(recipesData);
    expect(recipeByName.size).toBeGreaterThan(0);
    for (const [key, recipe] of recipeByName) expect(key).toBe(recipe.name.toLowerCase());
  });
});

describe('buildRecipeMap', () => {
  it('starts from the built-in recipes and adds new custom ones without changing them', () => {
    const map = buildRecipeMap({ 'Brand New Thing': [{ item: 'Wood', quantity: 1 }] });
    expect(map.size).toBe(recipeByName.size + 1);
    expect(map.get('brand new thing')?.name).toBe('Brand New Thing');
    expect(recipeByName.has('brand new thing')).toBe(false);
  });

  it('adds hand-entered recipes under a lower-case key, overriding built-in ones', () => {
    const map = buildRecipeMap({ 'My Thing': [{ item: 'Corn', quantity: 2 }] });
    expect(map.get('my thing')).toEqual({ id: 'custom', name: 'My Thing', ingredients: [{ item: 'Corn', quantity: 2 }] });
    const [key, builtIn] = [...buildRecipeMap({})][0];
    const over = buildRecipeMap({ [builtIn.name]: [{ item: 'Corn', quantity: 1 }] });
    expect(over.get(key)!.ingredients).toEqual([{ item: 'Corn', quantity: 1 }]);
  });
});
