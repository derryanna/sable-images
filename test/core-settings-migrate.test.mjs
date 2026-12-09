import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureSettings, SETTINGS_KEY, DEFAULTS, WARDROBE_DEFAULTS, isKnownApiType, LEGACY_DESCRIBER_PROFILE } from '../src/core/settings.js';
import { importFromSlay, sendModeFromFlags, sendFlags, hasSlayData, slayImagePaths } from '../src/core/migrate.js';
import { ensureNaiLibrary, activeNaiStyle } from '../nai-library.js';

test('ensureSettings creates defaults and nothing of anyone\'s own setup', () => {
    const store = {};
    const s = ensureSettings(store);
    assert.equal(store[SETTINGS_KEY], s);
    assert.deepEqual(s.connectionProfiles, []);
    assert.equal(s.endpoint, '');
    assert.equal(s.apiKey, '');
    assert.equal(s.model, '');
    assert.equal(s.wardrobe.describeProfileId, '');
    assert.equal(s.novelaiModelFromBlock, false);
    assert.equal(s.wardrobe.experimentalCollage, false);
});

test('ensureSettings does not share objects with the frozen defaults', () => {
    const s = ensureSettings({});
    s.wardrobe.items.push({ id: 'a' });
    s.connectionProfiles.push({ name: 'x' });
    s.charRef.name = 'Rin';
    assert.equal(WARDROBE_DEFAULTS.items.length, 0);
    assert.equal(DEFAULTS.connectionProfiles.length, 0);
    assert.equal(DEFAULTS.charRef.name, '');
});

test('ensureSettings keeps what is there and repairs broken parts', () => {
    const store = { [SETTINGS_KEY]: { apiType: 'gemini', model: 'm', wardrobe: { items: null, sendBot: 'weird', sendUser: 'text' }, connectionProfiles: 'x' } };
    const s = ensureSettings(store);
    assert.equal(s.apiType, 'gemini');
    assert.equal(s.model, 'm');
    assert.deepEqual(s.wardrobe.items, []);
    assert.equal(s.wardrobe.sendBot, 'both');
    assert.equal(s.wardrobe.sendUser, 'text');
    assert.deepEqual(s.connectionProfiles, []);
});

test('isKnownApiType', () => {
    assert.equal(isKnownApiType('novelai'), true);
    assert.equal(isKnownApiType('naistera'), false);
    assert.equal(isKnownApiType('custom'), false);
});

test('send mode round trip', () => {
    assert.equal(sendModeFromFlags(true, true), 'both');
    assert.equal(sendModeFromFlags(true, false), 'text');
    assert.equal(sendModeFromFlags(false, true), 'photo');
    assert.equal(sendModeFromFlags(false, false), 'none');
    assert.equal(sendModeFromFlags(undefined, undefined), 'both');
    assert.deepEqual(sendFlags('text'), { text: true, photo: false });
    assert.deepEqual(sendFlags('none'), { text: false, photo: false });
    assert.deepEqual(sendFlags('nonsense'), { text: true, photo: true });
});

const slayImage = () => ({
    enabled: true, externalBlocks: true, apiType: 'novelai', endpoint: 'https://proxy.example', apiKey: 'k', model: 'm1',
    novelaiVia: 'proxy', novelaiModel: 'nai-diffusion-4-5-full', novelaiSteps: 27, novelaiModelFromBlock: true,
    naiStyles: [{ id: 's1', name: 'Mine', value: 'tag a, tag b', model: 'any' }], naiNegatives: [{ id: 'n1', name: 'Neg', value: 'bad' }],
    naiActiveStyle: { '4.5': 's1', v5: 's1' }, naiActiveNegative: 'n1',
    novelaiVibes: [{ name: 'v', strength: 0.4, enabled: true }],
    connectionProfiles: [{ name: 'Old', apiType: 'openai', endpoint: 'https://a.example', apiKey: 'x', model: 'img' }],
    perCharacterRefs: { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/iig_refs/rin.jpg' }, userRef: { name: 'Mira', imagePath: '' }, npcReferences: [{ name: '', imagePath: '' }, { name: 'Ren', imagePath: '/user/images/iig_refs/ren.jpg' }] } },
    savedChars: [{ id: 'c1', names: 'Rin', looks: [{ id: 'l1', path: '/user/images/iig_refs/look.jpg' }] }],
    refHashMap: { abc: { path: '/p' } },
});
const slayWardrobe = () => ({
    items: [{ id: 'i1', name: 'Coat', category: 'full', imagePath: '/user/images/wardrobe_refs/coat.png', description: 'a coat', favourite: true }],
    activeOutfits: { Rin: { mode: 'full', bot: { full: 'i1' }, user: {} } },
    wardrobeEnabled: true, sendOutfitDescription: true, sendOutfitImageBot: true, sendOutfitImageUser: false,
    describeEndpoint: 'https://describe.example', describeKey: 'dk', describeModel: 'some-vision-model', experimentalCollage: true,
});

test('importFromSlay carries pictures, portraits, library and profiles across', () => {
    const img = slayImage(), wr = slayWardrobe();
    const out = importFromSlay(img, wr, 123);
    assert.equal(out.importedFromSlay, 123);
    assert.equal(out.novelaiVia, 'proxy');
    assert.equal(out.novelaiSteps, 27);
    assert.equal(out.novelaiModelFromBlock, true);
    assert.deepEqual(out.naiStyles, img.naiStyles);
    assert.deepEqual(out.novelaiVibes, img.novelaiVibes);
    assert.deepEqual(out.perCharacterRefs, img.perCharacterRefs);
    assert.deepEqual(out.savedChars, img.savedChars);
    assert.deepEqual(out.refHashMap, img.refHashMap);
    assert.deepEqual(out.wardrobe.items, wr.items);
    assert.deepEqual(out.wardrobe.activeOutfits, wr.activeOutfits);
    assert.equal(out.wardrobe.experimentalCollage, true);
    assert.equal(out.wardrobe.sendBot, 'both');
    assert.equal(out.wardrobe.sendUser, 'text');
});

test('importFromSlay is a copy: SLAY data is left untouched', () => {
    const img = slayImage(), wr = slayWardrobe();
    const before = JSON.stringify([img, wr]);
    const out = importFromSlay(img, wr);
    out.wardrobe.items[0].name = 'changed';
    out.perCharacterRefs.Rin.charRef.name = 'changed';
    out.connectionProfiles.length = 0;
    assert.equal(JSON.stringify([img, wr]), before);
});

test("importFromSlay carries nothing of SLAY's describer over: no made-up connection, no model", () => {
    const out = importFromSlay(slayImage(), slayWardrobe());
    assert.equal(out.connectionProfiles.length, 1);
    assert.equal(out.wardrobe.describeProfileId, '');
    assert.equal('describeModel' in out.wardrobe, false);
    assert.equal(JSON.stringify(out).includes('describe.example'), false);
});

test('settings made by the first versions lose the made-up describer connection', () => {
    const store = { [SETTINGS_KEY]: { activeProfile: LEGACY_DESCRIBER_PROFILE, connectionProfiles: [{ name: 'Mine', apiType: 'openai' }, { name: LEGACY_DESCRIBER_PROFILE, apiType: 'openai', endpoint: 'https://d.example', apiKey: 'dk' }], wardrobe: { describeProfile: LEGACY_DESCRIBER_PROFILE, describeModel: 'vision' } } };
    const s = ensureSettings(store);
    assert.deepEqual(s.connectionProfiles.map(p => p.name), ['Mine']);
    assert.equal(s.activeProfile, '');
    assert.equal('describeProfile' in s.wardrobe, false);
    assert.equal('describeModel' in s.wardrobe, false);
    assert.equal(s.wardrobe.describeProfileId, '');
});

test('importFromSlay works with only one of the two SLAY objects', () => {
    assert.deepEqual(importFromSlay(null, slayWardrobe()).wardrobe.items.length, 1);
    const onlyImg = importFromSlay(slayImage(), undefined);
    assert.deepEqual(onlyImg.wardrobe.items, []);
    assert.equal(onlyImg.wardrobe.sendBot, 'both');
});

test('an imported object passes ensureSettings and the reused NovelAI library reads it', () => {
    const store = { [SETTINGS_KEY]: importFromSlay(slayImage(), slayWardrobe()) };
    const s = ensureSettings(store);
    ensureNaiLibrary(s);
    assert.equal(activeNaiStyle(s, 'nai-diffusion-4-5-full').name, 'Mine');
    assert.equal(s.wardrobe.items[0].favourite, true);
});

test('hasSlayData', () => {
    assert.equal(hasSlayData({}), false);
    assert.equal(hasSlayData({ slay_image_gen: {} }), false);
    assert.equal(hasSlayData({ slay_wardrobe: { items: [] } }), true);
});

test('slayImagePaths lists every picture SLAY still points at', () => {
    const paths = slayImagePaths({ slay_image_gen: slayImage(), slay_wardrobe: slayWardrobe() });
    assert.deepEqual([...paths].sort(), [
        '/user/images/iig_refs/look.jpg', '/user/images/iig_refs/ren.jpg', '/user/images/iig_refs/rin.jpg', '/user/images/wardrobe_refs/coat.png',
    ]);
    assert.equal(slayImagePaths({}).size, 0);
});
