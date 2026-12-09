// Messages: find instructions, show a placeholder, draw, write the result back into the chat.

import { ctx, getSettings, imageFolder, slayIsRunning, toast, log } from '../st/host.js';
import { saveGenerated, fileExists, FETCH_TIMEOUT } from '../st/files.js';
import { parseMessageImageTags, findPictureTag, replaceTagInMessageSource, replacePathInMessage, recordPathChange, addedRoots } from '../core/message.js';
import { decodeAttributeEntities, instructionAttribute, withSrc, currentSrc, isLiveImagePath, keepsOnFailure, legacyToImgTag, legacyMarkerSpan, pictureState, markFailed, clearFailed } from '../core/tags.js';
import { rememberStyle, styleLabelFor } from '../core/captions.js';
import { generateForTag } from './generate.js';
import { h } from '../ui/dom.js';
import { tr } from '../core/i18n.js';

const COOLDOWN_MS = 5000;
const processing = new Set();
const recent = new Map();
// Redrawn pictures of this session, old file → new file: a render from a stale copy is corrected on sight.
const moved = new Map();

const messageElement = (messageId) => document.querySelector(`#chat .mes[mesid="${messageId}"]`);
const instructionOf = (el) => decodeAttributeEntities(el.getAttribute('data-iig-instruction') || '');

function loadingPlaceholder() {
    const label = h('span', { class: 'sbi-ph-label' }, tr('Рисую…'));
    const timer = h('span', { class: 'sbi-ph-timer' });
    const el = h('div', { class: 'sbi sbi-ph', role: 'status' }, h('span', { class: 'sbi-spin', 'aria-hidden': 'true' }), label, timer);
    const start = Date.now(), limit = Math.floor(FETCH_TIMEOUT / 1000);
    const tick = () => {
        if (!el.isConnected && Date.now() - start > 2000) { clearInterval(el._timer); return; }
        const s = Math.floor((Date.now() - start) / 1000);
        timer.textContent = s >= limit ? tr('(слишком долго)') : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    el._timer = setInterval(tick, 1000);
    tick();
    el.setLabel = (t) => { label.textContent = t; };
    el.stop = () => clearInterval(el._timer);
    return el;
}

/** The card in place of a picture that did not come out. «Ещё раз» is the picture's own redraw button. */
function errorPlaceholder(text, instruction) {
    const el = h('div', { class: 'sbi sbi-ph sbi-ph-error', role: 'alert' },
        h('span', { class: 'sbi-ph-label', title: text }, String(text).slice(0, 180)),
        h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: (e) => { e.preventDefault(); e.stopPropagation(); redrawPicture(el); } }, tr('Ещё раз')));
    if (instruction) el.setAttribute('data-iig-instruction', instruction);
    return el;
}

function imageElement(path, markup, prompt) {
    const img = h('img', { class: 'sbi-image', src: path, alt: prompt || '', title: prompt || '' });
    const attr = decodeAttributeEntities(instructionAttribute(markup));
    if (attr) img.setAttribute('data-iig-instruction', attr);
    return img;
}

/** The element in the rendered message that stands for this instruction. strict = no guessing among unfinished pictures. */
function findTarget(root, tag, strict = false) {
    const candidates = [...root.querySelectorAll('img[data-iig-instruction], video[data-iig-instruction], .sbi-ph-error[data-iig-instruction]')];
    if (tag.existingSrc) {
        const bySrc = candidates.find(el => (el.getAttribute('src') || '') === tag.existingSrc);
        if (bySrc) return bySrc;
    }
    const whole = tag.isNewFormat ? decodeAttributeEntities(instructionAttribute(tag.fullMatch)) : JSON.stringify(tag.instruction || '');
    const byText = candidates.find(el => instructionOf(el) === whole);
    if (byText) return byText;
    const key = String(tag.prompt || '').substring(0, 30);
    if (key) {
        const byPrompt = candidates.find(el => instructionOf(el).includes(key));
        if (byPrompt) return byPrompt;
    }
    if (strict) return null;
    // A legacy marker has no element of its own: it must not take another picture's unfinished one.
    if (!tag.isNewFormat) return [...root.querySelectorAll('img')].find(el => (el.getAttribute('src') || '').includes('[IMG:GEN:')) || null;
    const pending = candidates.find(el => { const s = el.getAttribute('src') || ''; return s.includes('[IMG:') || s === '' || s === '#'; });
    if (pending) return pending;
    return [...root.querySelectorAll('img')].find(el => (el.getAttribute('src') || '').includes('[IMG:GEN')) || null;
}

/** The place of a legacy [IMG:GEN:{…}] marker in the rendered text (it is plain text, with no element of its own). */
function legacyMarkerRange(textEl) {
    const nodes = [];
    const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const span = legacyMarkerSpan(nodes.map(n => n.data));
    if (!span) return null;
    const range = document.createRange();
    range.setStart(nodes[span.startNode], span.startOffset);
    range.setEnd(nodes[span.endNode], span.endOffset);
    return range;
}

/** Put the «drawing» slot where the picture is or will be. A working picture taken out is kept on the slot in case the redraw fails. */
function putSlot(mesEl, textEl, tag, clicked) {
    const slot = loadingPlaceholder();
    const target = (clicked?.isConnected ? clicked : null) || findTarget(textEl, tag) || findTarget(mesEl, tag);
    if (target) {
        const wrap = target.closest('.sbi-imgwrap');
        if (wrap?.nextElementSibling?.classList.contains('sbi-stylecap')) wrap.nextElementSibling.remove();
        const working = keepsOnFailure(target.getAttribute('src')) && (target.tagName === 'IMG' ? target.naturalWidth > 0 : target.tagName === 'VIDEO');
        if (working) slot._old = wrap || target;
        (wrap || target).replaceWith(slot);
        return slot;
    }
    const range = tag.isNewFormat ? null : legacyMarkerRange(textEl);
    if (range) { range.deleteContents(); range.insertNode(slot); } else textEl.appendChild(slot);
    return slot;
}

/**
 * Where the result goes: the slot, or, when the tavern rendered the message again meanwhile, the picture's new
 * element. null when the message or its swipe is no longer the one on screen.
 */
function liveSpot({ message, messageId, swipeId }, tag, slot) {
    if (slot.isConnected) return slot;
    if (ctx().chat?.[messageId] !== message || message.swipe_id !== swipeId) return null;
    const mesEl = messageElement(messageId);
    const textEl = mesEl?.querySelector('.mes_text');
    const target = textEl ? (findTarget(textEl, tag, true) || findTarget(mesEl, tag, true)) : null;
    if (!target) return null;
    const wrap = target.closest('.sbi-imgwrap');
    if (wrap?.nextElementSibling?.classList.contains('sbi-stylecap')) wrap.nextElementSibling.remove();
    return wrap || target;
}

async function drawTag(job, tag, slot, index) {
    const { message, swipeId, total } = job;
    // A legacy [IMG:GEN:{…}] marker is stored from here on as an ordinary picture tag that keeps its instruction.
    const markup = clearFailed(tag.isNewFormat ? tag.fullMatch : legacyToImgTag(tag));
    const oldPath = currentSrc(markup);
    try {
        const { dataUrl, styleLabel } = await generateForTag(tag, { onStatus: (t) => slot.setLabel(t) });
        slot.setLabel(tr('Сохраняю…'));
        const path = await saveGenerated(dataUrl, imageFolder());
        try {
            const c = ctx();
            if (rememberStyle(c.chatMetadata, path, styleLabel)) (c.saveMetadataDebounced || c.saveMetadata)?.();
        } catch (e) { log('WARN', `style name not remembered: ${e.message}`); }
        slot.stop();
        replaceTagInMessageSource(message, tag, withSrc(markup, path), { swipeId });
        if (isLiveImagePath(oldPath)) {
            recordPathChange(moved, oldPath, path);
            replacePathInMessage(message, oldPath, path, { swipeId });
        }
        liveSpot(job, tag, slot)?.replaceWith(imageElement(path, markup, tag.prompt));
        if (total > 1) toast('success', tr(`Картинка {0} из {1} готова`, index + 1, total), 2000);
        return true;
    } catch (error) {
        log('ERROR', `picture ${index + 1} failed: ${error.message}`);
        slot.stop();
        if (slot._old) {
            // A redraw that failed keeps the picture that was there; the toast below says why.
            if (slot.isConnected) { const parent = slot.parentElement; slot.replaceWith(slot._old); addPictureButtons(parent); }
        } else {
            // Never trade a saved path for an error marker: a tag that already points at a file keeps it.
            if (!isLiveImagePath(oldPath)) {
                replaceTagInMessageSource(message, tag, markFailed(markup), { swipeId });
            }
            liveSpot(job, tag, slot)?.replaceWith(errorPlaceholder(tr(`Не получилось: {0}`, error.message), decodeAttributeEntities(instructionAttribute(markup))));
        }
        toast('error', error.message, 6000);
        return false;
    }
}

/**
 * Draw every pending picture of a message. force = redraw the finished ones too.
 * only = one picture: { el, src, instruction, nth } of the element that was clicked.
 */
export async function processMessage(messageId, { force = false, only = null } = {}) {
    const settings = getSettings();
    if (!settings.enabled || slayIsRunning()) return;
    // One picture's own button may run next to another picture's; the whole message waits for both.
    const lock = only ? `${messageId}:${only.src || ''}:${only.instruction || ''}:${only.nth || 0}` : messageId;
    if (processing.has(lock) || processing.has(messageId)) return;
    if (!only && [...processing].some(k => String(k).startsWith(`${messageId}:`))) return;
    if (!force && recent.has(messageId) && Date.now() - recent.get(messageId) < COOLDOWN_MS) return;
    const c = ctx();
    const message = c.chat?.[messageId];
    if (!message || message.is_user) return;
    const swipeId = message.swipe_id;

    // Taken before the first wait, so a second caller for the same picture finds it; released on every way out.
    processing.add(lock);
    let started = false;
    try {
        const tags = only ? await findPictureTag(message, only)
            : await parseMessageImageTags(message, { externalBlocks: settings.externalBlocks === true, forceAll: force, fileExists: force ? null : fileExists });
        if (!tags.length) { if (only) toast('info', tr('У этой картинки нет инструкции')); return; }
        const mesEl = (only?.el?.isConnected ? only.el.closest('.mes') : null) || messageElement(messageId);
        const textEl = mesEl?.querySelector('.mes_text');
        if (!textEl) return;

        started = true;
        log('INFO', `message ${messageId}: ${tags.length} picture(s)`);
        const job = { message, messageId, swipeId, total: tags.length };
        await Promise.all(tags.map((tag, index) => drawTag(job, tag, putSlot(mesEl, textEl, tag, only?.el), index)));
    } finally {
        if (started) {
            recent.set(messageId, Date.now());
            try { await c.saveChat(); } catch (e) { log('WARN', `chat not saved: ${e.message}`); }
        }
        processing.delete(lock);
    }
}

/** A picture's own button, on the picture or on its error card: the same checks as the message's button. */
function redrawPicture(el) {
    if (!getSettings().enabled) { toast('info', tr('Картинки выключены в настройках')); return; }
    if (slayIsRunning()) { toast('info', tr('Сейчас рисует SLAY Images: выключите одно из двух расширений')); return; }
    const mesEl = el.closest('.mes');
    const messageId = Number(mesEl?.getAttribute('mesid') ?? NaN);
    if (!Number.isInteger(messageId)) return;
    const instruction = instructionOf(el);
    // Which of the message's pictures with this very instruction was clicked.
    const twins = [...mesEl.querySelectorAll('[data-iig-instruction]')].filter(x => instructionOf(x) === instruction);
    processMessage(messageId, { force: true, only: { el, src: el.getAttribute('src') || '', instruction, nth: Math.max(0, twins.indexOf(el)) } })
        .catch(e => log('ERROR', `message ${messageId}: ${e.message}`));
}

/**
 * The style name under a picture, as a sibling right after its wrap (the wrap itself stays picture-sized).
 * Safe to call again: it only touches the page when the text has to change.
 */
function syncStyleCaption(wrap, img) {
    const next = wrap.nextElementSibling;
    let cap = next?.classList?.contains('sbi-stylecap') ? next : null;
    let label = '';
    try { label = styleLabelFor(ctx().chatMetadata, img.getAttribute('src')); } catch { /* no chat open */ }
    if (!label) { cap?.remove(); return; }
    const text = `🎨 ${label}`;
    if (!cap) { cap = h('span', { class: 'sbi-stylecap' }); wrap.after(cap); }
    if (cap.textContent !== text) cap.textContent = text;
}

const messageIdOf = (el) => Number(el.closest('.mes')?.getAttribute('mesid') ?? NaN);

/** A render from a stale copy brought back the file a redraw replaced: show the new one and correct the copies. */
function healPath(img) {
    const now = moved.get(img.getAttribute('src') || '');
    if (!now) return;
    const old = img.getAttribute('src');
    img.setAttribute('src', now);
    try { replacePathInMessage(ctx().chat?.[messageIdOf(img)], old, now); } catch { /* no chat open */ }
}

/**
 * A redraw button on every picture under root, finished or broken, and its style name below. Safe to call again and again.
 * A picture stored as failed becomes the error card with «Ещё раз»; with recover (a freshly loaded chat) so does a
 * picture whose drawing was cut off by a reload.
 */
export function addPictureButtons(root = document.getElementById('chat'), { recover = false } = {}) {
    if (!root) return;
    const imgs = [...root.querySelectorAll('img[data-iig-instruction]')];
    if (root.matches?.('img[data-iig-instruction]')) imgs.push(root);
    let ours = null;
    for (const img of imgs) {
        if (img.closest('.sbi-ph')) continue;
        healPath(img);
        const state = pictureState(img.getAttribute('src'), img.hasAttribute('data-iig-error'));
        if (state === 'error' || (state === 'pending' && recover)) {
            ours ??= getSettings().enabled && !slayIsRunning();
            const id = messageIdOf(img);
            const busy = [...processing].some(k => k === id || String(k).startsWith(`${id}:`));
            if (ours && !busy) {
                const wrap = img.closest('.sbi-imgwrap');
                if (wrap?.nextElementSibling?.classList.contains('sbi-stylecap')) wrap.nextElementSibling.remove();
                (wrap || img).replaceWith(errorPlaceholder(state === 'error' ? tr('Картинка не нарисована') : tr('Рисование прервалось'), img.getAttribute('data-iig-instruction') || ''));
                continue;
            }
        }
        if (img.parentElement?.classList.contains('sbi-imgwrap')) { syncStyleCaption(img.parentElement, img); continue; }
        // A picture that never arrived or whose file is gone gets the button too: that is where it is needed most.
        const wrap = h('span', { class: 'sbi-imgwrap' });
        img.before(wrap);
        wrap.append(img, h('button', {
            type: 'button', class: 'sbi-redo', title: tr('Перерисовать эту картинку'), 'aria-label': tr('Перерисовать эту картинку'),
            onclick: (e) => { e.preventDefault(); e.stopPropagation(); redrawPicture(img); },
        }, h('i', { class: 'fa-solid fa-rotate', 'aria-hidden': 'true' })));
        syncStyleCaption(wrap, img);
    }
}

let watching = false;
/**
 * Pictures appear whenever the tavern or a block extension redraws a message: keep their buttons in place.
 * Called on start and after every chat change: that is the one pass over the whole chat. After it only what the
 * page adds is looked at, and the extension's own buttons, captions and placeholders are skipped.
 */
export function watchChatPictures() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    addPictureButtons(chat, { recover: true });
    if (watching) return;
    watching = true;
    const roots = new Set();
    let timer = null;
    const flush = () => {
        const batch = [...roots];
        roots.clear();
        for (const node of batch) if (node.isConnected) addPictureButtons(node);
    };
    new MutationObserver((records) => {
        for (const node of addedRoots(records)) roots.add(node);
        if (!roots.size) return;
        clearTimeout(timer);
        timer = setTimeout(flush, 150);
    }).observe(chat, { childList: true, subtree: true });
}

/** «Redraw the pictures» button in a message's own row of buttons. */
export function addRedrawButton(mesEl, messageId) {
    const bar = mesEl?.querySelector('.extraMesButtons');
    if (!bar || bar.querySelector('.sbi-redraw')) return;
    const message = ctx().chat?.[messageId];
    if (!message || message.is_user) return;
    const text = `${message.mes || ''}${message.extra?.extblocks || ''}`;
    if (!text.includes('data-iig-instruction') && !text.includes('[IMG:')) return;
    bar.appendChild(h('div', {
        class: 'mes_button sbi-redraw fa-solid fa-images interactable', title: tr('Перерисовать картинки'), tabIndex: 0, role: 'button',
        onclick: async () => {
            if (!getSettings().enabled) { toast('info', tr('Картинки выключены в настройках')); return; }
            if (slayIsRunning()) { toast('info', tr('Сейчас рисует SLAY Images: выключите одно из двух расширений')); return; }
            await processMessage(messageId, { force: true });
        },
    }));
}

export function addRedrawButtons() {
    for (const mesEl of document.querySelectorAll('#chat .mes')) {
        const id = Number(mesEl.getAttribute('mesid'));
        if (Number.isInteger(id)) addRedrawButton(mesEl, id);
    }
}

let depth = 0;
export async function onMessageRendered(messageId) {
    if (depth >= 2) return;
    depth++;
    try {
        const mesEl = document.querySelector(`#chat .mes[mesid="${messageId}"]`);
        if (!mesEl) return;
        addRedrawButton(mesEl, messageId);
        await processMessage(messageId);
    } finally { depth--; }
}
