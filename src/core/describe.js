import { tr } from './i18n.js';
// Outfit descriptions from a picture: the request messages and cleaning of the answer. Pure.

// Every answer starts with a short Russian name for the wardrobe card on its own line ("NAME: …"); the rest is the
// English description that goes on to the picture model, as before. A model that leaves the name out still works.
const NAME_LINE = tr('First line: "NAME: " followed by a short name for this item in Russian, 2-4 words (for example "NAME: Красное платье"). From the second line on: ');

export const DESCRIBE_PROMPTS = Object.freeze({
    detailed: `Reply IMMEDIATELY. Skip any thinking, reasoning, or preamble. ${NAME_LINE}a clothing description in English only, starting directly with the garment name. Max 3 sentences, max 500 characters. Include: garment names, fabric, texture, fit, colors. Avoid mentioning what is absent or missing.`,
    simple: `Reply IMMEDIATELY. Skip any thinking or preamble. ${NAME_LINE}a brief clothing description in English only. Max 2 sentences, max 300 characters. List garments, colors. Avoid mentioning what is absent or missing.`,
    hair: `Reply IMMEDIATELY. Skip any thinking or preamble. ${NAME_LINE}a short hairstyle description in English only. Max 15 words. Format: "[style], [length], [texture]". Avoid mentioning hair color. Avoid mentioning what is absent or missing. Keep the description to one sentence only.`,
});

/** Built-in instruction for a category, as shown when a person starts writing their own. */
export function defaultDescribePrompt(category, promptStyle = 'detailed') {
    return DESCRIBE_PROMPTS[describeLimits(category, promptStyle).key];
}

/** A person's own instruction for a category from the wardrobe settings; '' = the built-in one is used. */
export function customDescribePrompt(w, category) {
    return String((category === 'hair' ? w?.describePromptHair : w?.describePromptOutfit) || '').trim();
}

/** `custom`: the person wrote the instruction, so the built-in length limits do not fit and are loosened. */
export function describeLimits(category, promptStyle = 'detailed', custom = false) {
    if (custom) return { key: category === 'hair' ? 'hair' : promptStyle === 'simple' ? 'simple' : 'detailed', maxLen: 1500, maxTokens: 600 };
    if (category === 'hair') return { key: 'hair', maxLen: 250, maxTokens: 80 };
    const key = promptStyle === 'simple' ? 'simple' : 'detailed';
    return { key, maxLen: key === 'simple' ? 400 : 600, maxTokens: 300 };
}

/** Messages and token limit for a describe request sent through a tavern connection profile. */
export function buildDescribeMessages({ base64, category = 'full', promptStyle = 'detailed', customPrompt = '' }) {
    const own = String(customPrompt || '').trim();
    const { key, maxTokens } = describeLimits(category, promptStyle, !!own);
    return {
        maxTokens,
        messages: [
            { role: 'system', content: own || DESCRIBE_PROMPTS[key] },
            { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } }, { type: 'text', text: 'Describe the clothing in this image.' }] },
        ],
    };
}

/** Text of the answer, whichever shape the tavern hands back: a string, { content }, or a raw chat completion. */
export function describeAnswerText(result) {
    if (typeof result === 'string') return result.trim();
    const c = result?.content ?? result?.choices?.[0]?.message?.content;
    if (Array.isArray(c)) return c.map(p => p?.text || '').join(' ').trim();
    return String(c || '').trim();
}

/** Strip preamble and quotes, cut at a sentence end. '' when nothing usable is left. */
export function cleanDescription(text, category = 'full', promptStyle = 'detailed', custom = false) {
    const { maxLen } = describeLimits(category, promptStyle, custom);
    let desc = String(text || '').trim();
    if (!desc) return '';
    desc = desc.replace(/^\*\*.*?\*\*\s*/s, '');
    if (/^(My Thought|Okay|Let me|I need to|First|Here's|Here is|Alright|So,|Right|Looking|I'm seeing|The prompt|Let's|I see)/i.test(desc)) {
        const paragraphs = desc.split(/\n\n/);
        if (paragraphs.length > 1) desc = paragraphs[paragraphs.length - 1];
    }
    desc = desc.replace(/^["'`]+|["'`]+$/g, '').replace(/^(Here|This|The image|I see|In this).{0,20}(shows?|features?|depicts?|displays?)\s*/i, '').trim();
    if (desc.length > maxLen) {
        const lastDot = desc.lastIndexOf('.', maxLen);
        desc = lastDot > 50 ? desc.substring(0, lastDot + 1) : desc.substring(0, maxLen);
    }
    return desc.length > 10 ? desc : '';
}

const NAME_RE = /^[\s*_>#-]*(?:name|название|имя)[\s*_]*[:：][\s*_]*(.*)$/i;
const LABEL_RE = /^[\s*_]*(?:description|описание)[\s*_]*[:：][\s*_]*/i;

/** A card name from the model: no quotes or markup, at most 40 characters cut at a word. '' when unusable. */
export function cleanItemName(raw) {
    let name = String(raw || '').replace(/[*_`"«»“”„]/g, '').replace(/\s+/g, ' ').trim().replace(/[.,;:!]+$/, '').trim();
    if (!/\p{L}/u.test(name)) return '';
    if (name.length > 40) { const cut = name.lastIndexOf(' ', 40); name = name.substring(0, cut > 10 ? cut : 40).trim(); }
    return name;
}

/**
 * The answer split into the card name and the description: { name, text }.
 * Without a "NAME:" line, name is '' and text is exactly what cleanDescription gave before.
 */
export function parseDescribeAnswer(raw, category = 'full', promptStyle = 'detailed', custom = false) {
    const lines = String(raw || '').split(/\r?\n/);
    let at = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (NAME_RE.test(lines[i])) { at = i; break; }
    if (at < 0) return { name: '', text: cleanDescription(raw, category, promptStyle, custom) };
    const name = cleanItemName(lines[at].match(NAME_RE)[1]);
    // The description follows the name line; anything before it is preamble. A model that put the name last is fine too.
    let rest = lines.slice(at + 1).join('\n').trim();
    if (!rest) rest = lines.slice(0, at).join('\n').trim();
    return { name, text: cleanDescription(rest.replace(LABEL_RE, ''), category, promptStyle, custom) };
}
