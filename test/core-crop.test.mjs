import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WHOLE, MIN_SIDE, normalBox, moveBox, resizeBox, isWhole, cropRect } from '../src/core/crop.js';
import { setItemPicture, mayDeleteItemFile } from '../src/core/wardrobe.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('an untouched frame is the whole picture and cuts nothing', () => {
    assert.equal(isWhole(WHOLE), true);
    assert.equal(isWhole(null), true);
    assert.deepEqual(cropRect(WHOLE, 600, 800), { sx: 0, sy: 0, sw: 600, sh: 800 });
    assert.deepEqual(cropRect(null, 600, 800), { sx: 0, sy: 0, sw: 600, sh: 800 });
    assert.equal(isWhole({ x: 0.001, y: 0, w: 0.998, h: 1 }), true, 'a pixel of slack is still whole');
    assert.equal(isWhole({ x: 0, y: 0, w: 0.9, h: 1 }), false);
});

test('a frame becomes whole pixels inside the picture', () => {
    assert.deepEqual(cropRect({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, 600, 800), { sx: 150, sy: 400, sw: 300, sh: 200 });
    const r = cropRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 101, 77);
    assert.ok(r.sx + r.sw <= 101 && r.sy + r.sh <= 77 && r.sw >= 1 && r.sh >= 1);
    assert.deepEqual(cropRect({ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, 1, 1), { sx: 0, sy: 0, sw: 1, sh: 1 }, 'a one-pixel picture stays one pixel');
});

test('dragging the frame keeps its size and stops at the edges', () => {
    const b = { x: 0.2, y: 0.2, w: 0.4, h: 0.3 };
    const m = moveBox(b, 0.1, -0.1);
    near(m.x, 0.3); near(m.y, 0.1); near(m.w, 0.4); near(m.h, 0.3);
    const far = moveBox(b, 5, 5);
    near(far.x, 0.6); near(far.y, 0.7); near(far.w, 0.4); near(far.h, 0.3);
    const back = moveBox(b, -5, -5);
    near(back.x, 0); near(back.y, 0);
});

test('pulling a corner moves that corner only', () => {
    const b = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    const br = resizeBox(b, 'br', 0.1, 0.2);
    near(br.x, 0.2); near(br.y, 0.2); near(br.w, 0.5); near(br.h, 0.6);
    const tl = resizeBox(b, 'tl', 0.1, -0.1);
    near(tl.x, 0.3); near(tl.y, 0.1); near(tl.x + tl.w, 0.6); near(tl.y + tl.h, 0.6);
    const tr = resizeBox(b, 'tr', 9, -9);
    near(tr.y, 0); near(tr.x + tr.w, 1); near(tr.x, 0.2); near(tr.y + tr.h, 0.6);
    const bl = resizeBox(b, 'bl', -9, 9);
    near(bl.x, 0); near(bl.y + bl.h, 1);
});

test('the frame never gets thinner than the smallest side and never turns inside out', () => {
    const b = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    const squeezed = resizeBox(b, 'br', -9, -9);
    near(squeezed.w, MIN_SIDE); near(squeezed.h, MIN_SIDE); near(squeezed.x, 0.2); near(squeezed.y, 0.2);
    const other = resizeBox(b, 'tl', 9, 9);
    near(other.w, MIN_SIDE); near(other.x + other.w, 0.6);
    const junk = normalBox({ x: NaN, y: -3, w: 0, h: 7 });
    assert.ok(junk.x >= 0 && junk.y >= 0 && junk.w >= MIN_SIDE && junk.h <= 1);
});

test('a cropped item points at its new file and loses an inline copy; the old own file may go', () => {
    const w = { items: [{ id: 'a', imagePath: '/user/images/wardrobe_refs/wardrobe_a_1.png', ownFile: true }, { id: 'b', base64: 'AAAA' }] };
    assert.equal(mayDeleteItemFile(w, w.items[0]), true, 'asked before the path changes');
    setItemPicture(w.items[0], '/user/images/wardrobe_refs/wardrobe_a_2.png');
    assert.equal(w.items[0].imagePath, '/user/images/wardrobe_refs/wardrobe_a_2.png');
    setItemPicture(w.items[1], '/user/images/wardrobe_refs/wardrobe_b_2.png');
    assert.deepEqual(w.items[1], { id: 'b', imagePath: '/user/images/wardrobe_refs/wardrobe_b_2.png', ownFile: true });
    const shared = { items: [{ id: 'a', imagePath: '/user/images/wardrobe_refs/x.png', ownFile: true }, { id: 'c', imagePath: '/user/images/wardrobe_refs/x.png' }] };
    assert.equal(mayDeleteItemFile(shared, shared.items[0]), false, 'a file another item shows is kept');
});
