// Pictures on the tavern server and in the browser: upload, load, delete, resize.

import { headers, log } from './host.js';
import { parseImageDataUrl, withImageMime, hasImageSignature, UPLOAD_ALLOWED } from '../core/requests.js';
import { pictureMimeOf } from '../core/wardrobe.js';
import { cropRect } from '../core/crop.js';
import { tr } from '../core/i18n.js';

const IS_IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const FETCH_TIMEOUT = IS_IOS ? 180000 : 300000;

/** The error of a request the person stopped by hand: never retried, shown as «остановлена». */
export const stoppedError = () => Object.assign(new Error('Stopped'), { code: 'stopped' });

/** fetch with a timeout, so a stalled request cannot hang a picture forever. `options.signal` stops it by hand. */
export async function robustFetch(url, options = {}) {
    if (IS_IOS) return await xhrFetch(url, options);
    return await timedFetch(url, options);
}

const NO_BODY = new Set([204, 205, 304]);

/**
 * fetch under one deadline that also covers reading the body: headers that arrived prove nothing about a body
 * that stalls. The answer comes back already read, as an ordinary Response.
 */
export async function timedFetch(url, options = {}, ms = FETCH_TIMEOUT) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    // `options.signal`: the person pressed «Стоп». The request is dropped at once and the error says so.
    const outer = options.signal || null;
    const onStop = () => controller.abort();
    if (outer?.aborted) controller.abort(); else outer?.addEventListener('abort', onStop, { once: true });
    try {
        const r = await fetch(url, { ...options, signal: controller.signal });
        if (r.status < 200 || r.status > 599) return r;
        const body = await r.arrayBuffer();
        return new Response(NO_BODY.has(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers });
    } catch (e) {
        if (outer?.aborted) throw stoppedError();
        if (e.name === 'AbortError') throw new Error(`Request timed out after ${Math.round(ms / 60000)} minutes`);
        throw e;
    } finally { clearTimeout(timer); outer?.removeEventListener('abort', onStop); }
}

// iOS Safari drops long fetches when the tab loses focus; XMLHttpRequest survives better (JSON / text bodies only).
function xhrFetch(url, options = {}) {
    if (typeof FormData !== 'undefined' && options.body instanceof FormData) return fetch(url, options);
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(options.method || 'GET', url);
        xhr.timeout = FETCH_TIMEOUT;
        xhr.responseType = 'text';
        for (const [k, v] of Object.entries(options.headers || {})) xhr.setRequestHeader(k, v);
        xhr.onload = () => resolve({
            ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, statusText: xhr.statusText,
            text: () => Promise.resolve(xhr.responseText), json: () => Promise.resolve(JSON.parse(xhr.responseText)),
        });
        if (options.signal) {
            if (options.signal.aborted) { reject(stoppedError()); return; }
            options.signal.addEventListener('abort', () => { xhr.abort(); reject(stoppedError()); }, { once: true });
        }
        xhr.ontimeout = () => reject(new Error('Request timed out (iOS)'));
        xhr.onerror = () => reject(new Error('Network error (iOS)'));
        xhr.send(options.body || null);
    });
}

export function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

export function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(tr('Картинка не открылась')));
        img.src = src;
    });
}

/** Server path → bare base64, or null. */
export async function loadAsBase64(path) {
    try {
        const r = await fetch(path);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return String(await blobToDataUrl(await r.blob())).split(',')[1] || null;
    } catch (e) { log('WARN', `could not load ${path}: ${e.message}`); return null; }
}

/**
 * Base64 of a portrait or item: its file, or the inline copy older data may carry.
 * null unless the bytes are a picture that really decodes: a path can point at any readable server answer.
 */
export async function refBase64(ref) {
    let b64 = ref?.imagePath ? await loadAsBase64(ref.imagePath) : (ref?.imageBase64 || ref?.imageData || ref?.base64 || null);
    // Older data may carry the inline copy as a whole data URL: the bytes are what follows the comma.
    if (typeof b64 === 'string' && b64.startsWith('data:')) b64 = b64.slice(b64.indexOf(',') + 1);
    if (!b64) return null;
    const mime = pictureMimeOf(b64);
    if (!mime) { log('WARN', `not a picture: ${ref?.imagePath || 'inline copy'}`); return null; }
    try { await loadImage(`data:${mime};base64,${b64}`); } catch { log('WARN', `picture did not decode: ${ref?.imagePath || 'inline copy'}`); return null; }
    return b64;
}

/** Shrink to fit `maxDim` and re-encode; with `box` (shares of the picture) only that piece is kept. Returns bare base64. */
export async function resizeToBase64(src, maxDim = 768, mime = 'image/jpeg', quality = 0.85, box = null) {
    const img = await loadImage(src);
    if (!img.naturalWidth || !img.naturalHeight) throw new Error(tr('Пустая картинка'));
    const { sx, sy, sw, sh } = cropRect(box, img.naturalWidth, img.naturalHeight);
    const k = Math.min(1, maxDim / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const out = c.toDataURL(mime, quality).split(',')[1];
    c.width = c.height = 0;
    return out;
}

/** Save base64 into user/images/<folder>/. Returns the server path. */
export async function uploadImage({ base64, format = 'png', folder, filename }) {
    const r = await robustFetch('/api/images/upload', {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ image: base64, format, ch_name: folder, filename }),
    });
    if (!r.ok) {
        const raw = await r.text().catch(() => '');
        let msg = raw; try { const j = JSON.parse(raw); msg = j.error || j.detail || raw; } catch { /* plain text */ }
        throw new Error(msg || tr(`Не удалось сохранить ({0})`, r.status));
    }
    let path = '';
    try { path = (await r.json())?.path; } catch { /* not JSON: no path */ }
    // An answer without a path must stop here: written into a message it would become src="undefined".
    if (typeof path !== 'string' || !path.trim()) throw new Error(tr('Сервер не вернул путь к сохранённой картинке'));
    return path;
}

export async function deleteImage(path) {
    try {
        const r = await fetch('/api/images/delete', { method: 'POST', headers: headers(), body: JSON.stringify({ path: String(path).replace(/^\//, '') }) });
        return r.ok;
    } catch { return false; }
}

/** false only when the server says the file is gone; a failed request never counts as «missing». */
export async function fileExists(path) {
    try {
        // A short deadline: a check that never answers must not hold a picture's lock (no answer = «exists»).
        const r = await timedFetch(path, { method: 'HEAD' }, 15000);
        return !(r.status === 404 || r.status === 410);
    } catch { return true; }
}

/** A generated picture (data URL) → file in the character's image folder. */
export async function saveGenerated(dataUrl, folder) {
    let parsed = parseImageDataUrl(dataUrl);
    if (!UPLOAD_ALLOWED.has(parsed.normalizedFormat)) {
        const img = await loadImage(dataUrl);
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        parsed = parseImageDataUrl(c.toDataURL('image/png'));
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return await uploadImage({ base64: parsed.base64Data, format: parsed.normalizedFormat, folder: folder || 'generated', filename: `iig_${stamp}` });
}

/** A remote picture URL → data URL. */
export async function urlToDataUrl(url) {
    let r;
    try { r = await timedFetch(url); } catch (e) {
        if (/timed out/i.test(e.message)) throw e;
        // The download was refused (often CORS) while a picture element may still be allowed to show the same address.
        log('WARN', `picture download failed (${e.message}), loading it as a picture`);
        return await imageToDataUrl(url);
    }
    if (!r.ok) throw new Error(tr(`Не удалось скачать картинку ({0})`, r.status));
    // Some proxies send the file without a type; the bytes are still a picture.
    const dataUrl = withImageMime(await blobToDataUrl(await r.blob()));
    // Bytes that do not start like a known picture must at least open as one: a page or an error text is not saved as a file.
    if (!hasImageSignature(dataUrl)) {
        try { await loadImage(dataUrl); } catch { throw new Error(tr('По ссылке пришла не картинка')); }
    }
    return dataUrl;
}

function imageToDataUrl(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const fail = () => { clearTimeout(timer); reject(new Error(tr('Не удалось скачать картинку'))); };
        const timer = setTimeout(() => { img.onload = img.onerror = null; img.src = ''; fail(); }, FETCH_TIMEOUT);
        img.crossOrigin = 'anonymous';
        img.onerror = fail;
        img.onload = () => {
            try {
                const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
                c.getContext('2d').drawImage(img, 0, 0);
                const out = c.toDataURL('image/png');
                clearTimeout(timer);
                resolve(out);
            } catch { fail(); }
        };
        img.src = url;
    });
}

/** Let the person pick one file. Resolves with the File, or null. */
export function pickFile(accept = 'image/*') {
    return new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        if (accept) inp.accept = accept;
        inp.style.display = 'none';
        inp.addEventListener('change', () => { resolve(inp.files?.[0] || null); inp.remove(); });
        inp.addEventListener('cancel', () => { resolve(null); inp.remove(); });
        document.body.appendChild(inp);
        inp.click();
    });
}

/** Let the person pick several files in one visit to the file chooser. Resolves with an array (empty when cancelled). */
export function pickFiles(accept = 'image/*') {
    return new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.multiple = true;
        if (accept) inp.accept = accept;
        inp.style.display = 'none';
        inp.addEventListener('change', () => { resolve([...(inp.files || [])]); inp.remove(); });
        inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });
        document.body.appendChild(inp);
        inp.click();
    });
}

/** Put a text into the clipboard. False when the browser has no such call or refuses. */
export async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function base64ToBlob(b64, mime = 'image/jpeg') {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
}

export function downloadText(filename, text, mime = 'application/json') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Can this page ask the browser for the clipboard's contents (a secure page in a browser that has the call). */
export const canReadClipboard = () => typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';

/** The picture in the clipboard as a Blob; null when it holds none. Throws when the browser refuses to show the clipboard. */
export async function clipboardPicture() {
    for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(t => t.startsWith('image/'));
        if (type) return await item.getType(type);
    }
    return null;
}
