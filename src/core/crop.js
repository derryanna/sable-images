// The crop frame as numbers: a box in shares of the picture (0..1). Pure.

export const WHOLE = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
/** The smallest side of the frame, as a share of the picture. */
export const MIN_SIDE = 0.08;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);

/** Any box brought back inside the picture, with sides no smaller than `min`. */
export function normalBox(box, min = MIN_SIDE) {
    const w = clamp(num(box?.w, 1), min, 1), h = clamp(num(box?.h, 1), min, 1);
    return { x: clamp(num(box?.x, 0), 0, 1 - w), y: clamp(num(box?.y, 0), 0, 1 - h), w, h };
}

/** The frame dragged as a whole by (dx, dy) shares: it stops at the picture's edges and keeps its size. */
export function moveBox(box, dx, dy) {
    const b = normalBox(box);
    return { ...b, x: clamp(b.x + num(dx, 0), 0, 1 - b.w), y: clamp(b.y + num(dy, 0), 0, 1 - b.h) };
}

/**
 * One corner dragged by (dx, dy) shares; the opposite corner stays where it is.
 * corner = 'tl' | 'tr' | 'bl' | 'br'.
 */
export function resizeBox(box, corner, dx, dy, min = MIN_SIDE) {
    const b = normalBox(box, min);
    let left = b.x, top = b.y, right = b.x + b.w, bottom = b.y + b.h;
    const c = String(corner || 'br');
    if (c[1] === 'l') left = clamp(left + num(dx, 0), 0, right - min); else right = clamp(right + num(dx, 0), left + min, 1);
    if (c[0] === 't') top = clamp(top + num(dy, 0), 0, bottom - min); else bottom = clamp(bottom + num(dy, 0), top + min, 1);
    return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Is the frame the whole picture (nothing to cut)? A pixel or two of slack counts as whole. */
export function isWhole(box) {
    if (!box) return true;
    const b = normalBox(box);
    return b.x < 0.004 && b.y < 0.004 && b.w > 0.992 && b.h > 0.992;
}

/** The frame in whole pixels of a width × height picture: { sx, sy, sw, sh }, never outside it, never empty. */
export function cropRect(box, width, height) {
    const W = Math.max(1, Math.floor(num(width, 1))), H = Math.max(1, Math.floor(num(height, 1)));
    if (isWhole(box)) return { sx: 0, sy: 0, sw: W, sh: H };
    const b = normalBox(box);
    const sx = clamp(Math.round(b.x * W), 0, W - 1), sy = clamp(Math.round(b.y * H), 0, H - 1);
    return { sx, sy, sw: clamp(Math.round(b.w * W), 1, W - sx), sh: clamp(Math.round(b.h * H), 1, H - sy) };
}
