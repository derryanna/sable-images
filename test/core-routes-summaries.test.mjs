import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleRows, naiVia, maxGenerationRefs, connectionProblem, isNai45, naiTakesRefs, NAI_MODELS } from '../src/core/routes.js';
import { connectionSummary, pictureSummary, fineSummary, wardrobeSummary, charactersSummary, plural } from '../src/core/summaries.js';
import { normalizeNaiParams, NAI_SIZE_PRESETS } from '../nai-library.js';

const nai = (over = {}) => ({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: 'nai-diffusion-5-full', novelaiAllowAnlas: false, ...over });

test('naiVia falls back to the account', () => {
    assert.equal(naiVia({}), 'account');
    assert.equal(naiVia({ novelaiVia: 'proxy' }), 'proxy');
    assert.equal(naiVia({ novelaiVia: 'naistera' }), 'naistera');
    assert.equal(naiVia({ novelaiVia: 'junk' }), 'account');
});

test('address and key appear only when the route needs them', () => {
    let r = visibleRows(nai());
    assert.equal(r.address, false); assert.equal(r.key, false); assert.equal(r.tokenHint, true); assert.equal(r.connModel, false);
    r = visibleRows(nai({ novelaiVia: 'proxy' }));
    assert.equal(r.address, true); assert.equal(r.key, true); assert.equal(r.tokenHint, false);
    r = visibleRows(nai({ novelaiVia: 'naistera' }));
    assert.equal(r.address, false); assert.equal(r.key, true);
    r = visibleRows({ apiType: 'openai' });
    assert.equal(r.address, true); assert.equal(r.key, true); assert.equal(r.connModel, true); assert.equal(r.tokenHint, false);
});

test('vibes are drawn only on V4.5 through the own account', () => {
    assert.equal(visibleRows(nai()).vibes, false);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-full' })).vibes, true);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-curated' })).vibes, true);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-full', novelaiVia: 'proxy' })).vibes, false);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-full', novelaiVia: 'naistera' })).vibes, false);
    assert.equal(visibleRows({ apiType: 'gemini' }).vibes, false);
});

test('references are drawn only where they work', () => {
    assert.equal(visibleRows(nai()).refs, true, 'the row stays with paid pictures off');
    assert.equal(visibleRows(nai()).refsPaused, true, 'and reads as paused');
    assert.equal(visibleRows(nai({ novelaiAllowAnlas: true })).refs, true);
    assert.equal(visibleRows(nai({ novelaiAllowAnlas: true })).refsPaused, false);
    assert.equal(visibleRows(nai({ novelaiAllowAnlas: true, novelaiModel: 'nai-diffusion-5-curated' })).refs, true);
    assert.equal(visibleRows(nai({ novelaiAllowAnlas: true, novelaiModel: 'nai-diffusion-5-full-medium' })).refs, false);
    assert.equal(visibleRows(nai({ novelaiAllowAnlas: true, novelaiModel: 'nai-diffusion-4-5-full' })).refs, false);
    assert.equal(visibleRows(nai({ novelaiVia: 'proxy' })).refs, true, 'a proxy may carry portraits on V5');
    assert.equal(visibleRows(nai({ novelaiVia: 'proxy' })).refsProxy, true);
    assert.equal(visibleRows(nai({ novelaiVia: 'proxy' })).refsPaused, false, 'no paid pause there');
    assert.equal(visibleRows(nai({ novelaiVia: 'proxy', novelaiModel: 'nai-diffusion-4-5-full' })).refs, false);
    assert.equal(visibleRows(nai({ novelaiVia: 'naistera' })).refs, false);
    assert.equal(visibleRows({ apiType: 'openai', novelaiAllowAnlas: true }).refs, false);
});

test('the Anlas switch belongs to the own account only', () => {
    assert.equal(visibleRows(nai()).anlas, true);
    assert.equal(visibleRows(nai({ novelaiVia: 'proxy' })).anlas, false);
    assert.equal(visibleRows({ apiType: 'openai' }).anlas, false);
});

test('negative disappears only for Medium Effort through Naistera', () => {
    assert.equal(visibleRows(nai()).negative, true);
    assert.equal(visibleRows(nai({ novelaiVia: 'naistera' })).negative, true);
    assert.equal(visibleRows(nai({ novelaiVia: 'naistera', novelaiModel: 'nai-diffusion-5-full-medium' })).negative, false);
    assert.equal(visibleRows({ apiType: 'openai' }).negative, false);
});

test('route buttons, NovelAI model and fine settings exist only for NovelAI', () => {
    const a = visibleRows(nai()), o = visibleRows({ apiType: 'openai' });
    assert.equal(a.route && a.naiModel && a.fine && a.naiSize, true);
    assert.equal(o.route || o.naiModel || o.fine || o.naiSize, false);
    assert.equal(o.ratio, true); assert.equal(a.ratio, false);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-5-full-medium' })).fineLocked, true);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-full' })).schedule, true);
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-5-full' })).schedule, true, 'V5 on the account route takes a schedule');
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-5-full', novelaiVia: 'proxy' })).schedule, false, 'a proxy keeps its own on V5');
    assert.equal(visibleRows(nai({ novelaiModel: 'nai-diffusion-4-5-full', novelaiVia: 'proxy' })).schedule, true);
    assert.equal(visibleRows(nai({ novelaiVia: 'naistera' })).seed, false);
});

test('model helpers', () => {
    assert.equal(isNai45('nai-diffusion-4-5-full'), true);
    assert.equal(isNai45('nai-diffusion-5-full'), false);
    assert.equal(naiTakesRefs('nai-diffusion-5-curated'), true);
    assert.equal(naiTakesRefs('nai-diffusion-5-full-medium'), false);
    assert.ok(NAI_MODELS.some(m => m.id === 'nai-diffusion-4-5-full'));
});

test('maxGenerationRefs: 14 for Gemini / nano banana, 16 for GPT Image, 5 elsewhere', () => {
    assert.equal(maxGenerationRefs('gemini', 'anything'), 14);
    assert.equal(maxGenerationRefs('openai', 'nano-banana-pro'), 14);
    assert.equal(maxGenerationRefs('openai', 'Nano Banana 2'), 14);
    assert.equal(maxGenerationRefs('openai', 'gemini-3.1-flash-image'), 14);
    assert.equal(maxGenerationRefs('openai', 'gpt-image-2'), 16);
    assert.equal(maxGenerationRefs('openai', 'openai/GPT-Image-2.5-flare'), 16);
    assert.equal(maxGenerationRefs('openai', 'dall-e-3'), 5);
    assert.equal(maxGenerationRefs('openai', 'flux-pro'), 5);
    assert.equal(maxGenerationRefs('naistera', 'gpt-image-2'), 5);
    assert.equal(maxGenerationRefs('naistera', 'nano banana'), 5);
    assert.equal(maxGenerationRefs('openai', ''), 5);
});

test('connectionProblem names the first missing thing', () => {
    assert.equal(connectionProblem(nai()), '');
    assert.match(connectionProblem(nai({ novelaiVia: 'proxy' })), /адрес/);
    assert.match(connectionProblem(nai({ novelaiVia: 'proxy', endpoint: 'https://x.example' })), /ключ/);
    assert.equal(connectionProblem(nai({ novelaiVia: 'naistera', apiKey: 't' })), '');
    assert.match(connectionProblem({ apiType: 'openai', endpoint: 'https://x.example', apiKey: 'k' }), /модель/);
    assert.equal(connectionProblem({ apiType: 'gemini', endpoint: 'https://x.example', apiKey: 'k', model: 'm' }), '');
    assert.match(connectionProblem({ apiType: 'naistera' }), /не перенесён/);
});

test('summaries', () => {
    assert.equal(connectionSummary(nai()), 'NovelAI · мой аккаунт');
    assert.equal(connectionSummary(nai({ novelaiVia: 'proxy' })), 'NovelAI · прокси');
    assert.equal(connectionSummary({ apiType: 'gemini', model: 'some-model' }), 'Gemini · some-model');
    assert.equal(connectionSummary({ apiType: 'openai', model: '' }), 'OpenAI-совместимый · модель не выбрана');
    assert.equal(pictureSummary(nai({ novelaiAspectRatio: 'auto' }), NAI_SIZE_PRESETS), 'V5 Full · из промпта');
    assert.equal(pictureSummary(nai({ novelaiAspectRatio: '1024x1536' }), NAI_SIZE_PRESETS), 'V5 Full · 1024 × 1536');
    assert.equal(pictureSummary(nai({ novelaiAspectRatio: 'custom', novelaiWidth: 640, novelaiHeight: 960 }), NAI_SIZE_PRESETS), 'V5 Full · 640 × 960');
    assert.equal(pictureSummary({ apiType: 'openai', aspectRatio: '2:3' }), '2:3');
    assert.equal(pictureSummary({ apiType: 'openai', aspectRatio: 'auto' }), 'из промпта');
});

test('fine settings summary uses the reused normalizer', () => {
    const s = nai({ novelaiSteps: 32, novelaiCfgScale: 5, novelaiSampler: 'k_euler_ancestral', novelaiSeed: -1 });
    assert.equal(fineSummary(s, normalizeNaiParams(s)), '32 шага · CFG 5 · Euler A · сид случайный');
    const m = nai({ novelaiModel: 'nai-diffusion-5-full-medium', novelaiSteps: 32 });
    assert.equal(fineSummary(m, normalizeNaiParams(m)), '14 шагов, закреплено моделью');
    const seeded = nai({ novelaiSteps: 21, novelaiSeed: 42 });
    assert.match(fineSummary(seeded, normalizeNaiParams(seeded)), /^21 шаг · .* · сид 42$/);
});

test('wardrobe and character summaries', () => {
    assert.equal(wardrobeSummary({}), 'описания: профиль не выбран');
    assert.equal(wardrobeSummary({}, 'Cheap vision'), 'описания: Cheap vision');
    assert.equal(wardrobeSummary({ wardrobeEnabled: false }), 'выключен');
    assert.equal(charactersSummary(['Rin', 'Mira']), 'Rin, Mira');
    assert.equal(charactersSummary([]), 'никого');
    assert.equal(plural(1, 'a', 'b', 'c'), 'a');
    assert.equal(plural(3, 'a', 'b', 'c'), 'b');
    assert.equal(plural(11, 'a', 'b', 'c'), 'c');
});
