// «Блоки для кнопки»: which of the person's ExtBlocks blocks the «Нарисовать» menu shows, under which names, and
// whether a block's words are shown before the draw.

import { ctx, getSettings, save } from '../st/host.js';
import { extBlocksOn, extBlocksList, drawButtonSettings, blockShown, setBlockChoice } from '../core/draw-button.js';
import { h, openWindow, switchRow } from './dom.js';
import { tr } from '../core/i18n.js';

const WINDOW_ID = 'sable_images_drawblocks';
let onchange = () => {};
/** The bar under the last reply follows every change made here. */
export const setDrawBlocksListener = (fn) => { onchange = fn; };

export function openDrawBlocks() {
    return openWindow({
        id: WINDOW_ID, title: tr('Блоки для кнопки'),
        help: [
            tr('Кнопка «Нарисовать» стоит под последним ответом и рисует только по нажатию.'),
            tr('В её меню ваши блоки из ExtBlocks. Блок пишет сам ExtBlocks, своим пресетом.'),
            tr('Блок можно держать выключенным в ExtBlocks: кнопка запускает и выключенный.'),
        ],
        build(body) {
            const c = ctx();
            const s = getSettings(), cfg = drawButtonSettings(s);
            const on = extBlocksOn(c.extensionSettings);
            const blocks = on ? extBlocksList(c.extensionSettings, c.characterId !== undefined ? c.characters?.[c.characterId] : null) : [];
            const changed = () => { save(); onchange(); };
            body.append(
                switchRow(tr('Кнопка «Нарисовать» под последним ответом'), cfg.on, (v) => { cfg.on = v; changed(); }),
                switchRow(tr('Показывать описание перед рисованием'), cfg.preview, (v) => { cfg.preview = v; changed(); }),
                h('p', { class: 'sbi-hint' }, tr('Блок написал описание, вы его видите и можете поправить или отменить. Картинка рисуется только после «Рисовать».')));
            if (!on) { body.append(h('p', { class: 'sbi-hint warn' }, tr('ExtBlocks не установлен или выключен: кнопке нечего запускать.'))); return; }
            if (!blocks.length) { body.append(h('p', { class: 'sbi-hint warn' }, tr('В ExtBlocks пока нет блоков, которые пишет модель.'))); return; }
            body.append(h('div', { class: 'sbi-drawpick' }, blocks.map(block => {
                const tick = h('input', { type: 'checkbox', checked: blockShown(block, cfg), 'aria-label': block.name, onchange: () => { setBlockChoice(cfg, block, { show: tick.checked }); changed(); } });
                const label = h('input', { type: 'text', class: 'text_pole sbi-in', maxLength: 40, value: cfg.blocks[block.name]?.label || '', placeholder: tr('своё название'), 'aria-label': tr(`Своё название для {0}`, block.name),
                    oninput: () => { setBlockChoice(cfg, block, { label: label.value }); changed(); } });
                return h('div', { class: 'sbi-drawrow' }, tick,
                    h('div', { class: 'sbi-drawname' }, h('span', {}, block.name), h('small', {}, block.picture ? tr('пишет картинку') : tr('не картинка'))), label);
            })));
            body.append(h('p', { class: 'sbi-hint' }, tr('Список берётся из вашего ExtBlocks. Галочки сначала стоят у блоков, которые пишут картинку. Без единой галочки кнопки нет.')));
        },
    });
}
