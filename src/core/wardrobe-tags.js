import { tr } from './i18n.js';
// Tags by occasion on wardrobe items. Pure.
// They are only for the person: never part of a description and never sent to a model.
// item.tags is a list: one of the seven keys below (the ones SLAY had, so imported items keep theirs),
// or the text of a tag the person made themselves. There is no separate list of own tags: a tag exists
// while some item carries it.

export const TAGS = Object.freeze({
    street: tr('Улица'),
    home: tr('Дом'),
    evening: tr('Вечер'),
    sleep: tr('Сон'),
    sport: tr('Спорт'),
    beach: tr('Пляж'),
    other: tr('Другое'),
});
export const TAG_KEYS = Object.freeze(Object.keys(TAGS));
export const TAG_MAX_LENGTH = 24;
export const TAGS_PER_ITEM = 12;

export function tagLabel(key) {
    return Object.hasOwn(TAGS, key) ? TAGS[key] : String(key || '');
}

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * One spelling for a typed tag: tidied spaces, cut to length; a built-in tag by its key or its name in the
 * menu's language; a tag already in `known` in the spelling it has there. '' for nothing.
 */
export function normalizeTag(text, known = []) {
    const t = String(text ?? '').replace(/[\s,;|]+/g, ' ').trim().slice(0, TAG_MAX_LENGTH).trim();
    if (!t) return '';
    const builtIn = TAG_KEYS.find(k => same(k, t) || same(TAGS[k], t));
    if (builtIn) return builtIn;
    return (known || []).find(k => same(k, t)) || t;
}

/** The tags of an item as a clean list: texts only, no repeats, no empty ones. */
export function tagsOf(item) {
    const out = [];
    for (const raw of Array.isArray(item?.tags) ? item.tags : []) {
        if (typeof raw !== 'string') continue;
        const t = normalizeTag(raw, out);
        if (t && !out.includes(t)) out.push(t);
        if (out.length >= TAGS_PER_ITEM) break;
    }
    return out;
}

export function hasTag(item, tag) {
    return !!tag && tagsOf(item).includes(tag);
}

/** Put a tag on an item, or take it off when it is there. Returns true when it is on afterwards. */
export function toggleTag(item, tag) {
    if (!item || !tag) return false;
    const now = tagsOf(item);
    const on = !now.includes(tag);
    item.tags = on ? [...now, tag].slice(0, TAGS_PER_ITEM) : now.filter(t => t !== tag);
    return on && item.tags.includes(tag);
}

const ownSorted = (set) => [...set].sort((a, b) => a.localeCompare(b));

/** Every tag that can be offered for an item: the seven built-in ones, then the person's own that some item has. */
export function allTags(items, extra = []) {
    const own = new Set();
    for (const t of [...(items || []).flatMap(tagsOf), ...(extra || [])]) if (t && !TAG_KEYS.includes(t)) own.add(t);
    return [...TAG_KEYS, ...ownSorted(own)];
}

/** The tags some item of the list has, with how many: [{ key, label, count }], built-in ones first. */
export function usedTags(items) {
    const count = new Map();
    for (const item of items || []) for (const t of tagsOf(item)) count.set(t, (count.get(t) || 0) + 1);
    return allTags(items).filter(k => count.has(k)).map(key => ({ key, label: tagLabel(key), count: count.get(key) }));
}

/** «Дом · Улица» for the line under an item's name; '' without tags. */
export function tagLine(item) {
    return tagsOf(item).map(tagLabel).join(' · ');
}
