// One-time import of SLAY Images settings. Pure: takes the two SLAY objects, returns a new settings object.
// Pictures are files on the server referenced by path, so copying the settings carries everything over
// and SLAY's own data is never touched.

import { SEND_MODES } from './settings.js';

export const SLAY_IMAGE_KEY = 'slay_image_gen';
export const SLAY_WARDROBE_KEY = 'slay_wardrobe';

const clone = (v) => JSON.parse(JSON.stringify(v));

/** SLAY's three wardrobe checkboxes → one choice per figure. */
export function sendModeFromFlags(sendDescription, sendImage) {
    const text = sendDescription !== false;
    const photo = sendImage !== false;
    return text && photo ? 'both' : text ? 'text' : photo ? 'photo' : 'none';
}

/** One choice → { text, photo }. Unknown values read as 'both'. */
export function sendFlags(mode) {
    const m = SEND_MODES.includes(mode) ? mode : 'both';
    return { text: m === 'text' || m === 'both', photo: m === 'photo' || m === 'both' };
}

export function hasSlayData(store) {
    const img = store?.[SLAY_IMAGE_KEY];
    const wr = store?.[SLAY_WARDROBE_KEY];
    return Boolean((img && typeof img === 'object' && Object.keys(img).length) || (wr && typeof wr === 'object' && Object.keys(wr).length));
}

/**
 * Build this extension's settings from SLAY's.
 * Everything SLAY stored is copied (library, portraits, saved looks, hashes), then the wardrobe is
 * nested under `wardrobe` and its checkboxes become the two «what to send» choices.
 */
export function importFromSlay(slayImage, slayWardrobe, now = Date.now()) {
    const out = slayImage && typeof slayImage === 'object' ? clone(slayImage) : {};
    const sw = convertSlayV3Wardrobe(slayWardrobe && typeof slayWardrobe === 'object' ? clone(slayWardrobe) : {});

    const wardrobe = {
        items: Array.isArray(sw.items) ? sw.items : [],
        activeOutfits: sw.activeOutfits && typeof sw.activeOutfits === 'object' ? sw.activeOutfits : {},
        wardrobeEnabled: sw.wardrobeEnabled !== false,
        maxDimension: Number(sw.maxDimension) || 512,
        showFloatingBtn: sw.showFloatingBtn === true,
        showHidden: sw.showHidden === true,
        sendBot: sendModeFromFlags(sw.sendOutfitDescription, sw.sendOutfitImageBot),
        sendUser: sendModeFromFlags(sw.sendOutfitDescription, sw.sendOutfitImageUser),
        describeProfileId: '',
        describePromptStyle: sw.describePromptStyle === 'simple' ? 'simple' : 'detailed',
        autoDescribe: sw.autoDescribe !== false,
        experimentalCollage: sw.experimentalCollage === true,
    };

    if (!Array.isArray(out.connectionProfiles)) out.connectionProfiles = [];

    // SLAY's describer had its own address, key and model. Here descriptions go through one of the tavern's
    // connection profiles, which the person picks themselves, so none of that is carried over.
    out.wardrobe = wardrobe;
    out.importedFromSlay = now;
    return out;
}

const slots = (fullId) => ({ full: fullId || null, top: null, bottom: null, shoes: null, accessories: null, hair: null });

/**
 * SLAY's own v3 → v4 step, for a wardrobe SLAY never opened again after its update: items lived per
 * character under `wardrobes` and the active outfit was one item id per figure. Works on (and returns)
 * the copy; a v4 wardrobe comes back as it was.
 */
export function convertSlayV3Wardrobe(sw) {
    if (!sw || typeof sw !== 'object') return sw;
    if (!Array.isArray(sw.items)) sw.items = [];
    if (!sw.activeOutfits || typeof sw.activeOutfits !== 'object') sw.activeOutfits = {};
    if (sw.wardrobes && typeof sw.wardrobes === 'object') {
        for (const w of Object.values(sw.wardrobes)) {
            for (const type of ['bot', 'user']) {
                if (!Array.isArray(w?.[type])) continue;
                for (const old of w[type]) {
                    if (!old || sw.items.some(i => i?.id === old.id)) continue;
                    sw.items.push({ id: old.id, name: old.name || 'Unnamed', description: old.description || '', imagePath: old.imagePath || '', base64: old.base64 || '', category: 'full', tags: [], addedAt: old.addedAt || Date.now() });
                }
            }
        }
        delete sw.wardrobes;
    }
    // A scalar slot (one id, or null) per figure is the v3 outfit: it becomes the full outfit.
    for (const [name, co] of Object.entries(sw.activeOutfits)) {
        if (co && typeof co === 'object' && (co.bot === undefined || co.bot === null || typeof co.bot === 'string') && (co.user === undefined || co.user === null || typeof co.user === 'string')) {
            sw.activeOutfits[name] = { mode: 'full', bot: slots(co.bot), user: slots(co.user) };
        }
    }
    return sw;
}

/** Does SLAY have anything on for this character: any slot of either figure holds an item id. */
export function slayWearsSomething(store, charName) {
    const co = store?.[SLAY_WARDROBE_KEY]?.activeOutfits?.[charName];
    if (!co || typeof co !== 'object') return false;
    return [co.bot, co.user].some(side => (typeof side === 'string' ? Boolean(side) : Object.values(side || {}).some(Boolean)));
}

/**
 * Is SLAY's outfit note in the chat: its wardrobe code is loaded and its wardrobe is on (its picture switch
 * does not matter). With a character name it also has to wear something there: an empty SLAY wardrobe
 * writes an empty note, and this extension's own note must not be dropped for it.
 */
export function slayWardrobeNoteOn(store, slayLoaded, charName) {
    if (!slayLoaded || store?.[SLAY_WARDROBE_KEY]?.wardrobeEnabled === false) return false;
    return charName === undefined ? true : slayWearsSomething(store, charName);
}

/**
 * SLAY's one-time move of the old flat portraits into the first character opened. Mutates settings;
 * true when it changed something (the caller saves). Must run before that character's slots exist.
 */
export function moveFlatRefsOnce(settings, charName) {
    if (!settings || !charName || settings.flatRefsMigrated) return false;
    if (!settings.perCharacterRefs || typeof settings.perCharacterRefs !== 'object') settings.perCharacterRefs = {};
    const firstTime = !Object.keys(settings.perCharacterRefs).length;
    settings.flatRefsMigrated = true;
    const flat = (r) => r?.imagePath || r?.imageBase64;
    if (firstTime && (flat(settings.charRef) || flat(settings.userRef) || (settings.npcReferences || []).some?.(flat))) {
        const empty = () => ({ name: '', imageBase64: '', imagePath: '' });
        settings.perCharacterRefs[charName] = {
            charRef: settings.charRef ? { ...settings.charRef } : empty(),
            userRef: settings.userRef ? { ...settings.userRef } : empty(),
            npcReferences: Array.isArray(settings.npcReferences) ? settings.npcReferences.map(n => ({ ...n })) : [],
        };
    }
    return true;
}

/**
 * Picture paths SLAY still points at. A file in this set is never deleted from disk by this
 * extension, so SLAY keeps working next to it.
 */
export function slayImagePaths(store) {
    const paths = new Set();
    const add = (p) => { if (typeof p === 'string' && p) paths.add(p); };
    for (const item of store?.[SLAY_WARDROBE_KEY]?.items || []) add(item?.imagePath);
    const img = store?.[SLAY_IMAGE_KEY] || {};
    const addRefs = (r) => { add(r?.charRef?.imagePath); add(r?.userRef?.imagePath); for (const n of r?.npcReferences || []) add(n?.imagePath); };
    addRefs(img);
    for (const r of Object.values(img.perCharacterRefs || {})) addRefs(r);
    for (const c of img.savedChars || []) for (const l of c?.looks || []) add(l?.path);
    return paths;
}
