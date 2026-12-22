// Sable Images: entry point. Only wiring lives here; the logic is in src/.

import { ctx, getSettings, findAccount,takeImportedFlag, reimportFromSlay, toast, log, getLog } from './src/st/host.js';
import { mountSettings, renderSettings, syncDrawnLine } from './src/ui/settings-panel.js';
import { setDrawnListener } from './src/engine/generate.js';
import { openWardrobe, setWardrobeListener, syncWandEntry } from './src/ui/wardrobe-window.js';
import { openCharacters } from './src/ui/characters-window.js';
import { updateOutfitInjection, registerLookMacro } from './src/engine/wardrobe-run.js';
import { onMessageRendered, addRedrawButton, addRedrawButtons, processMessage, watchChatPictures } from './src/engine/process.js';
import { watchPictureTaps } from './src/engine/chat-viewer.js';
import { syncDrawBar } from './src/ui/draw-bar.js';
import { setDrawBlocksListener } from './src/ui/draw-blocks-window.js';
import { tr } from './src/core/i18n.js';

function refresh() {
    renderSettings();
    syncWandEntry();
    updateOutfitInjection();
    addRedrawButtons();
    watchChatPictures();
    watchPictureTaps();
    syncDrawBar();
}

function start() {
    getSettings();
    mountSettings();
    setWardrobeListener(renderSettings);
    setDrawBlocksListener(syncDrawBar);
    setDrawnListener(syncDrawnLine);
    registerLookMacro();
    refresh();
    if (takeImportedFlag()) toast('info', tr('Настройки, гардероб и портреты перенесены из SLAY Images. В самом SLAY ничего не изменилось.'), 8000);
    log('INFO', 'loaded');
}

(function init() {
    const c = ctx();
    const ev = c.event_types;
    let started = false;
    const account = findAccount();
    const once = async () => { if (!started) { started = true; await account; start(); } };

    c.eventSource.on(ev.APP_READY, once);
    // Loaded after the tavern was already up (enabled from the Extensions window): start right away.
    if (document.getElementById('extensions_settings2')?.children.length) once();

    c.eventSource.on(ev.CHAT_CHANGED, () => setTimeout(refresh, 300));
    if (ev.GENERATION_STARTED) c.eventSource.on(ev.GENERATION_STARTED, () => updateOutfitInjection());
    // The list of the tavern's connection profiles changed: the «Описания через» list follows.
    for (const name of ['CONNECTION_PROFILE_LOADED', 'CONNECTION_PROFILE_CREATED', 'CONNECTION_PROFILE_UPDATED', 'CONNECTION_PROFILE_DELETED']) {
        if (ev[name]) c.eventSource.on(ev[name], () => renderSettings());
    }

    const rendered = (messageId) => { syncDrawBar(); return onMessageRendered(messageId).catch(e => log('ERROR', `message ${messageId}: ${e.message}`)); };
    if (typeof c.eventSource.makeLast === 'function') c.eventSource.makeLast(ev.CHARACTER_MESSAGE_RENDERED, rendered);
    else c.eventSource.on(ev.CHARACTER_MESSAGE_RENDERED, rendered);

    for (const name of ['MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED']) {
        // Only the message the event names gets its button checked; without an id, all of them.
        if (ev[name]) c.eventSource.on(ev[name], (messageId) => setTimeout(() => {
            const el = Number.isInteger(Number(messageId)) ? document.querySelector(`#chat .mes[mesid="${Number(messageId)}"]`) : null;
            if (el) addRedrawButton(el, Number(messageId)); else addRedrawButtons();
        }, 50));
    }

    // The «Нарисовать» button lives under the last reply: whatever changes which message is last moves it.
    for (const name of ['USER_MESSAGE_RENDERED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'GENERATION_ENDED', 'GENERATION_STOPPED']) {
        if (ev[name]) c.eventSource.on(ev[name], () => setTimeout(syncDrawBar, 80));
    }

    // For the console and for other extensions.
    globalThis.sableImages = {
        openWardrobe: () => openWardrobe(),
        openCharacters: () => openCharacters(),
        redraw: (messageId) => processMessage(messageId, { force: true }),
        importFromSlay: () => { const ok = reimportFromSlay(); if (ok) refresh(); return ok; },
        log: getLog,
    };
})();
