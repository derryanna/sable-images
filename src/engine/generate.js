// One picture from one instruction: choose the route, gather references, retry when asked.

import { ctx, getSettings, save, charName, userName, log } from '../st/host.js';
import { robustFetch, refBase64, urlToDataUrl, base64ToBlob, resizeToBase64, loadAsBase64 } from '../st/files.js';
import { connectionProblem, bindLegacyKey } from '../core/routes.js';
import { characterRefs, planReferences, takeUsable, portraitRows, portraitReport, wantsPrevious } from '../core/refs.js';
import { previousPicturePath } from '../core/message.js';
import { jobSettings } from '../core/profiles.js';
import { decodeNumericEntities } from '../core/names.js';
import { failure } from '../core/failures.js';
import { buildDescription, outfitPromptPrefix, npcWho, fullItem, partItems, collageGrid } from '../core/wardrobe.js';
import {
    buildOpenAIChatRequest, buildOpenAIImagesRequest, buildGeminiRequest, buildAuthHeaders,
    extractImageFromChatResponse, extractGeminiImage, isDirectImagesApiModel, imagesApiTakesRefs, isRetryableError, base64ImageMime,
} from '../core/requests.js';
import { loadImage } from '../st/files.js';
import { generateNovelAI } from './novelai.js';
import { tr } from '../core/i18n.js';

/** Separate pieces glued into one picture (the collage experiment). Bare base64 or null. */
export async function buildCollage(items) {
    const sources = [];
    for (const item of items.slice(0, 6)) { const b = await refBase64(item); if (b) sources.push(b); }
    if (sources.length === 0) return null;
    if (sources.length === 1) return sources[0];
    const size = 512;
    const { cols, rows } = collageGrid(sources.length);
    const cw = Math.floor(size / cols), ch = Math.floor(size / rows);
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const g = canvas.getContext('2d');
    g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, size, size);
    for (let i = 0; i < sources.length; i++) {
        try {
            const img = await loadImage(`data:image/png;base64,${sources[i]}`);
            const scale = Math.max(cw / img.width, ch / img.height);
            const sw = cw / scale, sh = ch / scale;
            g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
        } catch { /* a broken piece leaves its cell empty */ }
    }
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/** Load the planned pictures in order until `max` usable ones are in: an empty slot does not use up the limit. */
async function loadPlanned(list, max, settings, cn, seen = null) {
    const loaded = await takeUsable(list, max, async (d) => {
        let base64 = null;
        if (d.kind === 'outfit') {
            const item = fullItem(settings.wardrobe, cn, d.who);
            if (item) base64 = await refBase64(item);
            else if (settings.wardrobe.experimentalCollage) base64 = await buildCollage(partItems(settings.wardrobe, cn, d.who));
        } else {
            base64 = await refBase64(d.ref);
        }
        if (!base64) return null;
        // Portraits are stored as shrunk jpegs already; outfit pictures can be large pngs.
        if (d.kind === 'outfit' && base64.length > 400000) {
            try { base64 = await resizeToBase64(`data:${base64ImageMime(base64)};base64,${base64}`, 1024, 'image/jpeg', 0.85); } catch { /* send as is */ }
        }
        return base64;
    }, seen);
    // The real type travels with the bytes: a small PNG outfit stays PNG, a shrunk one is JPEG.
    return loaded.map(({ d, value }) => ({ base64: value, mime: base64ImageMime(value), label: d.label, name: d.name }));
}

async function readFailure(response) {
    const text = await response.text().catch(() => '');
    return new Error(`API Error (${response.status}): ${text || response.statusText}`);
}

async function generateOpenAI(settings, { prompt, style, refs, tag }) {
    let response;
    if (isDirectImagesApiModel(settings.model)) {
        const req = buildOpenAIImagesRequest({ settings, prompt, style, refs, blockRatio: tag.aspectRatio });
        if (req.form) {
            const form = new FormData();
            for (const [k, v] of Object.entries(req.form.fields)) form.append(k, v);
            req.form.images.forEach((b64, i) => {
                const mime = req.form.mimes?.[i] || 'image/jpeg';
                form.append('image[]', base64ToBlob(b64, mime), `ref_${i + 1}.${mime === 'image/jpeg' ? 'jpg' : mime.slice(6)}`);
            });
            response = await robustFetch(req.url, { method: 'POST', headers: buildAuthHeaders(settings.apiKey), body: form });
        } else {
            response = await robustFetch(req.url, { method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json' }), body: JSON.stringify(req.json) });
        }
        log('INFO', `OpenAI images: model=${settings.model}, refs=${req.refsSent}`);
    } else {
        const req = buildOpenAIChatRequest({ settings, prompt, style, refs, blockRatio: tag.aspectRatio, imageSize: tag.imageSize });
        log('INFO', `OpenAI chat: model=${settings.model}, refs=${req.refsSent}`);
        response = await robustFetch(req.url, { method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json' }), body: JSON.stringify(req.body) });
    }
    if (!response.ok) throw await readFailure(response);
    const found = extractImageFromChatResponse(await response.json());
    if (!found) throw failure(tr('В ответе нет картинки'), 'noimage');
    return /^https?:\/\//i.test(found) ? await urlToDataUrl(found) : found;
}

async function generateGemini(settings, { prompt, style, refs, tag }) {
    const req = buildGeminiRequest({ settings, prompt, style, refs, blockRatio: tag.aspectRatio, imageSize: tag.imageSize });
    log('INFO', `Gemini: model=${settings.model}, refs=${req.refsSent}`);
    const response = await robustFetch(req.url, { method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json' }), body: JSON.stringify(req.body) });
    if (!response.ok) throw await readFailure(response);
    const found = extractGeminiImage(await response.json());
    if (!found) throw failure(tr('В ответе Gemini нет картинки'), 'noimage');
    return found;
}

/** Run one draw, and again after a pause while the failure is worth a retry and the person allowed retries. */
async function withRetries(settings, onStatus, run) {
    const maxRetries = Math.max(0, Number(settings.maxRetries) || 0);
    const baseDelay = Math.max(0, Number(settings.retryDelay) || 1000);
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            onStatus?.(attempt > 0 ? tr(`Рисую (повтор {0}/{1})…`, attempt, maxRetries) : tr('Рисую…'));
            return await run();
        } catch (error) {
            lastError = error;
            log('ERROR', `attempt ${attempt + 1} failed: ${error.message}`);
            if (!isRetryableError(error) || attempt === maxRetries) break;
            const delay = baseDelay * Math.pow(2, attempt);
            onStatus?.(tr(`Повтор через {0} с…`, Math.round(delay / 1000)));
            await new Promise(r => setTimeout(r, delay));
        }
    }
    throw lastError;
}

/** The nearest earlier picture of the chat as one more reference, shrunk like an outfit picture; null when there is none. */
async function previousPictureRef(messageId) {
    const path = await previousPicturePath(ctx().chat, messageId);
    let base64 = path ? await loadAsBase64(path) : null;
    if (!base64) return null;
    if (base64.length > 400000) {
        try { base64 = await resizeToBase64(`data:${base64ImageMime(base64)};base64,${base64}`, 1024, 'image/jpeg', 0.85); } catch { /* send as is */ }
    }
    return { base64, mime: base64ImageMime(base64), label: 'previous', name: '' };
}

/**
 * A picture that stands alone (a thing for the wardrobe, a face for a portrait): only the tag's own words go out.
 * Nothing of the open chat is read: no portraits, no outfits, no paid references, no earlier picture.
 * `settings` = the job's copy, already narrowed by standaloneSettings. Returns a data URL.
 */
export async function generateStandalone(tag, settings, { onStatus = null } = {}) {
    const problem = connectionProblem(settings);
    if (problem) throw failure(problem, 'setup');
    return await withRetries(settings, onStatus, async () => {
        if (settings.apiType === 'novelai') return (await generateNovelAI({ ...tag, standalone: true }, settings)).dataUrl;
        const job = { prompt: tag.prompt, style: settings.slayStyle || '', refs: [], tag };
        return settings.apiType === 'gemini' ? await generateGemini(settings, job) : await generateOpenAI(settings, job);
    });
}

/**
 * Draw the picture for one parsed instruction. Returns { dataUrl, styleLabel, portraits }:
 * `portraits` = what became of each portrait row in this request ([{ name, code }], see portraitReport).
 * onStatus(text) reports progress for the placeholder. `messageId` = the message the picture belongs to
 * (where «the previous picture of the chat» is counted from).
 */
export async function generateForTag(tag, { onStatus = null, messageId = null } = {}) {
    const live = getSettings();
    if (bindLegacyKey(live)) save();
    // Everything this job reads comes from a copy taken now: a profile switch while portraits load must not
    // send this prompt and these pictures to the newly chosen service.
    const settings = jobSettings(live);
    const problem = connectionProblem(settings);
    if (problem) throw failure(problem, 'setup');

    const cn = charName();
    let prompt = decodeNumericEntities(tag.prompt);
    const style = settings.slayStyle || tag.style || '';
    const refsSlots = characterRefs(settings, cn);
    const planned = planReferences({ settings, refs: refsSlots, prompt, charName: cn, userName: userName() });

    // Outfit descriptions go in front of the prompt for the figures named in it. On NovelAI the clothes of an
    // extra person are written into that person's own character prompt instead (generateNovelAI does it: a block
    // names its people in its character parts, which this prompt does not hold).
    const nai = settings.apiType === 'novelai';
    const prefix = outfitPromptPrefix({
        botDesc: planned.textBot ? buildDescription(settings.wardrobe, cn, 'bot') : '',
        userDesc: planned.textUser ? buildDescription(settings.wardrobe, cn, 'user') : '',
        charInPrompt: planned.charInPrompt, userInPrompt: planned.userInPrompt,
        people: nai ? [] : planned.textPeople.map(p => ({ name: p.name, desc: buildDescription(settings.wardrobe, cn, npcWho(p.id)) })),
    });
    if (prefix) prompt = `${prefix}\n${prompt}`;

    // NovelAI takes no loose reference pictures (its Precise Reference path collects its own).
    const seen = new Map();
    const refs = settings.apiType === 'novelai' ? [] : await loadPlanned(planned.all, planned.max, settings, cn, seen);
    // The images API takes pictures for gpt-image only: on dall-e the loaded ones are left out of the request.
    const takesRefs = !(settings.apiType === 'openai' && isDirectImagesApiModel(settings.model) && !imagesApiTakesRefs(settings.model));
    const rows = portraitRows({ settings, refs: refsSlots, lower: String(prompt).toLowerCase(), charName: cn, userName: userName() });
    // Continuity: the nearest earlier picture of the chat takes a slot the named portraits and outfits left free.
    if (wantsPrevious(settings, { takesRefs, loaded: refs.length, max: planned.max }) && Number.isInteger(messageId)) {
        const previous = await previousPictureRef(messageId).catch(() => null);
        if (previous) refs.push(previous);
    }
    log('INFO', `mentions: char=${planned.charInPrompt}, user=${planned.userInPrompt}, extra people dressed=${planned.textPeople.length}; refs loaded=${refs.length}/${planned.max}`);

    return await withRetries(settings, onStatus, async () => {
        if (settings.apiType === 'novelai') return await generateNovelAI({ ...tag, prompt, outfitPrefix: prefix }, settings);
        const dataUrl = settings.apiType === 'gemini'
            ? await generateGemini(settings, { prompt, style, refs, tag })
            : await generateOpenAI(settings, { prompt, style, refs, tag });
        return { dataUrl, styleLabel: settings.slayStyleName || '', portraits: portraitReport(rows, takesRefs ? seen : null) };
    });
}
