// Release 0.9.0 (comfort plan, release 1): the pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureSettings, SETTINGS_KEY, WARDROBE_DEFAULTS } from '../src/core/settings.js';
import { filterItems, needsDescriptionChoice } from '../src/core/wardrobe.js';
import { importFromSlay } from '../src/core/migrate.js';

test('a fresh install shows the wardrobe button in the chat', () => {
    const s = ensureSettings({});
    assert.equal(s.wardrobe.showFloatingBtn, true);
});

test('a stored choice about the chat button is never replaced', () => {
    const off = ensureSettings({ [SETTINGS_KEY]: { wardrobe: { showFloatingBtn: false } } });
    assert.equal(off.wardrobe.showFloatingBtn, false);
    const on = ensureSettings({ [SETTINGS_KEY]: { wardrobe: { showFloatingBtn: true } } });
    assert.equal(on.wardrobe.showFloatingBtn, true);
});

test('search: by a part of the name, any letter case, inside the open section', () => {
    const items = [
        { id: 'a', name: 'Red dress', category: 'full' },
        { id: 'b', name: 'RED scarf', category: 'accessories' },
        { id: 'c', name: 'Blue coat', category: 'full' },
        { id: 'd', name: 'Hidden red hat', category: 'accessories', hidden: true },
    ];
    assert.deepEqual(filterItems(items, { query: ' red ' }).map(o => o.id).sort(), ['a', 'b']);
    assert.deepEqual(filterItems(items, { query: 'red', category: 'full' }).map(o => o.id), ['a']);
    assert.deepEqual(filterItems(items, { query: 'red', showHidden: true }).map(o => o.id).sort(), ['a', 'b', 'd']);
    assert.equal(filterItems(items, { query: 'green' }).length, 0);
});

test('search: an empty field gives the whole list back, a nameless item is only hidden by a search', () => {
    const items = [{ id: 'a', name: 'Red dress' }, { id: 'b' }];
    assert.equal(filterItems(items, { query: '' }).length, 2);
    assert.equal(filterItems(items, { query: '   ' }).length, 2);
    assert.equal(filterItems(items).length, 2);
    assert.deepEqual(filterItems(items, { query: 'dress' }).map(o => o.id), ['a']);
});

test('the question about an item without a description: asked by default, silent when turned off', () => {
    const item = { id: 'a', name: 'Coat', category: 'top' };
    const base = { items: [item], activeOutfits: {} };
    assert.equal(WARDROBE_DEFAULTS.askUndescribed, true);
    assert.equal(needsDescriptionChoice({ ...base }, 'Mira', 'bot', item), true);
    assert.equal(needsDescriptionChoice({ ...base, askUndescribed: true }, 'Mira', 'bot', item), true);
    assert.equal(needsDescriptionChoice({ ...base, askUndescribed: false }, 'Mira', 'bot', item), false);
    assert.equal(needsDescriptionChoice({ ...base }, 'Mira', 'bot', { ...item, description: 'a grey coat' }), false);
});

test('settings from before this version get the question switched on', () => {
    const s = ensureSettings({ [SETTINGS_KEY]: { wardrobe: { items: [], autoDescribe: false } } });
    assert.equal(s.wardrobe.askUndescribed, true);
    assert.equal(s.wardrobe.autoDescribe, false);
});

test('an import from the older extension keeps its own choice about the chat button', () => {
    assert.equal(importFromSlay({}, { showFloatingBtn: false }).wardrobe.showFloatingBtn, false);
    assert.equal(importFromSlay({}, { showFloatingBtn: true }).wardrobe.showFloatingBtn, true);
});
