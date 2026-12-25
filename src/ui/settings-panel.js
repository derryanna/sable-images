// Screen 1: the settings panel inside the tavern's Extensions drawer.

import * as nl from '../../nai-library.js';
import { h, select, seg, row, switchRow, card, persistedSet, openMenu } from './dom.js';
import { ctx, getSettings, save, toast, askText, confirmBox, charName, userName, slayIsRunning, headers, getLog } from '../st/host.js';
import { copyText } from '../st/files.js';
import { EXT_NAME, isKnownApiType, retryCount, retryDelaySeconds } from '../core/settings.js';
import { visibleRows, naiVia, NAI_MODELS, NAI_ROUTES, API_NAMES, isNaiMedium, keyBinding, keyUsable, bindLegacyKey, rebindAfterAddress, addressProblem, KEY_MISMATCH_TEXT } from '../core/routes.js';
import { connectionSummary, pictureSummary, fineSummary, wardrobeSummary, charactersSummary, vibesLabel, refsLabel, SAMPLER_NAMES } from '../core/summaries.js';
import { naiTokenVerdict, naisteraTokenVerdict, modelListVerdict, pluginLine, checkKey, nextStep } from '../core/check.js';
import { helperBox, helperAgain, syncHelperStatus } from './helper.js';
import { openLibrary } from './library-window.js';
import { openDrawBlocks } from './draw-blocks-window.js';
import { syncDrawBar } from './draw-bar.js';
import { extBlocksOn } from '../core/draw-button.js';
import { drawnToday } from '../core/drawn.js';
import { tryRowLabel } from '../core/style-pick.js';
import { buildAuthHeaders } from '../core/requests.js';
import { listProfiles, saveProfile, applyProfile, deleteProfile, defaultProfileName, textConnection } from '../core/profiles.js';
import { VALID_ASPECT_RATIOS, VALID_IMAGE_SIZES } from '../core/requests.js';
import { characterRefs, refNames } from '../core/refs.js';
import { fetchModelList, updateOutfitInjection, tavernProfiles } from '../engine/wardrobe-run.js';
import { defaultDescribePrompt, customDescribePrompt } from '../core/describe.js';
import { injectionDepth } from '../core/wardrobe.js';
import { fetchServerVibes, naisteraBase, knownServerVibes } from '../engine/novelai.js';
import { openEntryPicker, openStyleTextPicker, openVibesPicker, openRefsPicker } from './pickers.js';
import { openWardrobe, syncWandEntry } from './wardrobe-window.js';
import { openCharacters } from './characters-window.js';
import { tr, LANGUAGES, storedLanguage, storeLanguage } from '../core/i18n.js';

const OPEN_KEY = 'sable_images_open_v1';
// A fresh install shows «Подключение» open: the newcomer's next step is written there.
const openCards = persistedSet(OPEN_KEY, ['conn', 'picture']);
const modelCache = new Map();   // connection key → [model ids]
let lastCheck = null;           // what «Проверить» found: { key, code, text }; it speaks only for the connection it was run on
let vibesAsked = false;         // the server's vibe list was asked for the «Вайбы» row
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
            // A verdict speaks for the key and the address it was given for: the line under «Проверить» follows the typing.
            if (key === 'apiKey' || key === 'endpoint') syncStepLine(s);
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

/** What the last check says about the connection as it is now; null when it was run on another address, key or model. */
const currentCheck = (s) => (lastCheck?.key === checkKey(s) ? lastCheck : null);

/** What is wrong with the connection as it is now (a field still empty, a check that failed); null when nothing is. */
const connectionWarning = (s) => {
    const step = nextStep(s, { check: currentCheck(s), drew: s.drewOnce === true });
    return step?.tone === 'warn' ? step : null;
};

/** The line under «Проверить» and the helper's first step, brought in step with the fields without a rebuild. */
function syncStepLine(s) {
    syncHelperStatus(root, s, currentCheck(s));
    const line = root?.querySelector('.sbi-step');
    if (!line) return;
    const warn = connectionWarning(s);
    line.hidden = !warn;
    line.textContent = warn?.text || '';
}

// What was checked is said exactly: a token, a key with its address, the server plugin. None of them proves a picture will draw.
// The address or the key changed while the answer was on its way: the answer is about the old ones and is dropped.
const staleCheck = (btn) => { btn.disabled = false; toast('info', tr('Подключение изменилось, пока шла проверка: нажмите «Проверить» ещё раз.'), 5000); };

/** «Проверить»: the button of the connection card and of the helper's first step. */
async function runCheck(e) {
    const s = getSettings();
    const stale = staleCheck;
    const btn = e.currentTarget; btn.disabled = true;
    const key = checkKey(s);
    let result;
    try {
        if (s.apiType === 'novelai' && naiVia(s) === 'account') {
            const [vibes, r] = await Promise.all([fetchServerVibes(), fetch('/api/novelai/status', { method: 'POST', headers: headers(), body: '{}' }).catch(() => null)]);
            const verdict = naiTokenVerdict(r ? r.status : 0, r?.ok ? await r.json().catch(() => null) : null);
            if (checkKey(s) !== key) return stale(btn);
            result = { ...verdict, text: verdict.text };
            toast(verdict.code === 'ok' ? (vibes ? 'success' : 'warning') : 'error', `${verdict.text} ${pluginLine(Boolean(vibes))}`, 8000);
        } else if (s.apiType === 'novelai' && naiVia(s) === 'naistera') {
            if (!keyUsable(s)) throw new Error(KEY_MISMATCH_TEXT);
            const r = await fetch(`${naisteraBase(s)}/api/models`, { headers: buildAuthHeaders(s.apiKey, { Accept: 'application/json' }) }).catch(() => null);
            result = naisteraTokenVerdict(r ? r.status : 0, r?.ok ? await r.json().catch(() => null) : null);
            if (checkKey(s) !== key) return stale(btn);
            toast(result.code === 'ok' ? 'success' : 'error', result.text, 6000);
        } else {
            // The address comes first: without a server name nothing is asked at all.
            const address = addressProblem(s);
            if (address) throw new Error(address);
            if (!keyUsable(s)) throw new Error(KEY_MISMATCH_TEXT);
            const asked = { endpoint: s.endpoint, apiKey: s.apiKey };
            const list = await fetchModelList(asked);
            if (checkKey(s) !== key) return stale(btn);
            modelCache.set(connKey(textConnection(s, '') || { ...asked, format: 'openai' }), list);
            result = modelListVerdict(list.length);
            toast('success', result.text, 7000);
        }
    } catch (err) {
        if (checkKey(s) !== key) return stale(btn);
        result = { code: 'unreachable', text: tr(`Не отвечает: {0}`, err.message) };
        toast('error', result.text, 6000);
    }
    lastCheck = { key, ...result };
    btn.disabled = false;
    renderSettings();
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

    const warn = connectionWarning(s);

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
        h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: runCheck }, tr('Проверить')),
        // Only what is wrong is said here; the way to a first picture is the helper's, on top of the panel.
        s.drewOnce === true ? null : h('p', { class: 'sbi-hint sbi-step warn', hidden: !warn }, warn?.text || ''),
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
    const pick = (label, value, onclick, wrap = false) => h('div', { class: 'sbi-row pick' }, h('span', { class: 'sbi-k' }, label), h('span', { class: `sbi-val${wrap ? ' wrap' : ''}`, title: value }, value),
        h('button', { type: 'button', class: 'menu_button sbi-btn', onclick }, tr('Выбрать')));
    if (s.apiType === 'novelai') {
        body.push(pick(tr('Стиль'), tryRowLabel(s, model) || nl.naiStyleLabel(s, model), () => openEntryPicker('styles', renderSettings)));
    } else {
        body.push(pick(tr('Стиль'), s.slayStyleName || (s.slayStyle ? s.slayStyle.slice(0, 40) : tr('как написано в блоке')), () => openStyleTextPicker(renderSettings)));
    }
    if (rows.negative) {
        const neg = nl.activeNaiNegativeEntry(s, model);
        // A style being tried on can bring its own negative: the row says so, or the person's own choice would seem to do nothing.
        body.push(pick(tr('Негатив'), neg?.tryOn ? tr('из примеряемого стиля') : neg?.name || tr('без негатива'), () => openEntryPicker('negatives', renderSettings)));
    }
    if (rows.fine) {
        // The CFG that will really go with the next picture, and the place to change it: a style with its own CFG
        // is edited right here (cleared = the general one takes over), any other style shows the general field.
        const style = nl.activeNaiStyle(s, model);
        if (style?.tryOn && style.scale != null) {
            const text = tr(`{0} · от стиля`, style.scale);
            body.push(row('CFG', h('span', { class: 'sbi-val', title: text }, text)));
        } else if (style && style.scale != null) {
            const input = h('input', {
                class: 'text_pole sbi-in', type: 'number', value: style.scale, min: 0.1, max: 10, step: 0.1, inputMode: 'decimal', 'aria-label': tr('CFG стиля'),
                oninput: (e) => { if (nl.cleanNaiScale(e.target.value) !== undefined) { nl.updateNaiEntry(s, 'styles', style.id, { scale: e.target.value }); save(); } },
                onchange: (e) => { if (e.target.value.trim() === '') { nl.updateNaiEntry(s, 'styles', style.id, { scale: '' }); save(); } renderSettings(); },
            });
            body.push(h('div', { class: 'sbi-row cfg' }, h('label', { class: 'sbi-k' }, 'CFG'), input, h('span', { class: 'sbi-meta' }, tr('от стиля · пусто = общий CFG'))));
        } else {
            const input = numberInput('novelaiCfgScale', { min: 0, max: 10, step: 0.1 });
            body.push(h('div', { class: 'sbi-row cfg' }, h('label', { class: 'sbi-k' }, 'CFG'), input, h('span', { class: 'sbi-meta' }, tr('общий'))));
        }
    }
    if (rows.vibes) {
        // With nothing ticked the built-in vibe may still go: the row can only say so once the server's list is known.
        if (knownServerVibes() === null && !vibesAsked) { vibesAsked = true; fetchServerVibes().then(() => renderSettings()); }
        body.push(pick(tr('Вайбы'), vibesLabel({ vibes: s.novelaiVibes, off: s.novelaiVibesOff === true, serverNames: knownServerVibes() }), () => openVibesPicker(renderSettings)));
    }
    if (rows.refs) {
        body.push(pick(tr('Референсы'), refsLabel({ count: nl.activeNaiPreciseRefs(s).length, portraits: s.novelaiPortraitRefs === true, paused: rows.refsPaused, cost: nl.NAI_REF_COST, proxy: rows.refsProxy }), () => openRefsPicker(renderSettings), rows.refsPaused));
    }
    if (rows.anlas) body.push(switchRow(tr('Разрешить платные картинки (Anlas)'), s.novelaiAllowAnlas === true, (v) => set('novelaiAllowAnlas', v)));
    if (rows.previous) {
        body.push(switchRow(tr('Прошлая картинка чата как референс (для связности)'), s.previousPicture === true, (v) => set('previousPicture', v)));
        if (s.previousPicture === true) body.push(h('p', { class: 'sbi-hint' }, tr('С каждым запросом уходит ещё одна картинка: ближайшая нарисованная раньше в этом чате, если портреты и одежда оставили место. Новая сцена может выйти похожей на прошлую.')));
    }
    return card('picture', tr('Картинка'), pictureSummary(s, nl.NAI_SIZE_PRESETS), body, openCards);
}

function fineCard(s, rows) {
    const params = nl.normalizeNaiParams(s);
    const styleScale = s.apiType === 'novelai' ? nl.activeNaiStyleScale(s, s.novelaiModel) : null;
    const field = (label, input) => h('div', {}, h('label', {}, label), input);
    const body = [];
    if (rows.fine) {
        const four = [];
        if (!rows.fineLocked) four.push(field(tr('Шаги'), numberInput('novelaiSteps', { min: 1, max: nl.NAI_MAX_STEPS })));
        four.push(field('CFG', numberInput('novelaiCfgScale', { min: 0, max: 10, step: 0.1 })));
        if (!rows.fineLocked) four.push(field('Rescale', numberInput('novelaiCfgRescale', { min: 0, max: 1, step: 0.02 })));
        body.push(h('div', { class: 'sbi-four' }, four));
        if (styleScale != null) body.push(h('p', { class: 'sbi-hint' }, tr(`Сейчас рисуется с CFG {0}: его принёс стиль «{1}». Поле CFG выше работает для стилей без своего CFG.`, styleScale, nl.activeNaiStyle(s, s.novelaiModel)?.name || '')));
        // The seed has its own row: −1 means a new one for every picture, and the dice puts −1 back in one tap.
        if (rows.seed) {
            body.push(row(tr('Сид'), numberInput('novelaiSeed', { min: -1 }),
                h('button', { type: 'button', class: 'menu_button sbi-btn icon', title: tr('Случайный сид (−1)'), 'aria-label': tr('Случайный сид (−1)'), onclick: () => set('novelaiSeed', -1) }, h('i', { class: 'fa-solid fa-dice', 'aria-hidden': 'true' }))));
        }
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
    }
    // Retries are for every service: how many more times to try after a failed attempt, and the wait before the first one.
    // Leaving one of these fields does not rebuild the panel: a rebuild would swallow the tap that went to the next field.
    const settle = (input, value) => {
        input.value = value;
        const sum = root?.querySelector('details[data-card="fine"] > summary .sbi-s');
        if (sum) sum.textContent = fineSummary(s, nl.normalizeNaiParams(s), nl.activeNaiStyleScale(s, s.novelaiModel));
    };
    const retries = h('input', {
        class: 'text_pole sbi-in', type: 'number', min: 0, max: 5, step: 1, value: retryCount(s), inputMode: 'numeric',
        oninput: (e) => { if (e.target.value === '') return; s.maxRetries = retryCount({ maxRetries: e.target.value }); save(); },
        onchange: (e) => settle(e.target, retryCount(s)),
    });
    const pause = h('input', {
        class: 'text_pole sbi-in', type: 'number', min: 0.5, max: 30, step: 0.5, value: retryDelaySeconds(s), inputMode: 'decimal',
        oninput: (e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n) && n > 0) { s.retryDelay = Math.round(retryDelaySeconds({ retryDelay: n * 1000 }) * 1000); save(); } },
        onchange: (e) => settle(e.target, retryDelaySeconds(s)),
    });
    body.push(h('div', { class: 'sbi-four' }, field(tr('Повторов при сбое'), retries), field(tr('Пауза, секунд'), pause)),
        h('p', { class: 'sbi-hint' }, tr('Повтор делается сам, когда сервис занят или оборвалась сеть. 0 = не повторять. Пауза стоит перед первым повтором и удваивается с каждым следующим.')));
    return card('fine', tr('Тонкие настройки'), fineSummary(s, params, styleScale), body, openCards);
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
        h('p', { class: 'sbi-hint' }, tr('Остальные персонажи (их вкладки в гардеробе) идут как герой.')),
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

/** «Кнопка «Нарисовать»»: which ExtBlocks blocks its menu shows. Only where ExtBlocks is installed and on. */
const drawBlocksRow = () => (extBlocksOn(ctx().extensionSettings) ? h('button', { type: 'button', class: 'menu_button sbi-btn full', dataset: { drawblocks: 'open' }, onclick: () => openDrawBlocks() },
    h('i', { class: 'fa-solid fa-image', 'aria-hidden': 'true' }), ' ', tr('Кнопка «Нарисовать»: блоки')) : null);

/** «Библиотека»: short pages about the things people ask most. */
const libraryRow = () => h('button', { type: 'button', class: 'menu_button sbi-btn full', dataset: { library: 'open' }, onclick: () => openLibrary() },
    h('i', { class: 'fa-solid fa-book-open', 'aria-hidden': 'true' }), ' ', tr('Библиотека: короткие ответы'));

const drawnText = () => tr('Нарисовано сегодня: {0}', drawnToday(getSettings()));

/** The count alone is brought up to date after a picture: a rebuild of the panel would interrupt someone typing in it. */
export function syncDrawnLine() {
    const line = root?.querySelector('.sbi-drawn');
    if (line) line.textContent = drawnText();
}

/** «Скопировать журнал»: what the console call `sableImages.log()` gives, for someone who asks for help. Keys are cut out when a line is kept. */
async function copyLog() {
    const text = getLog();
    if (await copyText(text)) toast('success', tr('Журнал скопирован: его можно вставить в сообщение тому, кто помогает.'), 4000);
    else await askText(tr('Скопируйте журнал отсюда:'), text, { rows: 10 });
}
const logRow = () => h('button', { type: 'button', class: 'menu_button sbi-btn full', dataset: { log: 'copy' }, onclick: copyLog },
    h('i', { class: 'fa-solid fa-copy', 'aria-hidden': 'true' }), ' ', tr('Скопировать журнал'));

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
    // The helper's buttons do what the panel's own controls do.
    const helper = {
        check: () => currentCheck(s),
        runCheck,
        rerender: renderSettings,
        setExtBlocks: (v) => set('externalBlocks', v),
        setDescriber: (id) => { s.wardrobe.describeProfileId = id; save(); renderSettings(); },
        openConnection: () => {
            openCards.add('conn'); openCards.persist?.();
            renderSettings();
            const conn = root.querySelector('details[data-card="conn"]');
            conn?.scrollIntoView({ block: 'start', behavior: 'smooth' });
            conn?.querySelector('select, input')?.focus({ preventScroll: true });
        },
    };
    root.replaceChildren(...[helperBox(s, helper), top, h('p', { class: 'sbi-hint sbi-drawn' }, drawnText()),
        slayIsRunning() ? h('p', { class: 'sbi-hint warn' }, tr('SLAY Images тоже включён, поэтому картинки сейчас рисует он. Оставьте включённым что-то одно.')) : null,
        connectionCard(s, rows), pictureCard(s, rows), fineCard(s, rows), wardrobeCard(s), charactersCard(s), dangerCard(s), languageRow(), drawBlocksRow(), libraryRow(), logRow(), helperAgain(s, helper)].filter(Boolean));
    if (focusIndex >= 0) root.querySelectorAll(FOCUSABLE)[focusIndex]?.focus({ preventScroll: true });
    // «Включено» and the SLAY warning decide about the button under the last reply too.
    syncDrawBar();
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
