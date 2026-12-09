// The mini library on screen: a list of short pages, one page at a time, and the «Скачать» rows of the ready blocks.

import * as nl from '../../nai-library.js';
import { h, openWindow } from './dom.js';
import { tr } from '../core/i18n.js';
import { libraryPages, libraryPage, blockFiles } from '../core/library.js';
import { downloadText } from '../st/files.js';
import { toast } from '../st/host.js';

const WINDOW_ID = 'sable_images_library';
const saved = new Set();   // block files saved since the page loaded: their rows say what to do next

/** The numbers the pages quote, read from the code that uses them. */
export const libraryFacts = () => ({
    freeSide: Math.round(Math.sqrt(nl.NAI_FREE_PIXELS)), freeSteps: nl.NAI_FREE_STEPS, maxSteps: nl.NAI_MAX_STEPS, refCost: nl.NAI_REF_COST,
    steps: nl.NAI_PARAM_DEFAULTS.novelaiSteps, cfg: nl.NAI_PARAM_DEFAULTS.novelaiCfgScale, mediumSteps: nl.NAI_MEDIUM_FIXED.steps,
});

/** Save one of the ready block files, read from this extension's own folder. True when it was handed to the browser. */
async function saveBlock(file) {
    try {
        const response = await fetch(new URL(`../../blocks/${file}`, import.meta.url));
        if (!response.ok) throw new Error(String(response.status));
        const text = await response.text();
        JSON.parse(text);
        downloadText(file, text);
        saved.add(file);
        return true;
    } catch (e) {
        toast('error', tr(`Файл блока не открылся: {0}`, e.message), 5000);
        return false;
    }
}

/**
 * The row of one ready block: its file name, what it is, «Скачать»; after a save, what to do with the file.
 * `how` = a handler for «Показать как» (the helper passes one; on the ExtBlocks page the steps are right above).
 */
export function blockRow(block, { how = null, rerender = null } = {}) {
    const done = saved.has(block.file);
    const button = h('button', { type: 'button', class: 'menu_button sbi-btn', dataset: { block: block.id }, onclick: async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        const ok = await saveBlock(block.file);
        btn.disabled = false;
        if (ok) rerender?.();
    } }, done ? tr('Скачать ещё раз') : tr('Скачать'));
    return h('div', { class: 'sbi-blockfile', dataset: { file: block.file } },
        h('div', { class: 'sbi-blockfile-row' }, h('div', { class: 'sbi-blockfile-name' }, h('b', {}, block.file), h('small', {}, block.about)), button),
        done ? h('p', { class: 'sbi-hint sbi-blockfile-next' }, tr('Сохранено. В ExtBlocks нажмите «Import» и выберите этот файл, потом выберите своё подключение в «API Settings» и включите блок.'),
            how ? [' ', h('button', { type: 'button', class: 'sbi-linkbtn', onclick: how }, tr('Показать как'))] : null) : null);
}

const item = (it) => (Array.isArray(it) ? h('li', {}, h('b', {}, it[0]), ' ', it[1]) : h('li', {}, it));

function part(p, go, rerender) {
    if (p.p) return h('p', {}, p.p);
    if (p.ol) return h('ol', {}, p.ol.map(item));
    if (p.ul) return h('ul', {}, p.ul.map(item));
    if (p.note) return h('p', { class: 'sbi-lib-note' }, p.note);
    if (p.term) return h('p', { class: 'sbi-lib-term', dataset: p.anchor ? { anchor: p.anchor } : {} }, h('b', {}, p.term[0]), ' ', p.term[1]);
    if (p.go) {
        const target = libraryPages().find(x => x.id === p.go);
        return target ? h('button', { type: 'button', class: 'menu_button sbi-btn full sbi-wrapbtn sbi-lib-row', dataset: { go: target.id }, onclick: () => go(target.id) },
            h('i', { class: `fa-solid fa-fw ${target.icon}`, 'aria-hidden': 'true' }), h('span', {}, target.title)) : null;
    }
    if (p.files) return blockFiles().map(b => blockRow(b, { rerender }));
    return null;
}

/**
 * Open the library: the list of pages, or one page (`pageId`), with one of its places brought into view and marked
 * (`anchor`, a failure code on the failures page).
 */
export function openLibrary(pageId = '', anchor = '') {
    const page = pageId ? libraryPage(pageId, libraryFacts()) : null;
    const build = (body, api) => {
        if (!page) {
            body.append(h('div', { class: 'sbi-lib-list' }, libraryPages().map(p =>
                h('button', { type: 'button', class: 'menu_button sbi-btn full sbi-wrapbtn sbi-lib-row', dataset: { go: p.id }, onclick: () => openLibrary(p.id) },
                    h('i', { class: `fa-solid fa-fw ${p.icon}`, 'aria-hidden': 'true' }), h('span', {}, p.title)))));
            return;
        }
        body.append(h('div', { class: 'sbi-lib-page', dataset: { page: page.id } }, h('div', { class: 'sbi-lib-title' }, page.title),
            page.parts.map(p => part(p, (id) => openLibrary(id), () => api.rerender()))));
        const mark = anchor ? body.querySelector(`[data-anchor="${anchor}"]`) : null;
        if (mark) { mark.classList.add('on'); mark.scrollIntoView({ block: 'center' }); }
    };
    return openWindow({
        id: WINDOW_ID, title: tr('Библиотека'), build,
        actions: page ? [{ icon: 'fa-arrow-left', label: tr('К списку страниц'), onclick: () => openLibrary() }] : null,
    });
}
