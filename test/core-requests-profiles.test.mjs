import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/core/requests.js';
import * as P from '../src/core/profiles.js';
import { buildDescribeMessages, describeAnswerText, cleanDescription, describeLimits } from '../src/core/describe.js';
import { ensureSettings } from '../src/core/settings.js';

const refs = (n) => Array.from({ length: n }, (_, i) => ({ base64: `b${i}`, label: i === 0 ? 'char_face' : i === 1 ? 'char_outfit' : 'npc_matched', name: `N${i}` }));

test('endpoint and key cleaning', () => {
    assert.equal(R.normalizeApiEndpoint(' https://a.example/v1/ '), 'https://a.example');
    assert.equal(R.normalizeApiEndpoint('https://a.example/v1beta'), 'https://a.example');
    assert.equal(R.normalizeApiEndpoint(''), '');
    assert.equal(R.sanitizeApiKey(' ​sk-abc﻿ '), 'sk-abc');
    assert.deepEqual(R.buildAuthHeaders('sk-abc', { 'Content-Type': 'application/json' }), { Authorization: 'Bearer sk-abc', 'Content-Type': 'application/json' });
    assert.throws(() => R.buildAuthHeaders(''), /Ключ не задан/);
    assert.throws(() => R.buildAuthHeaders('ключ'), /недопустимые/);
});

test('style block: added in front, replaces an existing one', () => {
    assert.equal(R.injectStyleBlock('a scene', ''), 'a scene');
    assert.equal(R.injectStyleBlock('a scene', 'oil'), '[STYLE: oil]\n\na scene');
    assert.equal(R.injectStyleBlock('[style: old] a scene [STYLE: other]', 'oil'), '[STYLE: oil] a scene');
    assert.equal(R.injectStyleBlock('', 'oil'), '[STYLE: oil]');
});

test('ratio and size helpers', () => {
    assert.equal(R.resolveRatio({ aspectRatio: 'auto' }, '2:3'), '2:3');
    assert.equal(R.resolveRatio({ aspectRatio: '16:9' }, '2:3'), '16:9');
    assert.equal(R.resolveRatio({ aspectRatio: 'auto' }, null), '1:1');
    assert.equal(R.resolveRatio({ aspectRatio: 'auto' }, '7:13'), '1:1');
    assert.equal(R.mapRatioToImagesApiSize('2:3'), '1024x1536');
    assert.equal(R.mapRatioToImagesApiSize('16:9'), '1536x1024');
    assert.equal(R.mapRatioToImagesApiSize('1:1'), '1024x1024');
    assert.equal(R.isDirectImagesApiModel('openai/gpt-image-2'), true);
    assert.equal(R.isDirectImagesApiModel('nano-banana-pro'), false);
});

test('reference instructions name each picture', () => {
    assert.deepEqual(R.refInstructions(['char_face', 'user_outfit', 'npc_matched', 'context'], ['Rin', 'Mira', 'Ren', '']), [
        "Image 1 is Rin's FACE — preserve this face exactly.",
        "Image 2 shows Mira's OUTFIT — preserve this clothing exactly.",
        'Image 3 is Ren — preserve this appearance exactly.',
        'Image 4 is style/mood context.',
    ]);
});

test('OpenAI chat request: text first, then pictures; capped at 5', () => {
    const settings = { apiType: 'openai', endpoint: 'https://a.example/v1', model: 'some-image-model', aspectRatio: 'auto', imageSize: '2K' };
    const { url, body, refsSent } = R.buildOpenAIChatRequest({ settings, prompt: 'Rin smiles', style: 'oil', refs: refs(8), blockRatio: '2:3' });
    assert.equal(url, 'https://a.example/v1/chat/completions');
    assert.equal(refsSent, 5);
    assert.equal(body.model, 'some-image-model');
    assert.deepEqual(body.modalities, ['image', 'text']);
    const content = body.messages[0].content;
    assert.equal(content.length, 6);
    assert.match(content[0].text, /^Image 1 is N0's FACE/);
    assert.match(content[0].text, /\[STYLE: oil\]\n\nRin smiles\n\n\[aspect_ratio: 2:3\] \[image_size: 2K\]$/);
    assert.equal(content[1].image_url.url, 'data:image/jpeg;base64,b0');
});

test('nano banana through an OpenAI-compatible address takes 14 references', () => {
    const settings = { apiType: 'openai', endpoint: 'https://a.example', model: 'nano-banana-pro' };
    assert.equal(R.buildOpenAIChatRequest({ settings, prompt: 'p', refs: refs(20) }).refsSent, 14);
});

test('Gemini request: pictures first, then text; capped at 14', () => {
    const settings = { apiType: 'gemini', endpoint: 'https://g.example/v1beta', model: 'image-model', aspectRatio: '3:2', imageSize: '1K' };
    const { url, body, refsSent } = R.buildGeminiRequest({ settings, prompt: 'p', refs: refs(20), imageSize: '4K' });
    assert.equal(url, 'https://g.example/v1beta/models/image-model:generateContent');
    assert.equal(refsSent, 14);
    const parts = body.contents[0].parts;
    assert.equal(parts.length, 15);
    assert.equal(parts[0].inlineData.data, 'b0');
    assert.match(parts[14].text, /Generate the scene below/);
    assert.deepEqual(body.generationConfig.imageConfig, { aspectRatio: '3:2', imageSize: '4K' });
});

test('gpt-image: generations without references, edits with them', () => {
    const settings = { apiType: 'openai', endpoint: 'https://a.example', model: 'gpt-image-2', aspectRatio: '2:3' };
    const plain = R.buildOpenAIImagesRequest({ settings, prompt: 'p' });
    assert.equal(plain.url, 'https://a.example/v1/images/generations');
    assert.deepEqual(plain.json, { model: 'gpt-image-2', prompt: 'p', size: '1024x1536', n: 1 });
    const edit = R.buildOpenAIImagesRequest({ settings, prompt: 'p', refs: refs(2) });
    assert.equal(edit.url, 'https://a.example/v1/images/edits');
    assert.deepEqual(edit.form.images, ['b0', 'b1']);
    assert.match(edit.form.fields.prompt, /^Image 1 is N0's FACE/);
});

test('gpt-image: up to 16 references go into the edit request, dall-e gets none', () => {
    const settings = { apiType: 'openai', endpoint: 'https://a.example', model: 'openai/gpt-image-2.5-flare' };
    const edit = R.buildOpenAIImagesRequest({ settings, prompt: 'p', refs: refs(20) });
    assert.equal(edit.refsSent, 16);
    assert.equal(edit.form.images.length, 16);
    assert.equal(edit.form.mimes.length, 16);
    assert.match(edit.form.fields.prompt, /Image 16 is /);
    assert.doesNotMatch(edit.form.fields.prompt, /Image 17 is /);
    const dalle = R.buildOpenAIImagesRequest({ settings: { ...settings, model: 'dall-e-3' }, prompt: 'p', refs: refs(20) });
    assert.equal(dalle.refsSent, 0);
});

test('image extraction: the shapes proxies answer with', () => {
    const x = R.extractImageFromChatResponse;
    assert.equal(x({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,AA' } }] } }] }), 'data:image/png;base64,AA');
    assert.equal(x({ choices: [{ message: { content: [{ type: 'image_url', image_url: { url: 'https://c.example/a.png' } }] } }] }), 'https://c.example/a.png');
    assert.equal(x({ choices: [{ message: { content: 'here ![x](https://c.example/b.png)' } }] }), 'https://c.example/b.png');
    assert.equal(x({ choices: [{ message: { content: 'data:image/jpeg;base64,QUJD rest' } }] }), 'data:image/jpeg;base64,QUJD');
    assert.equal(x({ data: [{ b64_json: 'ZZ' }] }), 'data:image/png;base64,ZZ');
    assert.equal(x({ data: [{ url: 'https://c.example/c.png' }] }), 'https://c.example/c.png');
    assert.equal(x({ choices: [{ message: { content: 'no picture' } }] }), null);
    assert.equal(R.extractGeminiImage({ candidates: [{ content: { parts: [{ text: 't' }, { inlineData: { mimeType: 'image/png', data: 'GG' } }] } }] }), 'data:image/png;base64,GG');
    assert.equal(R.extractGeminiImage({ candidates: [] }), null);
});

test('data URL parsing', () => {
    assert.deepEqual(R.parseImageDataUrl('data:image/jpeg;base64,AAAA'), { mimeType: 'image/jpeg', subtype: 'jpeg', normalizedFormat: 'jpg', base64Data: 'AAAA' });
    assert.equal(R.parseImageDataUrl('data:image/avif;base64,AAAA').normalizedFormat, 'avif');
    assert.equal(R.UPLOAD_ALLOWED.has('avif'), false);
    assert.throws(() => R.parseImageDataUrl('https://x'), /не похож/);
    assert.throws(() => R.parseImageDataUrl('data:text/html;base64,AAAA'), /не картинка/);
});

test('retryable errors and model sorting', () => {
    assert.equal(R.isRetryableError(new Error('API Error (429): slow down')), true);
    assert.equal(R.isRetryableError(new Error('Failed to fetch')), true);
    assert.equal(R.isRetryableError(new Error('Request timed out after 5 minutes')), true);
    assert.equal(R.isRetryableError(new Error('API Error (400): bad prompt')), false);
    assert.deepEqual(R.sortModelIds(['z-chat', 'flux-2', 'a-chat', 'gpt-image-2', 'veo-video-image', 'flux-2']), ['flux-2', 'gpt-image-2', 'a-chat', 'veo-video-image', 'z-chat']);
});

// ── saved connections ──

test('the profile list starts empty and saving the current one is the only way in', () => {
    const s = ensureSettings({});
    assert.deepEqual(P.listProfiles(s), []);
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'k1', model: 'img-1' });
    assert.equal(P.defaultProfileName(s), 'img-1');
    assert.equal(P.saveProfile(s, '  '), null);
    P.saveProfile(s, 'First');
    assert.deepEqual(P.listProfiles(s).map(p => p.name), ['First']);
    assert.equal(P.findProfile(s, 'First').apiKey, 'k1');
});

test('saving under the same name replaces; applying copies the snapshot back', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'novelai', novelaiVia: 'proxy', endpoint: 'https://p.example', apiKey: 'k', novelaiSteps: 23, naiActiveStyle: { v5: 's1' } });
    assert.equal(P.defaultProfileName(s), 'NovelAI прокси');
    P.saveProfile(s, 'A');
    s.novelaiSteps = 40; s.naiActiveStyle.v5 = 'changed'; s.apiType = 'gemini'; s.endpoint = 'https://other.example';
    P.saveProfile(s, 'B');
    assert.equal(P.applyProfile(s, 'A'), true);
    assert.equal(s.apiType, 'novelai');
    assert.equal(s.endpoint, 'https://p.example');
    assert.equal(s.novelaiSteps, 23);
    assert.deepEqual(s.naiActiveStyle, { v5: 's1' }, 'a snapshot, not a live link');
    s.novelaiSteps = 11;
    P.saveProfile(s, 'A');
    assert.equal(P.listProfiles(s).length, 2);
    assert.equal(P.findProfile(s, 'A').novelaiSteps, 11);
    assert.equal(P.applyProfile(s, 'missing'), false);
});

test('deleting a saved connection', () => {
    const s = ensureSettings({});
    Object.assign(s, { apiType: 'openai', endpoint: 'https://a.example', apiKey: 'k', model: 'm' });
    P.saveProfile(s, 'Cheap');
    assert.equal(P.deleteProfile(s, 'Cheap'), true);
    assert.equal(P.listProfiles(s).length, 0);
    assert.equal(P.deleteProfile(s, 'Cheap'), false);
});

test('plain-request connection: a saved one, or the one that draws', () => {
    const s = ensureSettings({});
    assert.equal(P.textConnection(s, ''), null, 'NovelAI through the account has no address of its own');
    Object.assign(s, { apiType: 'gemini', endpoint: 'https://g.example', apiKey: 'gk', model: 'm' });
    assert.deepEqual(P.textConnection(s, ''), { endpoint: 'https://g.example', apiKey: 'gk', format: 'gemini' });
    P.saveProfile(s, 'G');
    Object.assign(s, { apiType: 'novelai', novelaiVia: 'naistera', endpoint: '', apiKey: 'token' });
    assert.equal(P.textConnection(s, ''), null);
    assert.equal(P.textConnection(s, 'G').format, 'gemini');
    assert.equal(P.textConnection(s, 'missing'), null);
    Object.assign(s, { apiType: 'novelai', novelaiVia: 'proxy', endpoint: 'https://p.example', apiKey: 'pk' });
    assert.equal(P.textConnection(s, '').format, 'openai');
});

// ── outfit descriptions ──

test('describe messages for a tavern connection profile', () => {
    const o = buildDescribeMessages({ base64: 'IMG', category: 'full' });
    assert.equal(o.maxTokens, 300);
    assert.equal(o.messages[0].role, 'system');
    assert.equal(o.messages[1].content[0].image_url.url, 'data:image/png;base64,IMG');
    const hair = buildDescribeMessages({ base64: 'IMG', category: 'hair' });
    assert.equal(hair.maxTokens, 80);
    assert.match(hair.messages[0].content, /hairstyle/);
    assert.deepEqual(describeLimits('top', 'simple'), { key: 'simple', maxLen: 400, maxTokens: 300 });
});

test('describe answer reading and cleaning', () => {
    assert.equal(describeAnswerText({ choices: [{ message: { content: ' A coat. ' } }] }), 'A coat.');
    assert.equal(describeAnswerText({ content: 'A dress.' }), 'A dress.');
    assert.equal(describeAnswerText(' A hat. '), 'A hat.');
    assert.equal(describeAnswerText({ content: [{ text: 'A' }, { text: 'scarf.' }] }), 'A scarf.');
    assert.equal(describeAnswerText({}), '');
    assert.equal(cleanDescription('"A fitted grey wool vest over a white shirt."'), 'A fitted grey wool vest over a white shirt.');
    assert.equal(cleanDescription('Okay, let me look.\n\nA fitted grey wool vest over a white shirt.'), 'A fitted grey wool vest over a white shirt.');
    assert.equal(cleanDescription('short'), '');
    const long = 'A long coat with many details. '.repeat(40);
    const cut = cleanDescription(long);
    assert.ok(cut.length <= 600 && cut.endsWith('.'));
});
