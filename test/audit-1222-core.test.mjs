// The fixes of the audit of 22 December 2026: the parts that need no page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImageTags, isOwnPicturePath } from '../src/core/tags.js';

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
