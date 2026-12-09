// Screen 3: portraits. The character and the person are two compact rows; others are added one at a time.

import { h, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, charName, userName } from '../st/host.js';
import { pickFile, blobToDataUrl, resizeToBase64, uploadImage, fileExists } from '../st/files.js';
import { characterRefs, listedNpcs, addNpc, removeNpc } from '../core/refs.js';
import { sha256Hex, knownRefPath, rememberRefPath, forgetRefPath } from '../core/portraits.js';
import { hasPicture } from '../core/names.js';

let afterChange = () => {};

function refSrc(ref) {
    if (ref?.imagePath) return ref.imagePath;
    const b = ref?.imageBase64 || ref?.imageData;
    return b ? `data:image/jpeg;base64,${b}` : '';
}

async function uploadPortrait(ref, label, api) {
    const file = await pickFile('image/*');
    if (!file) return;
    try {
        const bytes = await file.arrayBuffer();
        const s = getSettings();
        // The same picture picked again: reuse the file already saved for these bytes, while the server still has it.
        const hash = await sha256Hex(bytes);
        let path = knownRefPath(s.refHashMap, hash);
        if (path && !(await fileExists(path))) { forgetRefPath(s, hash); path = ''; }
        if (!path) {
            const base64 = await resizeToBase64(await blobToDataUrl(new Blob([bytes], { type: file.type || 'image/png' })), 768, 'image/jpeg', 0.85);
            const safe = String(label || 'ref').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40) || 'ref';
            path = await uploadImage({ base64, format: 'jpeg', folder: 'iig_refs', filename: `iig_ref_${safe}_${Date.now()}` });
        }
        rememberRefPath(s, hash, path);
        ref.imagePath = path;
        ref.imageBase64 = '';
        delete ref.fresh;
        save(); afterChange(); api.rerender();
    } catch (e) { toast('error', `Портрет не сохранился: ${e.message}`, 6000); }
}

function personRow({ who, ref, placeholder, sendKey, onRemove, api }) {
    const s = getSettings();
    const src = refSrc(ref);
    const off = sendKey && s[sendKey] === false;
    const menu = [
        { label: src ? 'Заменить портрет' : 'Загрузить портрет', onclick: () => uploadPortrait(ref, ref.name || who, api) },
        // The file stays on disk: other characters and saved looks may use the same picture.
        src ? { label: 'Убрать портрет', onclick: () => { ref.imagePath = ''; ref.imageBase64 = ''; delete ref.imageData; save(); afterChange(); api.rerender(); } } : null,
        sendKey && src ? { label: off ? 'Отправлять портрет' : 'Не отправлять портрет', onclick: () => { s[sendKey] = off; save(); api.rerender(); } } : null,
        onRemove ? { label: 'Удалить строку', danger: true, onclick: onRemove } : null,
    ];
    return h('div', { class: 'sbi-person' },
        h('button', { type: 'button', class: `sbi-ava${off ? ' off' : ''}`, 'aria-label': src ? `Заменить портрет: ${who}` : `Загрузить портрет: ${who}`, title: off ? 'Портрет не отправляется' : '', onclick: () => uploadPortrait(ref, ref.name || who, api) },
            src ? h('img', { src, alt: '' }) : '＋'),
        h('div', {}, h('div', { class: 'sbi-who' }, off ? `${who} · портрет не отправляется` : who),
            h('input', {
                class: 'text_pole sbi-in', type: 'text', value: ref.name || '', placeholder, 'aria-label': `Имена: ${who}`, autocomplete: 'off',
                oninput: (e) => { ref.name = e.target.value; if (ref.name.trim()) delete ref.fresh; save(); },
                onchange: () => afterChange(),
            })),
        h('button', { type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': `Ещё: ${who}`, onclick: (e) => openMenu(e.currentTarget, menu) }, '⋯'));
}

function build(body, api) {
    const s = getSettings();
    const cn = charName();
    const refs = characterRefs(s, cn);
    body.append(h('p', { class: 'sbi-hint' }, 'Портрет уходит в картинку, когда имя есть в её описании. Несколько имён через запятую.'));
    const list = h('div', {});
    list.append(
        personRow({ who: 'Герой', ref: refs.charRef, placeholder: cn || 'имя, как в чате', sendKey: 'sendCharAvatar', api }),
        personRow({ who: 'Я', ref: refs.userRef, placeholder: userName() || 'имя, как в чате', sendKey: 'sendUserAvatar', api }));
    listedNpcs(refs).forEach(({ npc, index }, n) => list.append(personRow({
        who: `Ещё персонаж ${n + 1}`, ref: npc, placeholder: 'имя, как в чате', api,
        onRemove: () => { removeNpc(refs, index); save(); afterChange(); api.rerender(); },
    })));
    body.append(list, h('button', {
        type: 'button', class: 'menu_button sbi-btn full', onclick: () => {
            addNpc(refs); save(); api.rerender();
            const inputs = body.querySelectorAll('.sbi-person input');
            inputs[inputs.length - 1]?.focus();
        },
    }, '＋ Добавить ещё кого-то'));
    if (!cn) body.append(h('p', { class: 'sbi-hint' }, 'Чат не открыт: это общие портреты. У каждого персонажа свои.'));
    if (s.apiType === 'novelai') {
        body.append(h('p', { class: 'sbi-hint' }, 'NovelAI берёт портреты только как платные референсы на V5: «Картинка» → «Референсы».'));
    }
    // Rows that lost both name and picture are dropped when the window closes.
    void hasPicture;
}

export function openCharacters(onchange = null) {
    if (onchange) afterChange = onchange;
    return openWindow({
        id: 'sable_images_characters', title: 'Портреты', build,
        onclose: () => {
            const refs = characterRefs(getSettings(), charName());
            refs.npcReferences = refs.npcReferences.filter(n => !(n?.fresh && !String(n.name || '').trim() && !hasPicture(n)));
            save(); afterChange();
        },
    });
}
