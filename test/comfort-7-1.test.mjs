// Release 0.16.0 (comfort plan, release 7.1): the fixes from the review of 0.9.0–0.15.0.
// The draws here go through the real entry points (processMessage, generateForTag, generateStandalone, getSettings)
// against a stand-in tavern, a stand-in page and a stand-in network: what is checked is the request that leaves.
import test from 'node:test';
import assert from 'node:assert/strict';

// ── stand-ins ──

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
/** A picture whose bytes can be told from another's: the same tiny PNG with a mark after its end. */
const picture = (mark) => Buffer.concat([PNG, Buffer.from(`#${mark}`)]);
const b64 = (mark) => picture(mark).toString('base64');
const isPng = (bytes) => bytes.subarray(0, 8).equals(PNG.subarray(0, 8));

class FakeEl {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.isConnected = true; this.dataset = {}; this.style = {}; this.className = ''; }
    get classList() { const el = this; return { contains: (c) => el.className.split(' ').includes(c), add() {}, remove() {}, toggle() {} }; }
    appendChild(c) { this.children.push(c); return c; }
    append(...c) { this.children.push(...c); }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? (k === 'src' ? this.src : null) ?? null; }
    hasAttribute(k) { return k in this.attrs; }
    addEventListener() {}
    querySelector() { return null; }
    querySelectorAll() { return []; }
    closest() { return null; }
    remove() { this.isConnected = false; }
    replaceWith(other) { this.isConnected = false; this.replacedBy = other; }
    // a canvas: remembers the last picture drawn on it and gives it back as its own bytes
    getContext() { const el = this; return { drawImage: (img) => { el.drawn = img.src; }, fillRect() {}, set fillStyle(v) {}, set imageSmoothingQuality(v) {} }; }
    toDataURL() { return `data:image/png;base64,${String(this.drawn || `,${PNG.toString('base64')}`).split(',')[1]}`; }
}
const mesEls = new Map();
function pageMessage(id) {
    const text = new FakeEl('div'), mes = new FakeEl('div');
    mes.querySelector = (sel) => (sel === '.mes_text' ? text : null);
    mesEls.set(id, mes);
    return { mes, text };
}
globalThis.document = {
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (t) => ({ nodeType: 3, data: t }),
    querySelector: (sel) => { const m = /mesid="(\d+)"/.exec(sel); return m ? mesEls.get(Number(m[1])) || null : null; },
    getElementById: () => null,
};
globalThis.FileReader = class {
    readAsDataURL(blob) {
        blob.arrayBuffer().then((buf) => { this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`; this.onloadend?.(); }, (e) => this.onerror?.(e));
    }
};
globalThis.Image = class {
    set src(v) {
        this._src = v; this.naturalWidth = 64; this.naturalHeight = 64; this.width = 64; this.height = 64;
        const ok = typeof v === 'string' && v.startsWith('data:') && isPng(Buffer.from(v.split(',')[1] || '', 'base64'));
        queueMicrotask(() => (ok ? this.onload?.() : this.onerror?.(new Error('not a picture'))));
    }
    get src() { return this._src; }
};
// The menu language of the code itself, whatever this machine speaks.
const memory = new Map([['sable_images_lang', 'ru']]);
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
const toasts = [];
globalThis.toastr = Object.fromEntries(['info', 'success', 'warning', 'error'].map(kind => [kind, (text) => toasts.push({ kind, text })]));

// The network: files of the tavern by path, the picture service, the tavern's own upload.
const files = new Map();          // path → Buffer | { status, type, body }
const sent = [];                  // every request, in order: { url, body }
let service = null;               // (url, options) → Response | Promise<Response>
const uploads = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    let body = null;
    try { body = typeof options.body === 'string' ? JSON.parse(options.body) : null; } catch { body = options.body; }
    sent.push({ url: u, body, headers: options.headers || {} });
    if (u === '/api/images/upload') { uploads.push(body); return new Response(JSON.stringify({ path: `/user/images/${body.ch_name}/${body.filename}.${body.format}` }), { status: 200 }); }
    if (u.startsWith('/user/images/')) {
        const f = files.get(u);
        if (!f) return new Response('gone', { status: 404 });
        if (Buffer.isBuffer(f)) return new Response(f, { status: 200, headers: { 'Content-Type': 'image/png' } });
        return new Response(f.body, { status: f.status || 200, headers: { 'Content-Type': f.type || 'text/html' } });
    }
    if (service) return await service(u, options, body);
    throw new Error(`unexpected request: ${u}`);
};
test.after(() => { globalThis.fetch = realFetch; });

const KEY = 'sk-test-0123456789abcdef';
const store = {};
let saves = 0, metaSaves = 0;
const context = {
    extensionSettings: store, chat: [], chatMetadata: {}, characterId: 0,
    characters: [{ name: 'Rin', avatar: 'Rin.png' }, { name: 'Mio', avatar: 'Mio.png' }],
    name1: 'Nora',
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    saveSettingsDebounced() { saves++; }, saveChat: async () => {}, saveMetadataDebounced() { metaSaves++; },
};
globalThis.SillyTavern = { getContext: () => context };

const { SETTINGS_KEY } = await import('../src/core/settings.js');
const host = await import('../src/st/host.js');
const { processMessage } = await import('../src/engine/process.js');
const { generateForTag, generateStandalone } = await import('../src/engine/generate.js');
const { fetchModelList } = await import('../src/engine/wardrobe-run.js');
const { PORTRAITS_META_KEY, STYLE_META_KEY } = await import('../src/core/captions.js');
const { standaloneSettings, standaloneTag, drawCostLines } = await import('../src/core/from-words.js');
const { jobSettings } = await import('../src/core/profiles.js');
const { connectionProblem } = await import('../src/core/routes.js');
const { normalizeApiEndpoint } = await import('../src/core/requests.js');
const { naiTokenVerdict, modelListVerdict, checkKey, nextStep } = await import('../src/core/check.js');
const { collectPictureTags } = await import('../src/core/message.js');
const { listedNpcs } = await import('../src/core/refs.js');
const { personHasThings, npcOwner } = await import('../src/core/wardrobe.js');
const { widenNames, wordBoundaryIncludes, NAMES_WIDENED_FLAG } = await import('../src/core/names.js');
const { safeServiceText, failureCode } = await import('../src/core/failures.js');
const nl = await import('../nai-library.js');
const { NAI_HOUSE_VIBES, NAI_MODEL_V5 } = await import('../nai-comics.js');

const tag = (prompt, src = '[IMG:GEN]') => `<img data-iig-instruction='${JSON.stringify({ style: 's', prompt })}' src="${src}">`;
const parsed = (prompt) => ({ prompt, style: 's', isNewFormat: true, instruction: { style: 's', prompt }, fullMatch: tag(prompt) });
const pictureAnswer = (mark = 'drawn') => new Response(JSON.stringify({ choices: [{ message: { images: [{ b64_json: b64(mark) }] } }] }), { status: 200 });
/** The pictures one chat-completions request carried, as their marks. */
const marksOf = (body) => (body?.messages?.[0]?.content || []).filter(p => p.type === 'image_url')
    .map(p => Buffer.from(p.image_url.url.split(',')[1], 'base64').subarray(PNG.length).toString().replace(/^#/, ''));
const textOf = (body) => (body?.messages?.[0]?.content || []).find(p => p.type === 'text')?.text || '';
const serviceCalls = () => sent.filter(r => r.url.startsWith('https://'));

/** A fresh set of settings for a prose service that takes pictures, with a new empty chat. */
function start(over = {}) {
    for (const k of Object.keys(store)) delete store[k];
    store[SETTINGS_KEY] = { enabled: true, apiType: 'openai', endpoint: 'https://svc.example', apiKey: KEY, model: 'nano-banana-pro', [NAMES_WIDENED_FLAG]: true, ...over };
    context.chat.length = 0;
    context.chatMetadata = {};
    context.characterId = 0;
    context.name1 = 'Nora';
    files.clear(); sent.length = 0; uploads.length = 0; toasts.length = 0; mesEls.clear();
    service = () => pictureAnswer();
    return host.getSettings();
}

// ── 1. names ──

test('1a: a row without a typed name is found by any word of the card\'s own name, as before 0.11.0', async () => {
    const s = start();
    context.characters[0] = { name: 'Kai — the sixth', avatar: 'Kai.png' };
    try {
        s.perCharacterRefs = { 'Kai — the sixth': { charRef: { name: '', imagePath: '/user/images/refs/kai.png' }, userRef: { name: '' }, npcReferences: [] } };
        files.set('/user/images/refs/kai.png', picture('kai-face'));
        await generateForTag(parsed('kai sits by the window'));
        assert.deepEqual(marksOf(serviceCalls()[0].body), ['kai-face'], 'the portrait went with the request');
        sent.length = 0;
        await generateForTag(parsed('an empty street at night'));
        assert.deepEqual(marksOf(serviceCalls()[0].body), [], 'nobody named: no portrait');
    } finally { context.characters[0] = { name: 'Rin', avatar: 'Rin.png' }; }
});

test('1a: a TYPED name stays whole: one word of it does not send the portrait', async () => {
    const s = start();
    s.perCharacterRefs = { Rin: { charRef: { name: 'Rin Vale', imagePath: '/user/images/refs/rin.png' }, userRef: { name: '' }, npcReferences: [] } };
    files.set('/user/images/refs/rin.png', picture('rin-face'));
    await generateForTag(parsed('vale of mist, a lone figure'));
    assert.deepEqual(marksOf(serviceCalls()[0].body), []);
    sent.length = 0;
    await generateForTag(parsed('Rin Vale at the gate'));
    assert.deepEqual(marksOf(serviceCalls()[0].body), ['rin-face']);
});

test('1b: names typed before whole names get their single words added, once, and the person can delete them', async () => {
    for (const k of Object.keys(store)) delete store[k];
    store[SETTINGS_KEY] = {
        enabled: true, apiType: 'openai', endpoint: 'https://svc.example', apiKey: KEY, model: 'nano-banana-pro',
        charRef: { name: 'Flat Hero' },
        perCharacterRefs: { Rin: { charRef: { name: 'Rin Vale', imagePath: '/user/images/refs/rin.png' }, userRef: { name: 'Nora, Нора' }, npcReferences: [{ name: 'Old Tom; Tom', id: 'p1' }, { name: '' }] } },
    };
    files.clear(); sent.length = 0; saves = 0;
    files.set('/user/images/refs/rin.png', picture('rin-face'));
    const s = host.getSettings();
    const rows = s.perCharacterRefs.Rin;
    assert.equal(rows.charRef.name, 'Rin Vale, Rin, Vale', 'the person sees the added names in the field');
    assert.equal(rows.userRef.name, 'Nora, Нора', 'single words already: nothing to add');
    assert.equal(rows.npcReferences[0].name, 'Old Tom; Tom, Old', 'a word that is already a name is not repeated');
    assert.equal(rows.npcReferences[1].name, '');
    assert.equal(s.charRef.name, 'Flat Hero, Flat, Hero', 'the flat rows too');
    assert.equal(s[NAMES_WIDENED_FLAG], true);
    assert.ok(saves > 0, 'the change is saved');
    // The upgrade keeps what worked: the short name still sends the portrait.
    service = () => pictureAnswer();
    await generateForTag(parsed('Rin at the gate'));
    assert.deepEqual(marksOf(serviceCalls()[0].body), ['rin-face']);
    // The person deletes a word; it never comes back, and a name typed from now on stays whole.
    rows.charRef.name = 'Rin Vale, Rin';
    rows.npcReferences.push({ name: 'New Person', id: 'p2' });
    host.getSettings(); host.getSettings();
    assert.equal(rows.charRef.name, 'Rin Vale, Rin');
    assert.equal(rows.npcReferences[2].name, 'New Person');
});

test('1b: widenNames by itself', () => {
    assert.equal(widenNames('Kai Vale'), 'Kai Vale, Kai, Vale');
    assert.equal(widenNames('Kai'), 'Kai');
    assert.equal(widenNames('Kai Vale, kai'), 'Kai Vale, kai, Vale');
    assert.equal(widenNames('J R Smith'), 'J R Smith, Smith', 'a single letter is no name');
    assert.equal(widenNames(''), '');
});

test('1c: a digit right after a name is part of it', async () => {
    assert.equal(wordBoundaryIncludes('unit 2', 'unit 20 walks in'), false);
    assert.equal(wordBoundaryIncludes('unit 2', 'unit 2 walks in'), true);
    assert.equal(wordBoundaryIncludes('eva', 'eva01 on the pad'), false);
    assert.equal(wordBoundaryIncludes('2b', 'a2b'), false);
    const s = start();
    s.perCharacterRefs = { Rin: { charRef: { name: '' }, userRef: { name: '' }, npcReferences: [{ name: 'Unit 2', id: 'u2', imagePath: '/user/images/refs/u2.png' }] } };
    files.set('/user/images/refs/u2.png', picture('unit2-face'));
    await generateForTag(parsed('Unit 20 stands in the hangar'));
    assert.deepEqual(marksOf(serviceCalls()[0].body), [], 'somebody else\'s portrait is not sent');
    sent.length = 0;
    await generateForTag(parsed('Unit 2 stands in the hangar'));
    assert.deepEqual(marksOf(serviceCalls()[0].body), ['unit2-face']);
});

// ── 3. seed values ──

test('3: the new seed values come once, and only into an entry that still has the seed\'s own name', () => {
    const oldStyle = 'muted colors, dim lighting, low key, detailed skin, glossy skin';
    const oldNeg = 'lowres, artistic error, worst quality, bad quality, jpeg artifacts, very displeasing, watermark, logo, signature, text, speech bubble, chibi, bad anatomy, bad hands, extra digits, fewer digits, animal ears, tattoo, flat color, flat shading, plastic skin, airbrushed';
    const renamed = {
        naiStyles: [{ id: 'house-v5', name: 'My soft look', model: 'v5', value: oldStyle }],
        naiNegatives: [{ id: 'house-neg', name: 'мой негатив', value: oldNeg }],
        naiActiveStyle: { v5: 'house-v5' }, naiActiveNegative: 'house-neg',
    };
    nl.ensureNaiLibrary(renamed);
    assert.equal(renamed.naiStyles[0].value, oldStyle, 'a renamed entry is the person\'s own');
    assert.equal(renamed.naiNegatives[0].value, oldNeg);

    const english = { naiStyles: [{ id: 'house-v5', name: 'House V5', model: 'v5', value: oldStyle }], naiNegatives: [{ id: 'house-neg', name: 'House negative', value: oldNeg }], naiActiveStyle: {}, naiActiveNegative: '' };
    nl.ensureNaiLibrary(english);
    assert.equal(english.naiStyles[0].value, nl.NAI_DEFAULT_STYLE_V5, 'a seed stored in the English menu is still the seed');
    assert.equal(english.naiNegatives[0].value, nl.NAI_DEFAULT_NEGATIVE);

    // The person puts the old words back by hand: the next start must not take them away again.
    english.naiStyles[0].value = oldStyle;
    assert.equal(nl.ensureNaiLibrary(english), false);
    assert.equal(english.naiStyles[0].value, oldStyle);
});

// Registered before the other NovelAI account tests: the plugin is asked for its lists only on the first draw of a page load.
test('5 (U4): NovelAI paid portraits come from the chat the draw started in, even when another opens while the plugin answers', async () => {
    const s = start({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: NAI_MODEL_V5, novelaiAllowAnlas: true, novelaiPortraitRefs: true });
    s.perCharacterRefs = {
        Rin: { charRef: { name: 'Rin' }, userRef: { name: 'Nora', imagePath: '/user/images/refs/nora.png' }, npcReferences: [] },
        Mio: { charRef: { name: 'Mio' }, userRef: { name: 'Nora', imagePath: '/user/images/refs/mio-nora.png' }, npcReferences: [] },
    };
    files.set('/user/images/refs/nora.png', picture('nora-A'));
    files.set('/user/images/refs/mio-nora.png', picture('WRONG-nora'));
    let body = null, switched = false;
    const before = globalThis.fetch;
    globalThis.fetch = async (u, o = {}) => {
        u = String(u);
        if (u.endsWith('/nai-vibe/vibes')) {
            // The first plugin answer is where the draw waits first: the other chat opens right here.
            if (!switched) { switched = true; switchChat([{ is_user: false, mes: 'hello' }]); }
            return new Response(JSON.stringify([...NAI_HOUSE_VIBES.day, ...NAI_HOUSE_VIBES.night, { name: 'mine' }].map(v => ({ name: v.name }))), { status: 200 });
        }
        if (u.endsWith('/nai-vibe/refs')) return new Response('[]', { status: 200 });
        if (u.endsWith('/nai-vibe/generate')) { body = JSON.parse(o.body); return new Response(b64('nai'), { status: 200 }); }
        return before(u, o);
    };
    try { await generateForTag(parsed('1girl, nora, street')); } finally { globalThis.fetch = before; }
    assert.equal(switched, true);
    const marks = (body.precise_refs || []).map(r => Buffer.from(r.image.split(',')[1], 'base64').subarray(PNG.length).toString());
    assert.deepEqual(marks, ['#nora-A']);
});

// ── 4. draw from words ──

test('4: one tap of «Нарисовать» is one request, whatever the panel\'s retry setting says', async () => {
    const live = start({ maxRetries: 3, retryDelay: 1 });
    service = () => new Response('upstream timed out', { status: 503 });
    const settings = standaloneSettings(jobSettings(live));
    await assert.rejects(generateStandalone(standaloneTag({ kind: 'item', words: 'red silk dress', settings }), settings));
    assert.equal(serviceCalls().length, 1);
    // The same failure in a chat draw is retried, as the panel says.
    sent.length = 0;
    await assert.rejects(generateForTag(parsed('a street')));
    assert.equal(serviceCalls().length, 4);
});

test('4: no vibe rides along with a standalone NovelAI draw, the built-in one included', async () => {
    const live = start({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: 'nai-diffusion-4-5-full', novelaiVibes: [{ name: 'mine', strength: 0.6, enabled: true }] });
    const house = [...NAI_HOUSE_VIBES.day, ...NAI_HOUSE_VIBES.night].map(v => ({ name: v.name }));
    let generateBody = null;
    service = null;
    const plugin = async (u, options, body) => {
        if (u.endsWith('/vibes')) return new Response(JSON.stringify([...house, { name: 'mine' }]), { status: 200 });
        if (u.endsWith('/refs')) return new Response('[]', { status: 200 });
        if (u.endsWith('/generate')) { generateBody = body; return new Response(b64('nai'), { status: 200 }); }
        return new Response('', { status: 404 });
    };
    const before = globalThis.fetch;
    globalThis.fetch = (u, o = {}) => (String(u).startsWith('/api/plugins/nai-vibe') ? plugin(String(u), o, o.body ? JSON.parse(o.body) : null) : before(u, o));
    try {
        for (const plain of [false, true]) {
            const settings = standaloneSettings(jobSettings(live), { plain });
            generateBody = null;
            await generateStandalone(standaloneTag({ kind: 'item', words: 'red silk dress', settings, plain }), settings);
            assert.ok(generateBody, 'the plugin was asked for the picture');
            assert.deepEqual(generateBody.vibes, [], `no vibe (plain = ${plain})`);
            assert.equal(generateBody.allow_anlas, undefined, 'and nothing paid');
        }
        // The same account in a chat draw still sends the ticked vibe: only the standalone draw goes without.
        generateBody = null;
        await generateForTag(parsed('1girl, street'));
        assert.deepEqual(generateBody.vibes.map(v => v.name), ['mine']);
    } finally { globalThis.fetch = before; }
});

test('4: the price line names the model the proxy is really asked for', () => {
    const p = drawCostLines({ apiType: 'novelai', novelaiVia: 'proxy', novelaiModel: 'nai-diffusion-5-full-medium' });
    assert.match(p.who, /V5 Full/);
    assert.doesNotMatch(p.who, /Medium/);
    assert.match(drawCostLines({ apiType: 'novelai', novelaiVia: 'naistera', novelaiModel: 'nai-diffusion-5-full-medium' }).who, /V5 Medium/, 'Naistera does have it');
    assert.match(drawCostLines({ apiType: 'novelai', novelaiVia: 'account', novelaiModel: NAI_MODEL_V5 }).who, /V5 Full/);
});

// ── 5. a chat switch or a deleted message during a draw ──

/** Open another character's chat the way the tavern does: the same array refilled, new metadata, another card. */
function switchChat(messages, meta = {}) {
    context.characterId = 1;
    context.chat.length = 0;
    context.chat.push(...messages);
    context.chatMetadata = meta;
    context.name1 = 'Kenji';
}

test('5: a chat opened during a draw lends it nothing and gets nothing written into it', async () => {
    const s = start({ previousPicture: true, slayStyle: 'ink', slayStyleName: 'Ink' });
    s.perCharacterRefs = {
        Rin: { charRef: { name: 'Rin', imagePath: '/user/images/refs/rin.png' }, userRef: { name: 'Nora', imagePath: '/user/images/refs/nora.png' }, npcReferences: [] },
        Mio: { charRef: { name: 'Rin', imagePath: '/user/images/refs/mio-rin.png' }, userRef: { name: 'Nora', imagePath: '/user/images/refs/mio-nora.png' }, npcReferences: [] },
    };
    for (const [name, mark] of [['rin', 'rin-face'], ['nora', 'nora-A'], ['mio-rin', 'WRONG-face'], ['mio-nora', 'WRONG-nora']]) files.set(`/user/images/refs/${name}.png`, picture(mark));
    files.set('/user/images/Rin/earlier.png', picture('prev-A'));
    files.set('/user/images/Mio/other.png', picture('WRONG-prev'));
    const message = { is_user: false, mes: `text ${tag('Rin and Nora by the window')}` };
    context.chat.push({ is_user: false, mes: tag('opening', '/user/images/Rin/earlier.png') }, message);
    const metaA = context.chatMetadata;
    pageMessage(1);

    // The service holds its answer; the first portrait file is slow, and the person switches chats meanwhile.
    let release;
    const gate = new Promise(r => { release = r; });
    const before = globalThis.fetch;
    let switched = false;
    const metaB = {};
    globalThis.fetch = async (u, o) => {
        if (String(u) === '/user/images/refs/rin.png' && !switched) {
            switched = true;
            switchChat([{ is_user: false, mes: tag('other chat', '/user/images/Mio/other.png') }, { is_user: false, mes: 'hello' }], metaB);
            await gate;
        }
        return before(u, o);
    };
    try {
        const run = processMessage(1);
        await new Promise(r => setTimeout(r, 20));
        assert.equal(switched, true, 'the switch happened while the portrait was loading');
        release();
        await run;
    } finally { globalThis.fetch = before; }

    const call = serviceCalls()[0];
    assert.deepEqual(marksOf(call.body), ['rin-face', 'nora-A', 'prev-A'], 'the portraits and the previous picture of the chat the draw started in');
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].ch_name, 'Rin', 'the file goes to the folder of the chat the draw started in');
    assert.deepEqual(metaB, {}, 'nothing is written into the chat that is open now');
    assert.equal(metaA[PORTRAITS_META_KEY], undefined, 'and the chat it started in is no longer open: no record at all');
    assert.equal(metaA[STYLE_META_KEY], undefined);
});

test('5: a draw that ends in its own chat does write the record there', async () => {
    const s = start({ slayStyle: 'ink', slayStyleName: 'Ink' });
    s.perCharacterRefs = { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/refs/rin.png' }, userRef: { name: '' }, npcReferences: [] } };
    files.set('/user/images/refs/rin.png', picture('rin-face'));
    const message = { is_user: false, mes: tag('Rin by the window') };
    context.chat.push(message);
    pageMessage(0);
    await processMessage(0);
    const saved = `iig_${Object.keys(context.chatMetadata[PORTRAITS_META_KEY] || {})[0]?.slice(4) || ''}`;
    assert.deepEqual(Object.values(context.chatMetadata[PORTRAITS_META_KEY])[0], [['Rin', 'sent']]);
    assert.equal(Object.values(context.chatMetadata[STYLE_META_KEY])[0], 'Ink');
    assert.ok(message.mes.includes(saved), 'the picture is written into the message');
});

test('5: a message deleted during the draw leaves no record behind', async () => {
    const s = start({ slayStyle: 'ink', slayStyleName: 'Ink' });
    s.perCharacterRefs = { Rin: { charRef: { name: 'Rin', imagePath: '/user/images/refs/rin.png' }, userRef: { name: '' }, npcReferences: [] } };
    files.set('/user/images/refs/rin.png', picture('rin-face'));
    context.chat.push({ is_user: false, mes: 'first' }, { is_user: false, mes: tag('Rin by the window') });
    pageMessage(1);
    service = async () => { context.chat.splice(1, 1); return pictureAnswer(); };
    await processMessage(1);
    assert.deepEqual(context.chatMetadata, {});
});

test('5: the previous picture is a saved picture of this tavern that really is one; otherwise the next earlier one', async () => {
    start({ previousPicture: true });
    files.set('/user/images/Rin/good.png', picture('good'));
    files.set('/user/images/Rin/page.png', { status: 200, type: 'text/html', body: '<!DOCTYPE html><html>signed out</html>' });
    files.set('/user/images/Rin/clip.mp4', picture('video-bytes'));
    context.chat.push(
        { is_user: false, mes: tag('one', '/user/images/Rin/good.png') },
        { is_user: false, mes: tag('two', '/user/images/Rin/page.png') },
        { is_user: false, mes: `<video data-iig-instruction='{"prompt":"clip"}' src="/user/images/Rin/clip.mp4"></video>` },
        { is_user: false, mes: tag('elsewhere', '//other.example/user/images/x.png') },
        { is_user: false, mes: tag('settings', '/api/settings/get') },
        { is_user: false, mes: tag('now') },
    );
    await generateForTag(parsed('a street at night'), { messageId: 5 });
    assert.deepEqual(marksOf(serviceCalls()[0].body), ['good']);
    const asked = sent.map(r => r.url);
    assert.ok(!asked.some(u => u.includes('other.example')), 'another site is never asked');
    assert.ok(!asked.includes('/api/settings/get') && !asked.includes('/user/images/Rin/clip.mp4'), 'only picture files of the tavern are read');
});

// ── 6. «Проверить» ──

test('6: the own-account check says only what the tavern\'s answer shows', () => {
    assert.equal(naiTokenVerdict(400, null).code, 'missing');
    for (const status of [401, 403, 404, 500, 502, 503]) {
        const v = naiTokenVerdict(status, null);
        assert.equal(v.code, 'unreachable', `${status} is not «no token»`);
        assert.match(v.text, /не ответила/);
        assert.doesNotMatch(v.text, /нет токена/);
    }
    assert.equal(naiTokenVerdict(200, {}).code, 'unknown', 'an empty answer is not an accepted token');
    assert.doesNotMatch(naiTokenVerdict(200, {}).text, /Токен NovelAI принят/);
    assert.equal(naiTokenVerdict(200, { tier: 3 }).code, 'ok');
    assert.equal(naiTokenVerdict(200, { tier: 0 }).code, 'ok', 'the lowest plan is still an answer about the account');
});

test('6: a model list proves the address answers, not that the key is good', () => {
    const v = modelListVerdict(12);
    assert.equal(v.code, 'reachable');
    assert.match(v.text, /Адрес отвечает/);
    assert.doesNotMatch(v.text, /принимает ключ/);
    const s = { apiType: 'openai', endpoint: 'https://x.example', apiKey: 'k1', model: 'm' };
    const step = nextStep(s, { check: v });
    assert.equal(step.tone, 'ready');
    assert.doesNotMatch(step.text, /Подключение готово/);
    assert.match(nextStep(s, { check: { code: 'ok', text: '' } }).text, /^Подключение готово\./);
});

test('6: a changed key or address makes an earlier verdict somebody else\'s', () => {
    const s = { apiType: 'openai', endpoint: 'https://x.example', apiKey: 'k1', apiKeyFor: 'openai|https://x.example', model: 'm' };
    const key = checkKey(s);
    assert.notEqual(checkKey({ ...s, apiKey: 'k2' }), key, 'another key at the same address');
    assert.notEqual(checkKey({ ...s, endpoint: 'https://x.example/v2' }), key, 'another path on the same server');
    assert.equal(checkKey({ ...s }), key);
    const account = { apiType: 'novelai', novelaiVia: 'account', apiKey: 'left-over' };
    assert.equal(checkKey({ ...account, apiKey: 'other' }), checkKey(account), 'the own-account route sends no key of the panel');
});

// ── 8. no raw service answer ──

test('8: a failed answer is shown and logged as a status and a short safe text, never with the key', async () => {
    start();
    const body = JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}. You can find your key in the dashboard.`, type: 'invalid_request_error' }, debug: { authorization: `Bearer ${KEY}`, trace: 'x'.repeat(4000) } });
    service = () => new Response(body, { status: 401 });
    let error = null;
    try { await generateForTag(parsed('a street')); } catch (e) { error = e; }
    assert.ok(error);
    assert.match(error.message, /^API Error \(401\): Incorrect API key provided: \[key\]/);
    assert.ok(!error.message.includes(KEY));
    assert.ok(error.message.length < 220);
    assert.equal(failureCode(error), 'key', 'the advice still knows what happened');
    assert.ok(!host.getLog().includes(KEY), 'the kept log has no key');
    assert.ok(!host.getLog().includes('xxxxxxxxxx'), 'nor the raw body');

    // A page of markup instead of an answer: only the status is left.
    service = () => new Response('<!DOCTYPE html><html><body>Bad gateway <script>1</script></body></html>', { status: 502, statusText: 'Bad Gateway' });
    await assert.rejects(generateForTag(parsed('a street')), (e) => { assert.equal(e.message, 'API Error (502): Bad Gateway'); assert.equal(failureCode(e), 'busy'); return true; });

    assert.equal(safeServiceText('plain refusal: content policy'), 'plain refusal: content policy');
    assert.equal(safeServiceText(`denied for token ${KEY}`, [KEY]), 'denied for token [key]');
    assert.equal(safeServiceText('{"detail":"quota exceeded"}'), 'quota exceeded');
    assert.equal(safeServiceText(''), '');
    host.log('ERROR', `the service echoed ${KEY}`);
    host.toast('error', `the service echoed ${KEY}`);
    assert.ok(!host.getLog().includes(KEY));
    assert.ok(!toasts.some(t => t.text.includes(KEY)));
});

// ── 9. an address without a server name ──

test('9: «https://» names no server: nothing is sent and no key leaves', async () => {
    for (const address of ['https://', 'http://', 'https:///v1', '://', 'https://?x=1']) {
        start({ endpoint: address });
        assert.equal(normalizeApiEndpoint(address), '', address);
        assert.match(connectionProblem(host.getSettings()), /нет имени сервера/, address);
        await assert.rejects(generateForTag(parsed('a street')), (e) => e.code === 'setup');
        await assert.rejects(fetchModelList({ endpoint: address, apiKey: KEY }));
        const live = host.getSettings();
        const settings = standaloneSettings(jobSettings(live));
        await assert.rejects(generateStandalone(standaloneTag({ kind: 'item', words: 'red dress', settings }), settings), (e) => e.code === 'setup');
        assert.deepEqual(sent, [], `no request at all for «${address}»`);
    }
    start({ apiType: 'novelai', novelaiVia: 'proxy', endpoint: 'https://' });
    await assert.rejects(generateForTag(parsed('1girl')), (e) => e.code === 'setup');
    assert.deepEqual(sent, []);
    // A whole address still works, with or without the scheme.
    start({ endpoint: 'svc.example/v1' });
    await generateForTag(parsed('a street'));
    assert.equal(serviceCalls()[0].url, 'https://svc.example/v1/chat/completions');
    assert.equal(serviceCalls()[0].headers.Authorization, `Bearer ${KEY}`);
});

// ── 10. small ones ──

test('10 (U17): «redraw all» also draws stored instructions that match nothing on screen', async () => {
    const message = { mes: `${tag('stored and drawn', '/user/images/x/1.png')} [IMG:GEN:{"prompt":"old marker"}]`, extra: { display_text: tag('only in the display copy', '/user/images/x/9.png') } };
    const onScreen = [{ src: '/user/images/x/9.png', instruction: JSON.stringify({ style: 's', prompt: 'only in the display copy' }), nth: 0 }];
    assert.deepEqual((await collectPictureTags(message, onScreen)).map(j => j.tag.prompt), ['only in the display copy', 'stored and drawn', 'old marker']);
});

test('10 (U9): an extra person whose name is erased keeps their row while they own or wear something', () => {
    const w = { items: [{ id: 'i1', owner: npcOwner('p1') }, { id: 'i2' }], activeOutfits: { Rin: { people: { p2: { mode: 'full', slots: { full: 'i2' } } }, aside: { 'npc:p3': { mode: 'parts', slots: { top: 'i2' } } } } } };
    const refs = { npcReferences: [{ name: '', id: 'p1' }, { name: '', id: 'p2' }, { name: '', id: 'p3' }, { name: '', id: 'p4' }, { name: 'Tom', id: 'p5' }] };
    const keep = (npc) => Boolean(npc.id) && personHasThings(w, 'Rin', npc.id);
    assert.deepEqual(listedNpcs(refs, keep).map(x => x.npc.id), ['p1', 'p2', 'p3', 'p5']);
    assert.deepEqual(listedNpcs(refs).map(x => x.npc.id), ['p5'], 'without clothes an empty row is still dropped');
    assert.equal(personHasThings(w, 'Mio', 'p2'), false, 'an outfit belongs to one character\'s chats');
});
