// Screen 2: the wardrobe window.

import { h, seg, chip, openWindow, openMenu, select } from './dom.js';
import { ctx, getSettings, save, toast, askText, confirmBox, charName, userName, extraPeople } from '../st/host.js';
import { pickFile, blobToDataUrl, resizeToBase64, uploadImage, deleteImage } from '../st/files.js';
import * as W from '../core/wardrobe.js';
import { usedTags, tagsOf, tagLine, tagLabel } from '../core/wardrobe-tags.js';
import { WARDROBE_VIEWS } from '../core/settings.js';
import { characterRefs, ensurePeopleIds, wardrobePeople, addPerson } from '../core/refs.js';
import { slayImagePaths } from '../core/migrate.js';
import { describeProblem, updateOutfitInjection } from '../engine/wardrobe-run.js';
import { openCharacters } from './characters-window.js';
import { openViewer } from './viewer.js';
import { askCategory, askNewItem, askOwner, askDescribeFirst, draftDescription, describeItem, cropItem, replacePhoto, safeFileStem } from './wardrobe-item.js';
import { askTags, tagFilterChip } from './wardrobe-tags.js';
import { shareItemPng, readOutfitFile, cardInFile } from './wardrobe-share.js';
import { openDrawWindow } from './draw-window.js';
import { windowHelp } from '../core/helper.js';
import { tr } from '../core/i18n.js';
import { openLibrary } from './library-window.js';
import { windowPage } from '../core/library.js';

const WAND_ID = 'sable_images_wand';
// The figure of the open tab: 'bot', 'user', or an extra person of the open character ('npc:<id>').
let who = 'bot';
let category = 'all';
// What is typed into the search field; emptied each time the window opens.
let query = '';
// The tag the list is narrowed to ('' = none). It is shown on its chip, so it stays until tapped off.
let tag = '';
// The thing added a moment ago: { id, describing }. It gets a line at the top of the window with «Надеть».
let fresh = null;
// The outfit of each figure as it was before the last change, for «Отменить». Belongs to one character.
let undo = { cn: '', by: {} };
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
    const n = W.wornCount(getSettings().wardrobe, charName(), extraPeople());
    let badge = btn.querySelector('.sbi-badge');
    if (!n) { badge?.remove(); btn.title = tr('Гардероб'); return; }
    if (!badge) badge = btn.appendChild(h('span', { class: 'sbi-badge', 'aria-hidden': 'true' }));
    badge.textContent = String(n);
    btn.title = tr(`Гардероб · надето: {0}`, n);
}

function rememberUndo(snap) {
    if (!snap || !W.outfitChanged(getSettings().wardrobe, snap)) return;
    if (undo.cn !== snap.charName) undo = { cn: snap.charName, by: {} };
    undo.by[snap.who] = snap;
}

const undoFor = (cn, fig) => (cn && undo.cn === cn ? undo.by[fig] || null : null);

/** The name a figure goes by on its tab and on the «wear» button. */
function figureName(fig, cn) {
    if (fig === 'bot') return cn || tr('Персонаж');
    if (fig === 'user') return userName() || tr('Я');
    return extraPeople().find(p => W.npcWho(p.id) === fig)?.name || tr('Персонаж');
}

/** «＋» at the end of the tabs: a name, and the person is there, as a row in portraits without a picture. */
async function addPersonTab(api) {
    const cn = charName();
    if (!cn) { toast('warning', tr('Сначала откройте чат с персонажем')); return; }
    const name = await askText(tr('Кого добавить? Имя, как в чате. Одежда уйдёт в картинку, когда это имя есть в её описании. Несколько имён пишутся через запятую.'), '');
    if (name === null) return;
    const person = addPerson(characterRefs(getSettings(), cn), name);
    if (!person) { toast('warning', tr('Имя пустое: никто не добавлен.')); return; }
    who = W.npcWho(person.id);
    category = 'all';
    changed(); api.rerender();
}

/** Wear an item on a figure, or take it off when it is on: the tap on a picture and the «Надеть» of a new thing. */
async function wearItem(item, fig, api) {
    const s = getSettings(), w = s.wardrobe, cn = charName();
    if (!cn) { toast('warning', tr('Сначала откройте чат с персонажем')); return; }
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
    const before = W.outfitSnapshot(w, cn, fig);
    W.toggleItem(w, cn, fig, item.id);
    rememberUndo(before);
    if (fresh?.id === item.id) fresh = null;
    changed(); api.rerender();
}

/**
 * Add a picture as a new item. `given` = { file, card } when the file is already picked (import of a shared item).
 * A picture picked the ordinary way is looked into as well: a shared item added through «Добавить» keeps its details.
 */
async function addPicture(api, given = null) {
    const file = given?.file || await pickFile('image/*');
    if (!file) return;
    // Read the bytes now: on Android the picked file can expire while the questions below are open.
    let dataUrl;
    try { dataUrl = await blobToDataUrl(file); } catch { toast('error', tr('Файл не прочитался: выберите его ещё раз'), 6000); return; }
    const card = given ? given.card : await cardInFile(file);
    const s = getSettings(), w = s.wardrobe;
    const fileStem = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
    const picked = await askNewItem({ category: W.CAT_KEYS.includes(category) ? category : 'full', owner: W.ownerForTab(who, charName()), dataUrl, fileStem, card });
    if (!picked) return;
    const name = picked.name;
    try {
        const base64 = await resizeToBase64(dataUrl, w.maxDimension || 512, 'image/png', undefined, picked.box);
        const imagePath = await uploadImage({ base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_${safeFileStem(name)}_${Date.now()}` });
        const item = W.addItem(w, { name, category: picked.category, imagePath, description: picked.description, tags: picked.tags });
        item.ownFile = true;
        if (picked.owner) W.setOwner(w, item.id, picked.owner);
        // Describe right away when the person wants it and a model is chosen; a description that came in the file is kept as read.
        const auto = !picked.description && W.shouldAutoDescribe(w, describeProblem(s));
        const mine = fresh = { id: item.id, describing: auto };
        changed(); api.rerender();
        // The model's short name replaces the file name the field was prefilled with, not a name typed in.
        const suggested = auto ? await describeItem(item, { silent: true }) : null;
        mine.describing = false;
        if (suggested !== null) { item.name = W.nameForNewItem({ typed: name, fileStem, suggested }) || item.name; changed(); }
        else if (!picked.description && w.autoDescribe !== false && !w.describeProfileId) toast('info', tr('Вещь добавлена без описания: профиль для описаний не выбран (настройки, «Гардероб»).'), 5000);
        api.rerender();
    } catch (e) { toast('error', tr(`Не получилось добавить: {0}`, e.message), 6000); }
}

/**
 * A thing drawn from typed words: the picked try becomes the item's picture and the words become its description,
 * so no describing model is called. Nothing is stored before the person takes a try.
 */
async function drawItem(api) {
    const picked = await openDrawWindow({ kind: 'item', category: W.CAT_KEYS.includes(category) ? category : 'full', owner: W.ownerForTab(who, charName()) });
    if (!picked) return;
    const w = getSettings().wardrobe;
    try {
        const base64 = await resizeToBase64(picked.dataUrl, w.maxDimension || 512, 'image/png');
        const imagePath = await uploadImage({ base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_${safeFileStem(picked.name)}_${Date.now()}` });
        const item = W.addItem(w, { name: picked.name, category: picked.category, imagePath, description: picked.words });
        item.ownFile = true;
        if (picked.owner) W.setOwner(w, item.id, picked.owner);
        fresh = { id: item.id, describing: false };
        changed(); api.rerender();
    } catch (e) { toast('error', tr(`Не получилось добавить: {0}`, e.message), 6000); }
}

/** «Импорт из файла»: a list of items as JSON, or one shared item as a PNG with its details inside. */
async function importItems(api) {
    // No file filter: with «pictures only» a phone opens its gallery, which hands over a redrawn copy without the details.
    const file = await pickFile('');
    if (!file) return;
    let picked;
    try { picked = await readOutfitFile(file); } catch { toast('error', tr('Файл не прочитался: выберите его ещё раз'), 6000); return; }
    if (picked.card) { await addPicture(api, { file, card: picked.card }); return; }
    if (picked.picture) {
        toast('error', tr('В этой картинке нет данных вещи. Если она пришла через галерею или мессенджер «как фото», данные вырезаны: пересылайте PNG как файл. Обычную картинку добавляет «＋ Добавить».'), 12000);
        return;
    }
    try {
        const data = JSON.parse(picked.text);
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
            const item = W.addItem(w, { name: raw.name, category: raw.category, imagePath: path, description: String(raw.description || ''), tags: raw.tags });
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
    const done = () => { changed(); api.rerender(); };
    const line = tagLine(item);
    return [
        {
            label: tr('Описание'), onclick: async () => {
                const text = await askText(tr(`Описание «{0}» (английский, 1–3 предложения):`, item.name), item.description || '', { rows: 5 });
                if (text === null) return;
                item.description = text.trim(); done();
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
                done(); toast('success', tr('Описание обновлено'), 2000);
                // The model's name is only offered: the person keeps the old one with «Отмена».
                const offer = W.renameOffer(item, answer.name || '');
                if (!offer) return;
                const picked = await askText(tr(`Новое название? «Отмена» оставит «{0}».`, item.name), offer);
                if (picked === null || !picked.trim()) return;
                item.name = picked.trim(); done();
            },
        },
        { label: line ? tr(`Теги: {0}`, line) : tr('Теги'), onclick: async () => { await askTags(item, w.items, () => save()); api.rerender(); } },
        W.itemSrc(item) ? { label: tr('Посмотреть фото'), onclick: () => openViewer({ items: [{ src: W.itemSrc(item), caption: item.name || '', text: item.description || '' }] }) } : null,
        W.itemSrc(item) ? { label: tr('Обрезать'), onclick: () => cropItem(item, done) } : null,
        { label: W.itemSrc(item) ? tr('Заменить фото') : tr('Добавить фото'), onclick: () => replacePhoto(item, done) },
        W.itemSrc(item) ? { label: tr('Поделиться: PNG с описанием'), onclick: () => shareItemPng(item) } : null,
        {
            label: tr('Переименовать'), onclick: async () => {
                const name = await askText(tr('Название:'), item.name || '');
                if (name === null || !name.trim()) return;
                item.name = name.trim(); done();
            },
        },
        {
            label: tr(`Раздел: {0}`, W.CATEGORIES[item.category] || W.CATEGORIES.full), onclick: async () => {
                const cat = await askCategory(item.category || 'full');
                if (!cat || cat === item.category) return;
                // Take it off everyone first: the slot it sits in belongs to the old section.
                W.takeOffEveryone(w, item.id);
                item.category = cat; done();
            },
        },
        {
            label: tr(`Чья: {0}`, W.ownerLabel(item, { userName: userName(), people: extraPeople() })), onclick: async () => {
                const owner = await askOwner(item);
                if (owner === null || owner === W.ownerOf(item)) return;
                W.setOwner(w, item.id, owner); done();
            },
        },
        { label: item.favourite ? tr('Убрать из ★') : tr('★ В избранное'), onclick: () => { item.favourite = !item.favourite; done(); } },
        { label: item.hidden ? tr('Показывать') : tr('Скрыть'), onclick: () => { item.hidden = !item.hidden; done(); } },
        {
            label: tr('Удалить'), danger: true, onclick: async () => {
                if (!(await confirmBox(tr(`Удалить «{0}» из гардероба?`, item.name)))) return;
                const removed = W.removeItem(w, item.id);
                // The file goes too only when this extension wrote it for this item and nothing else (any spelling) points at it.
                if (W.mayDeleteItemFile(w, removed, slayImagePaths(ctx().extensionSettings))) await deleteImage(W.canonicalWardrobePath(removed.imagePath));
                done();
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

/**
 * Top of the window after a picture was added: the new thing with its name, whose it is, whether it has a description,
 * and «Надеть». It shows whatever section, tag or search the list is narrowed to. null when there is nothing new.
 */
function freshBox(w, cn, api) {
    const item = fresh ? W.findItem(w, fresh.id) : null;
    if (!item) { fresh = null; return null; }
    const state = fresh;
    // A thing of one figure is put on that figure; a shared one on the figure of the open tab. The button says who.
    const fig = W.wearerFor(item, who);
    const figName = figureName(fig, cn);
    const described = !!String(item.description || '').trim();
    const whose = tr(`чья: {0}`, W.ownerLabel(item, { userName: userName(), people: extraPeople() }));
    const textState = state.describing ? tr('описание пишется…') : described ? tr('описание есть') : tr('описания нет');
    const src = W.itemSrc(item);
    const button = (label, onclick, attrs = {}) => h('button', { type: 'button', class: 'menu_button sbi-btn', onclick, ...attrs }, label);
    const describe = async () => {
        if (describeProblem(getSettings())) {
            const text = await askText(tr(`Описание «{0}» (английский, 1–3 предложения):`, item.name), '', { rows: 5 });
            if (text !== null) item.description = text.trim();
        } else {
            state.describing = true; api.rerender();
            await describeItem(item);
            state.describing = false;
        }
        changed(); api.rerender();
    };
    return h('div', { class: 'sbi-fresh', role: 'status' },
        src ? h('img', { src, alt: '' }) : null,
        h('div', { class: 'sbi-fresh-t' }, h('b', {}, tr(`Добавлено: {0}`, item.name || tr('Без названия'))),
            h('span', { class: 'sbi-meta' }, [W.CATEGORIES[item.category] || W.CATEGORIES.full, whose, textState].join(' · '))),
        h('div', { class: 'sbi-fresh-b' },
            cn ? button(tr(`Надеть: {0}`, figName), () => { who = fig; wearItem(item, fig, api); }) : h('span', { class: 'sbi-hint' }, tr('Чтобы надеть, откройте чат с персонажем.')),
            !described && !state.describing ? button(tr('Добавить описание'), describe) : null,
            button('✕', () => { fresh = null; api.rerender(); }, { 'aria-label': tr('Убрать строку о новой вещи'), title: tr('Убрать строку о новой вещи') })));
}

function build(body, api) {
    const s = getSettings(), w = s.wardrobe;
    const cn = charName();
    // The extra people of this character are tabs next to the two main ones. A row from before this gets its lasting id here.
    const refs = cn ? characterRefs(s, cn) : null;
    if (refs && ensurePeopleIds(refs)) save();
    const people = wardrobePeople(refs);
    // A tab of someone who is not in this chat (another character was opened, or the row was deleted) falls back to the first one.
    if (!W.WHO.includes(who) && !people.some(p => W.npcWho(p.id) === who)) who = 'bot';
    body.append(freshBox(w, cn, api) || '');
    const names = [{ value: 'bot', label: cn || tr('Персонаж') }, { value: 'user', label: userName() || tr('Я') }, ...people.map(p => ({ value: W.npcWho(p.id), label: p.name }))];
    const tabs = seg(names, who, (v) => { who = v; api.rerender(); }, { class: 'sbi-seg sbi-people', 'aria-label': tr('Чей гардероб') });
    if (cn) tabs.append(h('button', { type: 'button', class: 'menu_button sbi-addtab', title: tr('Добавить ещё кого-то'), 'aria-label': tr('Добавить ещё кого-то'), onclick: () => addPersonTab(api) }, '＋'));
    body.append(tabs);
    // With many people the row scrolls sideways: the open tab is brought into view.
    if (people.length) requestAnimationFrame(() => { const on = tabs.querySelector('.on'); if (on) tabs.scrollLeft = Math.max(0, on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2); });
    const extra = people.find(p => W.npcWho(p.id) === who);
    if (extra) body.append(h('p', { class: 'sbi-hint sbi-tabhint' }, tr(`Одежда уйдёт в картинку, когда имя «{0}» есть в её описании целиком. Имена и портрет: кнопка «Портреты» вверху.`, extra.name)));

    const worn = W.wornItems(w, cn, who);
    const snap = undoFor(cn, who);
    body.append(h('div', { class: 'sbi-worn' }, h('span', { class: 'sbi-k' }, tr('Надето:')),
        worn.length ? worn.map(o => h('span', { class: 'sbi-tag' }, o.name)) : h('span', {}, cn ? tr('ничего') : tr('откройте чат с персонажем')),
        // One step back: the outfit of this figure as it was before the last change, a full outfit and separates alike.
        snap ? h('button', { type: 'button', class: 'menu_button sbi-btn sbi-undo', title: tr('Вернуть наряд, каким он был до последней перемены'),
            onclick: () => { W.restoreSnapshot(w, snap); delete undo.by[snap.who]; changed(); api.rerender(); } }, tr('Отменить')) : null));
    // What a full outfit pushed off (or separates pushed a full outfit off) comes back with one tap; the button names it.
    const back = cn ? W.asideItems(w, cn, who) : null;
    if (back) {
        const list = back.items.map(o => o.name || tr('Без названия')).join(', ');
        body.append(h('button', { type: 'button', class: 'menu_button sbi-btn sbi-back', onclick: () => {
            const before = W.outfitSnapshot(w, cn, who);
            W.bringBack(w, cn, who);
            rememberUndo(before); changed(); api.rerender();
        } }, back.mode === 'parts' ? tr(`Вернуть раздельное: {0}`, list) : tr(`Вернуть комплект: {0}`, list)));
    }

    // The tags the things of this tab have. A chosen tag nothing carries any more is dropped.
    const used = usedTags(W.filterItems(w.items, { showHidden: w.showHidden === true, who, charName: cn }));
    if (tag && !used.some(t => t.key === tag)) tag = '';
    body.append(h('div', { class: 'sbi-chips' },
        CHIPS.map(c => chip(c.label, c.value === category, () => { category = c.value; api.rerender(); }, c.value === 'fav' ? { 'aria-label': tr('Избранное') } : {})),
        tagFilterChip(tag, used, (key) => { tag = key; api.rerender(); })));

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
    // Section, tag and search narrow the list together.
    const find = (cat) => W.filterItems(w.items, { category: cat, showHidden: w.showHidden === true, who, charName: cn, query, tag });
    // What is on now sits at the top of the list.
    const items = W.wornFirst(find(category), w, cn, who);
    const view = WARDROBE_VIEWS.includes(w.view) ? w.view : 'big';
    // Nothing under this chip, but there is something in another section: one tap looks everywhere.
    const narrowed = query.trim() || tag;
    const elsewhere = narrowed && !items.length && category !== 'all' ? find('all').length : 0;
    const nothing = narrowed && !items.length ? h('p', { class: 'sbi-hint' },
        query.trim() ? tr(`«{0}»: ничего не нашлось.`, query.trim()) : tr(`С тегом «{0}» здесь ничего нет.`, tagLabel(tag)),
        elsewhere ? [' ', h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { category = 'all'; api.rerender(); } }, tr(`В других разделах: {0}`, elsewhere))] : null) : null;
    const wear = (item) => wearItem(item, who, api);
    const more = (item, cls) => h('button', { type: 'button', class: cls, 'aria-label': tr(`Ещё: {0}`, item.name), title: tr('Ещё'), onclick: (e) => openMenu(e.currentTarget, itemMenu(item, api)) }, '⋯');

    if (view === 'list') {
        // Text only: name, section and the worn tick; the same tap and the same ⋯ menu as the cards.
        body.append(h('div', { class: 'sbi-wlist' },
            h('div', { class: 'sbi-wrow add' }, h('button', { type: 'button', class: 'sbi-wname', onclick: () => addPicture(api) }, tr('＋ Добавить')),
                h('button', { type: 'button', class: 'sbi-wname', onclick: () => drawItem(api) }, tr('✎ Нарисовать'))),
            items.map(item => {
                const on = W.isWorn(w, cn, who, item.id);
                return h('div', { class: `sbi-wrow${on ? ' on' : ''}${item.hidden ? ' hid' : ''}` },
                    h('button', { type: 'button', class: 'sbi-wname', 'aria-pressed': on ? 'true' : 'false', title: item.description || item.name, onclick: () => wear(item) },
                        item.favourite ? '★ ' : '', item.name || tr('Без названия')),
                    h('span', { class: 'sbi-meta' }, W.CATEGORIES[item.category] || W.CATEGORIES.full),
                    more(item, 'menu_button sbi-btn icon'));
            })),
        nothing || '', h('p', { class: 'sbi-hint' }, tr('Тап по строке = надеть или снять. ⋯ = описание, переименовать, скрыть, удалить.')), sentBox(w, cn, worn));
        return;
    }

    // The tags of a thing are written under its name in the big cards only: the small grids have no room for a second line.
    const tagRow = view === 'big' && items.some(o => tagsOf(o).length);
    const grid = h('div', { class: `sbi-grid${view === 'big' ? '' : ` sbi-${view}`}` },
        h('button', { type: 'button', class: 'sbi-item add', onclick: () => addPicture(api) }, h('span', { class: 'sbi-pic' }, '＋'), h('span', { class: 'sbi-nm' }, tr('Добавить'))),
        // A thing from words instead of a photo; the photo stays one tap, on the tile before this one.
        h('button', { type: 'button', class: 'sbi-item add draw', title: tr('Нарисовать вещь по словам'), onclick: () => drawItem(api) }, h('span', { class: 'sbi-pic' }, '✎'), h('span', { class: 'sbi-nm' }, tr('Нарисовать'))),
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
            h('span', { class: 'sbi-nm' }, item.name || tr('Без названия')),
            tagRow ? h('span', { class: 'sbi-tg' }, tagLine(item)) : null);
            return tile;
        }));
    body.append(grid, nothing || '', h('p', { class: 'sbi-hint' }, tr('Тап по картинке = надеть или снять. ⋯ = описание, переименовать, скрыть, удалить.')), sentBox(w, cn, worn));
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
    fresh = null;
    // Portraits sit one tap away: the window opens over this one and closing it comes back here.
    const actions = [{ icon: 'fa-user', label: tr('Портреты'), onclick: () => openCharacters() }];
    return openWindow({ id: 'sable_images_wardrobe', title: tr('Гардероб'), build, menu: windowMenu, actions, help: windowHelp('wardrobe'), helpMore: () => openLibrary(windowPage('wardrobe')) });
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
