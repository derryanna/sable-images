// Screen 3: portraits. The character and the person are two compact rows; others are added one at a time.

import { h, openWindow, openMenu, windowNote } from './dom.js';
import { getSettings, save, toast, askText, charName, userName, cardText, personaText } from '../st/host.js';
import { pickFile, blobToDataUrl, fileExists, canReadClipboard, clipboardPicture } from '../st/files.js';
import { askCrop } from './crop.js';
import { isWhole } from '../core/crop.js';
import { characterRefs, listedNpcs, addNpc, removeNpc, portraitOn, legacySend } from '../core/refs.js';
import { sha256Hex, knownRefPath, rememberRefPath, forgetRefPath, recentPaths, rememberRecent, forgetRecent } from '../core/portraits.js';
import { hasPicture, hasUsableName } from '../core/names.js';
import { saveLook, applyLook, undoLook } from '../core/looks.js';
import { portraitRouteState } from '../core/routes.js';
import { NAI_REF_COST } from '../../nai-library.js';
import { pluginAvailable } from '../engine/novelai.js';
import { updateOutfitInjection, appearanceFromCard, describeProblem, describeProfileName } from '../engine/wardrobe-run.js';
import { cleanLook, hasCyrillic, LOOK_MAX } from '../core/fixed-look.js';
import { forgetPerson, personHasThings } from '../core/wardrobe.js';
import { refSrc, savePortrait, portraitDataUrl } from './portrait-files.js';
import { openLooks, personTitle } from './looks-window.js';
import { openRefsPicker } from './pickers.js';
import { openViewer } from './viewer.js';
import { openDrawWindow } from './draw-window.js';
import { windowHelp } from '../core/helper.js';
import { tr } from '../core/i18n.js';
import { openLibrary } from './library-window.js';
import { windowPage } from '../core/library.js';

let afterChange = () => {};

function setPortrait(ref, path, api) {
    ref.imagePath = path;
    ref.imageBase64 = '';
    delete ref.imageData;
    delete ref.fresh;
    rememberRecent(getSettings(), path);
    save(); afterChange(); api.rerender();
}

/** A picked or pasted picture: the frame first, then the file. `bytes` are read by the caller, before any window opens. */
async function takePicture(ref, label, api, bytes, type) {
    try {
        const dataUrl = await blobToDataUrl(new Blob([bytes], { type: type || 'image/png' }));
        const box = await askCrop(dataUrl, { title: tr('Портрет'), hint: tr('Что оставить? Потяните за угол рамки; не трогайте, и портрет уйдёт целиком.'), button: tr('Взять фото') });
        // Closed without the button: the slot stays as it was.
        if (!box) return false;
        const s = getSettings();
        // The same whole picture picked again: reuse the file already saved for these bytes, while the server still has it.
        // A cut piece is always its own file: the saved one is found by the bytes of the original, whatever was cut from it.
        const hash = isWhole(box) ? await sha256Hex(bytes) : '';
        let path = knownRefPath(s.refHashMap, hash);
        if (path && !(await fileExists(path))) { forgetRefPath(s, hash); path = ''; }
        if (!path) path = await savePortrait(dataUrl, label, hash ? null : box);
        rememberRefPath(s, hash, path);
        setPortrait(ref, path, api);
        return true;
    } catch (e) { toast('error', tr(`Портрет не сохранился: {0}`, e.message), 6000); }
    return false;
}

async function uploadPortrait(ref, label, api) {
    const file = await pickFile('image/*');
    if (!file) return;
    let bytes;
    // Read the bytes now: on Android the picked file can expire while the frame is open.
    try { bytes = await file.arrayBuffer(); } catch (e) { toast('error', tr(`Портрет не сохранился: {0}`, e.message), 6000); return; }
    await takePicture(ref, label, api, bytes, file.type);
}

async function pastePortrait(ref, label, api) {
    let blob = null;
    try { blob = await clipboardPicture(); }
    catch { toast('warning', tr('Браузер не дал прочитать буфер обмена. Разрешите странице доступ к буферу или загрузите картинку файлом.'), 7000); return; }
    if (!blob) { toast('info', tr('В буфере обмена нет картинки: сначала скопируйте её.'), 5000); return; }
    await takePicture(ref, label, api, await blob.arrayBuffer(), blob.type);
}

/**
 * A face drawn from typed words: the picked try goes through the same frame as a picked file, then into the row.
 * `slot` says whose card can lend its words: the hero's card, my persona, nobody's for an extra person.
 */
async function drawPortrait(ref, label, names, slot, api, body) {
    const card = slot === 'char' ? cardText : slot === 'user' ? personaText : null;
    const picked = await openDrawWindow({ kind: 'face', card });
    if (!picked) return;
    let bytes;
    try { bytes = await (await fetch(picked.dataUrl)).arrayBuffer(); } catch (e) { toast('error', tr(`Портрет не сохранился: {0}`, e.message), 6000); return; }
    const type = picked.dataUrl.slice(5, picked.dataUrl.indexOf(';'));
    if (!(await takePicture(ref, label, api, bytes, type))) return;
    // The drawn face is a file in the row now: one tap keeps it as a look for other chats.
    windowNote(body, tr('Лицо встало в строку.'), { action: tr('Сохранить как облик'), onaction: () => saveAsLook(ref, names), ms: 10000 });
}

/** Cut a portrait already in a slot: the piece becomes a new file for this slot only, the old file stays for whoever else uses it. */
async function cropPortrait(ref, label, api) {
    const dataUrl = await portraitDataUrl(ref);
    if (!dataUrl) { toast('warning', tr('Этот портрет не открылся')); return; }
    const box = await askCrop(dataUrl, { title: tr('Обрезать'), hint: tr('Потяните за угол рамки. В портрете останется только то, что внутри.'), button: tr('Обрезать') });
    if (!box || isWhole(box)) return;
    try { setPortrait(ref, await savePortrait(dataUrl, label, box), api); }
    catch (e) { toast('error', tr(`Не получилось обрезать: {0}`, e.message), 6000); }
}

/** The pictures used for portraits lately: a tap puts one into the row it was opened from. The row's names stay. */
function openRecent(ref, who, api) {
    return openWindow({
        id: 'sable_images_recent', title: tr(`Недавние: для строки «{0}»`, who),
        build: (body, win) => {
            const s = getSettings();
            const paths = recentPaths(s);
            if (!paths.length) { body.append(h('p', { class: 'sbi-hint' }, tr('Пока пусто: здесь появятся картинки, которые вы ставили портретами.'))); return; }
            body.append(h('p', { class: 'sbi-hint' }, tr('Нажмите на картинку: она встанет в строку, имена в строке останутся.')),
                h('div', { class: 'sbi-grid sbi-grid4' }, paths.map(path => h('button', {
                    type: 'button', class: 'sbi-item', 'aria-label': tr('Взять эту картинку'),
                    onclick: () => { win.close(); setPortrait(ref, path, api); },
                }, h('span', { class: 'sbi-pic' }, h('img', {
                    src: path, alt: '', loading: 'lazy',
                    // A thumbnail that did not load is hidden for now. The entry leaves the list only when the
                    // server says the file is gone: a slow or failed request must not cost a recent picture.
                    onerror: async (e) => {
                        e.target.closest('.sbi-item')?.remove();
                        if (await fileExists(path)) return;
                        forgetRecent(getSettings(), path); save();
                    },
                }))))));
        },
    });
}

async function saveAsLook(ref, names) {
    const s = getSettings();
    // The question comes first: cancelling it changes nothing, the row's picture included.
    const label = await askText(tr('Короткая подпись для этого облика, например «в маске». Её видите только вы, в модель она не уходит.'), '');
    if (label === null) return;
    try {
        // A look points at a file: a picture older data kept inline is saved as one first.
        if (!ref.imagePath) {
            const dataUrl = await portraitDataUrl(ref);
            if (!dataUrl) { toast('warning', tr('Этот портрет не открылся')); return; }
            ref.imagePath = await savePortrait(dataUrl, names);
            ref.imageBase64 = ''; delete ref.imageData;
            save();
        }
    } catch (e) { toast('error', tr(`Портрет не сохранился: {0}`, e.message), 6000); return; }
    const kept = saveLook(s, { names, path: ref.imagePath, label });
    if (!kept) return;
    save();
    toast('success', kept.added ? tr(`Облик сохранён: {0}`, personTitle(kept.person)) : tr(`Этот облик уже сохранён: {0}`, personTitle(kept.person)), 4000);
}

function pickLook(ref, who, api, body) {
    openLooks({
        pick: {
            who,
            onpick: (person, look) => {
                const before = applyLook(ref, person, look);
                rememberRecent(getSettings(), look.path);
                save(); afterChange(); api.rerender();
                // No question before a filled row is replaced: one tap takes it back.
                windowNote(body, tr(`«{0}» теперь в строке «{1}»`, personTitle(person), who), {
                    action: tr('Отменить'),
                    onaction: () => { undoLook(ref, before); save(); afterChange(); api.rerender(); },
                });
            },
        },
    });
}

// Rows whose «Внешность» box is open, and rows waiting for the card's words: both outlive a rebuild of the window.
const lookOpen = new WeakSet(), lookBusy = new WeakSet();

/**
 * The fixed look of a row: a folded line with the start of the text, and under it the field. The words go into
 * every picture the person is named in, with or without a portrait in the row.
 * `card` = whose words «Взять из карточки» reads: the hero's card, my persona, nobody's for an extra person.
 */
function lookPart({ who, slot, ref, api, body }) {
    const s = getSettings();
    const nai = s.apiType === 'novelai';
    const card = slot === 'char' ? cardText : slot === 'user' ? personaText : null;
    const open = lookOpen.has(ref), busy = lookBusy.has(ref);
    const start = h('span', {});
    const warn = h('div', { class: 'sbi-hint warn' }, tr('NovelAI отбрасывает русские буквы: пишите внешность по-английски.'));
    const clear = h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { ref.look = ''; save(); updateOutfitInjection(); afterChange(); api.rerender(); } }, tr('Очистить'));
    const paint = () => {
        const text = cleanLook(ref.look);
        start.textContent = text || tr('пусто: внешность пишет модель');
        start.className = text ? '' : 'sbi-look-empty';
        warn.hidden = !(nai && hasCyrillic(ref.look));
        clear.disabled = !text;
    };
    paint();
    const line = h('button', { type: 'button', class: 'menu_button sbi-btn full sbi-lookline', 'aria-expanded': open ? 'true' : 'false', 'aria-label': tr(`Внешность: {0}`, who),
        onclick: () => { if (open) lookOpen.delete(ref); else lookOpen.add(ref); api.rerender(); } }, h('b', {}, tr('Внешность')), start);
    if (!open) return h('div', { class: 'sbi-look' }, line);

    const noProfile = card ? describeProblem(s) : '';
    const fromCard = async () => {
        if (lookBusy.has(ref)) return;
        const text = card?.() || '';
        if (!text) { toast('info', tr('В карточке нет описания: напишите слова сами.'), 5000); return; }
        lookBusy.add(ref); api.rerender();
        const tags = await appearanceFromCard(text);
        lookBusy.delete(ref);
        if (tags) { ref.look = tags; save(); updateOutfitInjection(); afterChange(); }
        if (body.isConnected) api.rerender();
    };
    return h('div', { class: 'sbi-look' }, line,
        h('textarea', {
            class: 'text_pole sbi-in sbi-lookarea', rows: 3, value: ref.look || '', maxLength: LOOK_MAX, placeholder: 'silver hair, grey eyes, scar over left eye', 'aria-label': tr(`Слова о внешности: {0}`, who), autocomplete: 'off',
            oninput: (e) => { ref.look = e.target.value; save(); paint(); },
            // The note for the chat model names the people with a look: it follows once the typing is done.
            onchange: () => { updateOutfitInjection(); afterChange(); },
        }),
        warn,
        h('p', { class: 'sbi-hint' }, tr('Эти слова уходят в каждую картинку, где человек назван, буква в букву. Портрет и галочка «слать» на них не влияют.')),
        h('div', { class: 'sbi-lookacts' },
            card ? h('button', { type: 'button', class: 'menu_button sbi-btn', disabled: busy || !!noProfile, onclick: fromCard }, busy ? tr('Читаю карточку…') : tr('Взять из карточки')) : null,
            clear),
        // Said before the tap: the card's text leaves the tavern for another service, and which one.
        !card ? null : noProfile ? h('p', { class: 'sbi-hint' }, tr(`«Взять из карточки» пишет слова за вас моделью чата. {0}`, noProfile))
            : h('p', { class: 'sbi-hint sbi-cardline' }, tr(`По нажатию описание из карточки уйдёт в профиль «{0}» (он выбран для описаний одежды), и модель вернёт короткие слова о внешности.`, describeProfileName(s))));
}

/**
 * One row. `slot` = 'char' | 'user' | 'npc'; `fallback` = the name used while the field is empty (the card's or the
 * persona's), '' for an extra person.
 */
function personRow({ who, slot, ref, fallback = '', onRemove, api, body, hasThings = false }) {
    const s = getSettings();
    const src = refSrc(ref);
    const names = String(ref.name || '').trim() || fallback;
    const label = ref.name || who;
    const on = portraitOn(ref, legacySend(s, slot));
    const menu = [
        { label: src ? tr('Заменить портрет') : tr('Загрузить портрет'), onclick: () => uploadPortrait(ref, label, api) },
        { label: tr('Нарисовать по описанию'), onclick: () => drawPortrait(ref, label, names, slot, api, body) },
        { label: tr('Выбрать сохранённый облик'), onclick: () => pickLook(ref, who, api, body) },
        recentPaths(s).length ? { label: tr('Недавние картинки'), onclick: () => openRecent(ref, who, api) } : null,
        canReadClipboard() ? { label: tr('Вставить из буфера'), onclick: () => pastePortrait(ref, label, api) } : null,
        src ? { label: tr('Сохранить как облик'), onclick: () => saveAsLook(ref, names) } : null,
        src ? { label: tr('Посмотреть фото'), onclick: () => openViewer({ items: [{ src, caption: label }] }) } : null,
        src ? { label: tr('Обрезать'), onclick: () => cropPortrait(ref, label, api) } : null,
        // The file stays on disk: other characters and saved looks may use the same picture.
        src ? { label: tr('Убрать портрет'), onclick: () => { ref.imagePath = ''; ref.imageBase64 = ''; delete ref.imageData; save(); afterChange(); api.rerender(); } } : null,
        onRemove ? { label: tr('Удалить строку'), danger: true, onclick: onRemove } : null,
    ];
    // The switch belongs to this row of this character: the picture and the names stay while it is off.
    const send = src ? h('label', { class: 'checkbox_label sbi-send', title: tr('Слать этот портрет в картинки') },
        h('input', { type: 'checkbox', checked: on, 'aria-label': tr(`Слать портрет: {0}`, who), onchange: (e) => { ref.send = e.target.checked; save(); afterChange(); api.rerender(); } }),
        h('span', {}, tr('слать'))) : null;
    // Shown while a portrait that is on has no name to be found by; it follows the typing without a rebuild of the row.
    const nameless = src && on ? h('div', { class: 'sbi-hint warn', hidden: hasUsableName(names) }, tr('Без имени портрет не уйдёт: впишите имя, как в чате.')) : null;
    // An extra person without a name has no wardrobe tab; the row stays while they own or wear something.
    const tabless = hasThings ? h('div', { class: 'sbi-hint warn sbi-tabless', hidden: Boolean(String(ref.name || '').trim()) }, tr('У этого персонажа есть вещи в гардеробе. Впишите имя, и его вкладка вернётся.')) : null;
    return h('div', { class: 'sbi-person' },
        h('button', { type: 'button', class: `sbi-ava${src && !on ? ' off' : ''}`, 'aria-label': src ? tr(`Заменить портрет: {0}`, who) : tr(`Загрузить портрет: {0}`, who), title: src && !on ? tr('Портрет не отправляется') : '', onclick: () => uploadPortrait(ref, label, api) },
            src ? h('img', { src, alt: '' }) : '＋'),
        h('div', {}, h('div', { class: 'sbi-wholine' }, h('span', { class: 'sbi-who' }, who), send),
            h('input', {
                class: 'text_pole sbi-in', type: 'text', value: ref.name || '', placeholder: fallback || tr('имя, как в чате'), 'aria-label': tr(`Имена: {0}`, who), autocomplete: 'off',
                oninput: (e) => {
                    ref.name = e.target.value; if (ref.name.trim()) delete ref.fresh; save();
                    if (nameless) nameless.hidden = hasUsableName(ref.name.trim() || fallback);
                    if (tabless) tabless.hidden = Boolean(ref.name.trim());
                },
                // An extra person's name is also the name in the «now wearing» note for the chat model.
                onchange: () => { if (slot === 'npc') updateOutfitInjection(); afterChange(); },
            }),
            nameless, tabless),
        h('button', { type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, who), onclick: (e) => openMenu(e.currentTarget, menu) }, '⋯'),
        lookPart({ who, slot, ref, api, body }));
}

/** Do portraits go out with the connection chosen now; when not, why and what to do next. */
function routeLine(api, plugin = null) {
    const s = getSettings();
    const state = portraitRouteState(s, { plugin, cost: NAI_REF_COST });
    if (!state.text) return null;
    const line = h('div', { class: 'sbi-routeline' }, h('p', { class: `sbi-hint${state.code === 'ok' ? '' : ' warn'}` }, state.text),
        state.code === 'switch' ? h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => openRefsPicker(() => { afterChange(); api.rerender(); }) }, tr('Открыть «Референсы»')) : null);
    // Whether the server plugin is there is known only after asking it; the line is corrected when the answer says no.
    if (plugin === null && s.apiType === 'novelai' && state.code !== 'textonly' && state.code !== 'model') {
        pluginAvailable().then((ok) => { if (!ok && line.isConnected) line.replaceWith(routeLine(api, false) || ''); }).catch(() => {});
    }
    return line;
}

function build(body, api) {
    const s = getSettings();
    const cn = charName();
    const refs = characterRefs(s, cn);
    body.append(h('p', { class: 'sbi-hint' }, tr('Портрет уходит в картинку, когда имя есть в её описании целиком. Несколько имён пишутся через запятую.')));
    const list = h('div', {});
    list.append(
        personRow({ who: tr('Герой'), slot: 'char', ref: refs.charRef, fallback: cn, api, body }),
        personRow({ who: tr('Я'), slot: 'user', ref: refs.userRef, fallback: userName(), api, body }));
    const owns = (npc) => Boolean(npc.id) && personHasThings(s.wardrobe, cn, npc.id);
    listedNpcs(refs, owns).forEach(({ npc, index }, n) => list.append(personRow({
        who: tr(`Ещё персонаж {0}`, n + 1), slot: 'npc', ref: npc, api, body, hasThings: owns(npc),
        onRemove: () => {
            const gone = removeNpc(refs, index);
            // Their clothes stay in the wardrobe as shared things; what they wore is forgotten with the row.
            const freed = gone?.id ? forgetPerson(s.wardrobe, cn, gone.id) : 0;
            if (freed) toast('info', tr(`Вещи этого персонажа остались в гардеробе как общие: {0}`, freed), 5000);
            save(); updateOutfitInjection(); afterChange(); api.rerender();
        },
    })));
    body.append(list, h('button', {
        type: 'button', class: 'menu_button sbi-btn full', onclick: () => {
            addNpc(refs); save(); api.rerender();
            const inputs = body.querySelectorAll('.sbi-person input[type="text"]');
            inputs[inputs.length - 1]?.focus();
        },
    }, tr('＋ Добавить ещё кого-то')));
    if (!cn) body.append(h('p', { class: 'sbi-hint' }, tr('Чат не открыт: это общие портреты. У каждого персонажа свои.')));
    const line = routeLine(api);
    if (line) body.append(line);
}

export function openCharacters(onchange = null) {
    if (onchange) afterChange = onchange;
    return openWindow({
        id: 'sable_images_characters', title: tr('Портреты'), build, help: windowHelp('portraits'), helpMore: () => openLibrary(windowPage('portraits')),
        actions: [{ icon: 'fa-users', label: tr('Сохранённые облики'), onclick: () => openLooks() }],
        onclose: () => {
            // Rows that lost both name and picture are dropped when the window closes.
            const refs = characterRefs(getSettings(), charName());
            refs.npcReferences = refs.npcReferences.filter(n => !(n?.fresh && !String(n.name || '').trim() && !hasPicture(n) && !cleanLook(n.look)));
            save(); updateOutfitInjection(); afterChange();
        },
    });
}
