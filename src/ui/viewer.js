// A picture on the whole screen: zoom by double tap, pinch or wheel, drag to move, arrows and swipe to the next one.
// items = [{ src, caption, text, redraw }]: text is a string or a function that gives one (maybe later);
// redraw, when given, draws the picture again and resolves to { items, index } to show afterwards.

import { h, keepDrawers } from './dom.js';
import { clampView, zoomAt, toggleZoom, swipeStep, stepIndex, downloadName } from '../core/viewer.js';
import { tr } from '../core/i18n.js';

const ID = 'sable_images_viewer';
let closeOpen = null;

export function openViewer({ items = [], index = 0 } = {}) {
    closeOpen?.();
    if (!items.length) return;
    let list = items, at = stepIndex(index, 0, list.length);
    let view = { scale: 1, x: 0, y: 0 };
    let busy = false, textTurn = 0;

    const pic = h('img', { class: 'sbi-vpic', alt: '', draggable: false });
    const count = h('span', { class: 'sbi-vcount', 'aria-live': 'polite' });
    const icon = (name, label, onclick) => h('button', { type: 'button', class: 'menu_button sbi-btn icon', title: label, 'aria-label': label, onclick },
        h('i', { class: `fa-solid ${name}`, 'aria-hidden': 'true' }));
    const closeBtn = h('button', { type: 'button', class: 'menu_button sbi-btn icon', title: tr('Закрыть'), 'aria-label': tr('Закрыть'), onclick: () => close() }, '✕');
    const saveBtn = icon('fa-download', tr('Сохранить картинку'), () => save());
    const redoBtn = icon('fa-rotate', tr('Перерисовать эту картинку'), () => redraw());
    const prev = h('button', { type: 'button', class: 'menu_button sbi-btn icon sbi-vnav l', 'aria-label': tr('Предыдущая картинка'), title: tr('Предыдущая картинка'), onclick: () => go(-1) }, '‹');
    const next = h('button', { type: 'button', class: 'menu_button sbi-btn icon sbi-vnav r', 'aria-label': tr('Следующая картинка'), title: tr('Следующая картинка'), onclick: () => go(1) }, '›');
    const stage = h('div', { class: 'sbi-vstage' }, pic, prev, next);
    const caption = h('div', { class: 'sbi-vcap' });
    const text = h('div', { class: 'sbi-vtext' });
    const fold = h('details', { class: 'sbi-vfold' }, h('summary', {}, tr('Описание')), text);
    const root = h('div', { class: 'sbi sbi-viewer', id: ID, role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('Картинка на весь экран') },
        h('div', { class: 'sbi-vhead' }, closeBtn, count, h('span', { class: 'sbi-vgap' }), saveBtn, redoBtn),
        stage, h('div', { class: 'sbi-vfoot' }, caption, fold));

    const box = () => { const r = stage.getBoundingClientRect(); return { r, w: r.width, h: r.height }; };
    const fromCentre = (e, r) => ({ x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) });
    const apply = (v) => {
        view = v;
        pic.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.scale})`;
        stage.classList.toggle('zoomed', v.scale > 1.01);
    };

    function show() {
        const item = list[at];
        apply({ scale: 1, x: 0, y: 0 });
        if (pic.getAttribute('src') !== item.src) pic.setAttribute('src', item.src);
        count.textContent = busy ? tr('Рисую…') : list.length > 1 ? `${at + 1} / ${list.length}` : '';
        prev.hidden = at <= 0;
        next.hidden = at >= list.length - 1;
        redoBtn.hidden = typeof item.redraw !== 'function';
        redoBtn.disabled = busy;
        caption.textContent = item.caption || '';
        caption.hidden = !item.caption;
        // The words may have to be looked up: a slow answer must not land under another picture.
        const turn = ++textTurn;
        const put = (value) => { if (turn !== textTurn) return; text.textContent = value || ''; fold.hidden = !value; };
        const value = typeof item.text === 'function' ? item.text() : item.text;
        if (value && typeof value.then === 'function') { put(''); value.then(put, () => put('')); } else put(value);
    }

    function go(step) {
        const to = stepIndex(at, step, list.length);
        if (to === at) return;
        at = to;
        show();
    }

    function save() {
        const src = list[at].src;
        const a = h('a', { href: src, download: downloadName(src), style: { display: 'none' } });
        document.body.append(a);
        a.click();
        a.remove();
    }

    async function redraw() {
        const item = list[at];
        if (busy || typeof item.redraw !== 'function') return;
        busy = true;
        show();
        try {
            const after = await item.redraw();
            if (after?.items?.length) { list = after.items; at = stepIndex(after.index ?? at, 0, list.length); }
        } finally {
            busy = false;
            if (root.isConnected) show();
        }
    }

    // ── fingers and mouse ──
    const fingers = new Map();
    let start = null, pinch = null, pinched = false, lastTap = null;
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    const middle = () => { const [a, b] = [...fingers.values()]; return { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }; };
    stage.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        try { stage.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 1) { start = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; pinched = false; }
        if (fingers.size === 2) { pinch = { spread: spread(), scale: view.scale }; pinched = true; }
    });
    stage.addEventListener('pointermove', (e) => {
        if (!fingers.has(e.pointerId)) return;
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const { r, w, h: hh } = box();
        if (fingers.size === 2 && pinch) apply(zoomAt(view, pinch.scale * (spread() / pinch.spread), fromCentre(middle(), r), { w, h: hh }));
        else if (fingers.size === 1 && start && !pinched && view.scale > 1.01) apply(clampView({ scale: view.scale, x: start.vx + e.clientX - start.x, y: start.vy + e.clientY - start.y }, { w, h: hh }));
    });
    const lift = (e) => {
        if (!fingers.has(e.pointerId)) return;
        fingers.delete(e.pointerId);
        if (fingers.size < 2) pinch = null;
        if (fingers.size || !start) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        const was = start;
        start = null;
        if (pinched || e.type === 'pointercancel') return;
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
            const now = Date.now();
            if (lastTap && now - lastTap.t < 320 && Math.hypot(was.x - lastTap.x, was.y - lastTap.y) < 40) {
                const { r, w, h: hh } = box();
                lastTap = null;
                apply(toggleZoom(view, fromCentre(e, r), { w, h: hh }));
            } else lastTap = { t: now, x: was.x, y: was.y };
            return;
        }
        if (view.scale <= 1.01) { const step = swipeStep(dx, dy); if (step) go(step); }
    };
    stage.addEventListener('pointerup', lift);
    stage.addEventListener('pointercancel', lift);
    stage.addEventListener('wheel', (e) => {
        e.preventDefault();
        const { r, w, h: hh } = box();
        apply(zoomAt(view, view.scale * (e.deltaY < 0 ? 1.25 : 0.8), fromCentre(e, r), { w, h: hh }));
    }, { passive: false });

    // ── closing: ✕, Escape, the phone's Back ──
    const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
        else if (e.key === 'ArrowLeft') go(-1);
        else if (e.key === 'ArrowRight') go(1);
    };
    const mark = `sbi-viewer-${Date.now()}`;
    let pushed = false;
    const onBack = () => close(true);
    function close(byBack = false) {
        if (closeOpen !== close) return;
        closeOpen = null;
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('popstate', onBack);
        root.remove();
        // Take our own step out of the history, so Back does not need a second press later.
        try { if (pushed && !byBack && history.state?.sbiViewer === mark) history.back(); } catch { /* no history here */ }
    }
    closeOpen = close;

    document.body.append(keepDrawers(root));
    document.addEventListener('keydown', onKey, true);
    try { history.pushState({ ...(history.state || {}), sbiViewer: mark }, ''); pushed = true; window.addEventListener('popstate', onBack); } catch { /* no history here */ }
    show();
    closeBtn.focus({ preventScroll: true });
    return { close };
}
