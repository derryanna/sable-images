// Release 9: the mini library and the ready blocks for ExtBlocks. The pure part: the pages, where «Почему?» and
// «Подробнее…» lead, the numbers the pages quote, and the two block files as ExtBlocks' own import reads them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nl from '../nai-library.js';
import { PAGE_IDS, LIBRARY_FACTS, libraryPages, libraryPage, failurePage, windowPage, blockFiles, failureAnchors } from '../src/core/library.js';
import { FAILURE_CODES } from '../src/core/failures.js';
import { parseImageTags } from '../src/core/tags.js';
import { setLanguage } from '../src/core/i18n.js';

const texts = (page) => page.parts.flatMap(p => [p.p, p.note, ...(p.term || []), ...(p.ol || []).flat(), ...(p.ul || []).flat()]).filter(Boolean);
const block = (file) => JSON.parse(fs.readFileSync(new URL(`../blocks/${file}`, import.meta.url), 'utf8'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('six pages, each with an icon, a title and something to read', () => {
    assert.deepEqual(libraryPages().map(p => p.id), [...PAGE_IDS]);
    assert.equal(PAGE_IDS.length, 6);
    for (const id of PAGE_IDS) {
        const page = libraryPage(id);
        assert.ok(page.title.length > 5 && /^fa-/.test(page.icon), id);
        assert.ok(texts(page).length >= 3, `${id} has text`);
        for (const p of page.parts) if (p.go) assert.ok(PAGE_IDS.includes(p.go), `${id} links to a page that exists`);
    }
    assert.equal(libraryPage('nothing'), null);
});

test('a page fits a phone: no part is a wall of text', () => {
    for (const id of PAGE_IDS) {
        const all = texts(libraryPage(id));
        for (const t of all) assert.ok(t.length <= 520, `${id}: «${t.slice(0, 40)}…» is ${t.length} long`);
        assert.ok(all.join(' ').length <= 3200, `${id} is ${all.join(' ').length} characters`);
    }
});

test('the English pages hold no Russian letters and keep the same shape', () => {
    const ru = PAGE_IDS.map(id => libraryPage(id));
    setLanguage('en');
    try {
        PAGE_IDS.forEach((id, i) => {
            const page = libraryPage(id);
            assert.doesNotMatch(page.title, /[А-Яа-яЁё]/);
            for (const t of texts(page)) assert.doesNotMatch(t, /[А-Яа-яЁё]/, `${id}: ${t.slice(0, 50)}`);
            assert.equal(texts(page).length, texts(ru[i]).length);
        });
        for (const b of blockFiles()) assert.doesNotMatch(b.about, /[А-Яа-яЁё]/);
    } finally { setLanguage('ru'); }
});

test('«Почему?» leads to the failures page, at the place of exactly this failure code', () => {
    assert.deepEqual([...failureAnchors()].sort(), [...FAILURE_CODES].sort(), 'every code has its own place, and only once');
    for (const code of FAILURE_CODES) assert.deepEqual(failurePage(code), { page: 'errors', anchor: code });
    assert.deepEqual(failurePage(''), { page: 'errors', anchor: '' }, 'an interrupted draw has no code: the top of the page');
    assert.deepEqual(failurePage('<b>'), { page: 'errors', anchor: '' }, 'an unknown value never becomes a selector');
});

test('«Подробнее…» in a window: the portraits window has its page, the others open the list', () => {
    assert.equal(windowPage('portraits'), 'face');
    for (const id of ['wardrobe', 'styles', 'negatives', 'textstyles', 'draw', '']) assert.equal(windowPage(id), '');
});

test('the numbers on the pages are the ones the drawing code uses', () => {
    assert.equal(LIBRARY_FACTS.freeSide ** 2, nl.NAI_FREE_PIXELS);
    assert.equal(LIBRARY_FACTS.freeSteps, nl.NAI_FREE_STEPS);
    assert.equal(LIBRARY_FACTS.maxSteps, nl.NAI_MAX_STEPS);
    assert.equal(LIBRARY_FACTS.refCost, nl.NAI_REF_COST);
    assert.equal(LIBRARY_FACTS.steps, nl.NAI_PARAM_DEFAULTS.novelaiSteps);
    assert.equal(LIBRARY_FACTS.cfg, nl.NAI_PARAM_DEFAULTS.novelaiCfgScale);
    assert.equal(LIBRARY_FACTS.mediumSteps, nl.NAI_MEDIUM_FIXED.steps);
    assert.equal(nl.NAI_PARAM_DEFAULTS.novelaiSampler, 'k_euler_ancestral', 'the theory page says Euler Ancestral');
    assert.equal(nl.NAI_MEDIUM_FIXED.sampler, 'k_euler_ancestral');
    assert.equal(nl.NAI_MEDIUM_FIXED.cfg_rescale, 0);
    const paid = texts(libraryPage('errors', { freeSide: 7, freeSteps: 8, refCost: 9 })).find(t => t.includes('402'));
    assert.match(paid, /7×7/); assert.match(paid, /до 8 шагов/); assert.match(paid, /\(9 за референс/);
});

test('the library asks no model: its pure file holds no request, the window only reads the extension\'s own folder', () => {
    const core = fs.readFileSync('src/core/library.js', 'utf8');
    assert.doesNotMatch(core, /\bfetch\(|sendRequest|generateRaw|generateQuietPrompt|setExtensionPrompt|\.chat\b/);
    const ui = fs.readFileSync('src/ui/library-window.js', 'utf8');
    assert.doesNotMatch(ui, /sendRequest|generateRaw|generateQuietPrompt|setExtensionPrompt|sendMessage|\.chat\b/);
    assert.deepEqual(ui.match(/\bfetch\([^)]*\)/g), ['fetch(new URL(`../../blocks/${file}`, import.meta.url)'], 'one request, to a file next to the code');
});

test('both block files exist and have the shape ExtBlocks imports: a name, an id of their own, a context', () => {
    const files = blockFiles();
    assert.deepEqual(files.map(f => f.file), ['sable-picture.json', 'naicom_q.json', 'sable-manhua.json']);
    const ids = new Set();
    for (const f of files) {
        const b = block(f.file);
        assert.ok(b.name && /^[a-z_]+$/.test(b.name));
        assert.match(b.id, UUID);
        assert.equal(b.block_type, 'generated');
        assert.equal(b.template, `<${b.name}>\n...\n</${b.name}>\n`);
        assert.ok(b.prompt.includes(`<${b.name}>`) && b.prompt.includes(`</${b.name}>`), 'the prompt shows the block it must return');
        assert.ok(Array.isArray(b.context) && b.context.length >= 3);
        for (const c of [b, ...b.context]) { assert.match(c.id, UUID); assert.ok(!ids.has(c.id), 'no id twice'); ids.add(c.id); }
        assert.ok(b.context.some(c => c.type === 'last_messages' && c.disabled === false), 'it reads the chat');
    }
});

test('the blocks ship switched off and carry nothing of anyone\'s set-up', () => {
    // The id and the context ids of the block these files were made from must not travel.
    const OLD = ['5cef717a-b2cc-4030-a558-7440f83b06fb', '4f38c9ec-55e0-4aac-b6f9-7aff4854b87b', 'bdbd4562-a9a8-40ba-8aef-1043ec5f2ce5', 'fd5c9b79-23c3-4d34-b43e-a0c8e150dd7f', '4bceaa46-ec83-489b-b097-b45fc175e35d'];
    for (const f of blockFiles()) {
        const raw = fs.readFileSync(new URL(`../blocks/${f.file}`, import.meta.url), 'utf8');
        const b = JSON.parse(raw);
        assert.equal(b.disabled, true, `${f.file} is off until the person switches it on`);
        assert.ok(!Object.hasOwn(b, 'api_preset'), 'no preset name: ExtBlocks uses the person\'s own');
        for (const key of ['connection_profile', 'api_key', 'proxy', 'endpoint', 'model']) assert.ok(!raw.includes(`"${key}"`), `${f.file}: ${key}`);
        assert.doesNotMatch(raw, /https?:\/\//, 'no address of any kind');
        for (const id of OLD) assert.ok(!raw.includes(id));
    }
});

test('the basic block returns a tag this extension draws from', async () => {
    const b = block('sable-picture.json');
    const sample = b.prompt.slice(b.prompt.indexOf('<sable_picture>'));
    const tags = await parseImageTags(sample.replace('[style]', 'soft anime').replace('[the picture]', 'Mira, girl, long dark hair, reading by a window, evening light'), { forceAll: true });
    assert.equal(tags.length, 1);
    assert.equal(tags[0].style, 'soft anime');
    assert.match(tags[0].prompt, /^Mira, girl/);
    assert.equal(tags[0].aspectRatio, '2:3');
    assert.ok(b.prompt.length < 1800, 'short enough to read and change');
    assert.doesNotMatch(b.prompt, /[А-Яа-яЁё]/);
});

test('the manhua block asks for stacked panels and returns the same kind of tag as the comic block', async () => {
    const b = block('sable-manhua.json');
    const at = b.prompt.indexOf('<sable_manhua>\n<img');
    const sample = b.prompt.slice(at, b.prompt.indexOf('</sable_manhua>', at));
    assert.ok(at > 0);
    assert.match(sample, /"base":"\[base\]"/);
    assert.match(sample, /"characters":\[\{"name"/);
    assert.match(sample, /"bubbles":\[\]/);
    assert.match(sample, /"aspect_ratio":"2:3"/);
    assert.match(sample, /src="\[IMG:GEN\]"/);
    assert.match(b.prompt, /stacked one under another/);
    assert.match(b.prompt, /"Key panel"/);
    assert.doesNotMatch(b.prompt, /Main frame|Focus frame|naicom/);
    const tags = await parseImageTags(sample.replace('[base]', '1boy, 1girl, comic, 3 panels, a kitchen at night').replace(/\[Name\]/g, 'Mira').replace(/\[character prompt\]/g, 'girl, long dark hair'), { forceAll: true });
    assert.equal(tags.length, 1);
    assert.equal(tags[0].aspectRatio, '2:3');
});

test('the comic block returns a tag with a base, characters and no bubbles, as the comic code reads it', async () => {
    const b = block('naicom_q.json');
    const at = b.prompt.indexOf('<naicom_q>\n<img');
    const sample = b.prompt.slice(at, b.prompt.indexOf('</naicom_q>', at));
    assert.ok(at > 0);
    assert.match(sample, /"base":"\[base\]"/);
    assert.match(sample, /"characters":\[\{"name"/);
    assert.match(sample, /"bubbles":\[\]/);
    assert.match(sample, /src="\[IMG:GEN\]"/);
});
