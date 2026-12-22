// The only place that talks to SillyTavern's context. Everything else goes through these functions.

import { ensureSettings, SETTINGS_KEY, EXT_NAME } from '../core/settings.js';
import { hasSlayData, importFromSlay, moveFlatRefsOnce, slayWardrobeNoteOn, SLAY_IMAGE_KEY, SLAY_WARDROBE_KEY } from '../core/migrate.js';
import { REFS_BACKUP_KEY, refsBackupKey, refsBackup, restoreRefs, portraitsKey } from '../core/portraits.js';
import { imageFolderFor, widenStoredNames } from '../core/names.js';
import { peopleFor } from '../core/refs.js';
import { scrubSecrets } from '../core/failures.js';

export const ctx = () => globalThis.SillyTavern.getContext();

let importedNow = false;
let refsRestored = false;
let portraitsSeen = null;   // the portrait slots as this tab last knew them; null until the first read

let backupKey = REFS_BACKUP_KEY;   // null while the account is being looked up, '' when there is to be no backup

/**
 * Learn which of the tavern's accounts is signed in, so two of them in one browser do not share a portrait backup.
 * Until it is known the backup is neither read nor written. A tavern without the account module keeps the one key.
 */
export async function findAccount(load = () => import('/scripts/user.js')) {
    backupKey = null;
    try { backupKey = refsBackupKey(await load()); } catch { backupKey = REFS_BACKUP_KEY; }
}

/** Live settings. On the very first run SLAY Images' settings are copied over (SLAY's own stay as they are). */
export function getSettings() {
    const store = ctx().extensionSettings;
    let justImported = false;
    if (!store[SETTINGS_KEY] && hasSlayData(store)) {
        store[SETTINGS_KEY] = importFromSlay(store[SLAY_IMAGE_KEY], store[SLAY_WARDROBE_KEY]);
        importedNow = true;
        justImported = true;
    }
    const s = ensureSettings(store);
    let dirty = justImported;
    // Once per page load: portraits chosen just before the tab was killed come back from the local copy.
    if (!refsRestored && backupKey !== null) {
        refsRestored = true;
        try { const raw = backupKey && globalThis.localStorage?.getItem(backupKey); if (raw && restoreRefs(s, JSON.parse(raw))) dirty = true; } catch (e) { console.warn(`[${EXT_NAME}] portrait backup not read`, e); }
        portraitsSeen = portraitsKey(s);
    }
    // SLAY's old flat portraits go into the first character opened, once.
    if (!s.flatRefsMigrated && moveFlatRefsOnce(s, charName())) dirty = true;
    // Names typed while any word of a field found the person keep finding them: their single words are added, once.
    if (widenStoredNames(s)) dirty = true;
    if (dirty) save();
    return s;
}

/** True once, right after the import happened in this page load. */
export function takeImportedFlag() {
    const v = importedNow;
    importedNow = false;
    return v;
}

/** Copy SLAY's settings again, replacing this extension's (console: sableImages.importFromSlay()). */
export function reimportFromSlay() {
    const store = ctx().extensionSettings;
    if (!hasSlayData(store)) return false;
    store[SETTINGS_KEY] = importFromSlay(store[SLAY_IMAGE_KEY], store[SLAY_WARDROBE_KEY]);
    save();
    return true;
}

/** A synchronous local copy of the portrait slots: the tavern's own save is delayed and a phone can kill the tab first. */
function backupRefs() {
    try {
        const s = ctx().extensionSettings?.[SETTINGS_KEY];
        if (!s || !backupKey || !globalThis.localStorage || portraitsSeen === null) return;
        // Portraits unchanged in this tab: nothing is written and nothing is stamped.
        const now = portraitsKey(s);
        if (now === portraitsSeen) return;
        globalThis.localStorage.setItem(backupKey,JSON.stringify(refsBackup(s)));
        portraitsSeen = now;
    } catch (e) { console.warn(`[${EXT_NAME}] portrait backup not written`, e); }
}

export function save() {
    backupRefs();
    try { ctx().saveSettingsDebounced(); } catch (e) { console.warn(`[${EXT_NAME}] save failed`, e); }
}

export function headers() {
    return ctx().getRequestHeaders();
}

export function charName() {
    const c = ctx();
    return c.characterId !== undefined && c.characters?.[c.characterId] ? (c.characters[c.characterId].name || '') : '';
}

/** The extra people of the open character that the wardrobe knows: [{ id, name, names }]. [] without an open character. */
export function extraPeople() {
    return peopleFor(getSettings(), charName());
}

/** Folder for this chat's generated pictures (see imageFolderFor). */
export function imageFolder() {
    const c = ctx();
    return c.characterId !== undefined ? imageFolderFor(c.characters?.[c.characterId], c.characters) : '';
}

/** What the open character's card says about them: the description, then the personality line. '' without an open character. */
export function cardText() {
    const c = ctx();
    const card = c.characterId !== undefined ? c.characters?.[c.characterId] : null;
    return [card?.description, card?.personality].map(v => String(v || '').trim()).filter(Boolean).join('\n\n');
}

/** What the person wrote about themselves in the open persona; '' when nothing. */
export function personaText() {
    return String(ctx().powerUserSettings?.persona_description || '').trim();
}

export function userName() {
    const c = ctx();
    return String(c.name1 || c.user_name || c.chatMetadata?.user_name || '').trim();
}

/** The connection profile the chat uses right now (the tavern's own choice); '' when none is selected. */
export function chatProfileId() {
    return String(ctx().extensionSettings?.connectionManager?.selectedProfile || '');
}

/** The connection profile chosen in Sable Trackers, when that extension is installed; '' otherwise. Only read. */
export function trackersProfileId() {
    const id = ctx().extensionSettings?.sableTrackers?.profileId;
    return typeof id === 'string' ? id : '';
}

/** SLAY Images running in the same page: two extensions would both draw every picture. */
export function slayIsRunning() {
    return Boolean(globalThis.slayWardrobe) && ctx().extensionSettings?.[SLAY_IMAGE_KEY]?.enabled !== false;
}

/** SLAY's wardrobe writing its own outfit note, whatever its picture switch says. With a name: only when it wears something there. */
export function slayWardrobeIsActive(name) {
    return slayWardrobeNoteOn(ctx().extensionSettings, globalThis.slayWardrobe, name);
}

/** Popup content as text: names from imports or models must never become page markup. */
function asText(text) {
    if (typeof document === 'undefined') return text;
    const el = document.createElement('div');
    el.textContent = String(text ?? '');
    return el;
}

/** Every key this extension holds (the one in use and those of saved connections): none of them may reach a log or the screen. */
function knownKeys() {
    try {
        const s = ctx().extensionSettings?.[SETTINGS_KEY];
        return [s?.apiKey, ...(Array.isArray(s?.connectionProfiles) ? s.connectionProfiles.map(p => p?.apiKey) : [])].filter(Boolean);
    } catch { return []; }
}

export function toast(kind, text, ms = 3000) {
    text = scrubSecrets(text, knownKeys());
    const t = globalThis.toastr;
    // Text only, whatever the tavern's own default is: names from catalogues, files and models pass through here.
    if (t?.[kind]) t[kind](text, EXT_NAME, { timeOut: ms, escapeHtml: true });
    else console.log(`[${EXT_NAME}] ${kind}: ${text}`);
}

const LOG_MAX = 200;
const logBuffer = [];
export function log(level, ...args) {
    // One text, with every key cut out, for the kept log and for the console alike.
    const text = scrubSecrets(args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '), knownKeys());
    logBuffer.push(`[${new Date().toISOString()}] [${level}] ${text}`);
    if (logBuffer.length > LOG_MAX) logBuffer.shift();
    (level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log)(`[${EXT_NAME}]`, text);
}
export const getLog = () => logBuffer.join('\n');

/** Ask for a line of text with the tavern's own popup. null when cancelled. */
export async function askText(title, value = '', { rows = 1 } = {}) {
    const c = ctx();
    if (typeof c.callGenericPopup === 'function' && c.POPUP_TYPE) {
        const r = await c.callGenericPopup(asText(title), c.POPUP_TYPE.INPUT, value, { rows });
        return typeof r === 'string' ? r : null;
    }
    return globalThis.prompt(title, value);
}

export async function confirmBox(text) {
    const c = ctx();
    if (typeof c.callGenericPopup === 'function' && c.POPUP_TYPE) {
        const r = await c.callGenericPopup(asText(text), c.POPUP_TYPE.CONFIRM);
        return r === true || r === 1 || r === c.POPUP_RESULT?.AFFIRMATIVE;
    }
    return globalThis.confirm(text);
}
