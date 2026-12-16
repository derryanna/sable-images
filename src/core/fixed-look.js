// A fixed look: words about a person's appearance typed once into their row in portraits (`ref.look`) and put
// into every picture the person is named in, letter for letter. Pure.
// The text does not depend on the row's picture or its «send» switch: those are about the portrait file.

import { nameIsInPrompt, namesToFind, firstName, hasUsableName } from './names.js';

export const LOOK_MAX = 600;
export const LOOK_MACRO = 'sable_fixed_looks';

/** The text of a look as one line: no line breaks, single spaces, no empty piece between commas. */
export function cleanLook(raw) {
    return String(raw || '').split(',').map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ').slice(0, LOOK_MAX).replace(/[\s,]+$/, '');
}

export const hasCyrillic = (text) => /[Ѐ-ӿ]/.test(String(text || ''));

/**
 * Every row of the open character that has a look: [{ slot, name, find, look }].
 * `name` = the first name of the row (the card's or the persona's while the field is empty), `find` = the name
 * field the person is looked for by (see namesToFind).
 */
export function lookRows({ refs, charName = '', userName = '' } = {}) {
    const out = [];
    const add = (slot, ref, fallback = '') => {
        const look = cleanLook(ref?.look);
        const find = namesToFind(ref?.name, fallback);
        // A row that can never be found in a picture (no name, or only the tavern's placeholder «User») is left out:
        // otherwise a block would be told to skip a face that nothing then adds.
        if (!look || !hasUsableName(find)) return;
        out.push({ slot, name: firstName(String(ref?.name || '').trim() || fallback), find, look });
    };
    add('char', refs?.charRef, charName);
    add('user', refs?.userRef, userName);
    for (const npc of refs?.npcReferences || []) if (npc) add('npc', npc);
    return out;
}

/** The rows with a look whose person is named in the text of a picture (`lower` = that text, lower case). */
export function looksNamed({ refs, lower, charName = '', userName = '' } = {}) {
    return lookRows({ refs, charName, userName }).filter(r => nameIsInPrompt(r.find, lower));
}

/** The line put in front of a picture prompt on the services that draw from prose. '' when nobody has a look. */
export function lookPromptPrefix(rows = []) {
    return (rows || []).filter(r => r?.name && r?.look).map(r => `[Fixed appearance of ${r.name}, keep exactly: ${r.look}]`).join(' ');
}

// The word a NovelAI character part opens with; the look goes right after it.
const SUBJECT = /^(?:\d?\+?(?:girl|boy|other|woman|man|female|male)s?)$/i;

function withLook(text, look) {
    const cur = String(text || '').trim();
    if (cur.toLowerCase().includes(look.toLowerCase())) return cur;
    const cut = cur.indexOf(',');
    const head = cut < 0 ? cur : cur.slice(0, cut);
    if (SUBJECT.test(head.trim())) return [head.trim(), look, cut < 0 ? '' : cur.slice(cut + 1).trim()].filter(Boolean).join(', ');
    return [look, cur].filter(Boolean).join(', ');
}

/**
 * NovelAI: each look goes into that person's own character part, so one person's hair does not land on another.
 * `instr` = a parsed instruction, `rows` = looksNamed(). A person is found by a part's name, or by its prompt when
 * the block gave no name. A picture without character parts takes the looks into its base prompt; a person with no
 * part of their own among others gets nothing. Russian letters are dropped (NovelAI drops them anyway).
 * Returns a copy; a look already there is not written twice.
 */
export function fixCharacters(instr, rows = []) {
    const list = (rows || []).map(r => ({ find: r?.find, look: cleanLook(String(r?.look || '').replace(/[Ѐ-ӿ]+/g, '')) })).filter(r => r.find && r.look);
    if (!instr || !list.length) return instr;
    const characters = (instr.characters || []).map(c => ({ ...c }));
    let base = instr.base;
    for (const r of list) {
        if (!characters.length) {
            const cur = String(base || '').trim();
            if (!cur.toLowerCase().includes(r.look.toLowerCase())) base = [cur.replace(/,+$/, ''), r.look].filter(Boolean).join(', ');
            continue;
        }
        const own = characters.find(c => c.name && nameIsInPrompt(r.find, String(c.name).toLowerCase()))
            || characters.find(c => !c.name && nameIsInPrompt(r.find, String(c.prompt || '').toLowerCase()));
        if (own) own.prompt = withLook(own.prompt, r.look);
    }
    return { ...instr, base, characters };
}

/**
 * The note for the chat model: these people's looks are kept elsewhere, so it must not describe them again in its
 * picture prompts. '' when nobody has a look. My own row is named by the tavern's {{user}}.
 */
export function lookInjection(rows = []) {
    const names = [...new Set((rows || []).map(r => (r?.slot === 'user' ? '{{user}}' : r?.name)).filter(Boolean))];
    if (!names.length) return '';
    return `[APPEARANCE LOCK: the look of ${names.join(', ')} is fixed and is added to every picture automatically. In image prompts do not describe the face, hair, eyes, skin, age or build of ${names.length > 1 ? 'these people' : 'this person'}: write only the name, the current clothing, the pose and the expression.]`;
}

/** What the {{sable_fixed_looks}} macro gives a block: who has a fixed look. Never empty: a block's context item must hold text. */
export function looksForBlock(rows = []) {
    const names = [...new Set((rows || []).map(r => r?.name).filter(Boolean))];
    return names.length ? `People with a fixed look: ${names.join(', ')}.` : 'Nobody has a fixed look.';
}
