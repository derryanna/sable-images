// The windows behind «Выбрать»: styles and negatives (NovelAI library), style text for other services,
// vibes and Precise References.

import * as nl from '../../nai-library.js';
import { h, select, seg, toggle, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, askText, confirmBox, headers } from '../st/host.js';
import { pickFile, downloadText } from '../st/files.js';
import { fetchServerVibes, fetchServerRefs, prepareRefFile, NAI_VIBE_API } from '../engine/novelai.js';
import { upsertPreciseRef } from '../core/refs.js';
import { tr } from '../core/i18n.js';

const KIND = {
    styles: { title: tr('Стили'), one: tr('стиль'), none: tr('Без стиля: тап по включённому выключает его.') },
    negatives: { title: tr('Негативы'), one: tr('негатив'), none: tr('Без негатива: тап по включённому выключает его.') },
};
const MODEL_OPTIONS = [{ value: '4.5', label: 'V4.5' }, { value: 'v5', label: 'V5' }, { value: 'any', label: tr('Любая') }];

/** Styles or negatives of the NovelAI library: tap = on / off, the rest behind ⋯. */
export function openEntryPicker(kind, onchange = () => {}) {
    let query = '';
    let editing = null;   // { id | null, name, value, model }
    const changed = () => { save(); onchange(); };

    const build = (body, api) => {
        const s = getSettings();
        nl.ensureNaiLibrary(s);
        const model = s.novelaiModel;
        const slot = nl.naiModelKey(model);

        if (editing) {
            const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: editing.name, placeholder: tr('Название'), 'aria-label': tr('Название') });
            const value = h('textarea', { class: 'text_pole sbi-in', rows: 7, placeholder: tr('Теги через запятую'), 'aria-label': tr('Теги') }, editing.value);
            let entryModel = editing.model || 'any';
            const modelSeg = kind === 'styles' ? h('div', { class: 'sbi-row' }, h('label', { class: 'sbi-k' }, tr('Для модели')), h('div', {})) : null;
            const drawSeg = () => modelSeg?.lastChild.replaceWith(seg(MODEL_OPTIONS, entryModel, (v) => { entryModel = v; drawSeg(); }));
            drawSeg();
            const done = () => { editing = null; api.rerender(); };
            body.append(name, value, ...(modelSeg ? [modelSeg] : []), h('div', { class: 'sbi-actions' },
                h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: done }, tr('Отмена')),
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn', onclick: () => {
                        if (!value.value.trim()) { toast('warning', tr('Пусто: впишите теги')); return; }
                        const data = { name: name.value, value: value.value, model: entryModel };
                        if (editing.id) nl.updateNaiEntry(s, kind, editing.id, data); else nl.addNaiEntry(s, kind, data);
                        changed(); done();
                    },
                }, tr('Сохранить'))));
            name.focus();
            return;
        }

        const search = h('input', { class: 'text_pole sbi-in', type: 'search', value: query, placeholder: tr('Поиск'), 'aria-label': tr('Поиск'), oninput: (e) => { query = e.target.value; drawList(); } });
        const listEl = h('div', {});
        // Only the style of the model family in use is ticked: the other family keeps its own choice.
        const isOn = (e) => kind === 'styles' ? s.naiActiveStyle?.[slot] === e.id : s.naiActiveNegative === e.id;
        const drawList = () => {
            const found = nl.filterNaiEntries(nl.naiEntries(s, kind), query);
            if (s.naiLibrarySort === 'alpha') found.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru', { sensitivity: 'base', numeric: true }));
            const all = nl.favFirst(found);
            // Styles written for the other model family cannot be active now: they stay in the list, below the rest.
            const fits = (e) => kind !== 'styles' || e.model === 'any' || e.model === slot;
            const entries = [...all.filter(fits), ...all.filter(e => !fits(e))];
            listEl.replaceChildren(...entries.map(e => h('div', { class: `sbi-line${isOn(e) ? ' on' : ''}` },
                h('button', {
                    type: 'button', class: `sbi-favbtn${e.fav ? ' on' : ''}`, 'aria-pressed': e.fav ? 'true' : 'false', 'aria-label': tr(`Избранное: {0}`, e.name), title: e.fav ? tr('Убрать из избранного') : tr('В избранное'),
                    onclick: () => { nl.updateNaiEntry(s, kind, e.id, { fav: !e.fav }); changed(); drawList(); },
                }, e.fav ? '★' : '☆'),
                h('button', {
                    type: 'button', class: 'sbi-pickrow', title: e.value, onclick: () => {
                        if (kind === 'styles') {
                            // Choosing a library style ends a try-on carried over from the old extension, which would win otherwise.
                            if (nl.clearNaiTryStyle(s)) toast('info', tr('Примерка снята'), 2000);
                            nl.toggleActiveNaiStyle(s, e.id, model);
                        } else nl.toggleActiveNaiNegative(s, e.id);
                        changed(); drawList();
                    },
                }, e.name || tr('(без названия)')),
                kind === 'styles' && e.model !== 'any' ? h('span', { class: 'sbi-meta' }, e.model === 'v5' ? 'V5' : 'V4.5') : null,
                h('button', {
                    type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, e.name), onclick: (ev) => openMenu(ev.currentTarget, [
                        { label: tr('Изменить'), onclick: () => { editing = { id: e.id, name: e.name, value: e.value, model: e.model }; api.rerender(); } },
                        { label: tr('Сделать копию'), onclick: () => { nl.duplicateNaiEntry(s, kind, e.id); changed(); drawList(); } },
                        { label: tr('Удалить'), danger: true, onclick: async () => { if (await confirmBox(tr(`Удалить «{0}»?`, e.name))) { nl.removeNaiEntry(s, kind, e.id); changed(); drawList(); } } },
                    ]),
                }, '⋯'))));
            if (!entries.length) listEl.append(h('p', { class: 'sbi-hint' }, query ? tr('Ничего не нашлось.') : tr('Пока пусто.')));
        };
        drawList();
        body.append(search, listEl,
            h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => { editing = { id: null, name: '', value: '', model: kind === 'styles' ? slot : undefined }; api.rerender(); } }, tr(`＋ Добавить {0}`, KIND[kind].one)),
            h('p', { class: 'sbi-hint' }, tr('Тап по строке включает её, второй тап выключает. ★ = избранное, оно сверху. ⋯ = изменить, копия, удалить.')));
    };

    // Frequent actions are icon buttons in the window header; rare ones stay in the ⋯ menu with a leading icon.
    const actions = (api) => ({
        add: {
            label: tr(`Добавить {0}`, KIND[kind].one), icon: 'fa-plus', onclick: () => {
                const st = getSettings();
                editing = { id: null, name: '', value: '', model: kind === 'styles' ? nl.naiModelKey(st.novelaiModel) : undefined }; api.rerender();
            },
        },
        post:
        kind === 'styles' ? {
            label: tr('Стиль из поста или промпта…'), icon: 'fa-paste', onclick: async () => {
                const text = await askText(tr('Вставьте пост с генерацией или промпт. В стиль попадут художники и теги качества, сцена отрежется.'), '', { rows: 8 });
                if (!text) return;
                const r = nl.parseNaiStylePost(text);
                if (!r.value) { toast('warning', tr('В тексте не нашлось тегов стиля')); return; }
                editing = { id: null, name: r.name, value: r.value, model: r.model || 'any' }; api.rerender();
            },
        } : null,
        gallery:
        kind === 'styles' ? { label: tr('Открыть галерею стилей'), icon: 'fa-images', onclick: () => window.open(nl.NAI_GALLERY_URL, '_blank', 'noopener') } : null,
        image:
        kind === 'styles' ? {
            label: tr('Стиль из картинки NovelAI…'), icon: 'fa-image', onclick: async () => {
                const file = await pickFile('image/*');
                if (!file) return;
                try {
                    const meta = nl.parseNaiImageMeta(new Uint8Array(await file.arrayBuffer()));
                    const value = meta?.prompt ? nl.extractNaiStyle(meta.prompt) : '';
                    if (!value) { toast('warning', tr('В этой картинке нет промпта NovelAI')); return; }
                    editing = { id: null, name: file.name.replace(/\.[^.]+$/, ''), value, model: meta.model || 'any' }; api.rerender();
                } catch (e) { toast('error', tr(`Картинка не прочиталась: {0}`, e.message)); }
            },
        } : null,
        import:
        {
            label: tr('Импорт из файла…'), icon: 'fa-file-import', onclick: async () => {
                const file = await pickFile('.json,application/json');
                if (!file) return;
                try {
                    const s = getSettings();
                    const n = nl.importNaiLibrary(s, await file.text(), { model: 'any' });
                    changed(); api.rerender();
                    toast('success', tr(`Добавлено: стилей {0}, негативов {1}`, n.styles, n.negatives));
                } catch (e) { toast('error', tr(`Файл не подошёл: {0}`, e.message)); }
            },
        },
        export: { label: tr('Экспорт в файл'), icon: 'fa-file-export', onclick: () => downloadText('nai-library.json', JSON.stringify(nl.exportNaiLibrary(getSettings()), null, 2)) },
    });
    const sortItem = (api) => {
        const s = getSettings(), alpha = s.naiLibrarySort === 'alpha';
        return { label: alpha ? tr('Порядок: как добавлены') : tr('Порядок: по алфавиту'), icon: alpha ? 'fa-clock-rotate-left' : 'fa-arrow-down-a-z', onclick: () => { s.naiLibrarySort = alpha ? 'added' : 'alpha'; save(); api.rerender(); } };
    };
    const menu = (api) => { const a = actions(api); return [sortItem(api), a.image, a.import, a.export].filter(Boolean).map(it => ({ ...it, label: [h('i', { class: `fa-solid fa-fw ${it.icon} sbi-mi`, 'aria-hidden': 'true' }), it.label] })); };

    const api = openWindow({ id: 'sable_images_picker', title: KIND[kind].title, build, menu });
    const head = document.querySelector('#sable_images_picker .sbi-winhead');
    const more = head?.querySelector(`button[aria-label="${tr('Ещё')}"]`);
    const a = actions(api);
    for (const it of [a.add, a.gallery, a.post]) {
        if (!it || !more) continue;
        more.before(h('button', { type: 'button', class: 'menu_button sbi-btn ghost', 'aria-label': it.label.replace('…', ''), title: it.label.replace('…', ''), onclick: it.onclick },
            h('i', { class: `fa-solid ${it.icon}`, 'aria-hidden': 'true' })));
    }
    return api;
}

/** Style for services that read prose: one text that replaces the block's own style. */
export function openStyleTextPicker(onchange = () => {}) {
    return openWindow({
        id: 'sable_images_picker', title: tr('Стиль'),
        build: (body, api) => {
            const s = getSettings();
            const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: s.slayStyleName || '', placeholder: tr('Название (для себя)'), 'aria-label': tr('Название') });
            const value = h('textarea', { class: 'text_pole sbi-in', rows: 7, placeholder: tr('Описание стиля словами'), 'aria-label': tr('Описание стиля') }, s.slayStyle || '');
            const apply = (n, v) => { s.slayStyleName = n; s.slayStyle = v; save(); onchange(); api.close(); };
            body.append(name, value,
                h('p', { class: 'sbi-hint' }, tr('Этот текст заменит стиль, который пишет блок. Пусто = оставить стиль блока.')),
                h('div', { class: 'sbi-actions' },
                    h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => apply('', '') }, tr('Очистить')),
                    h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => apply(name.value.trim(), value.value.trim()) }, tr('Сохранить'))));
        },
    });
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
        body.append(h('div', {}, list.map(v => h('div', { class: 'sbi-line' },
            toggle(v.enabled, (on) => { v.enabled = on; changed(); }, v.name),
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
                const file = await pickFile('.naiv4vibe,application/json');
                if (!file) return;
                const r = await fetch(`${NAI_VIBE_API}/vibes`, { method: 'POST', headers: headers(), body: JSON.stringify({ name: file.name, file: await file.text() }) });
                if (!r.ok) { toast('error', await r.text().catch(() => tr('Файл не подошёл'))); return; }
                api.rerender();
            },
        }, tr('＋ Загрузить .naiv4vibe')));
    };
    return openWindow({ id: 'sable_images_picker', title: tr('Вайбы'), build });
}

/** Precise References (V5 through the own account): pictures on the server, paid per picture. */
export function openRefsPicker(onchange = () => {}) {
    const changed = () => { save(); onchange(); };
    const build = async (body, api) => {
        const s = getSettings();
        body.append(h('p', { class: 'sbi-hint' }, tr('Загружаю список…')));
        const server = await fetchServerRefs();
        body.replaceChildren();
        if (!server) { body.append(h('p', { class: 'sbi-hint warn' }, tr('Референсы недоступны: на сервере нет плагина nai-vibe или он старый.'))); return; }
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
                    const file = await pickFile('image/*');
                    if (!file) return;
                    try {
                        const { image, thumb } = await prepareRefFile(file);
                        const r = await fetch(`${NAI_VIBE_API}/refs`, { method: 'POST', headers: headers(), body: JSON.stringify({ name: file.name, image }) });
                        if (!r.ok) throw new Error(await r.text().catch(() => tr(`сервер ответил {0}`, r.status)));
                        const { name } = await r.json();
                        // Same name as an existing reference: its switch, kind and strength stay, only the thumbnail changes.
                        s.novelaiPreciseRefs = upsertPreciseRef(list, name, thumb);
                        changed(); api.rerender();
                    } catch (e) { toast('error', tr(`Не загрузилось: {0}`, e.message)); }
                },
            }, tr('＋ Загрузить картинку')),
            h('div', { class: 'sbi-row wide' }, h('span', {}, tr('Слать портреты и надетую одежду персонажей')), toggle(s.novelaiPortraitRefs === true, (on) => { s.novelaiPortraitRefs = on; changed(); }, tr('Слать портреты и надетую одежду персонажей'))),
            h('p', { class: 'sbi-hint' }, tr(`Каждая отправленная картинка стоит {0} Anlas. Портрет уходит, когда персонаж назван в блоке картинки.`, nl.NAI_REF_COST)));
    };
    return openWindow({ id: 'sable_images_picker', title: tr('Референсы'), build });
}
