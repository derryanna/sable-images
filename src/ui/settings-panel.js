// Screen 1: the settings panel inside the tavern's Extensions drawer.

import * as nl from '../../nai-library.js';
import { h, select, seg, row, switchRow, card, persistedSet, openMenu } from './dom.js';
import { getSettings, save, toast, askText, confirmBox, charName, userName, slayIsRunning } from '../st/host.js';
import { EXT_NAME, isKnownApiType } from '../core/settings.js';
import { visibleRows, naiVia, NAI_MODELS, NAI_ROUTES, API_NAMES, isNaiMedium, keyBinding, keyUsable, bindLegacyKey, rebindAfterAddress, KEY_MISMATCH_TEXT } from '../core/routes.js';
import { connectionSummary, pictureSummary, fineSummary, wardrobeSummary, charactersSummary, SAMPLER_NAMES } from '../core/summaries.js';
import { listProfiles, saveProfile, applyProfile, deleteProfile, defaultProfileName, textConnection } from '../core/profiles.js';
import { VALID_ASPECT_RATIOS, VALID_IMAGE_SIZES } from '../core/requests.js';
import { characterRefs, refNames } from '../core/refs.js';
import { fetchModelList, updateOutfitInjection, tavernProfiles } from '../engine/wardrobe-run.js';
import { defaultDescribePrompt, customDescribePrompt } from '../core/describe.js';
import { injectionDepth } from '../core/wardrobe.js';
import { fetchServerVibes, naisteraBase } from '../engine/novelai.js';
import { openEntryPicker, openStyleTextPicker, openVibesPicker, openRefsPicker } from './pickers.js';
import { openWardrobe, syncWandEntry } from './wardrobe-window.js';
import { openCharacters } from './characters-window.js';
import { tr, LANGUAGES, storedLanguage, storeLanguage } from '../core/i18n.js';

const OPEN_KEY = 'sable_images_open_v1';
const openCards = persistedSet(OPEN_KEY, ['picture']);
const modelCache = new Map();   // connection key → [model ids]
let root = null;

const SAVE_OPT = '__save__', DELETE_OPT = '__delete__', MANUAL_OPT = '__manual__';
const SEND_OPTIONS = [{ value: 'text', label: tr('Текст') }, { value: 'photo', label: tr('Фото') }, { value: 'both', label: tr('Оба') }, { value: 'none', label: tr('Нет') }];

function set(key, value, { rerender = true } = {}) {
    getSettings()[key] = value;
    save();
    if (rerender) renderSettings();
}

function textInput(key, { type = 'text', placeholder = '' } = {}) {
    const s = getSettings();
    const before = keyBinding(s);
    return h('input', {
        class: 'text_pole sbi-in', type, value: s[key] ?? '', placeholder, autocomplete: 'off', spellcheck: false,
        oninput: (e) => {
            s[key] = e.target.value;
            // A key belongs to the route and address it was typed for; it is withheld from any other.
            if (key === 'apiKey') s.apiKeyFor = keyBinding(s);
            save();
        },
        onchange: () => { if (key === 'endpoint' && rebindAfterAddress(s, before)) save(); renderSettings(); },
    });
}

function numberInput(key, { min, max, step = 1 } = {}) {
    const s = getSettings();
    return h('input', {
        class: 'text_pole sbi-in', type: 'number', value: s[key] ?? '', min, max, step, inputMode: 'decimal',
        oninput: (e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) { s[key] = n; save(); } },
        onchange: () => renderSettings(),
    });
}

const connKey = (c) => (c ? `${c.endpoint}|${c.apiKey.length}|${c.format}` : '');

async function loadModels(connection, button) {
    if (!connection) { toast('warning', tr('Сначала заполните адрес и ключ')); return; }
    if (button) button.disabled = true;
    try {
        const list = await fetchModelList(connection);
        modelCache.set(connKey(connection), list);
        toast('success', tr(`Моделей в списке: {0}`, list.length), 2000);
    } catch (e) { toast('error', tr(`Список моделей не получен: {0}`, e.message), 5000); }
    renderSettings();
}

/** Model select: nothing is preselected, the list comes from the connection itself. */
function modelSelect({ value, connection, onpick, extra = [] }) {
    const list = modelCache.get(connKey(connection)) || [];
    const options = [{ value: '', label: list.length ? tr('— выберите из списка —') : tr('— нажмите ⟳, чтобы получить список —') }];
    if (value && !list.includes(value)) options.push({ value, label: value });
    for (const id of list) options.push({ value: id, label: id });
    options.push({ value: MANUAL_OPT, label: tr('ввести название вручную…') }, ...extra);
    const el = select(options, value, async (v) => {
        if (v === MANUAL_OPT) {
            const typed = await askText(tr('Название модели, как его пишет ваш сервис:'), value || '');
            onpick(typed === null ? value : typed.trim());
        } else onpick(v);
    });
    const reload = h('button', { type: 'button', class: 'menu_button sbi-btn icon', title: tr('Обновить список моделей'), 'aria-label': tr('Обновить список моделей'), onclick: (e) => loadModels(connection, e.currentTarget) }, '⟳');
    return [el, reload];
}

// ── cards ──

function connectionCard(s, rows) {
    if (bindLegacyKey(s)) save();
    const keyOk = keyUsable(s);
    const profiles = listProfiles(s);
    const current = profiles.some(p => p.name === s.activeProfile) ? s.activeProfile : '';
    const profileOptions = [
        { value: '', label: profiles.length ? tr('— не выбран —') : tr('— нет сохранённых —') },
        ...profiles.map(p => ({ value: p.name, label: p.name })),
        { value: SAVE_OPT, label: tr('+ сохранить текущий…') },
        ...(current ? [{ value: DELETE_OPT, label: tr(`удалить «{0}»…`, current) }] : []),
    ];
    const onProfile = async (v) => {
        if (v === SAVE_OPT) {
            const name = (await askText(tr('Имя для этого подключения:'), current || defaultProfileName(s)) || '').trim();
            if (name && saveProfile(s, name)) { s.activeProfile = name; save(); toast('success', tr(`Подключение «{0}» сохранено`, name), 2000); }
        } else if (v === DELETE_OPT) {
            if (await confirmBox(tr(`Удалить сохранённое подключение «{0}»?`, current))) { deleteProfile(s, current); s.activeProfile = ''; save(); }
        } else if (v) {
            applyProfile(s, v); s.activeProfile = v; save(); updateOutfitInjection();
        } else { s.activeProfile = ''; save(); }
        renderSettings();
    };

    const apiOptions = Object.entries(API_NAMES).map(([value, label]) => ({ value, label: value === 'openai' ? tr(`{0} (банана и др.)`, label) : label }));
    if (!isKnownApiType(s.apiType)) apiOptions.push({ value: s.apiType, label: tr(`{0} (не перенесён)`, s.apiType), disabled: true });

    const check = async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
            if (s.apiType === 'novelai' && naiVia(s) === 'account') {
                const vibes = await fetchServerVibes();
                toast(vibes ? 'success' : 'warning', vibes ? tr('Плагин nai-vibe на месте. Токен NovelAI берётся из таверны.') : tr('Плагина nai-vibe нет: картинки пойдут через таверну, без вайбов и раздельных персонажей.'), 6000);
            } else if (s.apiType === 'novelai' && naiVia(s) === 'naistera') {
                const r = await fetch(`${naisteraBase(s)}/api/models`);
                toast(r.ok ? 'success' : 'error', r.ok ? tr('Naistera отвечает. Токен проверится на первой картинке.') : tr(`Naistera ответила {0}`, r.status), 5000);
            } else {
                if (!keyUsable(s)) throw new Error(KEY_MISMATCH_TEXT);
                const list = await fetchModelList({ endpoint: s.endpoint, apiKey: s.apiKey });
                modelCache.set(connKey(textConnection(s, '') || { endpoint: s.endpoint, apiKey: s.apiKey, format: 'openai' }), list);
                toast('success', tr(`Отвечает. Моделей в списке: {0}`, list.length), 4000);
            }
        } catch (err) { toast('error', tr(`Не отвечает: {0}`, err.message), 6000); }
        btn.disabled = false;
        renderSettings();
    };

    const drawConn = (s.apiType === 'gemini' || s.apiType === 'openai') && keyOk ? { endpoint: String(s.endpoint || '').trim(), apiKey: String(s.apiKey || '').trim(), format: s.apiType } : null;
    const body = [
        row(tr('Профиль'), select(profileOptions, current, onProfile, { 'aria-label': tr('Профиль') }),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn icon', 'aria-label': tr('Ещё: профили'), title: tr('Сохранить или удалить подключение'),
                onclick: (e) => {
                    const anchor = e.currentTarget;
                    // Any saved connection can be deleted from here, without switching to it first.
                    const removeOne = async (name) => {
                        if (!(await confirmBox(tr(`Удалить сохранённое подключение «{0}»?`, name)))) return;
                        deleteProfile(s, name);
                        if (s.activeProfile === name) s.activeProfile = '';
                        save(); renderSettings();
                    };
                    openMenu(anchor, [
                        { label: tr('Сохранить текущее как…'), onclick: () => onProfile(SAVE_OPT) },
                        profiles.length ? { label: tr('Удалить…'), danger: true, onclick: () => openMenu(anchor, profiles.map(p => ({ label: tr(`Удалить «{0}»`, p.name), danger: true, onclick: () => removeOne(p.name) }))) } : null,
                    ]);
                },
            }, '⋯')),
        row(tr('Чем рисуем'), select(apiOptions, s.apiType, (v) => set('apiType', v))),
        rows.address ? row(tr('Адрес'), textInput('endpoint', { placeholder: 'https://api.example.com' })) : null,
        rows.key ? row(tr('Ключ'), textInput('apiKey', { type: 'password', placeholder: naiVia(s) === 'naistera' && s.apiType === 'novelai' ? tr('токен Naistera') : '' })) : null,
        rows.key && !keyOk ? h('p', { class: 'sbi-hint warn' }, KEY_MISMATCH_TEXT) : null,
        rows.connModel ? row(tr('Модель'), ...modelSelect({ value: s.model, connection: drawConn?.endpoint && drawConn?.apiKey ? drawConn : null, onpick: (v) => set('model', v) })) : null,
        rows.tokenHint ? h('p', { class: 'sbi-hint' }, tr('Адрес и ключ не нужны: токен берётся из таверны.')) : null,
        !isKnownApiType(s.apiType) ? h('p', { class: 'sbi-hint warn' }, tr('Этот способ рисования сюда пока не перенесён. Выберите другой.')) : null,
        h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: check }, tr('Проверить')),
    ];
    return card('conn', tr('Подключение'), connectionSummary(s), body, openCards);
}

function pictureCard(s, rows) {
    nl.ensureNaiLibrary(s);
    const model = s.novelaiModel;
    const body = [];
    if (rows.route) body.push(row(tr('Откуда'), seg(NAI_ROUTES.map(r => ({ value: r.id, label: r.name })), naiVia(s), (v) => set('novelaiVia', v))));
    if (rows.naiModel) {
        const options = NAI_MODELS.map(m => ({ value: m.id, label: m.name }));
        if (!NAI_MODELS.some(m => m.id === model)) options.push({ value: model, label: model });
        body.push(row(tr('Модель'), select(options, model, (v) => set('novelaiModel', v))));
    }
    if (rows.naiSize) {
        body.push(row(tr('Размер'), select(nl.NAI_SIZE_PRESETS.map(p => ({ value: p.value, label: p.label })), s.novelaiAspectRatio || 'auto', (v) => set('novelaiAspectRatio', v))));
        if (s.novelaiAspectRatio === 'custom') {
            body.push(h('div', { class: 'sbi-row two' }, h('label', { class: 'sbi-k' }, tr('Ширина × высота')),
                h('div', { class: 'sbi-two' }, numberInput('novelaiWidth', { min: 64, max: 2048, step: 64 }), numberInput('novelaiHeight', { min: 64, max: 2048, step: 64 }))));
        }
    }
    if (rows.ratio) {
        body.push(h('div', { class: 'sbi-row two' }, h('label', { class: 'sbi-k' }, tr('Размер')), h('div', { class: 'sbi-two' },
            select([{ value: 'auto', label: tr('Из промпта') }, ...VALID_ASPECT_RATIOS.map(r => ({ value: r, label: r }))], s.aspectRatio || 'auto', (v) => set('aspectRatio', v), { 'aria-label': tr('Пропорции') }),
            select(VALID_IMAGE_SIZES.map(v => ({ value: v, label: v })), s.imageSize || '1K', (v) => set('imageSize', v), { 'aria-label': tr('Разрешение') }))));
    }
    const pick = (label, value, onclick) => h('div', { class: 'sbi-row pick' }, h('span', { class: 'sbi-k' }, label), h('span', { class: 'sbi-val', title: value }, value),
        h('button', { type: 'button', class: 'menu_button sbi-btn', onclick }, tr('Выбрать')));
    if (s.apiType === 'novelai') {
        body.push(pick(tr('Стиль'), nl.naiStyleLabel(s, model), () => openEntryPicker('styles', renderSettings)));
    } else {
        body.push(pick(tr('Стиль'), s.slayStyleName || (s.slayStyle ? s.slayStyle.slice(0, 40) : tr('как написано в блоке')), () => openStyleTextPicker(renderSettings)));
    }
    if (rows.negative) {
        const neg = nl.activeNaiNegativeEntry(s, model);
        body.push(pick(tr('Негатив'), neg?.name || (s.naiActiveNegative === '' ? tr('без негатива') : tr('Домашний негатив')), () => openEntryPicker('negatives', renderSettings)));
    }
    if (rows.vibes) {
        const on = (s.novelaiVibes || []).filter(v => v.enabled);
        body.push(pick(tr('Вайбы'), on.length ? on.map(v => `${v.name} ${v.strength}`).join(', ') : tr('нет'), () => openVibesPicker(renderSettings)));
    }
    if (rows.refs) {
        const n = nl.activeNaiPreciseRefs(s).length;
        const portraits = s.novelaiPortraitRefs ? tr(' + портреты') : '';
        body.push(pick(tr('Референсы'), tr(`{0}{1} · {2} Anlas за штуку`, n ? tr(`{0} шт.`, n) : tr('нет'), portraits, nl.NAI_REF_COST), () => openRefsPicker(renderSettings)));
    }
    if (rows.anlas) body.push(switchRow(tr('Разрешить платные картинки (Anlas)'), s.novelaiAllowAnlas === true, (v) => set('novelaiAllowAnlas', v)));
    return card('picture', tr('Картинка'), pictureSummary(s, nl.NAI_SIZE_PRESETS), body, openCards);
}

function fineCard(s, rows) {
    const params = nl.normalizeNaiParams(s);
    const field = (label, input) => h('div', {}, h('label', {}, label), input);
    const four = [];
    if (!rows.fineLocked) four.push(field(tr('Шаги'), numberInput('novelaiSteps', { min: 1, max: nl.NAI_MAX_STEPS })));
    four.push(field('CFG', numberInput('novelaiCfgScale', { min: 0, max: 10, step: 0.1 })));
    if (!rows.fineLocked) four.push(field('Rescale', numberInput('novelaiCfgRescale', { min: 0, max: 1, step: 0.02 })));
    if (rows.seed) four.push(field(tr('Сид'), numberInput('novelaiSeed', { min: -1 })));
    const body = [h('div', { class: 'sbi-four' }, four)];
    if (!rows.fineLocked) body.push(row(tr('Сэмплер'), select(Object.keys(SAMPLER_NAMES).map(v => ({ value: v, label: nl.NAI_SAMPLERS[v] || SAMPLER_NAMES[v] })), s.novelaiSampler, (v) => set('novelaiSampler', v))));
    if (rows.schedule && !rows.fineLocked) body.push(row(tr('Шум'), select(nl.NAI_NOISE_SCHEDULES.map(v => ({ value: v, label: v })), s.novelaiNoiseSchedule, (v) => set('novelaiNoiseSchedule', v))));
    body.push(switchRow(tr('Теги качества, как на сайте NovelAI'), s.novelaiQuality !== false, (v) => set('novelaiQuality', v)));
    if (rows.fineLocked) body.push(h('p', { class: 'sbi-hint' }, tr('Medium Effort сам ставит 14 шагов, Euler A и rescale 0.')));
    if (rows.anlas) {
        const [w, hgt] = nl.resolveNaiSize(s, null, '2:3');
        const cost = nl.naiCost({ width: w, height: hgt, steps: params.steps });
        if (!cost.free) {
            body.push(h('p', { class: 'sbi-hint warn' }, s.novelaiAllowAnlas
                ? tr(`На аккаунте это стоит Anlas: {0}.`, cost.reasons.join(', '))
                : tr(`Платные картинки не разрешены, поэтому будет ужато до бесплатного ({0}).`, cost.reasons.join(', '))));
        }
    }
    return card('fine', tr('Тонкие настройки'), fineSummary(s, params), body, openCards);
}

function wardrobeCard(s) {
    const w = s.wardrobe;
    const setW = (key, value) => { w[key] = value; save(); updateOutfitInjection(); syncWandEntry(); renderSettings(); };
    // The same list Sable Trackers shows: the tavern's own connection profiles.
    const profiles = tavernProfiles();
    const chosen = profiles.find(p => p.id === w.describeProfileId);
    const options = [{ value: '', label: tr('— выберите профиль —') }, ...profiles.map(p => ({ value: p.id, label: p.cc ? p.name : tr(`{0} (не Chat Completion)`, p.name), disabled: !p.cc }))];
    if (w.describeProfileId && !chosen) options.push({ value: w.describeProfileId, label: tr('профиль удалён'), disabled: true });
    const body = [
        h('button', { type: 'button', class: 'menu_button sbi-btn full', style: { margin: '6px 0 4px' }, onclick: () => openWardrobe() }, tr('Открыть гардероб')),
        row(tr('Слать за героя'), seg(SEND_OPTIONS, w.sendBot, (v) => setW('sendBot', v))),
        row(tr('Слать за меня'), seg(SEND_OPTIONS, w.sendUser, (v) => setW('sendUser', v))),
        row(tr('Описания через'), select(options, w.describeProfileId, (v) => setW('describeProfileId', v), { 'aria-label': tr('Профиль подключения для описаний одежды') })),
        h('p', { class: 'sbi-hint' }, profiles.length
            ? tr('Одежду по картинке описывает модель этого профиля подключения таверны. Не выбран: вещи добавляются без описания.')
            : tr('В таверне пока нет профилей подключения: сохраните один в «Подключении API», и он появится здесь.')),
        switchRow(tr('Описывать новые вещи сразу'), w.autoDescribe !== false, (v) => setW('autoDescribe', v)),
        switchRow(tr('Спрашивать про вещи без описания'), w.askUndescribed !== false, (v) => setW('askUndescribed', v)),
        switchRow(tr('Кнопка гардероба в чате'), w.showFloatingBtn === true, (v) => setW('showFloatingBtn', v)),
    ];
    return card('wardrobe', tr('Гардероб'), wardrobeSummary(w, chosen?.name || ''), body, openCards);
}

function charactersCard(s) {
    const names = refNames(characterRefs(s, charName()), charName(), userName());
    return card('chars', tr('Персонажи'), charactersSummary(names),
        h('button', { type: 'button', class: 'menu_button sbi-btn full', style: { marginTop: '6px' }, onclick: () => openCharacters(renderSettings) }, tr('Открыть портреты')), openCards);
}

// The language is read when the page loads, so a new choice is kept and the person is told to reload.
function languageRow() {
    const names = { auto: tr('Как в таверне'), ru: 'Русский', en: 'English' };
    return row(tr('Язык меню'), select(LANGUAGES.map(v => ({ value: v, label: names[v] })), storedLanguage(), (v) => {
        storeLanguage(v);
        toast('info', tr('Язык меню сменится после перезагрузки страницы.'), 5000);
    }, { 'aria-label': tr('Язык меню') }));
}

function dangerCard(s) {
    const w = s.wardrobe;
    // The instruction the describing model gets with a wardrobe picture: the built-in one until a person writes their own.
    const promptRow = (label, key, category) => {
        const own = customDescribePrompt(w, category);
        return h('div', { class: 'sbi-row pick' }, h('span', { class: 'sbi-k' }, label), h('span', { class: 'sbi-val', title: own || defaultDescribePrompt(category, w.describePromptStyle) }, own ? tr('свой') : tr('встроенный')),
            h('button', {
                type: 'button', class: 'menu_button sbi-btn', onclick: async () => {
                    const text = await askText(tr(`Что сказать модели, когда она описывает {0} по картинке. Пустое поле вернёт встроенный текст.`, category === 'hair' ? tr('причёску') : tr('одежду')), own || defaultDescribePrompt(category, w.describePromptStyle), { rows: 10 });
                    if (text === null) return;
                    const next = text.trim();
                    w[key] = next === defaultDescribePrompt(category, w.describePromptStyle) ? '' : next;
                    save(); renderSettings();
                },
            }, tr('Изменить')));
    };
    const depth = h('input', {
        class: 'text_pole sbi-in', type: 'number', min: 0, max: 50, step: 1, value: injectionDepth(w), inputMode: 'numeric', 'aria-label': tr('Глубина заметки об одежде'),
        oninput: (e) => { if (e.target.value === '') return; w.injectDepth = injectionDepth({ injectDepth: e.target.value }); save(); updateOutfitInjection(); },
        onchange: () => renderSettings(),
    });
    return card('danger', tr('Опасная зона'), tr('для тех, кто любит крутить'), [
        switchRow(tr('Модель выбирает блок, а не панель'), s.novelaiModelFromBlock === true, (v) => set('novelaiModelFromBlock', v)),
        switchRow(tr('Склеивать куски одежды в коллаж (эксперимент)'), s.wardrobe.experimentalCollage === true, (v) => { s.wardrobe.experimentalCollage = v; save(); renderSettings(); }),
        promptRow(tr('Описание одежды'), 'describePromptOutfit', 'full'),
        promptRow(tr('Описание причёски'), 'describePromptHair', 'hair'),
        row(tr('Глубина одежды'), depth),
        h('p', { class: 'sbi-hint' }, tr('Глубина: на сколько сообщений от конца чата стоит заметка «сейчас надето». 0 = в самом конце, сильнее всего.')),
    ], openCards);
}

export function renderSettings() {
    if (!root) return;
    const s = getSettings();
    const rows = visibleRows(s);
    // Re-rendering replaces every control: remember which one had the focus and give it back afterwards.
    const FOCUSABLE = 'button, input, select, summary, textarea';
    const focusIndex = root.contains(document.activeElement) ? [...root.querySelectorAll(FOCUSABLE)].indexOf(document.activeElement) : -1;
    const setWardrobe = (v) => { s.wardrobe.wardrobeEnabled = v; save(); updateOutfitInjection(); syncWandEntry(); renderSettings(); };
    const top = h('div', { class: 'sbi-top' },
        switchRow(tr('Включено'), s.enabled !== false, (v) => set('enabled', v)),
        switchRow(tr('Гардероб'), s.wardrobe.wardrobeEnabled !== false, setWardrobe),
        switchRow('ExtBlocks', s.externalBlocks === true, (v) => set('externalBlocks', v)));
    root.replaceChildren(...[top,
        slayIsRunning() ? h('p', { class: 'sbi-hint warn' }, tr('SLAY Images тоже включён, поэтому картинки сейчас рисует он. Оставьте включённым что-то одно.')) : null,
        connectionCard(s, rows), pictureCard(s, rows), rows.fine ? fineCard(s, rows) : null, wardrobeCard(s), charactersCard(s), dangerCard(s), languageRow()].filter(Boolean));
    if (focusIndex >= 0) root.querySelectorAll(FOCUSABLE)[focusIndex]?.focus({ preventScroll: true });
}

/**
 * Put the panel into the Extensions drawer, as the tavern's own folding drawer
 * (the tavern itself opens and closes it and draws its header). Safe to call twice.
 */
export function mountSettings() {
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return false;
    let panel = document.getElementById('sable_images_panel');
    if (!panel) {
        root = h('div', { class: 'inline-drawer-content sbi-body' });
        panel = h('div', { class: 'sbi sbi-panel', id: 'sable_images_panel' },
            h('div', { class: 'inline-drawer' },
                h('div', { class: 'inline-drawer-toggle inline-drawer-header' }, h('b', {}, EXT_NAME), h('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
                root));
        host.appendChild(panel);
    } else root = panel.querySelector('.inline-drawer-content');
    renderSettings();
    return true;
}
