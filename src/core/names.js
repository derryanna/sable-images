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

/**
 * Substring check with Unicode-aware word boundaries (Eva must not match "evangelion").
 * Letters, marks and digits all continue a name: «Unit 2» is not found in «Unit 20».
 */
export function wordBoundaryIncludes(needle, haystack) {
    if (!needle || !haystack) return false;
    const isLetter = ch => !!ch && /[\p{L}\p{M}\p{N}]/u.test(ch);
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

/**
 * The words of a name that was never typed into a name field (a card's or a persona's own name), as a name field:
 * «Kai — the sixth» → «Kai, the, sixth». Nobody writes a card's whole title in a picture's description, so any
 * word of it (two letters or more) finds the person, as it did before names became whole phrases.
 */
export function looseNames(rawName) {
    return String(rawName || '').split(/[\s,;|/]+/).map(t => t.trim()).filter(t => t.length >= 2).join(', ');
}

/**
 * The name field a row is looked for by: what the person typed (whole names), or, while the field is empty, the
 * words of the fallback name (the card's or the persona's).
 */
export function namesToFind(typed, fallback = '') {
    const own = String(typed || '').trim();
    return own || looseNames(fallback);
}

/** A typed name field with the single words of its several-word names added: «Kai Vale» → «Kai Vale, Kai, Vale». */
export function widenNames(rawName) {
    const tokens = parseNameTokens(rawName);
    const have = new Set(tokens.map(t => t.toLowerCase()));
    const more = [];
    for (const t of tokens) {
        if (!t.includes(' ')) continue;
        for (const word of t.split(' ')) {
            const key = word.toLowerCase();
            if (word.length < 2 || have.has(key)) continue;
            have.add(key); more.push(word);
        }
    }
    return more.length ? [String(rawName).trim().replace(/[,;|/\s]+$/, ''), ...more].join(', ') : rawName;
}

export const NAMES_WIDENED_FLAG = 'namesWidened';

/**
 * Once, on the first start of a version with whole names: every name typed before (when any word of a field found
 * the person) gets its single words as further names, so nobody loses a portrait or an outfit silently and the
 * person sees the added names in the field. Mutates settings; true when it ran (the caller saves).
 */
export function widenStoredNames(settings) {
    if (!settings || settings[NAMES_WIDENED_FLAG] === true) return false;
    settings[NAMES_WIDENED_FLAG] = true;
    const rowsOf = (r) => [r?.charRef, r?.userRef, ...(Array.isArray(r?.npcReferences) ? r.npcReferences : [])];
    const holders = [settings, ...Object.values(settings.perCharacterRefs && typeof settings.perCharacterRefs === 'object' ? settings.perCharacterRefs : {})];
    for (const row of holders.flatMap(rowsOf)) {
        if (row && typeof row === 'object' && typeof row.name === 'string' && row.name.trim()) row.name = widenNames(row.name);
    }
    return true;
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
