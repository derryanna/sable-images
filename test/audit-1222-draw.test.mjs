// The fixes of the audit of 22 December 2026 that need a page, a tavern and a network: all three are stand-ins here.
import test from 'node:test';
import assert from 'node:assert/strict';

const PNG64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

class FakeEl {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.isConnected = true; this.dataset = {}; this.style = {}; this.className = ''; this.listeners = {}; }
    get classList() { const el = this; return { contains: (c) => el.className.split(' ').includes(c), add() {}, remove() {}, toggle() {} }; }
    appendChild(c) { this.children.push(c); return c; }
    append(...c) { this.children.push(...c); }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    hasAttribute(k) { return k in this.attrs; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    closest() { return null; }
    remove() { this.isConnected = false; }
    replaceWith(other) { this.isConnected = false; this.replacedBy = other; }
}
const mesEls = new Map();
globalThis.document = {
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, data: t }),
    querySelector: (sel) => mesEls.get(Number(/mesid="(\d+)"/.exec(sel)?.[1])) || null,
    getElementById: () => null,
};
globalThis.document.importNode = (n) => n;
globalThis.DOMParser = class { parseFromString() { return { documentElement: new FakeEl('svg') }; } };
/** A rendered message; returns the element its pictures' signs are put into. */
function page(id) {
    const text = new FakeEl('div'), mes = new FakeEl('div');
    mes.querySelector = (sel) => (sel === '.mes_text' ? text : null);
    mesEls.set(id, mes);
    return text;
}
const memory = new Map([['sable_images_lang', 'ru']]);
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
globalThis.toastr = Object.fromEntries(['info', 'success', 'warning', 'error'].map(kind => [kind, () => {}]));

// The picture service holds every request until the test answers it.
let waiting = [];
let uploads = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
    if (String(url) === '/api/images/upload') return new Response(JSON.stringify({ path: `/user/images/Rin/${++uploads}.png` }), { status: 200 });
    return await new Promise((resolve, reject) => {
        const call = { url: String(url), body: JSON.parse(options.body), ok: () => resolve(new Response(JSON.stringify({ choices: [{ message: { images: [{ b64_json: PNG64 }] } }] }), { status: 200 })), fail: () => resolve(new Response('no', { status: 400 })) };
        options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        waiting.push(call);
    });
};
test.after(() => { globalThis.fetch = realFetch; });

const store = {};
let chatSaves = 0;
const context = {
    extensionSettings: store, chat: [], chatMetadata: {}, characterId: 0, characters: [{ name: 'Rin', avatar: 'Rin.png' }], name1: 'Nora',
    getRequestHeaders: () => ({}), saveSettingsDebounced() {}, saveChat: async () => { chatSaves++; }, saveMetadataDebounced() {},
};
globalThis.SillyTavern = { getContext: () => context };

const { SETTINGS_KEY } = await import('../src/core/settings.js');
const host = await import('../src/st/host.js');
const { drawnToday } = await import('../src/core/drawn.js');
const { processMessage } = await import('../src/engine/process.js');

const tag = (prompt) => `<img data-iig-instruction='${JSON.stringify({ style: 's', prompt })}' src="[IMG:GEN]">`;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 2)); };
const promptOf = (call) => /street \d/.exec(JSON.stringify(call.body))?.[0];
/** The words on a sign: its label and its seconds. */
const signText = (slot) => { const read = (n) => n?.textContent ?? n?.data ?? (n?.children || []).map(read).join(''); return [slot.children[1], slot.children[2]].map(read).join('|'); };

function start(prompts) {
    for (const k of Object.keys(store)) delete store[k];
    store[SETTINGS_KEY] = { enabled: true, apiType: 'openai', endpoint: 'https://svc.example', apiKey: 'k', model: 'nano-banana-pro' };
    const message = { is_user: false, mes: prompts.map(tag).join(' ') };
    context.chat.length = 0;
    context.chat.push(message);
    waiting = []; uploads = 0; chatSaves = 0;
    return { message, text: page(0), settings: host.getSettings() };
}

// ── a reply with many pictures: one paid request at a time ──

test('the pictures of one reply are drawn one after another, each sign says which one it is', async () => {
    const { message, text } = start(['street 1', 'street 2', 'street 3']);
    const run = processMessage(0, { now: true });
    await settle();
    assert.deepEqual(waiting.map(promptOf), ['street 1'], 'one request only');
    const signs = text.children;
    assert.equal(signs.length, 3, 'every picture has its sign from the start');
    assert.match(signText(signs[0]), /^1 из 3 · Рисую…\|0:0/);
    assert.equal(signText(signs[1]), '2 из 3 · ждёт очереди|');
    assert.equal(signText(signs[2]), '3 из 3 · ждёт очереди|');

    waiting[0].ok(); await settle();
    assert.deepEqual(waiting.map(promptOf), ['street 1', 'street 2']);
    assert.match(signText(signs[1]), /^2 из 3 · Рисую…\|0:0/);
    assert.equal(chatSaves, 1, 'a finished picture is saved before the next one is waited for');
    assert.ok(message.mes.includes('/user/images/Rin/1.png'));

    // A failed one does not hold up the rest.
    waiting[1].fail(); await settle();
    assert.deepEqual(waiting.map(promptOf), ['street 1', 'street 2', 'street 3']);
    waiting[2].ok();
    assert.equal(await run, 'drawn');
    assert.equal((message.mes.match(/\/user\/images\/Rin\//g) || []).length, 2);
    assert.equal(drawnToday(host.getSettings()), 2, 'two arrived, the failed one does not count');
});

test('a single picture has no number on its sign', async () => {
    const { text } = start(['street 1']);
    const run = processMessage(0, { now: true });
    await settle();
    assert.match(signText(text.children[0]), /^Рисую…\|/);
    waiting[0].ok();
    await run;
});

test('a waiting picture can be stopped: it is never requested, and the line goes on in order', async () => {
    const { text } = start(['street 1', 'street 2', 'street 3']);
    const run = processMessage(0, { now: true });
    await settle();
    text.children[1].cancel(); await settle();
    assert.deepEqual(waiting.map(promptOf), ['street 1'], 'the third one still waits for the first');
    waiting[0].ok(); await settle();
    assert.deepEqual(waiting.map(promptOf), ['street 1', 'street 3']);
    waiting[1].ok();
    await run;
});

test('a chat closed meanwhile: what has not started is not started, and its tag stays as it was', async () => {
    const { message } = start(['street 1', 'street 2']);
    const run = processMessage(0, { now: true });
    await settle();
    context.chat.length = 0;
    waiting[0].ok();
    await run;
    assert.equal(waiting.length, 1);
    assert.ok(message.mes.includes(tag('street 2')));
});

test('a connection changed meanwhile does not get the pictures that still wait', async () => {
    const { settings } = start(['street 1', 'street 2']);
    const run = processMessage(0, { now: true });
    await settle();
    settings.endpoint = 'https://other.example';
    waiting[0].ok(); await settle();
    assert.ok(waiting[1].url.startsWith('https://svc.example/'));
    waiting[1].ok();
    await run;
});
