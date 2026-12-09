// Style for the services that read prose: the person's saved style texts («Мои») and a catalogue of ready-made
// ones with pictures («Готовые»). The style that is on replaces the style the block writes.

import { h, seg, chip, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, confirmBox } from '../st/host.js';
import { loadProseCatalogue } from '../st/catalogues.js';
import {
    ensureTextStyles, textStyles, addTextStyle, updateTextStyle, removeTextStyle, duplicateTextStyle, toggleTextStyle, useTextStyle,
    PROSE_KINDS, proseKindsOf, filterProse,
} from '../core/text-styles.js';
import { windowHelp } from '../core/helper.js';
import { tr } from '../core/i18n.js';
import { openLibrary } from './library-window.js';
import { windowPage } from '../core/library.js';

const WINDOW_ID = 'sable_images_picker';

export function openStyleTextPicker(onchange = () => {}) {
    const first = getSettings();
    if (ensureTextStyles(first)) save();
    let tab = textStyles(first).length ? 'mine' : 'ready';
    let editing = null;      // { id | null, name, value }
    let shown = null;        // a catalogue style opened to read its words
    let shownPic = 0;
    let gridTop = 0;         // where the catalogue was scrolled to when a style was opened
    let catalogue = null, error = '', loading = false, kind = '', query = '';
    const changed = () => { save(); onchange(); };

    const editor = (body, api, s) => {
        const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: editing.name, placeholder: tr('Название (для себя)'), 'aria-label': tr('Название') });
        const value = h('textarea', { class: 'text_pole sbi-in', rows: 9, placeholder: tr('Описание стиля словами'), 'aria-label': tr('Описание стиля') }, editing.value);
        const done = () => { editing = null; api.rerender(); };
        body.append(name, value,
            h('p', { class: 'sbi-hint' }, tr('Включённый стиль заменяет стиль, который пишет блок.')),
            h('div', { class: 'sbi-actions' },
                h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: done }, tr('Отмена')),
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn', onclick: () => {
                        if (!value.value.trim()) { toast('warning', tr('Пусто: впишите описание стиля')); return; }
                        if (editing.id) updateTextStyle(s, editing.id, { name: name.value, value: value.value });
                        else addTextStyle(s, { name: name.value, value: value.value });
                        tab = 'mine';
                        changed(); done();
                    },
                }, tr('Сохранить'))));
        if (!editing.id) name.focus();
    };

    const mine = (body, api, s) => {
        const list = textStyles(s);
        body.append(h('div', {}, list.map(e => h('div', { class: `sbi-line${s.textStyleActive === e.id ? ' on' : ''}` },
            h('button', { type: 'button', class: 'sbi-pickrow', title: e.value.slice(0, 300), onclick: () => { toggleTextStyle(s, e.id); changed(); api.rerender(); } }, e.name),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, e.name), onclick: (ev) => openMenu(ev.currentTarget, [
                    { label: tr('Изменить'), onclick: () => { editing = { id: e.id, name: e.name, value: e.value }; api.rerender(); } },
                    { label: tr('Сделать копию'), onclick: () => { duplicateTextStyle(s, e.id); changed(); api.rerender(); } },
                    { label: tr('Удалить'), danger: true, onclick: async () => { if (await confirmBox(tr(`Удалить «{0}»?`, e.name))) { removeTextStyle(s, e.id); changed(); api.rerender(); } } },
                ]),
            }, '⋯')))));
        if (!list.length) body.append(h('p', { class: 'sbi-hint' }, tr('Пока пусто. Готовые стили с картинками лежат во вкладке «Готовые».')));
        body.append(
            h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => { editing = { id: null, name: '', value: '' }; api.rerender(); } }, tr('＋ Добавить свой стиль')),
            h('p', { class: 'sbi-hint' }, tr('Тап включает стиль, второй тап выключает: тогда картинка рисуется в стиле, который пишет блок. ⋯ = изменить слова, копия, удалить.')));
    };

    const detail = (body, api, s) => {
        const saved = textStyles(s).some(e => e.value === shown.value);
        const pics = shown.images;
        const img = pics.length ? h('img', { class: 'sbi-gpic', alt: '', src: pics[shownPic % pics.length] }) : null;
        const count = h('span', { class: 'sbi-who' }, pics.length > 1 ? `${(shownPic % pics.length) + 1} / ${pics.length}` : '');
        const step = (d) => { shownPic = (shownPic + d + pics.length) % pics.length; img.src = pics[shownPic]; count.textContent = `${shownPic + 1} / ${pics.length}`; };
        body.append(
            h('div', { class: 'sbi-lookhead' },
                h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { shown = null; api.rerender(); body.scrollTop = gridTop; } }, tr('‹ Назад')),
                h('b', {}, shown.name)),
            img,
            pics.length > 1 ? h('div', { class: 'sbi-crop-row' }, count,
                h('button', { type: 'button', class: 'menu_button sbi-btn icon', 'aria-label': tr('Предыдущая картинка'), onclick: () => step(-1) }, '‹'),
                h('button', { type: 'button', class: 'menu_button sbi-btn icon', 'aria-label': tr('Следующая картинка'), onclick: () => step(1) }, '›')) : null,
            shown.about ? h('p', { class: 'sbi-hint' }, shown.about) : null,
            h('div', { class: 'sbi-sent sbi-words' }, shown.value),
            h('div', { class: 'sbi-actions' },
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn', disabled: saved, onclick: () => {
                        addTextStyle(s, { name: shown.name, value: shown.value });
                        toast('success', tr(`«{0}» сохранён в «Мои».`, shown.name), 2500);
                        shown = null; changed(); api.rerender();
                    },
                }, saved ? tr('Уже в «Моих»') : tr('Сохранить в мои')),
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn', onclick: () => {
                        const entry = addTextStyle(s, { name: shown.name, value: shown.value });
                        if (entry) useTextStyle(s, entry.id);
                        toast('success', tr(`«{0}» включён: следующие картинки пойдут в этом стиле.`, shown.name), 3000);
                        shown = null; tab = 'mine'; changed(); api.rerender();
                    },
                }, tr('Взять'))),
            h('p', { class: 'sbi-hint' }, tr('«Взять» сохраняет стиль в «Мои» и включает его сейчас. Слова потом можно изменить.')));
    };

    const ready = (body, api, s) => {
        if (error) {
            body.append(h('p', { class: 'sbi-hint warn' }, tr(`Каталог не загрузился ({0}). Нужен интернет. «Мои» работают как всегда.`, error)),
                h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => { error = ''; api.rerender(); } }, tr('Попробовать ещё раз')));
            return;
        }
        if (!catalogue) {
            body.append(h('p', { class: 'sbi-hint' }, tr('Загружаю каталог…')));
            if (loading) return;
            loading = true;
            loadProseCatalogue().then((list) => { catalogue = list; }, (e) => { error = e?.message || tr('нет ответа'); })
                .finally(() => { loading = false; if (document.getElementById(WINDOW_ID)?.contains(body) && tab === 'ready' && !editing && !shown) api.rerender(); });
            return;
        }
        const chips = h('div', { class: 'sbi-chips scroll' });
        const grid = h('div', { class: 'sbi-ggrid' });
        const kinds = proseKindsOf(catalogue);
        const drawChips = () => chips.replaceChildren(chip(tr('Все'), kind === '', () => { kind = ''; drawChips(); drawGrid(); }),
            ...kinds.map(k => chip(PROSE_KINDS[k], kind === k, () => { kind = kind === k ? '' : k; drawChips(); drawGrid(); })));
        const drawGrid = () => {
            const list = filterProse(catalogue, query, kind);
            grid.replaceChildren(...list.map(st => h('button', { type: 'button', class: `sbi-gcard${s.slayStyle === st.value ? ' on' : ''}`, onclick: () => { gridTop = body.scrollTop; shown = st; shownPic = 0; api.rerender(); body.scrollTop = 0; } },
                st.images[0] ? h('img', { loading: 'lazy', alt: '', src: st.images[0] }) : h('span', { class: 'sbi-gnopic' }, '🎨'),
                h('span', { class: 'sbi-nm' }, textStyles(s).some(e => e.value === st.value) ? `✓ ${st.name}` : st.name))));
            if (!list.length) grid.append(h('p', { class: 'sbi-hint' }, tr('Ничего не нашлось.')));
        };
        drawChips(); drawGrid();
        body.append(chips,
            h('input', { class: 'text_pole sbi-in', type: 'search', value: query, placeholder: tr('Поиск'), 'aria-label': tr('Поиск'), oninput: (e) => { query = e.target.value; drawGrid(); } }),
            grid,
            h('p', { class: 'sbi-hint' }, tr('Тап показывает картинку покрупнее и слова стиля. ✓ = уже в «Моих».')));
    };

    const build = (body, api) => {
        const s = getSettings();
        ensureTextStyles(s);
        if (editing) { editor(body, api, s); return; }
        if (shown) { detail(body, api, s); return; }
        body.append(seg([{ value: 'mine', label: tr('Мои') }, { value: 'ready', label: tr('Готовые') }], tab, (v) => { tab = v; api.rerender(); }, { class: 'sbi-seg sbi-tabs' }));
        if (tab === 'ready') ready(body, api, s); else mine(body, api, s);
    };

    return openWindow({
        id: WINDOW_ID, title: tr('Стиль'), build, help: windowHelp('textstyles'), helpMore: () => openLibrary(windowPage('textstyles')),
        actions: [{ icon: 'fa-plus', label: tr('Добавить свой стиль'), onclick: (api) => { shown = null; editing = { id: null, name: '', value: '' }; api.rerender(); } }],
    });
}
