// Release 0.22.0: a fixed look typed into a portrait row, and the negative's name under a picture. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanLook, hasCyrillic, lookRows, looksNamed, lookPromptPrefix, fixCharacters, lookInjection, looksForBlock, LOOK_MACRO, LOOK_MAX } from '../src/core/fixed-look.js';
import { rememberNegative, negativeLabelFor, rememberStyle, pictureCaption, rememberCfg, cfgFor } from '../src/core/captions.js';
import { refsBackup, restoreRefs } from '../src/core/portraits.js';
import { naiNegativeLabel, ensureNaiLibrary } from '../nai-library.js';
import { parseNaiInstruction, buildNaiPluginBody } from '../nai-comics.js';
import { ensureSettings } from '../src/core/settings.js';

const refs = () => ({
    charRef: { name: '', imagePath: '/k.jpg', look: 'messy silver hair, grey eyes,\n scar over left eye, ' },
    userRef: { name: 'Mira', imagePath: '', send: false, look: 'pale skin, wavy golden blonde hair' },
    npcReferences: [{ id: 'v1', name: 'Vess, Captain Vess', look: 'short red hair' }, { id: 't1', name: 'Tobi', look: '   ' }, { id: 'n0', name: '', look: 'nobody' }],
});
const who = { charName: 'Kai — Wolf', userName: 'Mira' };

test('a look is one line without loose commas, and no longer than the limit', () => {
    assert.equal(cleanLook(' silver hair,\n grey eyes, , '), 'silver hair, grey eyes');
    assert.equal(cleanLook(null), '');
    assert.equal(cleanLook('a'.repeat(LOOK_MAX + 50)).length, LOOK_MAX);
    assert.equal(hasCyrillic('blonde волосы'), true);
    assert.equal(hasCyrillic('blonde hair'), false);
});

test('rows with a look: the empty ones and the nameless ones are left out; a row needs no picture and no «send»', () => {
    const rows = lookRows({ refs: refs(), ...who });
    assert.deepEqual(rows.map(r => [r.slot, r.name, r.look]), [
        ['char', 'Kai — Wolf', 'messy silver hair, grey eyes, scar over left eye'],
        ['user', 'Mira', 'pale skin, wavy golden blonde hair'],
        ['npc', 'Vess', 'short red hair'],
    ]);
});

test('a row known only by a placeholder name of the tavern is left out: it could never be found in a picture', () => {
    const r = { charRef: { name: '', look: 'x' }, userRef: { name: '', look: 'grey eyes' }, npcReferences: [] };
    assert.deepEqual(lookRows({ refs: r, charName: 'Kai', userName: 'User' }).map(x => x.slot), ['char']);
});

test('a look goes only for the people named in the picture, by the same rule as portraits', () => {
    const named = (text) => looksNamed({ refs: refs(), lower: text.toLowerCase(), ...who }).map(r => r.name);
    // The hero's field is empty: any word of the card's name finds him.
    assert.deepEqual(named('Kai leans on the sink'), ['Kai — Wolf']);
    assert.deepEqual(named('Mira and Captain Vess in the rain'), ['Mira', 'Vess']);
    assert.deepEqual(named('Miranda walks alone'), []);
    assert.deepEqual(named('an empty street'), []);
});

test('prose services: one bracket line per named person in front of the prompt', () => {
    const rows = looksNamed({ refs: refs(), lower: 'mira smiles', ...who });
    assert.equal(lookPromptPrefix(rows), '[Fixed appearance of Mira, keep exactly: pale skin, wavy golden blonde hair]');
    assert.equal(lookPromptPrefix([]), '');
});

test('NovelAI: the look goes into the person\'s own part, right after the opening word', () => {
    const instr = { base: '1boy, 1girl, comic, 2 panels', characters: [
        { name: 'Kai', prompt: 'boy, Kai, navy jacket, leaning on the sink' },
        { name: 'Mira', prompt: 'girl, Mira Black, black blazer, small grin' },
    ] };
    const rows = looksNamed({ refs: refs(), lower: 'kai mira', ...who });
    const out = fixCharacters(instr, rows);
    assert.equal(out.characters[0].prompt, 'boy, messy silver hair, grey eyes, scar over left eye, Kai, navy jacket, leaning on the sink');
    assert.equal(out.characters[1].prompt, 'girl, pale skin, wavy golden blonde hair, Mira Black, black blazer, small grin');
    assert.equal(out.base, instr.base);
    // The stored instruction is not touched, and a second pass writes nothing twice.
    assert.equal(instr.characters[1].prompt, 'girl, Mira Black, black blazer, small grin');
    assert.deepEqual(fixCharacters(out, rows), out);
});

test('NovelAI: a part without an opening word gets the look in front; a part without a name is found by its text', () => {
    const rows = looksNamed({ refs: refs(), lower: 'mira', ...who });
    const out = fixCharacters({ base: 'b', characters: [{ prompt: 'Mira, red dress' }, { name: 'Tobi', prompt: 'boy, Tobi' }] }, rows);
    assert.equal(out.characters[0].prompt, 'pale skin, wavy golden blonde hair, Mira, red dress');
    assert.equal(out.characters[1].prompt, 'boy, Tobi');
});

test('NovelAI: a picture without parts takes the look into its base; Russian letters are dropped; nobody named = unchanged', () => {
    const one = [{ find: 'Mira', look: 'pale skin, светлые волосы, grey eyes' }];
    assert.equal(fixCharacters({ base: 'Mira on a bench,', characters: [] }, one).base, 'Mira on a bench, pale skin, grey eyes');
    const same = { base: 'x', characters: [] };
    assert.equal(fixCharacters(same, []), same);
    assert.equal(fixCharacters(same, [{ find: 'Mira', look: 'только русские' }]), same);
});

test('NovelAI: the look reaches the request the plugin gets', () => {
    const parsed = parseNaiInstruction({ base: '1girl, cafe', characters: [{ name: 'Mira', prompt: 'girl, Mira, red dress', center: { x: 0.5, y: 0.5 } }], bubbles: [] });
    const body = buildNaiPluginBody(fixCharacters(parsed, [{ find: 'Mira', look: 'wavy golden blonde hair' }]), { model: 'nai-diffusion-4-5-full', width: 832, height: 1216, steps: 28, scale: 5, sampler: 'k_euler_ancestral' });
    assert.match(body.characters[0].prompt, /^girl, wavy golden blonde hair, Mira, red dress/);
});

test('the note for the chat model names everyone with a look, me as {{user}}', () => {
    const note = lookInjection(lookRows({ refs: refs(), ...who }));
    assert.match(note, /^\[APPEARANCE LOCK: the look of Kai — Wolf, \{\{user\}\}, Vess is fixed/);
    assert.match(note, /do not describe the face, hair, eyes, skin, age or build of these people/);
    assert.match(lookInjection([{ slot: 'npc', name: 'Vess', look: 'x' }]), /of this person/);
    assert.equal(lookInjection([]), '');
});

test('the macro for blocks always gives text', () => {
    assert.equal(looksForBlock(lookRows({ refs: refs(), ...who })), 'People with a fixed look: Kai — Wolf, Mira, Vess.');
    assert.equal(looksForBlock([]), 'Nobody has a fixed look.');
});

test('the three ready blocks read the macro and carry the rule', () => {
    for (const name of ['sable-picture', 'naicom_q', 'sable-manhua']) {
        const block = JSON.parse(fs.readFileSync(new URL(`../blocks/${name}.json`, import.meta.url), 'utf8'));
        const item = block.context.filter(c => c.text === `{{${LOOK_MACRO}}}`);
        assert.equal(item.length, 1, name);
        assert.equal(item[0].type, 'text');
        assert.equal(item[0].disabled, false);
        assert.equal(new Set(block.context.map(c => c.id)).size, block.context.length, `${name}: ids differ`);
        assert.equal(block.context.at(-1), item[0], `${name}: the note comes last`);
        assert.match(block.prompt, /People with a fixed look: \.\.\./, name);
        assert.equal(block.disabled, true);
    }
});

test('a look is part of the portraits backup', () => {
    const s = { perCharacterRefs: { Kai: refs() } };
    const backup = refsBackup(s, 2000);
    const old = { perCharacterRefs: { Kai: { charRef: { name: '' }, userRef: { name: 'Mira' }, npcReferences: [] } }, refsSavedAt: 1000 };
    assert.equal(restoreRefs(old, backup), true);
    assert.equal(old.perCharacterRefs.Kai.userRef.look, 'pale skin, wavy golden blonde hair');
});

test('the negative\'s name: the chosen entry, or «none» when none is chosen or the chosen one is gone', () => {
    const s = ensureSettings({});
    ensureNaiLibrary(s);
    const first = s.naiNegatives[0];
    s.naiActiveNegative = first.id;
    assert.equal(naiNegativeLabel(s, 'nai-diffusion-4-5-full'), first.name);
    s.naiActiveNegative = '';
    assert.equal(naiNegativeLabel(s, 'nai-diffusion-4-5-full'), 'без негатива');
    s.naiActiveNegative = 'gone-id';
    assert.equal(naiNegativeLabel(s, 'nai-diffusion-4-5-full'), 'без негатива');
});

test('under a picture: the style, then the negative; either may be missing', () => {
    const meta = {};
    assert.equal(rememberNegative(meta, '/user/images/Kai/a b.png', 'Soft'), true);
    assert.equal(rememberNegative(meta, '/user/images/Kai/c.png', ''), false);
    assert.equal(negativeLabelFor(meta, '/user/images/Kai/a%20b.png?x=1'), 'Soft');
    assert.equal(pictureCaption(meta, '/user/images/Kai/a b.png'), '\u{1F6AB} Soft');
    rememberStyle(meta, '/user/images/Kai/a b.png', 'Pointer');
    assert.equal(pictureCaption(meta, '/user/images/Kai/a b.png'), '\u{1F3A8} Pointer · \u{1F6AB} Soft');
    rememberStyle(meta, '/user/images/Kai/d.png', 'Pointer');
    assert.equal(pictureCaption(meta, '/user/images/Kai/d.png'), '\u{1F3A8} Pointer');
    assert.equal(pictureCaption(meta, '/user/images/Kai/none.png'), '');
});

test('under a picture: the CFG it was drawn with comes last; an unknown one is not shown', () => {
    const meta = {};
    assert.equal(rememberCfg(meta, '/user/images/Kai/a b.png', 6), true);
    assert.equal(cfgFor(meta, '/user/images/Kai/a%20b.png?x=1'), 6);
    assert.equal(pictureCaption(meta, '/user/images/Kai/a b.png'), 'CFG 6');
    rememberStyle(meta, '/user/images/Kai/a b.png', 'Pointer'); rememberNegative(meta, '/user/images/Kai/a b.png', 'Soft');
    assert.equal(pictureCaption(meta, '/user/images/Kai/a b.png'), '\u{1F3A8} Pointer · \u{1F6AB} Soft · CFG 6');
    assert.equal(rememberCfg(meta, '/user/images/Kai/c.png', '5.456'), true);
    assert.equal(cfgFor(meta, '/user/images/Kai/c.png'), 5.46);
    assert.equal(rememberCfg(meta, '/user/images/Kai/z.png', 0), true, '0 is a real CFG');
    for (const bad of [undefined, null, '', 'x', NaN, -1]) assert.equal(rememberCfg(meta, '/user/images/Kai/d.png', bad), false, String(bad));
    assert.equal(cfgFor(meta, '/user/images/Kai/d.png'), null);
    assert.equal(pictureCaption(meta, '/user/images/Kai/d.png'), '');
});
