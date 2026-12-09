// Package B of the 4 Dec 2026 audit: connections, routes, references.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/core/requests.js';
import * as P from '../src/core/profiles.js';
import {
    originOf, naisteraBaseFrom, keyBinding, keyUsable, bindLegacyKey, rebindAfterAddress, connectionProblem,
    KEY_MISMATCH_TEXT, naiRefsBlockedReason, naisteraAutoSize, NAISTERA_BASE,
} from '../src/core/routes.js';
import { planReferences, takeUsable, naiPortraitSources, keepOnServer, upsertPreciseRef } from '../src/core/refs.js';
import { ensureSettings } from '../src/core/settings.js';
import * as nl from '../nai-library.js';
import * as nc from '../nai-comics.js';

// ── К1: a key goes only to the route and address it was typed for ──

test('К1: Naistera address is recognised by the host name, not by the word anywhere', () => {
    assert.equal(naisteraBaseFrom('https://proxy.example/naistera/v1'), NAISTERA_BASE);
    assert.equal(naisteraBaseFrom('https://naistera.example.net'), NAISTERA_BASE);
    assert.equal(naisteraBaseFrom('https://evil.example/?u=naistera.org'), NAISTERA_BASE);
    assert.equal(naisteraBaseFrom('http://naistera.org'), NAISTERA_BASE, 'plain http is not used');
    assert.equal(naisteraBaseFrom('https://naistera.org/api/generate'), 'https://naistera.org');
    assert.equal(naisteraBaseFrom('https://api.naistera.org/'), 'https://api.naistera.org');
    assert.equal(naisteraBaseFrom(''), NAISTERA_BASE);
});

test('К1: origin of an address', () => {
    assert.equal(originOf('https://A.example/v1/'), 'https://a.example');
    assert.equal(originOf('a.example/v1'), 'https://a.example');
    assert.equal(originOf(''), '');
});

test('К1: a key typed for the proxy is withheld after switching to Naistera, and usable again after switching back', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'novelai', novelaiVia: 'proxy', endpoint: 'https://p.example', apiKey: 'pk' });
    s.apiKeyFor = keyBinding(s);
    assert.equal(keyUsable(s), true);
    assert.equal(connectionProblem(s), '');
    s.novelaiVia = 'naistera';
    assert.equal(keyUsable(s), false);
    assert.equal(connectionProblem(s), KEY_MISMATCH_TEXT);
    s.novelaiVia = 'proxy';
    assert.equal(connectionProblem(s), '');
});

test('К1: a key is withheld when the address moves to another origin or another service type', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'k', model: 'm' });
    s.apiKeyFor = keyBinding(s);
    s.endpoint = 'https://a.example/v1';
    assert.equal(keyUsable(s), true, 'same origin, other path');
    s.endpoint = 'https://b.example';
    assert.equal(keyUsable(s), false);
    assert.equal(P.textConnection(s, ''), null, 'the model list does not get the key either');
    s.endpoint = 'https://a.example';
    s.apiType = 'gemini';
    assert.equal(keyUsable(s), false);
});

test('К1: a key saved before bindings is bound to the connection in use; a new address after the key adopts it', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'k' });
    assert.equal(keyUsable(s), true);
    assert.equal(bindLegacyKey(s), true);
    assert.equal(bindLegacyKey(s), false);
    assert.equal(s.apiKeyFor, 'openai|https://a.example');

    const t = ensureSettings({});
    Object.assign(t, { apiType: 'openai', endpoint: '', apiKey: 'k' });
    t.apiKeyFor = keyBinding(t);
    const before = keyBinding(t);
    t.endpoint = 'https://a.example';
    assert.equal(rebindAfterAddress(t, before), true);
    assert.equal(keyUsable(t), true);
    const again = keyBinding(t);
    t.endpoint = 'https://b.example';
    assert.equal(rebindAfterAddress(t, again), false, 'an address that replaces another does not take the key');
    assert.equal(keyUsable(t), false);
});

test('К1: a profile carries its own key binding', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'ka', model: 'm' });
    s.apiKeyFor = keyBinding(s);
    P.saveProfile(s, 'A');
    Object.assign(s, { apiType: 'gemini', endpoint: 'https://g.example', apiKey: 'kg' });
    s.apiKeyFor = keyBinding(s);
    P.applyProfile(s, 'A');
    assert.equal(s.apiKey, 'ka');
    assert.equal(keyUsable(s), true);
    // A profile saved before bindings existed: its key belongs to what it holds.
    P.listProfiles(s).push({ name: 'Old', apiType: 'openai', endpoint: 'https://o.example', apiKey: 'ko', model: 'm' });
    P.applyProfile(s, 'Old');
    assert.equal(keyUsable(s), true);
    assert.equal(s.apiKeyFor, 'openai|https://o.example');
});

// ── К2: a pending draw keeps the connection it started with ──

test('К2: the job copy keeps the old route, address, key and model after a profile switch', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'ka', model: 'ma', novelaiSteps: 20 });
    P.saveProfile(s, 'A');
    Object.assign(s, { apiType: 'novelai', novelaiVia: 'naistera', endpoint: '', apiKey: 'kb', model: '', novelaiSteps: 28 });
    P.saveProfile(s, 'B');
    P.applyProfile(s, 'A');
    const job = P.jobSettings(s);
    P.applyProfile(s, 'B');
    assert.deepEqual([job.apiType, job.endpoint, job.apiKey, job.model, job.novelaiSteps], ['openai', 'https://a.example', 'ka', 'ma', 20]);
    assert.equal(s.apiType, 'novelai');
});

// ── Н12: NovelAI portraits follow the per-person switches ──

const portraitSettings = (extra = {}) => ({
    sendCharAvatar: true, sendUserAvatar: true,
    wardrobe: { wardrobeEnabled: true, sendBot: 'both', sendUser: 'both' }, ...extra,
});
const portraitRefs = () => ({
    charRef: { name: 'Rin', imageBase64: 'c' }, userRef: { name: 'Mira', imageBase64: 'u' },
    npcReferences: [{ name: 'Ren', imageBase64: 'n' }],
});

test('Н12: NovelAI portrait sources skip a portrait whose switch is off, outfits and NPCs stay', () => {
    const all = naiPortraitSources({ settings: portraitSettings(), refs: portraitRefs(), hay: 'rin, mira and ren', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(all.map(d => `${d.kind}:${d.name}`), ['face:Rin', 'outfit:Rin', 'face:Mira', 'outfit:Mira', 'npc:Ren']);
    const off = naiPortraitSources({ settings: portraitSettings({ sendCharAvatar: false, sendUserAvatar: false }), refs: portraitRefs(), hay: 'rin, mira and ren', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(off.map(d => `${d.kind}:${d.name}`), ['outfit:Rin', 'outfit:Mira', 'npc:Ren']);
    const notNamed = naiPortraitSources({ settings: portraitSettings(), refs: portraitRefs(), hay: 'a quiet street', charName: 'Rin', userName: 'Mira' });
    assert.deepEqual(notNamed, []);
});

// ── Н13: re-uploading a Precise Reference keeps its settings ──

test('Н13: upload under an existing name keeps switch, kind, strength and same-outfit; a new name is added on', () => {
    const list = [{ name: 'a.png', type: 'style', strength: 0.4, sameOutfit: true, enabled: false, thumb: 'old' }];
    const next = upsertPreciseRef(list, 'a.png', 'new');
    assert.deepEqual(next, [{ name: 'a.png', type: 'style', strength: 0.4, sameOutfit: true, enabled: false, thumb: 'new' }]);
    assert.equal(list[0].thumb, 'old', 'the old list is not changed in place');
    const added = upsertPreciseRef(next, 'b.png', 't');
    assert.deepEqual(added[1], { name: 'b.png', type: 'character', strength: 1, sameOutfit: false, enabled: true, thumb: 't' });
});

// ── Н14: entries deleted on the server leave the settings ──

test('Н14: only entries in the server listing stay, one per name', () => {
    const list = [{ name: 'x', enabled: true }, { name: 'gone', enabled: true }, { name: 'x', enabled: false }, { name: 'y', enabled: false }];
    assert.deepEqual(keepOnServer(list, [{ name: 'x' }, { name: 'y' }]), [{ name: 'x', enabled: true }, { name: 'y', enabled: false }]);
    assert.deepEqual(keepOnServer(undefined, [{ name: 'x' }]), []);
});

test('Н14: after reconciling, the request no longer names a deleted reference', () => {
    const s = { novelaiPreciseRefs: [{ name: 'gone', type: 'character', strength: 1, enabled: true }, { name: 'kept', type: 'character', strength: 1, enabled: true }] };
    s.novelaiPreciseRefs = keepOnServer(s.novelaiPreciseRefs, [{ name: 'kept' }]);
    assert.deepEqual(nl.activeNaiPreciseRefs(s).map(r => r.name), ['kept']);
});

// ── Н15: choosing a library style ends a carried-over try-on ──

test('Н15: clearing the try-on and picking a library style makes the library style the one that is sent', () => {
    const s = {};
    nl.ensureNaiLibrary(s);
    const id = nl.addNaiEntry(s, 'styles', { name: 'Mine', value: 'artist:mine', model: 'any' }).id;
    nl.setNaiTryStyle(s, { name: 'Tried', value: 'artist:tried', model: 'any', negative: 'paired neg' });
    // the picker's row click: clear the try-on, then toggle the entry
    assert.equal(nl.clearNaiTryStyle(s), true);
    nl.toggleActiveNaiStyle(s, id, nc.NAI_MODEL_V5);
    assert.equal(nl.activeNaiStyleTags(s, nc.NAI_MODEL_V5), 'artist:mine');
    assert.notEqual(nl.activeNaiNegativeText(s, nc.NAI_MODEL_V5), 'paired neg');
});

// ── Р2: dall-e gets its own sizes and no edit requests ──

test('Р2: dall-e-3 sizes and no references; gpt-image keeps its sizes and edits', () => {
    assert.equal(R.mapRatioToImagesApiSize('16:9', 'dall-e-3'), '1792x1024');
    assert.equal(R.mapRatioToImagesApiSize('9:16', 'dall-e-3'), '1024x1792');
    assert.equal(R.mapRatioToImagesApiSize('1:1', 'dall-e-3'), '1024x1024');
    assert.equal(R.mapRatioToImagesApiSize('16:9', 'dall-e-2'), '1024x1024');
    assert.equal(R.mapRatioToImagesApiSize('16:9', 'gpt-image-1'), '1536x1024');
    const refs = [{ base64: 'b0', label: 'char_face', name: 'N0' }];
    const settings = { apiType: 'openai', endpoint: 'https://x.example', model: 'dall-e-3', aspectRatio: '16:9' };
    const d = R.buildOpenAIImagesRequest({ settings, prompt: 'p', refs });
    assert.equal(d.url, 'https://x.example/v1/images/generations');
    assert.equal(d.json.size, '1792x1024');
    assert.equal(d.refsSent, 0);
    assert.doesNotMatch(d.json.prompt, /Image 1/);
    const g = R.buildOpenAIImagesRequest({ settings: { ...settings, model: 'gpt-image-1' }, prompt: 'p', refs });
    assert.equal(g.url, 'https://x.example/v1/images/edits');
    assert.equal(R.imagesApiTakesRefs('openai/gpt-image-1'), true);
    assert.equal(R.imagesApiTakesRefs('dall-e-3'), false);
});

// ── Р3: the real picture type travels with the bytes ──

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUg';
const JPG_B64 = '/9j/4AAQSkZJRg';

test('Р3: the type is read from the bytes', () => {
    assert.equal(R.base64ImageMime(PNG_B64), 'image/png');
    assert.equal(R.base64ImageMime(JPG_B64), 'image/jpeg');
    assert.equal(R.base64ImageMime('UklGRiQAAABXRUJQ'), 'image/webp');
    assert.equal(R.base64ImageMime('R0lGODlh'), 'image/gif');
    assert.equal(R.base64ImageMime('xyz'), 'image/jpeg');
});

test('Р3: a PNG reference is labelled PNG in chat, Gemini and edit requests', () => {
    const refs = [{ base64: PNG_B64, label: 'char_outfit', name: 'Rin' }, { base64: JPG_B64, label: 'char_face', name: 'Rin' }];
    const chat = R.buildOpenAIChatRequest({ settings: { apiType: 'openai', endpoint: 'https://x.example', model: 'm' }, prompt: 'p', refs });
    assert.match(chat.body.messages[0].content[1].image_url.url, /^data:image\/png;base64,/);
    assert.match(chat.body.messages[0].content[2].image_url.url, /^data:image\/jpeg;base64,/);
    const gem = R.buildGeminiRequest({ settings: { apiType: 'gemini', endpoint: 'https://g.example', model: 'm' }, prompt: 'p', refs });
    assert.deepEqual(gem.body.contents[0].parts.slice(0, 2).map(p => p.inlineData.mimeType), ['image/png', 'image/jpeg']);
    const edit = R.buildOpenAIImagesRequest({ settings: { apiType: 'openai', endpoint: 'https://x.example', model: 'gpt-image-1' }, prompt: 'p', refs });
    assert.deepEqual(edit.form.mimes, ['image/png', 'image/jpeg']);
    const given = R.buildOpenAIChatRequest({ settings: { apiType: 'openai', endpoint: 'https://x.example', model: 'm' }, prompt: 'p', refs: [{ base64: 'zz', mime: 'image/webp', label: 'context' }] });
    assert.match(given.body.messages[0].content[1].image_url.url, /^data:image\/webp;/);
});

// ── Р4: Naistera auto size keeps the block's ratio ──

test('Р4: Naistera auto size sends 16:9 and 9:16 as asked', () => {
    const auto = { novelaiAspectRatio: 'auto' };
    const instr = nc.parseNaiInstruction({ prompt: 'x' });
    const ratioFor = (block) => nc.buildNaisteraNaiBody(instr, { width: 1216, height: 832, ...naisteraAutoSize(auto, block) }).aspect_ratio;
    assert.equal(ratioFor('16:9'), '16:9');
    assert.equal(ratioFor('9:16'), '9:16');
    assert.equal(ratioFor('2:3'), '2:3');
    assert.equal(ratioFor(null), '1:1');
    assert.equal(naisteraAutoSize({ novelaiAspectRatio: '832x1216' }, '16:9'), null, 'a size chosen in the panel stays');
});

// ── Р5: a chained weight imported as a style is closed ──

test('Р5: splitNaiTags reads chained weights as one group up to the closer', () => {
    assert.deepEqual(nl.splitNaiTags('1.2::ink, 0.8::shade, solo, ::, 1girl'), ['1.2::ink, 0.8::shade, solo, ::', '1girl']);
    assert.deepEqual(nl.splitNaiTags('a, 1.5::b, c::, d'), ['a', '1.5::b, c::', 'd']);
});

test('Р5: a style taken from a prompt with chained weights does not stay open over the scene', () => {
    const style = nl.extractNaiStyle('1.2::ink, 0.8::shade, solo, ::, 1girl, kitchen');
    assert.doesNotMatch(style, /1girl|kitchen/);
    assert.match(style, /::$/, 'the weight is closed inside the style');
    const prompt = nc.composeNaiPrompt({ base: '1girl, kitchen' }, style);
    assert.match(prompt, /::, 1girl, kitchen$/);
});

// ── Р6: empty slots do not use up the limit ──

test('Р6: the plan keeps every wanted picture; loading stops after the allowed number of usable ones', async () => {
    const settings = { apiType: 'openai', model: 'm', sendCharAvatar: true, sendUserAvatar: true, wardrobe: { wardrobeEnabled: true, sendBot: 'photo', sendUser: 'photo' } };
    const refs = {
        charRef: { name: 'Rin', imageBase64: '' }, userRef: { name: 'Mira', imageBase64: '' },
        npcReferences: ['Ana', 'Bo', 'Cy', 'Di', 'Ed'].map(n => ({ name: n, imageBase64: `p-${n}` })),
    };
    const p = planReferences({ settings, refs, prompt: 'Rin, Mira, Ana, Bo, Cy, Di and Ed', charName: 'Rin', userName: 'Mira' });
    assert.equal(p.max, 5);
    assert.equal(p.plan.length, 5);
    assert.equal(p.all.length, 7, 'two empty outfit slots plus five NPCs');
    const loaded = await takeUsable(p.all, p.max, async (d) => (d.kind === 'outfit' ? null : d.ref.imageBase64));
    assert.deepEqual(loaded.map(x => x.d.name), ['Ana', 'Bo', 'Cy', 'Di', 'Ed']);
});

test('Р6: a failing load counts as empty and loading stops at the limit', async () => {
    let calls = 0;
    const out = await takeUsable([1, 2, 3, 4, 5], 2, async (n) => { calls++; if (n === 1) throw new Error('broken'); return `v${n}`; });
    assert.deepEqual(out.map(x => x.value), ['v2', 'v3']);
    assert.equal(calls, 3);
});

// ── Р13: blocked automatic portraits are reported ──

test('Р13: the reason references are blocked', () => {
    assert.equal(naiRefsBlockedReason({ viaPlugin: false, modelTakesRefs: true, allowAnlas: true }), 'нет серверного плагина nai-vibe');
    assert.equal(naiRefsBlockedReason({ viaPlugin: true, modelTakesRefs: false, allowAnlas: true }), 'эта модель их не принимает');
    assert.equal(naiRefsBlockedReason({ viaPlugin: true, modelTakesRefs: true, allowAnlas: false }), 'не разрешены платные картинки (Anlas)');
    assert.equal(naiRefsBlockedReason({ viaPlugin: true, modelTakesRefs: true, allowAnlas: true }), '');
});

// ── Р11: a legacy instruction carries the outfit text to NovelAI ──

test('Р11: the outfit text goes in front of a legacy instruction, plain or structured; the original stays', () => {
    const plain = { prompt: 'Rin reads', aspect_ratio: '2:3' };
    const p = R.withOutfitPrefix(plain, 'Rin wears a red coat.');
    assert.equal(p.prompt, 'Rin wears a red coat.\nRin reads');
    assert.equal(p.aspect_ratio, '2:3');
    assert.equal(plain.prompt, 'Rin reads');
    assert.match(nc.parseNaiInstruction(p).base, /red coat/);
    const structured = { base: 'library', characters: [{ name: 'Rin', prompt: 'girl' }] };
    const s = R.withOutfitPrefix(structured, 'Rin wears a red coat.');
    assert.match(nc.parseNaiInstruction(s).base, /^Rin wears a red coat\. library$/);
    assert.equal(nc.parseNaiInstruction(s).characters.length, 1);
    assert.equal(R.withOutfitPrefix(plain, ''), plain);
});

test('К1: a key left in the field on the own-account route belongs to the proxy address, never to another service', async () => {
    const { bindLegacyKey, keyUsable, rebindAfterAddress, keyBinding, legacyKeyBinding, originOf } = await import('../src/core/routes.js');
    // An address is in the field: the key is tied to the proxy at that address.
    const a = { apiType: 'novelai', novelaiVia: 'account', endpoint: 'https://proxy.example.com/v1', apiKey: 'k' };
    assert.equal(bindLegacyKey(a), true);
    a.novelaiVia = 'proxy';
    assert.equal(keyUsable(a), true);
    a.novelaiVia = 'naistera';
    assert.equal(keyUsable(a), false, 'the third service does not get a key it was never given');
    // No address yet: the first address written adopts the key, the third service still does not.
    const b = { apiType: 'novelai', novelaiVia: 'account', endpoint: '', apiKey: 'k' };
    bindLegacyKey(b);
    b.novelaiVia = 'naistera';
    assert.equal(keyUsable(b), false);
    b.novelaiVia = 'proxy';
    const before = keyBinding(b);
    b.endpoint = 'https://proxy.example.com';
    assert.equal(rebindAfterAddress(b, before), true);
    assert.equal(keyUsable(b), true);
    b.endpoint = 'https://other.example.com';
    assert.equal(keyUsable(b), false);
    // A profile saved before bindings existed follows the same rule.
    assert.equal(legacyKeyBinding({ apiType: 'novelai', novelaiVia: 'account', endpoint: '' }), 'novelai|proxy|');
    assert.equal(originOf('https://example.com:invalid'), '');
    assert.equal(originOf('Proxy.Example.com/v1'), 'https://proxy.example.com');
});

test('К1: an address without a scheme is read as https for the request too', async () => {
    const { normalizeApiEndpoint } = await import('../src/core/requests.js');
    assert.equal(normalizeApiEndpoint('proxy.example.com/v1/'), 'https://proxy.example.com');
    assert.equal(normalizeApiEndpoint('http://proxy.example.com/v1'), 'http://proxy.example.com');
    assert.equal(normalizeApiEndpoint(''), '');
});
