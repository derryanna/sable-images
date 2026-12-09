// Style texts for the services that read prose (OpenAI-compatible, Gemini): a list the person keeps, one of them on.
// The draw itself still reads `slayStyle` / `slayStyleName`: the entry that is on is mirrored there. Pure.

import { tr } from './i18n.js';

const line = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const words = (v, max) => String(v ?? '').trim().slice(0, max);
const newId = () => `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * The list exists and agrees with the style that is on: a style from before the list (or one a connection
 * brought) becomes its entry. Returns true when something changed.
 */
export function ensureTextStyles(settings) {
    let changed = false;
    if (!Array.isArray(settings.textStyles)) { settings.textStyles = []; changed = true; }
    const list = settings.textStyles = settings.textStyles.filter(e => e && typeof e === 'object' && String(e.value || '').trim() && e.id);
    const on = String(settings.slayStyle || '').trim();
    let active = '';
    if (on) {
        let entry = list.find(e => e.id === settings.textStyleActive && e.value === on) || list.find(e => e.value === on);
        if (!entry) { entry = { id: newId(), name: line(settings.slayStyleName, 120) || tr('Мой стиль'), value: on }; list.push(entry); changed = true; }
        active = entry.id;
    }
    if (settings.textStyleActive !== active) { settings.textStyleActive = active; changed = true; }
    return changed;
}

export const textStyles = (settings) => (Array.isArray(settings?.textStyles) ? settings.textStyles : []);
export const findTextStyle = (settings, id) => textStyles(settings).find(e => e.id === id) || null;

function mirror(settings, entry) {
    settings.textStyleActive = entry ? entry.id : '';
    settings.slayStyle = entry ? entry.value : '';
    settings.slayStyleName = entry ? entry.name : '';
}

/** Add a style; one with the same words is reused. Returns the entry, or null when there are no words. */
export function addTextStyle(settings, { name = '', value = '' } = {}) {
    ensureTextStyles(settings);
    const text = words(value, 8000);
    if (!text) return null;
    const same = settings.textStyles.find(e => e.value === text);
    if (same) return same;
    const entry = { id: newId(), name: line(name, 120) || tr(`Стиль {0}`, settings.textStyles.length + 1), value: text };
    settings.textStyles.push(entry);
    return entry;
}

/** Change the name or the words. The style that is on follows at once. Empty words are refused. */
export function updateTextStyle(settings, id, { name, value } = {}) {
    const entry = findTextStyle(settings, id);
    if (!entry) return null;
    if (value !== undefined) { const text = words(value, 8000); if (!text) return null; entry.value = text; }
    if (name !== undefined) entry.name = line(name, 120) || entry.name;
    if (settings.textStyleActive === id) mirror(settings, entry);
    return entry;
}

export function removeTextStyle(settings, id) {
    const list = textStyles(settings);
    const i = list.findIndex(e => e.id === id);
    if (i < 0) return false;
    list.splice(i, 1);
    if (settings.textStyleActive === id) mirror(settings, null);
    return true;
}

export function duplicateTextStyle(settings, id) {
    const src = findTextStyle(settings, id);
    if (!src) return null;
    const copy = { id: newId(), name: tr(`{0} (копия)`, src.name), value: src.value };
    settings.textStyles.splice(settings.textStyles.indexOf(src) + 1, 0, copy);
    return copy;
}

/** A tap on a row: on, and a tap on the one that is on: off (the block's own style is used again). True when it is on now. */
export function toggleTextStyle(settings, id) {
    const entry = findTextStyle(settings, id);
    if (!entry) return false;
    if (settings.textStyleActive === id) { mirror(settings, null); return false; }
    mirror(settings, entry);
    return true;
}

export function useTextStyle(settings, id) {
    const entry = findTextStyle(settings, id);
    if (entry) mirror(settings, entry);
    return entry;
}

// ── the ready-made catalogue ──
// A public page of style cards. It is read as a document that is never put on screen: only plain, cut strings leave it.

export const PROSE_CATALOGUE_URL = 'https://wewwaistyping.github.io/slayimagespromts/';
export const PROSE_KINDS = Object.freeze({
    painting: tr('Картины'), illustration: tr('Иллюстрация'), film: tr('Кино и фото'), game: tr('Игры'),
    cartoon: tr('Мультфильм'), anime: tr('Аниме'), print: tr('Графика'), '3d': '3D',
});

function pictureUrl(src, base) {
    try {
        const u = new URL(String(src || ''), base);
        return u.protocol === 'https:' && u.origin === new URL(base).origin ? u.href : '';
    } catch { return ''; }
}

/**
 * The catalogue page (a parsed Document) → [{ id, name, about, kinds, images, value }].
 * `lang` picks the card's own short description ('ru' or 'en'). Cards without a name or words are skipped.
 */
export function parseProseCatalogue(doc, { base = PROSE_CATALOGUE_URL, lang = 'ru' } = {}) {
    const out = [];
    const seen = new Set();
    for (const card of [...(doc?.querySelectorAll?.('article.style-card') || [])].slice(0, 1000)) {
        const name = line(card.querySelector('h2.card-title')?.textContent, 120);
        const raw = words(card.querySelector('.prompt-panel[data-panel="direct"] .prompt-code')?.textContent, 8000);
        const value = raw.replace(/^\[Describe your scene here\]\.\s*/i, '').trim();
        if (!name || !value || seen.has(name)) continue;
        seen.add(name);
        const desc = card.querySelector('p.card-desc');
        const about = line(desc?.getAttribute(`data-${lang}`) || desc?.textContent, 400);
        const kinds = String(card.getAttribute('data-tags') || '').split(/[\s,]+/).filter(k => Object.hasOwn(PROSE_KINDS, k));
        const images = [...card.querySelectorAll('.carousel-track img')].map(img => pictureUrl(img.getAttribute('src'), base)).filter(Boolean).slice(0, 12);
        out.push({ id: `p${out.length + 1}`, name, about, kinds, images, value });
    }
    return out;
}

/** The kinds that at least one style has, in the fixed order. */
export function proseKindsOf(styles) {
    return Object.keys(PROSE_KINDS).filter(k => (styles || []).some(s => s.kinds.includes(k)));
}

export function filterProse(styles, query, kind = '') {
    const q = String(query || '').trim().toLowerCase();
    return (styles || []).filter(s => (!kind || s.kinds.includes(kind)) && (!q || `${s.name} ${s.about}`.toLowerCase().includes(q)));
}
