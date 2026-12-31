// NovelAI: the own account (through the nai-vibe server plugin, or SillyTavern's own endpoint without it),
// an OpenAI-style proxy, and Naistera. Request bodies come from the reused nai-comics.js / nai-library.js.

import * as nc from '../../nai-comics.js';
import * as nl from '../../nai-library.js';
import { getSettings, save, headers, toast, log, charName, userName } from '../st/host.js';
import { robustFetch, timedFetch, loadImage, refBase64, urlToDataUrl } from '../st/files.js';
import { normalizeApiEndpoint, buildAuthHeaders, extractImageFromChatResponse, withOutfitPrefix, dressCharacters } from '../core/requests.js';
import { fixCharacters, looksNamed } from '../core/fixed-look.js';
import { naiVia, naisteraBaseFrom, naiRefsBlockedReason, naisteraAutoSize, NAISTERA_BASE } from '../core/routes.js';
import { characterRefs, naiPortraitSources, keepOnServer, portraitRows, portraitReport, peopleOutfitTags } from '../core/refs.js';
import { fullItem } from '../core/wardrobe.js';
import { tr } from '../core/i18n.js';
import { failure, serviceError } from '../core/failures.js';
import { naiNativeRequest, naiNativeImage, NAI_NATIVE_PATH } from '../core/nai-native.js';

export const NAI_VIBE_API = '/api/plugins/nai-vibe';
export { NAISTERA_BASE };

let pluginState = null;      // null = not asked yet
let serverVibeNames = null;
const warnedOnce = new Set();
// Proxy addresses that answered «no such address» to NovelAI's own format in this page load.
const nativeRefused = new Set();
function warnOnce(key, text) {
    if (warnedOnce.has(key)) return;
    warnedOnce.add(key);
    toast('warning', text, 5000);
}

/** Vibe files on the server, or null without the plugin. */
export async function fetchServerVibes() {
    try {
        const r = await timedFetch(`${NAI_VIBE_API}/vibes`, { headers: headers() }, 20000);
        pluginState = r.ok;
        const list = r.ok ? await r.json() : null;
        if (list) serverVibeNames = list.map(v => v.name);
        return list;
    } catch { pluginState = false; return null; }
}

export async function fetchServerRefs() {
    try {
        const r = await timedFetch(`${NAI_VIBE_API}/refs`, { headers: headers() }, 20000);
        return r.ok ? await r.json() : null;
    } catch { return null; }
}

/** Vibe names the server answered with in this page load; null while nobody has asked. */
export const knownServerVibes = () => serverVibeNames;

export async function pluginAvailable() {
    if (pluginState === null) await fetchServerVibes();
    return pluginState === true;
}

const reconciled = { vibes: false, refs: false };
/**
 * Once per page load, before the first account request: vibes and references deleted on the server (from another
 * tab) leave the settings, otherwise the plugin rejects every request that names them. Only a successful listing counts.
 */
async function reconcileServerEntries(job) {
    if (reconciled.vibes && reconciled.refs) return;
    // Each list is settled by its own successful answer; one that failed is asked again on the next draw.
    const [vibes, refs] = await Promise.all([reconciled.vibes ? null : fetchServerVibes(), reconciled.refs ? null : fetchServerRefs()]);
    const live = getSettings();
    if (vibes) { live.novelaiVibes = job.novelaiVibes = keepOnServer(live.novelaiVibes, vibes); reconciled.vibes = true; }
    if (refs) { live.novelaiPreciseRefs = job.novelaiPreciseRefs = keepOnServer(live.novelaiPreciseRefs, refs); reconciled.refs = true; }
    if (vibes || refs) save();
}

/** Naistera's address; the shared address field counts only when it points at Naistera itself. */
export function naisteraBase(settings) {
    return naisteraBaseFrom(settings.endpoint);
}

/** Draw the block's speech lines into the bubbles NovelAI painted. */
async function typesetBubbles(dataUrl, instr) {
    const img = await loadImage(dataUrl);
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) throw new Error('empty image');
    const k = Math.min(1, 320 / W);
    const sw = Math.max(1, Math.round(W * k)), sh = Math.max(1, Math.round(H * k));
    const small = document.createElement('canvas'); small.width = sw; small.height = sh;
    const sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0, sw, sh);
    const regions = nc.findBubbleRegions(sctx.getImageData(0, 0, sw, sh));
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    try { await document.fonts?.ready; } catch { /* fonts are optional */ }
    const placements = nc.layoutBubbles({ bubbles: instr.bubbles, characters: instr.characters, regions, width: W, height: H, measure: nc.makeMeasure(g) });
    const maskCanvasFor = (r) => {
        const m = r.mask;
        const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
        const mctx = c.getContext('2d');
        const id = mctx.createImageData(m.w, m.h);
        for (let i = 0; i < m.bits.length; i++) if (m.bits[i]) id.data.fill(255, i * 4, i * 4 + 4);
        mctx.putImageData(id, 0, 0);
        return c;
    };
    nc.renderBubbles(g, placements, { width: W, height: H, maskCanvasFor });
    const out = canvas.toDataURL('image/png');
    small.width = small.height = 0; canvas.width = canvas.height = 0;
    return out;
}

async function withBubbles(dataUrl, instr) {
    if (!instr.bubbles.length) return dataUrl;
    try { return await typesetBubbles(dataUrl, instr); }
    catch (e) { log('WARN', `bubble typesetting failed, keeping the raw picture: ${e.message}`); return dataUrl; }
}

// A reference picture → PNG in the size NovelAI takes for V5 (closest ~1 MP bucket, centre crop).
export function refCanvas(img) {
    const b = nl.naiRefBucket(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = b.width; c.height = b.height;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, b.width, b.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, -b.left, -b.top, b.resizeWidth, b.resizeHeight);
    return c;
}

/** A picked file → { image: PNG data URL, thumb } ready for the plugin's /refs. */
export async function prepareRefFile(file) {
    const url = URL.createObjectURL(file);
    try {
        const c = refCanvas(await loadImage(url));
        const k = 96 / Math.max(c.width, c.height);
        const t = document.createElement('canvas');
        t.width = Math.max(1, Math.round(c.width * k)); t.height = Math.max(1, Math.round(c.height * k));
        t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
        return { image: c.toDataURL('image/png'), thumb: t.toDataURL('image/jpeg', 0.8) };
    } finally { URL.revokeObjectURL(url); }
}

/** Portraits and the worn full outfit of the characters named in this picture, as V5 Precise References. */
/** The text a NovelAI picture is drawn from, lower case: where a person's name is looked for. */
const naiHay = (prompt, instr) => [prompt, instr?.base, ...(instr?.characters || []).flatMap(c => [c.name, c.prompt])].filter(Boolean).join(' \n ').toLowerCase();

/** `seen` (a Map) gets what became of each portrait: 'sent', 'nofile', or 'limit' when there was no room left. */
async function collectPortraitRefs(hay, settings, room, seen = null, scene = null) {
    const out = [];
    if (!settings.novelaiPortraitRefs) return out;
    const cn = scene ? scene.charName : charName();
    const refs = characterRefs(settings, cn);
    const n = Number(settings.novelaiPortraitStrength);
    const strength = Number.isFinite(n) ? Math.min(nl.NAI_REF_MAX_STRENGTH, Math.max(0, n)) : 1;
    const push = async (b64, type, name) => {
        if (!b64) return false;
        try {
            const img = await loadImage(b64.startsWith('data:') ? b64 : `data:image/jpeg;base64,${b64}`);
            out.push({ image: refCanvas(img).toDataURL('image/png'), type, strength, name });
            return true;
        } catch (e) { log('WARN', `reference picture skipped: ${e.message}`); return false; }
    };
    const w = settings.wardrobe;
    // The per-person «send portrait» switches apply here as on the other routes.
    for (const d of naiPortraitSources({ settings, refs, hay, charName: cn, userName: scene ? scene.userName : userName() })) {
        if (out.length >= room) { if (d.ref) seen?.set(d.ref, 'limit'); continue; }
        if (d.kind === 'outfit') {
            const item = fullItem(w, cn, d.who);
            if (item) await push(await refBase64(item), 'costume', tr(`{0}: одежда`, d.name));
        } else seen?.set(d.ref, (await push(await refBase64(d.ref), 'character', d.name)) ? 'sent' : 'nofile');
    }
    return out;
}

/** A failed answer as an error: the status and a short safe text. The raw body is neither logged nor shown. */
async function failed(response, label, settings) {
    const text = await response.text().catch(() => '');
    return serviceError(label, response.status, text, [settings.apiKey], response.statusText || tr('генерация не удалась'));
}

/**
 * One NovelAI picture. `tag` = a parsed instruction ({ prompt, instruction, aspectRatio }).
 * Returns { dataUrl, styleLabel, negativeLabel, scale, portraits } (`scale`: the CFG sent; `portraits`: see portraitReport).
 * `scene` = the names of the chat the draw started in ({ charName, userName }), taken before any wait: portraits
 * and outfits are looked up for that chat even when another one is opened while the plugin answers.
 */
export async function generateNovelAI(tag, settings = getSettings(), scene = null, signal = null) {
    const cn = scene ? scene.charName : charName(), un = scene ? scene.userName : userName();
    // A legacy [IMG:GEN:…] instruction (also one already stored as a picture tag) gets the outfit text the other routes put in front of the prompt.
    const source = tag.instruction && (tag.isNewFormat === false || tag.fromLegacy === true) ? withOutfitPrefix(tag.instruction, tag.outfitPrefix) : tag.instruction;
    // A picture that stands alone (a thing or a face drawn from words): nothing of the scene and nothing paid goes with it.
    const alone = tag.standalone === true;
    const parsed = nc.parseNaiInstruction(source || { prompt: tag.prompt });
    // The clothes of the extra people named in the picture go into each one's own character prompt.
    const dressed = alone ? parsed : dressCharacters(parsed, peopleOutfitTags({ settings, refs: characterRefs(settings, cn), hay: naiHay(tag.prompt, parsed), charName: cn }));
    // A fixed look typed into a person's row goes into that person's own part, the same words every time.
    const fixed = alone ? [] : looksNamed({ refs: characterRefs(settings, cn), lower: naiHay(tag.prompt, parsed), charName: cn, userName: un });
    const instr = fixCharacters(dressed, fixed);
    nl.ensureNaiLibrary(settings);
    const via = naiVia(settings);
    const viaPlugin = via === 'account' && await pluginAvailable();
    if (viaPlugin) await reconcileServerEntries(settings);

    const uiVibes = (settings.novelaiVibes || []).filter(v => v.enabled).map(v => ({ name: v.name, strength: v.strength }));
    const look = nc.resolveNaiLook(instr, {
        settingsModel: settings.novelaiModel || nc.NAI_MODEL_V5,
        blockModel: settings.novelaiModelFromBlock === true,
        uiVibes,
        noVibes: settings.novelaiVibesOff === true,
    });
    // Medium Effort has no id on a proxy: V5 Full with the panel's own knobs stands in for it.
    const model = via === 'proxy' && nc.isNaiV5Medium(look.model) ? nc.NAI_MODEL_V5 : look.model;
    const params = nl.normalizeNaiParams(settings, model);
    const [w0, h0] = nl.resolveNaiSize(settings, instr.aspectRatio, tag.aspectRatio || '1:1');
    // A proxy counts its own quota, not Anlas: the free-tier clamp is for the account only.
    const tier = nl.enforceFreeTier(w0, h0, params.steps, via !== 'account' || params.allowAnlas);
    const { width, height } = tier;
    if (tier.clamped) log('WARN', `NovelAI: ${w0}x${h0} / ${params.steps} steps clamped to the free tier (${width}x${height} / ${tier.steps})`);

    const negative = nl.activeNaiNegativeText(settings, model);
    // `plain`: the person asked for the picture without their style.
    const styleTags = tag.plain === true ? '' : nl.activeNaiStyleTags(settings, model);
    const styleLabel = tag.plain === true ? '' : nl.naiStyleLabel(settings, model);
    // The name of the negative that goes with this picture, for the line under it. A lone picture has no line.
    const negativeLabel = alone ? '' : nl.naiNegativeLabel(settings, model);
    const quality = settings.novelaiQuality !== false;
    // The CFG that really goes: the style's own when it has one, else the general one. It is written under the picture.
    const scale = (tag.plain === true ? null : nl.activeNaiStyleScale(settings, model)) ?? params.scale;
    const common = { styleTags, negative, model, width, height, quality, steps: tier.steps, scale, sampler: params.sampler, cfgRescale: params.cfg_rescale };
    // What became of each portrait row. Through a proxy or Naistera none goes: every wanted one is reported as such.
    const hay = naiHay(tag.prompt, instr);
    const rows = alone ? [] : portraitRows({ settings, refs: characterRefs(settings, cn), lower: hay, charName: cn, userName: un });
    const notTaken = portraitReport(rows, null);
    const dropped = alone ? '' : [look.vibes.length ? tr('вайбы') : '', (nl.activeNaiPreciseRefs(settings).length || settings.novelaiPortraitRefs) ? tr('референсы') : ''].filter(Boolean).join(tr(' и '));

    if (via === 'naistera') {
        if (!settings.apiKey) throw failure(tr('NovelAI через Naistera: вставьте токен Naistera в поле «Ключ»'), 'setup');
        // «Auto» size: the block's own ratio, not the NovelAI size bucket it was rounded to.
        const body = nc.buildNaisteraNaiBody(instr, { ...common, ...(naisteraAutoSize(settings, instr.aspectRatio, tag.aspectRatio || '1:1') || {}) });
        if (dropped) warnOnce(`naistera:${dropped}`, tr(`Через Naistera {0} не отправляются`, dropped));
        log('INFO', `NovelAI (Naistera): model=${body.model}, ${body.aspect_ratio}, steps=${body.steps}, style=${styleLabel}`);
        const base = naisteraBase(settings);
        let response;
        try {
            response = await robustFetch(`${base}/api/generate`, { signal, method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
        } catch (e) { throw new Error(tr(`NovelAI через Naistera: {0} не ответил (сеть / CORS). {1}`, base, e?.message || '').trim()); }
        if (!response.ok) throw await failed(response, tr('NovelAI через Naistera'), settings);
        const result = await response.json();
        if (!result?.data_url) throw failure(tr('NovelAI через Naistera: в ответе нет картинки'), 'noimage');
        return { dataUrl: await withBubbles(result.data_url, instr), styleLabel, negativeLabel, scale, portraits: notTaken };
    }

    if (via === 'proxy') {
        const endpoint = normalizeApiEndpoint(String(settings.endpoint || '').trim().replace(/\/+$/, '').replace(/\/(images\/generations|chat\/completions)$/i, ''));
        if (!endpoint || !settings.apiKey) throw failure(tr('NovelAI через прокси: заполните адрес и ключ'), 'setup');
        // The proxy's native NovelAI address carries what the text address cannot: portraits and worn clothes as
        // Precise References, and two and more people in parts of their own (in one prompt their looks mix).
        // A proxy without that address answers 404: the picture is then drawn from text as before, and the
        // address is not asked again until the page is reloaded.
        const seen = new Map();
        const tryNative = !alone && !nativeRefused.has(endpoint);
        const takesRefs = !alone && nl.naiSupportsPreciseRefs(model);
        const portraitRefs = takesRefs && tryNative ? await collectPortraitRefs(hay, settings, nl.NAI_REF_MAX, seen, { charName: cn, userName: un }) : [];
        const native = tryNative ? naiNativeRequest(nc.buildNaiPluginBody(instr, { ...common, scheduler: params.scheduler, seed: params.seed }), portraitRefs) : null;
        const lost = alone ? '' : [look.vibes.length ? tr('вайбы') : '', (nl.activeNaiPreciseRefs(settings).length || (settings.novelaiPortraitRefs && !takesRefs)) ? tr('референсы') : ''].filter(Boolean).join(tr(' и '));
        if (lost) warnOnce(`proxy:${lost}`, tr(`Через прокси {0} не отправляются`, lost));
        if (native) {
            log('INFO', `NovelAI (proxy, native): model=${native.model}, ${width}x${height}, steps=${native.parameters.steps}, style=${styleLabel}, chars=${native.parameters.v4_prompt.caption.char_captions.length}, refs=${portraitRefs.length}`);
            const response = await robustFetch(`${endpoint}${NAI_NATIVE_PATH}`, { signal, method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json', 'Accept': 'application/json' }), body: JSON.stringify(native) });
            if (response.ok) {
                const dataUrl = naiNativeImage(await response.json().catch(() => null));
                if (!dataUrl) throw failure(tr('NovelAI через прокси: в ответе нет картинки'), 'noimage');
                return { dataUrl: await withBubbles(dataUrl, instr), styleLabel, negativeLabel, scale, portraits: portraitRefs.length ? portraitReport(rows, seen) : notTaken };
            }
            if (response.status !== 404 && response.status !== 405) throw await failed(response, tr('NovelAI через прокси'), settings);
            nativeRefused.add(endpoint);
            if (portraitRefs.length) warnOnce('proxy:nonative', tr('Этот прокси не принимает референсы NovelAI: картинка рисуется по тексту'));
            else warnOnce('proxy:nonative-chars', tr('Этот прокси не принимает родной формат NovelAI: персонажи склеены в один промпт'));
        }
        const body = nc.buildNaiProxyBody(instr, { ...common, scheduler: params.scheduler, seed: params.seed });
        log('INFO', `NovelAI (proxy): model=${body.model}, ${body.size}, steps=${body.steps}, style=${styleLabel}`);
        const response = await robustFetch(`${endpoint}/v1/images/generations`, { signal, method: 'POST', headers: buildAuthHeaders(settings.apiKey, { 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
        if (!response.ok) throw await failed(response, tr('NovelAI через прокси'), settings);
        const found = extractImageFromChatResponse(await response.json());
        if (!found) throw failure(tr('NovelAI через прокси: в ответе нет картинки'), 'noimage');
        const dataUrl = /^https?:\/\//i.test(found) ? await urlToDataUrl(found) : found;
        return { dataUrl: await withBubbles(dataUrl, instr), styleLabel, negativeLabel, scale, portraits: notTaken };
    }

    // The own account.
    if (!viaPlugin && look.vibes.length) warnOnce('novibes', tr('Серверный плагин nai-vibe не установлен: вайбы пропущены'));
    const body = nc.buildNaiPluginBody(instr, {
        ...common, vibes: viaPlugin ? look.vibes : [], scheduler: params.scheduler, seed: params.seed,
        skipCfgAboveSigma: params.skip_cfg_above_sigma, allowAnlas: alone ? false : params.allowAnlas,
    });
    // Precise Reference: 5 Anlas each, so only with the Anlas switch on, on a model that takes them.
    const preciseRefs = alone ? [] : nl.activeNaiPreciseRefs(settings);
    const preciseOk = !alone && viaPlugin && nl.naiSupportsPreciseRefs(model) && params.allowAnlas;
    const seen = new Map();
    const portraitsGo = preciseOk && settings.novelaiPortraitRefs === true;
    if (preciseOk) preciseRefs.push(...await collectPortraitRefs(hay, settings, nl.NAI_REF_MAX - preciseRefs.length, seen, { charName: cn, userName: un }));
    if (!alone && (preciseRefs.length || settings.novelaiPortraitRefs)) {
        const why = naiRefsBlockedReason({ viaPlugin, modelTakesRefs: nl.naiSupportsPreciseRefs(model), allowAnlas: params.allowAnlas });
        // Either source asked for (the list or the automatic portraits) and blocked: say so once.
        if (why) warnOnce(`refs:${why}`, tr(`Референсы пропущены: {0}`, why));
        else if (preciseRefs.length) body.precise_refs = preciseRefs;
    }
    if (!viaPlugin && body.characters.length) {
        // SillyTavern's own endpoint has no character slots: fold them into the prompt so nothing is lost.
        body.prompt = [body.prompt, ...body.characters.map(c => c.prompt)].join(', ');
        warnOnce('nochars', tr('Серверный плагин nai-vibe не установлен: персонажи склеены в один промпт'));
    }
    log('INFO', `NovelAI (${viaPlugin ? 'nai-vibe' : 'ST'}): model=${model}${look.fromBlock ? ' (from block)' : ''}, ${width}x${height}, steps=${body.steps}, style=${styleLabel}, fixed looks=${fixed.length}, chars=${body.characters.length}, vibes=${body.vibes.length}, refs=${body.precise_refs?.length || 0}`);
    const response = await robustFetch(viaPlugin ? `${NAI_VIBE_API}/generate` : '/api/novelai/generate-image', { signal, method: 'POST', headers: headers(), body: JSON.stringify(body) });
    if (!response.ok) {
        if (!viaPlugin && response.status === 400) throw failure(tr('NovelAI: токен не найден в таверне. Вставьте его в API Connections → NovelAI и нажмите Connect.'), 'key');
        throw await failed(response, 'NovelAI', settings);
    }
    const b64 = await response.text();
    if (!b64) throw failure(tr('NovelAI вернул пустой ответ'), 'noimage');
    return { dataUrl: await withBubbles(`data:image/png;base64,${b64}`, instr), styleLabel, negativeLabel, scale, portraits: portraitsGo ? portraitReport(rows, seen) : notTaken };
}
