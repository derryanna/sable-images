// The NovelAI styles window: which tab it opens on, which rows belong to the model in use, what the try-on bar says. Pure.

import { NAI_SEED_STYLES, naiModelKey, naiTryStyle } from '../../nai-library.js';
import { tr } from './i18n.js';

export const FAMILY_NAMES = Object.freeze({ '4.5': 'V4.5', v5: 'V5' });
export const otherFamily = (slot) => (slot === 'v5' ? '4.5' : 'v5');

/** Nothing but the styles the extension came with: the window opens on the gallery. One kept or added style: on «Мои». */
export function stylesStartTab(settings) {
    const seeds = new Set(NAI_SEED_STYLES.map(e => e.id));
    const list = Array.isArray(settings?.naiStyles) ? settings.naiStyles : [];
    return list.every(e => seeds.has(e.id)) ? 'gallery' : 'mine';
}

/** Rows for the model family in use, and the rows written for the other one (they go into a fold). */
export function splitByFamily(entries, slot) {
    const fits = (e) => e.model === 'any' || e.model === slot;
    return { fits: (entries || []).filter(fits), other: (entries || []).filter(e => !fits(e)) };
}

/** Gallery styles that can be tried with the model in use. */
export function galleryFor(gallery, slot) {
    return (gallery?.styles || []).filter(s => s.model === 'any' || s.model === slot);
}

/** Is this gallery style already among the person's own (same tags). */
export function inLibrary(settings, style) {
    return (Array.isArray(settings?.naiStyles) ? settings.naiStyles : []).some(e => e.value === style.value);
}

/**
 * The bar at the lower edge while a style is tried on: '' when nothing is tried.
 * A try-on carried over for the other model family says which one it waits for.
 */
export function tryBarText(settings, model) {
    const t = naiTryStyle(settings);
    if (!t) return '';
    const slot = naiModelKey(model);
    if (t.model !== 'any' && t.model !== slot) return tr(`Примерка «{0}» ждёт модель {1}: на эту она не действует.`, t.name, FAMILY_NAMES[t.model]);
    return t.negative ? tr(`Примеряю: {0} · вместе с его негативом`, t.name) : tr(`Примеряю: {0}`, t.name);
}

/** The panel's «Стиль» row while a style is tried on with this model; '' otherwise. */
export function tryRowLabel(settings, model) {
    const t = naiTryStyle(settings, model);
    return t ? tr(`примерка: {0}`, t.name) : '';
}

/** What a tap on a row of the other model family did, in words. `off` = the tap switched that family's style off. */
export function otherFamilyNote(entry, slot, off) {
    const theirs = FAMILY_NAMES[entry.model] || FAMILY_NAMES[otherFamily(slot)];
    return off
        ? tr(`Для {0} стиль выключен. На {1} ничего не изменилось.`, theirs, FAMILY_NAMES[slot])
        : tr(`Сохранено для {0}: «{1}» включится, когда выберете эту модель. На {2} ничего не изменилось.`, theirs, entry.name, FAMILY_NAMES[slot]);
}
