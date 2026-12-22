// The fixes of the audit of 22 December 2026: the parts that need no page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImageTags, isOwnPicturePath } from '../src/core/tags.js';

import * as nl from '../nai-library.js';
import { countDrawn, drawnToday } from '../src/core/drawn.js';

// ── importing a style file never replaces an own entry unasked ──

test('style import: the differing own entries are named, and «keep both» leaves them untouched', () => {
    const own = {}, other = {};
    nl.ensureNaiLibrary(own); nl.ensureNaiLibrary(other);
    nl.updateNaiEntry(other, 'styles', 'house-v5', { value: 'the other\'s words' });
    nl.updateNaiEntry(other, 'negatives', 'house-neg', { value: 'the other\'s negative' });
    nl.addNaiEntry(other, 'styles', { id: 'theirs', name: 'Theirs', value: 'ink', model: 'v5' });
    nl.updateNaiEntry(own, 'styles', 'house-v5', { value: 'my edited words', fav: true });
    nl.updateNaiEntry(own, 'styles', 'house-45', { fav: true });
    const file = JSON.stringify(nl.exportNaiLibrary(other));
    const before = JSON.parse(JSON.stringify(own));

    assert.deepEqual(nl.naiImportConflicts(own, file), ['Домашний V5', 'Домашний негатив'], 'a star alone is no difference');
    assert.deepEqual(own, before, 'asking changes nothing');

    assert.deepEqual(nl.importNaiLibrary(own, file, { keepBoth: true }), { styles: 2, negatives: 1 });
    assert.deepEqual(own.naiStyles.slice(0, before.naiStyles.length), before.naiStyles, 'every own style is as it was');
    assert.deepEqual(own.naiNegatives[0], before.naiNegatives[0]);
    const added = own.naiStyles.slice(before.naiStyles.length);
    assert.deepEqual(added.map(e => [e.name, e.value]), [['Домашний V5 (из файла)', 'the other\'s words'], ['Theirs', 'ink']]);
    assert.equal(new Set(own.naiStyles.map(e => e.id)).size, own.naiStyles.length, 'ids stay unique');
    assert.deepEqual(own.naiActiveStyle, before.naiActiveStyle);

    // The same file once more adds nothing.
    assert.deepEqual(nl.importNaiLibrary(own, file, { keepBoth: true }), { styles: 0, negatives: 0 });
});

test('style import: «replace» does what it says, and a file without clashes asks nothing', () => {
    const own = {};
    nl.ensureNaiLibrary(own);
    const file = { styles: [{ id: 'house-v5', name: 'Домашний V5', value: 'new words', model: 'v5' }] };
    nl.importNaiLibrary(own, file);
    assert.equal(own.naiStyles.find(e => e.id === 'house-v5').value, 'new words');
    assert.deepEqual(nl.naiImportConflicts(own, file), []);
    assert.deepEqual(nl.naiImportConflicts(own, { 'A new one': 'ink, paper' }), []);
    assert.throws(() => nl.naiImportConflicts(own, '{"nope":1}'));
});

const tag = (prompt, src = '[IMG:GEN]') => `<img data-iig-instruction='${JSON.stringify({ prompt })}' src="${src}">`;

// ── a message never makes the page ask an unknown host ──

test('only a file of the tavern\'s own picture folder is looked for; any other address is neither asked nor redrawn', async () => {
    const foreign = ['//tracker.example/p.png', '/\\tracker.example/p.png', '/\t/tracker.example/p.png', '//tracker.example/user/images/p.png',
        'https://tracker.example/p.png', '/api/settings/get', '/user/images/../../api/ping', '/user/images/%2e%2e/%2E%2e/api/ping',
        '/user/images/.%2e/x.png', '/user/images/.\t./x.png', '/user/images//x.png', '/user/images\\..\\x.png'];
    for (const src of foreign) {
        const asked = [];
        const tags = await parseImageTags(tag('a cat', src), { fileExists: async (p) => { asked.push(p); return false; } });
        assert.deepEqual(asked, [], `not asked: ${src}`);
        assert.equal(tags.length, 0, `nothing is drawn by itself: ${src}`);
        assert.equal((await parseImageTags(tag('a cat', src), { forceAll: true })).length, 1, `a redraw by hand still works: ${src}`);
    }
});

test('a missing file of the picture folder is still drawn again, whatever the folder is called', async () => {
    for (const src of ['/user/images/Mira/1.png', '/user/images/Mira Vale/1.png', '/user/images/Мира/1..2.webp', '/user/images/1.png', '/user/images/Dr. K./1.png?v=2']) {
        assert.equal(isOwnPicturePath(src), true, src);
        assert.equal((await parseImageTags(tag('a cat', src), { fileExists: async () => false })).length, 1, src);
        assert.equal((await parseImageTags(tag('a cat', src), { fileExists: async () => true })).length, 0, src);
    }
});

// ── «drawn today» ──

test('the count of today\'s pictures starts again with a new day and survives nonsense', () => {
    const s = {};
    const evening = new Date(2026, 11, 22, 23, 59), night = new Date(2026, 11, 23, 0, 1);
    assert.equal(drawnToday(s, evening), 0);
    assert.equal(countDrawn(s, evening), 1);
    assert.equal(countDrawn(s, evening), 2);
    assert.equal(drawnToday(s, evening), 2);
    assert.equal(drawnToday(s, night), 0);
    assert.equal(countDrawn(s, night), 1);
    assert.equal(drawnToday({ ...s, drawnCount: 'many' }, night), 0);
});
