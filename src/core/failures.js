// Why a picture did not come out, as a short code, and what to do about it. Pure.
// Only the code is stored with a failed picture: a service's own answer and anything private stay out of the chat.

import { tr } from './i18n.js';

export const FAILURE_CODES = Object.freeze(['setup', 'key', 'paid', 'rate', 'busy', 'timeout', 'network', 'refused', 'noimage', 'save', 'stopped', 'unknown']);

/** An error that already knows its code. */
export const failure = (message, code) => Object.assign(new Error(message), { code });

const STATUS = { 401: 'key', 403: 'key', 402: 'paid', 408: 'timeout', 429: 'rate' };

/**
 * The code for a failed draw. `error.code` (set where the cause is known for sure) wins; then the HTTP status in the
 * message («… (429): …»); then a few plain words services and browsers use.
 */
export function failureCode(error) {
    if (FAILURE_CODES.includes(error?.code)) return error.code;
    const text = String(error?.message ?? error ?? '');
    const status = Number(text.match(/\((\d{3})\)(?:\s*:|\s*$)/)?.[1] || text.match(/\bHTTP (\d{3})\b/)?.[1] || 0);
    const low = text.toLowerCase();
    if (/timed out|timeout/.test(low)) return 'timeout';
    if (/failed to fetch|network ?error|networkerror|load failed|cors|econn|enotfound/.test(low)) return 'network';
    // A refusal usually arrives as a 400 or inside a 200: the words say more than the number.
    if (/content[ _-]?policy|safety|moderat|prohibited|blocked|nsfw|refus/.test(low)) return 'refused';
    if (STATUS[status]) return STATUS[status];
    if (status >= 500) return 'busy';
    if (/unauthori[sz]ed|invalid (api )?key|invalid token/.test(low)) return 'key';
    if (/quota|insufficient|billing|credit|anlas/.test(low)) return 'paid';
    if (/overloaded|unavailable|bad gateway/.test(low)) return 'busy';
    return 'unknown';
}

/**
 * A service's answer to a failed request, as a short text that is safe to show and to log: the reason field of a
 * JSON answer (or the start of a plain text), one line, at most 160 characters, never a page of markup, and with
 * every given secret (the key that was sent) and anything that looks like a key cut out.
 */
export function safeServiceText(body, secrets = []) {
    let text = String(body ?? '').trim();
    if (!text) return '';
    try {
        const j = JSON.parse(text);
        const pick = (v) => (typeof v === 'string' ? v : v && typeof v === 'object' ? (pick(v.message) || pick(v.error) || pick(v.detail) || pick(v.msg) || '') : '');
        text = pick(j?.error) || pick(j?.message) || pick(j?.detail) || pick(j?.msg) || '';
    } catch { /* not JSON: plain text */ }
    if (/^\s*<(!doctype|html|head|body)\b/i.test(text)) return '';
    text = scrubSecrets(text, secrets).replace(/\s+/g, ' ').trim();
    return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

/** Cut secrets out of a text: the given values, and anything shaped like a bearer token or a provider key. */
export function scrubSecrets(text, secrets = []) {
    let out = String(text ?? '');
    for (const secret of secrets) {
        const v = String(secret || '').trim();
        if (v.length >= 6) out = out.split(v).join('[key]');
    }
    return out
        .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [key]')
        .replace(/\b(sk|pk|pst|key|tok)-[A-Za-z0-9_-]{12,}/g, '[key]')
        .replace(/\bAIza[A-Za-z0-9_-]{20,}/g, '[key]');
}

/** The error for a failed request: the status (the failure code is read from it) and the short safe text, nothing else. */
export function serviceError(label, status, body, secrets = [], fallback = '') {
    const text = safeServiceText(body, secrets) || fallback;
    return new Error(`${label} (${status}): ${text}`.replace(/:\s*$/, ''));
}

/** A code as it may be stored in a tag: a known one, or '' (an old failed picture has only the bare mark). */
export function knownFailureCode(value) {
    const v = String(value || '').trim().toLowerCase();
    return FAILURE_CODES.includes(v) ? v : '';
}

/** One short sentence: what happened and what to do next. */
export function failureAdvice(code) {
    switch (knownFailureCode(code)) {
        case 'setup': return tr('Подключение не настроено. Откройте «Подключение» в настройках, потом нажмите «Ещё раз».');
        case 'key': return tr('Ключа или токена нет, либо его не приняли. Свой ключ лежит в «Подключении», токен аккаунта NovelAI в API Connections таверны. Потом нажмите «Ещё раз».');
        case 'paid': return tr('Сервис просит оплату: кончился баланс или лимит. Проверьте счёт у сервиса.');
        case 'rate': return tr('Слишком много запросов подряд. Подождите минуту и нажмите «Ещё раз».');
        case 'busy': return tr('Сервис сейчас не отвечает. Попробуйте чуть позже.');
        case 'timeout': return tr('Сервис не ответил вовремя. Нажмите «Ещё раз».');
        case 'network': return tr('Нет связи с сервисом. Проверьте интернет и адрес в «Подключении».');
        case 'refused': return tr('Сервис отказался рисовать эту сцену. Нажмите «Ещё раз» или выберите другую модель.');
        case 'noimage': return tr('Сервис ответил без картинки. Нажмите «Ещё раз».');
        case 'save': return tr('Картинка нарисована, но не сохранилась в таверне. Нажмите «Ещё раз».');
        case 'stopped': return tr('Вы остановили эту картинку. «Ещё раз» нарисует её.');
        default: return tr('Картинка не нарисована. Нажмите «Ещё раз».');
    }
}
