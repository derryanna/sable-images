// The NovelAI library windows behind «Выбрать»: styles («Мои» and the gallery, where a tap tries a style on)
// and negatives. Tap = on / off, the rest behind ⋯.

import * as nl from '../../nai-library.js';
import { h, seg, chip, openWindow, openMenu, windowBar, windowNote } from './dom.js';
import { getSettings, save, toast, askText, confirmBox } from '../st/host.js';
import { pickFile, downloadText } from '../st/files.js';
import { loadNaiGallery } from '../st/catalogues.js';
import { stylesStartTab, splitByFamily, galleryFor, inLibrary, tryBarText, otherFamilyNote, otherFamily, FAMILY_NAMES } from '../core/style-pick.js';
import { windowHelp } from '../core/helper.js';
import { tr, trData } from '../core/i18n.js';
import { openLibrary } from './library-window.js';
import { windowPage } from '../core/library.js';

// The kinds the styles gallery uses today, named here so the English table knows them (the gallery sends them in Russian).
export const GALLERY_KIND_LINES = () => [tr('Аниме'), tr('Манхва'), tr('Семи-риал'), tr('Арт'), tr('Пастель'), tr('Мульт'), tr('Глянец'), tr('Тёмный'), tr('Линия'), tr('Ретро')];

const KIND = {
    styles: { title: tr('Стили'), one: tr('стиль') },
    negatives: { title: tr('Негативы'), one: tr('негатив') },
};
const MODEL_OPTIONS = [{ value: '4.5', label: 'V4.5' }, { value: 'v5', label: 'V5' }, { value: 'any', label: tr('Любая') }];
const WINDOW_ID = 'sable_images_picker';

export function openEntryPicker(kind, onchange = () => {}) {
    const first = getSettings();
    if (nl.ensureNaiLibrary(first)) save();
    let query = '';
    let editing = null;       // { id | null, name, value, model, scale }
    let otherOpen = false;    // the fold with the other model family's styles
    let tab = kind === 'styles' ? stylesStartTab(first) : 'mine';
    let gallery = null, galleryError = '', loading = false, gkind = '', gquery = '';
    const changed = () => { save(); onchange(); };

    // «Примеряю: X · Стоп · Оставить». It shows in the negatives window too: a tried style can bring its own negative.
    const syncBar = (body, api) => {
        const s = getSettings();
        const text = tryBarText(s, s.novelaiModel);
        if (!text) { windowBar(body); return; }
        windowBar(body, h('span', {}, text),
            h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { nl.clearNaiTryStyle(s); changed(); api.rerender(); } }, tr('Стоп')),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn', onclick: () => {
                    const withNegative = !!nl.naiTryStyle(s)?.negative;
                    const entry = nl.keepNaiTryStyle(s, s.novelaiModel);
                    if (entry) {
                        tab = 'mine';
                        toast('success', withNegative ? tr(`«{0}» теперь в «Моих» и включён, его негатив тоже.`, entry.name) : tr(`«{0}» теперь в «Моих» и включён.`, entry.name), 3500);
                    }
                    changed(); api.rerender();
                },
            }, tr('Оставить')));
    };

    const editor = (body, api, s) => {
        const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: editing.name, placeholder: tr('Название'), 'aria-label': tr('Название') });
        const value = h('textarea', { class: 'text_pole sbi-in', rows: 7, placeholder: tr('Теги через запятую'), 'aria-label': tr('Теги') }, editing.value);
        let entryModel = editing.model || 'any';
        const modelSeg = kind === 'styles' ? h('div', { class: 'sbi-row' }, h('label', { class: 'sbi-k' }, tr('Для модели')), h('div', {})) : null;
        const drawSeg = () => modelSeg?.lastChild.replaceWith(seg(MODEL_OPTIONS, entryModel, (v) => { entryModel = v; drawSeg(); }));
        drawSeg();
        const scale = kind === 'styles' ? h('input', { class: 'text_pole sbi-in num', type: 'number', min: 0.1, max: 10, step: 0.1, value: editing.scale ?? '', placeholder: tr('общий'), 'aria-label': tr('CFG стиля') }) : null;
        const scaleRow = scale ? h('div', { class: 'sbi-row' }, h('label', { class: 'sbi-k' }, tr('CFG стиля')), scale, h('span', { class: 'sbi-meta' }, tr('пусто = общий CFG'))) : null;
        const done = () => { editing = null; api.rerender(); };
        body.append(name, value, ...(modelSeg ? [modelSeg] : []), ...(scaleRow ? [scaleRow] : []), h('div', { class: 'sbi-actions' },
            h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: done }, tr('Отмена')),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn', onclick: () => {
                    if (!value.value.trim()) { toast('warning', tr('Пусто: впишите теги')); return; }
                    const data = { name: name.value, value: value.value, model: entryModel, ...(scale ? { scale: scale.value } : {}) };
                    if (editing.id) nl.updateNaiEntry(s, kind, editing.id, data); else nl.addNaiEntry(s, kind, data);
                    tab = 'mine';
                    changed(); done();
                },
            }, tr('Сохранить'))));
        name.focus();
    };

    const mine = (body, api, s) => {
        const model = s.novelaiModel;
        const slot = nl.naiModelKey(model);
        const search = h('input', { class: 'text_pole sbi-in', type: 'search', value: query, placeholder: tr('Поиск'), 'aria-label': tr('Поиск'), oninput: (e) => { query = e.target.value; drawList(); } });
        const listEl = h('div', {});
        // A style row is ticked for the family it serves: the list for the model in use, the fold for the other one.
        const isOn = (e, family) => (kind === 'styles' ? s.naiActiveStyle?.[family] === e.id : s.naiActiveNegative === e.id);
        const rowOf = (e, other) => {
            const family = other ? e.model : slot;
            return h('div', { class: `sbi-line${isOn(e, family) ? ' on' : ''}` },
                h('button', {
                    type: 'button', class: `sbi-favbtn${e.fav ? ' on' : ''}`, 'aria-pressed': e.fav ? 'true' : 'false', 'aria-label': tr(`Избранное: {0}`, e.name), title: e.fav ? tr('Убрать из избранного') : tr('В избранное'),
                    onclick: () => { nl.updateNaiEntry(s, kind, e.id, { fav: !e.fav }); changed(); drawList(); },
                }, e.fav ? '★' : '☆'),
                h('button', {
                    type: 'button', class: 'sbi-pickrow', title: e.value, onclick: () => {
                        if (other) {
                            // The other family's choice changes and nothing on screen would move: say it in words. A try-on stays.
                            const off = nl.toggleActiveNaiStyle(s, e.id, model);
                            changed(); drawList();
                            windowNote(body, otherFamilyNote(e, slot, off));
                            return;
                        }
                        if (kind === 'styles') {
                            // Choosing an own style ends a try-on, which would win otherwise.
                            if (nl.clearNaiTryStyle(s)) { toast('info', tr('Примерка снята'), 2000); syncBar(body, api); }
                            nl.toggleActiveNaiStyle(s, e.id, model);
                        } else nl.toggleActiveNaiNegative(s, e.id);
                        changed(); drawList();
                    },
                }, e.name || tr('(без названия)')),
                kind === 'styles' && e.scale ? h('span', { class: 'sbi-meta sbi-cfg', title: tr('Этот стиль рисуется со своим CFG') }, `CFG ${e.scale}`) : null,
                other ? h('span', { class: 'sbi-meta' }, tr(`для {0}`, FAMILY_NAMES[e.model])) : null,
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, e.name), onclick: (ev) => openMenu(ev.currentTarget, [
                        { label: tr('Изменить'), onclick: () => { editing = { id: e.id, name: e.name, value: e.value, model: e.model, scale: e.scale }; api.rerender(); } },
                        { label: tr('Сделать копию'), onclick: () => { nl.duplicateNaiEntry(s, kind, e.id); changed(); drawList(); } },
                        { label: tr('Удалить'), danger: true, onclick: async () => { if (await confirmBox(tr(`Удалить «{0}»?`, e.name))) { nl.removeNaiEntry(s, kind, e.id); changed(); drawList(); } } },
                    ]),
                }, '⋯'));
        };
        const drawList = () => {
            const found = nl.filterNaiEntries(nl.naiEntries(s, kind), query);
            if (s.naiLibrarySort === 'alpha') found.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru', { sensitivity: 'base', numeric: true }));
            const all = nl.favFirst(found);
            const { fits, other } = kind === 'styles' ? splitByFamily(all, slot) : { fits: all, other: [] };
            listEl.replaceChildren(...fits.map(e => rowOf(e, false)));
            if (!fits.length) listEl.append(h('p', { class: 'sbi-hint' }, query ? tr('Ничего не нашлось.') : tr('Пока пусто.')));
            if (other.length) {
                const fold = h('details', { class: 'sbi-fold', open: otherOpen },
                    h('summary', {}, tr(`Для {0} ({1}) · сейчас вы рисуете на {2}`, FAMILY_NAMES[otherFamily(slot)], other.length, FAMILY_NAMES[slot])),
                    other.map(e => rowOf(e, true)));
                fold.addEventListener('toggle', () => { otherOpen = fold.open; });
                listEl.append(fold);
            }
        };
        drawList();
        body.append(search, listEl,
            h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => { editing = { id: null, name: '', value: '', model: kind === 'styles' ? slot : undefined }; api.rerender(); } }, tr(`＋ Добавить {0}`, KIND[kind].one)),
            h('p', { class: 'sbi-hint' }, tr('Тап по строке включает её, второй тап выключает. ★ = избранное, оно сверху. ⋯ = изменить, копия, удалить.')));
    };

    const galleryTab = (body, api, s) => {
        if (galleryError) {
            body.append(h('p', { class: 'sbi-hint warn' }, tr(`Галерея не загрузилась ({0}). Нужен интернет. «Мои» работают как всегда.`, galleryError)),
                h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => { galleryError = ''; api.rerender(); } }, tr('Попробовать ещё раз')));
            return;
        }
        if (!gallery) {
            body.append(h('p', { class: 'sbi-hint' }, tr('Загружаю галерею…')));
            if (loading) return;
            loading = true;
            loadNaiGallery().then((g) => { gallery = g; }, (e) => { galleryError = e?.message || tr('нет ответа'); })
                .finally(() => { loading = false; if (document.getElementById(WINDOW_ID)?.contains(body) && tab === 'gallery' && !editing) api.rerender(); });
            return;
        }
        const slot = nl.naiModelKey(s.novelaiModel);
        const mineOnly = galleryFor(gallery, slot);
        const kinds = (gallery.kinds || []).filter(k => mineOnly.some(st => st.kinds.includes(k)));
        const chips = h('div', { class: 'sbi-chips scroll' });
        const grid = h('div', { class: 'sbi-ggrid' });
        const drawChips = () => chips.replaceChildren(chip(tr('Все'), gkind === '', () => { gkind = ''; drawChips(); drawGrid(); }),
            ...kinds.map(k => chip(trData(k), gkind === k, () => { gkind = gkind === k ? '' : k; drawChips(); drawGrid(); })));
        const drawGrid = () => {
            const tryGid = nl.naiTryStyle(s)?.gid || '';
            const list = nl.filterNaiGallery(mineOnly, gquery, gkind);
            grid.replaceChildren(...list.map(st => h('button', {
                type: 'button', class: `sbi-gcard${st.gid === tryGid ? ' on' : ''}`, 'aria-pressed': st.gid === tryGid ? 'true' : 'false', title: st.value.slice(0, 300),
                onclick: () => {
                    if (nl.naiTryStyle(s)?.gid === st.gid) nl.clearNaiTryStyle(s); else nl.setNaiTryStyle(s, st);
                    changed(); syncBar(body, api); drawGrid();
                },
            },
            h('img', { loading: 'lazy', alt: '', src: nl.naiGalleryImageUrl(st.gid) }),
            st.scale ? h('span', { class: 'sbi-gcfg' }, `CFG ${st.scale}`) : null,
            h('span', { class: 'sbi-nm' }, inLibrary(s, st) ? `✓ ${st.name}` : st.name))));
            if (!list.length) grid.append(h('p', { class: 'sbi-hint' }, tr('Ничего не нашлось.')));
        };
        drawChips(); drawGrid();
        body.append(chips,
            h('input', { class: 'text_pole sbi-in', type: 'search', value: gquery, placeholder: tr('Поиск'), 'aria-label': tr('Поиск'), oninput: (e) => { gquery = e.target.value; drawGrid(); } }),
            grid,
            h('p', { class: 'sbi-hint' }, tr(`Одна и та же сцена в каждом стиле, для модели, которой вы рисуете сейчас ({0}). Тап примеряет стиль на следующих картинках, второй тап снимает. Ваш выбранный стиль при этом не меняется. ✓ = уже в «Моих». Плашка CFG = стиль рисуется со своим CFG, он приходит вместе со стилем.`, FAMILY_NAMES[slot])));
    };

    const build = (body, api) => {
        const s = getSettings();
        nl.ensureNaiLibrary(s);
        syncBar(body, api);
        if (editing) { editor(body, api, s); return; }
        if (kind === 'styles') {
            body.append(seg([{ value: 'mine', label: tr('Мои') }, { value: 'gallery', label: tr('Галерея') }], tab, (v) => { tab = v; api.rerender(); }, { class: 'sbi-seg sbi-tabs' }));
            if (tab === 'gallery') { galleryTab(body, api, s); return; }
        }
        mine(body, api, s);
    };

    // Frequent actions are icon buttons in the window header; rare ones stay in the ⋯ menu with a leading icon.
    const startNew = (api, data) => { editing = { id: null, name: '', value: '', model: kind === 'styles' ? nl.naiModelKey(getSettings().novelaiModel) : undefined, ...data }; api.rerender(); };
    const actions = [
        { icon: 'fa-plus', label: tr(`Добавить {0}`, KIND[kind].one), onclick: (api) => startNew(api, {}) },
        kind === 'styles' ? {
            icon: 'fa-paste', label: tr('Стиль из поста или промпта'), onclick: async (api) => {
                const text = await askText(tr('Вставьте пост с генерацией или промпт. В стиль попадут художники и теги качества, сцена отрежется.'), '', { rows: 8 });
                if (!text) return;
                const r = nl.parseNaiStylePost(text);
                if (!r.value) { toast('warning', tr('В тексте не нашлось тегов стиля')); return; }
                startNew(api, { name: r.name, value: r.value, model: r.model || 'any' });
            },
        } : null,
    ];
    const menu = (api) => {
        const s = getSettings(), alpha = s.naiLibrarySort === 'alpha';
        const items = [
            { label: alpha ? tr('Порядок: как добавлены') : tr('Порядок: по алфавиту'), icon: alpha ? 'fa-clock-rotate-left' : 'fa-arrow-down-a-z', onclick: () => { s.naiLibrarySort = alpha ? 'added' : 'alpha'; save(); api.rerender(); } },
            kind === 'styles' ? {
                label: tr('Стиль из картинки NovelAI…'), icon: 'fa-image', onclick: async () => {
                    const file = await pickFile('image/*');
                    if (!file) return;
                    try {
                        const meta = nl.parseNaiImageMeta(new Uint8Array(await file.arrayBuffer()));
                        const value = meta?.prompt ? nl.extractNaiStyle(meta.prompt) : '';
                        if (!value) { toast('warning', tr('В этой картинке нет промпта NovelAI')); return; }
                        startNew(api, { name: file.name.replace(/\.[^.]+$/, ''), value, model: meta.model || 'any' });
                    } catch (e) { toast('error', tr(`Картинка не прочиталась: {0}`, e.message)); }
                },
            } : null,
            {
                label: tr('Импорт из файла…'), icon: 'fa-file-import', onclick: async () => {
                    const file = await pickFile('.json,application/json');
                    if (!file) return;
                    try {
                        const text = await file.text();
                        const clash = nl.naiImportConflicts(getSettings(), text);
                        const names = clash.slice(0, 5).map(name => `«${name}»`).join(', ') + (clash.length > 5 ? '…' : '');
                        // «No» and a closed question both keep everything the person has.
                        const replace = clash.length > 0 && await confirmBox(tr(`В файле другие версии того, что у вас уже есть ({0}): {1}. Заменить ваши? «Нет»: ваши останутся, а версии из файла добавятся рядом.`, clash.length, names));
                        const n = nl.importNaiLibrary(getSettings(), text, { model: 'any', keepBoth: !replace });
                        tab = 'mine';
                        changed(); api.rerender();
                        toast('success', tr(`Добавлено: стилей {0}, негативов {1}`, n.styles, n.negatives));
                    } catch (e) { toast('error', tr(`Файл не подошёл: {0}`, e.message)); }
                },
            },
            { label: tr('Экспорт в файл'), icon: 'fa-file-export', onclick: () => downloadText('nai-library.json', JSON.stringify(nl.exportNaiLibrary(getSettings()), null, 2)) },
            kind === 'styles' ? { label: tr('Галерея в браузере'), icon: 'fa-arrow-up-right-from-square', onclick: () => window.open(nl.NAI_GALLERY_URL, '_blank', 'noopener') } : null,
        ];
        return items.filter(Boolean).map(it => ({ ...it, label: [h('i', { class: `fa-solid fa-fw ${it.icon} sbi-mi`, 'aria-hidden': 'true' }), it.label] }));
    };

    return openWindow({ id: WINDOW_ID, title: KIND[kind].title, build, menu, actions, help: windowHelp(kind), helpMore: () => openLibrary(windowPage(kind)) });
}
