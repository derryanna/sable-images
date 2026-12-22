// Portrait safety nets, as SLAY had them. Pure (the hash uses the standard Web Crypto API).
// 1. A local copy of the portrait slots, written synchronously on every save: a phone can kill the tab
//    before the tavern's delayed save reaches the server.
// 2. A map from the bytes of a picked file to the path it was saved under, so picking the same
//    picture again reuses that file instead of writing another copy.

export const REFS_BACKUP_KEY = 'sable_images_refs_v1';
/**
 * Where this account's backup lives in the browser. `users` = the tavern's own account module. With accounts off there
 * is one person and the key stays as it always was. With accounts on each has its own; the shared one from before is
 * left alone, because nothing says whose portraits it holds. '' = an account whose name is unknown: no backup at all.
 */
export function refsBackupKey(users) {
    if (!users?.accountsEnabled) return REFS_BACKUP_KEY;
    const handle = String(users.currentUser?.handle || '');
    return handle ? `${REFS_BACKUP_KEY}:${handle}` : '';
}
const BACKUP_FIELDS = ['perCharacterRefs', 'charRef', 'userRef', 'npcReferences', 'savedChars'];
const HASH_MAP_MAX = 1000;

/**
 * The portrait slots as one comparable text. A tab writes a backup only when this changed in the tab itself:
 * a save of some other setting must not make an old tab's portraits look newer than the ones another tab saved since.
 */
export const portraitsKey = (holder) => JSON.stringify(BACKUP_FIELDS.map(k => holder?.[k] ?? null));

/** The backup of the portrait slots (assignments and names) and of the saved looks. Stamps `settings.refsSavedAt` with the same time. */
export function refsBackup(settings, now = Date.now()) {
    settings.refsSavedAt = now;
    const out = { savedAt: now };
    for (const k of BACKUP_FIELDS) if (settings[k] !== undefined) out[k] = settings[k];
    return out;
}

const SHAPE_OK = {
    perCharacterRefs: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    charRef: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    userRef: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    npcReferences: (v) => Array.isArray(v),
    savedChars: (v) => Array.isArray(v),
};

/**
 * Put a backup back. A backup newer than the stored settings (the tab died before they reached the
 * server) replaces the portrait slots; an older one only fills in characters the settings lack.
 * Returns true when anything changed.
 */
export function restoreRefs(settings, backup) {
    if (!settings || !backup || typeof backup !== 'object') return false;
    const newer = Number(backup.savedAt) > (Number(settings.refsSavedAt) || 0);
    let changed = false;
    if (newer) {
        for (const k of BACKUP_FIELDS) {
            if (backup[k] === undefined || !SHAPE_OK[k](backup[k]) || JSON.stringify(backup[k]) === JSON.stringify(settings[k])) continue;
            settings[k] = JSON.parse(JSON.stringify(backup[k]));
            changed = true;
        }
        settings.refsSavedAt = Number(backup.savedAt);
        return changed;
    }
    const saved = backup.perCharacterRefs;
    if (SHAPE_OK.perCharacterRefs(saved)) {
        if (!settings.perCharacterRefs || typeof settings.perCharacterRefs !== 'object') settings.perCharacterRefs = {};
        for (const [name, refs] of Object.entries(saved)) {
            if (settings.perCharacterRefs[name] || !refs || typeof refs !== 'object') continue;
            settings.perCharacterRefs[name] = JSON.parse(JSON.stringify(refs));
            changed = true;
        }
    }
    return changed;
}

/** SHA-256 of bytes as hex (the same hash SLAY kept for the bytes of a picked file); '' when unavailable. */
export async function sha256Hex(bytes) {
    try {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch { return ''; }
}

/** The path saved for these bytes, or ''. Accepts SLAY's entries ({ path } or a bare string). */
export function knownRefPath(map, hash) {
    if (!hash || !map || typeof map !== 'object') return '';
    const e = map[hash];
    return (typeof e === 'string' ? e : e?.path) || '';
}

/** Remember (or refresh) the path saved for these bytes; the oldest entries go past 1000. */
export function rememberRefPath(settings, hash, path, now = Date.now()) {
    if (!hash || !path) return;
    if (!settings.refHashMap || typeof settings.refHashMap !== 'object') settings.refHashMap = {};
    settings.refHashMap[hash] = { path, lastUsed: now };
    const entries = Object.entries(settings.refHashMap);
    if (entries.length <= HASH_MAP_MAX) return;
    entries.sort((a, b) => (a[1]?.lastUsed || 0) - (b[1]?.lastUsed || 0));
    for (const [h] of entries.slice(0, entries.length - HASH_MAP_MAX)) delete settings.refHashMap[h];
}

export function forgetRefPath(settings, hash) {
    if (settings?.refHashMap && hash) delete settings.refHashMap[hash];
}

// 3. The pictures used for portraits lately (SLAY's `recentRefs`: [{ path, lastUsed }], newest first), so a face
//    can be put into another row without finding its file again.
export const RECENT_MAX = 10;

const recentPath = (r) => (typeof r === 'string' ? r : r?.path) || '';

/** Paths of the recent portrait pictures, newest first, each once. */
export function recentPaths(settings) {
    const seen = new Set();
    return (Array.isArray(settings?.recentRefs) ? settings.recentRefs : []).map(recentPath).filter(p => p && !seen.has(p) && seen.add(p));
}

/** Put a saved picture at the top of the recent ones; the oldest go past ten. Only files count, not inline pictures. */
export function rememberRecent(settings, path, now = Date.now()) {
    if (!settings || typeof path !== 'string' || !path || path.startsWith('data:')) return;
    const rest = (Array.isArray(settings.recentRefs) ? settings.recentRefs : []).filter(r => recentPath(r) && recentPath(r) !== path);
    settings.recentRefs = [{ path, lastUsed: now }, ...rest].slice(0, RECENT_MAX);
}

export function forgetRecent(settings, path) {
    if (Array.isArray(settings?.recentRefs)) settings.recentRefs = settings.recentRefs.filter(r => recentPath(r) !== path);
}
