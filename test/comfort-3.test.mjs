// Release 0.11.0 (comfort plan, release 3): portraits. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNameTokens, nameIsInPrompt, firstName, hasUsableName, matchNpcReferences } from '../src/core/names.js';
import { planReferences, takeUsable, naiPortraitSources, portraitOn, legacySend, portraitRows, portraitReport, PORTRAIT_CODES } from '../src/core/refs.js';
import { rememberPortraits, portraitsFor, PORTRAITS_META_KEY, rememberStyle, styleLabelFor } from '../src/core/captions.js';
import { recentPaths, rememberRecent, forgetRecent, RECENT_MAX, refsBackup, restoreRefs, portraitsKey } from '../src/core/portraits.js';
import {
    nameList, unionNames, savedPeople, looksOf, findPersonByNames, saveLook, applyLook, undoLook, labelLook, repathLook,
    deleteLook, deletePerson, renamePerson, mergePeople, pictureInUse, liftFlatPortraits,
} from '../src/core/looks.js';
import { portraitRouteState } from '../src/core/routes.js';
import { importFromSlay } from '../src/core/migrate.js';
import { addedRoots } from '../src/core/message.js';

const pic = (name, extra = {}) => ({ name, imagePath: `/refs/${String(name || 'x').split(',')[0].trim().toLowerCase().replace(/\s+/g, '-')}.jpg`, imageBase64: '', ...extra });
const base = (over = {}) => ({ apiType: 'openai', model: 'flux-pro', sendCharAvatar: true, sendUserAvatar: true, wardrobe: { wardrobeEnabled: false }, ...over });

// ── P3: names are split by commas only and matched whole ──

test('P3: a name field is split by commas, never by spaces', () => {
    assert.deepEqual(parseNameTokens('Rin Vale, Рин; R'), ['Rin Vale', 'Рин']);
    assert.deepEqual(parseNameTokens('  Rin   Vale  '), ['Rin Vale'], 'spaces inside a name are tidied');
    assert.deepEqual(parseNameTokens('Rin\nRen'), ['Rin', 'Ren']);
    assert.equal(firstName('Rin Vale, Рин'), 'Rin Vale');
    assert.equal(firstName(''), '');
});

test('P3: a name of two words is found only whole', () => {
    assert.equal(nameIsInPrompt('Rin Vale', 'vale walks home'), false, 'one word of the name is not the name');
    assert.equal(nameIsInPrompt('Rin Vale', 'rin stands by the door'), false);
    assert.equal(nameIsInPrompt('Rin Vale', 'rin vale stands by the door'), true);
    assert.equal(nameIsInPrompt('Rin Vale', 'rin\n  vale stands'), true, 'whatever is between the words in the text');
    assert.equal(nameIsInPrompt('Rin Vale', 'corin vale'), false, 'word boundaries still hold');
    assert.equal(nameIsInPrompt('Rin Vale, Rin', 'rin stands by the door'), true, 'a short name written after a comma works');
    assert.equal(nameIsInPrompt('Lady of the Lake', 'the cat sleeps'), false, 'small words of a long name match nothing any more');
});

test('P3: an extra person is matched by a whole name too', () => {
    const list = [pic('Old Ren'), pic('Kai')];
    assert.deepEqual(matchNpcReferences('Ren and Kai talk', list).map(n => n.name), ['Kai']);
    assert.deepEqual(matchNpcReferences('old ren and Kai talk', list).map(n => n.name), ['Old Ren', 'Kai']);
});

test('a name that can be looked for: not empty, not only the tavern\'s placeholder', () => {
    assert.equal(hasUsableName(''), false);
    assert.equal(hasUsableName('User'), false);
    assert.equal(hasUsableName('R'), false, 'one letter is not looked for');
    assert.equal(hasUsableName('User, Mira'), true);
});

// ── P4: every row has its own switch, per character ──

test('P4: a row follows the old switch for all characters until it is switched itself', () => {
    assert.equal(portraitOn({}), true);
    assert.equal(portraitOn({}, false), false, 'a face turned off before the update stays off');
    assert.equal(portraitOn({ send: true }, false), true, 'the row\'s own choice wins');
    assert.equal(portraitOn({ send: false }, true), false);
    assert.equal(portraitOn(undefined), true);
    assert.equal(legacySend({ sendCharAvatar: false, sendUserAvatar: true }, 'char'), false);
    assert.equal(legacySend({ sendCharAvatar: false }, 'npc'), true, 'extra people never had an old switch');
});

test('P4: the switch of a row decides what goes into a request, on every route', () => {
    const refs = { charRef: pic('Rin', { send: false }), userRef: pic('Mira'), npcReferences: [pic('Kai', { send: false }), pic('Ren')] };
    const p = planReferences({ settings: base(), refs, prompt: 'Rin, Mira, Kai and Ren', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.all.map(d => d.name), ['Mira', 'Ren']);
    const nai = naiPortraitSources({ settings: base(), refs, hay: 'rin, mira, kai and ren', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(nai.filter(d => d.kind !== 'outfit').map(d => d.name), ['Mira', 'Ren']);
});

test('P4: the switch is kept per character: the same role in another character\'s chats is not touched', () => {
    const settings = base({ sendCharAvatar: false });
    const a = { charRef: pic('Rin', { send: true }), userRef: pic('Mira'), npcReferences: [] };
    const b = { charRef: pic('Ren'), userRef: pic('Mira'), npcReferences: [] };
    assert.deepEqual(planReferences({ settings, refs: a, prompt: 'Rin', charName: 'Rin', userName: 'Mira' }).all.map(d => d.name), ['Rin']);
    assert.deepEqual(planReferences({ settings, refs: b, prompt: 'Ren', charName: 'Ren', userName: 'Mira' }).all.map(d => d.name), [], 'never switched: still off, as before the update');
});

// ── P2: what became of each portrait in a request ──

test('P2: every row with a picture gets a state from the text', () => {
    const refs = { charRef: pic('Rin Vale, Rin'), userRef: pic(''), npcReferences: [pic('Kai', { send: false }), pic('Ren'), { name: 'Nobody', imagePath: '', imageBase64: '' }] };
    const rows = portraitRows({ settings: base(), refs, lower: 'rin and kai at a table', charName: 'Card', userName: 'Mira' });
    assert.deepEqual(rows.map(r => [r.slot, r.name, r.state]), [['char', 'Rin Vale', 'want'], ['user', 'Mira', 'nomatch'], ['npc', 'Kai', 'off'], ['npc', 'Ren', 'nomatch']]);
    assert.equal(rows.length, 4, 'a row without a picture is not listed');
});

test('P2: the report says sent, no file, past the limit, or not taken by the connection', async () => {
    const refs = { charRef: pic('Rin'), userRef: pic('Mira'), npcReferences: [pic('Kai'), pic('Ren'), pic('Tess', { send: false })] };
    const settings = base();
    const prompt = 'Rin, Mira, Kai and Tess';
    const plan = planReferences({ settings, refs, prompt, charName: 'Rin', userName: 'Mira' });
    const seen = new Map();
    // Room for two pictures; Mira's file does not open.
    const loaded = await takeUsable(plan.all, 2, async (d) => (d.name === 'Mira' ? null : 'bytes'), seen);
    assert.deepEqual(loaded.map(x => x.d.name), ['Rin', 'Kai']);
    const rows = portraitRows({ settings, refs, lower: prompt.toLowerCase(), charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(portraitReport(rows, seen), [
        { name: 'Rin', code: 'sent' }, { name: 'Mira', code: 'nofile' }, { name: 'Kai', code: 'sent' }, { name: 'Ren', code: 'nomatch' }, { name: 'Tess', code: 'off' },
    ]);
    const tight = new Map();
    await takeUsable(plan.all, 1, async () => 'bytes', tight);
    assert.deepEqual(portraitReport(rows, tight).map(r => r.code), ['sent', 'limit', 'limit', 'nomatch', 'off']);
    assert.deepEqual(portraitReport(rows, null).map(r => r.code), ['route', 'route', 'route', 'nomatch', 'off'], 'a connection that takes none');
    for (const r of [...portraitReport(rows, seen), ...portraitReport(rows, null)]) assert.ok(PORTRAIT_CODES.includes(r.code));
});

test('P2: takeUsable without the map works as before', async () => {
    const out = await takeUsable([{ ref: {} }, { ref: {} }], 1, async () => 'v');
    assert.equal(out.length, 1);
});

test('P2: the record under a picture keeps names and codes only, by file name, next to the style name', () => {
    const meta = {};
    assert.equal(rememberPortraits(meta, '/user/images/Mira/pic one.png', [{ name: 'Rin', code: 'sent' }, { name: 'Mira', code: 'nomatch', ref: { imagePath: '/secret' } }]), true);
    assert.deepEqual(meta[PORTRAITS_META_KEY], { 'pic one.png': [['Rin', 'sent'], ['Mira', 'nomatch']] });
    assert.deepEqual(portraitsFor(meta, '/user/images/Mira/pic%20one.png?x=1'), [{ name: 'Rin', code: 'sent' }, { name: 'Mira', code: 'nomatch' }]);
    assert.equal(rememberPortraits(meta, '/a/b.png', []), false, 'nothing to say: nothing is written');
    assert.equal(rememberPortraits(meta, '', [{ name: 'Rin', code: 'sent' }]), false);
    assert.deepEqual(portraitsFor(meta, '/a/b.png'), []);
    assert.deepEqual(portraitsFor({ [PORTRAITS_META_KEY]: { 'b.png': 'broken' } }, '/a/b.png'), []);
    rememberStyle(meta, '/user/images/Mira/pic one.png', 'House');
    assert.equal(styleLabelFor(meta, '/user/images/Mira/pic one.png'), 'House', 'the style name lives beside it');
    const long = Array.from({ length: 30 }, (v, i) => ({ name: `N${i}`.padEnd(60, 'x'), code: 'sent' }));
    rememberPortraits(meta, '/a/long.png', long);
    assert.equal(meta[PORTRAITS_META_KEY]['long.png'].length, 20);
    assert.equal(meta[PORTRAITS_META_KEY]['long.png'][0][0].length, 40);
});

test('P2: the fold under a picture is the extension\'s own element for the page watcher', () => {
    const el = (...cls) => ({ nodeType: 1, classList: { contains: (c) => cls.includes(c) } });
    assert.deepEqual(addedRoots([{ addedNodes: [el('sbi-usedcap')] }]), []);
});

// ── P1: the real reason a portrait is not sent ──

test('P1: each connection says whether portraits go, and what to do when not', () => {
    const nai = (over) => ({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: 'nai-diffusion-5-full', novelaiAllowAnlas: true, novelaiPortraitRefs: true, ...over });
    assert.equal(portraitRouteState(nai({ novelaiVia: 'proxy' })).code, 'ok');
    assert.doesNotMatch(portraitRouteState(nai({ novelaiVia: 'proxy', novelaiAllowAnlas: false })).text, /Anlas/, 'a proxy counts its own quota');
    assert.equal(portraitRouteState(nai({ novelaiVia: 'proxy', novelaiAllowAnlas: false })).code, 'ok');
    assert.equal(portraitRouteState(nai({ novelaiVia: 'proxy', novelaiPortraitRefs: false })).code, 'switch');
    assert.equal(portraitRouteState(nai({ novelaiVia: 'proxy', novelaiModel: 'nai-diffusion-4-5-full' })).code, 'model');
    assert.equal(portraitRouteState(nai({ novelaiVia: 'naistera' })).code, 'textonly');
    assert.equal(portraitRouteState(nai({ novelaiModel: 'nai-diffusion-4-5-full' })).code, 'model');
    assert.equal(portraitRouteState(nai({ novelaiModel: 'nai-diffusion-5-full-medium' })).code, 'model');
    assert.equal(portraitRouteState(nai({}), { plugin: false }).code, 'plugin');
    const paid = portraitRouteState(nai({ novelaiAllowAnlas: false }), { cost: 5 });
    assert.equal(paid.code, 'paid');
    assert.match(paid.text, /5 Anlas/, 'the price is named before anything is switched on');
    assert.equal(portraitRouteState(nai({ novelaiPortraitRefs: false }), { plugin: true }).code, 'switch');
    const ok = portraitRouteState(nai({}), { plugin: true, cost: 5 });
    assert.equal(ok.code, 'ok');
    assert.match(ok.text, /5 Anlas/);
    assert.equal(portraitRouteState({ apiType: 'openai', model: 'dall-e-3' }).code, 'textonly');
    assert.match(portraitRouteState({ apiType: 'openai', model: 'gpt-image-2' }).text, /16/);
    assert.match(portraitRouteState({ apiType: 'gemini', model: 'x' }).text, /14/);
    assert.deepEqual(portraitRouteState({ apiType: 'naistera' }), { code: 'none', text: '' });
    const texts = [nai({ novelaiVia: 'proxy' }), nai({ novelaiVia: 'naistera' }), nai({ novelaiModel: 'nai-diffusion-4-5-full' }), nai({ novelaiAllowAnlas: false }), nai({ novelaiPortraitRefs: false })]
        .map(s => portraitRouteState(s).text);
    assert.equal(new Set(texts).size, texts.length, 'every reason has its own words');
});

// ── P5: the pictures used lately ──

test('P5: recent pictures: newest first, each once, ten at most, files only', () => {
    const s = { recentRefs: ['/refs/old.jpg', { path: '/refs/b.jpg', lastUsed: 1 }, null, { path: '' }] };
    assert.deepEqual(recentPaths(s), ['/refs/old.jpg', '/refs/b.jpg'], 'SLAY\'s list is read as it is');
    rememberRecent(s, '/refs/b.jpg', 5);
    assert.deepEqual(recentPaths(s), ['/refs/b.jpg', '/refs/old.jpg']);
    rememberRecent(s, 'data:image/png;base64,AAAA', 6);
    assert.equal(recentPaths(s).length, 2, 'an inline picture is not a file');
    for (let i = 0; i < 15; i++) rememberRecent(s, `/refs/n${i}.jpg`, 10 + i);
    assert.equal(s.recentRefs.length, RECENT_MAX);
    assert.equal(recentPaths(s)[0], '/refs/n14.jpg');
    forgetRecent(s, '/refs/n14.jpg');
    assert.equal(recentPaths(s)[0], '/refs/n13.jpg');
    const empty = {};
    assert.deepEqual(recentPaths(empty), []);
    rememberRecent(empty, '/refs/a.jpg', 1);
    assert.deepEqual(empty.recentRefs, [{ path: '/refs/a.jpg', lastUsed: 1 }]);
});

// ── Y3: saved looks ──

test('Y3: names are compared one by one, whatever the letter case', () => {
    assert.deepEqual(nameList('Kai, Кай; kai ,  '), ['Kai', 'Кай']);
    assert.equal(unionNames('Kai', 'кай, KAI, Kai Storm'), 'Kai, кай, Kai Storm');
});

test('Y3: a look is saved under the person who shares any name; the label is theirs alone', () => {
    const s = {};
    const a = saveLook(s, { names: 'Kai', path: '/refs/kai-mask.jpg', label: 'mask' }, 100);
    assert.equal(a.added, true);
    const b = saveLook(s, { names: 'Кай, kai', path: '/refs/kai-robes.jpg', label: 'robes' }, 200);
    assert.equal(b.person, a.person, 'one shared name is enough');
    assert.equal(a.person.names, 'Kai, Кай');
    assert.deepEqual(looksOf(a.person).map(l => [l.label, l.path]), [['mask', '/refs/kai-mask.jpg'], ['robes', '/refs/kai-robes.jpg']]);
    const again = saveLook(s, { names: 'Kai', path: '/refs/kai-mask.jpg', label: 'the mask' }, 300);
    assert.equal(again.added, false);
    assert.equal(looksOf(a.person).length, 2, 'the same picture is not saved twice');
    assert.equal(again.look.label, 'the mask');
    saveLook(s, { names: 'Mira', path: '/refs/mira.jpg', label: '' }, 400);
    assert.deepEqual(savedPeople(s).map(p => p.names), ['Mira', 'Kai, Кай'], 'the newest person is first');
    assert.equal(findPersonByNames(s, 'someone, КАЙ'), a.person);
    assert.equal(findPersonByNames(s, ''), null);
    assert.equal(saveLook(s, { names: 'Kai', path: '' }), null, 'no picture file: nothing to save');
    assert.equal(saveLook(s, { names: 'Kai', path: 'data:image/png;base64,AA' }), null);
    const nameless = saveLook(s, { names: '', path: '/refs/x.jpg' }, 500);
    const nameless2 = saveLook(s, { names: '', path: '/refs/y.jpg' }, 600);
    assert.notEqual(nameless.person, nameless2.person, 'people without names are never thrown together');
});

test('Y3: a look goes into a row with its names, and one step takes it back', () => {
    const s = {};
    const { person, look } = saveLook(s, { names: 'Kai, Кай', path: '/refs/kai-mask.jpg', label: 'mask' }, 1);
    const row = { name: 'Mira', imagePath: '/refs/mira.jpg', imageBase64: '', fresh: true };
    const before = applyLook(row, person, look);
    assert.deepEqual(row, { name: 'Kai, Кай', imagePath: '/refs/kai-mask.jpg', imageBase64: '' });
    undoLook(row, before);
    assert.deepEqual(row, { name: 'Mira', imagePath: '/refs/mira.jpg', imageBase64: '' });
    const inline = { name: '', imagePath: '', imageBase64: 'AAAA', imageData: 'BBBB' };
    const was = applyLook(inline, { names: '' }, look);
    assert.equal(inline.name, '', 'a person without names leaves the row\'s names alone');
    assert.equal(inline.imageData, undefined);
    undoLook(inline, was);
    assert.deepEqual(inline, { name: '', imagePath: '', imageBase64: 'AAAA', imageData: 'BBBB' });
});

test('Y3: tidy up: label, cut piece, delete a look, rename, merge, delete a person', () => {
    const s = {};
    const kai = saveLook(s, { names: 'Kai', path: '/refs/k1.jpg', label: 'a' }, 1).person;
    const k2 = saveLook(s, { names: 'Kai', path: '/refs/k2.jpg', label: 'b' }, 2).look;
    const twin = saveLook(s, { names: 'Storm', path: '/refs/k2.jpg', label: 'same file' }, 3).person;
    saveLook(s, { names: 'Storm', path: '/refs/s1.jpg', label: 'c' }, 4);
    assert.equal(labelLook(s, kai.id, k2.id, '  evening  '), true);
    assert.equal(k2.label, 'evening');
    assert.equal(repathLook(s, kai.id, k2.id, '/refs/k2-cut.jpg'), true);
    assert.equal(k2.path, '/refs/k2-cut.jpg');
    assert.equal(labelLook(s, 'nobody', k2.id, 'x'), false);
    assert.equal(renamePerson(s, twin.id, 'Storm, Kai Storm'), true);
    assert.equal(mergePeople(s, twin.id, kai.id), true);
    assert.equal(kai.names, 'Kai, Storm, Kai Storm');
    assert.deepEqual(looksOf(kai).map(l => l.path), ['/refs/k1.jpg', '/refs/k2-cut.jpg', '/refs/k2.jpg', '/refs/s1.jpg']);
    assert.equal(savedPeople(s).length, 1);
    assert.equal(mergePeople(s, kai.id, kai.id), false);
    for (const l of [...looksOf(kai)].slice(1)) assert.equal(deleteLook(s, kai.id, l.id), true);
    assert.equal(savedPeople(s).length, 1);
    assert.equal(deleteLook(s, kai.id, looksOf(kai)[0].id), true);
    assert.deepEqual(s.savedChars, [], 'a person without looks is gone');
    const p = saveLook(s, { names: 'Ren', path: '/refs/r.jpg' }, 9).person;
    assert.equal(deletePerson(s, p.id), true);
    assert.deepEqual(s.savedChars, []);
});

test('Y3: a picture counts as in use while any row of any character or any look shows it', () => {
    const s = {
        charRef: { imagePath: '/refs/flat.jpg' }, userRef: {}, npcReferences: [],
        perCharacterRefs: { Rin: { charRef: { imagePath: '/refs/rin.jpg' }, userRef: { imagePath: '' }, npcReferences: [{ imagePath: '/refs/npc.jpg' }] } },
    };
    saveLook(s, { names: 'Kai', path: '/refs/look.jpg' }, 1);
    for (const p of ['/refs/flat.jpg', '/refs/rin.jpg', '/refs/npc.jpg', '/refs/look.jpg']) assert.equal(pictureInUse(s, p), true, p);
    assert.equal(pictureInUse(s, '/refs/gone.jpg'), false);
    assert.equal(pictureInUse(s, ''), false);
});

test('Y3: looks saved in SLAY show up by themselves, also from its older flat list', () => {
    const slay = { savedChars: [{ id: 'c1', names: 'Rin, Рин', looks: [{ id: 'l1', label: 'home', path: '/user/images/iig_refs/look.jpg', addedAt: 1 }] }, { id: 'c2', names: 'Empty', looks: [] }] };
    const s = importFromSlay(slay, {});
    assert.deepEqual(savedPeople(s).map(p => [p.names, looksOf(p).length]), [['Rin, Рин', 1]], 'a person without pictures is not shown');
    const old = { savedPortraits: [{ name: 'Dana', note: 'first', path: '/refs/d1.jpg', addedAt: 1 }, { name: 'Dana, Дана', note: 'second', path: '/refs/d2.jpg' }, { name: 'Other', path: '' }] };
    assert.deepEqual(savedPeople(old).map(p => [p.names, looksOf(p).map(l => l.label)]), [['Dana, Дана', ['first', 'second']]]);
    assert.equal(old.savedPortraits, undefined);
    assert.equal(old.savedPortraitsBackup.length, 3, 'the old list is kept aside');
    assert.equal(liftFlatPortraits(old), false, 'once only');
});

test('Y3: saved looks are part of the local safety copy of portraits', () => {
    const s = { perCharacterRefs: {}, savedChars: [] };
    const k0 = portraitsKey(s);
    saveLook(s, { names: 'Kai', path: '/refs/k.jpg' }, 1);
    assert.notEqual(portraitsKey(s), k0, 'saving a look is a change worth a copy');
    const backup = refsBackup(s, 50);
    const stale = { perCharacterRefs: {}, savedChars: [], refsSavedAt: 10 };
    assert.equal(restoreRefs(stale, backup), true);
    assert.equal(stale.savedChars[0].names, 'Kai');
    const broken = { perCharacterRefs: {}, savedChars: [{ id: 'x' }], refsSavedAt: 10 };
    assert.equal(restoreRefs(broken, { savedAt: 60, savedChars: 'nonsense' }), false, 'a copy of the wrong shape is not put back');
});
