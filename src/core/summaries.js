// The grey one-line summaries on folded cards. Pure.

import { NAI_MODELS, NAI_ROUTES, API_NAMES, naiVia, isNaiMedium } from './routes.js';

export const SAMPLER_NAMES = Object.freeze({
    k_euler_ancestral: 'Euler A', k_euler: 'Euler', k_dpmpp_2m: 'DPM++ 2M',
    k_dpmpp_2m_sde: 'DPM++ 2M SDE', k_dpmpp_2s_ancestral: 'DPM++ 2S A', k_dpmpp_sde: 'DPM++ SDE',
});

export function naiModelName(id) {
    return NAI_MODELS.find(m => m.id === id)?.name || String(id || '');
}

/** Russian plural: plural(5, 'шаг', 'шага', 'шагов'). */
export function plural(n, one, few, many) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
}

export function connectionSummary(settings) {
    if (settings.apiType === 'novelai') return `NovelAI · ${NAI_ROUTES.find(r => r.id === naiVia(settings)).summary}`;
    const api = API_NAMES[settings.apiType];
    if (!api) return 'не перенесено';
    return `${api} · ${String(settings.model || '').trim() || 'модель не выбрана'}`;
}

export function sizeLabel(settings, presets = []) {
    if (settings.apiType !== 'novelai') return settings.aspectRatio && settings.aspectRatio !== 'auto' ? settings.aspectRatio : 'из промпта';
    const v = settings.novelaiAspectRatio || 'auto';
    if (v === 'auto') return 'из промпта';
    if (v === 'custom') return `${settings.novelaiWidth} × ${settings.novelaiHeight}`;
    const p = presets.find(x => x.value === v);
    return p?.width ? `${p.width} × ${p.height}` : v;
}

export function pictureSummary(settings, presets = []) {
    const size = sizeLabel(settings, presets);
    return settings.apiType === 'novelai' ? `${naiModelName(settings.novelaiModel)} · ${size}` : size;
}

/** `params` = normalizeNaiParams(settings) from nai-library.js. */
export function fineSummary(settings, params) {
    if (isNaiMedium(settings.novelaiModel)) return `${params.steps} ${plural(params.steps, 'шаг', 'шага', 'шагов')}, закреплено моделью`;
    const seed = Number(params.seed) >= 0 ? `сид ${params.seed}` : 'сид случайный';
    return `${params.steps} ${plural(params.steps, 'шаг', 'шага', 'шагов')} · CFG ${params.scale} · ${SAMPLER_NAMES[params.sampler] || params.sampler} · ${seed}`;
}

export function wardrobeSummary(wardrobe, profileName = '') {
    if (wardrobe?.wardrobeEnabled === false) return 'выключен';
    return profileName ? `описания: ${profileName}` : 'описания: профиль не выбран';
}

export function charactersSummary(names) {
    return names.length ? names.join(', ') : 'никого';
}
