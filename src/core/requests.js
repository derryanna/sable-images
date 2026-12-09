// Request bodies and response parsing for OpenAI-compatible and Gemini image routes. Pure.

import { maxGenerationRefs, originOf } from './routes.js';
import { tr } from './i18n.js';
import { nameIsInPrompt } from './names.js';

export const VALID_ASPECT_RATIOS = Object.freeze(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
export const VALID_IMAGE_SIZES = Object.freeze(['1K', '2K', '4K']);

export function normalizeApiEndpoint(raw) {
    if (!raw) return '';
    let s = String(raw).trim();
    // A bare host is read as https, the same way the key binding reads it: a relative address would send the
    // request, and the key with it, to the tavern itself.
    if (s && !/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s.replace(/^\/+/, '')}`;
    // An address without a server name («https://») is no address: what is left of it would be read as a path
    // on the tavern itself, and the key would go there.
    if (!originOf(s)) return '';
    return s.replace(/\/+$/, '').replace(/\/v1(beta)?$/i, '').replace(/\/+$/, '');
}

/** Clipboard riders (zero-width spaces, nbsp) make fetch throw before the request leaves. */
export function sanitizeApiKey(raw) {
    return String(raw || '').replace(/[​-‍﻿ ]/g, '').trim();
}

export function buildAuthHeaders(apiKey, extra = {}) {
    const key = sanitizeApiKey(apiKey);
    if (!key) throw new Error(tr('Ключ не задан'));
    if (!/^[\x20-\x7E]+$/.test(key)) throw new Error(tr('В ключе есть недопустимые символы (кириллица или невидимый юникод из буфера). Очистите поле и вставьте ключ заново.'));
    return { Authorization: `Bearer ${key}`, ...extra };
}

const STYLE_BLOCK_RE = /\[\s*style\s*:\s*[^\]]*\]/gi;

/** Put `[STYLE: …]` in front of the prompt, replacing a style block the prompt already carries. */
export function injectStyleBlock(prompt, styleValue) {
    const p = String(prompt || '').trim();
    const s = String(styleValue || '').trim();
    if (!s) return p;
    const block = `[STYLE: ${s}]`;
    if (!p) return block;
    if (new RegExp(STYLE_BLOCK_RE.source, 'i').test(p)) {
        let first = true;
        return p.replace(STYLE_BLOCK_RE, () => { if (first) { first = false; return block; } return ''; }).trim();
    }
    return `${block}\n\n${p}`;
}

/** Models that live behind /v1/images/* rather than chat completions. */
export function isDirectImagesApiModel(model) {
    return /(^|\/)(gpt-image|dall-e)/i.test(model || '');
}

const isDallE = (model) => /(^|\/)dall-e/i.test(model || '');
const isDallE2 = (model) => /(^|\/)dall-e-2/i.test(model || '');

/** Size for the images API. gpt-image: 1536 sides; dall-e-3: 1792 sides; dall-e-2: square only. */
export function mapRatioToImagesApiSize(aspectRatio, model = '') {
    const m = String(aspectRatio || '1:1').match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
    if (isDallE2(model)) return '1024x1024';
    if (!m) return isDallE(model) ? '1024x1024' : 'auto';
    const w = parseFloat(m[1]), h = parseFloat(m[2]);
    if (isDallE(model)) return w > h ? '1792x1024' : h > w ? '1024x1792' : '1024x1024';
    return w > h ? '1536x1024' : h > w ? '1024x1536' : '1024x1024';
}

/** Reference pictures (the /images/edits request) are for gpt-image only; dall-e draws from the text. */
export function imagesApiTakesRefs(model) {
    return isDirectImagesApiModel(model) && !isDallE(model);
}

/** MIME type of bare base64 picture bytes, read from the first bytes; JPEG when unknown. */
export function base64ImageMime(b64) {
    const s = String(b64 || '');
    if (s.startsWith('iVBORw0KGgo')) return 'image/png';
    if (s.startsWith('/9j/')) return 'image/jpeg';
    if (s.startsWith('UklGR')) return 'image/webp';
    if (s.startsWith('R0lGOD')) return 'image/gif';
    return 'image/jpeg';
}
const refMime = (r) => r?.mime || base64ImageMime(r?.base64);

/**
 * A legacy `[IMG:GEN:…]` instruction with the outfit text in front of its prompt (the `<img …>` form is left alone):
 * NovelAI parses the instruction, not the enriched prompt. Returns a copy; the stored instruction is untouched.
 */
export function withOutfitPrefix(instruction, prefix) {
    if (!prefix || !instruction || typeof instruction !== 'object') return instruction;
    const out = { ...instruction };
    const structured = typeof out.base === 'string' || Array.isArray(out.characters) || Array.isArray(out.bubbles);
    if (structured) out.base = `${prefix}\n${String(out.base ?? out.prompt ?? '')}`;
    else out.prompt = `${prefix}\n${String(out.prompt ?? '')}`;
    return out;
}

/**
 * NovelAI: the clothes of the extra people named in a picture go into that person's own character prompt, so one
 * person's cloak does not end up on another. `instr` = a parsed instruction, `people` = [{ names, tags }].
 * A person is found by a character's name, or by its prompt when the block gave no name. A picture without any
 * character parts takes the clothes into its base prompt; a person with no part of their own among others gets nothing.
 * Returns a copy; text already there is not written twice.
 */
export function dressCharacters(instr, people = []) {
    const list = (people || []).map(p => ({ names: p?.names, tags: String(p?.tags || '').replace(/[\u0400-\u04FF]+/g, '').replace(/\s+/g, ' ').trim() })).filter(p => p.names && p.tags);
    if (!instr || !list.length) return instr;
    const add = (text, tags) => (String(text || '').toLowerCase().includes(tags.toLowerCase()) ? text : [String(text || '').trim().replace(/,+$/, ''), tags].filter(Boolean).join(', '));
    const characters = (instr.characters || []).map(c => ({ ...c }));
    let base = instr.base;
    for (const p of list) {
        if (!characters.length) { base = add(base, p.tags); continue; }
        const own = characters.find(c => c.name && nameIsInPrompt(p.names, String(c.name).toLowerCase()))
            || characters.find(c => !c.name && nameIsInPrompt(p.names, String(c.prompt || '').toLowerCase()));
        if (own) own.prompt = add(own.prompt, p.tags);
    }
    return { ...instr, base, characters };
}

/** The ratio a request uses: the panel's, or with 'auto' the one the block asked for. */
export function resolveRatio(settings, blockRatio) {
    const r = !settings.aspectRatio || settings.aspectRatio === 'auto' ? (blockRatio || '1:1') : settings.aspectRatio;
    return VALID_ASPECT_RATIOS.includes(r) ? r : '1:1';
}

/** One line per reference picture telling the model what it is. */
export function refInstructions(labels = [], names = []) {
    const out = [];
    labels.forEach((label, i) => {
        const n = i + 1, name = names[i] || '';
        if (label === 'char_face' || label === 'user_face') out.push(`Image ${n} is ${name}'s FACE — preserve this face exactly.`);
        else if (label === 'char_outfit' || label === 'user_outfit' || label === 'npc_outfit') out.push(`Image ${n} shows ${name}'s OUTFIT — preserve this clothing exactly.`);
        else if (label === 'npc_matched') out.push(`Image ${n} is ${name} — preserve this appearance exactly.`);
        else if (label === 'context') out.push(`Image ${n} is style/mood context.`);
        else if (label === 'previous') out.push(`Image ${n} is the previous picture of this story. Keep the place, the light and the look of the people consistent with it, but draw the new scene below: a new moment, not a copy of that picture.`);
    });
    return out;
}

function withRefIntro(prompt, labels, names) {
    const lines = refInstructions(labels, names);
    return lines.length ? `${lines.join('\n')}\nGenerate the scene below. Keep all faces and outfits faithful to the references.\n\n${prompt}` : prompt;
}

const capRefs = (refs, settings) => (refs || []).slice(0, maxGenerationRefs(settings.apiType, settings.model));

/** OpenAI-compatible chat completions with image output: { url, body }. refs = [{ base64, label, name }]. */
export function buildOpenAIChatRequest({ settings, prompt, style = '', refs = [], blockRatio = null, imageSize = null }) {
    const used = capRefs(refs, settings);
    const ratio = resolveRatio(settings, blockRatio);
    const size = VALID_IMAGE_SIZES.includes(imageSize) ? imageSize : (VALID_IMAGE_SIZES.includes(settings.imageSize) ? settings.imageSize : '1K');
    let text = `${injectStyleBlock(prompt, style)}\n\n[aspect_ratio: ${ratio}] [image_size: ${size}]`;
    text = withRefIntro(text, used.map(r => r.label), used.map(r => r.name));
    const content = [{ type: 'text', text }, ...used.map(r => ({ type: 'image_url', image_url: { url: `data:${refMime(r)};base64,${r.base64}` } }))];
    return {
        url: `${normalizeApiEndpoint(settings.endpoint)}/v1/chat/completions`,
        body: { ...(settings.model ? { model: settings.model } : {}), messages: [{ role: 'user', content }], modalities: ['image', 'text'], stream: false },
        refsSent: used.length,
    };
}

/** gpt-image / dall-e: { url, json } without references, { url, form: {fields, images} } with them. */
export function buildOpenAIImagesRequest({ settings, prompt, style = '', refs = [], blockRatio = null }) {
    const used = imagesApiTakesRefs(settings.model) ? capRefs(refs, settings) : [];
    const size = mapRatioToImagesApiSize(resolveRatio(settings, blockRatio), settings.model);
    const endpoint = normalizeApiEndpoint(settings.endpoint);
    const text = withRefIntro(injectStyleBlock(prompt, style), used.map(r => r.label), used.map(r => r.name));
    if (!used.length) return { url: `${endpoint}/v1/images/generations`, json: { model: settings.model, prompt: text, size, n: 1 }, refsSent: 0 };
    return {
        url: `${endpoint}/v1/images/edits`,
        form: { fields: { model: settings.model, prompt: text, size, n: '1' }, images: used.map(r => r.base64), mimes: used.map(refMime) },
        refsSent: used.length,
    };
}

/** Gemini generateContent: { url, body }. */
export function buildGeminiRequest({ settings, prompt, style = '', refs = [], blockRatio = null, imageSize = null }) {
    const used = capRefs(refs, settings);
    const aspectRatio = resolveRatio(settings, blockRatio);
    const size = VALID_IMAGE_SIZES.includes(imageSize) ? imageSize : (VALID_IMAGE_SIZES.includes(settings.imageSize) ? settings.imageSize : '1K');
    const text = withRefIntro(injectStyleBlock(prompt, style), used.map(r => r.label), used.map(r => r.name));
    const parts = [...used.map(r => ({ inlineData: { mimeType: refMime(r), data: r.base64 } })), { text }];
    return {
        url: `${normalizeApiEndpoint(settings.endpoint)}/v1beta/models/${settings.model}:generateContent`,
        body: { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio, imageSize: size } } },
        refsSent: used.length,
    };
}

/** Image from a chat-completions-style answer: a data URL or a plain URL, or null. Five shapes proxies use. */
export function extractImageFromChatResponse(result) {
    const msg = result?.choices?.[0]?.message;
    if (msg) {
        if (Array.isArray(msg.images) && msg.images.length > 0) {
            const img = msg.images[0];
            if (img?.image_url?.url) return img.image_url.url;
            if (typeof img === 'string') return img;
            if (img?.url) return img.url;
            if (img?.b64_json) return `data:image/png;base64,${img.b64_json}`;
        }
        if (Array.isArray(msg.content)) {
            for (const part of msg.content) {
                if (part?.type === 'image_url' && part?.image_url?.url) return part.image_url.url;
                if (part?.type === 'image' && part?.source?.data) return `data:${part.source.media_type || 'image/png'};base64,${part.source.data}`;
            }
        }
        if (typeof msg.content === 'string' && msg.content) {
            const dataUrl = msg.content.match(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/);
            if (dataUrl) return dataUrl[0];
            const md = msg.content.match(/!\[[^\]]*\]\((https?:\/\/[^)]+|data:image\/[^)]+)\)/);
            if (md) return md[1];
            const url = msg.content.match(/https?:\/\/\S+\.(?:png|jpe?g|webp|gif)(?:\?\S*)?/i);
            if (url) return url[0];
        }
        if (msg.image_url?.url) return msg.image_url.url;
    }
    if (Array.isArray(result?.data) && result.data.length > 0) {
        const d = result.data[0];
        if (d.b64_json) return `data:image/png;base64,${d.b64_json}`;
        if (d.url) return d.url;
    }
    return null;
}

export function extractGeminiImage(result) {
    for (const part of result?.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData?.data) return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
        if (part.inline_data?.data) return `data:${part.inline_data.mime_type || 'image/png'};base64,${part.inline_data.data}`;
    }
    return null;
}

const UPLOAD_FORMATS = { jpeg: 'jpg', jpg: 'jpg', pjpeg: 'jpg', jfif: 'jpg', png: 'png', 'x-png': 'png', webp: 'webp', gif: 'gif' };
export const UPLOAD_ALLOWED = new Set(['jpg', 'png', 'webp', 'gif']);

export function parseImageDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) throw new Error(tr('Ответ не похож на картинку'));
    const comma = dataUrl.indexOf(',');
    if (comma <= 5) throw new Error(tr('Картинка пришла в непонятном виде'));
    const meta = dataUrl.slice(5, comma).split(';').map(s => s.trim()).filter(Boolean);
    const mimeType = (meta[0] || '').toLowerCase();
    const base64Data = dataUrl.slice(comma + 1).trim();
    if (!mimeType.startsWith('image/')) throw new Error(tr(`Пришла не картинка: {0}`, mimeType));
    if (!meta.some(p => p.toLowerCase() === 'base64') || !base64Data) throw new Error(tr('Картинка пришла пустой'));
    const subtype = mimeType.slice('image/'.length);
    return { mimeType, subtype, normalizedFormat: UPLOAD_FORMATS[subtype] || subtype, base64Data };
}

const IMAGE_MAGIC = [['iVBORw0KGgo', 'image/png'], ['/9j/', 'image/jpeg'], ['R0lGOD', 'image/gif'], ['UklGR', 'image/webp']];

/** The bytes of a data URL start like a PNG, JPEG, GIF or WebP file. */
export function hasImageSignature(dataUrl) {
    const s = String(dataUrl || '');
    const comma = s.indexOf(',');
    if (!s.startsWith('data:') || comma === -1) return false;
    const data = s.slice(comma + 1);
    return IMAGE_MAGIC.some(([magic]) => data.startsWith(magic));
}

/**
 * A downloaded file as a data URL whose type is missing or not a picture type: name it by its first bytes.
 * No type at all, or the «some bytes» type, counts as PNG; a page or JSON stays what it is (and is refused later).
 */
export function withImageMime(dataUrl) {
    const s = String(dataUrl || '');
    const comma = s.indexOf(',');
    if (!s.startsWith('data:') || comma === -1) return s;
    const meta = s.slice(5, comma).split(';').map(p => p.trim());
    const mime = (meta[0] || '').toLowerCase();
    if (mime.startsWith('image/')) return s;
    const data = s.slice(comma + 1);
    const known = IMAGE_MAGIC.find(([magic]) => data.startsWith(magic))?.[1];
    const type = known || (!mime || mime.endsWith('/octet-stream') ? 'image/png' : '');
    if (!type) return s;
    return `data:${[type, ...meta.slice(1).filter(Boolean)].join(';')},${data}`;
}

/** Errors worth one more try when the person turned retries on. A retry is a paid request, so never beyond that. */
export function isRetryableError(error) {
    const m = String(error?.message || '').toLowerCase();
    return /\b(429|500|502|503|504)\b/.test(m) || m.includes('failed to fetch') || m.includes('load failed')
        || m.includes('network') || m.includes('timed out') || m.includes('timeout') || error?.name === 'AbortError';
}

/** Model ids from GET /v1/models, the likely image models first. */
export function sortModelIds(ids) {
    const video = ['sora', 'kling', 'jimeng', 'veo', 'pika', 'runway', 'luma', 'video', 'gen-3', 'minimax', 'cogvideo', 'mochi', 'seedance', 'vidu', 'wan-ai', 'hunyuan', 'hailuo'];
    const image = ['dall-e', 'midjourney', 'mj', 'journey', 'stable-diffusion', 'sdxl', 'flux', 'imagen', 'drawing', 'paint', 'image', 'seedream', 'hidream', 'dreamshaper', 'ideogram', 'nano-banana', 'gpt-image', 'wanx', 'qwen'];
    const likely = (id) => { const s = id.toLowerCase(); return !video.some(k => s.includes(k)) && image.some(k => s.includes(k)); };
    const all = [...new Set((ids || []).filter(Boolean).map(String))];
    return [...all.filter(likely).sort(), ...all.filter(id => !likely(id)).sort()];
}
