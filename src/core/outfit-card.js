// One wardrobe item as a PNG that carries its own details: the picture opens anywhere, and a text chunk
// inside holds the name, the description, the section and the tags. Pure: works on bytes.
// The chunk is the one SLAY Images writes (keyword and shape), so files travel both ways.

import { CAT_KEYS, USER_OWNER, ownerOf } from './wardrobe.js';
import { tagsOf } from './wardrobe-tags.js';

export const CARD_KEYWORD = 'slaywardrobe';
export const CARD_SPEC = 'slay_wardrobe_item';
export const CARD_NAME_MAX = 100;
export const CARD_DESCRIPTION_MAX = 2000;
// The length of a chunk is read from the file itself: a made-up one must not be turned into a string.
const CHUNK_TEXT_MAX = 1048576;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c >>> 0;
    }
    return t;
})();

export function crc32(bytes, start = 0, end = bytes.length) {
    let c = 0xFFFFFFFF;
    for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

export function isPng(bytes) {
    return !!bytes && bytes.length >= 8 && SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Walk the chunks: cb(type, dataStart, dataLength, chunkStart, chunkEnd); a true answer stops the walk. */
function walk(bytes, cb) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let off = 8;
    while (off + 12 <= bytes.length) {
        const len = dv.getUint32(off);
        const end = off + 12 + len;
        if (end > bytes.length) break;
        const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
        if (cb(type, off + 8, len, off, end)) return;
        off = end;
    }
}

function keywordEnd(bytes, start, end) {
    let k = start;
    while (k < end && bytes[k] !== 0) k++;
    return k;
}

const latin1 = (bytes, start, end) => { let s = ''; for (let i = start; i < end; i++) s += String.fromCharCode(bytes[i]); return s; };

/** The text of the tEXt chunk with this keyword; null when the file is not a PNG or has none. */
export function readPngText(bytes, keyword) {
    if (!isPng(bytes)) return null;
    let found = null;
    walk(bytes, (type, start, len) => {
        if (type !== 'tEXt') return false;
        const end = start + len, k = keywordEnd(bytes, start, end);
        if (latin1(bytes, start, k) !== keyword) return false;
        if (end - k <= CHUNK_TEXT_MAX) found = latin1(bytes, Math.min(end, k + 1), end);
        return true;
    });
    return found;
}

/** The same PNG with a tEXt chunk (keyword + text) in front of IEND; an older chunk of that keyword is dropped. */
export function insertPngText(bytes, keyword, text) {
    if (!isPng(bytes)) throw new Error('not a PNG');
    const drop = [];
    let iend = -1;
    walk(bytes, (type, start, len, chunkStart, chunkEnd) => {
        if (type === 'tEXt' && latin1(bytes, start, keywordEnd(bytes, start, start + len)) === keyword) drop.push([chunkStart, chunkEnd]);
        if (type === 'IEND') { iend = chunkStart; return true; }
        return false;
    });
    if (iend < 0) throw new Error('PNG has no IEND');
    const data = new Uint8Array(keyword.length + 1 + text.length);
    for (let i = 0; i < keyword.length; i++) data[i] = keyword.charCodeAt(i) & 0xFF;
    for (let i = 0; i < text.length; i++) data[keyword.length + 1 + i] = text.charCodeAt(i) & 0xFF;
    const chunk = new Uint8Array(12 + data.length);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, data.length);
    chunk.set([0x74, 0x45, 0x58, 0x74], 4);
    chunk.set(data, 8);
    dv.setUint32(8 + data.length, crc32(chunk, 4, 8 + data.length));

    const parts = [];
    let cursor = 0;
    for (const [s, e] of drop) { parts.push(bytes.subarray(cursor, s)); cursor = e; }
    parts.push(bytes.subarray(cursor, iend), chunk, bytes.subarray(iend));
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}

function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

function fromBase64Utf8(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
}

/** What a shared file says about an item. Nothing local goes along: no id, no dates, no star, no path, no owner's name. */
export function cardPayload(item) {
    const owner = ownerOf(item);
    return {
        spec: CARD_SPEC,
        spec_version: '1.0',
        item: {
            name: String(item?.name || '').slice(0, CARD_NAME_MAX),
            description: String(item?.description || '').slice(0, CARD_DESCRIPTION_MAX),
            category: CAT_KEYS.includes(item?.category) ? item.category : 'full',
            forWho: !owner ? 'all' : owner === USER_OWNER ? 'user' : 'bot',
            gender: 'unisex',
            tags: tagsOf(item),
        },
    };
}

/** PNG bytes of an item's picture → the same picture with the item's details inside. */
export function writeOutfitCard(pngBytes, item) {
    return insertPngText(pngBytes, CARD_KEYWORD, toBase64Utf8(JSON.stringify(cardPayload(item))));
}

/** The details inside a picked file: { name, description, category, tags }, or null (not a PNG, no chunk, not ours). */
export function readOutfitCard(bytes) {
    try {
        const raw = readPngText(bytes, CARD_KEYWORD);
        if (!raw) return null;
        const payload = JSON.parse(fromBase64Utf8(raw));
        const it = payload?.item;
        if (payload?.spec !== CARD_SPEC || !it || typeof it !== 'object') return null;
        return {
            name: String(it.name || '').trim().slice(0, CARD_NAME_MAX),
            description: String(it.description || '').trim().slice(0, CARD_DESCRIPTION_MAX),
            category: CAT_KEYS.includes(it.category) ? it.category : 'full',
            tags: tagsOf({ tags: it.tags }),
        };
    } catch { return null; }
}

/** A file name for a shared item: letters, digits, `_` and `-` of its name. */
export function cardFileName(name) {
    const safe = String(name || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '_').slice(0, 60);
    return `outfit_${safe || 'item'}.png`;
}
