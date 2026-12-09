// Release 8: the little helper. The pure part: when the guide shows, what each step says, the one-tap choices, the «?» lines, the face.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HELPER_STEPS, helperShown, helperState, stepTitle, stepMood, drawsLine, profileShortcuts, describerLine, whereLines, windowHelp } from '../src/core/helper.js';
import { nextStep } from '../src/core/check.js';
import { ensureSettings, DEFAULTS } from '../src/core/settings.js';
import { CAT_MOODS, catMarkup } from '../src/ui/cat.js';
import { setLanguage } from '../src/core/i18n.js';

const account = (extra = {}) => ({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: 'nai-diffusion-5-full', ...extra });

test('the guide shows on a fresh install and goes quiet by itself after the first picture', () => {
    const fresh = ensureSettings({});
    assert.equal(fresh.helper, '');
    assert.equal(helperShown(fresh), true);
    assert.equal(helperShown({ ...fresh, drewOnce: true }), false);
});

test('«Больше не показывать» hides it before any picture; «Показать помощника снова» brings it back after one', () => {
    assert.equal(helperShown({ helper: 'off', drewOnce: false }), false);
    assert.equal(helperShown({ helper: 'on', drewOnce: true }), true, 'asked for again: it stays until the person closes it');
    assert.equal(helperShown({ helper: 'off', drewOnce: true }), false);
});

test('a stored value that is not one of the three reads as «by itself», and an upgrade adds the key without touching others', () => {
    assert.equal(helperState({ helper: 'yes' }), '');
    assert.equal(helperState({ helper: true }), '');
    assert.equal(helperState({}), '');
    const store = { sable_images: { drewOnce: true, apiType: 'openai', wardrobe: { describeProfileId: 'p9' } } };
    const s = ensureSettings(store);
    assert.equal(s.helper, '');
    assert.equal(helperShown(s), false, 'someone who already draws pictures is not walked through again after the update');
    assert.equal(s.apiType, 'openai');
    assert.equal(s.wardrobe.describeProfileId, 'p9');
    assert.equal(DEFAULTS.helper, '');
});

test('five steps, each with a title and a face that exists', () => {
    assert.equal(HELPER_STEPS, 5);
    for (let i = 0; i < HELPER_STEPS; i++) {
        assert.ok(stepTitle(i).length > 3, `step ${i + 1} has a title`);
        assert.ok(CAT_MOODS.includes(stepMood(i)));
    }
    assert.equal(stepTitle(HELPER_STEPS), '');
});

test('step 1 says what is chosen and what is really known about it', () => {
    const todo = drawsLine(account());
    assert.match(todo.chosen, /NovelAI/);
    assert.equal(todo.tone, 'todo');
    assert.match(todo.status, /Проверить/);
    const missing = drawsLine(account(), { code: 'missing', text: 'В таверне нет токена NovelAI.' });
    assert.equal(missing.tone, 'warn');
    assert.equal(missing.status, 'В таверне нет токена NovelAI.');
    const ok = drawsLine(account(), { code: 'ok', text: 'Токен NovelAI принят. План: Opus, Anlas: 10.' });
    assert.equal(ok.tone, 'ready');
    assert.match(ok.status, /План: Opus/, 'the verdict of the check itself, not a general «ready»');
    const other = drawsLine({ apiType: 'openai' });
    assert.equal(other.tone, 'warn');
    assert.match(other.status, /адрес/i, 'another service: the field that is still empty');
});

test('step 1 still speaks after a picture was drawn (the guide can be asked for again)', () => {
    const s = account({ drewOnce: true, helper: 'on' });
    assert.equal(nextStep(s, { drew: true }), null, 'the line under «Проверить» is gone for good');
    assert.match(drawsLine(s).status, /Проверить/);
});

test('step 3: the one-tap choices are offered only for a profile that exists and is Chat Completion', () => {
    const profiles = [{ id: 'a', name: 'Main', cc: true }, { id: 'b', name: 'Helper', cc: true }, { id: 'c', name: 'Text only', cc: false }];
    const both = profileShortcuts({ profiles, selectedId: 'a', trackersId: 'b' });
    assert.deepEqual(both.map(c => [c.kind, c.id]), [['chat', 'a'], ['trackers', 'b']]);
    assert.match(both[0].label, /Main$/);
    assert.match(both[1].label, /Sable Trackers · Helper$/);
    assert.deepEqual(profileShortcuts({ profiles, selectedId: 'c', trackersId: 'gone' }), [], 'a text-completion profile and a deleted one are not offered');
    assert.deepEqual(profileShortcuts({ profiles, selectedId: '', trackersId: '' }), [], 'no Sable Trackers, nothing selected: only the list is left');
    assert.deepEqual(profileShortcuts({ profiles: [], selectedId: 'a', trackersId: 'a' }), []);
    assert.equal(profileShortcuts({ profiles, selectedId: 'a', trackersId: 'a' }).length, 2, 'the same profile in both places is still two honest statements');
    assert.deepEqual(profileShortcuts(), []);
});

test('step 3: the line under the choices names the chosen profile, says it can be skipped, or that the tavern has none', () => {
    const profiles = [{ id: 'a', name: 'Main', cc: true }];
    assert.deepEqual(describerLine(profiles, 'a'), { ok: true, text: '✓ Main' });
    assert.equal(describerLine(profiles, '').ok, false);
    assert.match(describerLine(profiles, '').text, /пропустить/);
    assert.match(describerLine(profiles, 'deleted').text, /пропустить/, 'a profile that is gone is not shown as chosen');
    assert.match(describerLine([], '').text, /нет профилей/);
});

test('step 4 has five places, each with an icon', () => {
    const lines = whereLines();
    assert.equal(lines.length, 5);
    for (const l of lines) { assert.match(l.icon, /^fa-[a-z-]+$/); assert.ok(l.text); }
});

test('«?»: every window that has one gets three or four lines, an unknown window none', () => {
    for (const id of ['wardrobe', 'portraits', 'styles', 'negatives', 'textstyles', 'draw']) {
        const lines = windowHelp(id);
        assert.ok(lines.length >= 3 && lines.length <= 4, `${id}: ${lines.length} lines`);
        for (const line of lines) assert.ok(line.length <= 110, `${id}: a line fits a phone: «${line}»`);
    }
    assert.deepEqual(windowHelp('crop'), []);
});

test('the helper speaks English when the menu does', () => {
    setLanguage('en');
    try {
        assert.equal(stepTitle(3), 'Where is what');
        assert.match(profileShortcuts({ profiles: [{ id: 'a', name: 'Main', cc: true }], selectedId: 'a' })[0].label, /^Same as the chat uses now · Main$/);
        for (const line of [...windowHelp('wardrobe'), ...whereLines().map(l => l.text), describerLine([{ id: 'a', name: 'Main', cc: true }], '').text]) assert.doesNotMatch(line, /[А-Яа-яЁё]/);
    } finally { setLanguage('ru'); }
});

test('the face: three moods, plain drawings with no script, no link and nothing loaded from outside', () => {
    assert.deepEqual([...CAT_MOODS].sort(), ['hello', 'oops', 'think']);
    for (const mood of CAT_MOODS) {
        const svg = catMarkup(mood);
        assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">.*<\/svg>$/);
        assert.doesNotMatch(svg, /<script|<foreignObject|<image|<use|href|url\(|\son[a-z]+=|style=/i);
        assert.match(svg, /#090b13/, 'a black cat');
        assert.match(svg, /#(56dc85|4ed481|5fe08a)/, 'with green eyes');
    }
    assert.equal(catMarkup('nope'), catMarkup('hello'));
});

test('the helper asks no model and writes nothing into the chat: its files hold no request and no chat call', () => {
    for (const file of ['src/core/helper.js', 'src/ui/helper.js', 'src/ui/cat.js']) {
        const src = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
        assert.doesNotMatch(src, /\bfetch\(|sendRequest|generateRaw|generateQuietPrompt|setExtensionPrompt|sendMessage|\.chat\b/, file);
    }
});
