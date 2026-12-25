import { tr } from './i18n.js';
// Which route a picture takes and which rows of the panel make sense for it. Pure.

export const NAI_MODELS = Object.freeze([
    { id: 'nai-diffusion-5-full', name: 'V5 Full', short: 'V5 Full' },
    { id: 'nai-diffusion-5-curated', name: 'V5 Curated', short: 'V5 Curated' },
    { id: 'nai-diffusion-5-full-medium', name: 'V5 Medium Effort', short: 'V5 Medium' },
    { id: 'nai-diffusion-4-5-full', name: 'V4.5 Full', short: 'V4.5 Full' },
    { id: 'nai-diffusion-4-5-curated', name: 'V4.5 Curated', short: 'V4.5 Curated' },
]);

export const NAI_ROUTES = Object.freeze([
    { id: 'account', name: tr('Аккаунт'), summary: tr('мой аккаунт') },
    { id: 'proxy', name: tr('Прокси'), summary: tr('прокси') },
    { id: 'naistera', name: 'Naistera', summary: 'Naistera' },
]);

export const API_NAMES = Object.freeze({ novelai: 'NovelAI', openai: tr('OpenAI-совместимый'), gemini: 'Gemini' });

export function naiVia(settings = {}) {
    return settings.novelaiVia === 'proxy' || settings.novelaiVia === 'naistera' ? settings.novelaiVia : 'account';
}

export const isNai45 = (model) => /^nai-diffusion-4/.test(String(model || ''));
export const isNaiV5 = (model) => /^nai-diffusion-5/.test(String(model || ''));
export const isNaiMedium = (model) => String(model || '') === 'nai-diffusion-5-full-medium';
/** Precise Reference exists on V5 Full and V5 Curated only. */
export const naiTakesRefs = (model) => isNaiV5(model) && !isNaiMedium(model);
/** Reference pictures one V5 request carries. */
export const NAI_PROXY_REF_MAX = 8;

// How many reference pictures one request may carry. The numbers are the model makers' documented limits:
//   Gemini image models (nano banana): 14 pictures per prompt (Google's image generation guide);
//   GPT Image models: 16 input pictures on /v1/images/edits (OpenAI's «Create image edit» reference);
//   anything else has no documented number, so it keeps the careful 5.
export const MAX_REFS = 5;
export const MAX_REFS_GEMINI = 14;
export const MAX_REFS_GPT_IMAGE = 16;
export function maxGenerationRefs(apiType, model) {
    if (apiType === 'naistera') return MAX_REFS;
    const m = String(model || '').toLowerCase();
    if (apiType === 'gemini' || m.includes('gemini') || /nano[-_ ]?banana/.test(m)) return MAX_REFS_GEMINI;
    if (/(^|\/)gpt-image/.test(m)) return MAX_REFS_GPT_IMAGE;
    return MAX_REFS;
}

/**
 * Which rows are drawn. A row that cannot work with the current choice is simply absent:
 * no greyed-out controls and no «hidden» line.
 */
export function visibleRows(settings = {}) {
    const api = settings.apiType;
    const nai = api === 'novelai';
    const via = naiVia(settings);
    const model = settings.novelaiModel;
    const account = nai && via === 'account';
    const other = api === 'openai' || api === 'gemini';
    return {
        // «Подключение»
        address: other || (nai && via === 'proxy'),
        key: other || (nai && via !== 'account'),
        connModel: other,
        tokenHint: account,
        // «Картинка»
        route: nai,
        naiModel: nai,
        naiSize: nai,
        ratio: other,
        style: true,
        negative: nai && !(via === 'naistera' && isNaiMedium(model)),
        vibes: account && isNai45(model),
        // The references row stays where the model takes them; with paid pictures off it reads «на паузе».
        refs: (account || (nai && via === 'proxy')) && naiTakesRefs(model),
        // Through a proxy only the portraits and the worn clothes go: the row has one switch and no paid pause.
        refsProxy: nai && via === 'proxy' && naiTakesRefs(model),
        refsPaused: account && naiTakesRefs(model) && settings.novelaiAllowAnlas !== true,
        anlas: account,
        // The previous picture of the chat as one more reference: only where loose pictures go with a request.
        previous: other && !(api === 'openai' && /(^|\/)dall-e/i.test(settings.model || '')),
        // «Тонкие настройки»: the NovelAI knobs; the retry fields are there for every service.
        fine: nai,
        fineLocked: nai && isNaiMedium(model),
        // V5 takes a schedule on the account route; a proxy's V5 lane keeps its own.
        schedule: nai && via !== 'naistera' && (isNai45(model) || (via !== 'proxy' && isNaiV5(model))),
        seed: nai && via !== 'naistera',
    };
}

export const NAISTERA_BASE = 'https://naistera.org';

/** Origin of an address ('https://host:port'), '' when it does not parse. A bare host is read as https. */
export function originOf(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // The https form is tried only for an address written without a scheme.
    for (const candidate of (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? [s] : [`https://${s.replace(/^\/+/, '')}`])) {
        // The server name must stand right after «://»: the URL reader would take the first word of a path for one.
        if (!/^[a-z][a-z0-9+.-]*:\/\/[^/?#\\\s]/i.test(candidate)) continue;
        try {
            const u = new URL(candidate);
            if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin.toLowerCase();
        } catch { /* try the next form */ }
    }
    return '';
}

/** Naistera's address: the shared address field counts only when its host name is Naistera's own. */
export function naisteraBaseFrom(endpoint) {
    const raw = String(endpoint || '').trim().replace(/\/+$/, '').replace(/\/api\/generate$/i, '');
    let host = '', https = false;
    try { const u = new URL(raw); host = u.hostname.toLowerCase(); https = u.protocol === 'https:'; } catch { /* not a URL */ }
    return https && /(^|\.)naistera\.org$/.test(host) ? raw : NAISTERA_BASE;
}

/**
 * Which route and which address origin a key belongs to. A key typed for one of them is never sent to another:
 * the panel stores this next to the key (`apiKeyFor`) and the draw withholds a key whose binding differs.
 */
export function keyBinding(settings = {}) {
    const api = String(settings.apiType || '');
    if (api === 'novelai') {
        const via = naiVia(settings);
        if (via === 'account') return 'novelai|account|';
        if (via === 'naistera') return `novelai|naistera|${originOf(naisteraBaseFrom(settings.endpoint))}`;
        return `novelai|proxy|${originOf(settings.endpoint)}`;
    }
    return `${api}|${originOf(settings.endpoint)}`;
}

/** The key may be sent with the current route and address. Settings from before the binding existed count as bound. */
export function keyUsable(settings = {}) {
    if (!String(settings.apiKey || '').trim()) return true;
    if (settings.apiKeyFor == null) return true;
    return settings.apiKeyFor === keyBinding(settings);
}

/** A key saved before bindings existed is bound to the connection it is used with now. True when something changed. */
export function bindLegacyKey(settings = {}) {
    if (!String(settings.apiKey || '').trim() || settings.apiKeyFor != null) return false;
    settings.apiKeyFor = legacyKeyBinding(settings);
    return true;
}

/**
 * Where a key from before bindings existed belongs. On a route that sends a key: to that route and address.
 * On the own-account route the key is not used at all, so it was left there by the address field's service:
 * it belongs to the proxy at that address (with an empty address, to the first address written), and is never
 * handed to Naistera unless the address itself is Naistera's.
 */
export function legacyKeyBinding(settings = {}) {
    if (settings.apiType !== 'novelai' || naiVia(settings) !== 'account') return keyBinding(settings);
    const origin = originOf(settings.endpoint);
    if (origin && originOf(naisteraBaseFrom(settings.endpoint)) === origin) return `novelai|naistera|${origin}`;
    return `novelai|proxy|${origin}`;
}

/**
 * The address was filled in after the key: a key typed while the address was still empty belongs to the
 * first address written. `before` = the binding before the address changed.
 */
export function rebindAfterAddress(settings, before) {
    if (!String(settings.apiKey || '').trim() || settings.apiKeyFor !== before || !String(before).endsWith('|')) return false;
    settings.apiKeyFor = keyBinding(settings);
    return true;
}

export const KEY_MISMATCH_TEXT = tr('Ключ был введён для другого способа или адреса и сюда не уходит: вставьте ключ для этого подключения.');

/** Why NovelAI Precise References cannot go out, '' when they can. */
export function naiRefsBlockedReason({ viaPlugin, modelTakesRefs, allowAnlas }) {
    if (!viaPlugin) return tr('нет серверного плагина nai-vibe');
    if (!modelTakesRefs) return tr('эта модель их не принимает');
    if (!allowAnlas) return tr('не разрешены платные картинки (Anlas)');
    return '';
}

/**
 * Naistera with the size on «auto»: the block's own ratio as width × height, so 16:9 stays 16:9
 * (the NovelAI size buckets would turn it into 3:2 first). null when the panel sets the size.
 */
export function naisteraAutoSize(settings = {}, blockRatio = null, fallbackRatio = '1:1') {
    if ((settings.novelaiAspectRatio || 'auto') !== 'auto') return null;
    for (const r of [blockRatio, fallbackRatio, '1:1']) {
        const m = String(r || '').match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
        if (m && parseFloat(m[1]) > 0 && parseFloat(m[2]) > 0) return { width: parseFloat(m[1]), height: parseFloat(m[2]) };
    }
    return null;
}

/**
 * What is wrong with the address of a connection that has one; '' when it is fine or not needed.
 * «https://» alone names no server: nothing is sent, and no key with it, until the address has one.
 */
export function addressProblem(settings = {}) {
    if (!visibleRows(settings).address) return '';
    if (!String(settings.endpoint || '').trim()) return tr('Заполните адрес в «Подключении».');
    if (!originOf(settings.endpoint)) return tr('В адресе нет имени сервера. Впишите его целиком, например https://api.example.com.');
    return '';
}

/** What the current connection needs before a picture can be drawn; '' when it is complete. */
export function connectionProblem(settings = {}) {
    const api = settings.apiType;
    const rows = visibleRows(settings);
    if (api !== 'novelai' && api !== 'openai' && api !== 'gemini') return tr('Этот способ рисования сюда пока не перенесён: выберите другой в «Подключении».');
    const address = addressProblem(settings);
    if (address) return address;
    if (rows.key && !String(settings.apiKey || '').trim()) return tr('Заполните ключ в «Подключении».');
    if (rows.key && !keyUsable(settings)) return KEY_MISMATCH_TEXT;
    if (rows.connModel && !String(settings.model || '').trim()) return tr('Выберите модель в «Подключении».');
    return '';
}

/**
 * Do portraits go out with the current connection, and when not: why, and what to do next.
 *   { code, text } · code: 'ok' | 'textonly' | 'model' | 'plugin' | 'paid' | 'switch' | 'none'
 * `plugin` = is the nai-vibe server plugin there (true / false; null = not asked yet), `cost` = Anlas per reference.
 */
export function portraitRouteState(settings = {}, { plugin = null, cost = 5 } = {}) {
    const api = settings.apiType;
    if (api === 'novelai') {
        const via = naiVia(settings);
        if (via === 'proxy') {
            if (!naiTakesRefs(settings.novelaiModel)) return { code: 'model', text: tr('Эта модель NovelAI портреты не берёт. Они уходят на V5 Full и V5 Curated: модель выбирается в «Картинке».') };
            if (settings.novelaiPortraitRefs !== true) return { code: 'switch', text: tr('Отправка портретов выключена. Она включается в «Референсах».') };
            return { code: 'ok', text: tr('Портреты уходят референсами NovelAI через прокси, если прокси их принимает: до {0} за картинку.', NAI_PROXY_REF_MAX) };
        }
        if (via === 'naistera') return { code: 'textonly', text: tr('NovelAI через Naistera рисует только по тексту: портреты не уходят. Они уходят с аккаунта NovelAI на V5.') };
        if (!naiTakesRefs(settings.novelaiModel)) return { code: 'model', text: tr('Эта модель NovelAI портреты не берёт. Они уходят на V5 Full и V5 Curated: модель выбирается в «Картинке».') };
        if (plugin === false) return { code: 'plugin', text: tr('На сервере таверны нет плагина nai-vibe: без него NovelAI портреты не берёт.') };
        if (settings.novelaiAllowAnlas !== true) return { code: 'paid', text: tr(`На NovelAI портрет идёт платным референсом: {0} Anlas за каждый. Чтобы портреты уходили, включите «Разрешить платные картинки (Anlas)» в «Картинке».`, cost) };
        if (settings.novelaiPortraitRefs !== true) return { code: 'switch', text: tr('Отправка портретов выключена. Она включается в «Референсах».') };
        return { code: 'ok', text: tr(`Портреты уходят платными референсами NovelAI: {0} Anlas за каждый.`, cost) };
    }
    if (api === 'openai' || api === 'gemini') {
        if (api === 'openai' && /(^|\/)dall-e/i.test(settings.model || '')) return { code: 'textonly', text: tr('Эта модель рисует только по тексту: портреты не уходят.') };
        return { code: 'ok', text: tr(`Это подключение берёт до {0} картинок за раз: портреты и одежда вместе.`, maxGenerationRefs(api, settings.model)) };
    }
    return { code: 'none', text: '' };
}
