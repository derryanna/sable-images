// The «Нарисовать» button under the last reply: a menu of the person's own ExtBlocks blocks, the line that says a
// block is being written, and the box where its words can be changed before the draw. One bar, on the last message only:
// ExtBlocks writes a block asked for by name into the last message.

import { ctx, getSettings, save, slayIsRunning, toast, log } from '../st/host.js';
import { extBlocksOn, extBlocksList, drawButtonSettings, menuBlocks } from '../core/draw-button.js';
import { writeBlock, blockTexts, drawBlock, dropBlock, stopBlocks } from '../engine/draw-button.js';
import { openDrawBlocks } from './draw-blocks-window.js';
import { h } from './dom.js';
import { tr } from '../core/i18n.js';

const BAR = 'sbi-drawbar';
// idle | menu | writing | preview | drawing; `at` = the message object the state belongs to.
let state = { stage: 'idle', at: null, note: '' };
let stopper = null, ticker = null, rev = 0;

const openCard = () => { const c = ctx(); return c.characterId !== undefined ? c.characters?.[c.characterId] : null; };
/** The generated blocks ExtBlocks has in the open chat; [] when ExtBlocks is absent or switched off. */
export const buttonBlocks = () => { const store = ctx().extensionSettings; return extBlocksOn(store) ? extBlocksList(store, openCard()) : []; };

const reasonText = (e) => ({
    stopped: '',
    gone: tr('Сообщение сменилось, пока блок писался. Нажмите «Нарисовать» ещё раз.'),
    nocommand: tr('ExtBlocks не принял команду. Обновите ExtBlocks или запустите блок из него.'),
    noblock: tr('ExtBlocks не написал этот блок. Его сообщение об ошибке было на экране; чаще всего дело в подключении блока.'),
    notag: tr('Блок ответил, но инструкции для картинки в ответе нет.'),
    slow: tr('Блок не ответил за три минуты. Проверьте его подключение в ExtBlocks.'),
}[e?.reason] ?? String(e?.message || e));

function set(next) {
    clearInterval(ticker); ticker = null;
    state = { note: '', ...next };
    rev++;
    syncDrawBar();
}

async function pick(block, at) {
    stopper = new AbortController();
    const mine = stopper;
    set({ stage: 'writing', at, label: block.label, since: Date.now() });
    try {
        const job = await writeBlock(block, { signal: mine.signal });
        if (drawButtonSettings(getSettings()).preview) return set({ stage: 'preview', at, label: block.label, job, texts: blockTexts(job) });
        await draw(job, null, at);
    } catch (e) {
        log(e?.reason === 'stopped' ? 'INFO' : 'WARN', `button: ${e?.reason || e?.message}`);
        // A newer tap owns the bar by now: this run only ends.
        if (stopper === mine) set({ stage: 'idle', at, note: reasonText(e) });
    }
}

async function draw(job, texts, at) {
    set({ stage: 'drawing', at });
    try {
        const result = await drawBlock(job, texts);
        set({ stage: 'idle', at, note: result === 'busy' ? tr('Картинки этого сообщения уже рисуются') : '' });
    } catch (e) {
        set({ stage: 'idle', at, note: reasonText(e) });
    }
}

const button = (text, onclick, cls = '') => h('button', { type: 'button', class: `menu_button sbi-btn ${cls}`.trim(), onclick: (e) => { e.preventDefault(); e.stopPropagation(); onclick(e); } }, text);
const link = (text, onclick) => h('button', { type: 'button', class: 'sbi-linkbtn', onclick: (e) => { e.preventDefault(); e.stopPropagation(); onclick(e); } }, text);

function tapDraw(at) {
    const s = getSettings();
    if (!s.enabled) return toast('info', tr('Картинки выключены в настройках'));
    if (slayIsRunning()) return toast('info', tr('Сейчас рисует SLAY Images: выключите одно из двух расширений'));
    const stop = document.getElementById('mes_stop');
    if (stop && getComputedStyle(stop).display !== 'none') return toast('info', tr('Ответ ещё пишется. Дождитесь его конца.'));
    set({ stage: 'menu', at });
}

function build(at) {
    const cfg = drawButtonSettings(getSettings());
    const parts = [];
    if (state.stage === 'menu') {
        const rows = menuBlocks(buttonBlocks(), cfg);
        parts.push(h('div', { class: 'sbi-drawmenu', role: 'menu' },
            rows.length ? rows.map(b => h('button', { type: 'button', role: 'menuitem', class: b.again ? 'again' : '', onclick: (e) => { e.preventDefault(); e.stopPropagation(); pick(b, at); } },
                b.again ? [h('i', { class: 'fa-solid fa-rotate', 'aria-hidden': 'true' }), ' ', tr(`Ещё раз: {0}`, b.label)] : b.label))
                : h('p', { class: 'sbi-hint' }, tr('Ни один блок не отмечен.')),
            h('div', { class: 'sbi-drawfoot' }, link(tr('Какие блоки показывать…'), () => { set({ stage: 'idle', at }); openDrawBlocks(); }), link(tr('Отмена'), () => set({ stage: 'idle', at })))));
    } else if (state.stage === 'writing') {
        const seconds = h('span', { class: 'sbi-ph-timer' });
        const tick = () => { const s = Math.floor((Date.now() - state.since) / 1000); seconds.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
        tick();
        clearInterval(ticker); ticker = setInterval(tick, 1000);
        parts.push(h('div', { class: 'sbi-ph', role: 'status' }, h('span', { class: 'sbi-spin', 'aria-hidden': 'true' }),
            h('span', { class: 'sbi-ph-label' }, tr(`ExtBlocks пишет описание: {0}…`, state.label)), seconds,
            button(tr('Стоп'), () => { stopper?.abort(); stopBlocks(); })));
    } else if (state.stage === 'preview') {
        const fields = state.texts.map((t, i) => {
            const area = h('textarea', { class: 'text_pole sbi-in', rows: 4, value: t.value, oninput: () => { t.value = area.value; }, 'aria-label': t.label === 'scene' ? tr('Сцена') : (t.label || tr(`Персонаж {0}`, i)) });
            return h('label', { class: 'sbi-drawfield' }, state.texts.length > 1 ? h('span', { class: 'sbi-hint' }, t.label === 'scene' ? tr('Сцена') : (t.label || tr(`Персонаж {0}`, i))) : null, area);
        });
        parts.push(h('div', { class: 'sbi-drawprev' },
            h('p', { class: 'sbi-hint' }, tr(`Описание от блока «{0}». Можно поправить.`, state.label)),
            fields.length ? fields : h('p', { class: 'sbi-hint' }, tr('В этой инструкции нет текста, который можно поправить.')),
            h('div', { class: 'sbi-drawfoot' },
                button(tr('Отмена'), async () => { const job = state.job; set({ stage: 'idle', at }); await dropBlock(job); }),
                button(tr('Рисовать'), () => draw(state.job, state.texts, at), 'sbi-main'))));
    }
    if (state.stage === 'idle' || state.stage === 'menu') {
        if (state.note) parts.unshift(h('p', { class: 'sbi-hint warn', role: 'status' }, state.note));
        if (state.stage === 'idle') parts.push(button([h('i', { class: 'fa-solid fa-image', 'aria-hidden': 'true' }), ' ', tr('Нарисовать')], () => tapDraw(at), 'sbi-drawgo'));
    }
    return parts;
}

/**
 * Put the bar under the last reply, or take it away: it is there when the person has not switched it off, ExtBlocks is
 * on and has at least one block ticked for the menu, pictures are on, and the last message is the character's. Safe to call any number of times.
 */
export function syncDrawBar() {
    const c = ctx();
    const messageId = (c.chat?.length || 0) - 1;
    const message = c.chat?.[messageId];
    const mesEl = message ? document.querySelector(`#chat .mes[mesid="${messageId}"]`) : null;
    for (const old of document.querySelectorAll(`#chat .${BAR}`)) if (old.closest('.mes') !== mesEl) old.remove();
    // What was going on belongs to one message and one swipe of it: anything else starts from the button again.
    if (state.at && (state.at.message !== message || state.at.swipe !== message?.swipe_id)) {
        stopper?.abort(); stopper = null;
        clearInterval(ticker); ticker = null;
        state = { stage: 'idle', at: null, note: '' };
        rev++;
    }
    const s = getSettings();
    const wanted = mesEl && !message.is_user && !message.is_system && s.enabled && !slayIsRunning()
        && drawButtonSettings(s).on && (state.stage !== 'idle' || menuBlocks(buttonBlocks(), drawButtonSettings(s)).length > 0);
    let bar = mesEl?.querySelector(`.${BAR}`);
    // While the block's words are being read, its picture has no file yet: the empty frame is kept out of sight.
    for (const el of document.querySelectorAll('#chat .mes.sbi-holding')) if (el !== mesEl || state.stage !== 'preview') el.classList.remove('sbi-holding');
    if (wanted && state.stage === 'preview') mesEl.classList.add('sbi-holding');
    if (!wanted) { bar?.remove(); return; }
    const text = mesEl.querySelector('.mes_text');
    if (!text) return;
    if (!bar) { bar = h('div', { class: `sbi ${BAR}` }); text.after(bar); }
    // A menu, a waiting line or a box being typed in is not built again while nothing of its own changed.
    else if (state.stage !== 'idle' && bar.dataset.rev === String(rev)) return;
    bar.dataset.rev = String(rev);
    bar.replaceChildren(...build({ message, swipe: message.swipe_id }));
}
