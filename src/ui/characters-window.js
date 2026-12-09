// Screen 3: portraits. The character and the person are two compact rows; others are added one at a time.

import { h, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, charName, userName } from '../st/host.js';
import { pickFile, blobToDataUrl, resizeToBase64, uploadImage, fileExists, refBase64 } from '../st/files.js';
import { askCrop } from './crop.js';
import { isWhole } from '../core/crop.js';
import { pictureMimeOf } from '../core/wardrobe.js';
import { characterRefs, listedNpcs, addNpc, removeNpc } from '../core/refs.js';
import { sha256Hex, knownRefPath, rememberRefPath, forgetRefPath } from '../core/portraits.js';
import { hasPicture } from '../core/names.js';
import { openViewer } from './viewer.js';
import { tr } from '../core/i18n.js';

let afterChange = () => {};

function refSrc(ref) {
    if (ref?.imagePath) return ref.imagePath;
    const b = ref?.imageBase64 || ref?.imageData;
    return b ? `data:image/jpeg;base64,${b}` : '';
}

/** Shrink a picture (or the piece of it inside `box`) to portrait size and save it as a new file. Returns its path. */
async function savePortrait(dataUrl, label, box = null) {
    const base64 = await resizeToBase64(dataUrl, 768, 'image/jpeg', 0.85, box);
    const safe = String(label || 'ref').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'ref';
    return await uploadImage({ base64, format: 'jpeg', folder: 'iig_refs', filename: `iig_ref_${safe}_${Date.now()}` });
}

function setPortrait(ref, path, api) {
    ref.imagePath = path;
    ref.imageBase64 = '';
    delete ref.imageData;
    delete ref.fresh;
    save(); afterChange(); api.rerender();
}

async function uploadPortrait(ref, label, api) {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
        // Read the bytes now: on Android the picked file can expire while the frame is open.
        const bytes = await file.arrayBuffer();
        const dataUrl = await blobToDataUrl(new Blob([bytes], { type: file.type || 'image/png' }));
        const box = await askCrop(dataUrl, { title: tr('Портрет'), hint: tr('Что оставить? Потяните за угол рамки; не трогайте, и портрет уйдёт целиком.'), button: tr('Взять фото') });
        // Closed without the button: the slot stays as it was.
        if (!box) return;
        const s = getSettings();
        // The same whole picture picked again: reuse the file already saved for these bytes, while the server still has it.
        // A cut piece is always its own file: the saved one is found by the bytes of the original, whatever was cut from it.
        const hash = isWhole(box) ? await sha256Hex(bytes) : '';
        let path = knownRefPath(s.refHashMap, hash);
        if (path && !(await fileExists(path))) { forgetRefPath(s, hash); path = ''; }
        if (!path) path = await savePortrait(dataUrl, label, hash ? null : box);
        rememberRefPath(s, hash, path);
        setPortrait(ref, path, api);
    } catch (e) { toast('error', tr(`Портрет не сохранился: {0}`, e.message), 6000); }
}

/** Cut a portrait already in a slot: the piece becomes a new file for this slot only, the old file stays for whoever else uses it. */
async function cropPortrait(ref, label, api) {
    const before = await refBase64(ref);
    if (!before) { toast('warning', tr('Этот портрет не открылся')); return; }
    const dataUrl = `data:${pictureMimeOf(before) || 'image/jpeg'};base64,${before}`;
    const box = await askCrop(dataUrl, { title: tr('Обрезать'), hint: tr('Потяните за угол рамки. В портрете останется только то, что внутри.'), button: tr('Обрезать') });
    if (!box || isWhole(box)) return;
    try { setPortrait(ref, await savePortrait(dataUrl, label, box), api); }
    catch (e) { toast('error', tr(`Не получилось обрезать: {0}`, e.message), 6000); }
}

function personRow({ who, ref, placeholder, sendKey, onRemove, api }) {
    const s = getSettings();
    const src = refSrc(ref);
    const off = sendKey && s[sendKey] === false;
    const menu = [
        { label: src ? tr('Заменить портрет') : tr('Загрузить портрет'), onclick: () => uploadPortrait(ref, ref.name || who, api) },
        src ? { label: tr('Посмотреть фото'), onclick: () => openViewer({ items: [{ src, caption: ref.name || who }] }) } : null,
        src ? { label: tr('Обрезать'), onclick: () => cropPortrait(ref, ref.name || who, api) } : null,
        // The file stays on disk: other characters and saved looks may use the same picture.
        src ? { label: tr('Убрать портрет'), onclick: () => { ref.imagePath = ''; ref.imageBase64 = ''; delete ref.imageData; save(); afterChange(); api.rerender(); } } : null,
        sendKey && src ? { label: off ? tr('Отправлять портрет') : tr('Не отправлять портрет'), onclick: () => { s[sendKey] = off; save(); api.rerender(); } } : null,
        onRemove ? { label: tr('Удалить строку'), danger: true, onclick: onRemove } : null,
    ];
    return h('div', { class: 'sbi-person' },
        h('button', { type: 'button', class: `sbi-ava${off ? ' off' : ''}`, 'aria-label': src ? tr(`Заменить портрет: {0}`, who) : tr(`Загрузить портрет: {0}`, who), title: off ? tr('Портрет не отправляется') : '', onclick: () => uploadPortrait(ref, ref.name || who, api) },
            src ? h('img', { src, alt: '' }) : '＋'),
        h('div', {}, h('div', { class: 'sbi-who' }, off ? tr(`{0} · портрет не отправляется`, who) : who),
            h('input', {
                class: 'text_pole sbi-in', type: 'text', value: ref.name || '', placeholder, 'aria-label': tr(`Имена: {0}`, who), autocomplete: 'off',
                oninput: (e) => { ref.name = e.target.value; if (ref.name.trim()) delete ref.fresh; save(); },
                onchange: () => afterChange(),
            })),
        h('button', { type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, who), onclick: (e) => openMenu(e.currentTarget, menu) }, '⋯'));
}

function build(body, api) {
    const s = getSettings();
    const cn = charName();
    const refs = characterRefs(s, cn);
    body.append(h('p', { class: 'sbi-hint' }, tr('Портрет уходит в картинку, когда имя есть в её описании. Несколько имён через запятую.')));
    const list = h('div', {});
    list.append(
        personRow({ who: tr('Герой'), ref: refs.charRef, placeholder: cn || tr('имя, как в чате'), sendKey: 'sendCharAvatar', api }),
        personRow({ who: tr('Я'), ref: refs.userRef, placeholder: userName() || tr('имя, как в чате'), sendKey: 'sendUserAvatar', api }));
    listedNpcs(refs).forEach(({ npc, index }, n) => list.append(personRow({
        who: tr(`Ещё персонаж {0}`, n + 1), ref: npc, placeholder: tr('имя, как в чате'), api,
        onRemove: () => { removeNpc(refs, index); save(); afterChange(); api.rerender(); },
    })));
    body.append(list, h('button', {
        type: 'button', class: 'menu_button sbi-btn full', onclick: () => {
            addNpc(refs); save(); api.rerender();
            const inputs = body.querySelectorAll('.sbi-person input');
            inputs[inputs.length - 1]?.focus();
        },
    }, tr('＋ Добавить ещё кого-то')));
    if (!cn) body.append(h('p', { class: 'sbi-hint' }, tr('Чат не открыт: это общие портреты. У каждого персонажа свои.')));
    if (s.apiType === 'novelai') {
        body.append(h('p', { class: 'sbi-hint' }, tr('NovelAI берёт портреты только как платные референсы на V5: «Картинка» → «Референсы».')));
    }
    // Rows that lost both name and picture are dropped when the window closes.
    void hasPicture;
}

export function openCharacters(onchange = null) {
    if (onchange) afterChange = onchange;
    return openWindow({
        id: 'sable_images_characters', title: tr('Портреты'), build,
        onclose: () => {
            const refs = characterRefs(getSettings(), charName());
            refs.npcReferences = refs.npcReferences.filter(n => !(n?.fresh && !String(n.name || '').trim() && !hasPicture(n)));
            save(); afterChange();
        },
    });
}
