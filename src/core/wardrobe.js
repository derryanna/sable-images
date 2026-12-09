import { tr } from './i18n.js';
import { tagsOf } from './wardrobe-tags.js';
// Wardrobe model: global items, one active outfit per character. Pure.
// The stored shape is the one SLAY Images used, so an imported wardrobe needs no conversion.

export const CATEGORIES = Object.freeze({
    full: tr('Комплект'),
    top: tr('Верх'),
    bottom: tr('Низ'),
    shoes: tr('Обувь'),
    accessories: tr('Аксессуары'),
    hair: tr('Причёска'),
});
export const CAT_KEYS = Object.freeze(Object.keys(CATEGORIES));
export const WHO = Object.freeze(['bot', 'user']);
const PARTS = ['top', 'bottom', 'shoes'];
const SLOT_LABELS = { full: 'FULL', top: 'TOP', bottom: 'BOTTOM', shoes: 'SHOES', accessories: 'ACCESSORIES', hair: 'HAIR' };

const emptySlots = () => ({ full: null, top: null, bottom: null, shoes: null, accessories: null, hair: null });
const NO_SLOTS = Object.freeze(emptySlots());

// ── who wears ──
// A figure is 'bot' (the character of the chat), 'user' (the person), or an extra person of that character:
// 'npc:<id>', where the id is the one kept on the person's row in portraits. The id, not the typed name, so a
// rename keeps the outfit. An extra person's outfit lives in `co.people[id] = { mode, slots }`.

export const NPC_WHO = 'npc:';
export const NPC_OWNER = '@npc:';
export const npcWho = (id) => `${NPC_WHO}${id}`;
export const npcIdOf = (who) => (typeof who === 'string' && who.startsWith(NPC_WHO) ? who.slice(NPC_WHO.length) : '');
export const npcOwner = (id) => `${NPC_OWNER}${id}`;
export const isFigure = (who) => WHO.includes(who) || !!npcIdOf(who);

/** Everyone an outfit record holds clothes for. */
export function figuresOf(co) {
    const people = co?.people && typeof co.people === 'object' ? Object.keys(co.people) : [];
    return [...WHO, ...people.map(npcWho)];
}

/** The slots of a figure. An extra person's record is made by a change (`make`), never by a look. null for no figure. */
function slotsOf(co, who, make = false) {
    if (!co) return null;
    if (WHO.includes(who)) return co[who] || null;
    const id = npcIdOf(who);
    if (!id) return null;
    if (!co.people || typeof co.people !== 'object') { if (!make) return NO_SLOTS; co.people = {}; }
    let p = co.people[id];
    if (!p || typeof p !== 'object') { if (!make) return NO_SLOTS; p = co.people[id] = { mode: 'full', slots: emptySlots() }; }
    if (!p.slots || typeof p.slots !== 'object') { if (!make) return NO_SLOTS; p.slots = emptySlots(); }
    return p.slots;
}

function setMode(co, who, mode) {
    const id = npcIdOf(who);
    if (id) { slotsOf(co, who, true); co.people[id].mode = mode; }
    else co[who === 'bot' ? 'botMode' : 'userMode'] = mode;
}

export function uid() {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

export function findItem(w, id) {
    return (w?.items || []).find(o => o.id === id) || null;
}

/** The active outfit record of a character, created and repaired in place. null without a character. */
export function charOutfit(w, charName) {
    if (!charName) return null;
    if (!w.activeOutfits || typeof w.activeOutfits !== 'object') w.activeOutfits = {};
    let co = w.activeOutfits[charName];
    if (!co || typeof co !== 'object') co = w.activeOutfits[charName] = { mode: 'full', bot: emptySlots(), user: emptySlots() };
    for (const who of WHO) {
        if (!co[who] || typeof co[who] !== 'object') co[who] = emptySlots();
        for (const cat of CAT_KEYS) if (co[who][cat] === undefined) co[who][cat] = null;
    }
    if (!co.botMode) co.botMode = co.mode || 'full';
    if (!co.userMode) co.userMode = co.mode || 'full';
    return co;
}

export function modeFor(co, who) {
    const id = npcIdOf(who);
    if (id) return co?.people?.[id]?.mode === 'parts' ? 'parts' : 'full';
    return (who === 'bot' ? co?.botMode : co?.userMode) || 'full';
}

/** Categories that count for a figure right now: a full outfit, or separate pieces. */
export function activeSlots(co, who) {
    return modeFor(co, who) === 'full' ? ['full', 'accessories', 'hair'] : ['top', 'bottom', 'shoes', 'accessories', 'hair'];
}

/** Items a figure is wearing, in slot order. */
export function wornItems(w, charName, who) {
    const co = charOutfit(w, charName);
    const slots = slotsOf(co, who);
    if (!slots) return [];
    const out = [];
    for (const cat of activeSlots(co, who)) {
        const item = slots[cat] ? findItem(w, slots[cat]) : null;
        if (item) out.push(item);
    }
    return out;
}

/**
 * How many things are on in the open chat: the character's, the person's and those of the extra people given
 * (`people` = [{ id }], the rows that still stand in portraits). 0 without a character.
 */
export function wornCount(w, charName, people = []) {
    if (!w || w.wardrobeEnabled === false || !charName) return 0;
    const figures = [...WHO, ...(people || []).filter(p => p?.id).map(p => npcWho(p.id))];
    return figures.reduce((n, who) => n + wornItems(w, charName, who).length, 0);
}

export function isWorn(w, charName, who, id) {
    return wornItems(w, charName, who).some(o => o.id === id);
}

/**
 * Tap on a picture: wear it, or take it off when it is already on.
 * A full outfit and separate top / bottom / shoes exclude each other, so wearing one clears the other;
 * accessories and hair go with both.
 * @returns {'on'|'off'|null} null without a character or item.
 */
export function toggleItem(w, charName, who, id, now = Date.now()) {
    const co = charOutfit(w, charName);
    const item = findItem(w, id);
    if (!co || !item || !isFigure(who)) return null;
    const cat = CAT_KEYS.includes(item.category) ? item.category : 'full';
    const slots = slotsOf(co, who, true);
    if (isWorn(w, charName, who, id)) {
        slots[cat] = null;
        return 'off';
    }
    if (cat === 'full') {
        putAside(co, who, 'parts');
        setMode(co, who, 'full');
        for (const p of PARTS) slots[p] = null;
    } else if (PARTS.includes(cat)) {
        putAside(co, who, 'full');
        setMode(co, who, 'parts');
        slots.full = null;
    }
    slots[cat] = id;
    item.lastWornAt = now;
    if (WHO.includes(who)) item[who === 'bot' ? 'lastWornAtBot' : 'lastWornAtUser'] = now;
    return 'on';
}

// ── what a full outfit pushed off (or the other way round), and undo ──
// A full outfit and separate top / bottom / shoes exclude each other. The pieces a tap pushes off are kept
// aside in `co.aside[who] = { mode, slots }`, so one button brings them back. They are not worn while aside.

const MODE_SLOTS = { full: ['full'], parts: PARTS };

/** Before leaving a mode by a tap: remember its pieces. With none to remember, an aside of the mode being entered is dropped. */
function putAside(co, who, mode) {
    const slots = {}, worn = slotsOf(co, who) || NO_SLOTS;
    for (const cat of MODE_SLOTS[mode]) if (worn[cat]) slots[cat] = worn[cat];
    if (!co.aside || typeof co.aside !== 'object') co.aside = {};
    if (Object.keys(slots).length) co.aside[who] = { mode, slots };
    else if (co.aside[who]?.mode !== mode) delete co.aside[who];
}

/** May this item sit in this slot of this figure: it exists, is of that section and is theirs or shared. */
function fitsSlot(w, charName, who, cat, id) {
    const item = id ? findItem(w, id) : null;
    return item && (item.category || 'full') === cat && fitsOwner(item, who, charName) ? item : null;
}

/**
 * What can be brought back for a figure: { mode: 'full' | 'parts', items } or null.
 * Only pieces that still exist, are still of that section and still fit the figure.
 */
export function asideItems(w, charName, who) {
    const co = charOutfit(w, charName);
    const a = co?.aside?.[who];
    if (!a || !MODE_SLOTS[a.mode] || a.mode === modeFor(co, who)) return null;
    const items = MODE_SLOTS[a.mode].map(cat => fitsSlot(w, charName, who, cat, a.slots?.[cat])).filter(Boolean);
    return items.length ? { mode: a.mode, items } : null;
}

/** Put the pieces kept aside back on; what they push off goes aside in their place. Returns the items, or null. */
export function bringBack(w, charName, who) {
    const back = asideItems(w, charName, who);
    if (!back) return null;
    const co = charOutfit(w, charName);
    const slots = slotsOf(co, who, true);
    const leaving = modeFor(co, who);
    delete co.aside[who];
    putAside(co, who, leaving);
    for (const cat of MODE_SLOTS[leaving]) slots[cat] = null;
    setMode(co, who, back.mode);
    for (const cat of MODE_SLOTS[back.mode]) slots[cat] = null;
    for (const item of back.items) slots[item.category || 'full'] = item.id;
    return back.items;
}

/** A figure's outfit as it is now, to go back to: taken before a change. null without a character. */
export function outfitSnapshot(w, charName, who) {
    const co = charOutfit(w, charName);
    if (!co || !isFigure(who)) return null;
    return { charName, who, mode: modeFor(co, who), slots: { ...slotsOf(co, who) }, aside: co.aside?.[who] ? { mode: co.aside[who].mode, slots: { ...co.aside[who].slots } } : null };
}

/** Is the figure's outfit different from a snapshot (was the change a change at all). */
export function outfitChanged(w, snap) {
    const now = snap ? outfitSnapshot(w, snap.charName, snap.who) : null;
    return !!now && (now.mode !== snap.mode || CAT_KEYS.some(cat => (now.slots[cat] || null) !== (snap.slots[cat] || null)));
}

/**
 * Go back to a snapshot. An item deleted, moved to another section or given to someone else in the meantime
 * is not put back. Returns false when there is nothing to go back to.
 */
export function restoreSnapshot(w, snap) {
    const co = snap ? charOutfit(w, snap.charName) : null;
    if (!co || !isFigure(snap.who)) return false;
    const who = snap.who;
    const slots = slotsOf(co, who, true);
    setMode(co, who, snap.mode === 'parts' ? 'parts' : 'full');
    for (const cat of CAT_KEYS) slots[cat] = fitsSlot(w, snap.charName, who, cat, snap.slots?.[cat]) ? snap.slots[cat] : null;
    if (!co.aside || typeof co.aside !== 'object') co.aside = {};
    if (snap.aside) co.aside[who] = { mode: snap.aside.mode, slots: { ...snap.aside.slots } }; else delete co.aside[who];
    return true;
}

/** "FULL: … ACCESSORIES: …" for the items a figure wears and that have a description. */
export function buildDescription(w, charName, who) {
    const co = charOutfit(w, charName);
    const slots = slotsOf(co, who);
    if (!slots) return '';
    const parts = [];
    for (const cat of activeSlots(co, who)) {
        const item = slots[cat] ? findItem(w, slots[cat]) : null;
        const d = item?.description?.trim();
        if (d) parts.push(`${SLOT_LABELS[cat]}: ${d}`);
    }
    return parts.join(' ');
}

/** The same descriptions as one comma line without the slot labels: for a NovelAI character prompt. */
export function outfitTagLine(w, charName, who) {
    return wornItems(w, charName, who).map(o => String(o.description || '').trim().replace(/[.;,\s]+$/, '')).filter(Boolean).join(', ');
}

/**
 * The note that keeps the chat model writing the same clothes into its picture prompts. '' when nothing is worn.
 * `people` = the extra people of this character ([{ id, name }]): each one who wears something gets a line.
 */
export function outfitInjection(w, charName, people = []) {
    if (!w || w.wardrobeEnabled === false || !charName) return '';
    const lines = [];
    const lock = (name, desc) => `[OUTFIT LOCK — keep unchanged: ${name} is currently wearing: ${desc}. Always use this exact outfit when writing image prompts for ${name}.]`;
    for (const who of WHO) {
        const desc = buildDescription(w, charName, who);
        if (desc) lines.push(lock(who === 'bot' ? charName : '{{user}}', desc));
    }
    for (const p of people || []) {
        const name = String(p?.name || '').trim();
        const desc = p?.id && name ? buildDescription(w, charName, npcWho(p.id)) : '';
        if (desc) lines.push(lock(name, desc));
    }
    return lines.join('\n');
}

/** Depth of that note in the chat: a whole number from 0 (after the last message) to 50. */
export function injectionDepth(w) {
    const n = Math.round(Number(w?.injectDepth));
    return Number.isFinite(n) ? Math.min(50, Math.max(0, n)) : 0;
}

/**
 * The text added in front of a picture prompt for the figures named in it.
 * `people` = the extra people named in it, with what they wear: [{ name, desc }].
 */
export function outfitPromptPrefix({ botDesc = '', userDesc = '', charInPrompt = false, userInPrompt = false, people = [] } = {}) {
    const parts = [];
    if (botDesc && charInPrompt) parts.push(`[Clothing reference only, avoid copying the pose] [Character's current outfit: ${botDesc}]`);
    if (userDesc && userInPrompt) parts.push(`[Clothing reference only, avoid copying the pose] [User's current outfit: ${userDesc}]`);
    for (const p of people || []) if (p?.name && p?.desc) parts.push(`[Clothing reference only, avoid copying the pose] [${p.name}'s current outfit: ${p.desc}]`);
    return parts.join(' ');
}

/** Grid contents for a category chip: 'all', a category key, or 'fav'. Favourites first, newest next. */
export function filterItems(items, { category = 'all', showHidden = false, who = null, charName = '', query = '', tag = '' } = {}) {
    const q = String(query || '').trim().toLowerCase();
    return (items || [])
        .filter(o => o && (showHidden || !o.hidden))
        .filter(o => !who || fitsOwner(o, who, charName))
        .filter(o => !q || String(o.name || '').toLowerCase().includes(q))
        .filter(o => !tag || tagsOf(o).includes(tag))
        .filter(o => category === 'all' ? true : category === 'fav' ? !!o.favourite : (o.category || 'full') === category)
        .sort((a, b) => (b.favourite ? 1 : 0) - (a.favourite ? 1 : 0) || (b.addedAt || 0) - (a.addedAt || 0));
}

/** The same list with the things a figure is wearing moved to the top; the order inside each half stays. */
export function wornFirst(items, w, charName, who) {
    const worn = new Set(wornItems(w, charName, who).map(o => o.id));
    if (!worn.size) return items || [];
    return [...items.filter(o => worn.has(o.id)), ...items.filter(o => !worn.has(o.id))];
}

/** Whose a new thing is by default: the figure of the tab it is added from (shared when no chat is open). */
export function ownerForTab(who, charName = '') {
    if (who === 'user') return USER_OWNER;
    const id = npcIdOf(who);
    if (id) return npcOwner(id);
    return String(charName || '').trim();
}

export function hiddenCount(items) {
    return (items || []).filter(o => o?.hidden).length;
}

export function addItem(w, { name, category = 'full', imagePath = '', description = '', tags = [] }, now = Date.now()) {
    const item = { id: uid(), name: String(name || '').trim() || tr('Без названия'), description, imagePath, base64: '', category: CAT_KEYS.includes(category) ? category : 'full', tags: tagsOf({ tags }), addedAt: now };
    w.items.push(item);
    return item;
}

/** Remove an item and take it off everyone. Returns the removed item (its file is the caller's business). */
export function removeItem(w, id) {
    const item = findItem(w, id);
    if (!item) return null;
    w.items = w.items.filter(o => o.id !== id);
    takeOffEveryone(w, id);
    return item;
}

/** Take an item off every figure of every character (it is deleted, or it moves to another section). */
export function takeOffEveryone(w, id, keep = null) {
    for (const [name, co] of Object.entries(w?.activeOutfits || {})) {
        if (!co || typeof co !== 'object') continue;
        for (const who of figuresOf(co)) {
            const slots = slotsOf(co, who);
            if (!slots || (keep && keep(who, name))) continue;
            for (const cat of CAT_KEYS) if (slots[cat] === id) slots[cat] = null;
        }
    }
}

/**
 * One spelling for every way of writing the same server path: no origin, query or hash, decoded,
 * forward slashes, `.` and `..` resolved, no leading slash, lower case (a server on a case-blind disk
 * opens `Coat.png` for `coat.png`). Only for comparing; never sent anywhere.
 */
export function pathKey(p) {
    let s = String(p || '').trim();
    if (!s) return '';
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').replace(/[?#].*$/, '');
    for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(s); if (d === s) break; s = d; } catch { break; } }
    const out = [];
    for (const seg of s.replace(/\\/g, '/').split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') out.pop(); else out.push(seg);
    }
    return out.join('/').toLowerCase();
}

const WARDROBE_PATH_RE = /^\/?user\/images\/wardrobe_refs\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(png|jpe?g|webp|gif)$/i;

/** A wardrobe picture path exactly as this extension and SLAY write them, with a leading slash; '' for anything else. */
export function canonicalWardrobePath(p) {
    const s = String(p || '').trim();
    if (!WARDROBE_PATH_RE.test(s) || s.includes('..')) return '';
    return s.startsWith('/') ? s : `/${s}`;
}

/** A picture file may be deleted only when nothing else points at it (any spelling of the same path counts). */
export function fileStillUsed(w, imagePath, { ignoreId = null, alsoUsed = null } = {}) {
    if (!imagePath) return false;
    const key = pathKey(imagePath);
    if (alsoUsed?.has?.(imagePath)) return true;
    if (alsoUsed && [...alsoUsed].some(p => pathKey(p) === key)) return true;
    return (w?.items || []).some(o => o.id !== ignoreId && o.imagePath && pathKey(o.imagePath) === key);
}

/**
 * May the file of a just-removed item be deleted from disk? Only when this extension wrote it for that
 * item (`ownFile`), the path is a canonical wardrobe path, and nothing else points at it. Any doubt keeps it.
 */
export function mayDeleteItemFile(w, removed, alsoUsed = null) {
    if (!removed || removed.ownFile !== true) return false;
    const path = canonicalWardrobePath(removed.imagePath);
    if (!path) return false;
    return !fileStillUsed(w, path, { ignoreId: removed.id, alsoUsed });
}

/** Give an item a new picture file written by this extension; an inline copy it carried is dropped. */
export function setItemPicture(item, imagePath) {
    if (!item || !imagePath) return item;
    item.imagePath = imagePath;
    item.ownFile = true;
    for (const k of ['base64', 'imageBase64', 'imageData']) delete item[k];
    return item;
}

/** Should wearing this item first ask «describe it now / wear it anyway»: it goes on and has no description. */
export function needsDescriptionChoice(w, charName, who, item) {
    if (!item || !charName || w?.askUndescribed === false) return false;
    return !isWorn(w, charName, who, item.id) && !String(item.description || '').trim();
}

/** Describe a freshly added picture right away: the person's choice (on unless turned off) and a ready profile. */
export function shouldAutoDescribe(w, describeProblem = '') {
    return w?.autoDescribe !== false && !describeProblem;
}

/** Image type of bare base64 by its first bytes: 'image/png' etc., or '' when it is not a known picture. */
export function pictureMimeOf(base64) {
    let head = '';
    try { head = atob(String(base64 || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '').slice(0, 24)); } catch { return ''; }
    if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
    if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif';
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
    if (head.startsWith('BM')) return 'image/bmp';
    if (head.slice(4, 8) === 'ftyp' && /^avi[fs]$/.test(head.slice(8, 12))) return 'image/avif';
    return '';
}

export function itemSrc(item) {
    if (item?.imagePath) return item.imagePath;
    if (item?.base64) return `data:image/png;base64,${item.base64}`;
    return '';
}

/** Pictures of the separate pieces a figure wears (for the collage experiment). */
export function partItems(w, charName, who) {
    const co = charOutfit(w, charName);
    const slots = slotsOf(co, who);
    if (!slots || modeFor(co, who) !== 'parts') return [];
    return ['top', 'bottom', 'shoes', 'accessories', 'hair'].map(cat => (slots[cat] ? findItem(w, slots[cat]) : null)).filter(Boolean);
}

/** The full outfit a figure wears, or null (separate pieces have no single picture). */
export function fullItem(w, charName, who) {
    const co = charOutfit(w, charName);
    const slots = slotsOf(co, who);
    if (!slots || modeFor(co, who) !== 'full' || !slots.full) return null;
    return findItem(w, slots.full);
}

/** Collage grid for n pictures: { cols, rows }. */
export function collageGrid(n) {
    if (n <= 2) return { cols: 2, rows: 1 };
    if (n <= 4) return { cols: 2, rows: 2 };
    return { cols: 3, rows: 2 };
}

// ── how the window shows items, and names from the describing model ──

export const VIEW_LABELS = Object.freeze({ big: tr('Крупные карточки'), grid4: tr('Мелкие, 4 в ряд'), grid5: tr('Мелкие, 5 в ряд'), list: tr('Списком, без картинок') });

/** The view choices for the window's ⋯ menu, the current one marked. */
export function viewChoices(current) {
    const now = Object.hasOwn(VIEW_LABELS, current) ? current : 'big';
    // An em space stands in for the tick on the other lines, so the labels line up.
    return Object.entries(VIEW_LABELS).map(([value, label]) => ({ value, on: value === now, label: `${value === now ? '✓' : ' '} ${label}` }));
}

/**
 * Name of a freshly added item once the model has answered: its name replaces the prefilled file name
 * (or an empty field), never a name the person typed.
 */
export function nameForNewItem({ typed = '', fileStem = '', suggested = '' } = {}) {
    const t = String(typed || '').trim(), s = String(suggested || '').trim();
    if (s && (!t || t === String(fileStem || '').trim())) return s;
    return t;
}

/** The model's name worth offering for an existing item: '' when there is none or it is the same. */
export function renameOffer(item, suggested) {
    const s = String(suggested || '').trim();
    return s && s !== String(item?.name || '').trim() ? s : '';
}

// ── whose an item is ──
// item.owner: '' or missing = shared (shown to everyone), USER_OWNER = the person, NPC_OWNER + id = an extra
// person (the id of their row in portraits), any other text = the name of the character it belongs to.
// A name, not 'bot', because the wardrobe is one for all chats.

export const USER_OWNER = '@user';

export function ownerOf(item) {
    return typeof item?.owner === 'string' ? item.owner.trim() : '';
}

/** Does the item show on a figure's tab: its own things and the shared ones. */
export function fitsOwner(item, who, charName = '') {
    const owner = ownerOf(item);
    if (!owner) return true;
    const id = npcIdOf(who);
    if (id) return owner === npcOwner(id);
    if (owner.startsWith(NPC_OWNER)) return false;
    return who === 'user' ? owner === USER_OWNER : owner !== USER_OWNER && owner === String(charName || '').trim();
}

/** The name of an extra person an owner value points at; a row that is not among `people` reads as someone of another chat. */
function npcOwnerName(owner, people) {
    const id = owner.slice(NPC_OWNER.length);
    return (people || []).find(p => p?.id === id)?.name || tr('персонаж другого чата');
}

/**
 * «Общая», the character of the open chat, «Я», the extra people of that character (`people` = [{ id, name }]),
 * and the item's present owner when it is someone else.
 */
export function ownerChoices(item, { charName = '', userName = '', people = [] } = {}) {
    const owner = ownerOf(item), cn = String(charName || '').trim();
    const out = [{ value: '', label: tr('Общая') }];
    if (cn) out.push({ value: cn, label: cn });
    out.push({ value: USER_OWNER, label: userName ? tr(`{0} (я)`, userName) : tr('Я') });
    for (const p of people || []) if (p?.id && p.name) out.push({ value: npcOwner(p.id), label: p.name });
    if (owner && !out.some(c => c.value === owner)) out.push({ value: owner, label: owner.startsWith(NPC_OWNER) ? npcOwnerName(owner, people) : owner });
    return out.map(c => ({ ...c, on: c.value === owner }));
}

export function ownerLabel(item, { userName = '', people = [] } = {}) {
    const owner = ownerOf(item);
    if (owner.startsWith(NPC_OWNER)) return npcOwnerName(owner, people);
    return !owner ? tr('общая') : owner === USER_OWNER ? (userName || tr('я')) : owner;
}

/** Which figure a «wear» button outside the grid dresses: the item's owner, or the open tab for a shared thing. */
export function wearerFor(item, tabWho) {
    const owner = ownerOf(item);
    if (owner.startsWith(NPC_OWNER)) return npcWho(owner.slice(NPC_OWNER.length));
    return !owner ? (isFigure(tabWho) ? tabWho : 'bot') : owner === USER_OWNER ? 'user' : 'bot';
}

/** Give an item to someone. It comes off every figure it no longer fits. */
export function setOwner(w, id, owner) {
    const item = findItem(w, id);
    if (!item) return null;
    const next = String(owner || '').trim();
    if (next) item.owner = next; else delete item.owner;
    takeOffEveryone(w, id, (who, name) => fitsOwner(item, who, name));
    return item;
}

/** Does an extra person own a thing or have an outfit (worn or put aside) in this character's chats. */
export function personHasThings(w, charName, id) {
    if (!w || !id) return false;
    if ((w.items || []).some(item => ownerOf(item) === npcOwner(id))) return true;
    const co = w.activeOutfits?.[charName];
    const filled = (rec) => Object.values(rec?.slots || {}).some(Boolean);
    return filled(co?.people?.[id]) || filled(co?.aside?.[npcWho(id)]);
}

/**
 * An extra person's row is gone: their own things become shared (they would show on no tab otherwise) and
 * their outfit is dropped. Returns how many things became shared.
 */
export function forgetPerson(w, charName, id) {
    if (!w || !id) return 0;
    let freed = 0;
    for (const item of w.items || []) if (ownerOf(item) === npcOwner(id)) { delete item.owner; freed++; }
    const co = w.activeOutfits?.[charName];
    if (co?.people && typeof co.people === 'object') delete co.people[id];
    if (co?.aside && typeof co.aside === 'object') delete co.aside[npcWho(id)];
    return freed;
}
