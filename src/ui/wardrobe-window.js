// Screen 2: the wardrobe window.

import { h, seg, chip, openWindow, openMenu, select } from './dom.js';
import { ctx, getSettings, save, toast, askText, confirmBox, charName, userName } from '../st/host.js';
import { pickFile, blobToDataUrl, resizeToBase64, uploadImage, deleteImage, refBase64 } from '../st/files.js';
import * as W from '../core/wardrobe.js';
import { WARDROBE_VIEWS } from '../core/settings.js';
import { slayImagePaths } from '../core/migrate.js';
import { describeOutfit, describeProblem, updateOutfitInjection } from '../engine/wardrobe-run.js';
import { cropStage, askCrop } from './crop.js';
import { openCharacters } from './characters-window.js';
import { isWhole } from '../core/crop.js';
import { openViewer } from './viewer.js';
import { tr } from '../core/i18n.js';

const WAND_ID = 'sable_images_wand';
let who = 'bot';
let category = 'all';
// What is typed into the search field; emptied each time the window opens.
let query = '';
let afterChange = () => {};

const CHIPS = [{ value: 'all', label: tr('Всё') }, ...W.CAT_KEYS.map(k => ({ value: k, label: W.CATEGORIES[k] })), { value: 'fav', label: '★' }];

function changed() {
    save();
    updateOutfitInjection();
    syncWandBadge();
    afterChange();
}

/** The small number on the chat-bar button: how many things are on in this chat. Gone at zero. */
function syncWandBadge() {
    const btn = document.getElementById(WAND_ID);
    if (!btn || !btn.classList.contains('fa-shirt')) return;
    const n = W.wornCount(getSettings().wardrobe, charName());
    let badge = btn.querySelector('.sbi-badge');
    if (!n) { badge?.remove(); btn.title = tr('Гардероб'); return; }
    if (!badge) badge = btn.appendChild(h('span', { class: 'sbi-badge', 'aria-hidden': 'true' }));
    badge.textContent = String(n);
    btn.title = tr(`Гардероб · надето: {0}`, n);
}

/** Ask for the category of a new picture with a small window; resolves with a key or null. */
function askCategory(current = 'full') {
    return new Promise((resolve) => {
        let picked = null;
        openWindow({
            id: 'sable_images_ask', title: tr('Что это?'),
            build: (body, api) => {
                body.append(h('div', { class: 'sbi-chips' }, W.CAT_KEYS.map(k => chip(W.CATEGORIES[k], k === current, () => { picked = k; api.close(); }))));
            },
            onclose: () => resolve(picked),
        });
    });
}

/**
 * One window for a new picture: which piece of it to keep, its name, what it is and whose it is.
 * Resolves with { category, owner, box, name } (box = the frame in shares of the picture) or null when closed.
 */
function askNewItem(currentCategory, dataUrl, fileStem = '') {
    return new Promise((resolve) => {
        let cat = currentCategory, owner = W.ownerForTab(who, charName()), done = false;
        // Made once: the window is built again on every chip tap and the frame and the typed name must stay as the person left them.
        const crop = cropStage(dataUrl);
        // Not focused by itself: on a phone the keyboard would cover the picture.
        const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: fileStem, 'aria-label': tr('Название'), autocomplete: 'off', maxLength: 80 });
        openWindow({
            id: 'sable_images_ask', title: tr('Новая вещь'),
            // The same «save» in the title row: on a phone the button under the form is below the screen's edge.
            actions: [{ icon: 'fa-check', label: tr('Сохранить'), onclick: (api) => { done = true; api.close(); } }],
            build: (body, api) => {
                body.append(
                    h('p', { class: 'sbi-hint' }, tr('Что оставить? Потяните за угол рамки; не трогайте, и вещь уйдёт целиком.')),
                    crop.el,
                    h('p', { class: 'sbi-hint' }, tr('Название:')),
                    name,
                    h('p', { class: 'sbi-hint' }, tr('Что это?')),
                    h('div', { class: 'sbi-chips' }, W.CAT_KEYS.map(k => chip(W.CATEGORIES[k], k === cat, () => { cat = k; api.rerender(); }))),
                    h('p', { class: 'sbi-hint' }, tr('Чья?')),
                    h('div', { class: 'sbi-chips' }, W.ownerChoices({ owner }, { charName: charName(), userName: userName() }).map(c => chip(c.label, c.on, () => { owner = c.value; api.rerender(); }))),
                    h('div', { class: 'sbi-actions' }, h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { done = true; api.close(); } }, tr('Сохранить'))));
            },
            onclose: () => resolve(done ? { category: cat, owner, box: crop.box(), name: name.value.trim() } : null),
        });
    });
}

/** Ask whose an item is; resolves with the owner value ('' = shared) or null. */
function askOwner(item) {
    return new Promise((resolve) => {
        let picked = null;
        openWindow({
            id: 'sable_images_ask', title: tr('Чья вещь?'),
            build: (body, api) => {
                body.append(h('div', { class: 'sbi-chips' }, W.ownerChoices(item, { charName: charName(), userName: userName() }).map(c => chip(c.label, c.on, () => { picked = c.value; api.close(); }))),
                    h('p', { class: 'sbi-hint' }, tr('Общая вещь видна у всех. Своя видна только на вкладке хозяина.')));
            },
            onclose: () => resolve(picked),
        });
    });
}

/** Cut a wardrobe item's picture down to a piece of it: a new file takes the place of the old one. */
async function cropItem(item, api) {
    const s = getSettings(), w = s.wardrobe;
    const before = await refBase64(item);
    if (!before) { toast('warning', tr('Картинка этой вещи не открылась')); return; }
    const dataUrl = `data:${W.pictureMimeOf(before) || 'image/png'};base64,${before}`;
    const box = await askCrop(dataUrl, { title: tr('Обрезать'), hint: tr('Потяните за угол рамки. В гардеробе останется только то, что внутри.'), button: tr('Обрезать') });
    if (!box || isWhole(box)) return;
    try {
        const base64 = await resizeToBase64(dataUrl, w.maxDimension || 512, 'image/png', undefined, box);
        const safe = (item.name || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);
        const imagePath = await uploadImage({ base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_${safe}_${Date.now()}` });
        // The old file goes only when this extension wrote it for this item and nothing else points at it.
        const oldPath = W.mayDeleteItemFile(w, item, slayImagePaths(ctx().extensionSettings)) ? W.canonicalWardrobePath(item.imagePath) : '';
        W.setItemPicture(item, imagePath);
        changed(); api.rerender();
        if (oldPath) await deleteImage(oldPath);
    } catch (e) { toast('error', tr(`Не получилось обрезать: {0}`, e.message), 6000); return; }
    // Asking makes sense only when a model for descriptions is chosen; otherwise the old text simply stays.
    if (describeProblem(s)) return;
    if (!(await confirmBox(tr(`Описать «{0}» заново по обрезанной картинке?`, item.name || tr('вещь'))))) return;
    if ((await describeItem(item)) === null) return;
    changed(); api.rerender(); toast('success', tr('Описание обновлено'), 2000);
}

/** The model's text for an item's picture, written nowhere: { text, name } or null when it failed. */
async function draftDescription(item, { silent = false } = {}) {
    const base64 = await refBase64(item);
    if (!base64) { if (!silent) toast('warning', tr('Картинка этой вещи не открылась')); return null; }
    return (await describeOutfit(base64, item.category)) || null;
}

/** Describe an item from its picture. Returns the model's suggested name ('' when none), or null when it failed. */
async function describeItem(item, opts = {}) {
    const answer = await draftDescription(item, opts);
    if (!answer) return null;
    item.description = answer.text;
    return answer.name || '';
}

/** Before wearing an item with no description: «describe it now» / «wear it anyway». Resolves 'describe', 'wear' or null. */
function askDescribeFirst(item) {
    return new Promise((resolve) => {
        let picked = null;
        const pick = (v, api) => { picked = v; api.close(); };
        openWindow({
            id: 'sable_images_ask', title: tr('У вещи нет описания'),
            build: (body, api) => {
                body.append(h('p', { class: 'sbi-hint' }, tr(`Без описания «{0}» не попадёт в заметку для модели чата.`, item.name || tr('вещь'))),
                    h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => pick('describe', api) }, tr('Описать сейчас')),
                    h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => pick('wear', api) }, tr('Надеть так')));
            },
            onclose: () => resolve(picked),
        });
    });
}

async function addPicture(api) {
    const cn = charName();
    const file = await pickFile('image/*');
    if (!file) return;
    // Read the bytes now: on Android the picked file can expire while the questions below are open.
    let dataUrl;
    try { dataUrl = await blobToDataUrl(file); } catch { toast('error', tr('Файл не прочитался: выберите его ещё раз'), 6000); return; }
    const s = getSettings(), w = s.wardrobe;
    const fileStem = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    const picked = await askNewItem(W.CAT_KEYS.includes(category) ? category : 'full', dataUrl, fileStem);
    if (!picked) return;
    const cat = picked.category, name = picked.name;
    try {
        const base64 = await resizeToBase64(dataUrl, w.maxDimension || 512, 'image/png', undefined, picked.box);
        const safe = (name || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);
        const imagePath = await uploadImage({ base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_${safe}_${Date.now()}` });
        const item = W.addItem(w, { name, category: cat, imagePath });
        item.ownFile = true;
        if (picked.owner) W.setOwner(w, item.id, picked.owner);
        changed(); api.rerender();
        // Describe right away when the person wants it and a model is chosen; otherwise the item simply has no text yet.
        // The model's short name replaces the file name the field was prefilled with, not a name typed in.
        const suggested = W.shouldAutoDescribe(w, describeProblem(s)) ? await describeItem(item, { silent: true }) : null;
        if (suggested !== null) { item.name = W.nameForNewItem({ typed: name, fileStem, suggested }) || item.name; changed(); api.rerender(); }
        else if (w.autoDescribe !== false && !w.describeProfileId) toast('info', tr('Вещь добавлена без описания: профиль для описаний не выбран (настройки, «Гардероб»).'), 5000);
        if (!cn) toast('info', tr('Вещь добавлена. Чтобы надеть её, откройте чат с персонажем.'), 4000);
    } catch (e) { toast('error', tr(`Не получилось добавить: {0}`, e.message), 6000); }
}

async function importItems(api) {
    const file = await pickFile('.json,application/json');
    if (!file) return;
    try {
        const data = JSON.parse(await file.text());
        const incoming = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : null;
        if (!incoming) throw new Error(tr('в файле нет списка вещей'));
        const w = getSettings().wardrobe;
        let added = 0, skipped = 0;
        for (const raw of incoming) {
            if (!raw || typeof raw !== 'object') continue;
            // Only a wardrobe picture path is taken as it is: any other path could point at any file on the server.
            const path = raw.imagePath ? W.canonicalWardrobePath(raw.imagePath) : '';
            if (!path && !raw.base64) { if (raw.imagePath) skipped++; continue; }
            if (raw.id && w.items.some(o => o.id === raw.id)) continue;
            const item = W.addItem(w, { name: raw.name, category: raw.category, imagePath: path, description: String(raw.description || '') });
            if (!path) {
                item.imagePath = await uploadImage({ base64: raw.base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_import_${item.id}` });
                item.ownFile = true;
            }
            if (raw.favourite) item.favourite = true;
            if (typeof raw.owner === 'string' && raw.owner.trim()) item.owner = raw.owner.trim();
            added++;
        }
        changed(); api.rerender();
        toast('success', tr(`Добавлено вещей: {0}{1}`, added, skipped ? tr(`. Пропущено (чужой путь к картинке): {0}`, skipped) : ''));
    } catch (e) { toast('error', tr(`Файл не подошёл: {0}`, e.message), 6000); }
}

function itemMenu(item, api) {
    const w = getSettings().wardrobe;
    return [
        {
            label: tr('Описание'), onclick: async () => {
                const text = await askText(tr(`Описание «{0}» (английский, 1–3 предложения):`, item.name), item.description || '', { rows: 5 });
                if (text === null) return;
                item.description = text.trim(); changed(); api.rerender();
            },
        },
        {
            label: tr('Описать заново по картинке'), onclick: async () => {
                const answer = await draftDescription(item);
                if (!answer) return;
                // The new text is shown first: it replaces the old one only when the person saves it.
                const text = await askText(tr(`Новое описание «{0}». Можно поправить. «Отмена» оставит старое.`, item.name || tr('вещь')), answer.text, { rows: 5 });
                if (text === null || !text.trim()) return;
                item.description = text.trim();
                changed(); api.rerender(); toast('success', tr('Описание обновлено'), 2000);
                // The model's name is only offered: the person keeps the old one with «Отмена».
                const offer = W.renameOffer(item, answer.name || '');
                if (!offer) return;
                const picked = await askText(tr(`Новое название? «Отмена» оставит «{0}».`, item.name), offer);
                if (picked === null || !picked.trim()) return;
                item.name = picked.trim(); changed(); api.rerender();
            },
        },
        W.itemSrc(item) ? { label: tr('Посмотреть фото'), onclick: () => openViewer({ items: [{ src: W.itemSrc(item), caption: item.name || '', text: item.description || '' }] }) } : null,
        W.itemSrc(item) ? { label: tr('Обрезать'), onclick: () => cropItem(item, api) } : null,
        {
            label: tr('Переименовать'), onclick: async () => {
                const name = await askText(tr('Название:'), item.name || '');
                if (name === null || !name.trim()) return;
                item.name = name.trim(); changed(); api.rerender();
            },
        },
        {
            label: tr(`Раздел: {0}`, W.CATEGORIES[item.category] || W.CATEGORIES.full), onclick: async () => {
                const cat = await askCategory(item.category || 'full');
                if (!cat || cat === item.category) return;
                // Take it off everyone first: the slot it sits in belongs to the old section.
                for (const co of Object.values(w.activeOutfits || {})) for (const fig of W.WHO) for (const k of W.CAT_KEYS) if (co?.[fig]?.[k] === item.id) co[fig][k] = null;
                item.category = cat; changed(); api.rerender();
            },
        },
        {
            label: tr(`Чья: {0}`, W.ownerLabel(item, { userName: userName() })), onclick: async () => {
                const owner = await askOwner(item);
                if (owner === null || owner === W.ownerOf(item)) return;
                W.setOwner(w, item.id, owner); changed(); api.rerender();
            },
        },
        { label: item.favourite ? tr('Убрать из ★') : tr('★ В избранное'), onclick: () => { item.favourite = !item.favourite; changed(); api.rerender(); } },
        { label: item.hidden ? tr('Показывать') : tr('Скрыть'), onclick: () => { item.hidden = !item.hidden; changed(); api.rerender(); } },
        {
            label: tr('Удалить'), danger: true, onclick: async () => {
                if (!(await confirmBox(tr(`Удалить «{0}» из гардероба?`, item.name)))) return;
                const removed = W.removeItem(w, item.id);
                // The file goes too only when this extension wrote it for this item and nothing else (any spelling) points at it.
                if (W.mayDeleteItemFile(w, removed, slayImagePaths(ctx().extensionSettings))) await deleteImage(W.canonicalWardrobePath(removed.imagePath));
                changed(); api.rerender();
            },
        },
    ];
}

/** Bottom of the window: the outfit text the model gets for the figure of the open tab. '' when nothing is worn (it goes into a native append). */
function sentBox(w, cn, worn) {
    if (!worn.length) return '';
    const text = W.buildDescription(w, cn, who);
    return h('div', { class: 'sbi-sent' }, h('div', { class: 'sbi-k' }, tr('Уходит в модель:')),
        h('div', {}, text || tr('ничего: у надетых вещей нет описания (⋯ → «Описание»).')));
}

function build(body, api) {
    const s = getSettings(), w = s.wardrobe;
    const cn = charName();
    const names = [{ value: 'bot', label: cn || tr('Персонаж') }, { value: 'user', label: userName() || tr('Я') }];
    body.append(seg(names, who, (v) => { who = v; api.rerender(); }));

    const worn = W.wornItems(w, cn, who);
    body.append(h('div', { class: 'sbi-worn' }, h('span', { class: 'sbi-k' }, tr('Надето:')),
        worn.length ? worn.map(o => h('span', { class: 'sbi-tag' }, o.name)) : h('span', {}, cn ? tr('ничего') : tr('откройте чат с персонажем'))));

    body.append(h('div', { class: 'sbi-chips' }, CHIPS.map(c => chip(c.label, c.value === category, () => { category = c.value; api.rerender(); }, c.value === 'fav' ? { 'aria-label': tr('Избранное') } : {}))));

    // Typing redraws only the list under the field, so the keyboard and the caret stay where they are.
    const list = h('div', { class: 'sbi-wfound' });
    body.append(h('input', {
        class: 'text_pole sbi-in sbi-search', type: 'search', value: query, placeholder: tr('Поиск по названию'), 'aria-label': tr('Поиск по названию'), autocomplete: 'off',
        oninput: (e) => { query = e.target.value; list.replaceChildren(); buildList(list, api, worn); },
    }), list);
    buildList(list, api, worn);
}

/** The items of the open tab under the search field, with the hint and the «goes to the model» box. */
function buildList(body, api, worn) {
    const s = getSettings(), w = s.wardrobe;
    const cn = charName();
    const find = (cat) => W.filterItems(w.items, { category: cat, showHidden: w.showHidden === true, who, charName: cn, query });
    // What is on now sits at the top of the list.
    const items = W.wornFirst(find(category), w, cn, who);
    const view = WARDROBE_VIEWS.includes(w.view) ? w.view : 'big';
    // Nothing under this chip, but the name is in another section: one tap looks everywhere.
    const elsewhere = query.trim() && !items.length && category !== 'all' ? find('all').length : 0;
    const nothing = query.trim() && !items.length ? h('p', { class: 'sbi-hint' }, tr(`«{0}»: ничего не нашлось.`, query.trim()),
        elsewhere ? [' ', h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { category = 'all'; api.rerender(); } }, tr(`В других разделах: {0}`, elsewhere))] : null) : null;
    const wear = async (item) => {
        if (!cn) { toast('warning', tr('Сначала откройте чат с персонажем')); return; }
        const fig = who;
        if (W.needsDescriptionChoice(w, cn, fig, item)) {
            const choice = await askDescribeFirst(item);
            if (!choice) return;
            if (choice === 'describe') {
                if (describeProblem(s)) {
                    const text = await askText(tr(`Описание «{0}» (английский, 1–3 предложения):`, item.name), '', { rows: 5 });
                    if (text !== null) item.description = text.trim();
                } else await describeItem(item);
                if (!String(item.description || '').trim()) { api.rerender(); return; }
            }
            if (W.isWorn(w, cn, fig, item.id)) { changed(); api.rerender(); return; }
        }
        W.toggleItem(w, cn, fig, item.id);
        changed(); api.rerender();
    };
    const more = (item, cls) => h('button', { type: 'button', class: cls, 'aria-label': tr(`Ещё: {0}`, item.name), title: tr('Ещё'), onclick: (e) => openMenu(e.currentTarget, itemMenu(item, api)) }, '⋯');

    if (view === 'list') {
        // Text only: name, section and the worn tick; the same tap and the same ⋯ menu as the cards.
        body.append(h('div', { class: 'sbi-wlist' },
            h('div', { class: 'sbi-wrow add' }, h('button', { type: 'button', class: 'sbi-wname', onclick: () => addPicture(api) }, tr('＋ Добавить'))),
            items.map(item => {
                const on = W.isWorn(w, cn, who, item.id);
                return h('div', { class: `sbi-wrow${on ? ' on' : ''}${item.hidden ? ' hid' : ''}` },
                    h('button', { type: 'button', class: 'sbi-wname', 'aria-pressed': on ? 'true' : 'false', title: item.description || item.name, onclick: () => wear(item) },
                        item.favourite ? '★ ' : '', item.name || tr('Без названия')),
                    h('span', { class: 'sbi-meta' }, W.CATEGORIES[item.category] || W.CATEGORIES.full),
                    more(item, 'menu_button sbi-btn icon'));
            })),
        nothing, h('p', { class: 'sbi-hint' }, tr('Тап по строке = надеть или снять. ⋯ = описание, переименовать, скрыть, удалить.')), sentBox(w, cn, worn));
        return;
    }

    const grid = h('div', { class: `sbi-grid${view === 'big' ? '' : ` sbi-${view}`}` },
        h('button', { type: 'button', class: 'sbi-item add', onclick: () => addPicture(api) }, h('span', { class: 'sbi-pic' }, '＋'), h('span', { class: 'sbi-nm' }, tr('Добавить'))),
        items.map(item => {
            const on = W.isWorn(w, cn, who, item.id);
            const src = W.itemSrc(item);
            const tile = h('div', {
                class: `sbi-item${on ? ' on' : ''}${item.hidden ? ' hid' : ''}`, role: 'button', tabIndex: 0, 'aria-pressed': on ? 'true' : 'false', title: item.description || item.name,
                onclick: (e) => { if (!e.target.closest('.sbi-more')) wear(item); },
                onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === tile) { e.preventDefault(); tile.click(); } },
            },
            item.favourite ? h('span', { class: 'sbi-star', 'aria-hidden': 'true' }, '★') : null,
            more(item, 'sbi-more'),
            h('span', { class: 'sbi-pic' }, src ? h('img', { src, alt: '', loading: 'lazy' }) : '?'),
            h('span', { class: 'sbi-nm' }, item.name || tr('Без названия')));
            return tile;
        }));
    body.append(grid, nothing, h('p', { class: 'sbi-hint' }, tr('Тап по картинке = надеть или снять. ⋯ = описание, переименовать, скрыть, удалить.')), sentBox(w, cn, worn));
}

function windowMenu(api) {
    const w = getSettings().wardrobe;
    const hidden = W.hiddenCount(w.items);
    return [
        { label: tr('Импорт из файла…'), onclick: () => importItems(api) },
        {
            label: tr('Экспорт в файл'), onclick: () => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: 'sable-wardrobe', items: w.items }, null, 2)], { type: 'application/json' }));
                a.download = 'wardrobe.json'; a.click();
            },
        },
        { label: w.showHidden ? tr('Не показывать скрытые') : tr(`Показать скрытые ({0})`, hidden), onclick: () => { w.showHidden = !w.showHidden; save(); api.rerender(); } },
        // How the items are shown: lines here rather than buttons, so the window gets no taller.
        ...W.viewChoices(w.view).map(c => ({ label: c.label, onclick: () => { if (c.on) return; w.view = c.value; save(); api.rerender(); } })),
    ];
}

export function openWardrobe(onchange = null) {
    if (onchange) afterChange = onchange;
    if (getSettings().wardrobe.wardrobeEnabled === false) { toast('info', tr('Гардероб выключен: включите чип «Гардероб» в настройках')); return null; }
    query = '';
    // Portraits sit one tap away: the window opens over this one and closing it comes back here.
    const actions = [{ icon: 'fa-user', label: tr('Портреты'), onclick: () => openCharacters() }];
    return openWindow({ id: 'sable_images_wardrobe', title: tr('Гардероб'), build, menu: windowMenu, actions });
}

export function setWardrobeListener(fn) { afterChange = fn; }

/**
 * The wardrobe button in the chat bar, next to the wand (where SLAY Images had its own), present only
 * while its switch is on. It is built like its neighbours there, so the tavern styles it.
 */
export function syncWandEntry() {
    const w = getSettings().wardrobe;
    const want = w.wardrobeEnabled !== false && w.showFloatingBtn === true;
    const existing = document.getElementById(WAND_ID);
    if (!want) { existing?.remove(); return; }
    if (existing) { syncWandBadge(); return; }
    const bar = document.getElementById('leftSendForm');
    if (bar) {
        const btn = h('div', { id: WAND_ID, class: 'fa-solid fa-shirt interactable', title: tr('Гардероб'), tabIndex: 0, role: 'button', 'aria-label': tr('Гардероб'),
            onclick: () => openWardrobe(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openWardrobe(); } } });
        const wand = document.getElementById('extensionsMenuButton');
        if (wand?.parentElement === bar) wand.after(btn); else bar.appendChild(btn);
        syncWandBadge();
        return;
    }
    // A tavern without that bar: a line in the wand menu instead.
    document.getElementById('extensionsMenu')?.appendChild(h('div', { id: WAND_ID, class: 'list-group-item flex-container flexGap5 interactable', tabIndex: 0, role: 'button', onclick: () => openWardrobe() },
        h('div', { class: 'fa-solid fa-shirt extensionsMenuExtensionButton' }), h('span', {}, tr('Гардероб'))));
}

// `select` is re-exported for symmetry with the other windows.
export { select };
