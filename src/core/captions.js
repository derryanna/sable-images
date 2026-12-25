// Style name under a picture. Pure.
// The names live in the chat's metadata as { picture file name: style name }, outside the message text, under the
// key SLAY Images used: pictures drawn there keep their captions here.

export const STYLE_META_KEY = 'slay_image_styles';

/** File name of a picture path or URL, decoded; '' when there is none. */
export function imageFileKey(src) {
    const tail = String(src || '').split(/[?#]/)[0].split('/').pop() || '';
    try { return decodeURIComponent(tail); } catch { return tail; }
}

/** Remember which style a saved picture was drawn with. Returns true when something was written. */
export function rememberStyle(meta, path, label) {
    const key = imageFileKey(path), text = String(label || '').trim();
    if (!meta || typeof meta !== 'object' || !key || !text) return false;
    const map = meta[STYLE_META_KEY] && typeof meta[STYLE_META_KEY] === 'object' ? meta[STYLE_META_KEY] : (meta[STYLE_META_KEY] = {});
    map[key] = text.slice(0, 140);
    return true;
}

export function styleLabelFor(meta, src) {
    const key = imageFileKey(src);
    return key ? String(meta?.[STYLE_META_KEY]?.[key] || '') : '';
}

// The name of the negative a picture was drawn with: { picture file name: name }, next to the style names.
export const NEGATIVE_META_KEY = 'sable_image_negatives';

export function rememberNegative(meta, path, label) {
    const key = imageFileKey(path), text = String(label || '').trim();
    if (!meta || typeof meta !== 'object' || !key || !text) return false;
    const map = meta[NEGATIVE_META_KEY] && typeof meta[NEGATIVE_META_KEY] === 'object' ? meta[NEGATIVE_META_KEY] : (meta[NEGATIVE_META_KEY] = {});
    map[key] = text.slice(0, 140);
    return true;
}

export function negativeLabelFor(meta, src) {
    const key = imageFileKey(src);
    return key ? String(meta?.[NEGATIVE_META_KEY]?.[key] || '') : '';
}

// The CFG a picture was really drawn with (the style's own or the general one): { picture file name: number }.
export const CFG_META_KEY = 'sable_image_cfg';

export function rememberCfg(meta, path, scale) {
    const key = imageFileKey(path), n = Number(scale);
    if (!meta || typeof meta !== 'object' || !key || scale == null || scale === '' || !Number.isFinite(n) || n < 0) return false;
    const map = meta[CFG_META_KEY] && typeof meta[CFG_META_KEY] === 'object' ? meta[CFG_META_KEY] : (meta[CFG_META_KEY] = {});
    map[key] = Math.round(n * 100) / 100;
    return true;
}

/** The CFG stored for a picture, or null when none was. */
export function cfgFor(meta, src) {
    const key = imageFileKey(src);
    const n = key ? meta?.[CFG_META_KEY]?.[key] : null;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** The line under a picture: the style, the negative and the CFG, each when known. '' when none is. */
export function pictureCaption(meta, src) {
    const style = styleLabelFor(meta, src), negative = negativeLabelFor(meta, src), cfg = cfgFor(meta, src);
    return [style ? `\u{1F3A8} ${style}` : '', negative ? `\u{1F6AB} ${negative}` : '', cfg == null ? '' : `CFG ${cfg}`].filter(Boolean).join(' \u00B7 ');
}

// Which portraits went with a picture: { picture file name: [[name, code], …] }, next to the style names.
// Only names and short codes are kept (see PORTRAIT_CODES in refs.js).
export const PORTRAITS_META_KEY = 'sable_image_portraits';
const PORTRAITS_MAX = 20;

/** Remember what happened to each portrait when this picture was drawn. Returns true when something was written. */
export function rememberPortraits(meta, path, report) {
    const key = imageFileKey(path);
    const rows = (Array.isArray(report) ? report : [])
        .filter(r => r && String(r.name || '').trim() && typeof r.code === 'string')
        .slice(0, PORTRAITS_MAX)
        .map(r => [String(r.name).trim().slice(0, 40), r.code.slice(0, 12)]);
    if (!meta || typeof meta !== 'object' || !key || !rows.length) return false;
    const map = meta[PORTRAITS_META_KEY] && typeof meta[PORTRAITS_META_KEY] === 'object' ? meta[PORTRAITS_META_KEY] : (meta[PORTRAITS_META_KEY] = {});
    map[key] = rows;
    return true;
}

/** [{ name, code }] stored for a picture; [] when nothing was. */
export function portraitsFor(meta, src) {
    const key = imageFileKey(src);
    const rows = key ? meta?.[PORTRAITS_META_KEY]?.[key] : null;
    return (Array.isArray(rows) ? rows : [])
        .filter(r => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string')
        .map(([name, code]) => ({ name, code }));
}
