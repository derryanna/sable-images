import test from 'node:test';
import assert from 'node:assert/strict';
import { naiNativeRequest, naiNativeImage, NAI_NATIVE_PATH } from '../src/core/nai-native.js';
import { buildNaiPluginBody, NAI_MODEL_V5 } from '../nai-comics.js';

const PNG = 'data:image/png;base64,' + 'A'.repeat(200);
const instr = { base: '2girls, cafe', characters: [{ name: 'Mira', prompt: 'girl, red hair', uc: '' }, { name: 'Lena', prompt: 'girl, black hair', uc: '' }] };
const body = (model = NAI_MODEL_V5) => buildNaiPluginBody(instr, { styleTags: 'ink', negative: 'lowres', model, width: 832, height: 1216, steps: 28, scale: 6, seed: 5 });

test('a proxy request with portraits is NovelAI\'s own format with the references in it', () => {
    const r = naiNativeRequest(body(), [{ image: PNG, type: 'character', strength: 1.2, name: 'Mira' }, { image: PNG, type: 'costume', strength: 1, name: 'Mira: clothes' }]);
    assert.equal(NAI_NATIVE_PATH, '/ai/generate-image');
    assert.equal(r.action, 'generate');
    assert.equal(r.model, NAI_MODEL_V5, 'the bare model id');
    const p = r.parameters;
    assert.equal(p.width, 832); assert.equal(p.height, 1216); assert.equal(p.seed, 5); assert.equal(p.scale, 6);
    assert.equal(p.v4_prompt.caption.char_captions.length, 2, 'each person keeps an own part');
    assert.equal(p.director_reference_images.length, 2);
    assert.ok(!p.director_reference_images[0].startsWith('data:'), 'raw base64, no data URL prefix');
    assert.deepEqual(p.director_reference_descriptions.map(d => d.caption.base_caption), ['character', 'costume']);
    assert.deepEqual(p.director_reference_strength_values, [1.2, 1]);
    for (const k of ['director_reference_information_extracted', 'director_reference_secondary_strength_values']) assert.equal(p[k].length, 2, 'all five lists have one length');
});

test('nothing to send, or a model without references: the caller keeps to the text address', () => {
    assert.equal(naiNativeRequest(body(), []), null);
    assert.equal(naiNativeRequest(body(), [{ name: 'only a server name', type: 'character' }]), null);
    assert.equal(naiNativeRequest(body('nai-diffusion-4-5-full'), [{ image: PNG, type: 'character' }]), null);
});

test('at most eight references go', () => {
    const r = naiNativeRequest(body(), Array.from({ length: 11 }, () => ({ image: PNG, type: 'character' })));
    assert.equal(r.parameters.director_reference_images.length, 8);
});

test('the picture is read from a JSON answer', () => {
    const b64 = 'B'.repeat(300);
    assert.equal(naiNativeImage({ images: [{ image: b64, index: 0 }] }), `data:image/png;base64,${b64}`);
    assert.equal(naiNativeImage({ images: [] }), '');
    assert.equal(naiNativeImage(null), '');
    assert.equal(naiNativeImage({ data: [{ b64_json: b64 }] }), '');
});
