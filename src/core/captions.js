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
