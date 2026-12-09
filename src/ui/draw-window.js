// «Нарисовать»: a thing for the wardrobe or a face for a portrait from typed words. One window for both.
// Nothing is saved here: the window hands back the picked try, the caller puts it where it belongs.

import { h, chip, openWindow } from './dom.js';
import { getSettings, save, toast, charName, userName, extraPeople, log } from '../st/host.js';
import * as W from '../core/wardrobe.js';
import { jobSettings } from '../core/profiles.js';
import { connectionProblem, bindLegacyKey } from '../core/routes.js';
import { failureCode, failureAdvice } from '../core/failures.js';
import { wordsProblem, standaloneTag, standaloneSettings, drawCostLines, pushTry, nameFromWords, cleanWords, MAX_TRIES } from '../core/from-words.js';
import { generateStandalone } from '../engine/generate.js';
import { appearanceFromCard, describeProblem, describeProfileName } from '../engine/wardrobe-run.js';
import * as nl from '../../nai-library.js';
import { windowHelp } from '../core/helper.js';
import { tr } from '../core/i18n.js';
import { openLibrary } from './library-window.js';
import { windowPage } from '../core/library.js';

/** The name of the style the pictures are drawn in now; '' when there is none to speak of. */
function currentStyleName(s) {
    if (s.apiType === 'novelai') {
        nl.ensureNaiLibrary(s);
        return nl.activeNaiStyleTags(s, s.novelaiModel) ? nl.naiStyleLabel(s, s.novelaiModel) : '';
    }
    return s.slayStyle ? (s.slayStyleName || tr('свой')) : '';
}

/**
 * Open the window. `kind` = 'item' | 'face'.
 * For an item: `category` and `owner` are where the form starts. For a face: `card` = () => the text the person's
 * card holds about them ('' when there is none); without it the «from the card» button is absent.
 * Resolves with { dataUrl, words, category, owner, name } when the person takes a try, null when the window is closed.
 */
export function openDrawWindow({ kind, category = 'full', owner = '', card = null }) {
    return new Promise((resolve) => {
        const face = kind === 'face';
        let cat = W.CAT_KEYS.includes(category) ? category : 'full', whose = owner;
        let tries = [], picked = -1, busy = false, taken = false, closed = false, started = 0, timer = null, problem = null, cardBusy = false;
        let styled = true;

        const words = h('textarea', {
            class: 'text_pole sbi-in sbi-words', rows: 3, maxLength: 600, autocomplete: 'off',
            placeholder: face ? 'woman, short silver hair, green eyes' : 'red silk dress, thin straps',
            'aria-label': face ? tr('Кто это: несколько слов о внешности') : tr('Что это: несколько слов'),
            oninput: () => paint(),
        });
        const name = face ? null : h('input', { class: 'text_pole sbi-in', type: 'text', placeholder: tr('из ваших слов, если оставить пустым'), 'aria-label': tr('Название'), autocomplete: 'off', maxLength: 80 });
        const warn = h('p', { class: 'sbi-hint warn', hidden: true });
        const status = h('p', { class: 'sbi-hint warn', role: 'status', hidden: true });
        const draw = h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => run() });
        const use = h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { taken = true; win.close(); } }, tr('Взять картинку'));
        // On a phone the picture lands below the screen's edge: once it has its size it is brought into view.
        // «Взять картинку» is then also the tick in the title row.
        const big = h('img', { alt: '', onload: () => preview.scrollIntoView?.({ block: 'nearest' }) });
        const preview = h('div', { class: 'sbi-draw-pic', hidden: true }, big);
        const strip = h('div', { class: 'sbi-draw-tries', hidden: true });

        function showTry(i) {
            picked = i;
            big.src = tries[i].dataUrl;
            preview.hidden = false;
            strip.replaceChildren(...tries.map((t, k) => h('button', {
                type: 'button', class: `sbi-draw-try${k === i ? ' on' : ''}`, 'aria-pressed': k === i ? 'true' : 'false', 'aria-label': tr(`Попытка {0}`, k + 1), onclick: () => showTry(k),
            }, h('img', { src: t.dataUrl, alt: '' }))));
            strip.hidden = tries.length < 2;
            paint();

        }

        /** Buttons and warning lines follow the typed words and the state of the draw, without a rebuild. */
        function paint() {
            const s = getSettings();
            const setup = connectionProblem(s);
            const wp = wordsProblem(s, words.value);
            warn.hidden = !(setup || wp === 'cyrillic');
            warn.textContent = setup ? tr(`Рисовать пока нечем. {0}`, setup) : tr('NovelAI понимает только английские теги: русские буквы он выбрасывает. Напишите по-английски.');
            draw.disabled = busy || !!setup || !!wp;
            if (!busy) draw.textContent = problem ? tr('Ещё раз') : tries.length ? tr('Нарисовать ещё') : tr('Нарисовать');
            use.disabled = busy || picked < 0;
            const tick = document.querySelector('#sable_images_draw .sbi-winhead .fa-check')?.closest('button');
            if (tick) tick.hidden = use.disabled;
            status.hidden = !problem;
            if (problem) status.textContent = problem;
        }

        async function run() {
            const live = getSettings();
            if (bindLegacyKey(live)) save();
            if (busy || connectionProblem(live) || wordsProblem(live, words.value)) return;
            const text = cleanWords(words.value);
            const plain = !styled;
            // Everything this draw reads is taken now: a change in the panel meanwhile must not reach it.
            const settings = standaloneSettings(jobSettings(live), { plain });
            const tag = standaloneTag({ kind, words: text, category: cat, settings, plain });
            busy = true; problem = null; started = Date.now();
            const tick = () => { const sec = Math.floor((Date.now() - started) / 1000); draw.textContent = tr(`Рисую… {0}:{1}`, Math.floor(sec / 60), String(sec % 60).padStart(2, '0')); };
            tick(); timer = setInterval(tick, 1000);
            paint();
            try {
                const dataUrl = await generateStandalone(tag, settings);
                // A window closed meanwhile: the picture is dropped, nothing was saved anywhere.
                if (closed) return;
                ({ list: tries } = pushTry(tries, { dataUrl, words: text, category: cat }));
                busy = false; clearInterval(timer);
                showTry(tries.length - 1);
            } catch (e) {
                log('ERROR', `draw from words failed: ${e?.message || e}`);
                busy = false; clearInterval(timer);
                if (closed) return;
                problem = `${failureAdvice(failureCode(e))} ${String(e?.message || '').slice(0, 180)}`.trim();
                paint();
            }
        }

        async function fromCard() {
            if (cardBusy) return;
            const text = card?.() || '';
            if (!text) { toast('info', tr('В карточке нет описания: напишите слова сами.'), 5000); return; }
            cardBusy = true; win.rerender();
            const tags = await appearanceFromCard(text);
            cardBusy = false;
            if (closed) return;
            if (tags) words.value = tags;
            win.rerender();
        }

        const win = openWindow({
            id: 'sable_images_draw', title: face ? tr('Нарисовать лицо') : tr('Нарисовать вещь'), help: windowHelp('draw'), helpMore: () => openLibrary(windowPage('draw')),
            // The same «take it» in the title row, shown once there is a try: the button under the form scrolls away with the picture.
            actions: [{ icon: 'fa-check', label: tr('Взять картинку'), onclick: (api) => { if (busy || picked < 0) return; taken = true; api.close(); } }],
            build: (body) => {
                const s = getSettings();
                const cost = drawCostLines(s);
                const styleName = currentStyleName(s);
                const noProfile = face && card ? describeProblem(s) : '';
                body.append(
                    h('p', { class: 'sbi-hint' }, face ? tr('Кто это? Несколько слов о внешности: пол, волосы, глаза, приметы.') : tr('Что это? Хватит нескольких слов.')),
                    words, warn,
                    // The card's own words, turned into short tags by the chat model, land in the field above to be read and changed.
                    ...(face && card ? [
                        h('button', { type: 'button', class: 'menu_button sbi-btn full', disabled: cardBusy || !!noProfile, onclick: fromCard }, cardBusy ? tr('Читаю карточку…') : tr('Взять из карточки')),
                        // Said before the tap: the card's text leaves the tavern for another service, and which one.
                        noProfile ? h('p', { class: 'sbi-hint' }, tr(`«Взять из карточки» пишет слова за вас моделью чата. {0}`, noProfile))
                            : h('p', { class: 'sbi-hint sbi-cardline' }, tr(`По нажатию описание из карточки уйдёт в профиль «{0}» (он выбран для описаний одежды), и модель вернёт короткие слова о внешности.`, describeProfileName(s))),
                    ].filter(Boolean) : []),
                    ...(face ? [] : [
                        h('p', { class: 'sbi-hint' }, tr('Что это?')),
                        h('div', { class: 'sbi-chips' }, W.CAT_KEYS.map(k => chip(W.CATEGORIES[k], k === cat, () => { cat = k; win.rerender(); }))),
                        h('p', { class: 'sbi-hint' }, tr('Чья?')),
                        h('div', { class: 'sbi-chips' }, W.ownerChoices({ owner: whose }, { charName: charName(), userName: userName(), people: extraPeople() }).map(c => chip(c.label, c.on, () => { whose = c.value; win.rerender(); }))),
                        h('p', { class: 'sbi-hint' }, tr('Название:')),
                        name,
                    ]),
                    styleName ? h('label', { class: 'checkbox_label sbi-check' },
                        h('input', { type: 'checkbox', checked: styled, onchange: (e) => { styled = e.target.checked; } }),
                        h('span', {}, tr(`В моём текущем стиле ({0})`, styleName))) : '',
                    h('div', { class: 'sbi-draw-cost' }, h('div', {}, tr('Рисует: '), h('b', {}, cost.who || tr('подключение не выбрано'))), h('div', {}, cost.price), h('div', {}, cost.rest)),
                    h('div', { class: 'sbi-actions' }, draw, use),
                    status, preview, strip,
                    h('p', { class: 'sbi-hint' }, face
                        ? tr(`После «Взять картинку» откроется рамка обрезки, потом лицо встанет в строку. Хранятся последние {0} попытки; невзятые пропадают, когда окно закрывается.`, MAX_TRIES)
                        : tr(`В гардероб ничего не попадёт, пока вы не нажмёте «Взять картинку». Ваши слова станут описанием вещи. Хранятся последние {0} попытки; невзятые пропадают, когда окно закрывается.`, MAX_TRIES)));
                paint();
            },
            onclose: () => {
                closed = true; clearInterval(timer);
                const t = taken && picked >= 0 ? tries[picked] : null;
                resolve(t ? { dataUrl: t.dataUrl, words: t.words, category: face ? '' : cat, owner: whose, name: (name?.value || '').trim() || nameFromWords(t.words) } : null);
            },
        });
    });
}
