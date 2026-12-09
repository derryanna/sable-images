// The little helper: a first-start guide in the panel, a «?» in the windows. Pure.
// Every line is a fixed text in both languages: no model is asked, nothing is written into the chat, nothing costs.

import { tr } from './i18n.js';
import { connectionSummary } from './summaries.js';
import { nextStep } from './check.js';

export const HELPER_STEPS = 5;
/** `settings.helper`: '' = shown until the first picture, 'off' = the person closed it, 'on' = the person asked for it again. */
export const HELPER_STATES = Object.freeze(['', 'on', 'off']);

export const helperState = (settings = {}) => (HELPER_STATES.includes(settings.helper) ? settings.helper : '');

/** Is the guide on screen: until the first picture by itself, and for as long as the person wants after asking for it again. */
export function helperShown(settings = {}) {
    const state = helperState(settings);
    if (state === 'on') return true;
    if (state === 'off') return false;
    return settings.drewOnce !== true;
}

/** The mood of the face on each step. */
export const stepMood = (step) => (step === 1 || step === 2 ? 'think' : 'hello');

export function stepTitle(step) {
    return [
        tr('Привет! Сначала: чем рисуем?'),
        tr('Пресет просит картинки?'),
        tr('Кто описывает одежду?'),
        tr('Где что'),
        tr('Вот и всё. Напишите персонажу!'),
    ][step] || '';
}

/**
 * Step 1: what is chosen for drawing, and what is known about it. `check` = the last «Проверить» result for this
 * very connection or null. { chosen, status, tone: 'warn' | 'todo' | 'ready' }
 */
export function drawsLine(settings = {}, check = null) {
    const chosen = tr(`Сейчас выбрано: {0}.`, connectionSummary(settings));
    // A picture already drawn says more than any check; nextStep keeps quiet then, so the words are the helper's own.
    const step = nextStep(settings, { check, drew: false });
    if (step.tone === 'ready') return { chosen, tone: 'ready', status: check?.text || step.text };
    return { chosen, tone: step.tone, status: step.text };
}

/**
 * Step 3: the one-tap choices. `profiles` = the tavern's connection profiles [{ id, name, cc }], `selectedId` = the
 * one the chat uses now, `trackersId` = the one chosen in Sable Trackers. Only a profile that exists and can be
 * used (Chat Completion) is offered; nothing is ever chosen without the tap. [{ kind: 'chat' | 'trackers', id, label }]
 */
export function profileShortcuts({ profiles = [], selectedId = '', trackersId = '' } = {}) {
    const usable = (id) => (id ? profiles.find(p => p.id === id && p.cc) : null);
    const out = [];
    const chat = usable(selectedId);
    if (chat) out.push({ kind: 'chat', id: chat.id, label: tr(`Как сейчас в чате · {0}`, chat.name) });
    const trackers = usable(trackersId);
    if (trackers) out.push({ kind: 'trackers', id: trackers.id, label: tr(`Как в Sable Trackers · {0}`, trackers.name) });
    return out;
}

/** Step 3: the line under the choices. */
export function describerLine(profiles = [], chosenId = '') {
    if (!profiles.length) return { ok: false, text: tr('В таверне пока нет профилей подключения: сохраните один в «Подключении API», и он появится здесь.') };
    const chosen = chosenId ? profiles.find(p => p.id === chosenId) : null;
    if (chosen) return { ok: true, text: `✓ ${chosen.name}` };
    return { ok: false, text: tr('Можно пропустить: вещи тогда добавляются без описания, пока не выберете.') };
}

/** Step 4: five places, each with the icon the person will look for (Font Awesome names; '' = no icon, a word instead). */
export function whereLines() {
    return [
        { icon: 'fa-shirt', text: tr('в строке чата: гардероб') },
        { icon: 'fa-user', text: tr('в шапке гардероба: портреты и сохранённые облики') },
        { icon: 'fa-rotate', text: tr('на картинке: нарисовать её заново') },
        { icon: 'fa-expand', text: tr('нажатие на картинку: во весь экран') },
        { icon: 'fa-circle-question', text: tr('в шапке любого окна: я расскажу, что там') },
    ];
}

/** The «?» of a window: three or four lines about it. [] for a window that has none. */
export function windowHelp(id) {
    switch (id) {
        case 'wardrobe': return [
            tr('Нажатие на вещь: надеть или снять.'),
            tr('＋ добавляет фото, ✎ рисует вещь по словам.'),
            tr('⋯ на вещи: описание, теги, чья она, фото.'),
            tr('Вкладки: это люди. Надетое уходит в картинки, где человек назван.'),
        ];
        case 'portraits': return [
            tr('Портрет уходит в картинку, когда человек назван в её описании.'),
            tr('Нажатие на квадрат: выбрать фото. ⋯ в строке: нарисовать по словам, обрезать, облики.'),
            tr('Имена пишутся через запятую, как в чате: по ним человек ищется в описании.'),
            tr('Галочка «слать» выключает портрет и не удаляет его. Внизу окна написано, уходят ли портреты сейчас.'),
        ];
        case 'styles': return [
            tr('«Мои»: нажатие включает строку, второе выключает. ★ держит её наверху.'),
            tr('«Галерея»: нажатие примеряет стиль на следующие картинки, «Оставить» забирает его в «Мои».'),
            tr('＋ в шапке добавляет свой, ⋯ в шапке: импорт, экспорт, стиль из картинки.'),
        ];
        case 'negatives': return [
            tr('Негатив: чего на картинке быть не должно.'),
            tr('Нажатие включает строку, второе выключает. ★ держит её наверху.'),
            tr('＋ в шапке добавляет свой, ⋯ в строке: изменить, копия, удалить.'),
        ];
        case 'textstyles': return [
            tr('«Мои»: нажатие включает стиль, второе выключает (тогда стиль берётся из блока).'),
            tr('«Готовые»: каталог с картинками. «Взять» сохраняет стиль и включает его.'),
            tr('＋ в шапке: свой стиль словами.'),
        ];
        case 'draw': return [
            tr('Напишите, что нарисовать. Уходят только эти слова: без чата, портретов и одежды.'),
            tr('Каждая попытка тратится, даже если вы её не взяли.'),
            tr('Под картинкой лежат последние попытки: нажмите на маленькую, чтобы выбрать её.'),
            tr('Сохраняется только то, что вы взяли кнопкой «Взять картинку».'),
        ];
        default: return [];
    }
}
