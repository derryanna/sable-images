// The little helper on screen: the first-start guide on top of the settings panel, and the box behind a window's «?».

import { h, select } from './dom.js';
import { cat } from './cat.js';
import { tr } from '../core/i18n.js';
import { HELPER_STEPS, helperShown, stepMood, stepTitle, drawsLine, profileShortcuts, describerLine, whereLines } from '../core/helper.js';
import { starterInstruction } from '../core/check.js';
import { save, toast, askText, chatProfileId, trackersProfileId } from '../st/host.js';
import { copyText } from '../st/files.js';
import { tavernProfiles } from '../engine/wardrobe-run.js';
import { blockFiles } from '../core/library.js';
import { blockRow, openLibrary } from './library-window.js';

// The step lives in memory: a reload starts from the first one, as the hints of Sable Trackers do.
let step = 0;

const wrapButton = (label, onclick, attrs = {}) => h('button', { type: 'button', class: 'menu_button sbi-btn sbi-wrapbtn', onclick, ...attrs }, label);

/** Step 1: what draws, what is known about it, a real check and the way to another service. */
function drawsStep(s, api) {
    const line = drawsLine(s, api.check());
    return [
        h('p', {}, line.chosen),
        h('p', { class: `sbi-helper-status${line.tone === 'warn' ? ' warn' : ''}` }, line.status),
        h('div', { class: 'sbi-helper-row' },
            wrapButton(tr('Проверить'), (e) => api.runCheck(e), { dataset: { helper: 'check' } }),
            wrapButton(tr('Рисую другим'), () => api.openConnection(), { dataset: { helper: 'other' } })),
    ];
}

/** Step 2: the chat model has to write picture instructions; a starter text to copy and the ExtBlocks switch. */
function presetStep(s, api) {
    const copy = async () => {
        const text = starterInstruction(s.apiType);
        if (await copyText(text)) toast('success', tr('Пример скопирован: вставьте его в свой пресет чата.'), 4000);
        else await askText(tr('Скопируйте этот текст и вставьте в свой пресет чата:'), text, { rows: 8 });
    };
    return [
        h('p', {}, tr('Модель чата должна писать в ответе маленькую инструкцию картинки. Без неё ничего не рисуется, и сломанным ничего не выглядит.')),
        wrapButton(tr('Скопировать пример инструкции'), copy, { dataset: { helper: 'copy' } }),
        h('p', {}, tr('Вставьте пример в свой пресет. Инструкции лежат в блоках ExtBlocks? Тогда отметьте:')),
        h('label', { class: 'checkbox_label sbi-check' },
            h('input', { type: 'checkbox', checked: s.externalBlocks === true, dataset: { helper: 'extblocks' }, onchange: (e) => api.setExtBlocks(e.target.checked) }),
            h('span', {}, tr('У меня ExtBlocks'))),
        h('p', {}, tr('Или пусть инструкцию пишет отдельный блок, а пресет останется как есть:')),
        blockRow(blockFiles()[0], { how: () => openLibrary('ext'), rerender: () => api.rerender() }),
    ];
}

/** Step 3: who describes clothes. One tap for the usual answers, the whole list for any other; nothing without a tap. */
function describerStep(s, api) {
    const profiles = tavernProfiles();
    const chosenId = s.wardrobe.describeProfileId;
    const status = describerLine(profiles, chosenId);
    const out = [h('p', {}, tr('Фото в гардеробе нужно описать парой слов, это делает модель. Выберите, какая:'))];
    if (profiles.length) {
        for (const c of profileShortcuts({ profiles, selectedId: chatProfileId(), trackersId: trackersProfileId() })) {
            out.push(wrapButton(c.label, () => api.setDescriber(c.id), { dataset: { helper: c.kind } }));
        }
        const options = [{ value: '', label: tr('— любой другой профиль —') }, ...profiles.map(p => ({ value: p.id, label: p.cc ? p.name : tr(`{0} (не Chat Completion)`, p.name), disabled: !p.cc }))];
        out.push(select(options, profiles.some(p => p.id === chosenId) ? chosenId : '', (v) => api.setDescriber(v), { 'aria-label': tr('Профиль подключения для описаний одежды'), dataset: { helper: 'profiles' } }));
    }
    out.push(h('p', { class: `sbi-helper-status${status.ok ? ' ok' : ''}` }, status.text));
    return out;
}

function whereStep() {
    return [h('div', { class: 'sbi-where' }, whereLines().map(l => [h('i', { class: `fa-solid fa-fw ${l.icon}`, 'aria-hidden': 'true' }), h('span', {}, l.text)]))];
}

function doneStep() {
    return [h('p', {}, tr('Первая картинка появится в ответе. После неё я молчу, а кнопки «?» остаются.'))];
}

/**
 * The guide, or null when it is not to be shown. `api`: check() → the last check result for the connection as it is
 * now; runCheck(event), openConnection(), setExtBlocks(on), setDescriber(id), rerender().
 */
export function helperBox(s, api) {
    if (!helperShown(s)) return null;
    step = Math.min(Math.max(step, 0), HELPER_STEPS - 1);
    const last = step === HELPER_STEPS - 1;
    const close = () => { s.helper = 'off'; step = 0; save(); api.rerender(); };
    const body = [drawsStep, presetStep, describerStep, whereStep, doneStep][step](s, api);
    return h('div', { class: 'sbi-helper', role: 'group', 'aria-label': tr('Помощник'), dataset: { step: String(step + 1) } },
        cat(stepMood(step)),
        h('div', { class: 'sbi-helper-main' },
            h('div', { class: 'sbi-helper-title' }, stepTitle(step)),
            body,
            h('div', { class: 'sbi-helper-foot' },
                h('label', { class: 'checkbox_label sbi-check' },
                    h('input', { type: 'checkbox', dataset: { helper: 'never' }, onchange: (e) => { if (e.target.checked) close(); } }),
                    h('span', {}, tr('Больше не показывать'))),
                h('span', { class: 'sbi-helper-count' }, `${step + 1} / ${HELPER_STEPS}`),
                h('button', { type: 'button', class: 'menu_button sbi-btn', dataset: { helper: 'next' }, onclick: () => { if (last) close(); else { step += 1; api.rerender(); } } }, last ? tr('Понятно') : tr('Дальше')))));
}

/** «Показать помощника снова»: the line in the panel while the guide is away. null while it is on screen. */
export function helperAgain(s, api) {
    if (helperShown(s)) return null;
    return h('button', { type: 'button', class: 'menu_button sbi-btn full', dataset: { helper: 'again' }, onclick: () => { s.helper = 'on'; step = 0; save(); api.rerender(); } },
        h('i', { class: 'fa-solid fa-circle-question', 'aria-hidden': 'true' }), ' ', tr('Показать помощника снова'));
}

/** The line of step 1 that follows the typing in the connection fields, without a rebuild of the panel. */
export function syncHelperStatus(root, s, check) {
    const el = root?.querySelector('.sbi-helper[data-step="1"] .sbi-helper-status');
    if (!el) return;
    const line = drawsLine(s, check);
    el.textContent = line.status;
    el.classList.toggle('warn', line.tone === 'warn');
}
