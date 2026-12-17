import { tr } from '../core/i18n.js';
import { cat } from './cat.js';
// Small DOM helpers shared by the three screens. No innerHTML with data: text always goes in as text nodes.

/** h('div', { class: 'x', onclick: fn, dataset: { a: 1 } }, child, 'text', [more]) */
export function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k in el && k !== 'list' && k !== 'type') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
        else el.setAttribute(k, v === true ? '' : v);
    }
    append(el, children);
    return el;
}

function append(el, children) {
    for (const c of children.flat(Infinity)) {
        if (c === undefined || c === null || c === false) continue;
        el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
}

/** A <select> from [{ value, label, disabled }] with `value` selected. */
export function select(options, value, onchange, attrs = {}) {
    const el = h('select', { class: 'text_pole sbi-in', ...attrs });
    for (const o of options) el.appendChild(h('option', { value: o.value, disabled: o.disabled, selected: String(o.value) === String(value) }, o.label));
    el.addEventListener('change', () => onchange(el.value, el));
    return el;
}

/** Buttons side by side, one of them on. */
export function seg(options, value, onpick, attrs = {}) {
    return h('div', { class: 'sbi-seg', role: 'group', ...attrs }, options.map(o =>
        h('button', { type: 'button', class: `menu_button${String(o.value) === String(value) ? ' on' : ''}`, 'aria-pressed': String(o.value) === String(value) ? 'true' : 'false', onclick: () => onpick(o.value) }, o.label)));
}

/** The tavern's own checkbox. */
export function toggle(checked, onchange, label = '') {
    const input = h('input', { type: 'checkbox', checked: !!checked, 'aria-label': label, onchange: () => onchange(input.checked) });
    return input;
}

export function chip(label, on, onclick, attrs = {}) {
    return h('button', { type: 'button', class: `menu_button sbi-chip${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick, ...attrs }, label);
}

export function row(label, control, extra = null, attrs = {}) {
    return h('div', { class: `sbi-row${extra ? ' pick' : ''}`, ...attrs }, h('label', { class: 'sbi-k' }, label), control, extra);
}

/** A sentence with the tavern's own checkbox in front of it. */
export function switchRow(text, checked, onchange) {
    const input = h('input', { type: 'checkbox', checked: !!checked, onchange: () => onchange(input.checked) });
    return h('label', { class: 'checkbox_label sbi-check' }, input, h('span', {}, text));
}

/** A folding card. `openSet` remembers which cards are open across re-renders. */
export function card(id, title, summary, body, openSet) {
    const el = h('details', { class: 'sbi-card', open: openSet.has(id), dataset: { card: id } },
        h('summary', {}, h('span', { class: 'sbi-t' }, title), h('span', { class: 'sbi-s' }, summary)),
        h('div', { class: 'sbi-body' }, body));
    el.addEventListener('toggle', () => { if (el.open) openSet.add(id); else openSet.delete(id); openSet.persist?.(); });
    return el;
}

/** A Set of open card ids kept in localStorage. */
export function persistedSet(key, initial = []) {
    let values = initial;
    try { const raw = localStorage.getItem(key); if (raw) values = JSON.parse(raw); } catch { /* keep initial */ }
    const set = new Set(Array.isArray(values) ? values : initial);
    set.persist = () => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* private mode */ } };
    return set;
}

// ── windows ──

/**
 * The tavern closes its open drawers on any press outside them, and our windows sit on the page itself, outside the
 * Extensions drawer: a tap in a window would close the panel it was opened from. The press stays inside our layer.
 */
export function keepDrawers(el) {
    for (const type of ['mousedown', 'touchstart']) el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    return el;
}

/**
 * A window over the page: wardrobe, portraits, pickers. One per id.
 * build(body, api) fills it; api.close() closes it, api.rerender() runs build again.
 * `menu` = () => [{ label, onclick }] for the ⋯ button in the title row.
 * `actions` = [{ icon, label, onclick }]: icon buttons in the title row, in front of ⋯.
 * `help` = a few lines about this window: a «?» in the title row shows them under it, a second tap hides them.
 * `helpMore` = what «Подробнее…» in that box does (it opens the library page about this window).
 */
export function openWindow({ id, title, build, menu = null, onclose = null, actions = null, help = null, helpMore = null }) {
    document.getElementById(id)?.remove();
    const body = h('div', { class: 'sbi-winbody' });
    const api = {
        close() { overlay.remove(); document.removeEventListener('keydown', onKey); onclose?.(); },
        rerender() { const top = body.scrollTop; body.replaceChildren(); build(body, api); body.scrollTop = top; },
    };
    // Escape closes the window on top only: a window opened over another one (the library over the wardrobe) leaves it be.
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.sbi-menu') && [...document.querySelectorAll('.sbi-overlay')].pop() === overlay) api.close(); };
    const head = h('div', { class: 'sbi-winhead' }, h('b', {}, title),
        (actions || []).filter(Boolean).map(a => h('button', { type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': a.label, title: a.label, onclick: () => a.onclick(api) },
            h('i', { class: `fa-solid ${a.icon}`, 'aria-hidden': 'true' }))),
        help?.length ? h('button', { type: 'button', class: 'menu_button sbi-btn ghost sbi-helpbtn', 'aria-label': tr('Что здесь'), title: tr('Что здесь'), 'aria-expanded': 'false', onclick: (e) => toggleHelp(e.currentTarget, help, helpMore) }, '?') : null,
        menu ? h('button', { type: 'button', class: 'menu_button sbi-btn ghost', 'aria-label': tr('Ещё'), title: tr('Ещё'), onclick: (e) => openMenu(e.currentTarget, menu(api)) }, '⋯') : null,
        h('button', { type: 'button', class: 'menu_button sbi-btn ghost', 'aria-label': tr('Закрыть'), title: tr('Закрыть'), onclick: () => api.close() }, '✕'));
    // The dimmed part closes the window only when the press began there too: a text selection dragged out of a field
    // and let go outside the window ends as a click on the dimmed part, and the window with its typed text would go.
    let pressedOutside = false;
    const overlay = h('div', {
        class: 'sbi sbi-overlay', id,
        onpointerdown: (e) => { pressedOutside = e.target === overlay; },
        onclick: (e) => { if (e.target === overlay && pressedOutside) api.close(); pressedOutside = false; },
    },
        h('div', { class: 'sbi-win', role: 'dialog', 'aria-label': title }, head, body));
    document.body.appendChild(keepDrawers(overlay));
    document.addEventListener('keydown', onKey);
    build(body, api);
    return api;
}

/** The box behind a window's «?»: the helper's face and a few fixed lines, between the title row and the body. */
function toggleHelp(button, lines, more = null) {
    const win = button.closest('.sbi-win');
    const open = win.querySelector(':scope > .sbi-helpbox');
    button.setAttribute('aria-expanded', open ? 'false' : 'true');
    if (open) { open.remove(); return; }
    const box = h('div', { class: 'sbi-helpbox', role: 'note' }, cat('hello'),
        h('div', { class: 'sbi-helper-main' }, h('ul', {}, lines.map(line => h('li', {}, line))),
            h('div', { class: 'sbi-helper-foot' },
                more ? h('button', { type: 'button', class: 'menu_button sbi-btn sbi-helpmore', onclick: () => more() }, tr('Подробнее…')) : null,
                h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { box.remove(); button.setAttribute('aria-expanded', 'false'); button.focus(); } }, tr('Понятно')))));
    win.querySelector(':scope > .sbi-winhead').after(box);
}

/** A small menu under a button: [{ label, onclick, danger }]. Closes on any tap. */
export function openMenu(anchor, items) {
    document.querySelector('.sbi-menu')?.remove();
    const menu = h('div', { class: 'sbi sbi-menu', role: 'menu' }, items.filter(Boolean).map(it =>
        h('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', onclick: () => { close(); it.onclick(); } }, it.label)));
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
    const outside = (e) => { if (!menu.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.body.appendChild(keepDrawers(menu));
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
    const top = r.bottom + 4 + mh > window.innerHeight - 8 ? Math.max(8, r.top - mh - 4) : r.bottom + 4;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
    return menu;
}

/**
 * A line at the lower edge of a window, with one button: «X is now in the row · Undo». It stays through rebuilds of
 * the window's body and goes by itself after a few seconds, on its button, or with the window. `body` = the window's body.
 */
export function windowNote(body, text, { action = '', onaction = null, ms = 7000 } = {}) {
    const win = body?.closest?.('.sbi-win');
    if (!win) return null;
    win.querySelector(':scope > .sbi-winnote')?.remove();
    const note = h('div', { class: 'sbi-winnote', role: 'status' }, h('span', {}, text),
        action ? h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { note.remove(); onaction?.(); } }, action) : null);
    win.append(note);
    setTimeout(() => note.remove(), ms);
    return note;
}

/**
 * A bar that stays at the lower edge of a window while something lasts (a style being tried on): it survives rebuilds
 * of the body. Call it again with the new content, or with nothing to take it away. `body` = the window's body.
 */
export function windowBar(body, ...content) {
    const win = body?.closest?.('.sbi-win');
    if (!win) return null;
    win.querySelector(':scope > .sbi-winbar')?.remove();
    const parts = content.flat(Infinity).filter(Boolean);
    if (!parts.length) return null;
    const bar = h('div', { class: 'sbi-winbar', role: 'status' }, parts);
    win.append(bar);
    return bar;
}
