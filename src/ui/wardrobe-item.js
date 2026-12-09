// One wardrobe item: the «new item» form, the small questions about it, its picture and its description.
// The window that lists the items is ./wardrobe-window.js.

import { h, chip, openWindow } from './dom.js';
import { ctx, getSettings, toast, confirmBox, charName, userName, extraPeople } from '../st/host.js';
import { pickFile, blobToDataUrl, resizeToBase64, uploadImage, deleteImage, refBase64 } from '../st/files.js';
import * as W from '../core/wardrobe.js';
import { allTags } from '../core/wardrobe-tags.js';
import { slayImagePaths } from '../core/migrate.js';
import { describeOutfit, describeProblem } from '../engine/wardrobe-run.js';
import { cropStage, askCrop } from './crop.js';
import { isWhole } from '../core/crop.js';
import { tagChips } from './wardrobe-tags.js';
import { tr } from '../core/i18n.js';

/** Ask for the category of a picture with a small window; resolves with a key or null. */
export function askCategory(current = 'full') {
    return new Promise((resolve) => {
        let picked = null;
        openWindow({
            id: 'sable_images_ask', title: tr('Что это?'),
            build: (body, api) => {
                body.append(h('div', { class: 'sbi-chips' }, W.CAT_KEYS.map(k => chip(W.CATEGORIES[k], k === current, () => { picked = k; api.close(); }))));
            },
            onclose: () => resolve(picked),
        });
    });
}

/**
 * One window for a new picture: which piece of it to keep, its name, what it is, whose it is and its tags.
 * `card` = details that came inside the file (a shared item): they fill the form, and its description is shown
 * to be read before it is saved, because it ends up in the note for the chat model.
 * Resolves with { category, owner, box, name, tags, description } (box = the frame in shares of the picture) or null when closed.
 */
export function askNewItem({ category, owner, dataUrl, fileStem = '', card = null }) {
    return new Promise((resolve) => {
        let cat = card?.category || category, whose = owner, done = false;
        // Made once: the window is built again on every chip tap and the frame, the typed name and the tags must stay as the person left them.
        const crop = cropStage(dataUrl);
        // Not focused by itself: on a phone the keyboard would cover the picture.
        const name = h('input', { class: 'text_pole sbi-in', type: 'text', value: card?.name || fileStem, 'aria-label': tr('Название'), autocomplete: 'off', maxLength: 80 });
        const text = card?.description ? h('textarea', { class: 'text_pole sbi-in', rows: 4, value: card.description, 'aria-label': tr('Описание из файла') }) : null;
        const draft = { tags: [...(card?.tags || [])] };
        const tags = tagChips(draft, allTags(getSettings().wardrobe.items, draft.tags));
        openWindow({
            id: 'sable_images_ask', title: tr('Новая вещь'),
            // The same «save» in the title row: on a phone the button under the form is below the screen's edge.
            actions: [{ icon: 'fa-check', label: tr('Сохранить'), onclick: (api) => { done = true; api.close(); } }],
            build: (body, api) => {
                body.append(
                    h('p', { class: 'sbi-hint' }, tr('Что оставить? Потяните за угол рамки; не трогайте, и вещь уйдёт целиком.')),
                    crop.el,
                    h('p', { class: 'sbi-hint' }, tr('Название:')),
                    name,
                    // A native append: a list is spread, and nothing at all goes in when the file brought no description.
                    ...(text ? [h('p', { class: 'sbi-hint' }, tr('Описание пришло в файле. Оно попадёт в заметку для модели чата: прочитайте и поправьте, если нужно.')), text] : []),
                    h('p', { class: 'sbi-hint' }, tr('Что это?')),
                    h('div', { class: 'sbi-chips' }, W.CAT_KEYS.map(k => chip(W.CATEGORIES[k], k === cat, () => { cat = k; api.rerender(); }))),
                    h('p', { class: 'sbi-hint' }, tr('Чья?')),
                    h('div', { class: 'sbi-chips' }, W.ownerChoices({ owner: whose }, { charName: charName(), userName: userName(), people: extraPeople() }).map(c => chip(c.label, c.on, () => { whose = c.value; api.rerender(); }))),
                    h('p', { class: 'sbi-hint' }, tr('Теги, если нужны (только для вас):')),
                    tags,
                    h('div', { class: 'sbi-actions' }, h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => { done = true; api.close(); } }, tr('Сохранить'))));
            },
            onclose: () => resolve(done ? { category: cat, owner: whose, box: crop.box(), name: name.value.trim(), tags: draft.tags, description: text ? text.value.trim() : '' } : null),
        });
    });
}

/** Ask whose an item is; resolves with the owner value ('' = shared) or null. */
export function askOwner(item) {
    return new Promise((resolve) => {
        let picked = null;
        openWindow({
            id: 'sable_images_ask', title: tr('Чья вещь?'),
            build: (body, api) => {
                body.append(h('div', { class: 'sbi-chips' }, W.ownerChoices(item, { charName: charName(), userName: userName(), people: extraPeople() }).map(c => chip(c.label, c.on, () => { picked = c.value; api.close(); }))),
                    h('p', { class: 'sbi-hint' }, tr('Общая вещь видна у всех. Своя видна только на вкладке хозяина.')));
            },
            onclose: () => resolve(picked),
        });
    });
}

/** Before wearing an item with no description: «describe it now» / «wear it anyway». Resolves 'describe', 'wear' or null. */
export function askDescribeFirst(item) {
    return new Promise((resolve) => {
        let picked = null;
        const pick = (v, api) => { picked = v; api.close(); };
        openWindow({
            id: 'sable_images_ask', title: tr('У вещи нет описания'),
            build: (body, api) => {
                body.append(h('p', { class: 'sbi-hint' }, tr(`Без описания «{0}» не попадёт в заметку для модели чата.`, item.name || tr('вещь'))),
                    h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => pick('describe', api) }, tr('Описать сейчас')),
                    h('button', { type: 'button', class: 'menu_button sbi-btn full', onclick: () => pick('wear', api) }, tr('Надеть так')));
            },
            onclose: () => resolve(picked),
        });
    });
}

/** The model's text for an item's picture, written nowhere: { text, name } or null when it failed. */
export async function draftDescription(item, { silent = false } = {}) {
    const base64 = await refBase64(item);
    if (!base64) { if (!silent) toast('warning', tr('Картинка этой вещи не открылась')); return null; }
    return (await describeOutfit(base64, item.category)) || null;
}

/** Describe an item from its picture. Returns the model's suggested name ('' when none), or null when it failed. */
export async function describeItem(item, opts = {}) {
    const answer = await draftDescription(item, opts);
    if (!answer) return null;
    item.description = answer.text;
    return answer.name || '';
}

/** A file name the server takes, from an item's name. */
export const safeFileStem = (name) => (name || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 40);

/**
 * Give an item a new picture file made from (a piece of) a picture. The item changes only after the upload worked,
 * so a failure leaves the old picture and whatever wears it as they were. Returns the old file's path when it may
 * be deleted (this extension wrote it for this item and nothing else points at it), else ''.
 */
async function putPicture(item, dataUrl, box) {
    const w = getSettings().wardrobe;
    const base64 = await resizeToBase64(dataUrl, w.maxDimension || 512, 'image/png', undefined, box);
    const imagePath = await uploadImage({ base64, format: 'png', folder: 'wardrobe_refs', filename: `wardrobe_${safeFileStem(item.name)}_${Date.now()}` });
    const oldPath = W.mayDeleteItemFile(w, item, slayImagePaths(ctx().extensionSettings)) ? W.canonicalWardrobePath(item.imagePath) : '';
    W.setItemPicture(item, imagePath);
    return oldPath;
}

/** After the picture changed: offer a new description, when a model for descriptions is chosen; otherwise the old text simply stays. */
async function offerRedescribe(item, question, done) {
    if (describeProblem(getSettings())) return;
    if (!(await confirmBox(question))) return;
    if ((await describeItem(item)) === null) return;
    done(); toast('success', tr('Описание обновлено'), 2000);
}

/** Cut a wardrobe item's picture down to a piece of it: a new file takes the place of the old one. `done` = keep and redraw. */
export async function cropItem(item, done) {
    const before = await refBase64(item);
    if (!before) { toast('warning', tr('Картинка этой вещи не открылась')); return; }
    const dataUrl = `data:${W.pictureMimeOf(before) || 'image/png'};base64,${before}`;
    const box = await askCrop(dataUrl, { title: tr('Обрезать'), hint: tr('Потяните за угол рамки. В гардеробе останется только то, что внутри.'), button: tr('Обрезать') });
    if (!box || isWhole(box)) return;
    try {
        const oldPath = await putPicture(item, dataUrl, box);
        done();
        if (oldPath) await deleteImage(oldPath);
    } catch (e) { toast('error', tr(`Не получилось обрезать: {0}`, e.message), 6000); return; }
    await offerRedescribe(item, tr(`Описать «{0}» заново по обрезанной картинке?`, item.name || tr('вещь')), done);
}

/** Another photo for the same item: its name, description, tags, owner and whoever wears it stay. */
export async function replacePhoto(item, done) {
    const file = await pickFile('image/*');
    if (!file) return;
    let dataUrl;
    try { dataUrl = await blobToDataUrl(file); } catch { toast('error', tr('Файл не прочитался: выберите его ещё раз'), 6000); return; }
    const box = await askCrop(dataUrl, { title: tr('Заменить фото'), hint: tr('Что оставить? Потяните за угол рамки; не трогайте, и картинка уйдёт целиком. Название, описание и теги вещи останутся.'), button: tr('Заменить') });
    if (!box) return;
    try {
        const oldPath = await putPicture(item, dataUrl, box);
        done();
        if (oldPath) await deleteImage(oldPath);
    } catch (e) { toast('error', tr(`Не получилось заменить фото: {0}`, e.message), 6000); return; }
    await offerRedescribe(item, tr(`Описать «{0}» заново по новой картинке?`, item.name || tr('вещь')), done);
}
