// Portrait slots per character, and the plan of which pictures go into one request. Pure.

import { nameIsInPrompt, matchNpcReferences, hasPicture, firstName } from './names.js';
import { maxGenerationRefs } from './routes.js';
import { sendFlags } from './migrate.js';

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

/** Extra characters worth a row: those with a name or a picture (SLAY's empty padding slots are skipped). */
export function listedNpcs(refs) {
    return (refs?.npcReferences || []).map((npc, index) => ({ npc, index })).filter(({ npc }) => npc && (String(npc.name || '').trim() || hasPicture(npc) || npc.fresh));
}

export function addNpc(refs) {
    const npc = { ...emptyRef(), fresh: true };
    refs.npcReferences.push(npc);
    return refs.npcReferences.length - 1;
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
    const add = (slot, ref, names) => {
        if (!hasPicture(ref)) return;
        const state = !portraitOn(ref, legacySend(settings, slot)) ? 'off' : nameIsInPrompt(names, lower) ? 'want' : 'nomatch';
        out.push({ slot, name: firstName(names), ref, state });
    };
    add('char', refs?.charRef, String(refs?.charRef?.name || charName || '').trim());
    add('user', refs?.userRef, String(refs?.userRef?.name || userName || '').trim());
    for (const npc of refs?.npcReferences || []) if (npc) add('npc', npc, String(npc.name || '').trim());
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
 */
export function planReferences({ settings, refs, prompt, charName, userName }) {
    const max = maxGenerationRefs(settings.apiType, settings.model);
    const lower = String(prompt || '').toLowerCase();
    const charDisplay = String(refs?.charRef?.name || charName || '').trim();
    const userDisplay = String(refs?.userRef?.name || userName || '').trim();
    const charInPrompt = nameIsInPrompt(charDisplay, lower);
    const userInPrompt = nameIsInPrompt(userDisplay, lower);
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

    return {
        plan: all.slice(0, max), all, max, charInPrompt, userInPrompt, charDisplay, userDisplay,
        textBot: wardrobeOn && charInPrompt && sendFlags(w.sendBot).text,
        textUser: wardrobeOn && userInPrompt && sendFlags(w.sendUser).text,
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
        { ref: refs?.charRef, name: String(refs?.charRef?.name || charName || '').trim(), who: 'bot', face: portraitOn(refs?.charRef, settings.sendCharAvatar), outfit: sendFlags(w.sendBot).photo },
        { ref: refs?.userRef, name: String(refs?.userRef?.name || userName || '').trim(), who: 'user', face: portraitOn(refs?.userRef, settings.sendUserAvatar), outfit: sendFlags(w.sendUser).photo },
    ];
    for (const o of owners) {
        if (!nameIsInPrompt(o.name, hay)) continue;
        if (o.face && hasPicture(o.ref)) out.push({ kind: 'face', name: o.name, ref: o.ref });
        if (wardrobeOn && o.outfit) out.push({ kind: 'outfit', name: o.name, who: o.who });
    }
    for (const npc of matchNpcReferences(hay, refs?.npcReferences || [])) if (portraitOn(npc)) out.push({ kind: 'npc', name: npc.name, ref: npc });
    return out;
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
