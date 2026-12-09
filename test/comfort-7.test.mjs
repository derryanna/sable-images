// Release 0.15.0 (comfort plan, release 7): outfits for extra people. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';
import { ensureSettings } from '../src/core/settings.js';
import { addNpc, addPerson, ensurePeopleIds, wardrobePeople, peopleFor, peopleNamed, peopleOutfitTags, planReferences, naiPortraitSources } from '../src/core/refs.js';
import { dressCharacters, refInstructions } from '../src/core/requests.js';
import { refsBackup, restoreRefs } from '../src/core/portraits.js';
import { parseNaiInstruction, buildNaiPluginBody } from '../nai-comics.js';

const it = (id, category, extra = {}) => ({ id, name: id, category, description: `${id} text`, ...extra });
const wardrobe = () => ({
    items: [it('dress', 'full'), it('cloak', 'full'), it('shirt', 'top'), it('jeans', 'bottom'), it('boots', 'shoes'), it('chain', 'accessories'), it('braid', 'hair')],
    activeOutfits: {},
});
const VESS = W.npcWho('v1'), TOBI = W.npcWho('t1');
const worn = (w, who) => W.wornItems(w, 'Rin', who).map(o => o.id);
const refs = () => ({
    charRef: { name: 'Rin', imagePath: '/rin.jpg' }, userRef: { name: 'Mira', imagePath: '/mira.jpg' },
    npcReferences: [{ id: 'v1', name: 'Vess, Captain Vess', imagePath: '/vess.jpg' }, { id: 't1', name: 'Tobi', imagePath: '' }],
});
const settings = (over = {}) => Object.assign(ensureSettings({}), { apiType: 'openai', model: 'gpt-image-2' }, over);

// ── who wears ──

test('Y5: an extra person is a figure of their own with the same rules as the two main ones', () => {
    const w = wardrobe();
    assert.equal(W.npcIdOf(VESS), 'v1');
    assert.equal(W.npcIdOf('bot'), '');
    assert.equal(W.isFigure(VESS), true);
    assert.equal(W.isFigure('someone'), false);
    assert.equal(W.toggleItem(w, 'Rin', VESS, 'cloak'), 'on');
    W.toggleItem(w, 'Rin', VESS, 'chain');
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.deepEqual(worn(w, VESS), ['cloak', 'chain']);
    assert.deepEqual(worn(w, 'bot'), ['dress'], 'the character wears their own');
    assert.deepEqual(worn(w, TOBI), [], 'someone else wears nothing');
    assert.equal(W.isWorn(w, 'Rin', VESS, 'cloak'), true);
    assert.equal(W.toggleItem(w, 'Rin', VESS, 'cloak'), 'off');
    assert.deepEqual(worn(w, VESS), ['chain']);
    assert.equal(W.toggleItem(w, 'Rin', 'nobody', 'cloak'), null);
});

test('Y5: looking at a person who wears nothing writes nothing into the stored outfits', () => {
    const w = wardrobe();
    W.charOutfit(w, 'Rin');
    const before = JSON.stringify(w.activeOutfits);
    assert.deepEqual(worn(w, VESS), []);
    assert.equal(W.buildDescription(w, 'Rin', VESS), '');
    assert.equal(W.fullItem(w, 'Rin', VESS), null);
    assert.deepEqual(W.partItems(w, 'Rin', VESS), []);
    assert.equal(W.asideItems(w, 'Rin', VESS), null);
    assert.equal(JSON.stringify(w.activeOutfits), before);
});

test('Y5: a full outfit and separates exclude each other for an extra person, with «back» and undo', () => {
    const w = wardrobe();
    for (const id of ['shirt', 'jeans', 'boots']) W.toggleItem(w, 'Rin', VESS, id);
    assert.equal(W.modeFor(W.charOutfit(w, 'Rin'), VESS), 'parts');
    const before = W.outfitSnapshot(w, 'Rin', VESS);
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    assert.deepEqual(worn(w, VESS), ['cloak']);
    assert.equal(W.outfitChanged(w, before), true);
    assert.deepEqual(W.asideItems(w, 'Rin', VESS).items.map(o => o.id), ['shirt', 'jeans', 'boots']);
    assert.equal(W.asideItems(w, 'Rin', 'bot'), null, 'nothing is aside for the character');
    W.bringBack(w, 'Rin', VESS);
    assert.deepEqual(worn(w, VESS), ['shirt', 'jeans', 'boots']);
    assert.deepEqual(W.asideItems(w, 'Rin', VESS).items.map(o => o.id), ['cloak']);
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    assert.equal(W.restoreSnapshot(w, before), true);
    assert.deepEqual(worn(w, VESS), ['shirt', 'jeans', 'boots']);
    assert.equal(W.outfitChanged(w, before), false);
});

test('Y5: the two main figures are stored exactly as before', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.toggleItem(w, 'Rin', 'user', 'shirt');
    const co = w.activeOutfits.Rin;
    assert.equal(co.bot.full, 'dress');
    assert.equal(co.user.top, 'shirt');
    assert.equal(co.botMode, 'full');
    assert.equal(co.userMode, 'parts');
    assert.equal(co.people, undefined, 'no record for extra people until one of them wears something');
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    assert.deepEqual(Object.keys(co.people), ['v1']);
    assert.equal(co.people.v1.slots.full, 'cloak');
    assert.deepEqual(W.figuresOf(co), ['bot', 'user', VESS]);
});

// ── whose a thing is ──

test('Y5: a thing can belong to an extra person, and then only their tab shows it', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'cloak');
    W.setOwner(w, 'cloak', W.npcOwner('v1'));
    assert.deepEqual(worn(w, 'bot'), [], 'it came off the character it no longer fits');
    const item = W.findItem(w, 'cloak');
    assert.equal(W.fitsOwner(item, VESS, 'Rin'), true);
    assert.equal(W.fitsOwner(item, TOBI, 'Rin'), false);
    assert.equal(W.fitsOwner(item, 'bot', 'Rin'), false);
    assert.equal(W.fitsOwner(item, 'user', 'Rin'), false);
    assert.equal(W.fitsOwner(W.findItem(w, 'dress'), VESS, 'Rin'), true, 'a shared thing is on every tab');
    assert.equal(W.fitsOwner({ owner: 'Rin' }, VESS, 'Rin'), false, "the character's own thing is not");
    assert.equal(W.fitsOwner({ owner: W.USER_OWNER }, VESS, 'Rin'), false);
    const tab = W.filterItems(w.items, { who: VESS, charName: 'Rin' }).map(o => o.id);
    assert.ok(tab.includes('cloak') && tab.includes('dress'));
    assert.ok(!W.filterItems(w.items, { who: 'bot', charName: 'Rin' }).some(o => o.id === 'cloak'));
    assert.equal(W.ownerForTab(VESS, 'Rin'), W.npcOwner('v1'));
    assert.equal(W.wearerFor(item, 'bot'), VESS, 'the «wear» button dresses the owner');
    assert.equal(W.wearerFor(W.findItem(w, 'dress'), VESS), VESS, 'a shared thing goes on the open tab');
    assert.equal(W.wearerFor(W.findItem(w, 'dress'), 'user'), 'user');
});

test('Y5: «whose?» offers the extra people and names an owner from another chat in words', () => {
    const people = [{ id: 'v1', name: 'Vess' }, { id: 't1', name: 'Tobi' }];
    const item = { owner: W.npcOwner('v1') };
    const choices = W.ownerChoices(item, { charName: 'Rin', userName: 'Mira', people });
    assert.deepEqual(choices.map(c => c.value), ['', 'Rin', W.USER_OWNER, W.npcOwner('v1'), W.npcOwner('t1')]);
    assert.equal(choices.find(c => c.on).label, 'Vess');
    assert.equal(W.ownerLabel(item, { people }), 'Vess');
    const elsewhere = W.ownerChoices(item, { charName: 'Kai', userName: 'Mira', people: [] });
    assert.equal(elsewhere.length, 4);
    assert.doesNotMatch(elsewhere[3].label, /@npc|v1/, 'the id is never shown');
    assert.equal(elsewhere[3].on, true);
    assert.doesNotMatch(W.ownerLabel(item, {}), /@npc|v1/);
    assert.deepEqual(W.ownerChoices({}, { charName: 'Rin' }).map(c => c.value), ['', 'Rin', W.USER_OWNER], 'no people: as before');
});

test('Y5: deleting an item or moving it takes it off extra people too', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    W.toggleItem(w, 'Kai', W.npcWho('k9'), 'cloak');
    W.takeOffEveryone(w, 'cloak');
    assert.deepEqual(worn(w, VESS), []);
    assert.deepEqual(W.wornItems(w, 'Kai', W.npcWho('k9')), []);
    W.toggleItem(w, 'Rin', VESS, 'chain');
    W.removeItem(w, 'chain');
    assert.deepEqual(worn(w, VESS), []);
});

test('Y5: when a person is removed their own things become shared and their outfit is forgotten', () => {
    const w = wardrobe();
    W.setOwner(w, 'cloak', W.npcOwner('v1'));
    for (const id of ['shirt', 'jeans']) W.toggleItem(w, 'Rin', VESS, id);
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    W.toggleItem(w, 'Rin', TOBI, 'dress');
    assert.equal(W.forgetPerson(w, 'Rin', 'v1'), 1);
    assert.equal(W.ownerOf(W.findItem(w, 'cloak')), '');
    assert.equal(w.activeOutfits.Rin.people.v1, undefined);
    assert.equal(w.activeOutfits.Rin.aside[VESS], undefined);
    assert.deepEqual(worn(w, TOBI), ['dress'], 'the others keep theirs');
    assert.equal(W.forgetPerson(w, 'Rin', ''), 0);
    assert.equal(W.forgetPerson(w, 'Nobody', 'v1'), 0);
});

// ── the note and the count ──

test('Y5: the «now wearing» note gets a line for each extra person who wears something described', () => {
    const w = wardrobe();
    const people = [{ id: 'v1', name: 'Vess' }, { id: 't1', name: 'Tobi' }];
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    assert.equal(W.outfitInjection(w, 'Rin', people), W.outfitInjection(w, 'Rin'), 'people wearing nothing add no line');
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    const lines = W.outfitInjection(w, 'Rin', people).split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^\[OUTFIT LOCK — keep unchanged: Vess is currently wearing: FULL: cloak text\. Always use this exact outfit when writing image prompts for Vess\.\]$/);
    assert.equal(W.outfitInjection(w, 'Rin').split('\n').length, 1, 'a person whose row is gone is not named');
    W.findItem(w, 'cloak').description = '';
    assert.equal(W.outfitInjection(w, 'Rin', people).split('\n').length, 1, 'no description, no line');
    assert.equal(W.outfitInjection({ ...w, wardrobeEnabled: false }, 'Rin', people), '');
});

test('Y5: the number on the chat button counts the extra people who are still there', () => {
    const w = wardrobe();
    W.toggleItem(w, 'Rin', 'bot', 'dress');
    W.toggleItem(w, 'Rin', VESS, 'cloak');
    W.toggleItem(w, 'Rin', VESS, 'chain');
    assert.equal(W.wornCount(w, 'Rin'), 1);
    assert.equal(W.wornCount(w, 'Rin', [{ id: 'v1' }, { id: 't1' }]), 3);
    assert.equal(W.wornCount(w, 'Kai', [{ id: 'v1' }]), 0, 'extra people belong to one character');
});

// ── rows in portraits ──

test('Y5: the clothes hang on the row, so a rename keeps them', () => {
    const r = refs();
    const w = wardrobe();
    W.toggleItem(w, 'Rin', W.npcWho(wardrobePeople(r)[0].id), 'cloak');
    r.npcReferences[0].name = 'Captain Vess';
    const [vess] = wardrobePeople(r);
    assert.equal(vess.name, 'Captain Vess');
    assert.deepEqual(worn(w, W.npcWho(vess.id)), ['cloak']);
    assert.match(W.outfitInjection(w, 'Rin', wardrobePeople(r)), /Captain Vess is currently wearing/);
});

test('Y5: rows get a lasting id once; rows without a name are no tab', () => {
    const r = { npcReferences: [{ name: 'Vess', imagePath: '/v.jpg' }, { name: '  ', imagePath: '/x.jpg' }, { name: 'Tobi' }, null] };
    assert.deepEqual(wardrobePeople(r), [], 'no ids yet: nobody');
    assert.equal(ensurePeopleIds(r), true);
    const ids = wardrobePeople(r).map(p => p.id);
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
    assert.equal(r.npcReferences[1].id, undefined);
    assert.equal(ensurePeopleIds(r), false, 'the second time changes nothing');
    assert.deepEqual(wardrobePeople(r).map(p => p.id), ids);
    r.npcReferences.push({ ...r.npcReferences[0], name: 'Copy' });
    assert.equal(ensurePeopleIds(r), true, 'a copied row gets an id of its own');
    assert.equal(new Set(wardrobePeople(r).map(p => p.id)).size, 3);
    assert.equal(wardrobePeople(r)[0].id, ids[0], 'the first holder keeps the id');
    const fresh = { npcReferences: [] };
    addNpc(fresh);
    assert.ok(fresh.npcReferences[0].id, 'a row added in portraits has its id from the start');
});

test('Y5: «＋» adds a row with the names and no picture, and never a twin', () => {
    const r = { npcReferences: [] };
    const vess = addPerson(r, '  Vess,  Captain   Vess ');
    assert.equal(vess.name, 'Vess, Captain Vess');
    assert.equal(vess.imagePath, '');
    assert.ok(vess.id);
    assert.equal(addPerson(r, 'vess'), vess, 'the same first name: the person already there');
    assert.equal(r.npcReferences.length, 1);
    assert.equal(addPerson(r, '   '), null);
    assert.equal(addPerson(r, ','), null);
    const old = { name: 'Tobi', fresh: true };
    r.npcReferences.push(old);
    assert.equal(addPerson(r, 'Tobi'), old);
    assert.ok(old.id && old.fresh === undefined);
});

test('Y5: extra people belong to one character, and reading them creates nothing', () => {
    const s = { perCharacterRefs: { Rin: refs() } };
    assert.deepEqual(peopleFor(s, 'Rin').map(p => p.name), ['Vess', 'Tobi']);
    assert.deepEqual(peopleFor(s, 'Kai'), []);
    assert.deepEqual(peopleFor(s, ''), []);
    assert.deepEqual(Object.keys(s.perCharacterRefs), ['Rin']);
    assert.deepEqual(peopleFor({}, 'Rin'), []);
});

test('Y5: the id of a row survives the local safety copy of portraits', () => {
    const s = { perCharacterRefs: { Rin: refs() } };
    const backup = JSON.parse(JSON.stringify(refsBackup(s, 2000)));
    const later = { perCharacterRefs: { Rin: { charRef: {}, userRef: {}, npcReferences: [] } }, refsSavedAt: 1000 };
    assert.equal(restoreRefs(later, backup), true);
    assert.deepEqual(peopleFor(later, 'Rin').map(p => p.id), ['v1', 't1']);
});

// ── what goes into a picture ──

test('Y5: clothes go along only for the people named in the description, by whole names', () => {
    assert.deepEqual(peopleNamed(refs(), 'rin and vess in the rain').map(p => p.id), ['v1']);
    assert.deepEqual(peopleNamed(refs(), 'captain vess and tobi').map(p => p.id), ['v1', 't1']);
    assert.deepEqual(peopleNamed(refs(), 'the vessel and tobias'), [], 'a piece of a word is not a name');
    assert.deepEqual(peopleNamed(refs(), 'a quiet street'), []);
    const p = planReferences({ settings: settings(), refs: refs(), prompt: 'Rin and Tobi at a table', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.plan.map(d => d.label), ['char_face', 'char_outfit', 'npc_outfit']);
    assert.deepEqual(p.plan[2], { kind: 'outfit', label: 'npc_outfit', name: 'Tobi', who: TOBI });
    assert.deepEqual(p.textPeople.map(x => x.id), ['t1'], 'a person without a portrait still has clothes');
    const none = planReferences({ settings: settings(), refs: refs(), prompt: 'Rin alone', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(none.textPeople, []);
    assert.ok(!none.all.some(d => d.label === 'npc_outfit'), 'nobody named: nothing sent');
});

test('Y5: faces come before the clothes of extra people, and the choice for the character applies to them', () => {
    const s = settings();
    const p = planReferences({ settings: s, refs: refs(), prompt: 'Rin, Mira, Vess and Tobi', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(p.all.map(d => d.label), ['char_face', 'user_face', 'char_outfit', 'user_outfit', 'npc_matched', 'npc_outfit', 'npc_outfit']);
    s.wardrobe.sendBot = 'text';
    const text = planReferences({ settings: s, refs: refs(), prompt: 'Vess', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(text.all.map(d => d.label), ['npc_matched']);
    assert.equal(text.textPeople.length, 1);
    s.wardrobe.sendBot = 'photo';
    const photo = planReferences({ settings: s, refs: refs(), prompt: 'Vess', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(photo.all.map(d => d.label), ['npc_matched', 'npc_outfit']);
    assert.deepEqual(photo.textPeople, []);
    s.wardrobe.sendBot = 'both'; s.wardrobe.wardrobeEnabled = false;
    const off = planReferences({ settings: s, refs: refs(), prompt: 'Vess', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(off.all.map(d => d.label), ['npc_matched']);
    assert.deepEqual(off.textPeople, []);
});

test('Y5: the text in front of a prompt names each extra person with their own clothes', () => {
    const text = W.outfitPromptPrefix({ botDesc: 'A', charInPrompt: true, people: [{ name: 'Vess', desc: 'FULL: a grey cloak' }, { name: 'Tobi', desc: '' }] });
    assert.equal(text, "[Clothing reference only, avoid copying the pose] [Character's current outfit: A] [Clothing reference only, avoid copying the pose] [Vess's current outfit: FULL: a grey cloak]");
    assert.equal(W.outfitPromptPrefix({ people: [] }), '');
    assert.deepEqual(refInstructions(['npc_outfit'], ['Vess']), ["Image 1 shows Vess's OUTFIT — preserve this clothing exactly."]);
});

test('Y5: NovelAI precise references get the full outfit of a named extra person after the faces', () => {
    const s = settings({ apiType: 'novelai' });
    const all = naiPortraitSources({ settings: s, refs: refs(), hay: 'rin and vess', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(all.map(d => `${d.kind}:${d.who || d.name}`), ['face:Rin', 'outfit:bot', 'npc:Vess, Captain Vess', `outfit:${VESS}`]);
    s.wardrobe.sendBot = 'text';
    assert.ok(!naiPortraitSources({ settings: s, refs: refs(), hay: 'rin and vess', charName: 'Rin', userName: 'Mira' }).some(d => d.kind === 'outfit'));
});

// ── NovelAI: the clothes in the person's own part of the picture ──

test('Y5: on NovelAI the clothes go into the character prompt of the person who wears them', () => {
    const instr = parseNaiInstruction({ base: 'rain, street', characters: [{ name: 'Mira', prompt: 'girl, red hair' }, { name: 'Vess', prompt: 'woman, short hair' }] });
    const out = dressCharacters(instr, [{ names: 'Vess, Captain Vess', tags: 'a long grey cloak with a silver clasp' }]);
    assert.equal(out.characters[0].prompt, instr.characters[0].prompt, "the other person's part is untouched");
    assert.equal(out.characters[1].prompt, 'woman, short hair, a long grey cloak with a silver clasp');
    assert.equal(out.base, instr.base);
    assert.equal(instr.characters[1].prompt, 'woman, short hair', 'the parsed instruction itself is not changed');
    const body = buildNaiPluginBody(out, { model: 'x', width: 832, height: 1216 });
    assert.match(body.characters[1].prompt, /grey cloak/);
    assert.doesNotMatch(body.prompt, /grey cloak/);
    assert.doesNotMatch(body.characters[0].prompt, /grey cloak/);
});

test('Y5: a person with no part of their own gets nothing; a picture without parts takes the clothes into its prompt', () => {
    const two = parseNaiInstruction({ base: 'rain, Vess in the back', characters: [{ name: 'Mira', prompt: 'girl' }, { name: 'Rin', prompt: 'boy' }] });
    assert.deepEqual(dressCharacters(two, [{ names: 'Vess', tags: 'grey cloak' }]).characters.map(c => c.prompt), ['girl', 'boy']);
    const one = parseNaiInstruction({ prompt: 'Vess on the pier, rain' });
    assert.equal(one.characters.length, 0);
    assert.match(dressCharacters(one, [{ names: 'Vess', tags: 'grey cloak' }]).base, /rain, grey cloak$/);
    const unnamed = parseNaiInstruction({ base: 'rain', characters: [{ prompt: 'woman, vess, short hair' }, { prompt: 'girl' }] });
    assert.deepEqual(dressCharacters(unnamed, [{ names: 'Vess', tags: 'grey cloak' }]).characters.map(c => c.prompt), ['woman, vess, short hair, grey cloak', 'girl'], 'no name on the part: found by its text');
    const legacy = parseNaiInstruction({ prompt: 'rain | girl Mira, red hair | woman Vess, short hair' });
    assert.deepEqual(dressCharacters(legacy, [{ names: 'Vess', tags: 'grey cloak' }]).characters.map(c => /grey cloak/.test(c.prompt)), [false, true]);
});

test('Y5: nothing to add leaves the instruction alone, and the same clothes are not written twice', () => {
    const instr = parseNaiInstruction({ base: 'rain', characters: [{ name: 'Vess', prompt: 'woman, Grey Cloak' }] });
    assert.equal(dressCharacters(instr, []), instr);
    assert.equal(dressCharacters(instr, [{ names: 'Vess', tags: '   ' }]), instr);
    assert.equal(dressCharacters(instr, [{ names: 'Vess', tags: 'grey cloak' }]).characters[0].prompt, 'woman, Grey Cloak');
    assert.equal(dressCharacters(instr, [{ names: 'Vess', tags: 'плащ wool scarf' }]).characters[0].prompt, 'woman, Grey Cloak, wool scarf', 'Russian letters do not reach NovelAI');
});

test('Y5: NovelAI finds the people in the whole text of a block, parts included', () => {
    const s = settings({ apiType: 'novelai' });
    W.toggleItem(s.wardrobe, 'Rin', VESS, W.addItem(s.wardrobe, { name: 'cloak', description: 'a grey cloak.' }).id);
    const ask = (hay, over = {}) => peopleOutfitTags({ settings: s, refs: refs(), hay, charName: 'Rin', ...over });
    assert.deepEqual(ask('rain, street \n vess \n woman, short hair'), [{ names: 'Vess, Captain Vess', tags: 'a grey cloak' }]);
    assert.deepEqual(ask('rain \n tobi \n boy'), [], 'named, but wears nothing');
    assert.deepEqual(ask('rain, street'), []);
    assert.deepEqual(ask('vess', { charName: '' }), []);
    s.wardrobe.sendBot = 'photo';
    assert.deepEqual(ask('vess'), [], 'text is switched off for the character: none for the others');
    s.wardrobe.sendBot = 'both'; s.wardrobe.wardrobeEnabled = false;
    assert.deepEqual(ask('vess'), []);
});

test('Y5: the comma line for NovelAI is the descriptions without slot labels', () => {
    const w = wardrobe();
    W.findItem(w, 'cloak').description = 'A long grey cloak. ';
    W.findItem(w, 'chain').description = 'thin silver chain,';
    W.findItem(w, 'braid').description = '';
    for (const id of ['cloak', 'chain', 'braid']) W.toggleItem(w, 'Rin', VESS, id);
    assert.equal(W.outfitTagLine(w, 'Rin', VESS), 'A long grey cloak, thin silver chain');
    assert.equal(W.outfitTagLine(w, 'Rin', TOBI), '');
});
