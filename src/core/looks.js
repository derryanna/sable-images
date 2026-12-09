// Saved looks: a person (their names) with several pictures, kept for all chats. Pure.
// The shape is SLAY's, so the looks saved there show up by themselves:
//   savedChars: [{ id, names, looks: [{ id, label, path, addedAt }] }]
// A person owns the names; a look owns a picture and a short label that only the owner sees (it is never sent to a model).
// No picture file is ever deleted from here: a slot or another look may show the same file.

const uid = (p, now) => `${p}_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Names of a person as written, split by commas (also ; | / and a new line), each once. */
export function nameList(raw) {
    const seen = new Set();
    return String(raw || '').split(/[,;|/\n]+/).map(t => t.replace(/\s+/g, ' ').trim())
        .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

const lowerNames = (raw) => nameList(raw).map(n => n.toLowerCase());

/** Both name lists as one, the first one's order kept. */
export function unionNames(a, b) {
    return nameList(`${a || ''}, ${b || ''}`).join(', ');
}

function list(settings) {
    if (!Array.isArray(settings.savedChars)) settings.savedChars = [];
    liftFlatPortraits(settings);
    return settings.savedChars;
}

/**
 * SLAY's older flat list (`savedPortraits`: [{ name, note, path, addedAt }]) → people with looks, once.
 * Entries are grouped by any shared name; the old list is kept as `savedPortraitsBackup`.
 */
export function liftFlatPortraits(settings, now = Date.now()) {
    const old = settings?.savedPortraits;
    if (!Array.isArray(old)) return false;
    if (!Array.isArray(settings.savedChars)) settings.savedChars = [];
    if (old.length) settings.savedPortraitsBackup = JSON.parse(JSON.stringify(old));
    delete settings.savedPortraits;
    for (const p of old) {
        if (!p || typeof p.path !== 'string' || !p.path) continue;
        saveLook(settings, { names: p.name || '', path: p.path, label: p.note || '' }, p.addedAt || now);
    }
    return old.length > 0;
}

const validLook = (l) => l && typeof l.path === 'string' && l.path;

/** People who have at least one look, in stored order. */
export function savedPeople(settings) {
    return list(settings).filter(c => c && Array.isArray(c.looks) && c.looks.some(validLook));
}

export const looksOf = (person) => (person?.looks || []).filter(validLook);

/** The saved person who answers to any of these names (letter case ignored), or null. */
export function findPersonByNames(settings, names) {
    const want = new Set(lowerNames(names));
    if (!want.size) return null;
    return list(settings).find(c => c && lowerNames(c.names).some(n => want.has(n))) || null;
}

/**
 * Keep a picture as a look. The person is found by any shared name (their names are joined), else created.
 * The same picture saved again for the same person only gets the new label.
 * Returns { person, look, added } or null without a picture file.
 */
export function saveLook(settings, { names = '', path = '', label = '' }, now = Date.now()) {
    if (typeof path !== 'string' || !path || path.startsWith('data:')) return null;
    const all = list(settings);
    let person = findPersonByNames(settings, names);
    if (!person) { person = { id: uid('sc', now), names: nameList(names).join(', '), looks: [] }; all.unshift(person); }
    else person.names = unionNames(person.names, names);
    if (!Array.isArray(person.looks)) person.looks = [];
    const text = String(label || '').trim().slice(0, 60);
    let look = person.looks.find(l => l?.path === path);
    if (look) { if (text) look.label = text; return { person, look, added: false }; }
    look = { id: uid('sl', now), label: text, path, addedAt: now };
    person.looks.push(look);
    return { person, look, added: true };
}

/**
 * Put a look into a portrait row: the picture, and the person's names when they have any.
 * Returns what the row held before, for `undoLook`.
 */
export function applyLook(ref, person, look) {
    const before = { name: ref.name || '', imagePath: ref.imagePath || '', imageBase64: ref.imageBase64 || '', imageData: ref.imageData };
    ref.imagePath = look.path;
    ref.imageBase64 = '';
    delete ref.imageData;
    delete ref.fresh;
    if (nameList(person?.names).length) ref.name = person.names;
    return before;
}

export function undoLook(ref, before) {
    if (!ref || !before) return;
    ref.name = before.name;
    ref.imagePath = before.imagePath;
    ref.imageBase64 = before.imageBase64;
    if (before.imageData === undefined) delete ref.imageData; else ref.imageData = before.imageData;
}

const personById = (settings, id) => list(settings).find(c => c?.id === id) || null;

export function labelLook(settings, personId, lookId, label) {
    const look = personById(settings, personId)?.looks?.find(l => l?.id === lookId);
    if (!look) return false;
    look.label = String(label || '').trim().slice(0, 60);
    return true;
}

/** A look got another picture (a cut piece): the old file stays where it is. */
export function repathLook(settings, personId, lookId, path) {
    const look = personById(settings, personId)?.looks?.find(l => l?.id === lookId);
    if (!look || !path) return false;
    look.path = path;
    return true;
}

/** Remove one look; a person left without looks goes too. The picture file is not touched. */
export function deleteLook(settings, personId, lookId) {
    const person = personById(settings, personId);
    if (!person || !Array.isArray(person.looks)) return false;
    const n = person.looks.length;
    person.looks = person.looks.filter(l => l?.id !== lookId);
    if (!person.looks.some(validLook)) settings.savedChars = list(settings).filter(c => c !== person);
    return person.looks.length !== n;
}

export function deletePerson(settings, personId) {
    const n = list(settings).length;
    settings.savedChars = settings.savedChars.filter(c => c?.id !== personId);
    return settings.savedChars.length !== n;
}

export function renamePerson(settings, personId, names) {
    const person = personById(settings, personId);
    if (!person) return false;
    person.names = nameList(names).join(', ');
    return true;
}

/** Fold one person into another: looks move over (a picture both have is kept once), names are joined. */
export function mergePeople(settings, fromId, intoId) {
    const from = personById(settings, fromId), into = personById(settings, intoId);
    if (!from || !into || from === into) return false;
    if (!Array.isArray(into.looks)) into.looks = [];
    for (const l of looksOf(from)) if (!into.looks.some(x => x?.path === l.path)) into.looks.push(l);
    into.names = unionNames(into.names, from.names);
    settings.savedChars = settings.savedChars.filter(c => c !== from);
    return true;
}

/** Is this picture file still shown somewhere: in any portrait row of any character, or in any look. */
export function pictureInUse(settings, path) {
    if (!path) return false;
    const rows = (r) => [r?.charRef, r?.userRef, ...(Array.isArray(r?.npcReferences) ? r.npcReferences : [])];
    const all = [...rows(settings), ...Object.values(settings?.perCharacterRefs || {}).flatMap(rows)];
    if (all.some(r => r?.imagePath === path)) return true;
    return (Array.isArray(settings?.savedChars) ? settings.savedChars : []).some(c => (c?.looks || []).some(l => l?.path === path));
}
