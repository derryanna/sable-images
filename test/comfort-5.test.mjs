// Release 0.13.0 (comfort plan, release 5): settings and first start. The pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { naiTokenVerdict, naisteraTokenVerdict, pluginLine, checkKey, nextStep, starterInstruction, uploadSummary } from '../src/core/check.js';
import { visibleRows } from '../src/core/routes.js';
import { vibesLabel, refsLabel, fineSummary } from '../src/core/summaries.js';
import { ensureSettings, retryCount, retryDelaySeconds } from '../src/core/settings.js';
import { stylesStartTab, splitByFamily, galleryFor, inLibrary, tryBarText, tryRowLabel, otherFamilyNote } from '../src/core/style-pick.js';
import {
    ensureTextStyles, textStyles, addTextStyle, updateTextStyle, removeTextStyle, duplicateTextStyle, toggleTextStyle, useTextStyle,
    parseProseCatalogue, proseKindsOf, filterProse, PROSE_CATALOGUE_URL,
} from '../src/core/text-styles.js';
import { parseMessageImageTags } from '../src/core/message.js';
import * as nl from '../nai-library.js';
import { resolveNaiLook, parseNaiInstruction, NAI_MODEL_45, NAI_MODEL_V5, NAI_HOUSE_VIBES } from '../nai-comics.js';

const account = (over = {}) => ({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: NAI_MODEL_V5, ...over });
const library = (over = {}) => { const s = account(over); nl.ensureNaiLibrary(s); return s; };

// ── S1: «Проверить» says what it really checked ──

test('S1: the tavern\'s status answer becomes a verdict about the token', () => {
    assert.equal(naiTokenVerdict(0, null).code, 'unreachable');
    assert.equal(naiTokenVerdict(400, null).code, 'missing', 'the tavern answers 400 when it holds no token');
    assert.match(naiTokenVerdict(400, null).text, /API Connections/);
    assert.equal(naiTokenVerdict(200, { error: true }).code, 'rejected');
    assert.equal(naiTokenVerdict(200, null).code, 'rejected', 'an answer that is not JSON proves nothing');
    const ok = naiTokenVerdict(200, { tier: 3, trainingStepsLeft: { fixedTrainingStepsLeft: 9000, purchasedTrainingSteps: 150 } });
    assert.equal(ok.code, 'ok');
    assert.match(ok.text, /Opus/);
    assert.match(ok.text, /9150/);
    assert.match(naiTokenVerdict(200, { tier: 7 }).text, /7/, 'an unknown plan is shown as it came');
});

test('S1: Naistera says whether the token was accepted', () => {
    assert.equal(naisteraTokenVerdict(200, { authenticated: true }).code, 'ok');
    assert.equal(naisteraTokenVerdict(200, { authenticated: false, models: [] }).code, 'rejected');
    assert.equal(naisteraTokenVerdict(503, null).code, 'unreachable');
    assert.equal(naisteraTokenVerdict(0, null).code, 'unreachable');
});

test('S1: the plugin is reported apart from the token, and a result belongs to one connection', () => {
    assert.notEqual(pluginLine(true), pluginLine(false));
    const a = checkKey(account()), b = checkKey(account({ novelaiVia: 'proxy', endpoint: 'https://p.example' }));
    assert.notEqual(a, b);
    assert.notEqual(checkKey({ apiType: 'openai', endpoint: 'https://x.example', model: 'm1' }), checkKey({ apiType: 'openai', endpoint: 'https://x.example', model: 'm2' }));
    assert.equal(checkKey(account({ novelaiModel: NAI_MODEL_45 })), a, 'the NovelAI model does not change whose token it is');
});

// ── S2: the next step for a newcomer ──

test('S2: the line names what is missing, then the check, then the preset', () => {
    const openai = { apiType: 'openai', endpoint: '', apiKey: '', model: '' };
    assert.equal(nextStep(openai).tone, 'warn');
    assert.match(nextStep(openai).text, /адрес/i);
    assert.match(nextStep({ ...openai, endpoint: 'https://x.example', apiKey: 'k' }).text, /модель/i);
    const full = { ...openai, endpoint: 'https://x.example', apiKey: 'k', model: 'm' };
    assert.equal(nextStep(full).tone, 'todo');
    assert.equal(nextStep(full).starter, false);
    assert.match(nextStep(account()).text, /API Connections/, 'the account route says where the token lives');
    const bad = nextStep(account(), { check: { code: 'missing', text: 'no token here' } });
    assert.equal(bad.tone, 'warn'); assert.equal(bad.text, 'no token here');
    const ready = nextStep(account(), { check: { code: 'ok', text: 'fine' } });
    assert.equal(ready.tone, 'ready'); assert.equal(ready.starter, true);
    // What the preset has to do is the helper's second step since 0.17.0; the line itself only says «ready».
    assert.match(ready.text, /^Подключение готово\.$/);
});

test('S2: once a picture was drawn the line is gone', () => {
    assert.equal(nextStep(account(), { drew: true }), null);
    assert.equal(nextStep({ apiType: 'openai' }, { drew: true }), null);
    assert.equal(ensureSettings({}).drewOnce, false);
});

test('S2: the starter text holds an instruction this extension can read', async () => {
    for (const api of ['novelai', 'openai', 'gemini']) {
        const text = starterInstruction(api);
        const tags = await parseMessageImageTags({ mes: `Hello. ${text.split('\n')[1]}` });
        assert.equal(tags.length, 1, api);
        assert.ok(tags[0].prompt, api);
        assert.doesNotMatch(text, /[А-Яа-яЁё]/, 'it goes to a model: English only');
    }
    assert.match(starterInstruction('novelai'), /tags/);
});

// ── S3: the references row stays ──

test('S3: the row is there with paid pictures off and reads as paused', () => {
    assert.equal(visibleRows(account()).refs, true);
    assert.equal(visibleRows(account()).refsPaused, true);
    assert.equal(visibleRows(account({ novelaiAllowAnlas: true })).refsPaused, false);
    assert.equal(visibleRows(account({ novelaiModel: NAI_MODEL_45 })).refs, false, 'a model that takes none has no row');
    assert.equal(visibleRows(account({ novelaiModel: NAI_MODEL_45 })).refsPaused, false);
    assert.equal(visibleRows(account({ novelaiVia: 'proxy' })).refsPaused, false);
    assert.match(refsLabel({ proxy: true, portraits: true }), /портреты/);
    assert.doesNotMatch(refsLabel({ proxy: true, portraits: true }), /Anlas/);
    assert.match(refsLabel({ count: 2, portraits: true, paused: true }), /паузе/);
    assert.doesNotMatch(refsLabel({ count: 2, portraits: true, paused: true }), /Anlas/, 'paused: no price is quoted');
    assert.match(refsLabel({ count: 2, portraits: true, paused: false, cost: 5 }), /2.*портреты.*5 Anlas/);
    assert.match(refsLabel({ count: 0 }), /нет/);
});

// ── S4: vibes ──

test('S4: nothing ticked reads «автоматически» only when the built-in vibe is really on the server', () => {
    const house = NAI_HOUSE_VIBES.day.map(v => v.name);
    assert.match(vibesLabel({ vibes: [], serverNames: [house[0].toUpperCase(), 'other'], house }), /автоматически/);
    assert.equal(vibesLabel({ vibes: [], serverNames: ['other'], house }), 'нет');
    assert.equal(vibesLabel({ vibes: [], serverNames: null, house }), 'не отмечены', 'unknown server: no claim either way');
    assert.equal(vibesLabel({ vibes: [{ name: 'a', strength: 0.5, enabled: true }, { name: 'b', strength: 1, enabled: false }], serverNames: [], house }), 'a 0.5');
    assert.equal(vibesLabel({ vibes: [{ name: 'a', strength: 0.5, enabled: true }], off: true, serverNames: house, house }), 'без вайбов');
});

test('S4: «Без вайбов» sends nothing, the built-in one included', () => {
    const instr = parseNaiInstruction({ base: '1girl' });
    const house = NAI_HOUSE_VIBES.day.map(v => v.name);
    assert.ok(resolveNaiLook(instr, { settingsModel: NAI_MODEL_45, serverVibes: house }).vibes.length > 0, 'the fallback as before');
    const off = resolveNaiLook(instr, { settingsModel: NAI_MODEL_45, serverVibes: house, noVibes: true });
    assert.deepEqual(off.vibes, []); assert.deepEqual(off.missing, []);
    assert.deepEqual(resolveNaiLook(instr, { settingsModel: NAI_MODEL_45, uiVibes: [{ name: 'x', strength: 0.4 }], noVibes: true }).vibes, [], 'ticked ones wait too');
    assert.equal(ensureSettings({}).novelaiVibesOff, false, 'off by default: nothing changes for anyone on update');
});

// ── S5: styles of the other model family ──

test('S5: rows for the other model family go into their own group', () => {
    const s = library();
    const { fits, other } = splitByFamily(nl.naiEntries(s, 'styles'), 'v5');
    assert.ok(fits.every(e => e.model === 'v5' || e.model === 'any'));
    assert.ok(other.length > 0 && other.every(e => e.model === '4.5'));
    assert.equal(splitByFamily([{ model: 'any' }], '4.5').other.length, 0);
});

test('S5: a tap there changes that family only, and the words say so', () => {
    const s = library();
    const before = s.naiActiveStyle.v5;
    const theirs = nl.naiEntries(s, 'styles').find(e => e.model === '4.5' && e.id !== s.naiActiveStyle['4.5']);
    const off = nl.toggleActiveNaiStyle(s, theirs.id, NAI_MODEL_V5);
    assert.equal(off, false);
    assert.equal(s.naiActiveStyle['4.5'], theirs.id);
    assert.equal(s.naiActiveStyle.v5, before, 'the model in use keeps its style');
    const note = otherFamilyNote(theirs, 'v5', off);
    assert.match(note, /V4\.5/); assert.match(note, /V5/); assert.ok(note.includes(theirs.name));
    assert.match(otherFamilyNote(theirs, 'v5', true), /выключен/);
});

// ── S6: gallery and try-on ──

test('S6: a fresh install opens on the gallery, a kept or added style opens «Мои»', () => {
    const s = library();
    assert.equal(stylesStartTab(s), 'gallery');
    nl.setNaiTryStyle(s, { gid: 's09', name: 'Ink', value: 'ink, lineart', model: 'v5' });
    assert.equal(stylesStartTab(s), 'gallery', 'trying is not keeping');
    nl.keepNaiTryStyle(s, NAI_MODEL_V5);
    assert.equal(stylesStartTab(s), 'mine');
    const t = library(); nl.addNaiEntry(t, 'styles', { name: 'Own', value: 'own tags', model: 'v5' });
    assert.equal(stylesStartTab(t), 'mine');
});

test('S6: the gallery shows the styles of the model in use, and knows the kept ones', () => {
    const gallery = { styles: [{ gid: 'a', model: 'v5', value: 'x' }, { gid: 'b', model: '4.5', value: 'y' }, { gid: 'c', model: 'any', value: 'z' }] };
    assert.deepEqual(galleryFor(gallery, 'v5').map(s => s.gid), ['a', 'c']);
    assert.deepEqual(galleryFor(gallery, '4.5').map(s => s.gid), ['b', 'c']);
    assert.deepEqual(galleryFor(null, 'v5'), []);
    const s = library();
    assert.equal(inLibrary(s, { value: 'x' }), false);
    assert.equal(inLibrary(s, { value: nl.NAI_DEFAULT_STYLE_V5 }), true);
});

test('S6: while a style is tried the bar and the panel rows say so, and the own choice is untouched', () => {
    const s = library();
    const own = s.naiActiveStyle.v5, ownNegative = s.naiActiveNegative;
    assert.equal(tryBarText(s, NAI_MODEL_V5), '');
    assert.equal(tryRowLabel(s, NAI_MODEL_V5), '');
    nl.setNaiTryStyle(s, { gid: 's09', name: 'Ink', value: 'ink, lineart', model: 'v5', negative: 'blurry', negativeName: 'For ink' });
    assert.match(tryBarText(s, NAI_MODEL_V5), /Ink.*негатив/);
    assert.equal(tryRowLabel(s, NAI_MODEL_V5), 'примерка: Ink');
    assert.equal(nl.activeNaiNegativeEntry(s, NAI_MODEL_V5).tryOn, true, 'the negative row reads «из примеряемого стиля»');
    assert.equal(nl.activeNaiStyleTags(s, NAI_MODEL_V5), 'ink, lineart');
    assert.equal(s.naiActiveStyle.v5, own); assert.equal(s.naiActiveNegative, ownNegative);
    // on the other model the try-on does not apply: the bar says what it waits for, the row keeps its own name
    assert.match(tryBarText(s, NAI_MODEL_45), /ждёт модель V5/);
    assert.equal(tryRowLabel(s, NAI_MODEL_45), '');
    // «Стоп» goes back
    nl.clearNaiTryStyle(s);
    assert.equal(tryBarText(s, NAI_MODEL_V5), '');
    assert.equal(nl.activeNaiStyle(s, NAI_MODEL_V5).id, own);
    // without a paired negative the bar does not mention one
    nl.setNaiTryStyle(s, { gid: 's10', name: 'Soft', value: 'soft', model: 'any' });
    assert.equal(tryBarText(s, NAI_MODEL_V5), 'Примеряю: Soft');
});

test('S6: «Оставить» puts the style into the library, switches it on and ends the try', () => {
    const s = library();
    nl.setNaiTryStyle(s, { gid: 's09', name: 'Ink', value: 'ink, lineart', model: 'v5', negative: 'blurry' });
    const entry = nl.keepNaiTryStyle(s, NAI_MODEL_V5);
    assert.equal(s.naiActiveStyle.v5, entry.id);
    assert.equal(s.naiTryStyle, undefined);
    assert.equal(nl.activeNaiNegativeText(s, NAI_MODEL_V5), 'blurry');
    assert.equal(inLibrary(s, { value: 'ink, lineart' }), true);
});

// ── S7: style texts ──

test('S7: the one style from before becomes the first entry of the list, switched on', () => {
    const s = { slayStyle: 'oil painting, heavy brush', slayStyleName: 'Oil' };
    assert.equal(ensureTextStyles(s), true);
    assert.equal(textStyles(s).length, 1);
    assert.deepEqual({ name: textStyles(s)[0].name, value: textStyles(s)[0].value }, { name: 'Oil', value: 'oil painting, heavy brush' });
    assert.equal(s.textStyleActive, textStyles(s)[0].id);
    assert.equal(ensureTextStyles(s), false, 'the second look changes nothing');
    const unnamed = { slayStyle: 'ink' }; ensureTextStyles(unnamed);
    assert.equal(textStyles(unnamed)[0].name, 'Мой стиль');
    const empty = {}; ensureTextStyles(empty);
    assert.deepEqual(textStyles(empty), []); assert.equal(empty.textStyleActive, '');
    assert.deepEqual(ensureSettings({}).textStyles, []);
});

test('S7: a tap switches a style on and mirrors it where the draw reads it; a second tap goes back to the block\'s style', () => {
    const s = {};
    const a = addTextStyle(s, { name: 'Watercolour', value: 'soft watercolour' });
    const b = addTextStyle(s, { name: '', value: 'bold ink' });
    assert.equal(b.name, 'Стиль 2');
    assert.equal(s.slayStyle ?? '', '', 'saving is not switching on');
    assert.equal(toggleTextStyle(s, a.id), true);
    assert.deepEqual([s.slayStyle, s.slayStyleName, s.textStyleActive], ['soft watercolour', 'Watercolour', a.id]);
    toggleTextStyle(s, b.id);
    assert.equal(s.slayStyle, 'bold ink');
    assert.equal(toggleTextStyle(s, b.id), false);
    assert.deepEqual([s.slayStyle, s.slayStyleName, s.textStyleActive], ['', '', '']);
    assert.equal(textStyles(s).length, 2, 'switching off deletes nothing');
});

test('S7: edit, copy and delete; the style that is on follows an edit', () => {
    const s = {};
    const a = addTextStyle(s, { name: 'A', value: 'first words' });
    assert.equal(addTextStyle(s, { name: 'Other name', value: 'first words' }), a, 'the same words are not saved twice');
    assert.equal(addTextStyle(s, { name: 'x', value: '   ' }), null);
    useTextStyle(s, a.id);
    updateTextStyle(s, a.id, { name: 'A2', value: 'new words' });
    assert.deepEqual([s.slayStyle, s.slayStyleName], ['new words', 'A2']);
    assert.equal(updateTextStyle(s, a.id, { value: '  ' }), null, 'empty words are refused');
    assert.equal(s.slayStyle, 'new words');
    const copy = duplicateTextStyle(s, a.id);
    assert.equal(textStyles(s)[1], copy); assert.notEqual(copy.id, a.id);
    assert.equal(removeTextStyle(s, copy.id), true);
    assert.equal(s.slayStyle, 'new words', 'deleting another one leaves the active style');
    removeTextStyle(s, a.id);
    assert.deepEqual([s.slayStyle, s.slayStyleName, s.textStyleActive], ['', '', '']);
});

test('S7: a style switched on some other way is taken into the list instead of being lost', () => {
    const s = {};
    const a = addTextStyle(s, { name: 'A', value: 'first words' });
    useTextStyle(s, a.id);
    s.slayStyle = 'words from elsewhere'; s.slayStyleName = 'Elsewhere';
    ensureTextStyles(s);
    assert.equal(textStyles(s).length, 2);
    assert.equal(s.textStyleActive, textStyles(s)[1].id);
    s.slayStyle = '';
    ensureTextStyles(s);
    assert.equal(s.textStyleActive, '');
});

// A stand-in for the catalogue page: only the calls the parser makes.
function fakeCard({ name, tags, ru, en, images = [], direct }) {
    const text = (t) => (t === undefined ? null : { textContent: t, getAttribute: (a) => ({ 'data-ru': ru, 'data-en': en })[a] ?? null });
    return {
        getAttribute: (a) => (a === 'data-tags' ? tags : null),
        querySelector: (sel) => (sel === 'h2.card-title' ? text(name) : sel === 'p.card-desc' ? text(ru) : sel.includes('data-panel="direct"') ? text(direct) : null),
        querySelectorAll: () => images.map(src => ({ getAttribute: () => src })),
    };
}

test('S7: the catalogue page becomes plain cut strings', () => {
    const doc = { querySelectorAll: () => [
        fakeCard({ name: '  Caravaggio  (Tenebrism) ', tags: 'painting rp', ru: 'Караваджо', en: 'Caravaggio oil', images: ['images/a.jpg', 'https://elsewhere.example/b.jpg', 'javascript:alert(1)'], direct: '[Describe your scene here]. Render as an oil painting.' }),
        fakeCard({ name: 'No words', tags: 'anime', ru: 'x', en: 'x', direct: '   ' }),
        fakeCard({ name: 'Cel', tags: 'anime, unknown', ru: 'Целл', en: 'Cel shading', images: [], direct: 'anime screenshot' }),
        fakeCard({ name: 'Cel', tags: 'anime', ru: 'twin', en: 'twin', direct: 'second with the same name' }),
    ] };
    const list = parseProseCatalogue(doc, { lang: 'en' });
    assert.equal(list.length, 2);
    assert.deepEqual(list[0], { id: 'p1', name: 'Caravaggio (Tenebrism)', about: 'Caravaggio oil', kinds: ['painting'], images: [`${PROSE_CATALOGUE_URL}images/a.jpg`], value: 'Render as an oil painting.' });
    assert.deepEqual(list[1].kinds, ['anime']);
    assert.equal(parseProseCatalogue(doc, { lang: 'ru' })[0].about, 'Караваджо');
    assert.deepEqual(parseProseCatalogue(null), []);
    assert.deepEqual(proseKindsOf(list), ['painting', 'anime']);
    assert.deepEqual(filterProse(list, 'cel', '').map(s => s.name), ['Cel']);
    assert.deepEqual(filterProse(list, '', 'painting').map(s => s.name), ['Caravaggio (Tenebrism)']);
});

// ── S8: several files in one go ──

test('S8: one line for a batch of uploads', () => {
    assert.deepEqual(uploadSummary(3, []), { kind: 'success', text: 'Загружено: 3' });
    const part = uploadSummary(2, [{ name: 'a.png', why: 'too big' }, { name: 'b.png', why: '' }]);
    assert.equal(part.kind, 'warning');
    assert.ok(part.text.includes('2') && part.text.includes('a.png (too big)') && part.text.includes('b.png'));
    assert.equal(uploadSummary(0, [{ name: 'a.png', why: 'no' }]).kind, 'error');
});

// ── S9: retries ──

test('S9: retry fields stay inside their limits, and the folded card says what is set', () => {
    assert.equal(retryCount({}), 0);
    assert.equal(retryCount({ maxRetries: '3' }), 3);
    assert.equal(retryCount({ maxRetries: 99 }), 5);
    assert.equal(retryCount({ maxRetries: -2 }), 0);
    assert.equal(retryCount({ maxRetries: 'x' }), 0);
    assert.equal(retryDelaySeconds({}), 1);
    assert.equal(retryDelaySeconds({ retryDelay: 2500 }), 2.5);
    assert.equal(retryDelaySeconds({ retryDelay: 100 }), 0.5);
    assert.equal(retryDelaySeconds({ retryDelay: 900000 }), 30);
    assert.equal(fineSummary({ apiType: 'openai', maxRetries: 2 }, {}), 'повторов при сбое: 2');
});
