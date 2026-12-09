// What «Проверить» found out, and the next step toward a first picture. Pure.

import { tr } from './i18n.js';
import { naiVia, connectionProblem, keyBinding } from './routes.js';

const NAI_TIERS = Object.freeze(['Paper', 'Tablet', 'Scroll', 'Opus']);

/**
 * The tavern's own NovelAI status call (POST /api/novelai/status) → what it says about the token.
 * `status` = its HTTP status (0 = no answer at all), `data` = its JSON. The tavern answers 400 when it holds no
 * token, and `{ error: true }` both for a token NovelAI turned down and for NovelAI not answering.
 * Only a 400 means «no token»: any other failure is the tavern not answering. And only an answer that names the
 * account's plan proves the token: an empty one proves nothing.
 *   { code: 'ok' | 'rejected' | 'missing' | 'unreachable' | 'unknown', text }
 */
export function naiTokenVerdict(status, data) {
    if (!status) return { code: 'unreachable', text: tr('Таверна не ответила на проверку токена NovelAI. Попробуйте ещё раз.') };
    if (status === 400) return { code: 'missing', text: tr('В таверне нет токена NovelAI. Вставьте его в API Connections → NovelAI и нажмите Connect.') };
    if (status < 200 || status >= 300) return { code: 'unreachable', text: tr(`Таверна не ответила на проверку токена NovelAI (ошибка {0}). Попробуйте ещё раз.`, status) };
    if (!data || typeof data !== 'object' || data.error) return { code: 'rejected', text: tr('NovelAI не принял токен или не ответил. Обновите токен в API Connections → NovelAI и нажмите Connect.') };
    if (data.tier === undefined || data.tier === null) return { code: 'unknown', text: tr('Таверна ответила без данных об аккаунте NovelAI: принят ли токен, неизвестно. Попробуйте ещё раз.') };
    const tier = NAI_TIERS[data.tier] ?? (data.tier ?? '?');
    const left = data.trainingStepsLeft || {};
    const anlas = (Number(left.fixedTrainingStepsLeft) || 0) + (Number(left.purchasedTrainingSteps) || 0);
    return { code: 'ok', text: tr(`Токен NovelAI принят. План: {0}, Anlas: {1}.`, tier, anlas) };
}

/** Naistera's model list (GET /api/models with the token): it carries `authenticated: true` for an accepted token. */
export function naisteraTokenVerdict(status, data) {
    if (!status) return { code: 'unreachable', text: tr('Naistera не ответила (сеть). Попробуйте позже.') };
    if (status < 200 || status >= 300 || !data || typeof data !== 'object') return { code: 'unreachable', text: tr(`Naistera ответила {0}`, status) };
    if (data.authenticated === true) return { code: 'ok', text: tr('Naistera отвечает, токен принят.') };
    return { code: 'rejected', text: tr('Naistera отвечает, но токен не принят. Проверьте поле «Ключ».') };
}

/** The server plugin, said apart from the token: it decides vibes, separate characters and references, not the login. */
export function pluginLine(present) {
    return present
        ? tr('Плагин nai-vibe на месте.')
        : tr('Плагина nai-vibe нет: картинки пойдут через таверну, без вайбов, раздельных персонажей и референсов.');
}

/**
 * A model list came back. A list is often open to everyone, so it proves that the address answers, not that the
 * key is good for drawing: the words say exactly that. { code: 'reachable', text }
 */
export function modelListVerdict(count) {
    return { code: 'reachable', text: tr(`Адрес отвечает, список моделей получен ({0}). Годится ли ключ, список не показывает: это покажет первая картинка.`, count) };
}

/**
 * Which connection a check result belongs to: a result for another route, address, key or model says nothing
 * about this one. The key itself is part of it (the value never leaves the page's memory), so a changed key
 * clears the old verdict.
 */
export function checkKey(settings = {}) {
    const sendsKey = !(settings.apiType === 'novelai' && naiVia(settings) === 'account');
    return `${keyBinding(settings)}|${String(settings.endpoint || '').trim()}|${sendsKey ? String(settings.apiKey || '').trim() : ''}|${settings.apiType === 'novelai' ? '' : String(settings.model || '')}`;
}

/** A starter text for the chat preset: the picture instruction this extension draws from. Goes to a model, so it is English. */
export function starterInstruction(apiType) {
    const prompt = apiType === 'novelai'
        ? 'English tags separated by commas: who is in the picture (by name), what they do, where, the light'
        : 'what is seen, in English: who (by name), what they do, where, the light';
    return [
        'When a moment of the scene is worth a picture, add one picture tag to your reply (no more than one per reply):',
        `<img data-iig-instruction='{"style":"the art style in a few words","prompt":"${prompt}","aspect_ratio":"2:3"}' src="[IMG:GEN]">`,
        'Keep the tag exactly in this shape: JSON in double quotes inside the single-quoted attribute, and no apostrophes anywhere inside it. aspect_ratio is 2:3, 3:2 or 1:1.',
    ].join('\n');
}

/**
 * The line under «Проверить»: what is still missing, or what to do once everything is set.
 *   { tone: 'warn' | 'todo' | 'ready', text, starter } · null when no line is needed.
 * `check` = the last check result for this very connection ({ code, text }) or null; `drew` = a picture was drawn before.
 */
export function nextStep(settings = {}, { check = null, drew = false } = {}) {
    if (drew) return null;
    const problem = connectionProblem(settings);
    if (problem) return { tone: 'warn', text: problem, starter: false };
    if (check && check.code !== 'ok' && check.code !== 'reachable') return { tone: 'warn', text: check.text, starter: false };
    if (!check) {
        const account = settings.apiType === 'novelai' && naiVia(settings) === 'account';
        return {
            tone: 'todo', starter: false,
            text: account
                ? tr('Дальше: нажмите «Проверить». Токен NovelAI берётся из таверны (API Connections → NovelAI → Connect).')
                : tr('Дальше: нажмите «Проверить», чтобы убедиться, что подключение отвечает.'),
        };
    }
    // Only what the check really showed is said: an accepted token, or just an address that answers.
    const lead = check.code === 'ok' ? tr('Подключение готово.') : tr('Адрес отвечает; ключ проверит первая картинка.');
    return {
        tone: 'ready', starter: true,
        text: `${lead} ${tr('Картинка рисуется, когда пресет чата пишет в ответе инструкцию картинки. Ваш пресет её не пишет: скопируйте пример и вставьте в него. Инструкции лежат в блоках ExtBlocks: включите галочку ExtBlocks наверху.')}`,
    };
}

/** One line for a batch of uploaded files: how many went in and which did not, with the reason. */
export function uploadSummary(done, failed = []) {
    const bad = failed.map(f => (f.why ? `${f.name} (${f.why})` : f.name)).join(', ');
    if (!failed.length) return { kind: 'success', text: tr(`Загружено: {0}`, done) };
    if (!done) return { kind: 'error', text: tr(`Не загрузилось: {0}`, bad) };
    return { kind: 'warning', text: tr(`Загружено: {0}. Не подошли: {1}`, done, bad) };
}
