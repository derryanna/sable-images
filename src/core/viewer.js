// The full-screen picture: zoom and pan numbers, swipe reading, the text a picture was drawn from. Pure.

export const ZOOM_MAX = 5;
export const ZOOM_STEP = 2.5;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Keep a view inside its limits. view = { scale, x, y }: the picture box is scaled around the stage's centre and
 * moved by x, y. At scale 1 it sits still; zoomed, it never shows more empty space than the stage has at scale 1.
 */
export function clampView(view, stage) {
    const scale = clamp(Number(view?.scale) || 1, 1, ZOOM_MAX);
    const mx = ((scale - 1) * (Number(stage?.w) || 0)) / 2, my = ((scale - 1) * (Number(stage?.h) || 0)) / 2;
    // "+ 0" turns a negative zero into a plain one.
    return { scale, x: clamp(Number(view?.x) || 0, -mx, mx) + 0, y: clamp(Number(view?.y) || 0, -my, my) + 0 };
}

/** Zoom to `scale` so that the point under the finger stays under it. point = { x, y } from the stage's centre. */
export function zoomAt(view, scale, point, stage) {
    const from = clampView(view, stage);
    const to = clamp(Number(scale) || 1, 1, ZOOM_MAX);
    const k = to / from.scale;
    const px = Number(point?.x) || 0, py = Number(point?.y) || 0;
    return clampView({ scale: to, x: px - (px - from.x) * k, y: py - (py - from.y) * k }, stage);
}

/** A double tap: in when the picture is whole, back out when it is zoomed. */
export function toggleZoom(view, point, stage) {
    return (Number(view?.scale) || 1) > 1.01 ? { scale: 1, x: 0, y: 0 } : zoomAt(view, ZOOM_STEP, point, stage);
}

/** A finger's path over a whole (not zoomed) picture: -1 = previous, 1 = next, 0 = not a swipe. */
export function swipeStep(dx, dy, min = 50) {
    if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
    return dx < 0 ? 1 : -1;
}

/** Index after a step through `count` pictures; the ends do not wrap around. */
export function stepIndex(index, step, count) {
    return clamp((Number(index) || 0) + step, 0, Math.max(0, count - 1));
}

/**
 * The words a picture was drawn from, out of its instruction (an object or its JSON text): the prompt, or a
 * NovelAI block's base followed by one line per character. '' when there is nothing readable.
 */
export function instructionText(instruction) {
    let data = instruction;
    if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return ''; } }
    if (!data || typeof data !== 'object') return '';
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const lines = [text(data.prompt) || text(data.base)];
    for (const c of Array.isArray(data.characters) ? data.characters : []) {
        const who = text(c?.name), what = text(c?.prompt) || text(c);
        if (what) lines.push(who ? `${who}: ${what}` : what);
    }
    return lines.filter(Boolean).join('\n');
}

/** A file name for «save»: the picture's own, or a plain one for a picture that has no file. */
export function downloadName(src) {
    const s = String(src || '');
    if (!s || s.startsWith('data:') || s.startsWith('blob:')) return 'picture.png';
    const tail = s.split(/[?#]/)[0].split('/').pop() || '';
    let name = tail;
    try { name = decodeURIComponent(tail); } catch { /* keep as is */ }
    return /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name || 'picture'}.png`;
}
