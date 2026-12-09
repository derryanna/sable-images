// Menu languages. Russian is the text in the code itself; English is looked up by the Russian line.
// The language is read once, when the page loads: changing it asks for a reload.

import { EN } from './en.js';

export const LANGUAGES = Object.freeze(['auto', 'ru', 'en']);
export const LANGUAGE_KEY = 'sable_images_lang';

/**
 * 'ru' or 'en' for a stored choice. «auto» follows the tavern: its own language setting,
 * then the browser's. Outside a page (tests) the answer is Russian, the language of the code.
 */
export function resolveLanguage(choice, win = globalThis) {
    if (choice === 'ru' || choice === 'en') return choice;
    if (!win || typeof win.document === 'undefined') return 'ru';
    let tavern = '';
    try { tavern = win.localStorage?.getItem('language') || ''; } catch { /* storage is closed: use the browser's language */ }
    const code = String(tavern || win.navigator?.language || 'ru').toLowerCase();
    return code.startsWith('ru') ? 'ru' : 'en';
}

export function storedLanguage(win = globalThis) {
    try {
        const v = win?.localStorage?.getItem(LANGUAGE_KEY);
        return LANGUAGES.includes(v) ? v : 'auto';
    } catch { return 'auto'; }
}

export function storeLanguage(choice, win = globalThis) {
    try { win?.localStorage?.setItem(LANGUAGE_KEY, LANGUAGES.includes(choice) ? choice : 'auto'); } catch { /* nowhere to keep it */ }
}

let language = resolveLanguage(storedLanguage());

export const getLanguage = () => language;
/** For tests and the look page. The real menu reloads the page instead. */
export function setLanguage(lang) { language = lang === 'en' ? 'en' : 'ru'; }

const fill = (text, args) => (args.length ? text.replace(/\{(\d+)\}/g, (whole, i) => (i < args.length ? String(args[i]) : whole)) : text);

/**
 * A line that comes from outside (the styles gallery writes its kinds in Russian): the English one when the
 * table has it, the line itself otherwise.
 */
export function trData(text) {
    return language === 'en' && Object.hasOwn(EN, text) ? EN[text] : text;
}

/** Translate a Russian line; `{0}`, `{1}` are filled from the other arguments. */
export function tr(text, ...args) {
    const line = language === 'en' && Object.hasOwn(EN, text) ? EN[text] : text;
    return fill(line, args);
}

/** A menu line in both languages, whichever of the two it is given in: stored names are compared against both. */
export function bothForms(line) {
    if (Object.hasOwn(EN, line)) return [line, EN[line]];
    const ru = Object.keys(EN).find(k => EN[k] === line);
    return ru ? [ru, line] : [line];
}
