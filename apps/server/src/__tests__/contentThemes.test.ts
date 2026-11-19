import { describe, expect, it } from 'vitest';
import { contentThemes, themeLines, themesOfContainers, type ThemedThing } from '../services/contentThemes.js';
import { themesText } from '../services/labelSummary.js';
import { containerSubtreeIds } from '../services/containers.js';
import { testApp } from './helpers.js';

const thing = (name: string, group: string | null, category: string | null = null, groupCode = group ? group.slice(0, 3).toUpperCase() : null): ThemedThing => ({ name, group, category, groupCode });
const many = (n: number, group: string, category: string | null) => Array.from({ length: n }, (_, i) => thing(`${category ?? group} ${i + 1}`, group, category));

describe('the theme of a container, from the categories of what is in it', () => {
  it('uses the group when two of its categories are present, and calls it the main theme when it is most of the contents', () => {
    const t = contentThemes([...many(5, 'Fasteners', 'Screws & bolts'), ...many(3, 'Fasteners', 'Nuts'), ...many(2, 'Lighting', 'Light bulbs'), thing('Old coins', null)]);
    expect(t.themes.map((x) => [x.label, x.level, x.count])).toEqual([['Fasteners', 'group', 8], ['Light bulbs', 'category', 2]]);
    expect(t.themes[0]!.parts).toEqual([{ label: 'Screws & bolts', count: 5 }, { label: 'Nuts', count: 3 }]);
    expect(t.main?.label).toBe('Fasteners');
    expect(t.loose).toEqual(['Old coins']);
    expect(t.total).toBe(11);
  });

  it('uses the category itself when it is the only one of its group', () => {
    const t = contentThemes(many(4, 'Electronics', 'Resistors'));
    expect(t.themes).toHaveLength(1);
    expect(t.main).toMatchObject({ label: 'Resistors', level: 'category', count: 4 });
  });

  it('has no main theme without a majority, and none from a catch-all group', () => {
    const half = contentThemes([...many(2, 'Tools', 'Drill bits'), ...many(2, 'Lighting', 'Light bulbs')]);
    expect(half.main).toBeNull();
    expect(half.themes.map((x) => x.label)).toEqual(['Drill bits', 'Light bulbs']);
    const misc = contentThemes([thing('Mystery box', 'Unsorted', null, 'MISC'), thing('Kit', 'Unsorted', 'Mixed kits', 'MISC'), thing('Bulb', 'Lighting', 'Light bulbs')]);
    expect(misc.themes.map((x) => x.label)).toEqual(['Light bulbs']);
    expect(misc.main).toBeNull();
    expect(misc.loose).toEqual(['Mystery box', 'Kit']);
  });

  it('counts things filed under the group itself with that group', () => {
    const t = contentThemes([thing('Access panel', 'Household'), ...many(2, 'Household', 'Cleaning')]);
    expect(t.themes[0]).toMatchObject({ label: 'Household', level: 'group', count: 3, parts: [{ label: 'Cleaning', count: 2 }] });
  });

  it('tells the model which theme leads and what it is made of', () => {
    const t = contentThemes([...many(5, 'Fasteners', 'Screws & bolts'), ...many(3, 'Fasteners', 'Nuts'), ...many(2, 'Lighting', 'Light bulbs'), thing('Old coins', null)]);
    expect(themesText(t)).toBe([
      "Themes, from the owner's categories:",
      '- MAIN THEME: Fasteners (8 of 11 things), made up of Screws & bolts 5, Nuts 3',
      '- Light bulbs (2 of 11 things)',
      '- in no theme: 1 thing',
    ].join('\n'));
    expect(themesText(contentThemes([thing('Old coins', null)]))).toBeNull();
  });

  it('lists themes of two or more things for the plain label, leaving out one that repeats the name', () => {
    const t = contentThemes([...many(5, 'Fasteners', 'Screws & bolts'), ...many(3, 'Fasteners', 'Nuts'), ...many(2, 'Lighting', 'Light bulbs'), thing('Glue', 'Materials & supplies', 'Glue & sealant')]);
    expect(themeLines(t)).toEqual([{ text: 'Fasteners', count: 8 }, { text: 'Light bulbs', count: 2 }]);
    expect(themeLines(t, { skip: ['fasteners'] })).toEqual([{ text: 'Light bulbs', count: 2 }]);
  });
});

describe('themes read from the database', () => {
  it('follows the category list: sibling categories become their group, on the label too', async () => {
    const t = await testApp();
    const box = (await t.api('POST', '/api/containers', { name: 'Crate 9', kind: 'crate' })).body;
    const inner = (await t.api('POST', '/api/containers', { name: 'Bag', kind: 'bag', parent_id: box.id })).body;
    const add = (name: string, category_code: string | null, container_id = box.id) => t.api('POST', '/api/items', { name, quantity: 1, container_id, ...(category_code ? { category_code } : {}) });
    await add('GU10 warm white', 'BULB'); await add('E27 filament', 'BULB'); await add('Downlight', 'LIGHT', inner.id);
    await add('Wago 221', 'TERM'); await add('Old coins', null);
    const themes = themesOfContainers(t.ctx.db, containerSubtreeIds(t.ctx.db, box.id));
    expect(themes.themes.map((x) => [x.label, x.count])).toEqual([['Lighting', 3], ['Wire connectors', 1]]);
    expect(themes.main?.label).toBe('Lighting');
    const fields = (await t.api('GET', `/api/labels/container/${box.id}/fields`)).body.fields;
    const texts = fields.contents.map((c: any) => `${c.text}${c.qty ? ' ' + c.qty : ''}`);
    expect(texts).toContain('Lighting');
    expect(texts).toContain('Wago 221');
    expect(texts.indexOf('Lighting')).toBeLessThan(texts.indexOf('Wago 221'));
    expect(texts).not.toContain('Wire connectors'); // a theme of one thing is just that thing
    await t.close();
  });
});
