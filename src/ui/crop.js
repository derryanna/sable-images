// The crop frame on a picture: drag it, pull its corners. The numbers live in ../core/crop.js.

import { h, openWindow } from './dom.js';
import { WHOLE, moveBox, resizeBox, isWhole, cropRect } from '../core/crop.js';
import { tr } from '../core/i18n.js';

/**
 * A picture with a frame over it and a «Целиком» button under it.
 * Returns { el, box() }: el goes into a window (it keeps its frame when the window is built again),
 * box() is the frame in shares of the picture, the whole picture until the person touches it.
 */
export function cropStage(src) {
    let box = { ...WHOLE }, drag = null;
    const img = h('img', { src, alt: '', draggable: false });
    const shades = [0, 1, 2, 3].map(() => h('div', { class: 'sbi-crop-shade' }));
    const knobs = ['tl', 'tr', 'bl', 'br'].map(k => h('div', { class: `sbi-crop-knob ${k}`, dataset: { k } }));
    const frame = h('div', { class: 'sbi-crop-frame' }, knobs);
    const pic = h('div', { class: 'sbi-crop-pic' }, img, shades, frame);
    const size = h('span', { class: 'sbi-crop-size' });
    const whole = h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { box = { ...WHOLE }; paint(); } }, tr('Целиком'));
    const el = h('div', { class: 'sbi-crop' }, h('div', { class: 'sbi-crop-stage' }, pic), h('div', { class: 'sbi-crop-row' }, size, whole));

    const pc = (v) => `${v * 100}%`;
    function paint() {
        Object.assign(frame.style, { left: pc(box.x), top: pc(box.y), width: pc(box.w), height: pc(box.h) });
        Object.assign(shades[0].style, { left: '0', top: '0', width: '100%', height: pc(box.y) });
        Object.assign(shades[1].style, { left: '0', top: pc(box.y + box.h), width: '100%', height: pc(1 - box.y - box.h) });
        Object.assign(shades[2].style, { left: '0', top: pc(box.y), width: pc(box.x), height: pc(box.h) });
        Object.assign(shades[3].style, { left: pc(box.x + box.w), top: pc(box.y), width: pc(1 - box.x - box.w), height: pc(box.h) });
        const full = isWhole(box);
        whole.disabled = full;
        if (full || !img.naturalWidth) { size.textContent = tr('Вся картинка'); return; }
        const r = cropRect(box, img.naturalWidth, img.naturalHeight);
        size.textContent = tr(`Кусок {0} × {1}`, r.sw, r.sh);
    }

    pic.addEventListener('pointerdown', (e) => {
        const knob = e.target.closest('.sbi-crop-knob');
        const r = pic.getBoundingClientRect();
        if (!r.width || !r.height) return;
        // A tap outside the frame's corners drags the frame itself.
        drag = { k: knob ? knob.dataset.k : 'move', x: e.clientX, y: e.clientY, w: r.width, h: r.height, from: { ...box } };
        try { pic.setPointerCapture(e.pointerId); } catch { /* an old browser: the drag still follows inside the picture */ }
        e.preventDefault();
    });
    pic.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = (e.clientX - drag.x) / drag.w, dy = (e.clientY - drag.y) / drag.h;
        box = drag.k === 'move' ? moveBox(drag.from, dx, dy) : resizeBox(drag.from, drag.k, dx, dy);
        paint();
    });
    const stop = () => { drag = null; };
    pic.addEventListener('pointerup', stop);
    pic.addEventListener('pointercancel', stop);
    img.addEventListener('load', paint);
    paint();

    return { el, box: () => ({ ...box }) };
}

/**
 * A small window with the frame over one picture. Resolves with the frame (shares of the picture)
 * when the person presses the button, or null when the window is closed any other way.
 */
export function askCrop(dataUrl, { title, hint, button }) {
    return new Promise((resolve) => {
        let done = false;
        const crop = cropStage(dataUrl);
        openWindow({
            id: 'sable_images_ask', title,
            build: (body, api) => {
                body.append(h('p', { class: 'sbi-hint' }, hint), crop.el,
                    h('div', { class: 'sbi-actions' }, h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { done = true; api.close(); } }, button)));
            },
            onclose: () => resolve(done ? crop.box() : null),
        });
    });
}
