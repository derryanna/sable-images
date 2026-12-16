// The grey one-line summaries on folded cards. Pure.

import { NAI_MODELS, NAI_ROUTES, API_NAMES, naiVia, isNaiMedium } from './routes.js';
import { tr, getLanguage } from './i18n.js';
import { retryCount } from './settings.js';

export const SAMPLER_NAMES = Object.freeze({
    k_euler_ancestral: 'Euler A', k_euler: 'Euler', k_dpmpp_2m: 'DPM++ 2M',
    k_dpmpp_2m_sde: 'DPM++ 2M SDE', k_dpmpp_2s_ancestral: 'DPM++ 2S A', k_dpmpp_sde: 'DPM++ SDE',
});

export function naiModelName(id) {
    return NAI_MODELS.find(m => m.id === id)?.name || String(id || '');
}

/** Plural by the menu language: plural(5, 'шаг', 'шага', 'шагов'). English takes the first form for 1 and the last otherwise. */
export function plural(n, one, few, many) {
    if (getLanguage() === 'en') return Math.abs(n) === 1 ? one : many;
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
}

export function connectionSummary(settings) {
    if (settings.apiType === 'novelai') return `NovelAI · ${NAI_ROUTES.find(r => r.id === naiVia(settings)).summary}`;
    const api = API_NAMES[settings.apiType];
    if (!api) return tr('не перенесено');
    return `${api} · ${String(settings.model || '').trim() || tr('модель не выбрана')}`;
}

export function sizeLabel(settings, presets = []) {
    if (settings.apiType !== 'novelai') return settings.aspectRatio && settings.aspectRatio !== 'auto' ? settings.aspectRatio : tr('из промпта');
    const v = settings.novelaiAspectRatio || 'auto';
    if (v === 'auto') return tr('из промпта');
    if (v === 'custom') return `${settings.novelaiWidth} × ${settings.novelaiHeight}`;
    const p = presets.find(x => x.value === v);
    return p?.width ? `${p.width} × ${p.height}` : v;
}

export function pictureSummary(settings, presets = []) {
    const size = sizeLabel(settings, presets);
    return settings.apiType === 'novelai' ? `${naiModelName(settings.novelaiModel)} · ${size}` : size;
}

/** `params` = normalizeNaiParams(settings) from nai-library.js; `styleScale` = the CFG the style in use brings, if any. */
export function fineSummary(settings, params, styleScale = null) {
    if (settings.apiType === 'openai' || settings.apiType === 'gemini') return tr(`повторов при сбое: {0}`, retryCount(settings));
    if (isNaiMedium(settings.novelaiModel)) return tr(`{0} {1}, закреплено моделью`, params.steps, plural(params.steps, tr('шаг'), tr('шага'), tr('шагов')));
    const seed = Number(params.seed) >= 0 ? tr(`сид {0}`, params.seed) : tr('сид случайный');
    const cfg = styleScale == null ? `CFG ${params.scale}` : tr(`CFG {0} от стиля`, styleScale);
    return `${params.steps} ${plural(params.steps, tr('шаг'), tr('шага'), tr('шагов'))} · ${cfg} · ${SAMPLER_NAMES[params.sampler] || params.sampler} · ${seed}`;
}

export function wardrobeSummary(wardrobe, profileName = '') {
    if (wardrobe?.wardrobeEnabled === false) return tr('выключен');
    return profileName ? tr(`описания: {0}`, profileName) : tr('описания: профиль не выбран');
}

export function charactersSummary(names) {
    return names.length ? names.join(', ') : tr('никого');
}

/**
 * The «Вайбы» row. Nothing ticked on V4.5 does not mean nothing goes: the built-in vibe is sent when its file is on
 * the server. `serverNames` = vibe names on the server (null while unknown), `house` = names of the built-in ones.
 */
export function vibesLabel({ vibes = [], off = false, serverNames = null, house = [] } = {}) {
    if (off) return tr('без вайбов');
    const on = (vibes || []).filter(v => v?.enabled);
    if (on.length) return on.map(v => `${v.name} ${v.strength}`).join(', ');
    if (!Array.isArray(serverNames)) return tr('не отмечены');
    const have = new Set(serverNames.map(n => String(n).toLowerCase()));
    return house.some(n => have.has(String(n).toLowerCase())) ? tr('автоматически (встроенный)') : tr('нет');
}

/** The «Референсы» row: how many are on and what one costs, or that they wait for the paid-pictures switch. */
export function refsLabel({ count = 0, portraits = false, paused = false, cost = 5, proxy = false } = {}) {
    if (proxy) return portraits ? tr('портреты и одежда') : tr('выключены');
    if (paused) return tr('на паузе · платные картинки выключены');
    return tr(`{0}{1} · {2} Anlas за штуку`, count ? tr(`{0} шт.`, count) : tr('нет'), portraits ? tr(' + портреты') : '', cost);
}
