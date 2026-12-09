// Name matching: a portrait or outfit goes into a picture only when its owner is named in the description. Pure.

/**
 * A name field may hold several names: "Rin, Рин; R". They are split by commas (also ; | / and a new line),
 * never by spaces: «Rin Vale» is one name of two words.
 */
export function parseNameTokens(rawName) {
    return String(rawName || '')
        .split(/[,;|/\n]+/)
        .map(t => t.replace(/\s+/g, ' ').trim())
        .filter(t => t.length >= 2);
}

/** The first name of a name field, as written; '' when there is none. */
export const firstName = (rawName) => String(rawName || '').split(/[,;|/\n]/)[0].replace(/\s+/g, ' ').trim();

/** Does the field hold a name that can be looked for: not empty and not only the tavern's placeholder names. */
export function hasUsableName(rawName) {
    return parseNameTokens(rawName).some(t => !NAME_GENERIC_FALLBACKS.has(t.toLowerCase()));
}

// Placeholder names SillyTavern falls back to; "User" would match «the user walks».
export const NAME_GENERIC_FALLBACKS = new Set(['user', 'character', 'char', 'persona', 'юзер', 'персонаж', 'чар']);

/** Substring check with Unicode-aware word boundaries (Eva must not match "evangelion"). */
export function wordBoundaryIncludes(needle, haystack) {
    if (!needle || !haystack) return false;
    const isLetter = ch => !!ch && /[\p{L}]/u.test(ch);
    let idx = 0;
    while ((idx = haystack.indexOf(needle, idx)) !== -1) {
        const before = idx === 0 ? '' : haystack[idx - 1];
        const after = idx + needle.length >= haystack.length ? '' : haystack[idx + needle.length];
        if (!isLetter(before) && !isLetter(after)) return true;
        idx += 1;
    }
    return false;
}

/** Is one of the names in the text: each name whole, all its words in a row («Rin Vale» is not found by «Vale»). */
export function nameIsInPrompt(rawName, lowerPrompt) {
    const tokens = parseNameTokens(rawName);
    if (tokens.length === 0) return false;
    // A name of several words is looked for with single spaces, whatever the text has between the words.
    const flat = tokens.some(t => t.includes(' ')) ? String(lowerPrompt || '').replace(/\s+/g, ' ') : lowerPrompt;
    return tokens.some(token => {
        const lower = token.toLowerCase();
        if (NAME_GENERIC_FALLBACKS.has(lower)) return false;
        return wordBoundaryIncludes(lower, flat);
    });
}

export const hasPicture = (ref) => Boolean(ref?.imagePath || ref?.imageBase64 || ref?.imageData);

/** Extra characters that have a name, a picture, and are named in the prompt. */
export function matchNpcReferences(prompt, npcList) {
    if (!prompt || !Array.isArray(npcList) || npcList.length === 0) return [];
    const lowerPrompt = String(prompt).toLowerCase();
    return npcList.filter(npc => npc && npc.name && hasPicture(npc) && nameIsInPrompt(npc.name, lowerPrompt));
}

/** Numeric HTML entities (&#1040; / &#x410;) → characters, so Cyrillic names match. */
export function decodeNumericEntities(str) {
    return String(str ?? '')
        .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : m; })
        .replace(/&#(\d+);/g, (m, d) => { const n = parseInt(d, 10); return n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : m; });
}

const cardBase = (c) => String(c?.avatar || '').replace(/\.[^.]+$/, '');

/**
 * The image folder of a card: its display name, as the tavern's own gallery expects. Only when another loaded
 * card carries the same name (or is filed under it) the folder is the card's file name, so twins do not share one.
 */
export function imageFolderFor(char, characters = []) {
    if (!char) return '';
    const name = String(char.name || '').trim();
    const card = cardBase(char).trim();
    if (!name || !card || card === name) return name || card;
    const twin = (characters || []).some(o => o && o !== char && (String(o.name || '').trim() === name || cardBase(o) === name));
    return twin ? card : name;
}
