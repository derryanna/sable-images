// Wardrobe side effects: the note for the chat model, outfit descriptions, model lists.

import { ctx, getSettings, charName, userName, extraPeople, slayWardrobeIsActive, log, toast } from '../st/host.js';
import { outfitInjection, injectionDepth } from '../core/wardrobe.js';
import { buildDescribeMessages, describeAnswerText, parseDescribeAnswer, customDescribePrompt } from '../core/describe.js';
import { buildAuthHeaders, normalizeApiEndpoint, sortModelIds } from '../core/requests.js';
import { buildAppearanceMessages, cleanAppearanceTags } from '../core/from-words.js';
import { characterRefs } from '../core/refs.js';
import { lookRows, lookInjection, looksForBlock, LOOK_MACRO } from '../core/fixed-look.js';
import { tr } from '../core/i18n.js';

const PROMPT_KEY = 'sable_images_outfit';
const LOOK_KEY = 'sable_images_look';

/** The rows of the open character that carry a fixed look. */
const openLooks = () => lookRows({ refs: characterRefs(getSettings(), charName()), charName: charName(), userName: userName() });

/**
 * {{sable_fixed_looks}} for ExtBlocks blocks: who has a fixed look, so the block's model leaves those faces alone.
 * Registered once; the value is read when a block is built.
 */
let macroDone = false;
export function registerLookMacro() {
    if (macroDone) return;
    const value = () => { try { return looksForBlock(openLooks()); } catch { return looksForBlock([]); } };
    try {
        const c = ctx();
        // The older call first: it reaches both of the tavern's macro engines, the newer one only its own.
        if (typeof c.registerMacro === 'function') c.registerMacro(LOOK_MACRO, value, 'Sable Images: the people whose look is fixed in Portraits.');
        else if (typeof c.macros?.register === 'function') c.macros.register(LOOK_MACRO, { handler: value, description: 'Sable Images: the people whose look is fixed in Portraits.' });
        else return;
        macroDone = true;
    } catch (e) { log('WARN', `fixed looks macro not registered: ${e.message}`); }
}

/** Keep the «currently wearing» note for the chat model in step with the wardrobe. */
export function updateOutfitInjection() {
    try {
        const c = ctx();
        if (typeof c.setExtensionPrompt !== 'function') return;
        // With SLAY's wardrobe on and something worn there, it writes this note itself (even with its pictures off):
        // two notes would contradict each other. An empty SLAY wardrobe writes nothing, so ours stays.
        const w = getSettings().wardrobe;
        const text = slayWardrobeIsActive(charName()) ? '' : outfitInjection(w, charName(), extraPeople());
        c.setExtensionPrompt(PROMPT_KEY, text, 1, injectionDepth(w));
        // The fixed looks: with ExtBlocks the block's model is told through the macro, the chat model writes no pictures.
        c.setExtensionPrompt(LOOK_KEY, getSettings().externalBlocks === true ? '' : lookInjection(openLooks()), 1, injectionDepth(w));
    } catch (e) { log('WARN', `outfit note not updated: ${e.message}`); }
}

/** Model ids of a connection ({ endpoint, apiKey }), likely image models first. Throws with a readable reason. */
export async function fetchModelList(connection) {
    if (!connection?.endpoint || !connection?.apiKey) throw new Error(tr('У подключения нет адреса или ключа'));
    // No server name in the address: nothing is asked, so the key goes nowhere.
    const base = normalizeApiEndpoint(connection.endpoint);
    if (!base) throw new Error(tr('В адресе нет имени сервера. Впишите его целиком, например https://api.example.com.'));
    const r = await fetch(`${base}/v1/models`, { headers: buildAuthHeaders(connection.apiKey) });
    if (!r.ok) throw new Error(tr(`Сервер ответил {0}`, r.status));
    const data = await r.json();
    return sortModelIds((data.data || data.models || []).map(m => m.id || String(m.name || '').replace(/^models\//, '')));
}

/** The tavern's own connection profiles (API Connections → Connection Profiles): [{ id, name, cc }]. */
export function tavernProfiles() {
    return (ctx().extensionSettings?.connectionManager?.profiles ?? []).map(p => ({ id: p.id, name: p.name ?? p.id, cc: p.mode === 'cc' }));
}

/** Why descriptions cannot be written right now; '' when they can. */
export function describeProblem(settings = getSettings()) {
    const id = settings.wardrobe.describeProfileId;
    if (!id) return tr('Профиль для описаний не выбран: настройки, раздел «Гардероб».');
    const profile = tavernProfiles().find(p => p.id === id);
    if (!profile) return tr('Профиль подключения для описаний удалён: выберите другой в разделе «Гардероб».');
    if (!profile.cc) return tr('Профиль для описаний должен быть Chat Completion.');
    if (typeof ctx().ConnectionManagerRequestService?.sendRequest !== 'function') return tr('Эта версия таверны не умеет слать запросы через профили подключений.');
    return '';
}

/**
 * Describe an outfit picture (bare base64) through the chosen tavern profile.
 * Returns { text, name } (name '' when the model gave none), or null with a toast saying why.
 */
export async function describeOutfit(base64, category) {
    const settings = getSettings();
    const problem = describeProblem(settings);
    if (problem) { toast('warning', problem, 6000); return null; }
    const w = settings.wardrobe;
    const customPrompt = customDescribePrompt(w, category);
    const { messages, maxTokens } = buildDescribeMessages({ base64, category, promptStyle: w.describePromptStyle, customPrompt });
    toast('info', tr('Описываю одежду…'), 2500);
    try {
        const result = await ctx().ConnectionManagerRequestService.sendRequest(w.describeProfileId, messages, maxTokens, { stream: false, extractData: true, includePreset: false });
        const { text, name } = parseDescribeAnswer(describeAnswerText(result), category, w.describePromptStyle, !!customPrompt);
        if (!text) throw new Error(tr('модель вернула пустой ответ'));
        return { text, name };
    } catch (e) {
        log('WARN', `describe failed: ${e?.message || e}`);
        toast('warning', tr(`Не получилось описать: {0}`, e?.message || e), 5000);
        return null;
    }
}

/** The name of the tavern profile chosen for descriptions, '' when none is chosen or it is gone. */
export function describeProfileName(settings = getSettings()) {
    const id = settings.wardrobe.describeProfileId;
    return id ? String(tavernProfiles().find(p => p.id === id)?.name || '') : '';
}

/**
 * Short English appearance tags from what a card says about a person, through the same tavern profile that
 * describes clothes. Returns the tags, or null with a toast saying why.
 */
export async function appearanceFromCard(cardText) {
    const settings = getSettings();
    const problem = describeProblem(settings);
    if (problem) { toast('warning', problem, 6000); return null; }
    const { messages, maxTokens } = buildAppearanceMessages(cardText);
    try {
        const result = await ctx().ConnectionManagerRequestService.sendRequest(settings.wardrobe.describeProfileId, messages, maxTokens, { stream: false, extractData: true, includePreset: false });
        const tags = cleanAppearanceTags(describeAnswerText(result));
        if (!tags) throw new Error(tr('в карточке не нашлось слов о внешности'));
        return tags;
    } catch (e) {
        log('WARN', `appearance from the card failed: ${e?.message || e}`);
        toast('warning', tr(`Не получилось взять из карточки: {0}`, e?.message || e), 6000);
        return null;
    }
}
