// Tags by occasion in the wardrobe window: the chips that put them on an item, and the filter chip.
// The rules live in ../core/wardrobe-tags.js. Tags are for the person only; nothing here reaches a model.

import { h, chip, openWindow, openMenu } from './dom.js';
import { askText, toast } from '../st/host.js';
import { tagLabel, hasTag, toggleTag, normalizeTag, allTags } from '../core/wardrobe-tags.js';
import { tr } from '../core/i18n.js';

/**
 * Chips that put tags on `holder.tags` (an item, or a draft of one) and take them off, with «＋ свой тег» at the end.
 * `pool` = the tags offered; an own tag made here joins it. The row repaints itself, so the window around it stays as it is.
 */
export function tagChips(holder, pool, onchange = null) {
    const box = h('div', { class: 'sbi-chips' });
    const flip = (key) => { toggleTag(holder, key); onchange?.(); paint(); };
    const own = async () => {
        const key = normalizeTag(await askText(tr('Название своего тега:'), ''), pool);
        if (!key) return;
        if (!pool.includes(key)) pool.push(key);
        if (!hasTag(holder, key)) toggleTag(holder, key);
        onchange?.(); paint();
    };
    function paint() {
        box.replaceChildren(...pool.map(key => chip(tagLabel(key), hasTag(holder, key), () => flip(key))),
            h('button', { type: 'button', class: 'menu_button sbi-chip sbi-owntag', onclick: own }, tr('＋ свой тег')));
    }
    paint();
    return box;
}

/** The window «Теги · name» for one item. Every tap is kept at once (`onchange`); resolves when the window closes. */
export function askTags(item, items, onchange) {
    return new Promise((resolve) => {
        const chips = tagChips(item, allTags(items), onchange);
        openWindow({
            id: 'sable_images_ask', title: tr(`Теги · {0}`, item.name || tr('вещь')),
            build: (body, api) => {
                body.append(h('p', { class: 'sbi-hint' }, tr('Тап ставит тег или снимает его. У вещи их может быть несколько или ни одного.')), chips,
                    h('p', { class: 'sbi-hint' }, tr('Теги только для вас: в описание и в модель они не попадают.')),
                    h('div', { class: 'sbi-actions' }, h('button', { type: 'button', class: 'menu_button sbi-btn', onclick: () => api.close() }, tr('Готово'))));
            },
            onclose: () => resolve(),
        });
    });
}

/**
 * The chip at the end of the sections row. Without a tag chosen a tap opens the list of the tags in use, with a count
 * each; with one chosen the chip carries its name and a tap takes it off. `used` = [{ key, label, count }].
 */
export function tagFilterChip(current, used, onpick) {
    const label = current ? tagLabel(current) : '';
    return h('button', {
        type: 'button', class: `menu_button sbi-chip sbi-tagchip${current ? ' on' : ''}`, 'aria-pressed': current ? 'true' : 'false',
        'aria-label': current ? tr(`Убрать тег: {0}`, label) : tr('Выбрать тег'), title: current ? tr(`Убрать тег: {0}`, label) : tr('Выбрать тег'),
        onclick: (e) => {
            if (current) { onpick(''); return; }
            if (!used.length) { toast('info', tr('Тегов пока нет. Дайте вещи тег: ⋯ → «Теги».'), 5000); return; }
            openMenu(e.currentTarget, used.map(t => ({ label: `${t.label} · ${t.count}`, onclick: () => onpick(t.key) })));
        },
    }, h('i', { class: 'fa-solid fa-tag', 'aria-hidden': 'true' }), current ? `${label} ✕` : tr('Тег'));
}
