import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';
import { characterRefs, listedNpcs, addNpc, removeNpc, refNames, planReferences } from '../src/core/refs.js';
import { ensureSettings } from '../src/core/settings.js';

const wardrobe = () => ({
    wardrobeEnabled: true,
    items: [
        { id: 'full1', name: 'Vest', category: 'full', description: 'a vest and tie', addedAt: 1, favourite: true },
        { id: 'full2', name: 'Dress', category: 'full', description: '', addedAt: 5 },
        { id: 'top1', name: 'Sweater', category: 'top', description: 'brown sweater', addedAt: 2 },
        { id: 'bot1', name: 'Trousers', category: 'bottom', description: 'grey trousers', addedAt: 3 },
        { id: 'acc1', name: 'Glasses', category: 'accessories', description: 'round glasses', addedAt: 4, hidden: true },
    ],
    activeOutfits: {},
});

test('tap wears, second tap takes off', () => {
    const w = wardrobe();
    assert.equal(W.toggleItem(w, 'Rin', 'bot', 'full1', 100), 'on');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['full1']);
    assert.equal(w.items[0].lastWornAtBot, 100);
    assert.equal(W.toggleItem(w, 'Rin', 'bot', 'full1'), 'off');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot'), []);
});

test('a full outfit and separate pieces replace each other; accessories go with both', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'full1');
    W.toggleItem(w, 'Rin', 'bot', 'acc1');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['full1', 'acc1']);
    W.toggleItem(w, 'Rin', 'bot', 'top1');
    W.toggleItem(w, 'Rin', 'bot', 'bot1');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['top1', 'bot1', 'acc1']);
    W.toggleItem(w, 'Rin', 'bot', 'full2');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['full2', 'acc1']);
});

test('the two figures and different characters do not touch each other', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'full1');
    W.toggleItem(w, 'Rin', 'user', 'top1');
    W.toggleItem(w, 'Ren', 'bot', 'full2');
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['full1']);
    assert.deepEqual(W.wornItems(w, 'Rin', 'user').map(o => o.id), ['top1']);
    assert.deepEqual(W.wornItems(w, 'Ren', 'bot').map(o => o.id), ['full2']);
    assert.equal(W.isWorn(w, 'Ren', 'bot', 'full1'), false);
});

test('no character or unknown item: nothing happens', () => {
    const w = wardrobe();
    assert.equal(W.toggleItem(w, '', 'bot', 'full1'), null);
    assert.equal(W.toggleItem(w, 'Rin', 'bot', 'nope'), null);
    assert.deepEqual(W.wornItems(w, '', 'bot'), []);
});

test('an outfit record in SLAY\'s shape is read as is', () => {
    const w = wardrobe();
    w.activeOutfits.Rin = { mode: 'full', botMode: 'parts', bot: { full: 'full1', top: 'top1', bottom: null }, user: { full: 'full2' } };
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot').map(o => o.id), ['top1']);
    assert.deepEqual(W.wornItems(w, 'Rin', 'user').map(o => o.id), ['full2']);
    assert.equal(W.fullItem(w, 'Rin', 'user').id, 'full2');
    assert.equal(W.fullItem(w, 'Rin', 'bot'), null);
    assert.deepEqual(W.partItems(w, 'Rin', 'bot').map(o => o.id), ['top1']);
});

test('description and the chat note', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'full1');
    W.toggleItem(w, 'Rin', 'bot', 'acc1');
    W.toggleItem(w, 'Rin', 'user', 'full2');
    assert.equal(W.buildDescription(w, 'Rin', 'bot'), 'FULL: a vest and tie ACCESSORIES: round glasses');
    assert.equal(W.buildDescription(w, 'Rin', 'user'), '', 'an item without a description adds nothing');
    const note = W.outfitInjection(w, 'Rin');
    assert.match(note, /Rin is currently wearing: FULL: a vest and tie/);
    assert.ok(!note.includes('{{user}}'));
    assert.equal(W.outfitInjection({ ...w, wardrobeEnabled: false }, 'Rin'), '');
    assert.equal(W.outfitInjection(w, ''), '');
});

test('prompt prefix only for the figures named in the picture', () => {
    assert.equal(W.outfitPromptPrefix({ botDesc: 'A', userDesc: 'B', charInPrompt: true, userInPrompt: false }), "[Clothing reference only, avoid copying the pose] [Character's current outfit: A]");
    assert.equal(W.outfitPromptPrefix({ botDesc: 'A', userDesc: 'B' }), '');
    assert.match(W.outfitPromptPrefix({ botDesc: 'A', userDesc: 'B', charInPrompt: true, userInPrompt: true }), /Character's.*User's current outfit: B/);
});

test('category chips: all, one category, favourites; hidden items stay out unless asked', () => {
    const w = wardrobe();
    assert.deepEqual(W.filterItems(w.items).map(o => o.id), ['full1', 'full2', 'bot1', 'top1']);
    assert.deepEqual(W.filterItems(w.items, { category: 'full' }).map(o => o.id), ['full1', 'full2']);
    assert.deepEqual(W.filterItems(w.items, { category: 'fav' }).map(o => o.id), ['full1']);
    assert.deepEqual(W.filterItems(w.items, { category: 'accessories' }), []);
    assert.deepEqual(W.filterItems(w.items, { category: 'accessories', showHidden: true }).map(o => o.id), ['acc1']);
    assert.equal(W.hiddenCount(w.items), 1);
    assert.deepEqual(Object.keys(W.CATEGORIES), ['full', 'top', 'bottom', 'shoes', 'accessories', 'hair']);
});

test('add and remove; removing takes the item off everyone', () => {
    const w = wardrobe();
    const item = W.addItem(w, { name: ' Coat ', category: 'weird', imagePath: '/p.png' }, 50);
    assert.equal(item.name, 'Coat');
    assert.equal(item.category, 'full');
    W.toggleItem(w, 'Rin', 'bot', item.id);
    W.toggleItem(w, 'Ren', 'user', item.id);
    assert.equal(W.removeItem(w, item.id).id, item.id);
    assert.deepEqual(W.wornItems(w, 'Rin', 'bot'), []);
    assert.deepEqual(W.wornItems(w, 'Ren', 'user'), []);
    assert.equal(W.removeItem(w, 'nope'), null);
});

test('a picture file is deleted only when nothing else uses it', () => {
    const w = { items: [{ id: 'a', imagePath: '/x.png' }, { id: 'b', imagePath: '/x.png' }, { id: 'c', imagePath: '/y.png' }] };
    assert.equal(W.fileStillUsed(w, '/x.png', { ignoreId: 'a' }), true);
    assert.equal(W.fileStillUsed(w, '/y.png', { ignoreId: 'c' }), false);
    assert.equal(W.fileStillUsed(w, '/y.png', { ignoreId: 'c', alsoUsed: new Set(['/y.png']) }), true, 'SLAY still points at it');
    assert.equal(W.fileStillUsed(w, '', {}), false);
});

test('collage grid and picture source', () => {
    assert.deepEqual(W.collageGrid(2), { cols: 2, rows: 1 });
    assert.deepEqual(W.collageGrid(4), { cols: 2, rows: 2 });
    assert.deepEqual(W.collageGrid(5), { cols: 3, rows: 2 });
    assert.equal(W.itemSrc({ imagePath: '/a.png', base64: 'zz' }), '/a.png');
    assert.equal(W.itemSrc({ base64: 'zz' }), 'data:image/png;base64,zz');
    assert.equal(W.itemSrc({}), '');
});

// ── portraits ──

test('portrait slots: per character, no empty extra slots created', () => {
    const s = ensureSettings({});
    const refs = characterRefs(s, 'Rin');
    assert.deepEqual(refs.npcReferences, []);
    assert.equal(characterRefs(s, 'Rin'), refs);
    assert.equal(characterRefs(s, ''), s, 'no character open: the flat slots');
});

test('extra characters: SLAY\'s empty padding is not listed, added ones are', () => {
    const refs = { charRef: {}, userRef: {}, npcReferences: [{ name: '', imagePath: '' }, { name: 'Ren', imagePath: '' }, { name: '', imagePath: '/p.jpg' }, { name: '' }] };
    assert.deepEqual(listedNpcs(refs).map(x => x.index), [1, 2]);
    const i = addNpc(refs);
    assert.deepEqual(listedNpcs(refs).map(x => x.index), [1, 2, i]);
    assert.equal(removeNpc(refs, 1).name, 'Ren');
    assert.equal(removeNpc(refs, 99), null);
});

test('refNames for the summary line', () => {
    const refs = { charRef: { name: 'Rin, Рин' }, userRef: { name: '' }, npcReferences: [{ name: 'Ren; R' }] };
    assert.deepEqual(refNames(refs, 'CardName', 'Mira'), ['Rin', 'Mira', 'Ren']);
});

const planSettings = (over = {}) => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', model: 'gpt-image-2' }, over);
    return s;
};
const refs = () => ({
    charRef: { name: 'Rin', imagePath: '/rin.jpg' }, userRef: { name: 'Mira', imagePath: '/mira.jpg' },
    npcReferences: [{ name: 'Ren', imagePath: '/ren.jpg' }, { name: 'Kai', imagePath: '/kai.jpg' }],
});

test('plan: faces, outfits, extra characters, in that order, only for names in the prompt', () => {
    const p = planReferences({ settings: planSettings(), refs: refs(), prompt: 'Rin and Ren at a table', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.plan.map(d => d.label), ['char_face', 'char_outfit', 'npc_matched']);
    assert.equal(p.charInPrompt, true);
    assert.equal(p.userInPrompt, false);
    assert.equal(p.textBot, true);
    assert.equal(p.textUser, false);
});

test('plan: the «what to send» choice decides photo and text per figure', () => {
    const s = planSettings();
    s.wardrobe.sendBot = 'text'; s.wardrobe.sendUser = 'photo';
    const p = planReferences({ settings: s, refs: refs(), prompt: 'Rin and Mira', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.plan.map(d => d.label), ['char_face', 'user_face', 'user_outfit']);
    assert.equal(p.textBot, true);
    assert.equal(p.textUser, false);
    s.wardrobe.sendBot = 'none'; s.wardrobe.sendUser = 'none';
    const none = planReferences({ settings: s, refs: refs(), prompt: 'Rin and Mira', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(none.plan.map(d => d.label), ['char_face', 'user_face']);
    assert.equal(none.textBot || none.textUser, false);
});

test('plan: wardrobe off sends no clothes; a portrait switched off is not sent', () => {
    const s = planSettings({ sendCharAvatar: false });
    s.wardrobe.wardrobeEnabled = false;
    const p = planReferences({ settings: s, refs: refs(), prompt: 'Rin and Mira', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.plan.map(d => d.label), ['user_face']);
});

test('plan: capped at 5, at 14 for nano banana / Gemini, at 16 for GPT Image', () => {
    const many = refs();
    many.npcReferences = Array.from({ length: 20 }, (_, i) => ({ name: `Npc${i}x`, imagePath: `/n${i}.jpg` }));
    const prompt = 'Rin, Mira, ' + many.npcReferences.map(n => n.name).join(', ');
    const five = planReferences({ settings: planSettings({ model: 'flux-pro' }), refs: many, prompt, charName: 'Rin', userName: 'Mira' });
    assert.equal(five.plan.length, 5);
    assert.equal(five.max, 5);
    const banana = planReferences({ settings: planSettings({ model: 'nano-banana-pro' }), refs: many, prompt, charName: 'Rin', userName: 'Mira' });
    assert.equal(banana.plan.length, 14);
    const gemini = planReferences({ settings: planSettings({ apiType: 'gemini', model: 'x' }), refs: many, prompt, charName: 'Rin', userName: 'Mira' });
    assert.equal(gemini.plan.length, 14);
    const gpt = planReferences({ settings: planSettings({ model: 'gpt-image-2' }), refs: many, prompt, charName: 'Rin', userName: 'Mira' });
    assert.equal(gpt.plan.length, 16);
    assert.equal(gpt.max, 16);
});

test('plan: an empty name field falls back to the card and persona names', () => {
    const r = { charRef: { name: '', imagePath: '/a.jpg' }, userRef: { name: '', imagePath: '' }, npcReferences: [] };
    const p = planReferences({ settings: planSettings(), refs: r, prompt: 'Rin smiles', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.plan.map(d => d.label), ['char_face', 'char_outfit']);
    assert.equal(p.charDisplay, 'Rin');
});
