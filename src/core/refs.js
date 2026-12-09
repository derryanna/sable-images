// Portrait slots per character, and the plan of which pictures go into one request. Pure.

import { nameIsInPrompt, matchNpcReferences, hasPicture } from './names.js';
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

    if (settings.sendCharAvatar !== false && charInPrompt && hasPicture(refs?.charRef)) push({ kind: 'face', label: 'char_face', name: charDisplay, ref: refs.charRef });
    if (settings.sendUserAvatar !== false && userInPrompt && hasPicture(refs?.userRef)) push({ kind: 'face', label: 'user_face', name: userDisplay, ref: refs.userRef });
    if (wardrobeOn && charInPrompt && sendFlags(w.sendBot).photo) push({ kind: 'outfit', label: 'char_outfit', name: charDisplay, who: 'bot' });
    if (wardrobeOn && userInPrompt && sendFlags(w.sendUser).photo) push({ kind: 'outfit', label: 'user_outfit', name: userDisplay, who: 'user' });
    for (const npc of matchNpcReferences(prompt, refs?.npcReferences || [])) push({ kind: 'npc', label: 'npc_matched', name: npc.name, ref: npc });

    return {
        plan: all.slice(0, max), all, max, charInPrompt, userInPrompt, charDisplay, userDisplay,
        textBot: wardrobeOn && charInPrompt && sendFlags(w.sendBot).text,
        textUser: wardrobeOn && userInPrompt && sendFlags(w.sendUser).text,
    };
}

/**
 * Load descriptors in order and keep the first `max` that give a picture. `load(d)` → the picture or a falsy
 * value for an empty slot / failed file; a throwing load counts as empty. Returns [{ d, value }].
 */
export async function takeUsable(list, max, load) {
    const out = [];
    for (const d of list || []) {
        if (out.length >= max) break;
        let value = null;
        try { value = await load(d); } catch { value = null; }
        if (value) out.push({ d, value });
    }
    return out;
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
        { ref: refs?.charRef, name: String(refs?.charRef?.name || charName || '').trim(), who: 'bot', face: settings.sendCharAvatar !== false, outfit: sendFlags(w.sendBot).photo },
        { ref: refs?.userRef, name: String(refs?.userRef?.name || userName || '').trim(), who: 'user', face: settings.sendUserAvatar !== false, outfit: sendFlags(w.sendUser).photo },
    ];
    for (const o of owners) {
        if (!nameIsInPrompt(o.name, hay)) continue;
        if (o.face && hasPicture(o.ref)) out.push({ kind: 'face', name: o.name, ref: o.ref });
        if (wardrobeOn && o.outfit) out.push({ kind: 'outfit', name: o.name, who: o.who });
    }
    for (const npc of matchNpcReferences(hay, refs?.npcReferences || [])) out.push({ kind: 'npc', name: npc.name, ref: npc });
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
