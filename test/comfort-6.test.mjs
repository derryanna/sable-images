// Release 0.14.0 (comfort plan, release 6): draw from words, and the previous picture as a reference. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    MAX_TRIES, hasCyrillic, cleanWords, wordsProblem, standaloneRatio, standaloneTag, standaloneSettings, drawCostLines,
    pushTry, nameFromWords, buildAppearanceMessages, cleanAppearanceTags,
} from '../src/core/from-words.js';
import { previousPicturePath } from '../src/core/message.js';
import { wantsPrevious } from '../src/core/refs.js';
import { visibleRows } from '../src/core/routes.js';
import { ensureSettings } from '../src/core/settings.js';
import { refInstructions, buildOpenAIChatRequest, buildGeminiRequest, buildOpenAIImagesRequest } from '../src/core/requests.js';
import { parseNaiInstruction, buildNaiPluginBody, buildNaiProxyBody, NAI_MODEL_V5 } from '../nai-comics.js';
import * as nl from '../nai-library.js';

const account = (over = {}) => ({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: NAI_MODEL_V5, ...over });
const banana = (over = {}) => ({ apiType: 'gemini', endpoint: 'https://x.example', apiKey: 'k', model: 'nano-banana-pro', ...over });

// ── Y4: the words ──

test('Y4: typed words become one clean line', () => {
    assert.equal(cleanWords('  red silk dress,\n thin straps ,, '), 'red silk dress, thin straps');
    assert.equal(cleanWords('a | b'), 'a, b', 'a bar would be read by NovelAI as a section mark');
    assert.equal(cleanWords('x'.repeat(900)).length, 600);
    assert.equal(cleanWords(null), '');
});

test('Y4: Russian letters stop a NovelAI draw and nothing else', () => {
    assert.ok(hasCyrillic('красное платье'));
    assert.ok(!hasCyrillic('red dress'));
    assert.equal(wordsProblem(account(), 'красное платье'), 'cyrillic');
    assert.equal(wordsProblem(account({ novelaiVia: 'proxy' }), 'red платье'), 'cyrillic', 'the proxy route drops them too');
    assert.equal(wordsProblem(account(), 'red dress'), '');
    assert.equal(wordsProblem(banana(), 'красное платье'), '', 'the prose services read Russian');
    assert.equal(wordsProblem(banana(), '  , '), 'empty');
    assert.equal(wordsProblem(account(), ''), 'empty');
});

test('Y4: NovelAI really drops Russian letters, which is why the button waits', () => {
    assert.equal(parseNaiInstruction({ base: 'красное платье' }).base, '');
});

// ── Y4: the instruction ──

test('Y4: a thing on NovelAI is drawn alone on a plain background', () => {
    const tag = standaloneTag({ kind: 'item', words: 'red silk dress', category: 'full', settings: account() });
    assert.equal(tag.standalone, true);
    assert.equal(tag.plain, false);
    const instr = parseNaiInstruction(tag.instruction);
    assert.match(instr.base, /no humans/);
    assert.match(instr.base, /red silk dress/);
    assert.match(instr.base, /white background/);
    assert.equal(instr.characters.length, 0);
    assert.match(instr.negative, /mannequin/);
    assert.equal(instr.aspectRatio, '3:4');
});

test('Y4: a hairstyle and a face keep a head in the picture', () => {
    const hair = parseNaiInstruction(standaloneTag({ kind: 'item', words: 'long braid', category: 'hair', settings: account() }).instruction);
    assert.doesNotMatch(hair.base, /no humans/);
    assert.match(hair.base, /hair focus/);
    const face = parseNaiInstruction(standaloneTag({ kind: 'face', words: 'woman, short silver hair, green eyes', settings: account() }).instruction);
    assert.match(face.base, /head and shoulders/);
    assert.match(face.base, /short silver hair/);
    assert.doesNotMatch(face.base, /no humans/);
});

test('Y4: the shape follows what is drawn', () => {
    assert.equal(standaloneRatio('face'), '3:4');
    assert.equal(standaloneRatio('item', 'full'), '3:4');
    assert.equal(standaloneRatio('item', 'shoes'), '1:1');
    assert.equal(standaloneRatio('item', 'accessories'), '1:1');
});

test('Y4: a prose service gets a sentence, and Russian words stay in it', () => {
    const item = standaloneTag({ kind: 'item', words: 'красное шёлковое платье', category: 'full', settings: banana() });
    assert.equal(item.instruction, undefined);
    assert.match(item.prompt, /no person, no mannequin/);
    assert.match(item.prompt, /красное шёлковое платье/);
    const face = standaloneTag({ kind: 'face', words: 'woman, green eyes', settings: banana() });
    assert.match(face.prompt, /Head-and-shoulders portrait/);
    assert.equal(face.aspectRatio, '3:4');
    assert.equal(face.imageSize, '1K');
});

// ── Y4: the request carries nothing of the scene and nothing paid ──

test('Y4: the settings of a standalone draw drop paid and scene things', () => {
    const job = account({
        novelaiAllowAnlas: true, novelaiPortraitRefs: true, novelaiPreciseRefs: [{ name: 'a', enabled: true }], novelaiAspectRatio: '1536x2048',
        novelaiSeed: 42, novelaiModelFromBlock: true, previousPicture: true, slayStyle: 'oil', slayStyleName: 'Oil', aspectRatio: '16:9', imageSize: '4K',
    });
    const s = standaloneSettings(job);
    assert.equal(s.novelaiAllowAnlas, false);
    assert.equal(s.novelaiPortraitRefs, false);
    assert.deepEqual(s.novelaiPreciseRefs, []);
    assert.equal(s.novelaiAspectRatio, 'auto');
    assert.equal(s.novelaiSeed, -1, 'a fixed seed would repeat the same picture');
    assert.equal(s.previousPicture, false);
    assert.equal(s.aspectRatio, 'auto');
    assert.equal(s.imageSize, '1K');
    assert.equal(s.slayStyle, 'oil');
    assert.equal(job.novelaiAllowAnlas, true, 'the job itself is not changed');
    const plain = standaloneSettings(job, { plain: true });
    assert.equal(plain.slayStyle, '');
    assert.equal(plain.slayStyleName, '');
    assert.equal(plain.novelaiVibesOff, true);
});

test('Y4: on a NovelAI account the size is the free one whatever the panel says', () => {
    const s = standaloneSettings(account({ novelaiAllowAnlas: true, novelaiAspectRatio: '1536x2048', novelaiSteps: 40 }));
    for (const [kind, category] of [['item', 'full'], ['item', 'shoes'], ['face', '']]) {
        const tag = standaloneTag({ kind, words: 'x', category, settings: s });
        const instr = parseNaiInstruction(tag.instruction);
        const [w, h] = nl.resolveNaiSize(s, instr.aspectRatio, tag.aspectRatio);
        const params = nl.normalizeNaiParams(s, s.novelaiModel);
        const tier = nl.enforceFreeTier(w, h, params.steps, params.allowAnlas);
        assert.ok(tier.width * tier.height <= nl.NAI_FREE_PIXELS, `${kind}/${category}: ${tier.width}x${tier.height}`);
        assert.ok(tier.steps <= nl.NAI_FREE_STEPS);
        assert.ok(nl.naiCost({ width: tier.width, height: tier.height, steps: tier.steps }).free);
    }
});

test('Y4: the NovelAI bodies of a thing carry the words, the item negative, and no paid mark', () => {
    const s = standaloneSettings(account());
    const tag = standaloneTag({ kind: 'item', words: 'red silk dress', category: 'full', settings: s });
    const instr = parseNaiInstruction(tag.instruction);
    const body = buildNaiPluginBody(instr, { styleTags: '', negative: 'lowres', model: NAI_MODEL_V5, width: 832, height: 1216, allowAnlas: false });
    assert.match(body.prompt, /red silk dress/);
    assert.match(body.negative_prompt, /lowres/);
    assert.match(body.negative_prompt, /mannequin/);
    assert.equal(body.allow_anlas, undefined);
    assert.deepEqual(body.characters, []);
    assert.equal(body.precise_refs, undefined);
    const proxy = buildNaiProxyBody(instr, { styleTags: 'ink', negative: '', model: NAI_MODEL_V5, width: 832, height: 1216 });
    assert.match(proxy.prompt, /ink/);
    assert.match(proxy.prompt, /red silk dress/);
});

test('Y4: the prose requests of a standalone draw carry no pictures', () => {
    const s = standaloneSettings(banana());
    const tag = standaloneTag({ kind: 'face', words: 'woman, green eyes', settings: s });
    const g = buildGeminiRequest({ settings: s, prompt: tag.prompt, style: s.slayStyle, refs: [], blockRatio: tag.aspectRatio, imageSize: tag.imageSize });
    assert.equal(g.refsSent, 0);
    assert.equal(g.body.contents[0].parts.length, 1);
    assert.equal(g.body.generationConfig.imageConfig.aspectRatio, '3:4');
    assert.equal(g.body.generationConfig.imageConfig.imageSize, '1K');
    const o = buildOpenAIImagesRequest({ settings: { ...s, apiType: 'openai', model: 'gpt-image-1' }, prompt: tag.prompt, refs: [], blockRatio: tag.aspectRatio });
    assert.ok(o.json, 'no references: the plain generations request, not edits');
    assert.equal(o.json.size, '1024x1536');
});

// ── Y4: the line about the price ──

test('Y4: the cost line says what draws and whose price it is', () => {
    const a = drawCostLines(account());
    assert.match(a.who, /NovelAI/);
    assert.match(a.who, /V5 Full/);
    assert.match(a.price, /0 Anlas/);
    assert.match(a.price, /Opus/, 'free only on the plan that has free pictures');
    assert.match(a.rest, /не уходят/);
    const p = drawCostLines(account({ novelaiVia: 'proxy' }));
    assert.doesNotMatch(p.price, /Anlas/);
    const b = drawCostLines(banana());
    assert.match(b.who, /Gemini/);
    assert.match(b.who, /nano-banana-pro/);
    assert.doesNotMatch(b.price, /Anlas/);
});

// ── Y4: tries and the name ──

test('Y4: only the last four tries are kept', () => {
    let list = [], picked = -1;
    for (let i = 1; i <= 6; i++) ({ list, picked } = pushTry(list, { n: i }));
    assert.equal(MAX_TRIES, 4);
    assert.deepEqual(list.map(t => t.n), [3, 4, 5, 6]);
    assert.equal(picked, 3, 'the new try is the one shown');
});

test('Y4: an empty name field takes its name from the words', () => {
    assert.equal(nameFromWords('red silk dress, thin straps'), 'Red silk dress');
    assert.equal(nameFromWords('красное платье'), 'Красное платье');
    assert.equal(nameFromWords('one two three four five six seven'), 'One two three four five');
    assert.ok(nameFromWords('supercalifragilistic '.repeat(5)).length <= 40);
    assert.equal(nameFromWords(''), '');
});

// ── Y4: «Взять из карточки» ──

test('Y4: the card request asks for looks only and cuts a long card', () => {
    const { messages, maxTokens } = buildAppearanceMessages('x'.repeat(9000));
    assert.equal(messages.length, 2);
    assert.match(messages[0].content, /Leave out clothes/);
    assert.equal(messages[1].content.length, 6000);
    assert.ok(maxTokens <= 300);
});

test('Y4: the answer becomes one line of tags, or nothing', () => {
    assert.equal(cleanAppearanceTags('Sure!\n\nTags: woman, 30s, short silver hair, green eyes.'), 'woman, 30s, short silver hair, green eyes');
    assert.equal(cleanAppearanceTags('**man, tall, scar on cheek**'), 'man, tall, scar on cheek');
    assert.equal(cleanAppearanceTags('NONE'), '');
    assert.equal(cleanAppearanceTags(''), '');
    assert.equal(cleanAppearanceTags(Array.from({ length: 50 }, (_, i) => `t${i}`).join(', ')).split(', ').length, 30);
});

// ── C4: the previous picture of the chat ──

const pic = (src, prompt = 'p') => `<img data-iig-instruction='{"style":"","prompt":"${prompt}"}' src="${src}">`;

test('C4: the setting is off for everyone until switched on', () => {
    assert.equal(ensureSettings({}).previousPicture, false);
});

test('C4: the row is there only where loose pictures go with a request', () => {
    assert.equal(visibleRows(banana()).previous, true);
    assert.equal(visibleRows({ apiType: 'openai', model: 'gpt-image-1' }).previous, true);
    assert.equal(visibleRows({ apiType: 'openai', model: 'dall-e-3' }).previous, false);
    assert.equal(visibleRows(account()).previous, false);
    assert.equal(visibleRows(account({ novelaiVia: 'proxy' })).previous, false);
});

test('C4: it goes only when switched on and a slot is free', () => {
    const on = banana({ previousPicture: true });
    assert.equal(wantsPrevious(on, { takesRefs: true, loaded: 2, max: 14 }), true);
    assert.equal(wantsPrevious(on, { takesRefs: true, loaded: 14, max: 14 }), false, 'named portraits and outfits come first');
    assert.equal(wantsPrevious(on, { takesRefs: false, loaded: 0, max: 5 }), false);
    assert.equal(wantsPrevious(banana(), { takesRefs: true, loaded: 0, max: 14 }), false);
    assert.equal(wantsPrevious(account({ previousPicture: true }), { takesRefs: true, loaded: 0, max: 5 }), false);
});

test('C4: the nearest earlier message with a saved picture gives its last one', async () => {
    const chat = [
        { mes: `a ${pic('/user/images/M/one.png')}` },
        { mes: `b ${pic('/user/images/M/two.png', 'x')} c ${pic('/user/images/M/three.png', 'y')}` },
        { mes: 'no picture here' },
        { mes: `d ${pic('/user/images/M/own.png')}` },
    ];
    assert.equal(await previousPicturePath(chat, 3), '/user/images/M/three.png', 'its own message is never read');
    assert.equal(await previousPicturePath(chat, 1), '/user/images/M/one.png');
    assert.equal(await previousPicturePath(chat, 0), '');
    assert.equal(await previousPicturePath(chat, 3, { reach: 1 }), '', 'only so many messages back');
    assert.equal(await previousPicturePath(null, 3), '');
    assert.equal(await previousPicturePath(chat, null), '');
});

test('C4: a picture that was never drawn or failed is not a previous picture', async () => {
    const chat = [
        { mes: pic('/user/images/M/good.png') },
        { mes: pic('[IMG:GEN]') },
        { mes: `<img data-iig-instruction='{"prompt":"p"}' data-iig-error="rate" src="/scripts/extensions/third-party/sable-images/error.svg">` },
        { mes: 'now' },
    ];
    assert.equal(await previousPicturePath(chat, 3), '/user/images/M/good.png');
});

test('C4: a picture inside an ExtBlocks block counts', async () => {
    const chat = [{ mes: 'text', extra: { extblocks: pic('/user/images/M/block.png') } }, { mes: 'now' }];
    assert.equal(await previousPicturePath(chat, 1), '/user/images/M/block.png');
});

test('C4: the model is told what that picture is for', () => {
    const [line] = refInstructions(['previous'], ['']);
    assert.match(line, /previous picture/);
    assert.match(line, /not a copy/);
    const req = buildOpenAIChatRequest({ settings: { apiType: 'openai', endpoint: 'https://x.example', model: 'm' }, prompt: 'p', refs: [{ base64: 'zz', mime: 'image/jpeg', label: 'previous', name: '' }] });
    assert.equal(req.refsSent, 1);
    assert.match(req.body.messages[0].content[0].text, /Image 1 is the previous picture/);
});
