// Saved looks: people with several pictures each. Opened from a portrait row to pick one, or from the window's
// header to tidy the whole list. The data and its rules are in ../core/looks.js.

import { h, openWindow, openMenu } from './dom.js';
import { getSettings, save, toast, askText, confirmBox } from '../st/host.js';
import { askCrop } from './crop.js';
import { isWhole } from '../core/crop.js';
import { savedPeople, looksOf, labelLook, repathLook, deleteLook, deletePerson, renamePerson, mergePeople } from '../core/looks.js';
import { plural } from '../core/summaries.js';
import { savePortrait, portraitDataUrl } from './portrait-files.js';
import { openViewer } from './viewer.js';
import { tr } from '../core/i18n.js';

export const personTitle = (person) => String(person?.names || '').trim() || tr('Без имени');

async function cropLook(person, look, done) {
    const dataUrl = await portraitDataUrl({ imagePath: look.path });
    if (!dataUrl) { toast('warning', tr('Этот портрет не открылся')); return; }
    const box = await askCrop(dataUrl, { title: tr('Обрезать'), hint: tr('Потяните за угол рамки. В облике останется только то, что внутри.'), button: tr('Обрезать') });
    if (!box || isWhole(box)) return;
    try {
        // A new file for this look only: a row or another look that shows the old picture keeps it.
        repathLook(getSettings(), person.id, look.id, await savePortrait(dataUrl, person.names, box));
        done();
    } catch (e) { toast('error', tr(`Не получилось обрезать: {0}`, e.message), 6000); }
}

function lookMenu(person, look, done) {
    const s = getSettings();
    return [
        { label: tr('Посмотреть фото'), onclick: () => openViewer({ items: [{ src: look.path, caption: [personTitle(person), look.label].filter(Boolean).join(' · ') }] }) },
        {
            label: tr('Подпись'), onclick: async () => {
                const text = await askText(tr('Короткая подпись облика. Её видите только вы, в модель она не уходит.'), look.label || '');
                if (text === null) return;
                labelLook(s, person.id, look.id, text); done();
            },
        },
        { label: tr('Обрезать'), onclick: () => cropLook(person, look, done) },
        {
            label: tr('Удалить облик'), danger: true, onclick: async () => {
                if (!(await confirmBox(tr(`Удалить облик «{0}» у «{1}»? Портреты, где стоит эта картинка, останутся.`, look.label || '—', personTitle(person))))) return;
                deleteLook(s, person.id, look.id); done();
            },
        },
    ];
}

function personMenu(person, people, done, anchor) {
    const s = getSettings();
    const others = people.filter(p => p !== person);
    return [
        {
            label: tr('Имена'), onclick: async () => {
                const text = await askText(tr('Имена этого человека через запятую. Они переходят в строку вместе с обликом.'), person.names || '');
                if (text === null) return;
                renamePerson(s, person.id, text); done();
            },
        },
        others.length ? {
            label: tr('Объединить с…'), onclick: () => openMenu(anchor, others.map(o => ({
                label: personTitle(o), onclick: async () => {
                    if (!(await confirmBox(tr(`Объединить «{0}» с «{1}»? Облики и имена сложатся, разделить обратно нельзя.`, personTitle(person), personTitle(o))))) return;
                    mergePeople(s, person.id, o.id); done();
                },
            }))),
        } : null,
        {
            label: tr('Удалить со всеми обликами'), danger: true, onclick: async () => {
                if (!(await confirmBox(tr(`Удалить «{0}» и все сохранённые облики? Портреты, где стоят эти картинки, останутся.`, personTitle(person))))) return;
                deletePerson(s, person.id); done();
            },
        },
    ];
}

/**
 * The saved looks. `pick` = { who, onpick(person, look) }: a tap on a look hands it over and the window closes.
 * Without `pick` it is the whole list to tidy up: a tap on a look or on a person's ⋯ opens what can be done with it.
 */
export function openLooks({ pick = null, onchange = () => {} } = {}) {
    const build = (body, api) => {
        const people = savedPeople(getSettings());
        const done = () => { save(); onchange(); api.rerender(); };
        if (!people.length) {
            body.append(h('p', { class: 'sbi-hint' }, tr('Пока пусто. Поставьте портрет в строку и выберите у неё ⋯ → «Сохранить как облик»: потом он ставится в любую строку в пару касаний.')));
            return;
        }
        body.append(h('p', { class: 'sbi-hint' }, pick
            ? tr('Нажмите на облик: картинка и имена перейдут в строку.')
            : tr('Все, кого вы сохранили. Нажмите на облик или на ⋯ у человека.')));
        for (const person of people) {
            const looks = looksOf(person);
            body.append(h('div', { class: 'sbi-lookperson' },
                h('div', { class: 'sbi-lookhead' },
                    h('b', { title: personTitle(person) }, personTitle(person)),
                    h('span', { class: 'sbi-who' }, `${looks.length} ${plural(looks.length, tr('облик'), tr('облика'), tr('обликов'))}`),
                    pick ? null : h('button', { type: 'button', class: 'menu_button sbi-btn ghost icon', 'aria-label': tr(`Ещё: {0}`, personTitle(person)), onclick: (e) => openMenu(e.currentTarget, personMenu(person, people, done, e.currentTarget)) }, '⋯')),
                h('div', { class: 'sbi-grid sbi-grid4' }, looks.map(look => {
                    const pic = h('span', { class: 'sbi-pic' }, h('img', { src: look.path, alt: '', loading: 'lazy', onerror: (e) => { e.target.replaceWith('?'); } }));
                    return h('button', {
                        type: 'button', class: 'sbi-item', title: look.label || '', 'aria-label': tr(`Облик: {0}`, [personTitle(person), look.label].filter(Boolean).join(' · ')),
                        onclick: (e) => { if (pick) { api.close(); pick.onpick(person, look); } else openMenu(e.currentTarget, lookMenu(person, look, done)); },
                    }, pic, h('span', { class: 'sbi-nm' }, look.label || '—'));
                }))));
        }
    };
    return openWindow({ id: 'sable_images_looks', title: pick ? tr(`Облик для строки «{0}»`, pick.who) : tr('Сохранённые облики'), build });
}
