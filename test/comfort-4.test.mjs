// Release 0.12.0 (comfort plan, release 4): wardrobe. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';
import { TAG_KEYS, TAG_MAX_LENGTH, TAGS_PER_ITEM, tagLabel, normalizeTag, tagsOf, hasTag, toggleTag, allTags, usedTags, tagLine } from '../src/core/wardrobe-tags.js';
import { isPng, crc32, readPngText, insertPngText, cardPayload, writeOutfitCard, readOutfitCard, cardFileName, CARD_KEYWORD, CARD_SPEC, CARD_DESCRIPTION_MAX } from '../src/core/outfit-card.js';

const it = (id, category, extra = {}) => ({ id, name: id, category, description: `${id} text`, ...extra });
const wardrobe = () => ({
    items: [it('dress', 'full'), it('gown', 'full'), it('shirt', 'top'), it('jeans', 'bottom'), it('boots', 'shoes'), it('chain', 'accessories'), it('braid', 'hair')],
    activeOutfits: {},
});
const names = (w, who = 'bot') => W.wornItems(w, 'Rin', who).map(o => o.id);
const separates = (w) => { for (const id of ['shirt', 'jeans', 'boots', 'chain']) W.toggleItem(w, 'Rin', 'bot', id); };

// A PNG of one pixel, built here so that the test does not lean on a file.
function tinyPng() {
    const chunk = (type, data) => {
        const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
        dv.setUint32(0, data.length);
        for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
        out.set(data, 8);
        dv.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
        return out;
    };
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), chunk('IDAT', new Uint8Array([1, 2, 3, 4])), chunk('IEND', new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}

// ── W2: back to separates, back to the full outfit, undo ──

test('W2: a full outfit over separates keeps them aside and one call brings them back', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.deepEqual(names(w), ['dress', 'chain'], 'worn as before this release: the dress and what goes with both');
    const aside = W.asideItems(w, 'Rin', 'bot');
    assert.equal(aside.mode, 'parts');
    assert.deepEqual(aside.items.map(o => o.id), ['shirt', 'jeans', 'boots']);
    assert.deepEqual(W.bringBack(w, 'Rin', 'bot').map(o => o.id), ['shirt', 'jeans', 'boots']);
    assert.deepEqual(names(w), ['shirt', 'jeans', 'boots', 'chain']);
    assert.deepEqual(W.asideItems(w, 'Rin', 'bot').items.map(o => o.id), ['dress'], 'and now the dress can come back');
    W.bringBack(w, 'Rin', 'bot');
    assert.deepEqual(names(w), ['dress', 'chain']);
});

test('W2: what is aside is not worn and does not reach the model', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.equal(W.wornCount(w, 'Rin'), 2);
    assert.equal(W.buildDescription(w, 'Rin', 'bot'), 'FULL: dress text ACCESSORIES: chain text');
    assert.doesNotMatch(W.outfitInjection(w, 'Rin'), /shirt|jeans|boots/);
    assert.equal(W.isWorn(w, 'Rin', 'bot', 'shirt'), false);
});

test('W2: the dress taken off still leaves the separates one tap away', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.deepEqual(names(w), ['chain']);
    assert.deepEqual(W.asideItems(w, 'Rin', 'bot').items.map(o => o.id), ['shirt', 'jeans', 'boots']);
    W.bringBack(w, 'Rin', 'bot');
    assert.deepEqual(names(w), ['shirt', 'jeans', 'boots', 'chain']);
    assert.equal(W.asideItems(w, 'Rin', 'bot'), null, 'nothing was pushed off this time');
});

test('W2: one new piece does not drag the old separates back by itself', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    w.items.push(it('tee', 'top'));
    W.toggleItem(w, 'Rin', 'bot', 'tee');
    assert.deepEqual(names(w), ['tee', 'chain']);
    assert.equal(W.asideItems(w, 'Rin', 'bot'), null, 'the person started a new set of separates: the old one is let go');
});

test('W2: another full outfit keeps the separates aside', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.toggleItem(w, 'Rin', 'bot', 'gown');
    assert.deepEqual(names(w), ['gown', 'chain']);
    assert.deepEqual(W.asideItems(w, 'Rin', 'bot').items.map(o => o.id), ['shirt', 'jeans', 'boots']);
});

test('W2: a piece deleted, moved or given away meanwhile does not come back', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.removeItem(w, 'shirt');
    W.findItem(w, 'jeans').category = 'top';
    W.setOwner(w, 'boots', W.USER_OWNER);
    assert.equal(W.asideItems(w, 'Rin', 'bot'), null);
    assert.equal(W.bringBack(w, 'Rin', 'bot'), null);
    assert.deepEqual(names(w), ['dress', 'chain']);
});

test('W2: each figure has its own aside', () => {
    const w = wardrobe();
    separates(w);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.equal(W.asideItems(w, 'Rin', 'user'), null);
    assert.equal(W.asideItems(w, 'Ren', 'bot'), null);
    assert.equal(W.asideItems(w, '', 'bot'), null);
});

test('W2: separates that SLAY left in their slots under a full outfit are kept aside on the next full outfit', () => {
    const w = wardrobe();
    w.activeOutfits.Rin = { mode: 'full', botMode: 'full', userMode: 'full', bot: { full: 'dress', top: 'shirt', bottom: 'jeans' }, user: {} };
    assert.deepEqual(names(w), ['dress']);
    W.toggleItem(w, 'Rin', 'bot', 'gown');
    assert.deepEqual(W.asideItems(w, 'Rin', 'bot').items.map(o => o.id), ['shirt', 'jeans']);
});

test('W2: undo goes back one step, a full outfit and separates alike', () => {
    const w = wardrobe();
    separates(w);
    const before = W.outfitSnapshot(w, 'Rin', 'bot');
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.equal(W.outfitChanged(w, before), true);
    assert.equal(W.restoreSnapshot(w, before), true);
    assert.deepEqual(names(w), ['shirt', 'jeans', 'boots', 'chain']);
    assert.equal(W.asideItems(w, 'Rin', 'bot'), null, 'the aside is as it was before too');
    assert.equal(W.outfitChanged(w, before), false);
});

test('W2: undo of taking a thing off puts it back, and of a brought-back set returns the dress', () => {
    const w = wardrobe();
    separates(w);
    let before = W.outfitSnapshot(w, 'Rin', 'bot');
    W.toggleItem(w, 'Rin', 'bot', 'chain');
    W.restoreSnapshot(w, before);
    assert.deepEqual(names(w), ['shirt', 'jeans', 'boots', 'chain']);
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    before = W.outfitSnapshot(w, 'Rin', 'bot');
    W.bringBack(w, 'Rin', 'bot');
    W.restoreSnapshot(w, before);
    assert.deepEqual(names(w), ['dress', 'chain']);
    assert.deepEqual(W.asideItems(w, 'Rin', 'bot').items.map(o => o.id), ['shirt', 'jeans', 'boots']);
});

test('W2: undo never puts back a thing that was deleted or given to someone else', () => {
    const w = wardrobe();
    separates(w);
    const before = W.outfitSnapshot(w, 'Rin', 'bot');
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.removeItem(w, 'shirt');
    W.setOwner(w, 'jeans', 'Ren');
    W.restoreSnapshot(w, before);
    assert.deepEqual(names(w), ['boots', 'chain']);
    assert.equal(w.activeOutfits.Rin.bot.top, null);
});

test('W2: a snapshot is a copy, belongs to one figure, and nothing happens without a character', () => {
    const w = wardrobe();
    separates(w);
    const before = W.outfitSnapshot(w, 'Rin', 'bot');
    W.toggleItem(w, 'Rin', 'user', 'gown');
    assert.equal(W.outfitChanged(w, before), false, 'the other figure changed, not this one');
    W.toggleItem(w, 'Rin', 'bot', 'boots');
    assert.equal(before.slots.shoes, 'boots');
    W.restoreSnapshot(w, before);
    assert.deepEqual(names(w, 'user'), ['gown'], 'the other figure is left alone');
    assert.equal(W.outfitSnapshot(w, '', 'bot'), null);
    assert.equal(W.restoreSnapshot(w, null), false);
    assert.equal(W.outfitChanged(w, null), false);
});

// ── W1: who a «wear» button outside the grid dresses ──

test('W1: a new thing is put on its owner, a shared one on the figure of the open tab', () => {
    assert.equal(W.wearerFor({ owner: W.USER_OWNER }, 'bot'), 'user');
    assert.equal(W.wearerFor({ owner: 'Rin' }, 'user'), 'bot');
    assert.equal(W.wearerFor({}, 'user'), 'user');
    assert.equal(W.wearerFor({ owner: '' }, 'bot'), 'bot');
});

// ── W4: tags ──

test('W4: the seven tags SLAY had, by key', () => {
    assert.deepEqual([...TAG_KEYS], ['street', 'home', 'evening', 'sleep', 'sport', 'beach', 'other']);
    assert.equal(tagLabel('home'), 'Дом');
    assert.equal(tagLabel('работа'), 'работа', 'an own tag is its own name');
});

test('W4: a typed tag is tidied; a built-in one is found by key or by name, an own one by any letter case', () => {
    assert.equal(normalizeTag('  Дом '), 'home');
    assert.equal(normalizeTag('HOME'), 'home');
    assert.equal(normalizeTag('  на   работу '), 'на работу');
    assert.equal(normalizeTag('Миссия', ['миссия']), 'миссия');
    assert.equal(normalizeTag(''), '');
    assert.equal(normalizeTag(null), '');
    assert.equal(normalizeTag('a, b'), 'a b', 'no commas inside a tag');
    assert.equal(normalizeTag('x'.repeat(80)).length, TAG_MAX_LENGTH);
});

test('W4: tags of an item are a clean list whatever was stored', () => {
    assert.deepEqual(tagsOf({ tags: ['home', 'home', '', 7, null, ' street ', 'Работа', 'работа'] }), ['home', 'street', 'Работа']);
    assert.deepEqual(tagsOf({ tags: 'home' }), []);
    assert.deepEqual(tagsOf({}), []);
    assert.deepEqual(tagsOf(null), []);
    assert.equal(tagsOf({ tags: Array.from({ length: 40 }, (_, i) => `t${i}`) }).length, TAGS_PER_ITEM);
});

test('W4: a tap puts a tag on and the next one takes it off; several can be on', () => {
    const item = { tags: ['home'] };
    assert.equal(toggleTag(item, 'street'), true);
    assert.deepEqual(item.tags, ['home', 'street']);
    assert.equal(toggleTag(item, 'home'), false);
    assert.deepEqual(item.tags, ['street']);
    assert.equal(hasTag(item, 'street'), true);
    assert.equal(hasTag(item, ''), false);
    const bare = {};
    toggleTag(bare, 'работа');
    assert.deepEqual(bare.tags, ['работа']);
    assert.equal(toggleTag(null, 'home'), false);
});

test('W4: the filter list holds only tags some item has, with a count; own tags come after the built-in ones', () => {
    const items = [{ tags: ['home', 'работа'] }, { tags: ['home'] }, { tags: ['beach'] }, { tags: [] }, { tags: ['Бал'] }];
    assert.deepEqual(usedTags(items).map(t => `${t.key}:${t.count}`), ['home:2', 'beach:1', 'Бал:1', 'работа:1']);
    assert.equal(usedTags(items)[0].label, 'Дом');
    assert.deepEqual(usedTags([]), []);
    assert.deepEqual(allTags(items), [...TAG_KEYS, 'Бал', 'работа'], 'the chips offer all seven and the own tags in use');
    assert.deepEqual(allTags([], ['новый', 'home']), [...TAG_KEYS, 'новый'], 'a tag that came with a file is offered too');
});

test('W4: an own tag nobody carries any more is gone from both lists', () => {
    const items = [{ tags: ['работа'] }];
    toggleTag(items[0], 'работа');
    assert.deepEqual(usedTags(items), []);
    assert.deepEqual(allTags(items), [...TAG_KEYS]);
});

test('W4: tag, section and search narrow the list together', () => {
    const items = [
        { id: 'a', name: 'Old sweater', category: 'top', tags: ['home'] },
        { id: 'b', name: 'Linen shirt', category: 'top', tags: ['home', 'street'] },
        { id: 'c', name: 'Slippers', category: 'shoes', tags: ['home'] },
        { id: 'd', name: 'Boots', category: 'shoes', tags: ['street'] },
        { id: 'e', name: 'Braid', category: 'hair' },
    ];
    const ids = (opts) => W.filterItems(items, opts).map(o => o.id).sort().join('');
    assert.equal(ids({ tag: 'home' }), 'abc');
    assert.equal(ids({ tag: 'home', category: 'top' }), 'ab');
    assert.equal(ids({ tag: 'home', category: 'top', query: 'shirt' }), 'b');
    assert.equal(ids({ tag: 'beach' }), '');
    assert.equal(ids({ tag: '' }), 'abcde', 'no tag chosen: everything');
    items[1].favourite = true;
    assert.equal(ids({ tag: 'street', category: 'fav' }), 'b', 'the star narrows with a tag as well');
});

test('W4: the line under a name, and its English', () => {
    assert.equal(tagLine({ tags: ['home', 'street', 'работа'] }), 'Дом · Улица · работа');
    assert.equal(tagLine({}), '');
});

test('W4: a new item takes its tags clean, and tags are never part of what a model gets', () => {
    const w = wardrobe();
    const item = W.addItem(w, { name: 'Robe', category: 'full', description: 'a soft robe', tags: ['home', 'home', 'после душа'] });
    assert.deepEqual(item.tags, ['home', 'после душа']);
    assert.deepEqual(W.addItem(w, { name: 'Plain' }).tags, []);
    W.toggleItem(w, 'Rin', 'bot', item.id);
    assert.equal(W.buildDescription(w, 'Rin', 'bot'), 'FULL: a soft robe');
    assert.doesNotMatch(W.outfitInjection(w, 'Rin'), /home|душа|Дом/);
});

// ── W5: one item as a PNG with its details inside ──

test('W5: a text chunk goes into a PNG in front of IEND and reads back; the picture stays a PNG', () => {
    const png = tinyPng();
    assert.equal(isPng(png), true);
    assert.equal(readPngText(png, 'note'), null);
    const out = insertPngText(png, 'note', 'hello');
    assert.equal(isPng(out), true);
    assert.equal(readPngText(out, 'note'), 'hello');
    assert.equal(readPngText(out, 'other'), null);
    assert.equal(String.fromCharCode(...out.subarray(out.length - 8, out.length - 4)), 'IEND', 'IEND is still the last chunk');
    assert.equal(out.length, png.length + 12 + 'note'.length + 1 + 'hello'.length);
    const again = insertPngText(out, 'note', 'second');
    assert.equal(readPngText(again, 'note'), 'second', 'an older chunk of the same keyword is replaced, not kept beside');
    assert.equal(again.length, png.length + 12 + 'note'.length + 1 + 'second'.length);
});

test('W5: the chunk carries a right CRC', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
    const out = insertPngText(tinyPng(), 'k', 'v');
    const dv = new DataView(out.buffer);
    let off = 8, checked = 0;
    while (off < out.length) {
        const len = dv.getUint32(off);
        assert.equal(dv.getUint32(off + 8 + len), crc32(out, off + 4, off + 8 + len));
        off += 12 + len; checked++;
    }
    assert.equal(checked, 4);
});

test('W5: not a PNG, a cut-off file and a made-up length are refused quietly', () => {
    assert.equal(isPng(new Uint8Array([255, 216, 255, 224])), false);
    assert.equal(isPng(null), false);
    assert.equal(readPngText(new Uint8Array([1, 2, 3]), 'k'), null);
    assert.throws(() => insertPngText(new Uint8Array([1, 2, 3]), 'k', 'v'), /not a PNG/);
    const cut = insertPngText(tinyPng(), 'k', 'v').subarray(0, 40);
    assert.equal(readPngText(cut, 'k'), null);
    assert.throws(() => insertPngText(tinyPng().subarray(0, 33), 'k', 'v'), /IEND/);
    const lying = tinyPng();
    new DataView(lying.buffer).setUint32(8, 0xFFFFFFF0);
    assert.equal(readPngText(lying, 'k'), null);
    assert.equal(readOutfitCard(lying), null);
});

test('W5: an item goes out with its name, description, section and tags, and nothing local', () => {
    const item = { id: 'secret-id', name: 'Красное платье', description: 'a red dress — «silk»', category: 'full', tags: ['evening', 'бал'], owner: 'Rin', imagePath: '/user/images/wardrobe_refs/x.png', favourite: true, hidden: true, addedAt: 5, lastWornAt: 6, ownFile: true };
    const payload = cardPayload(item);
    assert.equal(payload.spec, CARD_SPEC);
    assert.deepEqual(payload.item, { name: 'Красное платье', description: 'a red dress — «silk»', category: 'full', forWho: 'bot', gender: 'unisex', tags: ['evening', 'бал'] });
    assert.doesNotMatch(JSON.stringify(payload), /secret-id|Rin|wardrobe_refs|favourite|hidden|addedAt/);
    assert.equal(cardPayload({ owner: W.USER_OWNER }).item.forWho, 'user');
    assert.equal(cardPayload({}).item.forWho, 'all');
    assert.equal(cardPayload({ category: 'cape' }).item.category, 'full');
});

test('W5: what was written reads back, letters of any alphabet included', () => {
    const item = { name: 'Красное платье', description: 'a red dress — «silk» 絹', category: 'top', tags: ['evening', 'бал'] };
    const file = writeOutfitCard(tinyPng(), item);
    assert.deepEqual(readOutfitCard(file), { name: 'Красное платье', description: 'a red dress — «silk» 絹', category: 'top', tags: ['evening', 'бал'] });
    assert.match(readPngText(file, CARD_KEYWORD), /^[A-Za-z0-9+/=]+$/, 'the chunk itself is plain letters, as the format wants');
});

test('W5: a file written by SLAY Images is read', () => {
    const slay = { spec: 'slay_wardrobe_item', spec_version: '1.0', item: { name: 'Пижама', description: 'striped pyjamas', category: 'full', forWho: 'user', gender: 'female', tags: ['sleep', 'home'] } };
    const bytes = new TextEncoder().encode(JSON.stringify(slay));
    const file = insertPngText(tinyPng(), 'slaywardrobe', btoa(String.fromCharCode(...bytes)));
    assert.deepEqual(readOutfitCard(file), { name: 'Пижама', description: 'striped pyjamas', category: 'full', tags: ['sleep', 'home'] });
});

test('W5: a plain PNG, someone else\'s chunk and broken data give nothing; long texts are cut', () => {
    assert.equal(readOutfitCard(tinyPng()), null);
    assert.equal(readOutfitCard(insertPngText(tinyPng(), CARD_KEYWORD, 'not base64 at all!')), null);
    assert.equal(readOutfitCard(insertPngText(tinyPng(), CARD_KEYWORD, btoa('{"spec":"other","item":{}}'))), null);
    assert.equal(readOutfitCard(insertPngText(tinyPng(), CARD_KEYWORD, btoa('{"spec":"slay_wardrobe_item"}'))), null);
    assert.equal(readOutfitCard(insertPngText(tinyPng(), 'chara', btoa('{}'))), null);
    assert.equal(readOutfitCard(new Uint8Array([1, 2, 3])), null);
    const long = writeOutfitCard(tinyPng(), { name: 'n'.repeat(500), description: 'd'.repeat(9000), tags: Array.from({ length: 30 }, (_, i) => `t${i}`) });
    const back = readOutfitCard(long);
    assert.equal(back.name.length, 100);
    assert.equal(back.description.length, CARD_DESCRIPTION_MAX);
    assert.equal(back.tags.length, TAGS_PER_ITEM);
    const odd = btoa(JSON.stringify({ spec: CARD_SPEC, item: { name: 5, description: null, category: 'wings', tags: 'home' } }));
    assert.deepEqual(readOutfitCard(insertPngText(tinyPng(), CARD_KEYWORD, odd)), { name: '5', description: '', category: 'full', tags: [] });
});

test('W5: the file name keeps letters of the item\'s name and nothing a disk dislikes', () => {
    assert.equal(cardFileName('Красное платье'), 'outfit_Красное_платье.png');
    assert.equal(cardFileName('a/b\\c:d*e?"<>|'), 'outfit_abcde.png');
    assert.equal(cardFileName(''), 'outfit_item.png');
    assert.equal(cardFileName('../..'), 'outfit_item.png');
});
