// Package C of the 4 Dec 2026 audit: wardrobe, portraits, import.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';
import { importFromSlay, convertSlayV3Wardrobe, slayWardrobeNoteOn, moveFlatRefsOnce, SLAY_WARDROBE_KEY, SLAY_IMAGE_KEY } from '../src/core/migrate.js';
import { ensureSettings, SETTINGS_KEY, WARDROBE_DEFAULTS } from '../src/core/settings.js';
import { refsBackup, restoreRefs, sha256Hex, knownRefPath, rememberRefPath, forgetRefPath, REFS_BACKUP_KEY } from '../src/core/portraits.js';

// ── a tiny host for src/st/host.js ──
const memory = new Map();
const popups = [];
let saves = 0;
const store = {};
const fakeCtx = {
    extensionSettings: store,
    characterId: 0,
    characters: [{ name: 'Rin' }],
    saveSettingsDebounced: () => { saves++; },
    POPUP_TYPE: { INPUT: 'input', CONFIRM: 'confirm' },
    POPUP_RESULT: { AFFIRMATIVE: 1 },
    callGenericPopup: async (content, type) => { popups.push({ content, type }); return type === 'confirm' ? 1 : 'typed'; },
};
globalThis.SillyTavern = { getContext: () => fakeCtx };
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
globalThis.document = { createElement: () => { const el = { textContent: '' }; Object.defineProperty(el, 'innerHTML', { get() { throw new Error('innerHTML used'); } }); return el; } };
const host = await import('../src/st/host.js');

// ── К5 ──
test('К5: popup titles reach the host popup as text, never as a markup string', async () => {
    popups.length = 0;
    const evil = 'Coat <img src=x onerror=alert(1)>';
    assert.equal(await host.askText(`Описание «${evil}»:`, ''), 'typed');
    assert.equal(await host.confirmBox(`Удалить «${evil}»?`), true);
    assert.equal(popups.length, 2);
    for (const p of popups) {
        assert.notEqual(typeof p.content, 'string', 'content is an element, not an HTML string');
        assert.ok(p.content.textContent.includes(evil), 'the name is shown literally');
    }
});

// ── К6 ──
test('К6: import takes only canonical wardrobe picture paths', () => {
    assert.equal(W.canonicalWardrobePath('/user/images/wardrobe_refs/wardrobe_Coat_1700.png'), '/user/images/wardrobe_refs/wardrobe_Coat_1700.png');
    assert.equal(W.canonicalWardrobePath('user/images/wardrobe_refs/a-b.JPG'), '/user/images/wardrobe_refs/a-b.JPG');
    for (const bad of ['/user/images/wardrobe_refs/../../settings.json', '/user/images/wardrobe_refs/x.png?y=1', '/api/settings/get',
        '/user/images/wardrobe_refs/%2e%2e/secret.png', 'https://other.example/user/images/wardrobe_refs/a.png', '/user/images/Rin/a.png',
        '/user/images/wardrobe_refs/sub/a.png', '/user/images/wardrobe_refs/a.svg', '/user/images/wardrobe_refs\\a.png', '', null]) {
        assert.equal(W.canonicalWardrobePath(bad), '', `rejected: ${bad}`);
    }
});

test('К6: bytes count as a picture only by their real signature', () => {
    const b64 = (bin) => Buffer.from(bin, 'binary').toString('base64');
    assert.equal(W.pictureMimeOf(b64('\x89PNG\r\n\x1a\n\0\0\0\rIHDR')), 'image/png');
    assert.equal(W.pictureMimeOf(b64('\xff\xd8\xff\xe0\0\x10JFIF')), 'image/jpeg');
    assert.equal(W.pictureMimeOf(b64('GIF89a\x01\0\x01\0')), 'image/gif');
    assert.equal(W.pictureMimeOf(b64('RIFF\x24\0\0\0WEBPVP8 ')), 'image/webp');
    assert.equal(W.pictureMimeOf(b64('\0\0\0\x1cftypavif\0\0\0\0')), 'image/avif');
    assert.equal(W.pictureMimeOf(b64('{"apiKey":"secret","user":"x"}')), '', 'a JSON answer is not a picture');
    assert.equal(W.pictureMimeOf(b64('<!DOCTYPE html><html>')), '');
    assert.equal(W.pictureMimeOf(b64('<svg xmlns="http://www.w3.org/2000/svg">')), '');
    assert.equal(W.pictureMimeOf('***not base64***'), '');
    assert.equal(W.pictureMimeOf(''), '');
});

// ── К7 ──
test('К7: another spelling of the same path counts as the same file', () => {
    assert.equal(W.pathKey('/user/images/wardrobe_refs/coat.png'), W.pathKey('user/images/wardrobe_refs/../wardrobe_refs/./Coat.png'));
    assert.equal(W.pathKey('/user/images/wardrobe_refs/coat.png'), W.pathKey('https://host.example/user//images/wardrobe_refs/coat%2Epng?v=2'));
    const w = { items: [{ id: 'a', imagePath: 'user/images/wardrobe_refs/../wardrobe_refs/Coat.png' }] };
    assert.equal(W.fileStillUsed(w, '/user/images/wardrobe_refs/coat.png'), true);
    assert.equal(W.fileStillUsed({ items: [] }, '/user/images/wardrobe_refs/coat.png', { alsoUsed: new Set(['/user/images/wardrobe_refs//Coat.png']) }), true, 'SLAY spells it differently');
});

test('К7: a file is deleted only when this extension wrote it and nothing else uses it', () => {
    const path = '/user/images/wardrobe_refs/wardrobe_coat_1.png';
    const own = { id: 'x', imagePath: path, ownFile: true };
    assert.equal(W.mayDeleteItemFile({ items: [] }, own), true);
    assert.equal(W.mayDeleteItemFile({ items: [] }, { ...own, ownFile: undefined }), false, 'imported or older item: ownership not certain');
    assert.equal(W.mayDeleteItemFile({ items: [{ id: 'y', imagePath: '/user/images/wardrobe_refs/WARDROBE_coat_1.png' }] }, own), false, 'still used under another spelling');
    assert.equal(W.mayDeleteItemFile({ items: [] }, own, new Set([path])), false, 'SLAY still uses it');
    assert.equal(W.mayDeleteItemFile({ items: [] }, { ...own, imagePath: '/user/images/wardrobe_refs/../Rin/pic.png' }), false, 'not a canonical wardrobe path');
    assert.equal(W.mayDeleteItemFile({ items: [] }, null), false);
});

// ── Н18 ──
test('Н18: a backup newer than the stored settings brings back the portrait chosen before the tab died', () => {
    const live = { perCharacterRefs: { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/old.jpg' } } }, charRef: { name: '' } };
    const backup = JSON.parse(JSON.stringify(refsBackup(live, 1000)));
    assert.equal(live.refsSavedAt, 1000);
    live.perCharacterRefs.Rin.charRef.imagePath = '/user/images/iig_refs/new.jpg';
    live.perCharacterRefs.Ren = { charRef: { name: 'Ren', imagePath: '/user/images/iig_refs/ren.jpg' } };
    const newer = JSON.parse(JSON.stringify(refsBackup(live, 2000)));
    // The server still has the settings of time 1000.
    const server = JSON.parse(JSON.stringify(backup)); server.refsSavedAt = 1000; delete server.savedAt;
    assert.equal(restoreRefs(server, newer), true);
    assert.equal(server.perCharacterRefs.Rin.charRef.imagePath, '/user/images/iig_refs/new.jpg');
    assert.equal(server.perCharacterRefs.Ren.charRef.name, 'Ren');
    assert.equal(server.refsSavedAt, 2000);
    assert.equal(restoreRefs(server, newer), false, 'nothing left to restore');
});

test('Н18: an older backup only fills in missing characters, never undoes newer work', () => {
    const live = { refsSavedAt: 5000, perCharacterRefs: { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/newest.jpg' } } } };
    const old = { savedAt: 1000, perCharacterRefs: { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/old.jpg' } }, Ren: { charRef: { name: 'Ren' } } } };
    assert.equal(restoreRefs(live, old), true);
    assert.equal(live.perCharacterRefs.Rin.charRef.imagePath, '/user/images/iig_refs/newest.jpg');
    assert.equal(live.perCharacterRefs.Ren.charRef.name, 'Ren');
    assert.equal(restoreRefs(live, null), false);
});

test('Н18: every save writes the local copy synchronously', () => {
    delete store[SETTINGS_KEY];
    const s = host.getSettings();
    s.perCharacterRefs.Rin = { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/rin.jpg' }, userRef: { name: '' }, npcReferences: [] };
    host.save();
    const copy = JSON.parse(memory.get(REFS_BACKUP_KEY));
    assert.equal(copy.perCharacterRefs.Rin.charRef.imagePath, '/user/images/iig_refs/rin.jpg');
    assert.equal(copy.savedAt, s.refsSavedAt);
});

// ── Л5 ──
test('Л5: wearing an item without a description asks first; taking it off or a described item does not', () => {
    const w = { items: [], activeOutfits: {} };
    const bare = W.addItem(w, { name: 'Coat', category: 'full', imagePath: '/user/images/wardrobe_refs/c.png' });
    const told = W.addItem(w, { name: 'Hat', category: 'accessories', imagePath: '/user/images/wardrobe_refs/h.png', description: 'a red hat' });
    assert.equal(W.needsDescriptionChoice(w, 'Rin', 'bot', bare), true);
    assert.equal(W.needsDescriptionChoice(w, 'Rin', 'bot', told), false);
    bare.description = '   ';
    assert.equal(W.needsDescriptionChoice(w, 'Rin', 'bot', bare), true, 'blank counts as none');
    W.toggleItem(w, 'Rin', 'bot', bare.id);
    assert.equal(W.needsDescriptionChoice(w, 'Rin', 'bot', bare), false, 'taking it off needs no question');
    assert.equal(W.needsDescriptionChoice(w, '', 'bot', told), false);
});

// ── Л6 ──
test('Л6: «describe new items right away» is on by default, imported from SLAY and honoured', () => {
    assert.equal(WARDROBE_DEFAULTS.autoDescribe, true);
    assert.equal(ensureSettings({}).wardrobe.autoDescribe, true);
    assert.equal(importFromSlay({}, { items: [], autoDescribe: false }).wardrobe.autoDescribe, false);
    assert.equal(importFromSlay({}, { items: [] }).wardrobe.autoDescribe, true);
    assert.equal(W.shouldAutoDescribe({ autoDescribe: true }, ''), true);
    assert.equal(W.shouldAutoDescribe({}, ''), true);
    assert.equal(W.shouldAutoDescribe({ autoDescribe: false }, ''), false);
    assert.equal(W.shouldAutoDescribe({ autoDescribe: true }, 'Профиль не выбран'), false);
});

// ── Л7 ──
test('Л7: the same picked bytes find the path saved before; SLAY entries count too', async () => {
    const a = await sha256Hex(new TextEncoder().encode('picture bytes'));
    const b = await sha256Hex(new TextEncoder().encode('picture bytes'));
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(a, b);
    const s = {};
    assert.equal(knownRefPath(s.refHashMap, a), '');
    rememberRefPath(s, a, '/user/images/iig_refs/iig_ref_Rin_1.jpg', 10);
    assert.equal(knownRefPath(s.refHashMap, a), '/user/images/iig_refs/iig_ref_Rin_1.jpg');
    assert.equal(knownRefPath({ old: '/user/images/iig_refs/slay.jpg' }, 'old'), '/user/images/iig_refs/slay.jpg', "SLAY's bare string entry");
    forgetRefPath(s, a);
    assert.equal(knownRefPath(s.refHashMap, a), '');
    for (let i = 0; i < 1005; i++) rememberRefPath(s, `h${i}`, `/p${i}`, i);
    assert.equal(Object.keys(s.refHashMap).length, 1000);
    assert.equal(knownRefPath(s.refHashMap, 'h0'), '', 'oldest dropped');
    assert.equal(knownRefPath(s.refHashMap, 'h1004'), '/p1004');
});

// ── Р8 ──
test('Р8: flat portraits move once into the first character opened', () => {
    const s = { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/rin.jpg' }, userRef: { name: 'Me', imagePath: '' }, npcReferences: [{ name: 'Ren', imagePath: '/user/images/iig_refs/ren.jpg' }], perCharacterRefs: {} };
    assert.equal(moveFlatRefsOnce(s, 'Rin'), true);
    assert.equal(s.perCharacterRefs.Rin.charRef.imagePath, '/user/images/iig_refs/rin.jpg');
    assert.equal(s.perCharacterRefs.Rin.npcReferences[0].name, 'Ren');
    assert.notEqual(s.perCharacterRefs.Rin.charRef, s.charRef, 'a copy');
    assert.equal(s.flatRefsMigrated, true);
    assert.equal(moveFlatRefsOnce(s, 'Other'), false, 'only once');
    assert.equal(s.perCharacterRefs.Other, undefined);
});

test('Р8: no move when characters already have their own slots, or nothing flat has a picture', () => {
    const s = { charRef: { imagePath: '/user/images/iig_refs/rin.jpg' }, perCharacterRefs: { Ren: {} } };
    moveFlatRefsOnce(s, 'Rin');
    assert.equal(s.perCharacterRefs.Rin, undefined);
    assert.equal(s.flatRefsMigrated, true);
    const empty = { charRef: { name: 'x', imagePath: '' }, perCharacterRefs: {} };
    moveFlatRefsOnce(empty, 'Rin');
    assert.equal(empty.perCharacterRefs.Rin, undefined);
    assert.equal(moveFlatRefsOnce({ perCharacterRefs: {} }, ''), false, 'no character open: wait');
});

test('Р8: the host moves flat portraits on the first read with a character open', () => {
    store[SETTINGS_KEY] = { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/flat.jpg' }, userRef: { name: '' }, npcReferences: [], perCharacterRefs: {} };
    const s = host.getSettings();
    assert.equal(s.perCharacterRefs.Rin.charRef.imagePath, '/user/images/iig_refs/flat.jpg');
    assert.equal(s.flatRefsMigrated, true);
});

// ── Р9 ──
test('Р9: a SLAY v3 wardrobe (items under wardrobes, scalar slots) imports with its items and outfits', () => {
    const v3 = {
        wardrobes: { Rin: { bot: [{ id: 'i1', name: 'Coat', imagePath: '/user/images/wardrobe_refs/coat.png', description: 'a coat' }], user: [{ id: 'i2', name: 'Dress' }] } },
        activeOutfits: { Rin: { bot: 'i1', user: null } },
    };
    const out = importFromSlay({}, v3);
    assert.deepEqual(out.wardrobe.items.map(i => i.id), ['i1', 'i2']);
    assert.equal(out.wardrobe.items[0].category, 'full');
    assert.equal(out.wardrobe.activeOutfits.Rin.bot.full, 'i1');
    assert.equal(out.wardrobe.activeOutfits.Rin.user.full, null);
    assert.equal(W.wornItems(out.wardrobe, 'Rin', 'bot')[0].name, 'Coat');
    assert.equal(v3.wardrobes.Rin.bot.length, 1, "SLAY's data is untouched");
    assert.ok(out.importedFromSlay);
});

test('Р9: a v4 wardrobe passes through the conversion unchanged', () => {
    const v4 = { items: [{ id: 'a' }], activeOutfits: { Rin: { mode: 'full', bot: { full: 'a' }, user: { full: null } } } };
    const copy = JSON.parse(JSON.stringify(v4));
    assert.deepEqual(convertSlayV3Wardrobe(copy), v4);
});

// ── Р10 ──
test('Р10: SLAY wardrobe note is judged by its wardrobe switch, not its picture switch', () => {
    assert.equal(slayWardrobeNoteOn({ [SLAY_IMAGE_KEY]: { enabled: false }, [SLAY_WARDROBE_KEY]: { wardrobeEnabled: true } }, true), true, 'pictures off, wardrobe on: its note is there');
    assert.equal(slayWardrobeNoteOn({ [SLAY_WARDROBE_KEY]: {} }, true), true);
    assert.equal(slayWardrobeNoteOn({ [SLAY_IMAGE_KEY]: { enabled: true }, [SLAY_WARDROBE_KEY]: { wardrobeEnabled: false } }, true), false, 'wardrobe off: no SLAY note');
    assert.equal(slayWardrobeNoteOn({ [SLAY_WARDROBE_KEY]: { wardrobeEnabled: true } }, false), false, 'SLAY not loaded');
});

test('Р10: the host reports the SLAY wardrobe as active with its pictures off', () => {
    store[SLAY_IMAGE_KEY] = { enabled: false };
    store[SLAY_WARDROBE_KEY] = { wardrobeEnabled: true };
    globalThis.slayWardrobe = {};
    try {
        assert.equal(host.slayIsRunning(), false);
        assert.equal(host.slayWardrobeIsActive(), true);
    } finally { delete globalThis.slayWardrobe; delete store[SLAY_IMAGE_KEY]; delete store[SLAY_WARDROBE_KEY]; }
});
