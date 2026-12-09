// A thing for the wardrobe or a face for a portrait, drawn from typed words. Pure.
// The request is a standalone one: only the words go out, never the scene's portraits, outfits or paid references.

import { naiVia, isNaiMedium, NAI_MODELS, NAI_ROUTES, API_NAMES } from './routes.js';
import { tr } from './i18n.js';

/** How many tries are kept to pick from; an older one is dropped when a fifth is drawn. */
export const MAX_TRIES = 4;

const CYRILLIC = /[Ѐ-ӿ]/;
export const hasCyrillic = (text) => CYRILLIC.test(String(text || ''));

/** Typed words as one line: no line breaks, no `|` (NovelAI reads it as a section mark), at most 600 characters. */
export function cleanWords(words) {
    return String(words || '').replace(/[\r\n|]+/g, ', ').replace(/\s+/g, ' ').replace(/(\s*,)+\s*/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').slice(0, 600);
}

/**
 * Why these words cannot be drawn with this connection: '' (fine), 'empty', or 'cyrillic'
 * (NovelAI drops Russian letters from a prompt, so the picture would be drawn from nothing).
 */
export function wordsProblem(settings, words) {
    const text = cleanWords(words);
    if (!text) return 'empty';
    if (settings?.apiType === 'novelai' && hasCyrillic(text)) return 'cyrillic';
    return '';
}

// What is added around the typed words, so the thing comes out alone and the face comes out as a portrait.
const NAI_ITEM = { lead: 'no humans, unworn clothes', tail: 'single item, whole item in frame, simple background, white background, still life' };
const NAI_HAIR = { lead: 'solo, portrait, hair focus', tail: 'simple background, white background' };
const NAI_FACE = { lead: 'solo, portrait, head and shoulders, looking at viewer, facing viewer', tail: 'simple background, white background' };
const NAI_ITEM_NEGATIVE = '1girl, 1boy, person, mannequin, body, hands, multiple views';
const NAI_FACE_NEGATIVE = 'multiple views, full body, multiple people';

const PROSE_ITEM = (words) => `Product-style picture of one thing alone on a plain light background: no person, no mannequin, no text, nothing else in the frame. Show the whole thing. The thing: ${words}.`;
const PROSE_HAIR = (words) => `The head of one person on a plain light background, no text; the picture is about the hairstyle. The hairstyle: ${words}.`;
const PROSE_FACE = (words) => `Head-and-shoulders portrait of one person on a plain light background, facing the viewer, calm face, even light, no text, nobody else in the frame. The person: ${words}.`;

/** The picture's shape: tall for clothes and faces, square for shoes and small things. */
export function standaloneRatio(kind, category = 'full') {
    if (kind === 'face') return '3:4';
    return category === 'shoes' || category === 'accessories' ? '1:1' : '3:4';
}

/**
 * The instruction one standalone picture is drawn from, in the shape the draw code takes.
 * `kind` = 'item' | 'face'; `category` = the wardrobe section of an item; `plain` = without the person's style.
 */
export function standaloneTag({ kind, words, category = 'full', settings = {}, plain = false }) {
    const text = cleanWords(words);
    const aspectRatio = standaloneRatio(kind, category);
    const common = { aspectRatio, imageSize: '1K', isNewFormat: true, standalone: true, plain: plain === true };
    if (settings.apiType === 'novelai') {
        const frame = kind === 'face' ? NAI_FACE : category === 'hair' ? NAI_HAIR : NAI_ITEM;
        const base = [frame.lead, text, frame.tail].join(', ');
        const negative = kind === 'face' || category === 'hair' ? NAI_FACE_NEGATIVE : NAI_ITEM_NEGATIVE;
        return { ...common, prompt: base, instruction: { base, characters: [], negative, aspect_ratio: aspectRatio } };
    }
    const prompt = kind === 'face' ? PROSE_FACE(text) : category === 'hair' ? PROSE_HAIR(text) : PROSE_ITEM(text);
    return { ...common, prompt };
}

/**
 * The settings one standalone picture is drawn with: a copy of the job's, with everything that belongs to the scene
 * or costs extra taken out. On a NovelAI account the size is the free one whatever the panel says.
 */
export function standaloneSettings(job, { plain = false } = {}) {
    return {
        ...job,
        // The picture's own shape and the smallest size, not the panel's.
        novelaiAspectRatio: 'auto', aspectRatio: 'auto', imageSize: '1K',
        // Nothing paid and nothing of the scene.
        novelaiAllowAnlas: false, novelaiPortraitRefs: false, novelaiPreciseRefs: [], previousPicture: false,
        novelaiModelFromBlock: false,
        // A fixed seed would give the same picture on every «draw again».
        novelaiSeed: -1,
        // No vibe rides along, the built-in one included: the window has no control for them.
        novelaiVibesOff: true, novelaiVibes: [],
        // One tap is one request: «Нарисовать ещё» is the retry.
        maxRetries: 0,
        slayStyle: plain ? '' : (job.slayStyle || ''),
        slayStyleName: plain ? '' : (job.slayStyleName || ''),
    };
}

/**
 * Two lines for the window, before anything is drawn: what draws the picture, and what a try costs.
 * The price of a proxy or another service is not known here, so the line says whose price it is.
 */
export function drawCostLines(settings = {}) {
    const api = settings.apiType;
    const rest = tr('Портреты, одежда и платные референсы не уходят. Попытка, которую вы не взяли, тоже потрачена.');
    if (api === 'novelai') {
        const via = naiVia(settings);
        // A proxy has no Medium Effort: the request goes to V5 Full, and the line names what is really asked for.
        const id = via === 'proxy' && isNaiMedium(settings.novelaiModel) ? 'nai-diffusion-5-full' : settings.novelaiModel;
        const model = NAI_MODELS.find(m => m.id === id)?.short || String(id || '');
        const route = NAI_ROUTES.find(r => r.id === via)?.summary || via;
        const who = ['NovelAI', route, model].filter(Boolean).join(' · ');
        const price = via === 'account'
            ? tr('Одна картинка за попытку, всегда в бесплатном размере: на плане Opus это 0 Anlas.')
            : tr('Одна картинка за попытку = один запрос к этому сервису, по его цене.');
        return { who, price, rest };
    }
    const who = [API_NAMES[api] || String(api || ''), String(settings.model || '').trim()].filter(Boolean).join(' · ');
    return { who, price: tr('Одна картинка за попытку = один запрос к этому сервису, по его цене.'), rest };
}

/** Add a try to the list; only the last MAX_TRIES stay. Returns the new list and the index of the new try. */
export function pushTry(tries, entry, max = MAX_TRIES) {
    const list = [...(tries || []), entry].slice(-max);
    return { list, picked: list.length - 1 };
}

/** A name for the wardrobe card from the typed words: the first few of them, the first letter large, at most 40 characters. */
export function nameFromWords(words) {
    const first = cleanWords(words).split(',')[0].trim();
    let name = first.split(' ').slice(0, 5).join(' ');
    if (name.length > 40) { const cut = name.lastIndexOf(' ', 40); name = name.slice(0, cut > 10 ? cut : 40).trim(); }
    return name ? name[0].toUpperCase() + name.slice(1) : '';
}

// ── «Взять из карточки»: the card's own description turned into short appearance tags by the chat model ──

const APPEARANCE_PROMPT = 'Reply IMMEDIATELY. Skip any thinking, reasoning, or preamble. From the character description below, write ONE line of short English appearance tags for a portrait, separated by commas: gender and apparent age, hair (colour, length, style), eyes, skin, build, and marks such as scars, freckles, glasses or facial hair. Leave out clothes, the scene, the personality and the story. Leave out the name. At most 25 tags. If the description says nothing about how the character looks, reply with the single word NONE.';

/** Messages and token limit for the «appearance from the card» request. `cardText` is cut to 6000 characters. */
export function buildAppearanceMessages(cardText) {
    return {
        maxTokens: 250,
        messages: [
            { role: 'system', content: APPEARANCE_PROMPT },
            { role: 'user', content: String(cardText || '').trim().slice(0, 6000) },
        ],
    };
}

/** The model's answer as one line of tags; '' when it gave nothing usable. */
export function cleanAppearanceTags(answer) {
    let text = String(answer || '').trim();
    if (!text) return '';
    // A preamble on its own lines: the tags are the last non-empty line.
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    text = lines[lines.length - 1] || '';
    text = text.replace(/^[\s*_>#-]*(?:tags|appearance)[\s*_]*[:：]\s*/i, '').replace(/[*_`"«»“”]/g, '').replace(/\.+$/, '');
    text = cleanWords(text);
    if (!text || /^none$/i.test(text) || !/[a-z]/i.test(text)) return '';
    return text.split(',').map(t => t.trim()).filter(Boolean).slice(0, 30).join(', ');
}
