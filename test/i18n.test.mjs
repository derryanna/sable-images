// The English menu: every Russian line in the code has an English one, placeholders agree, and the helpers behave.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EN } from '../src/core/en.js';
import { tr, setLanguage, getLanguage, resolveLanguage, storedLanguage, storeLanguage, LANGUAGE_KEY } from '../src/core/i18n.js';
import { plural, fineSummary } from '../src/core/summaries.js';
import { slayWardrobeNoteOn, slayWearsSomething, SLAY_WARDROBE_KEY } from '../src/core/migrate.js';
import { CODE_FILES, literals } from '../dev/ru-strings.mjs';
import { allKeys } from '../dev/tr-keys.mjs';

// Russian text that is data, not menu: names the tavern falls back to, and seed names of older versions.
const NOT_MENU = new Set(['юзер', 'персонаж', 'чар', 'Эйден (домашний 4.5)', 'f1 Jotaro (фото-аниме, контраст)', 'f3 Kitchen (аниме-колор, реализм)', 'f4 Painterly (живопись)', 'Русский']);

const placeholders = (s) => [...s.matchAll(/\{(\d+)\}/g)].map(m => m[1]).sort().join(',');

test('every line given to tr() has an English text with the same placeholders', () => {
    const missing = [];
    for (const [key, file] of allKeys()) {
        if (!Object.hasOwn(EN, key)) { missing.push(`${file}: ${key}`); continue; }
        assert.equal(placeholders(EN[key]), placeholders(key), `placeholders differ for «${key}»`);
        assert.doesNotMatch(EN[key], /[А-Яа-яЁё]/, `Russian letters in the English text for «${key}»`);
    }
    assert.deepEqual(missing, []);
});

test('no Russian string in the code is left outside tr()', () => {
    const loose = [];
    for (const file of CODE_FILES()) {
        if (file.endsWith('core/en.js') || file.endsWith('core/i18n.js')) continue;
        const src = fs.readFileSync(file, 'utf8');
        for (const l of literals(src)) {
            const inner = l.raw.slice(1, -1);
            if (NOT_MENU.has(inner)) continue;
            if (/\btr\(\s*$/.test(src.slice(Math.max(0, l.start - 12), l.start))) continue;
            // A template that only carries a translated piece inside ${…} has no Russian of its own.
            if (l.quote === '`' && !/[А-Яа-яЁё]/.test(l.raw.replace(/\$\{[^}]*\}/g, ''))) continue;
            loose.push(`${file}:${l.line} ${l.raw}`);
        }
    }
    assert.deepEqual(loose, []);
});

test('the English table has no line the code stopped using', () => {
    const used = allKeys();
    assert.deepEqual(Object.keys(EN).filter(k => !used.has(k)), []);
});

test('tr: Russian by default, English when chosen, an unknown line stays as written', () => {
    assert.equal(getLanguage(), 'ru');
    assert.equal(tr('Удалить «{0}»?', 'Плащ'), 'Удалить «Плащ»?');
    setLanguage('en');
    try {
        assert.equal(tr('Удалить «{0}»?', 'Cloak'), 'Delete "Cloak"?');
        assert.equal(tr('Картинка {0} из {1} готова', 2, 3), 'Picture 2 of 3 is ready');
        assert.equal(tr('этой строки нет'), 'этой строки нет');
        assert.equal(plural(1, 'step', 'steps', 'steps'), 'step');
        assert.equal(plural(21, 'step', 'steps', 'steps'), 'steps', 'English does not follow the Russian rule for 21');
        assert.match(fineSummary({ novelaiModel: 'nai-diffusion-5-full' }, { steps: 21, scale: 5, sampler: 'k_euler', seed: -1 }), /^21 steps · CFG 5/);
    } finally { setLanguage('ru'); }
    assert.equal(plural(21, 'шаг', 'шага', 'шагов'), 'шаг');
});

test('resolveLanguage: an explicit choice wins, «auto» follows the tavern, then the browser', () => {
    const page = (tavern, browser) => ({ document: {}, localStorage: { getItem: (k) => (k === 'language' ? tavern : null) }, navigator: { language: browser } });
    assert.equal(resolveLanguage('en', page('ru-ru', 'ru')), 'en');
    assert.equal(resolveLanguage('ru', page('en', 'en-US')), 'ru');
    assert.equal(resolveLanguage('auto', page('ru-ru', 'en-US')), 'ru');
    assert.equal(resolveLanguage('auto', page(null, 'ru-RU')), 'ru');
    assert.equal(resolveLanguage('auto', page(null, 'de-DE')), 'en');
    assert.equal(resolveLanguage('auto', page('fr-fr', 'ru-RU')), 'en');
    assert.equal(resolveLanguage('auto', {}), 'ru', 'outside a page: the language of the code');
});

test('the stored choice survives, and nonsense reads as «auto»', () => {
    const mem = new Map();
    const win = { localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) } };
    assert.equal(storedLanguage(win), 'auto');
    storeLanguage('en', win);
    assert.equal(mem.get(LANGUAGE_KEY), 'en');
    assert.equal(storedLanguage(win), 'en');
    mem.set(LANGUAGE_KEY, 'klingon');
    assert.equal(storedLanguage(win), 'auto');
    assert.equal(storedLanguage({ get localStorage() { throw new Error('closed'); } }), 'auto');
});

test('an empty SLAY wardrobe does not silence this extension\'s outfit note', () => {
    const slots = (full) => ({ full, top: null, bottom: null, shoes: null, accessories: null, hair: null });
    const store = { [SLAY_WARDROBE_KEY]: { wardrobeEnabled: true, activeOutfits: { Mira: { mode: 'full', bot: slots('a1'), user: slots(null) }, Cedar: { mode: 'full', bot: slots(null), user: slots(null) } } } };
    assert.equal(slayWearsSomething(store, 'Mira'), true);
    assert.equal(slayWearsSomething(store, 'Cedar'), false);
    assert.equal(slayWearsSomething(store, 'Nobody'), false);
    assert.equal(slayWardrobeNoteOn(store, true, 'Mira'), true, 'SLAY wears something here: its note is the one');
    assert.equal(slayWardrobeNoteOn(store, true, 'Cedar'), false, 'nothing worn in SLAY: our note stays');
    assert.equal(slayWardrobeNoteOn(store, true, 'Nobody'), false);
    assert.equal(slayWardrobeNoteOn(store, false, 'Mira'), false, 'SLAY not loaded');
    assert.equal(slayWardrobeNoteOn({ [SLAY_WARDROBE_KEY]: { ...store[SLAY_WARDROBE_KEY], wardrobeEnabled: false } }, true, 'Mira'), false);
    assert.equal(slayWearsSomething({ [SLAY_WARDROBE_KEY]: { activeOutfits: { Old: { bot: 'a1', user: null } } } }, 'Old'), true, 'the older one-id form');
});
