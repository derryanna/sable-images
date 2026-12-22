// Picture instructions inside a message. Pure (the file check is injected).
// Two formats, both unchanged from the sillyimages family so existing blocks keep working:
//   <img data-iig-instruction='{"prompt": "...", ...}' src="[IMG:GEN]">
//   [IMG:GEN:{"prompt": "..."}]

const MARKER = 'data-iig-instruction=';
const LEGACY_MARKER = '[IMG:GEN:';
// A cut instruction shorter than this says too little to be matched by its start.
const CUT_MIN = 12;
/** 1×1 transparent gif: the src of a picture that failed. An error never needs a file of its own. */
export const ERROR_SRC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Index just past the JSON object that starts at `start`, or -1. Braces inside strings do not count. */
export function findJsonEnd(text, start) {
    let depth = 0, inString = false, escapeNext = false;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (escapeNext) { escapeNext = false; continue; }
        if (ch === '\\' && inString) { escapeNext = true; continue; }
        if (ch === '"') { inString = !inString; continue; }
        if (inString) continue;
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) return i + 1; }
    }
    return -1;
}

export function decodeAttributeEntities(str) {
    return String(str ?? '').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&#34;/g, '"').replace(/&amp;/g, '&');
}

/** A src that points at a real saved file (not a marker, not an error picture). */
export function isLiveImagePath(src) {
    const s = String(src || '');
    return s.startsWith('/') && s.length > 5 && !s.includes('error.svg') && !s.includes('[IMG:');
}

/**
 * A src inside the tavern's own picture folder. Only such a file is looked for on the server when a message is shown:
 * the text of a message or a card can name any address, and asking it would tell that host who is reading.
 */
export function isOwnPicturePath(src) {
    const s = String(src || '');
    return /^\/user\/images\/[^/]/i.test(s) && !/[\\\t\r\n]/.test(s) && !/\/(?:\.|%2e){1,2}(?:[/?#]|$)/i.test(s);
}

/** What a picture's src says about it: 'error' (a failed draw), 'pending' (never drawn), 'live' (a saved file) or 'other'. */
export function pictureState(src, markedAsError = false) {
    const s = String(src || '');
    if (markedAsError || s === ERROR_SRC || s.includes('error.svg') || s.includes('[IMG:ERROR')) return 'error';
    if (s === '' || s === '#' || s.includes('[IMG:GEN')) return 'pending';
    return isLiveImagePath(s) ? 'live' : 'other';
}

/** A picture on screen with this src is worth keeping when its redraw fails: a saved file or any other real address. */
export function keepsOnFailure(src) {
    const state = pictureState(src);
    return state === 'live' || state === 'other';
}

/**
 * Attributes of the opening tag, in order: { name, value, start, end }, where start..end covers the whole `name="value"`.
 * A quoted value is read to its own closing quote, spaces included; the instruction's JSON is stepped over whole.
 */
function tagAttributes(markup) {
    const s = String(markup || '');
    const out = [];
    let i = s.search(/[\s/>]/);
    if (i === -1) return out;
    while (i < s.length && s[i] !== '>') {
        if (/[\s/]/.test(s[i])) { i++; continue; }
        const start = i;
        while (i < s.length && !/[\s=>/]/.test(s[i])) i++;
        if (i === start) { i++; continue; }
        const name = s.slice(start, i).toLowerCase();
        let j = i;
        while (/\s/.test(s[j] || '')) j++;
        if (s[j] !== '=') { out.push({ name, value: '', start, end: i }); continue; }
        j++;
        while (/\s/.test(s[j] || '')) j++;
        const quote = s[j];
        let from = j, to = j, end;
        if (quote === '"' || quote === "'") {
            from = j + 1;
            to = -1;
            if (name === 'data-iig-instruction' && s[from] === '{') { const jsonEnd = findJsonEnd(s, from); if (jsonEnd !== -1 && s[jsonEnd] === quote) to = jsonEnd; }
            if (to === -1) to = s.indexOf(quote, from);
            if (to === -1) to = s.length;
            end = Math.min(s.length, to + 1);
        } else {
            while (to < s.length && !/[\s>]/.test(s[to])) to++;
            end = to;
        }
        out.push({ name, value: s.slice(from, to), start, end });
        i = end;
    }
    return out;
}

const attribute = (markup, name) => tagAttributes(markup).find(a => a.name === name) || null;

function tagFromData(data, extra) {
    return {
        style: data.style || '',
        // NovelAI blocks write { base, characters, bubbles } instead of { prompt }.
        prompt: data.prompt || data.base || '',
        aspectRatio: data.aspect_ratio || data.aspectRatio || null,
        preset: data.preset || null,
        imageSize: data.image_size || data.imageSize || null,
        quality: data.quality || null,
        ...extra,
    };
}

/**
 * Find the instructions that still need a picture.
 * @param {string} text
 * @param {{ forceAll?: boolean, fileExists?: (path: string) => Promise<boolean> }} options
 *   forceAll: return every instruction (regenerate). fileExists: when given, an instruction whose
 *   src points at a missing file of the tavern's own picture folder is returned too; no other address is asked.
 */
export async function parseImageTags(text, options = {}) {
    const { forceAll = false, fileExists = null } = options;
    const src = String(text || '');
    const tags = [];

    let pos = 0;
    while (true) {
        const markerPos = src.indexOf(MARKER, pos);
        if (markerPos === -1) break;
        const imgStart = src.lastIndexOf('<img', markerPos);
        const videoStart = src.lastIndexOf('<video', markerPos);
        const mediaStart = Math.max(imgStart, videoStart);
        const isVideo = mediaStart === videoStart && videoStart !== -1;
        if (mediaStart === -1 || markerPos - mediaStart > 800) { pos = markerPos + 1; continue; }

        const afterMarker = markerPos + MARKER.length;
        const jsonStart = src.indexOf('{', afterMarker);
        if (jsonStart === -1 || jsonStart > afterMarker + 10) { pos = markerPos + 1; continue; }
        const jsonEnd = findJsonEnd(src, jsonStart);
        if (jsonEnd === -1) { pos = markerPos + 1; continue; }

        let mediaEnd;
        if (isVideo) { mediaEnd = src.indexOf('</video>', jsonEnd); if (mediaEnd !== -1) mediaEnd += '</video>'.length; }
        else { mediaEnd = src.indexOf('>', jsonEnd); if (mediaEnd !== -1) mediaEnd += 1; }
        if (mediaEnd === -1) { pos = markerPos + 1; continue; }

        const fullMatch = src.substring(mediaStart, mediaEnd);
        const srcValue = currentSrc(fullMatch);
        const hasMarker = srcValue.includes('[IMG:');
        // A picture stored as failed is drawn again only when asked (the «Ещё раз» card, a redraw), never by itself.
        const hasError = srcValue.includes('error.svg') || srcValue.includes('[IMG:ERROR') || /\sdata-iig-error\s*=/i.test(fullMatch);
        const hasPath = srcValue.startsWith('/') && srcValue.length > 5;

        let needs = false;
        if (forceAll) needs = true;
        else if (hasError) needs = false;
        else if (hasMarker || !srcValue) needs = true;
        else if (fileExists && isOwnPicturePath(srcValue)) needs =!(await fileExists(srcValue));
        if (!needs) { pos = mediaEnd; continue; }

        try {
            const data = JSON.parse(decodeAttributeEntities(src.substring(jsonStart, jsonEnd)));
            tags.push(tagFromData(data, {
                fullMatch, index: mediaStart, instruction: data, isNewFormat: true, fromLegacy: /\sdata-iig-legacy\s*=/i.test(fullMatch),
                mediaTagName: isVideo ? 'video' : 'img', existingSrc: hasPath ? srcValue : null,
            }));
        } catch { /* not JSON: leave the tag alone */ }
        pos = mediaEnd;
    }

    pos = 0;
    while (true) {
        const markerIndex = src.indexOf(LEGACY_MARKER, pos);
        if (markerIndex === -1) break;
        const jsonStart = markerIndex + LEGACY_MARKER.length;
        const jsonEnd = findJsonEnd(src, jsonStart);
        if (jsonEnd === -1) { pos = jsonStart; continue; }
        if (src[jsonEnd] !== ']') { pos = jsonEnd; continue; }
        try {
            const data = JSON.parse(src.substring(jsonStart, jsonEnd).replace(/'/g, '"'));
            tags.push(tagFromData(data, { fullMatch: src.substring(markerIndex, jsonEnd + 1), index: markerIndex, instruction: data, isNewFormat: false }));
        } catch { /* not JSON */ }
        pos = jsonEnd + 1;
    }
    return tags;
}

/** The value of data-iig-instruction as written in the tag (still entity-encoded), or ''. */
export function instructionAttribute(fullMatch) {
    return attribute(fullMatch, 'data-iig-instruction')?.value || '';
}

/** The same tag with another instruction (an object): only the data-iig-instruction attribute changes. */
export function withInstruction(fullMatch, data) {
    const s = String(fullMatch || '');
    const found = attribute(s, 'data-iig-instruction');
    if (!found) return s;
    const encoded = JSON.stringify(data).replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    return `${s.slice(0, found.start)}data-iig-instruction='${encoded}'${s.slice(found.end)}`;
}

/** The same tag with its src replaced (the real src attribute, whole; added when the tag has none). */
export function withSrc(fullMatch, newSrc) {
    const s = String(fullMatch || '');
    const next = `src="${String(newSrc).replace(/"/g, '&quot;')}"`;
    const found = attribute(s, 'src');
    if (found) return s.slice(0, found.start) + next + s.slice(found.end);
    const close = s.indexOf('>', tagAttributes(s).pop()?.end || 0);
    if (close === -1) return s;
    const at = s[close - 1] === '/' ? close - 1 : close;
    return `${s.slice(0, at).trimEnd()} ${next}${s.slice(at)}`;
}

export function currentSrc(fullMatch) {
    return decodeAttributeEntities(attribute(fullMatch, 'src')?.value || '');
}

/**
 * The tag as stored for a picture that failed: marked, with the error picture as its src. The mark carries a short
 * reason code (lower-case letters only) when one is known, so the card can say what to do after a reload.
 */
export function markFailed(fullMatch, code = '') {
    const mark = /^[a-z]{1,12}$/.test(String(code)) ? code : '1';
    return withSrc(clearFailed(fullMatch), ERROR_SRC).replace(/^<img\b/i, `<img data-iig-error="${mark}"`);
}

/** The reason code stored with a failed picture, or '' (also for the bare mark of older versions). */
export function failedCode(fullMatch) {
    const value = attribute(fullMatch, 'data-iig-error')?.value || '';
    return /^[a-z]{1,12}$/.test(value) ? value : '';
}

/** The same tag without the failure mark: a picture drawn on a later try must not look failed after a reload. */
export function clearFailed(fullMatch) {
    const s = String(fullMatch || '');
    const mark = attribute(s, 'data-iig-error');
    return mark ? s.slice(0, mark.start).trimEnd() + s.slice(mark.end) : s;
}

/** A picture tag in the supported form from an instruction's JSON text. */
function imgMarkup(jsonText, src = '[IMG:GEN]') {
    const encoded = String(jsonText || '').replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    return withSrc(`<img data-iig-instruction='${encoded}' src="">`, src);
}

/** A legacy [IMG:GEN:{…}] instruction rewritten as a picture tag: only that form is drawn again after a reload. */
export function legacyToImgTag(tag) {
    // The mark keeps what the legacy form had on NovelAI: the outfit text in front of its prompt on every later draw.
    return imgMarkup(JSON.stringify(tag?.instruction || { prompt: tag?.prompt || '' })).replace(/^<img\b/i, '<img data-iig-legacy="1"');
}

/** The instruction of a rendered picture, from its own attributes: for a picture whose stored text was not found. */
export async function tagFromPicture({ src = '', instruction = '' } = {}) {
    const text = decodeAttributeEntities(instruction);
    if (!text.trim().startsWith('{')) return [];
    return await parseImageTags(imgMarkup(text, src || '[IMG:GEN]'), { forceAll: true });
}

/**
 * Where the first legacy [IMG:GEN:{…}] marker sits in a run of text pieces (the text nodes of a rendered message):
 * { startNode, startOffset, endNode, endOffset }, or null. The renderer may split one marker over several nodes.
 */
export function legacyMarkerSpan(texts) {
    const parts = (texts || []).map(t => String(t ?? ''));
    const all = parts.join('');
    const from = all.indexOf(LEGACY_MARKER);
    if (from === -1) return null;
    const jsonEnd = findJsonEnd(all, from + LEGACY_MARKER.length);
    if (jsonEnd === -1 || all[jsonEnd] !== ']') return null;
    const locate = (pos, atEnd) => {
        let base = 0;
        for (let n = 0; n < parts.length; n++) {
            const len = parts[n].length;
            if (len && (atEnd ? pos <= base + len : pos < base + len)) return [n, pos - base];
            base += len;
        }
        return null;
    };
    const a = locate(from, false), b = locate(jsonEnd + 1, true);
    return a && b ? { startNode: a[0], startOffset: a[1], endNode: b[0], endOffset: b[1] } : null;
}

/**
 * The one instruction a picture's own redraw button points at: by its file first, then by its text.
 * nth = which of several pictures with the same text was clicked.
 */
export function pickTag(tags, { src = '', instruction = '', nth = 0 } = {}) {
    const bySrc = src ? tags.filter(t => t.existingSrc === src) : [];
    if (bySrc.length) return bySrc.slice(0, 1);
    const want = decodeAttributeEntities(instruction || '');
    const textOf = (t) => decodeAttributeEntities(instructionAttribute(t.fullMatch));
    let byText = want ? tags.filter(t => t.isNewFormat && textOf(t) === want) : [];
    if (!byText.length && want.length >= CUT_MIN && want.trim().startsWith('{')) {
        // An apostrophe inside a '…' attribute ends it in the browser: the element then holds only the start of
        // its instruction. The stored tag that begins the same way is the one meant; an undrawn one comes first.
        const cut = tags.filter(t => t.isNewFormat && textOf(t).length > want.length && textOf(t).startsWith(want));
        const undrawn = cut.filter(t => !t.existingSrc);
        byText = undrawn.length ? undrawn : cut;
    }
    return byText.slice(byText[nth] ? nth : 0).slice(0, 1);
}
