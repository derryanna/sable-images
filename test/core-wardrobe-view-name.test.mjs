import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';
import { ensureSettings, WARDROBE_VIEWS } from '../src/core/settings.js';
import { buildDescribeMessages, parseDescribeAnswer, cleanItemName, cleanDescription, DESCRIBE_PROMPTS } from '../src/core/describe.js';

// ── wardrobe view ──

test('wardrobe view: default, kept when known, repaired when not', () => {
    assert.equal(ensureSettings({}).wardrobe.view, 'big');
    for (const v of WARDROBE_VIEWS) assert.equal(ensureSettings({ sable_images: { wardrobe: { view: v } } }).wardrobe.view, v);
    assert.equal(ensureSettings({ sable_images: { wardrobe: { view: 'huge' } } }).wardrobe.view, 'big');
    assert.equal(ensureSettings({ sable_images: { wardrobe: { view: 3 } } }).wardrobe.view, 'big');
});

test('wardrobe view choices for the menu: all four, the current one ticked', () => {
    const c = W.viewChoices('grid5');
    assert.deepEqual(c.map(o => o.value), ['big', 'grid4', 'grid5', 'list']);
    assert.deepEqual(c.filter(o => o.on).map(o => o.value), ['grid5']);
    assert.ok(c[2].label.startsWith('✓'));
    assert.ok(!c[0].label.startsWith('✓'));
    assert.deepEqual(W.viewChoices('nonsense').filter(o => o.on).map(o => o.value), ['big']);
    assert.deepEqual(W.viewChoices(undefined).filter(o => o.on).map(o => o.value), ['big']);
});

// ── item names from the describing model ──

test('describe prompts ask for a NAME line and keep the description English', () => {
    for (const key of ['detailed', 'simple', 'hair']) {
        assert.match(DESCRIBE_PROMPTS[key], /NAME: /);
        assert.match(DESCRIBE_PROMPTS[key], /Russian, 2-4 words/);
        assert.match(DESCRIBE_PROMPTS[key], /English only/);
    }
    assert.match(buildDescribeMessages({ base64: 'X', category: 'hair' }).messages[0].content, /hairstyle/);
});

test('answer with a name: name and description split', () => {
    assert.deepEqual(parseDescribeAnswer('NAME: Красное платье\nA fitted red satin dress with thin straps.'),
        { name: 'Красное платье', text: 'A fitted red satin dress with thin straps.' });
    // markup, quotes, a trailing period, a "Description:" label, Windows line ends
    assert.deepEqual(parseDescribeAnswer('**Name:** «Серый жилет».\r\nDescription: A fitted grey wool vest over a white shirt.'),
        { name: 'Серый жилет', text: 'A fitted grey wool vest over a white shirt.' });
    // the Russian label is understood too
    assert.equal(parseDescribeAnswer('Название: Чёрные кеды\nBlack canvas sneakers with white soles.').name, 'Чёрные кеды');
});

test('answer with thinking before the name: the preamble is dropped', () => {
    const r = parseDescribeAnswer('Okay, let me look at this.\n\nNAME: Джинсы\nStraight blue denim jeans with a mid rise.');
    assert.deepEqual(r, { name: 'Джинсы', text: 'Straight blue denim jeans with a mid rise.' });
});

test('answer with the name last still gives the description', () => {
    const r = parseDescribeAnswer('Straight blue denim jeans with a mid rise.\nNAME: Джинсы');
    assert.deepEqual(r, { name: 'Джинсы', text: 'Straight blue denim jeans with a mid rise.' });
});

test('answer without a name: exactly the old behaviour', () => {
    const plain = 'A fitted grey wool vest over a white shirt.';
    assert.deepEqual(parseDescribeAnswer(plain), { name: '', text: cleanDescription(plain) });
    const thinking = 'Okay, let me look.\n\nA fitted grey wool vest over a white shirt.';
    assert.deepEqual(parseDescribeAnswer(thinking), { name: '', text: cleanDescription(thinking) });
    assert.deepEqual(parseDescribeAnswer(''), { name: '', text: '' });
    assert.deepEqual(parseDescribeAnswer(undefined), { name: '', text: '' });
});

test('unusable names are dropped, long ones cut at a word', () => {
    assert.equal(cleanItemName('  ***  '), '');
    assert.equal(cleanItemName('12345'), '');
    assert.equal(cleanItemName(''), '');
    const long = cleanItemName('Очень длинное название вещи которое никак не помещается в карточку');
    assert.ok(long.length <= 40 && !long.endsWith(' '));
    assert.ok('Очень длинное название вещи которое никак не помещается в карточку'.startsWith(long));
    assert.deepEqual(parseDescribeAnswer('NAME: ---\nA long black wool coat with brass buttons.'), { name: '', text: 'A long black wool coat with brass buttons.' });
});

test('new item: the model name replaces the prefilled file name, never a typed one', () => {
    assert.equal(W.nameForNewItem({ typed: '1000168888', fileStem: '1000168888', suggested: 'Красное платье' }), 'Красное платье');
    assert.equal(W.nameForNewItem({ typed: '', fileStem: '1000168888', suggested: 'Красное платье' }), 'Красное платье');
    assert.equal(W.nameForNewItem({ typed: 'Моё платье', fileStem: '1000168888', suggested: 'Красное платье' }), 'Моё платье');
    assert.equal(W.nameForNewItem({ typed: '1000168888', fileStem: '1000168888', suggested: '' }), '1000168888');
});

test('re-describe: a different model name is offered, the same or none is not', () => {
    assert.equal(W.renameOffer({ name: '1000168888' }, 'Красное платье'), 'Красное платье');
    assert.equal(W.renameOffer({ name: 'Красное платье' }, ' Красное платье '), '');
    assert.equal(W.renameOffer({ name: 'x' }, ''), '');
    assert.equal(W.renameOffer({ name: 'x' }, undefined), '');
});

// ── own describing instruction, note depth ──
import { customDescribePrompt, defaultDescribePrompt, describeLimits as limits2 } from '../src/core/describe.js';
import { injectionDepth } from '../src/core/wardrobe.js';

test('own describing instruction replaces the built-in one and loosens the limits', () => {
    const w = { describePromptOutfit: '  List the garments.  ', describePromptHair: '' };
    assert.equal(customDescribePrompt(w, 'top'), 'List the garments.');
    assert.equal(customDescribePrompt(w, 'hair'), '');
    const own = buildDescribeMessages({ base64: 'X', category: 'top', customPrompt: customDescribePrompt(w, 'top') });
    assert.equal(own.messages[0].content, 'List the garments.');
    assert.equal(own.maxTokens, 600);
    assert.equal(buildDescribeMessages({ base64: 'X', category: 'hair', customPrompt: '' }).messages[0].content, defaultDescribePrompt('hair'));
    assert.equal(limits2('hair').maxLen, 250);
    const long = 'A red dress. ' + 'It has many small details on it. '.repeat(30);
    assert.ok(cleanDescription(long, 'full', 'detailed').length <= 600);
    assert.ok(cleanDescription(long, 'full', 'detailed', true).length > 600);
    assert.ok(parseDescribeAnswer('NAME: Платье\n' + long, 'full', 'detailed', true).text.length > 600);
});

test('note depth is a whole number from 0 to 50', () => {
    assert.equal(injectionDepth({}), 0);
    assert.equal(injectionDepth({ injectDepth: '4' }), 4);
    assert.equal(injectionDepth({ injectDepth: -3 }), 0);
    assert.equal(injectionDepth({ injectDepth: 999 }), 50);
    assert.equal(injectionDepth({ injectDepth: 'x' }), 0);
});

import { wornCount, addItem, toggleItem } from '../src/core/wardrobe.js';
test('worn count adds both figures of the open chat', () => {
    const w = { items: [], activeOutfits: {} };
    const a = addItem(w, { name: 'a', category: 'full' }), b = addItem(w, { name: 'b', category: 'hair' }), c = addItem(w, { name: 'c', category: 'hair' });
    assert.equal(wornCount(w, 'Mira'), 0);
    toggleItem(w, 'Mira', 'bot', a.id); toggleItem(w, 'Mira', 'bot', b.id); toggleItem(w, 'Mira', 'user', c.id);
    assert.equal(wornCount(w, 'Mira'), 3);
    assert.equal(wornCount(w, 'Other'), 0);
    assert.equal(wornCount(w, ''), 0);
    assert.equal(wornCount({ ...w, wardrobeEnabled: false }, 'Mira'), 0);
});

import { wornFirst, ownerForTab, USER_OWNER as ME } from '../src/core/wardrobe.js';
test('worn things come first, the rest keep their order; a new thing belongs to the tab it is added from', () => {
    const w = { items: [], activeOutfits: {} };
    const a = addItem(w, { name: 'a', category: 'top' }), b = addItem(w, { name: 'b', category: 'hair' }), c = addItem(w, { name: 'c', category: 'shoes' });
    assert.deepEqual(wornFirst(w.items, w, 'Mira', 'bot').map(o => o.name), ['a', 'b', 'c']);
    toggleItem(w, 'Mira', 'bot', c.id); toggleItem(w, 'Mira', 'bot', b.id);
    assert.deepEqual(wornFirst(w.items, w, 'Mira', 'bot').map(o => o.name), ['b', 'c', 'a']);
    assert.deepEqual(wornFirst(w.items, w, 'Mira', 'user').map(o => o.name), ['a', 'b', 'c']);
    assert.equal(ownerForTab('user', 'Mira'), ME);
    assert.equal(ownerForTab('bot', ' Mira '), 'Mira');
    assert.equal(ownerForTab('bot', ''), '');
});
