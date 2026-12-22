import { tr } from './i18n.js';
// Settings shape and defaults. Pure: no browser, no SillyTavern.
// Field names of the picture settings match the ones nai-library.js / nai-comics.js read,
// so the reused modules work on this object unchanged.

export const SETTINGS_KEY = 'sable_images';
export const EXT_NAME = 'Sable Images';

export const API_TYPES = Object.freeze(['novelai', 'openai', 'gemini']);
export const SEND_MODES = Object.freeze(['text', 'photo', 'both', 'none']);
// How the wardrobe window shows items: big cards (3 across), denser grids (4 / 5 across), or a text list without pictures.
export const WARDROBE_VIEWS = Object.freeze(['big', 'grid4', 'grid5', 'list']);

export const WARDROBE_DEFAULTS = Object.freeze({
    items: [],
    activeOutfits: {},
    wardrobeEnabled: true,
    maxDimension: 512,
    // The shirt button in the chat bar: on for a fresh install; a stored choice is never replaced.
    showFloatingBtn: true,
    showHidden: false,
    view: 'big',
    // What goes into a picture request: 'text' (description), 'photo', 'both' or 'none'.
    sendBot: 'both',
    sendUser: 'both',
    // Outfit descriptions go through one of the tavern's own connection profiles (Connection Manager),
    // the same way Sable Trackers picks its connection. '' = none chosen: nothing is preselected.
    describeProfileId: '',
    describePromptStyle: 'detailed',
    // Describe a newly added picture right away (SLAY's «autoDescribe»); off = items come in without text.
    autoDescribe: true,
    // Ask «describe now / wear as it is» before an item without a description goes on.
    askUndescribed: true,
    // Own instructions for the describing model; '' = the built-in ones.
    describePromptOutfit: '',
    describePromptHair: '',
    // How many messages from the end of the chat the «currently wearing» note sits (0 = after the last one).
    injectDepth: 0,
    experimentalCollage: false,
});

// Name of the saved picture connection the first versions made out of SLAY's describer address and key.
export const LEGACY_DESCRIBER_PROFILE = tr('Описания (из SLAY)');

export const DEFAULTS = Object.freeze({
    enabled: true,
    externalBlocks: false,
    apiType: 'novelai',
    endpoint: '',
    apiKey: '',
    model: '',
    connectionProfiles: [],
    maxRetries: 0,
    retryDelay: 1000,
    sendCharAvatar: true,
    sendUserAvatar: true,
    aspectRatio: 'auto',
    imageSize: '1K',
    slayStyle: '',
    slayStyleName: '',
    // The nearest earlier picture of the chat goes along as a reference, for continuity. Off by default.
    previousPicture: false,
    // Saved style texts for the prose services; the one that is on is mirrored into slayStyle / slayStyleName.
    textStyles: [],
    textStyleActive: '',
    // A picture was drawn at least once: the newcomer's next-step line is no longer shown.
    drewOnce: false,
    // «Нарисовано сегодня»: the day and how many pictures arrived on it (see drawn.js).
    drawnDay: '',
    drawnCount: 0,
    // The first-start helper: '' = shown until the first picture, 'off' = closed by the person, 'on' = asked for again.
    helper: '',
    // NovelAI (names shared with nai-library.js)
    novelaiVia: 'account',
    novelaiModel: 'nai-diffusion-5-full',
    novelaiModelFromBlock: false,
    novelaiAspectRatio: 'auto',
    novelaiWidth: 832,
    novelaiHeight: 1216,
    novelaiSteps: 28,
    novelaiCfgScale: 5,
    novelaiCfgRescale: 0,
    novelaiSampler: 'k_euler_ancestral',
    novelaiNoiseSchedule: 'karras',
    novelaiSkipCfgAboveSigma: 0,
    novelaiSeed: -1,
    novelaiAllowAnlas: false,
    novelaiNegativePrompt: '',
    novelaiQuality: true,
    novelaiVibes: [],
    // «Без вайбов»: nothing goes on V4.5, the built-in vibe included.
    novelaiVibesOff: false,
    novelaiPreciseRefs: [],
    novelaiPortraitRefs: false,
    // Order of the styles / negatives lists: 'added' (as they were added) or 'alpha'. Favourites stay on top.
    naiLibrarySort: 'added',
    novelaiPortraitStrength: 1,
    // Portraits: flat slots (no character open) and per character.
    charRef: { name: '', imageBase64: '', imagePath: '' },
    userRef: { name: '', imageBase64: '', imagePath: '' },
    npcReferences: [],
    perCharacterRefs: {},
    wardrobe: WARDROBE_DEFAULTS,
});

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Fill every missing key of `target` from `defaults` (one level of nesting for plain objects). */
function fill(target, defaults) {
    for (const [k, v] of Object.entries(defaults)) {
        if (!Object.hasOwn(target, k) || target[k] === undefined || target[k] === null) target[k] = clone(v);
    }
    return target;
}

/**
 * The settings object inside `store` (SillyTavern's extensionSettings), created and repaired in place.
 * Never replaces a value the person already has.
 */
export function ensureSettings(store) {
    if (!store[SETTINGS_KEY] || typeof store[SETTINGS_KEY] !== 'object') store[SETTINGS_KEY] = {};
    const s = fill(store[SETTINGS_KEY], DEFAULTS);
    if (!s.wardrobe || typeof s.wardrobe !== 'object') s.wardrobe = {};
    const w = fill(s.wardrobe, WARDROBE_DEFAULTS);
    if (!Array.isArray(w.items)) w.items = [];
    if (!w.activeOutfits || typeof w.activeOutfits !== 'object') w.activeOutfits = {};
    if (!SEND_MODES.includes(w.sendBot)) w.sendBot = 'both';
    if (!SEND_MODES.includes(w.sendUser)) w.sendUser = 'both';
    if (!WARDROBE_VIEWS.includes(w.view)) w.view = 'big';
    if (!Array.isArray(s.connectionProfiles)) s.connectionProfiles = [];
    // Descriptions moved to the tavern's connection profiles: the made-up picture connection and the old choice go.
    s.connectionProfiles = s.connectionProfiles.filter(p => p?.name !== LEGACY_DESCRIBER_PROFILE);
    if (s.activeProfile === LEGACY_DESCRIBER_PROFILE) s.activeProfile = '';
    delete w.describeProfile; delete w.describeModel;
    if (typeof w.describeProfileId !== 'string') w.describeProfileId = '';
    if (!s.perCharacterRefs || typeof s.perCharacterRefs !== 'object') s.perCharacterRefs = {};
    if (!Array.isArray(s.npcReferences)) s.npcReferences = [];
    if (!Array.isArray(s.novelaiVibes)) s.novelaiVibes = [];
    if (!Array.isArray(s.novelaiPreciseRefs)) s.novelaiPreciseRefs = [];
    return s;
}

/** Automatic retries after a failed attempt: 0 to 5. */
export function retryCount(settings = {}) {
    const n = Math.round(Number(settings.maxRetries));
    return Number.isFinite(n) ? Math.min(5, Math.max(0, n)) : 0;
}

/** The wait before the first retry, in seconds: 0.5 to 30 (it doubles with every further attempt). */
export function retryDelaySeconds(settings = {}) {
    const ms = Number(settings.retryDelay);
    return Number.isFinite(ms) && ms > 0 ? Math.min(30, Math.max(0.5, ms / 1000)) : 1;
}

/** True when the stored api type is one this extension can draw with. */
export function isKnownApiType(apiType) {
    return API_TYPES.includes(apiType);
}
