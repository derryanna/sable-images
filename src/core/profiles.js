// Saved connections. A profile is a snapshot: applying it copies its fields into the live settings. Pure.
// The list starts empty; nothing is ever seeded.

import { legacyKeyBinding, keyUsable } from './routes.js';
import { tr } from './i18n.js';

export const PROFILE_NAI_KEYS = Object.freeze([
    'novelaiModel', 'novelaiAspectRatio', 'novelaiWidth', 'novelaiHeight', 'novelaiSteps', 'novelaiCfgScale',
    'novelaiCfgRescale', 'novelaiSampler', 'novelaiNoiseSchedule', 'novelaiSkipCfgAboveSigma', 'novelaiSeed',
    'novelaiAllowAnlas', 'novelaiVia', 'naiActiveStyle', 'naiActiveNegative',
]);

const copy = (v) => (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);

export function listProfiles(settings) {
    if (!Array.isArray(settings.connectionProfiles)) settings.connectionProfiles = [];
    return settings.connectionProfiles;
}

export function findProfile(settings, name) {
    return listProfiles(settings).find(p => p?.name === name) || null;
}

export function defaultProfileName(settings) {
    if (settings.apiType === 'novelai') {
        const via = settings.novelaiVia === 'proxy' ? tr('прокси') : settings.novelaiVia === 'naistera' ? 'Naistera' : tr('аккаунт');
        return `NovelAI ${via}`;
    }
    return String(settings.model || '').trim()
        || String(settings.endpoint || '').replace(/^https?:\/\//, '').split('/')[0]
        || tr('профиль');
}

export function snapshotProfile(settings, name) {
    const p = {
        name: String(name || '').trim(),
        apiType: settings.apiType,
        endpoint: settings.endpoint || '',
        apiKey: settings.apiKey || '',
        model: settings.model || '',
    };
    if (settings.apiKeyFor != null) p.apiKeyFor = settings.apiKeyFor;
    for (const k of PROFILE_NAI_KEYS) if (settings[k] !== undefined) p[k] = copy(settings[k]);
    return p;
}

/** Save under `name`; an existing profile with that name is replaced. Returns the profile, or null for an empty name. */
export function saveProfile(settings, name) {
    const p = snapshotProfile(settings, name);
    if (!p.name) return null;
    const list = listProfiles(settings);
    const i = list.findIndex(x => x?.name === p.name);
    if (i >= 0) list[i] = p; else list.push(p);
    return p;
}

export function applyProfile(settings, name) {
    const p = findProfile(settings, name);
    if (!p) return false;
    settings.apiType = p.apiType || 'openai';
    settings.endpoint = p.endpoint || '';
    settings.apiKey = p.apiKey || '';
    settings.model = p.model || '';
    for (const k of PROFILE_NAI_KEYS) if (p[k] !== undefined) settings[k] = copy(p[k]);
    // The profile's key belongs to the profile's own route and address (older profiles: to what they hold).
    settings.apiKeyFor = p.apiKeyFor != null ? p.apiKeyFor : legacyKeyBinding(settings);
    return true;
}

/**
 * The settings one draw works with, taken before its first await: a profile switch during the draw
 * replaces the live fields (route, address, key, model, NovelAI knobs) and must not reach a pending job.
 */
export function jobSettings(live) {
    return { ...live };
}

export function deleteProfile(settings, name) {
    const list = listProfiles(settings);
    const i = list.findIndex(p => p?.name === name);
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
}

/**
 * Address, key and format of a connection for plain requests (its model list): a saved connection by name,
 * or with '' the connection that draws. null when that connection has no address of its own
 * (NovelAI through the account or Naistera).
 */
export function textConnection(settings, profileName = '') {
    const src = profileName ? findProfile(settings, profileName) : settings;
    if (!src) return null;
    const endpoint = String(src.endpoint || '').trim();
    const apiKey = String(src.apiKey || '').trim();
    const via = src.novelaiVia;
    if (src.apiType === 'novelai' && via !== 'proxy') return null;
    if (!endpoint || !apiKey || !keyUsable(src)) return null;
    return { endpoint, apiKey, format: src.apiType === 'gemini' ? 'gemini' : 'openai' };
}
