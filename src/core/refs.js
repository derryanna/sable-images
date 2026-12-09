// Portrait slots per character, and the plan of which pictures go into one request. Pure.

import { nameIsInPrompt, matchNpcReferences, hasPicture, firstName, namesToFind } from './names.js';
import { maxGenerationRefs } from './routes.js';
import { sendFlags } from './migrate.js';
import { uid, npcWho, outfitTagLine } from './wardrobe.js';

const emptyRef = () => ({ name: '', imageBase64: '', imagePath: '' });

/**
 * Portrait slots for the open character (created in place), or the flat slots when no character is open.
 * Unlike SLAY, no empty «extra character» slots are created: those are added one at a time.
 */
export function characterRefs(settings, charName) {
    if (!settings.perCharacterRefs || typeof settings.perCharacterRefs !== 'object') settings.perCharacterRefs = {};
    let refs = settings;
    if (charName) {
        if (!settings.perCharacterRefs[charName]) settings.perCharacterRefs[charName] = { charRef: emptyRef(), userRef: emptyRef(), npcReferences: [] };
        refs = settings.perCharacterRefs[charName];
    }
    if (!refs.charRef || typeof refs.charRef !== 'object') refs.charRef = emptyRef();
    if (!refs.userRef || typeof refs.userRef !== 'object') refs.userRef = emptyRef();
    if (!Array.isArray(refs.npcReferences)) refs.npcReferences = [];
    return refs;
}

/**
 * Extra characters worth a row: those with a name or a picture (SLAY's empty padding slots are skipped).
 * `keep(npc)` = one more reason to show a row: a person whose name was erased but who still owns or wears
 * something keeps the row, so the name can be typed again and the clothes stay theirs.
 */
export function listedNpcs(refs, keep = null) {
    return (refs?.npcReferences || []).map((npc, index) => ({ npc, index })).filter(({ npc }) => npc && (String(npc.name || '').trim() || hasPicture(npc) || npc.fresh || keep?.(npc) === true));
}

export function addNpc(refs) {
    const npc = { ...emptyRef(), fresh: true, id: uid() };
    refs.npcReferences.push(npc);
    return refs.npcReferences.length - 1;
}

// ── extra people as wearers ──
// A row of an extra person carries an `id` that never changes: the wardrobe hangs clothes on it, so the
// typed names can change freely. Rows from before this (and SLAY's) get theirs the first time the wardrobe opens.

/** Give every named row an id of its own; a copied row that repeats an id gets a new one. Returns true when anything changed. */
export function ensurePeopleIds(refs) {
    const seen = new Set();
    let changed = false;
    for (const npc of refs?.npcReferences || []) {
        if (!npc || typeof npc !== 'object' || !firstName(npc.name)) continue;
        if (!npc.id || seen.has(npc.id)) { npc.id = uid(); changed = true; }
        seen.add(npc.id);
    }
    return changed;
}

/** The extra people the wardrobe knows: rows with a name and an id. [{ id, name (the first one), names (the whole field), npc }] */
export function wardrobePeople(refs) {
    const out = [];
    for (const npc of refs?.npcReferences || []) {
        const name = firstName(npc?.name);
        if (name && npc.id && !out.some(p => p.id === npc.id)) out.push({ id: npc.id, name, names: String(npc.name).trim(), npc });
    }
    return out;
}

/** The same for a character by name, reading only: nothing is created for a character that has no portraits yet. */
export function peopleFor(settings, charName) {
    return charName ? wardrobePeople(settings?.perCharacterRefs?.[charName]) : [];
}

/**
 * A person added from the wardrobe: a row in portraits with these names and no picture. Someone already there
 * under the same first name is returned instead of a twin. null for an empty name.
 */
export function addPerson(refs, rawName) {
    const names = String(rawName || '').replace(/\s+/g, ' ').trim();
    const first = firstName(names);
    if (!first) return null;
    const twin = (refs.npcReferences || []).find(n => n && firstName(n.name).toLowerCase() === first.toLowerCase());
    if (twin) { if (!twin.id) twin.id = uid(); delete twin.fresh; return twin; }
    const npc = { ...emptyRef(), name: names, id: uid() };
    refs.npcReferences.push(npc);
    return npc;
}

/** The extra people named in a text (lower case), by whole names. A portrait is not needed: clothes go without a face. */
export function peopleNamed(refs, lower) {
    return wardrobePeople(refs).filter(p => nameIsInPrompt(p.names, lower));
}

export function removeNpc(refs, index) {
    if (index < 0 || index >= refs.npcReferences.length) return null;
    return refs.npcReferences.splice(index, 1)[0];
}

/**
 * Is this row's portrait sent. Each row keeps its own switch (`send`), so it belongs to one character's chats.
 * A row that was never switched follows the old switch for all characters (`legacy`: sendCharAvatar /
 * sendUserAvatar), so a face someone turned off before stays off.
 */
export function portraitOn(ref, legacy = true) {
    if (typeof ref?.send === 'boolean') return ref.send;
    return legacy !== false;
}

/** The old switch for all characters that stands behind a row: the hero's, mine, or none (an extra person). */
export const legacySend = (settings, slot) => (slot === 'char' ? settings?.sendCharAvatar : slot === 'user' ? settings?.sendUserAvatar : true);

/**
 * Every row that has a picture, with what the text of a picture decides for it:
 *   { slot: 'char'|'user'|'npc', name, ref, state: 'off' | 'nomatch' | 'want' }
 * `name` is the first name of the row (the card's or the persona's name for an empty field). `lower` = the text, lower case.
 */
export function portraitRows({ settings, refs, lower, charName, userName }) {
    const out = [];
    // `fallback` = the card's or the persona's own name, used while the row's field is empty: any word of it counts.
    const add = (slot, ref, fallback = '') => {
        if (!hasPicture(ref)) return;
        const state = !portraitOn(ref, legacySend(settings, slot)) ? 'off' : nameIsInPrompt(namesToFind(ref.name, fallback), lower) ? 'want' : 'nomatch';
        out.push({ slot, name: firstName(String(ref.name || '').trim() || fallback), ref, state });
    };
    add('char', refs?.charRef, charName);
    add('user', refs?.userRef, userName);
    for (const npc of refs?.npcReferences || []) if (npc) add('npc', npc);
    return out;
}

export const PORTRAIT_CODES = Object.freeze(['sent', 'nomatch', 'off', 'nofile', 'limit', 'route']);

/**
 * What happened to each portrait in one request: [{ name, code }] in row order.
 * `outcome` = Map(ref → 'sent' | 'nofile' | 'limit') for the wanted ones, or null when the connection takes
 * no portraits at all (every wanted one is then 'route'). A wanted row the request never reached counts as 'limit'.
 */
export function portraitReport(rows, outcome) {
    return (rows || []).map(r => ({
        name: r.name,
        code: r.state !== 'want' ? r.state : !outcome ? 'route' : (outcome.get(r.ref) || 'limit'),
    }));
}

/** Names shown in the «Персонажи» summary line. */
export function refNames(refs, charName, userName) {
    const first = (v) => String(v || '').split(/[,;|/]/)[0].trim();
    const out = [first(refs?.charRef?.name) || charName, first(refs?.userRef?.name) || userName];
    for (const { npc } of listedNpcs(refs)) out.push(first(npc.name));
    return out.filter(Boolean);
}

/**
 * Which pictures one request carries, in priority order, capped by what the route accepts.
 * Returns descriptors; loading the files is the caller's job.
 *   { kind: 'face', label: 'char_face'|'user_face', name, ref }
 *   { kind: 'outfit', label: 'char_outfit'|'user_outfit', name, who: 'bot'|'user' }
 *   { kind: 'npc', label: 'npc_matched', name, ref }
 *   { kind: 'outfit', label: 'npc_outfit', name, who: 'npc:<id>' }   (an extra person named in the text)
 * Extra people have no «what to send» choice of their own: they follow the character's (`sendBot`).
 * `textPeople` = the extra people whose outfit text goes in front of the prompt.
 */
export function planReferences({ settings, refs, prompt, charName, userName }) {
    const max = maxGenerationRefs(settings.apiType, settings.model);
    const lower = String(prompt || '').toLowerCase();
    const charDisplay = String(refs?.charRef?.name || charName || '').trim();
    const userDisplay = String(refs?.userRef?.name || userName || '').trim();
    // A typed name is looked for whole; a row without one is found by any word of the card's or the persona's name.
    const charInPrompt = nameIsInPrompt(namesToFind(refs?.charRef?.name, charName), lower);
    const userInPrompt = nameIsInPrompt(namesToFind(refs?.userRef?.name, userName), lower);
    const w = settings.wardrobe || {};
    const wardrobeOn = w.wardrobeEnabled !== false;
    // `all` keeps every wanted picture in priority order; an empty or broken one is skipped when loading,
    // so the caller stops after `max` USABLE pictures (takeUsable). `plan` is the first `max` of them.
    const all = [];
    const push = (d) => all.push(d);

    if (portraitOn(refs?.charRef, settings.sendCharAvatar) && charInPrompt && hasPicture(refs?.charRef)) push({ kind: 'face', label: 'char_face', name: charDisplay, ref: refs.charRef });
    if (portraitOn(refs?.userRef, settings.sendUserAvatar) && userInPrompt && hasPicture(refs?.userRef)) push({ kind: 'face', label: 'user_face', name: userDisplay, ref: refs.userRef });
    if (wardrobeOn && charInPrompt && sendFlags(w.sendBot).photo) push({ kind: 'outfit', label: 'char_outfit', name: charDisplay, who: 'bot' });
    if (wardrobeOn && userInPrompt && sendFlags(w.sendUser).photo) push({ kind: 'outfit', label: 'user_outfit', name: userDisplay, who: 'user' });
    for (const npc of matchNpcReferences(prompt, refs?.npcReferences || [])) if (portraitOn(npc)) push({ kind: 'npc', label: 'npc_matched', name: npc.name, ref: npc });
    // Clothes of the extra people named in the text come last: faces first when the service takes few pictures.
    const people = wardrobeOn ? peopleNamed(refs, lower) : [];
    if (sendFlags(w.sendBot).photo) for (const p of people) push({ kind: 'outfit', label: 'npc_outfit', name: p.name, who: npcWho(p.id) });

    return {
        plan: all.slice(0, max), all, max, charInPrompt, userInPrompt, charDisplay, userDisplay,
        textBot: wardrobeOn && charInPrompt && sendFlags(w.sendBot).text,
        textUser: wardrobeOn && userInPrompt && sendFlags(w.sendUser).text,
        textPeople: sendFlags(w.sendBot).text ? people : [],
    };
}

/**
 * Load descriptors in order and keep the first `max` that give a picture. `load(d)` → the picture or a falsy
 * value for an empty slot / failed file; a throwing load counts as empty. Returns [{ d, value }].
 * `seen` (a Map) gets what became of each descriptor that has a `ref`: 'sent', 'nofile', or 'limit' for those past the limit.
 */
export async function takeUsable(list, max, load, seen = null) {
    const out = [];
    for (const d of list || []) {
        if (out.length >= max) { if (d?.ref) seen?.set(d.ref, 'limit'); continue; }
        let value = null;
        try { value = await load(d); } catch { value = null; }
        if (value) out.push({ d, value });
        if (d?.ref) seen?.set(d.ref, value ? 'sent' : 'nofile');
    }
    return out;
}

/**
 * Does the nearest earlier picture of the chat go along as one more reference: the person's switch is on, the
 * connection takes loose pictures, and the named portraits and outfits left a slot free.
 */
export function wantsPrevious(settings, { takesRefs = true, loaded = 0, max = 0 } = {}) {
    if (settings?.previousPicture !== true) return false;
    if (settings.apiType !== 'openai' && settings.apiType !== 'gemini') return false;
    return takesRefs !== false && loaded < max;
}

/**
 * Pictures NovelAI's automatic Precise References may carry for the figures named in `hay` (lower case), in order:
 * each main figure's portrait (only with its «send portrait» switch on), then its worn outfit, then matched NPCs.
 *   { kind: 'face', name, ref } | { kind: 'outfit', name, who: 'bot'|'user' } | { kind: 'npc', name, ref }
 */
export function naiPortraitSources({ settings, refs, hay, charName, userName }) {
    const out = [];
    const w = settings.wardrobe || {};
    const wardrobeOn = w.wardrobeEnabled !== false;
    const owners = [
        { ref: refs?.charRef, name: String(refs?.charRef?.name || charName || '').trim(), find: namesToFind(refs?.charRef?.name, charName), who: 'bot', face: portraitOn(refs?.charRef, settings.sendCharAvatar), outfit: sendFlags(w.sendBot).photo },
        { ref: refs?.userRef, name: String(refs?.userRef?.name || userName || '').trim(), find: namesToFind(refs?.userRef?.name, userName), who: 'user', face: portraitOn(refs?.userRef, settings.sendUserAvatar), outfit: sendFlags(w.sendUser).photo },
    ];
    for (const o of owners) {
        if (!nameIsInPrompt(o.find, hay)) continue;
        if (o.face && hasPicture(o.ref)) out.push({ kind: 'face', name: o.name, ref: o.ref });
        if (wardrobeOn && o.outfit) out.push({ kind: 'outfit', name: o.name, who: o.who });
    }
    for (const npc of matchNpcReferences(hay, refs?.npcReferences || [])) if (portraitOn(npc)) out.push({ kind: 'npc', name: npc.name, ref: npc });
    // The full outfit of an extra person named in the picture, after all the faces. They follow the character's choice.
    if (wardrobeOn && sendFlags(w.sendBot).photo) for (const p of peopleNamed(refs, hay)) out.push({ kind: 'outfit', name: p.name, who: npcWho(p.id) });
    return out;
}

/**
 * NovelAI: what the extra people named in a picture wear, as a comma line each: [{ names, tags }].
 * `hay` = the text of the picture, lower case. They follow the character's «what to send» choice.
 */
export function peopleOutfitTags({ settings, refs, hay, charName }) {
    const w = settings?.wardrobe || {};
    if (w.wardrobeEnabled === false || !charName || !sendFlags(w.sendBot).text) return [];
    return peopleNamed(refs, hay).map(p => ({ names: p.names, tags: outfitTagLine(w, charName, npcWho(p.id)) })).filter(p => p.tags);
}

/** Entries (vibes, Precise References) whose file is in a successful server listing, one per name, order kept. */
export function keepOnServer(list, server) {
    const names = new Set((server || []).map(v => v?.name));
    return (Array.isArray(list) ? list : []).filter((v, i, all) => v && names.has(v.name) && all.findIndex(x => x?.name === v.name) === i);
}

/** A Precise Reference uploaded under `name`: an existing entry keeps its settings and gets the new thumbnail. */
export function upsertPreciseRef(list, name, thumb) {
    const cur = Array.isArray(list) ? list : [];
    const old = cur.find(x => x?.name === name);
    if (old) return cur.map(x => (x === old ? { ...old, thumb } : x));
    return [...cur, { name, type: 'character', strength: 1, sameOutfit: false, enabled: true, thumb }];
}
