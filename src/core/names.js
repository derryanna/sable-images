// Name matching: a portrait or outfit goes into a picture only when its owner is named in the description. Pure.

/** A name field may hold several aliases: "Rin, Рин; R". */
export function parseNameTokens(rawName) {
    return String(rawName || '')
        .split(/[\s,;|/]+/)
        .map(t => t.trim())
        .filter(t => t.length >= 2);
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

export function nameIsInPrompt(rawName, lowerPrompt) {
    const tokens = parseNameTokens(rawName);
    if (tokens.length === 0) return false;
    return tokens.some(token => {
        const lower = token.toLowerCase();
        if (NAME_GENERIC_FALLBACKS.has(lower)) return false;
        return wordBoundaryIncludes(lower, lowerPrompt);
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
