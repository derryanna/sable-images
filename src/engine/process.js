// Messages: find instructions, show a placeholder, draw, write the result back into the chat.

import { ctx, getSettings, save, imageFolder, slayIsRunning, toast, log } from '../st/host.js';
import { saveGenerated, fileExists, FETCH_TIMEOUT } from '../st/files.js';
import { parseMessageImageTags, findPictureTag, collectPictureTags, replaceTagInMessageSource, replacePathInMessage, recordPathChange, addedRoots } from '../core/message.js';
import { decodeAttributeEntities, instructionAttribute, withSrc, currentSrc, isLiveImagePath, keepsOnFailure, legacyToImgTag, legacyMarkerSpan, pictureState, markFailed, clearFailed } from '../core/tags.js';
import { rememberStyle, rememberNegative, rememberCfg, pictureCaption, rememberPortraits, portraitsFor } from '../core/captions.js';
import { failure, failureCode, failureAdvice, knownFailureCode } from '../core/failures.js';
import { generateForTag, sceneNow, drawSettings } from './generate.js';
import { h } from '../ui/dom.js';
import { cat } from '../ui/cat.js';
import { tr } from '../core/i18n.js';
import { failurePage } from '../core/library.js';
import { openLibrary } from '../ui/library-window.js';

const COOLDOWN_MS = 5000;
const processing = new Set();
const recent = new Map();
// Redrawn pictures of this session, old file → new file: a render from a stale copy is corrected on sight.
const moved = new Map();

const messageElement = (messageId) => document.querySelector(`#chat .mes[mesid="${messageId}"]`);
const instructionOf = (el) => decodeAttributeEntities(el.getAttribute('data-iig-instruction') || '');

/** «Drawing» with a timer: a card of its own, or (over = true) a strip over the picture that is being redrawn. */
function loadingPlaceholder(over = false) {
    const label = h('span', { class: 'sbi-ph-label' }, tr('Рисую…'));
    const timer = h('span', { class: 'sbi-ph-timer' });
    // «Стоп»: the draw gives this picture up at once (drawTag sets el.cancel while a stop is still possible).
    const stopButton = h('button', { type: 'button', class: 'menu_button sbi-btn sbi-ph-stop', title: tr('Остановить эту картинку'), 'aria-label': tr('Остановить эту картинку'),
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); el.cancel?.(); } }, tr('Стоп'));
    const el = h('div', { class: over ? 'sbi sbi-busy' : 'sbi sbi-ph', role: 'status' }, h('span', { class: 'sbi-spin', 'aria-hidden': 'true' }), label, timer, stopButton);
    const limit = Math.floor(FETCH_TIMEOUT / 1000);
    let start = Date.now(), waiting = false;
    const tick = () => {
        if (!el.isConnected && Date.now() - start > 2000) { clearInterval(el._timer); return; }
        if (waiting) { timer.textContent = ''; return; }
        const s = Math.floor((Date.now() - start) / 1000);
        timer.textContent = s >= limit ? tr('(слишком долго)') : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    el._timer = setInterval(tick, 1000);
    tick();
    el.setLabel = (t) => { label.textContent = t; };
    // A picture that waits for its turn shows no seconds; they count from the moment its own draw begins.
    el.setWaiting = (v) => { waiting = v; start = Date.now(); tick(); };
    el.stop = () => clearInterval(el._timer);
    el.noCancel = () => { el.cancel = null; stopButton.remove(); };
    return el;
}

const againButton = (target) => h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: (e) => { e.preventDefault(); e.stopPropagation(); redrawPicture(target()); } }, tr('Ещё раз'));

/** «Почему?»: the library page for this failure, opened at its own place. */
const whyButton = (code) => h('button', { type: 'button', class: 'sbi-linkbtn sbi-why', onclick: (e) => { e.preventDefault(); e.stopPropagation(); const to = failurePage(code); openLibrary(to.page, to.anchor); } }, tr('Почему?'));

/**
 * The card in place of a picture that did not come out: what to do next in words that wrap on a phone, the service's
 * own reason under it when there is one (this session only), and «Ещё раз», the picture's own redraw button.
 */
function errorPlaceholder(advice, detail, instruction, code = '') {
    const el = h('div', { class: 'sbi sbi-ph sbi-ph-error', role: 'alert' }, cat('oops'),
        h('div', { class: 'sbi-ph-text' }, h('div', { class: 'sbi-ph-label' }, advice, ' ', whyButton(code)), detail ? h('div', { class: 'sbi-ph-detail' }, String(detail).slice(0, 180)) : null),
        againButton(() => el));
    if (instruction) el.setAttribute('data-iig-instruction', instruction);
    return el;
}

/** A redraw failed and the old picture stayed: a line under it says why, with «Ещё раз». Gone on the next try. */
function failNote(wrap, advice, code = '') {
    clearNote(wrap);
    const cap = captionsOf(wrap).pop() || null;
    const note = h('div', { class: 'sbi sbi-ph sbi-ph-error sbi-note', role: 'alert' }, cat('oops'),
        h('div', { class: 'sbi-ph-text' }, h('div', { class: 'sbi-ph-label' }, advice, ' ', whyButton(code))),
        againButton(() => wrap.querySelector('[data-iig-instruction]')),
        h('button', { type: 'button', class: 'menu_button sbi-btn icon', 'aria-label': tr('Закрыть'), title: tr('Закрыть'), onclick: (e) => { e.preventDefault(); e.stopPropagation(); note.remove(); } }, '✕'));
    (cap || wrap).after(note);
}

/** What hangs right under a picture, in order: the style name, then the «which portraits went» fold. */
function captionsOf(wrap) {
    const out = [];
    let next = wrap?.nextElementSibling;
    for (const cls of ['sbi-stylecap', 'sbi-usedcap']) if (next?.classList.contains(cls)) { out.push(next); next = next.nextElementSibling; }
    return out;
}

function clearNote(wrap) {
    const last = captionsOf(wrap).pop() || wrap;
    const next = last?.nextElementSibling;
    if (next?.classList.contains('sbi-note')) next.remove();
}

/** The picture's place without what hangs under it (style name, portraits fold, failure line): the thing a new picture replaces. */
function bareSpot(el) {
    clearNote(el);
    for (const cap of captionsOf(el)) cap.remove();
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

/**
 * Put the «drawing» sign where the picture is or will be. A working picture stays in its place with the sign over
 * it, so the chat does not jump and the old picture is still there when the redraw fails.
 */
function putSlot(mesEl, textEl, tag, clicked) {
    const target = (clicked?.isConnected ? clicked : null) || findTarget(textEl, tag) || findTarget(mesEl, tag);
    if (target) {
        const working = keepsOnFailure(target.getAttribute('src')) && (target.tagName === 'IMG' ? target.naturalWidth > 0 : target.tagName === 'VIDEO');
        if (working && target.tagName === 'IMG') {
            if (!target.closest('.sbi-imgwrap')) addPictureButtons(target);
            const wrap = target.closest('.sbi-imgwrap');
            if (wrap) {
                clearNote(wrap);
                wrap.querySelector(':scope > .sbi-busy')?.remove();
                const slot = loadingPlaceholder(true);
                slot._host = wrap;
                wrap.classList.add('sbi-drawing');
                wrap.append(slot);
                return slot;
            }
        }
        const slot = loadingPlaceholder();
        const place = bareSpot(target.closest('.sbi-imgwrap') || target);
        if (working) slot._old = place;
        place.replaceWith(slot);
        return slot;
    }
    const slot = loadingPlaceholder();
    const range = tag.isNewFormat ? null : legacyMarkerRange(textEl);
    if (range) { range.deleteContents(); range.insertNode(slot); } else textEl.appendChild(slot);
    return slot;
}

/**
 * Where the result goes: the slot, or, when the tavern rendered the message again meanwhile, the picture's new
 * element. null when the message or its swipe is no longer the one on screen.
 */
function liveSpot({ message, messageId, swipeId }, tag, slot) {
    if (slot.isConnected) return slot._host ? bareSpot(slot._host) : slot;
    if (ctx().chat?.[messageId] !== message || message.swipe_id !== swipeId) return null;
    const mesEl = messageElement(messageId);
    const textEl = mesEl?.querySelector('.mes_text');
    const target = textEl ? (findTarget(textEl, tag, true) || findTarget(mesEl, tag, true)) : null;
    if (!target) return null;
    return bareSpot(target.closest('.sbi-imgwrap') || target);
}

/** `turn` settles when the reply's earlier pictures are done: one paid request at a time. */
async function drawTag(job, tag, slot, index, turn) {
    const { message, swipeId, total } = job;
    const say = (text) => slot.setLabel(total > 1 ? [tr('{0} из {1}', index + 1, total), text].join(' · ') : text);
    // A legacy [IMG:GEN:{…}] marker is stored from here on as an ordinary picture tag that keeps its instruction.
    const markup = clearFailed(tag.isNewFormat ? tag.fullMatch : legacyToImgTag(tag));
    const oldPath = currentSrc(markup);
    // «Стоп» on the sign: the request is dropped, no further try starts, and whatever still arrives is thrown away.
    const stopper = new AbortController();
    const stoppedNow = () => failure(tr('Картинка остановлена'), 'stopped');
    const stopped = new Promise((_, reject) => { slot.cancel = () => { stopper.abort(); reject(stoppedNow()); }; });
    stopped.catch(() => {});
    try {
        if (index > 0) {
            slot.setWaiting(true);
            say(tr('ждёт очереди'));
            await Promise.race([turn, stopped]);
            // The chat was closed or the message deleted while this picture waited: it is not started, so it costs
            // nothing. Its tag stays as it was: in the reopened chat its card offers the draw.
            if (!(ctx().chat || []).includes(message)) {
                log('INFO', `picture ${index + 1} not started: its chat or message is no longer open`);
                slot.stop();
                slot.remove();
                return false;
            }
            slot.setWaiting(false);
        }
        const drawing = generateForTag(tag, { onStatus: (t) => { if (stopper.signal.aborted) throw stoppedNow(); say(t); }, messageId: job.messageId, scene: job.scene, settings: job.settings, signal: stopper.signal });
        drawing.catch(() => {});
        const { dataUrl, styleLabel, negativeLabel, scale, portraits } = await Promise.race([drawing, stopped]);
        // A picture that has arrived is kept: from here on there is nothing left to stop.
        slot.noCancel();
        say(tr('Сохраняю…'));
        // The folder of the chat the draw started in, not of whatever is open now.
        const path = await saveGenerated(dataUrl, job.folder).catch((e) => { throw failure(e.message, 'save'); });
        // The style name and the portraits record belong to the chat the draw started in. That chat is the open
        // one only while it still holds this very message; after a chat switch or a deleted message nothing is written.
        const stillThere = (ctx().chat || []).includes(message);
        if (stillThere) try {
            const c = ctx();
            const styled = rememberStyle(c.chatMetadata, path, styleLabel), listed = rememberPortraits(c.chatMetadata, path, portraits);
            const named = rememberNegative(c.chatMetadata, path, negativeLabel), scaled = rememberCfg(c.chatMetadata, path, scale);
            if (styled || listed || named || scaled) (c.saveMetadataDebounced || c.saveMetadata)?.();
        } catch (e) { log('WARN', `style name not remembered: ${e.message}`); }
        else log('WARN', `picture ${index + 1}: its chat or message is no longer open; the file is saved, nothing is written into the open chat`);
        slot.stop();
        // The first picture ever drawn: the newcomer's next-step line in the panel has done its job.
        const live = getSettings();
        if (live.drewOnce !== true) { live.drewOnce = true; save(); }
        replaceTagInMessageSource(message, tag, withSrc(markup, path), { swipeId });
        if (isLiveImagePath(oldPath)) {
            recordPathChange(moved, oldPath, path);
            replacePathInMessage(message, oldPath, path, { swipeId });
        }
        liveSpot(job, tag, slot)?.replaceWith(imageElement(path, markup, tag.prompt));
        if (total > 1) toast('success', tr(`Картинка {0} из {1} готова`, index + 1, total), 2000);
        return true;
    } catch (error) {
        slot.stop();
        const code = failureCode(error);
        const byHand = code === 'stopped';
        log(byHand ? 'INFO' : 'ERROR', byHand ? `picture ${index + 1} stopped by hand` : `picture ${index + 1} failed: ${error.message}`);
        if (slot._host) {
            // A redraw that failed keeps the picture that was there; a line under it says what to do.
            slot.remove();
            slot._host.classList.remove('sbi-drawing');
            // A stopped redraw simply leaves the old picture as it was.
            if (slot._host.isConnected && !byHand) failNote(slot._host, failureAdvice(code), code);
        } else if (slot._old) {
            if (slot.isConnected) { const parent = slot.parentElement; slot.replaceWith(slot._old); addPictureButtons(parent); }
        } else {
            // Never trade a saved path for an error marker: a tag that already points at a file keeps it.
            // Only the short reason code is stored: the service's own words stay out of the chat.
            if (!isLiveImagePath(oldPath)) {
                replaceTagInMessageSource(message, tag, markFailed(markup, code), { swipeId });
            }
            liveSpot(job, tag, slot)?.replaceWith(errorPlaceholder(failureAdvice(code), byHand ? '' : error.message, decodeAttributeEntities(instructionAttribute(markup)), code));
        }
        if (byHand) toast('info', tr('Картинка остановлена'), 2500); else toast('error', error.message, 6000);
        return false;
    }
}

const isBusy = (messageId) => [...processing].some(k => k === messageId || String(k).startsWith(`${messageId}:`));

/** What a picture's element says about itself: enough to find its instruction in the message. */
function pictureOf(el, mesEl) {
    const instruction = instructionOf(el);
    // Which of the message's pictures with this very instruction it is.
    const twins = [...mesEl.querySelectorAll('[data-iig-instruction]')].filter(x => instructionOf(x) === instruction);
    return { el, src: el.getAttribute('src') || '', instruction, nth: Math.max(0, twins.indexOf(el)) };
}

/** Every picture of a message that is on screen (drawn, broken or failed), in page order. */
function picturesOnScreen(mesEl) {
    return [...mesEl.querySelectorAll('img[data-iig-instruction], video[data-iig-instruction], .sbi-ph-error[data-iig-instruction]')]
        .map(el => pictureOf(el, mesEl));
}

/**
 * Draw every pending picture of a message. force = redraw the finished ones too.
 * only = one picture: { el, src, instruction, nth } of the element that was clicked.
 * all = the message's own button: every picture on screen, found the way a picture's own button finds its
 * instruction, plus the stored instructions that have no picture on screen.
 * blocks = read the message's ExtBlocks blocks whatever the panel's switch says, and now = no pause after the last
 * draw: the «Нарисовать» button asked for this block itself. Resolves to 'busy' when nothing was started because the
 * message is being drawn already, and to 'drawn' when pictures were tried.
 */
export async function processMessage(messageId, { force = false, only = null, all = false, blocks = false, now = false } = {}) {
    const settings = getSettings();
    if (!settings.enabled || slayIsRunning()) return;
    // One picture's own button may run next to another picture's; the whole message waits for both.
    const lock = only ? `${messageId}:${only.src || ''}:${only.instruction || ''}:${only.nth || 0}` : messageId;
    // 'busy' tells a button's caller that nothing was started, so a tap never just vanishes.
    if (processing.has(lock) || processing.has(messageId)) return 'busy';
    if (!only && isBusy(messageId)) return 'busy';
    if (!force && !now && recent.has(messageId) && Date.now() - recent.get(messageId) < COOLDOWN_MS) return;
    const externalBlocks = blocks || settings.externalBlocks === true;
    const c = ctx();
    const message = c.chat?.[messageId];
    if (!message || message.is_user) return;
    const swipeId = message.swipe_id;
    // Taken before the first wait, from the chat the draw starts in: its picture folder, the names its portraits
    // and outfits are found by, and the messages before this one (where «the previous picture» is looked for).
    const folder = imageFolder(), scene = sceneNow(messageId);

    // Taken before the first wait, so a second caller for the same picture finds it; released on every way out.
    processing.add(lock);
    let started = false;
    try {
        // The page is looked at only by the call that holds the lock and has something to draw.
        const findMes = () => (only?.el?.isConnected ? only.el.closest('.mes') : null) || messageElement(messageId);
        let mesEl = all ? findMes() : null;
        const jobs = only ? (await findPictureTag(message, only)).map(tag => ({ tag, el: only.el }))
            : all && mesEl ? (await collectPictureTags(message, picturesOnScreen(mesEl), { externalBlocks })).map(j => ({ tag: j.tag, el: j.picture?.el || null }))
            : (await parseMessageImageTags(message, { externalBlocks, forceAll: force, fileExists: force ? null : fileExists })).map(tag => ({ tag, el: null }));
        if (!jobs.length) { if (only) toast('info', tr('У этой картинки нет инструкции')); else if (all) toast('info', tr('В этом сообщении нет картинок для перерисовки')); return; }
        mesEl ??= findMes();
        const textEl = mesEl?.querySelector('.mes_text');
        if (!textEl) return;

        started = true;
        syncRedrawButton(messageId);
        log('INFO', `message ${messageId}: ${jobs.length} picture(s)`);
        const job = { message, messageId, swipeId, total: jobs.length, folder, scene, settings: drawSettings() };
        // Every sign is put up before the first draw starts: a later lookup must not take an earlier picture's place.
        const slots = jobs.map(j => putSlot(mesEl, textEl, j.tag, j.el));
        // One after another: each waits for all the ones before it. A picture stopped by hand leaves the line at once.
        const line = [];
        for (const [index, j] of jobs.entries()) {
            const turn = Promise.allSettled([...line]);
            line.push(drawTag(job, j.tag, slots[index], index, turn).then(async (drawn) => {
                // The next picture may take minutes: what is drawn already must survive a reload of the page.
                if (drawn && index < jobs.length - 1 && (ctx().chat || []).includes(message)) {
                    try { await ctx().saveChat(); } catch (e) { log('WARN', `chat not saved: ${e.message}`); }
                }
                return drawn;
            }));
        }
        await Promise.all(line);
        return 'drawn';
    } finally {
        if (started) {
            recent.set(messageId, Date.now());
            try { await c.saveChat(); } catch (e) { log('WARN', `chat not saved: ${e.message}`); }
        }
        processing.delete(lock);
        if (started) syncRedrawButton(messageId);
    }
}

/** A picture's own button, on the picture or on its error card: the same checks as the message's button. Resolves when the draw is over. */
export function redrawPicture(el) {
    if (!el) return Promise.resolve();
    if (!getSettings().enabled) { toast('info', tr('Картинки выключены в настройках')); return Promise.resolve(); }
    if (slayIsRunning()) { toast('info', tr('Сейчас рисует SLAY Images: выключите одно из двух расширений')); return Promise.resolve(); }
    const mesEl = el.closest('.mes');
    const messageId = Number(mesEl?.getAttribute('mesid') ?? NaN);
    if (!Number.isInteger(messageId)) return Promise.resolve();
    return processMessage(messageId, { force: true, only: pictureOf(el, mesEl) })
        .then((result) => { if (result === 'busy') toast('info', tr('Картинки этого сообщения уже рисуются')); })
        .catch(e => log('ERROR', `message ${messageId}: ${e.message}`));
}

/**
 * The style name under a picture, as a sibling right after its wrap (the wrap itself stays picture-sized).
 * Safe to call again: it only touches the page when the text has to change.
 */
function syncStyleCaption(wrap, img) {
    const next = wrap.nextElementSibling;
    let cap = next?.classList?.contains('sbi-stylecap') ? next : null;
    let text = '';
    try { text = pictureCaption(ctx().chatMetadata, img.getAttribute('src')); } catch { /* no chat open */ }
    if (!text) { cap?.remove(); cap = null; }
    else {
        if (!cap) { cap = h('span', { class: 'sbi-stylecap' }); wrap.after(cap); }
        if (cap.textContent !== text) cap.textContent = text;
    }
    syncPortraitsCaption(cap || wrap, img);
}

const portraitOutcome = (code) => ({
    sent: tr('отправлен'),
    nomatch: tr('имени нет в описании картинки'),
    off: tr('выключен в «Портретах»'),
    nofile: tr('файл портрета не открылся'),
    limit: tr('не поместился: картинок больше, чем берёт подключение'),
    route: tr('не отправлен: подключение сейчас не берёт портреты (причина есть в «Портретах»)'),
}[code] || tr('не отправлен'));

/**
 * A folded line under a picture: which portraits went into its request and why the others did not.
 * It tells what was sent, not how alike the face came out. `after` = the element it follows.
 */
function syncPortraitsCaption(after, img) {
    const next = after.nextElementSibling;
    let fold = next?.classList?.contains('sbi-usedcap') ? next : null;
    let rows = [];
    try { rows = portraitsFor(ctx().chatMetadata, img.getAttribute('src')); } catch { /* no chat open */ }
    if (!rows.length) { fold?.remove(); return; }
    const key = JSON.stringify(rows);
    if (fold?.dataset.key === key) return;
    const fresh = h('details', { class: 'sbi-usedcap', dataset: { key } },
        h('summary', {}, tr(`Портреты: ушло {0} из {1}`, rows.filter(r => r.code === 'sent').length, rows.length)),
        rows.map(r => h('div', { class: r.code === 'sent' ? 'sbi-used-yes' : 'sbi-used-no' }, `${r.name}: ${portraitOutcome(r.code)}`)));
    if (fold) { fresh.open = fold.open; fold.replaceWith(fresh); } else after.after(fresh);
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
            if (ours && !isBusy(id)) {
                const advice = state === 'error' ? failureAdvice(knownFailureCode(img.getAttribute('data-iig-error'))) : tr('Рисование прервалось. Нажмите «Ещё раз».');
                bareSpot(img.closest('.sbi-imgwrap') || img).replaceWith(errorPlaceholder(advice, '', img.getAttribute('data-iig-instruction') || '', state === 'error' ? (knownFailureCode(img.getAttribute('data-iig-error')) || 'unknown') : ''));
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

/** The message's own button shows that its pictures are being drawn, so a tap does not seem to vanish. */
function syncRedrawButton(messageId) {
    const btn = messageElement(messageId)?.querySelector('.extraMesButtons .sbi-redraw');
    if (!btn) return;
    const busy = isBusy(messageId);
    btn.classList.toggle('fa-images', !busy);
    btn.classList.toggle('fa-spinner', busy);
    btn.classList.toggle('fa-spin', busy);
    btn.title = busy ? tr('Рисую картинки…') : tr('Перерисовать все картинки');
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-busy', busy ? 'true' : 'false');
}

/** «Redraw all pictures» button in a message's own row of buttons. */
export function addRedrawButton(mesEl, messageId) {
    const bar = mesEl?.querySelector('.extraMesButtons');
    if (!bar || bar.querySelector('.sbi-redraw')) return;
    const message = ctx().chat?.[messageId];
    if (!message || message.is_user) return;
    const text = `${message.mes || ''}${message.extra?.extblocks || ''}`;
    if (!text.includes('data-iig-instruction') && !text.includes('[IMG:')) return;
    bar.appendChild(h('div', {
        class: 'mes_button sbi-redraw fa-solid fa-images interactable', title: tr('Перерисовать все картинки'), tabIndex: 0, role: 'button',
        onclick: async () => {
            if (!getSettings().enabled) { toast('info', tr('Картинки выключены в настройках')); return; }
            if (slayIsRunning()) { toast('info', tr('Сейчас рисует SLAY Images: выключите одно из двух расширений')); return; }
            if (isBusy(messageId)) { toast('info', tr('Картинки этого сообщения уже рисуются')); return; }
            await processMessage(messageId, { force: true, all: true });
        },
    }));
    syncRedrawButton(messageId);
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
