// The windows behind «Выбрать» for vibes and Precise References (files on the server, kept by the nai-vibe plugin).
// Styles and negatives live in styles-window.js, style texts in text-styles-window.js.

import * as nl from '../../nai-library.js';
import { NAI_HOUSE_VIBES } from '../../nai-comics.js';
import { h, select, toggle, switchRow, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, confirmBox, headers } from '../st/host.js';
import { pickFiles } from '../st/files.js';
import { fetchServerVibes, fetchServerRefs, prepareRefFile, NAI_VIBE_API } from '../engine/novelai.js';
import { upsertPreciseRef } from '../core/refs.js';
import { uploadSummary } from '../core/check.js';
import { tr } from '../core/i18n.js';
import { naiVia } from '../core/routes.js';

export { openEntryPicker } from './styles-window.js';
export { openStyleTextPicker } from './text-styles-window.js';

/** Names of the built-in vibes: one of them goes by itself on V4.5 when nothing is ticked and its file is on the server. */
export const HOUSE_VIBE_NAMES = Object.freeze([...new Set([...NAI_HOUSE_VIBES.day, ...NAI_HOUSE_VIBES.night].map(v => v.name))]);

/** Send every picked file with `send(file)`; one line at the end says how many went in and which did not. */
async function uploadAll(files, send) {
    let done = 0;
    const failed = [];
    for (const file of files) {
        try { await send(file); done++; }
        catch (e) { failed.push({ name: file.name, why: String(e?.message || '').slice(0, 80) }); }
    }
    const sum = uploadSummary(done, failed);
    toast(sum.kind, sum.text, failed.length ? 8000 : 2500);
    return done;
}

async function refusal(response) {
    const text = (await response.text().catch(() => '')).trim();
    return new Error(text.slice(0, 80) || tr(`сервер ответил {0}`, response.status));
}

/** Vibe files on the server (nai-vibe plugin): switch, strength, delete, upload. */
export function openVibesPicker(onchange = () => {}) {
    const changed = () => { save(); onchange(); };
    const build = async (body, api) => {
        const s = getSettings();
        body.append(h('p', { class: 'sbi-hint' }, tr('Загружаю список…')));
        const server = await fetchServerVibes();
        body.replaceChildren();
        if (!server) { body.append(h('p', { class: 'sbi-hint warn' }, tr('Вайбы недоступны: на сервере нет плагина nai-vibe.'))); return; }
        // One row per file on the server; the settings keep only the switch and the strength by name.
        const names = new Set(server.map(v => v.name));
        const list = (s.novelaiVibes || []).filter((v, i, all) => names.has(v.name) && all.findIndex(x => x.name === v.name) === i);
        for (const v of server) if (!list.some(x => x.name === v.name)) list.push({ name: v.name, strength: v.strength, enabled: false });
        s.novelaiVibes = list;

        // What really goes: the ticked ones; none ticked: the built-in one, when its file is here; «Без вайбов»: nothing at all.
        const houseHere = HOUSE_VIBE_NAMES.some(n => [...names].some(x => String(x).toLowerCase() === n));
        const state = h('p', { class: 'sbi-hint' });
        const syncState = () => {
            state.textContent = s.novelaiVibesOff === true ? tr('Вайбы не уходят совсем, встроенный тоже.')
                : list.some(v => v.enabled) ? tr('Уходят отмеченные вайбы.')
                    : houseHere ? tr('Ни один не отмечен: уходит встроенный вайб. Чтобы не уходил никакой, включите «Без вайбов».')
                        : tr('Ни один не отмечен, встроенного вайба на сервере нет: вайбы не уходят.');
        };
        const off = switchRow(tr('Без вайбов'), s.novelaiVibesOff === true, (on) => { s.novelaiVibesOff = on; changed(); syncState(); });
        syncState();
        body.append(off, state, h('div', {}, list.map(v => h('div', { class: 'sbi-line' },
            // Ticking a vibe means «send this one»: it takes «Без вайбов» off.
            toggle(v.enabled, (on) => { v.enabled = on; if (on && s.novelaiVibesOff === true) { s.novelaiVibesOff = false; off.querySelector('input').checked = false; } changed(); syncState(); }, v.name),
            h('span', { class: 'sbi-val', style: { flex: '1 1 auto' }, title: (server.find(x => x.name === v.name)?.models || []).join(', ') }, v.name),
            h('input', { class: 'text_pole sbi-in num', type: 'number', min: 0, max: 1, step: 0.05, value: Number(v.strength ?? 0.6), 'aria-label': tr(`Сила: {0}`, v.name), oninput: (e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) { v.strength = Math.min(1, Math.max(0, n)); changed(); } } }),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, v.name), onclick: (ev) => openMenu(ev.currentTarget, [{
                    label: tr('Удалить с сервера'), danger: true, onclick: async () => {
                        if (!(await confirmBox(tr(`Удалить вайб «{0}» с сервера?`, v.name)))) return;
                        await fetch(`${NAI_VIBE_API}/vibes/${encodeURIComponent(v.name)}`, { method: 'DELETE', headers: headers() });
                        s.novelaiVibes = list.filter(x => x !== v); changed(); api.rerender();
                    },
                }]),
            }, '⋯')))));
        if (!list.length) body.append(h('p', { class: 'sbi-hint' }, tr('Пока пусто.')));
        body.append(h('button', {
            type: 'button', class: 'menu_button sbi-btn full', onclick: async () => {
                const files = await pickFiles('.naiv4vibe,application/json');
                if (!files.length) return;
                const done = await uploadAll(files, async (file) => {
                    const r = await fetch(`${NAI_VIBE_API}/vibes`, { method: 'POST', headers: headers(), body: JSON.stringify({ name: file.name, file: await file.text() }) });
                    if (!r.ok) throw await refusal(r);
                });
                if (done) { changed(); api.rerender(); }
            },
        }, tr('＋ Загрузить вайбы (.naiv4vibe)')),
        h('p', { class: 'sbi-hint' }, tr('Можно выбрать несколько файлов сразу.')));
    };
    return openWindow({ id: 'sable_images_picker', title: tr('Вайбы'), build });
}

/** Precise References (V5 through the own account): pictures on the server, paid per picture. */
export function openRefsPicker(onchange = () => {}) {
    const changed = () => { save(); onchange(); };
    const build = async (body, api) => {
        const s = getSettings();
        // Through a proxy there is no list on the server: only the portraits and the worn clothes go, by one switch.
        if (s.apiType === 'novelai' && naiVia(s) === 'proxy') {
            body.append(
                h('div', { class: 'sbi-row wide' }, h('span', {}, tr('Слать портреты и надетую одежду персонажей')), toggle(s.novelaiPortraitRefs === true, (on) => { s.novelaiPortraitRefs = on; changed(); }, tr('Слать портреты и надетую одежду персонажей'))),
                h('p', { class: 'sbi-hint' }, tr('Портрет уходит, когда персонаж назван в блоке картинки. Квоту считает прокси. Если прокси референсы не принимает, картинка рисуется по тексту.')));
            return;
        }
        body.append(h('p', { class: 'sbi-hint' }, tr('Загружаю список…')));
        const server = await fetchServerRefs();
        body.replaceChildren();
        if (!server) { body.append(h('p', { class: 'sbi-hint warn' }, tr('Референсы недоступны: на сервере нет плагина nai-vibe или он старый.'))); return; }
        // With paid pictures off the list can be looked through and set up, and nothing in it is sent.
        if (s.novelaiAllowAnlas !== true) body.append(h('p', { class: 'sbi-hint warn' }, tr('На паузе: платные картинки выключены, поэтому референсы и портреты сейчас не уходят и Anlas не тратятся. Включаются галочкой «Разрешить платные картинки (Anlas)» в «Картинке».')));
        const names = new Set(server.map(v => v.name));
        const list = (s.novelaiPreciseRefs || []).filter((v, i, all) => names.has(v.name) && all.findIndex(x => x.name === v.name) === i);
        for (const v of server) if (!list.some(x => x.name === v.name)) list.push({ name: v.name, type: 'character', strength: 1, sameOutfit: false, enabled: false, thumb: '' });
        s.novelaiPreciseRefs = list;
        body.append(h('div', {}, list.map(v => h('div', { class: 'sbi-line' },
            toggle(v.enabled, (on) => { v.enabled = on; changed(); }, v.name),
            v.thumb ? h('img', { class: 'sbi-thumb', src: v.thumb, alt: '' }) : null,
            h('span', { class: 'sbi-val', style: { flex: '1 1 auto' }, title: v.name }, v.name),
            select(nl.NAI_REF_TYPES.map(t => ({ value: t.v, label: t.n })), v.type || 'character', (val) => { v.type = val; changed(); }, { class: 'text_pole sbi-in kind', 'aria-label': tr(`Что брать: {0}`, v.name) }),
            h('input', { class: 'text_pole sbi-in num', type: 'number', min: 0, max: nl.NAI_REF_MAX_STRENGTH, step: 0.05, value: Number(v.strength ?? 1), 'aria-label': tr(`Сила: {0}`, v.name), oninput: (e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) { v.strength = Math.min(nl.NAI_REF_MAX_STRENGTH, Math.max(0, n)); changed(); } } }),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, v.name), onclick: (ev) => openMenu(ev.currentTarget, [
                    { label: v.sameOutfit ? tr('Одежду с картинки не брать') : tr('Та же одежда, что на картинке'), onclick: () => { v.sameOutfit = !v.sameOutfit; changed(); } },
                    {
                        label: tr('Удалить с сервера'), danger: true, onclick: async () => {
                            if (!(await confirmBox(tr(`Удалить референс «{0}» с сервера?`, v.name)))) return;
                            await fetch(`${NAI_VIBE_API}/refs/${encodeURIComponent(v.name)}`, { method: 'DELETE', headers: headers() });
                            s.novelaiPreciseRefs = list.filter(x => x !== v); changed(); api.rerender();
                        },
                    },
                ]),
            }, '⋯')))));
        if (!list.length) body.append(h('p', { class: 'sbi-hint' }, tr('Пока пусто.')));
        body.append(
            h('button', {
                type: 'button', class: 'menu_button sbi-btn full', onclick: async () => {
                    const files = await pickFiles('image/*');
                    if (!files.length) return;
                    const done = await uploadAll(files, async (file) => {
                        const { image, thumb } = await prepareRefFile(file);
                        const r = await fetch(`${NAI_VIBE_API}/refs`, { method: 'POST', headers: headers(), body: JSON.stringify({ name: file.name, image }) });
                        if (!r.ok) throw await refusal(r);
                        const { name } = await r.json();
                        // Same name as an existing reference: its switch, kind and strength stay, only the thumbnail changes.
                        s.novelaiPreciseRefs = upsertPreciseRef(s.novelaiPreciseRefs, name, thumb);
                    });
                    if (done) { changed(); api.rerender(); }
                },
            }, tr('＋ Загрузить картинки')),
            h('p', { class: 'sbi-hint' }, tr('Можно выбрать несколько файлов сразу.')),
            h('div', { class: 'sbi-row wide' }, h('span', {}, tr('Слать портреты и надетую одежду персонажей')), toggle(s.novelaiPortraitRefs === true, (on) => { s.novelaiPortraitRefs = on; changed(); }, tr('Слать портреты и надетую одежду персонажей'))),
            h('p', { class: 'sbi-hint' }, tr(`Каждая отправленная картинка стоит {0} Anlas. Портрет уходит, когда персонаж назван в блоке картинки.`, nl.NAI_REF_COST)));
    };
    return openWindow({ id: 'sable_images_picker', title: tr('Референсы'), build });
}
