import { describe, expect, it } from 'vitest';
import { staleDataMarkdown, staleLocations, staleRecipes } from './staleData';

describe('staleLocations', () => {
  const local = {
    Drum: [{ name: 'Small Pond' }, { name: 'Farm Pond' }],
    'Gold Peas': [{ name: 'Farm', manual: true }],
    Iron: [{ name: 'Mount Banon' }],
    Gone: [{ name: 'Lake Tempest' }],
  };

  it('reports untagged locations buddy.farm no longer lists for the item', () => {
    const upstream = new Map<string, string[] | null>([
      ['Drum', ['Small Pond']],
      ['Gold Peas', []],
      ['Iron', ['Mount Banon']],
    ]);
    expect(staleLocations(local, upstream)).toEqual([{ item: 'Drum', location: 'Farm Pond' }]);
  });

  it('reports every untagged location of an item with no buddy.farm page', () => {
    const upstream = new Map([['Gone', null], ['Gold Peas', null]]);
    expect(staleLocations(local, upstream)).toEqual([{ item: 'Gone', location: 'Lake Tempest', noPage: true }]);
  });

  it('skips items that were not checked', () => {
    expect(staleLocations(local, new Map())).toEqual([]);
  });

  it('reports every location of an item buddy.farm lists none for, sorted', () => {
    const upstream = new Map([['Gone', []], ['Drum', []]]);
    expect(staleLocations(local, upstream)).toEqual([
      { item: 'Drum', location: 'Farm Pond' },
      { item: 'Drum', location: 'Small Pond' },
      { item: 'Gone', location: 'Lake Tempest' },
    ]);
  });
});

describe('staleRecipes', () => {
  const recipes = [{ name: 'Milk Carton' }, { name: 'Twine' }, { name: 'Old Name' }, { name: 'Unchecked' }];

  it('reports recipes whose page is gone or no longer a recipe, sorted', () => {
    const pages = new Map([['Twine', true], ['Old Name', null], ['Milk Carton', false]]);
    expect(staleRecipes(recipes, pages)).toEqual([
      { name: 'Milk Carton', reason: 'not a recipe' },
      { name: 'Old Name', reason: 'no page' },
    ]);
  });

  it('reports nothing when every checked recipe still exists', () => {
    expect(staleRecipes(recipes, new Map([['Twine', true]]))).toEqual([]);
  });
});

describe('staleDataMarkdown', () => {
  it('is empty when nothing is stale', () => {
    expect(staleDataMarkdown([], [])).toBe('');
  });

  it('lists stale locations and recipes in tables, escaping markdown', () => {
    const md = staleDataMarkdown(
      [{ item: 'Grab Bag [01]', location: 'Forest|Pond' }, { item: 'Gone', location: 'Lake', noPage: true }],
      [{ name: 'Old Name', reason: 'no page' }, { name: 'Milk Carton', reason: 'not a recipe' }],
    );
    expect(md).toContain('### Local data buddy.farm no longer has (4)');
    expect(md).toContain('| Grab Bag \\[01\\] | Forest\\|Pond |');
    expect(md).toContain('| Gone (no buddy.farm page) | Lake |');
    expect(md).toContain('| Old Name | no buddy.farm page (renamed or removed?) |');
    expect(md).toContain('| Milk Carton | no longer craftable or cookable |');
  });

  it('leaves out an empty table', () => {
    expect(staleDataMarkdown([], [{ name: 'X', reason: 'no page' }])).not.toContain('Drop location');
    expect(staleDataMarkdown([{ item: 'A', location: 'B' }], [])).not.toContain('| Recipe |');
  });
});
