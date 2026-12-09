// Fixes after the 4 Dec 2026 audit, package A: messages, redraw, saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    parseImageTags, withSrc, currentSrc, instructionAttribute, pickTag, pictureState, ERROR_SRC,
    legacyToImgTag, legacyMarkerSpan, tagFromPicture, markFailed, clearFailed,
} from '../src/core/tags.js';
import {
    parseMessageImageTags, findPictureTag, replaceTagInMessageSource, replacePathInMessage, recordPathChange, addedRoots,
} from '../src/core/message.js';
import { withImageMime, parseImageDataUrl } from '../src/core/requests.js';

const tag = (prompt, src = '[IMG:GEN]') => `<img data-iig-instruction='{"prompt":"${prompt}"}' src="${src}">`;
const SPACED = '/user/images/Some — Name/iig_2026.png';

// ── Н2: the real src attribute, whole ──

test('Н2: a saved path with spaces is read whole and checked whole', async () => {
    const asked = [];
    const tags = await parseImageTags(tag('a cat', SPACED), { fileExists: async (p) => { asked.push(p); return true; } });
    assert.deepEqual(asked, [SPACED]);
    assert.equal(tags.length, 0, 'the file is there: nothing to draw');
    const [forced] = await parseImageTags(tag('a cat', SPACED), { forceAll: true });
    assert.equal(forced.existingSrc, SPACED);
    assert.equal(currentSrc(tag('a cat', SPACED)), SPACED);
});

test('Н2: data-src in front of src is left alone, the real src is replaced', async () => {
    const markup = `<img data-src="/lazy.png" data-iig-instruction='{"prompt":"a cat"}' src="[IMG:GEN]">`;
    assert.equal(currentSrc(markup), '[IMG:GEN]');
    const done = withSrc(markup, SPACED);
    assert.ok(done.includes('data-src="/lazy.png"'));
    assert.equal(currentSrc(done), SPACED);
    assert.equal((await parseImageTags(done, { fileExists: async () => true })).length, 0, 'no marker left: not drawn again');
});

test('Н2: the word src= or a quote inside the instruction does not confuse the reader', () => {
    const markup = `<img data-iig-instruction='{"prompt":"a sign saying src=\\"x\\" here"}' src="/user/images/a b.png" alt="it's">`;
    assert.equal(currentSrc(markup), '/user/images/a b.png');
    assert.equal(instructionAttribute(markup), '{"prompt":"a sign saying src=\\"x\\" here"}');
    const done = withSrc(markup, '/user/images/new one.png');
    assert.equal(currentSrc(done), '/user/images/new one.png');
    assert.ok(done.includes(`alt="it's"`) && done.includes('src=\\"x\\"'));
});

test('Н2: an unquoted src is replaced, a missing one is added', () => {
    const bare = `<img data-iig-instruction='{"prompt":"p"}' src=[IMG:GEN]>`;
    assert.equal(currentSrc(bare), '[IMG:GEN]');
    assert.equal(withSrc(bare, '/user/images/a.png'), `<img data-iig-instruction='{"prompt":"p"}' src="/user/images/a.png">`);
    assert.equal(withSrc(`<img data-iig-instruction='{"prompt":"p"}'>`, '/user/images/a.png'), `<img data-iig-instruction='{"prompt":"p"}' src="/user/images/a.png">`);
    assert.equal(currentSrc(withSrc(`<img data-iig-instruction='{"prompt":"p"}' />`, '/a/b.png')), '/a/b.png');
});

// ── Н4: only the swipe the job started on ──

test('Н4: the same tag on another swipe stays as it was', async () => {
    const text = `a ${tag('a cat')} b`;
    const message = {
        mes: text, swipe_id: 0, swipes: [text, text], extra: { display_text: text },
        swipe_info: [{ extra: { display_text: text, extblocks: tag('a cat') } }, { extra: { display_text: text, extblocks: tag('a cat') } }],
    };
    const [t] = await parseMessageImageTags(message);
    replaceTagInMessageSource(message, t, withSrc(t.fullMatch, '/user/images/x/1.png'), { swipeId: 0 });
    assert.ok(message.mes.includes('/user/images/x/1.png'));
    assert.equal(message.swipes[0], message.mes);
    assert.equal(message.extra.display_text, message.mes);
    assert.ok(message.swipe_info[0].extra.display_text.includes('/user/images/x/1.png'));
    assert.ok(message.swipe_info[0].extra.extblocks.includes('/user/images/x/1.png'));
    assert.equal(message.swipes[1], text);
    assert.deepEqual(message.swipe_info[1].extra, { display_text: text, extblocks: tag('a cat') });
});

test('Н4: the person swiped away while it was drawing: the live fields belong to the other swipe', async () => {
    const text = `a ${tag('a cat')} b`;
    const message = { mes: text, swipe_id: 0, swipes: [text, text], extra: { display_text: text, extblocks: tag('a cat') }, swipe_info: [{ extra: {} }, { extra: {} }] };
    const [t] = await parseMessageImageTags(message);
    const [block] = (await parseMessageImageTags(message, { externalBlocks: true })).filter(x => x.sourceKey === 'extblocks');
    message.swipe_id = 1;
    replaceTagInMessageSource(message, t, 'DONE', { swipeId: 0 });
    replaceTagInMessageSource(message, block, 'DONE', { swipeId: 0 });
    assert.equal(message.mes, text);
    assert.equal(message.extra.display_text, text);
    assert.equal(message.extra.extblocks, tag('a cat'));
    assert.equal(message.swipes[0], 'a DONE b');
    assert.equal(message.swipes[1], text);
});

// ── Н5, Н6, Н10: lock, upload answer, deadline (the tavern is a stand-in object, the network a stand-in function) ──

function fakeTavern(chat) {
    const context = {
        extensionSettings: {}, chat, chatMetadata: {}, characters: [], getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
        saveSettingsDebounced() {}, saveChat: async () => {},
    };
    globalThis.SillyTavern = { getContext: () => context };
    return context;
}

test('Н5: a second call for the same message stops at the lock, and the lock is released on an early exit', async () => {
    const context = fakeTavern([{ is_user: false, mes: tag('a cat', '/user/images/x/there.png') }]);
    const { getSettings } = await import('../src/st/host.js');
    const { processMessage } = await import('../src/engine/process.js');
    getSettings().enabled = true;
    const realFetch = globalThis.fetch, realDocument = globalThis.document;
    const answers = [];
    let pageLookups = 0;
    globalThis.fetch = () => new Promise(resolve => answers.push(resolve));
    globalThis.document = { querySelector: () => { pageLookups++; return null; } };
    try {
        const auto = processMessage(0);                      // waits for the «is the file there» answer
        await processMessage(0);                             // a second automatic pass
        await processMessage(0, { force: true });            // the message's own redraw button, pressed meanwhile
        assert.equal(answers.length, 1, 'only the first call got as far as the file check');
        assert.equal(pageLookups, 0, 'the redraw did not start next to it');
        answers[0]({ status: 200 });
        await auto;
        const again = processMessage(0);
        assert.equal(answers.length, 2, 'the lock was released: the next pass runs');
        answers[1]({ status: 200 });
        await again;
    } finally { globalThis.fetch = realFetch; globalThis.document = realDocument; }
    assert.ok(context.chat[0].mes.includes('there.png'));
});

test('Н6: an upload answer without a path is an error, not a path', async () => {
    fakeTavern([]);
    const { uploadImage } = await import('../src/st/files.js');
    const realFetch = globalThis.fetch;
    let reply = {}, sent = null;
    globalThis.fetch = async (url, options) => { sent = { url, options }; return new Response(JSON.stringify(reply), { status: 200 }); };
    try {
        await assert.rejects(uploadImage({ base64: 'QUJD', folder: 'x', filename: 'f' }), /не вернул путь/);
        reply = { path: '   ' };
        await assert.rejects(uploadImage({ base64: 'QUJD', folder: 'x', filename: 'f' }), /не вернул путь/);
        reply = { path: '/user/images/x/f.png' };
        assert.equal(await uploadImage({ base64: 'QUJD', folder: 'x', filename: 'f' }), '/user/images/x/f.png');
        assert.ok(sent.options.signal, 'Н10: the upload runs under a deadline');
    } finally { globalThis.fetch = realFetch; }
});

test('Н10: the deadline also covers a body that stalls after the headers', async () => {
    const { timedFetch } = await import('../src/st/files.js');
    const realFetch = globalThis.fetch;
    const stalled = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    globalThis.fetch = async (url, { signal }) => ({ status: 200, statusText: 'OK', headers: new Headers(), arrayBuffer: () => stalled(signal) });
    try {
        await assert.rejects(timedFetch('https://pictures.example/a.png', {}, 20), /timed out/);
        globalThis.fetch = async () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
        const r = await timedFetch('https://pictures.example/a.json', {}, 1000);
        assert.deepEqual(await r.json(), { ok: true });
        globalThis.fetch = async () => new Response('busy', { status: 429, statusText: 'Too Many' });
        const bad = await timedFetch('https://pictures.example/a.json', {}, 1000);
        assert.equal(bad.ok, false);
        assert.equal(bad.status, 429);
        assert.equal(await bad.text(), 'busy');
    } finally { globalThis.fetch = realFetch; }
});

// ── Н8: what a reload left behind ──

test('Н8: stored error markers and never-drawn tags are told apart from pictures', () => {
    assert.equal(pictureState(ERROR_SRC), 'error');
    assert.equal(pictureState('/user/images/x/a.png', true), 'error');
    assert.equal(pictureState('/scripts/extensions/third-party/x/error.svg'), 'error');
    assert.equal(pictureState('[IMG:GEN]'), 'pending');
    assert.equal(pictureState(''), 'pending');
    assert.equal(pictureState(null), 'pending');
    assert.equal(pictureState(SPACED), 'live');
    assert.equal(pictureState('https://pictures.example/a.png'), 'other');
});

// ── Н11, Н16: the picture's own button always finds its own instruction ──

test('Н16: an instruction kept only in the display text is found', async () => {
    const message = { mes: 'plain', extra: { display_text: `shown ${tag('a cat', '/user/images/x/a.png')}` } };
    const [t] = await findPictureTag(message, { src: '/user/images/x/a.png', instruction: '{"prompt":"a cat"}' });
    assert.equal(t.prompt, 'a cat');
    replaceTagInMessageSource(message, t, withSrc(t.fullMatch, '/user/images/x/b.png'));
    assert.equal(message.mes, 'plain');
    assert.ok(message.extra.display_text.includes('/user/images/x/b.png'));
});

test('Н16: a block picture is found with the ExtBlocks switch off', async () => {
    const message = { mes: 'plain', extra: { extblocks: tag('a cat', '/user/images/x/a.png') } };
    assert.equal((await parseMessageImageTags(message, { forceAll: true })).length, 0, 'the automatic pass still honours the switch');
    const [t] = await findPictureTag(message, { src: '/user/images/x/a.png', instruction: '' });
    assert.equal(t.sourceKey, 'extblocks');
});

test('Н16: a picture found in no stored text is drawn from its own instruction', async () => {
    const [t] = await findPictureTag({ mes: 'nothing here' }, { src: SPACED, instruction: `{"prompt":"it's a cat","aspect_ratio":"2:3"}` });
    assert.equal(t.prompt, "it's a cat");
    assert.equal(t.aspectRatio, '2:3');
    assert.equal(t.existingSrc, SPACED);
    assert.equal(t.isNewFormat, true);
    assert.deepEqual(await findPictureTag({ mes: 'nothing here' }, { src: '', instruction: 'not an instruction' }), []);
    assert.deepEqual(await tagFromPicture({}), []);
});

test('Н16: prompts that start alike, and pictures with the very same instruction, each get their own tag', async () => {
    const long = 'the same first thirty characters of a prompt, then';
    const message = { mes: `${tag(`${long} one`)} ${tag(`${long} two`)} ${tag('twin')} ${tag('twin', '/user/images/x/t.png')} ${tag('twin')}` };
    const [second] = await findPictureTag(message, { src: '[IMG:GEN]', instruction: `{"prompt":"${long} two"}` });
    assert.equal(second.prompt, `${long} two`);
    const all = await parseMessageImageTags(message, { forceAll: true });
    assert.equal(pickTag(all, { instruction: '{"prompt":"twin"}', nth: 2 })[0].index, all[4].index);
    assert.equal(pickTag(all, { instruction: '{"prompt":"twin"}', nth: 0 })[0].index, all[2].index);
    assert.equal(pickTag(all, { instruction: '{"prompt":"twin"}', nth: 9 })[0].index, all[2].index, 'a count that does not fit falls back to the first');
});

// ── Н19: only what the page added, never the extension's own nodes ──

test('Н19: own buttons, captions and placeholders, and text nodes, are not looked at again', () => {
    const el = (...classes) => ({ nodeType: 1, classList: { contains: (c) => classes.includes(c) } });
    const paragraph = el(), picture = el('sbi-image'), message = el('mes');
    const records = [
        { addedNodes: [paragraph, { nodeType: 3 }] },
        { addedNodes: [el('sbi-imgwrap'), el('sbi-stylecap'), el('sbi', 'sbi-ph'), el('sbi', 'sbi-ph', 'sbi-ph-error'), el('sbi-redo')] },
        { addedNodes: [picture, message] },
        { addedNodes: [] }, {},
    ];
    assert.deepEqual(addedRoots(records), [paragraph, picture, message]);
    assert.deepEqual(addedRoots([{ addedNodes: [el('sbi-stylecap')] }]), []);
});

// ── Л1: the old path of a redrawn picture ──

test('Л1: a redraw is remembered old → new, through several redraws', () => {
    const moved = new Map();
    recordPathChange(moved, '/user/images/x/1.png', '/user/images/x/2.png');
    recordPathChange(moved, '/user/images/x/2.png', '/user/images/x/3.png');
    assert.equal(moved.get('/user/images/x/1.png'), '/user/images/x/3.png');
    assert.equal(moved.get('/user/images/x/2.png'), '/user/images/x/3.png');
    recordPathChange(moved, '[IMG:GEN]', '/user/images/x/4.png');
    recordPathChange(moved, ERROR_SRC, '/user/images/x/4.png');
    recordPathChange(moved, '/user/images/x/3.png', '/user/images/x/3.png');
    assert.equal(moved.size, 2, 'markers and error pictures are shared by many tags: never mapped');
});

test('Л1: the old path is replaced in every copy of its own swipe, and other swipes keep theirs', () => {
    const old = '/user/images/x/1.png', now = '/user/images/x/$2.png';
    const other = `<img class="shown" src="${old}" data-iig-instruction="{&quot;prompt&quot;:&quot;a cat&quot;}">`;
    const message = {
        swipe_id: 0,
        mes: tag('a cat', now), extra: { display_text: `${other} and ${other}`, extblocks: other },
        swipes: [`shown ${other}`, `kept ${other}`], swipe_info: [{ extra: { display_text: other } }, { extra: { extblocks: other } }, {}],
    };
    assert.equal(replacePathInMessage(message, old, now, { swipeId: 0 }), true);
    assert.equal(message.extra.display_text.split(now).length, 3);
    assert.equal(message.extra.extblocks.includes(old), false);
    assert.equal(message.swipes[0].includes(old), false);
    assert.equal(message.swipe_info[0].extra.display_text.includes(old), false);
    assert.equal(message.swipes[1], `kept ${other}`, 'the other swipe keeps its own picture');
    assert.equal(message.swipe_info[1].extra.extblocks, other);
    assert.equal(replacePathInMessage(message, old, now, { swipeId: 0 }), false, 'nothing left to change');
    assert.equal(replacePathInMessage(null, old, now), false);
});

test('Л1: a path is replaced whole, never inside a longer file name', () => {
    const message = { mes: 'a /user/images/x/frame.png b /user/images/x/frame.png.webp c' };
    assert.equal(replacePathInMessage(message, '/user/images/x/frame.png', '/user/images/x/new.png'), true);
    assert.equal(message.mes, 'a /user/images/x/new.png b /user/images/x/frame.png.webp c');
});

// ── Л4: a downloaded picture without a type ──

test('Л4: a download with no type, or the «some bytes» type, is named by its bytes', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUg', jpg = '/9j/4AAQSkZJRg', webp = 'UklGRiQAAABXRUJQ';
    assert.equal(withImageMime(`data:;base64,${png}`), `data:image/png;base64,${png}`);
    assert.equal(withImageMime(`data:application/octet-stream;base64,${jpg}`), `data:image/jpeg;base64,${jpg}`);
    assert.equal(withImageMime(`data:binary/octet-stream;base64,${webp}`), `data:image/webp;base64,${webp}`);
    assert.equal(withImageMime('data:application/octet-stream;base64,QUJDRA=='), 'data:image/png;base64,QUJDRA==');
    assert.equal(parseImageDataUrl(withImageMime(`data:;base64,${jpg}`)).normalizedFormat, 'jpg');
    assert.equal(withImageMime(`data:image/webp;base64,${png}`), `data:image/webp;base64,${png}`, 'a picture type is trusted');
    const page = 'data:text/html;base64,PGh0bWw+';
    assert.equal(withImageMime(page), page);
    assert.throws(() => parseImageDataUrl(withImageMime(page)), /не картинка/);
    assert.equal(withImageMime('https://pictures.example/a.png'), 'https://pictures.example/a.png');
});

// ── Р11: the legacy [IMG:GEN:{…}] marker becomes an ordinary picture tag ──

test('Р11: a legacy marker turns into a picture tag that keeps its whole instruction', async () => {
    const text = `before [IMG:GEN:{"prompt":"a cat & a dog","style":"noir","aspect_ratio":"2:3"}] after`;
    const [legacy] = await parseImageTags(text);
    assert.equal(legacy.isNewFormat, false);
    const markup = legacyToImgTag(legacy);
    const [pending] = await parseImageTags(markup);
    assert.deepEqual(pending.instruction, legacy.instruction);
    assert.equal(pending.isNewFormat, true);

    // drawn: the marker is replaced in place, and after a reload it is a finished picture
    const message = { mes: text, swipe_id: 0, swipes: [text] };
    replaceTagInMessageSource(message, legacy, withSrc(markup, SPACED), { swipeId: 0 });
    assert.ok(message.mes.startsWith('before <img ') && message.mes.endsWith('> after'));
    assert.equal(message.mes.includes('[IMG:'), false);
    assert.equal(message.swipes[0], message.mes);
    assert.equal((await parseImageTags(message.mes, { fileExists: async () => true })).length, 0);
    const [again] = await parseImageTags(message.mes, { forceAll: true });
    assert.equal(again.existingSrc, SPACED);
    assert.equal(again.prompt, 'a cat & a dog');
    const [quoted] = await parseImageTags(legacyToImgTag({ instruction: { prompt: "it's <b>&amp;</b>" } }));
    assert.equal(quoted.prompt, "it's <b>&amp;</b>", 'an apostrophe or an ampersand in the instruction survives the attribute');
});

test('Р11: a failed legacy marker keeps its instruction for «Ещё раз»', async () => {
    const text = `[IMG:GEN:{"prompt":"a cat"}]`;
    const [legacy] = await parseImageTags(text);
    const failed = markFailed(legacyToImgTag(legacy));
    assert.equal(failed, `<img data-iig-error="1" data-iig-legacy="1" data-iig-instruction='{"prompt":"a cat"}' src="${ERROR_SRC}">`);
    const message = { mes: text };
    replaceTagInMessageSource(message, legacy, failed);
    assert.equal(message.mes, failed);
    assert.equal(pictureState(currentSrc(message.mes), true), 'error');
    assert.equal((await parseImageTags(message.mes)).length, 0, 'not drawn again on its own');
    const [t] = await findPictureTag(message, { src: '', instruction: JSON.stringify(legacy.instruction) });
    assert.equal(t.prompt, 'a cat');
    assert.equal(t.fullMatch, failed);
    // drawn on the next try: the failure mark goes, or the picture would be an error card again after a reload
    const drawn = withSrc(clearFailed(t.fullMatch), SPACED);
    assert.equal(drawn, `<img data-iig-legacy="1" data-iig-instruction='{"prompt":"a cat"}' src="${SPACED}">`);
    assert.equal(markFailed(markFailed(failed)), failed, 'marking twice changes nothing');
    assert.equal(clearFailed(drawn), drawn);
});

test('Р11: the marker is found in the rendered text even when it is split over several text nodes', () => {
    assert.deepEqual(legacyMarkerSpan(['Hello. [IMG:GEN:{"prompt":"a ] cat"}] Bye.']), { startNode: 0, startOffset: 7, endNode: 0, endOffset: 37 });
    assert.deepEqual(legacyMarkerSpan(['Hello. ', '[IMG:GEN:{', '"prompt"', ':', '"a cat"', '}] Bye.', ' more']), { startNode: 1, startOffset: 0, endNode: 5, endOffset: 2 });
    assert.deepEqual(legacyMarkerSpan(['one [IMG:', 'GEN:{"prompt":"x"}]']), { startNode: 0, startOffset: 4, endNode: 1, endOffset: 19 });
    assert.equal(legacyMarkerSpan(['no marker here']), null);
    assert.equal(legacyMarkerSpan(['[IMG:GEN:{"prompt":"cut off']), null);
    assert.equal(legacyMarkerSpan([]), null);
});

// ── 0.6.3: an apostrophe in the prompt cuts the element's own copy of the instruction ──

test('a picture whose on-screen instruction was cut at an apostrophe still finds its stored tag', async () => {
    const cgFull = `{"prompt":"kissing the corner of the woman's mouth, garage","aspect_ratio":"2:3"}`;
    const comicFull = `{"prompt":"comic, 3 panels, the woman's car door open"}`;
    const drawn = `{"prompt":"kissing the corner of the woman's mouth, earlier"}`;
    const img = (json, src = '[IMG:GEN]') => `<img
data-iig-instruction='${json}'
src="${src}"
/>`;
    const message = { mes: 'text only', extra: { extblocks: `<a>${img(drawn, '/user/images/x/old.png')}</a><b>${img(cgFull)}</b><c>${img(comicFull)}</c>` } };
    const seen = (json) => json.slice(0, json.indexOf("'"));   // what the browser keeps of a '…' attribute

    const [cg] = await findPictureTag(message, { src: '[IMG:GEN]', instruction: seen(cgFull), nth: 0 });
    assert.equal(cg.prompt, "kissing the corner of the woman's mouth, garage", 'the undrawn picture, not the drawn one that starts alike');
    assert.equal(cg.sourceKey, 'extblocks');
    const [comic] = await findPictureTag(message, { src: '[IMG:GEN]', instruction: seen(comicFull), nth: 0 });
    assert.equal(comic.prompt, "comic, 3 panels, the woman's car door open");

    assert.deepEqual(await findPictureTag(message, { src: '[IMG:GEN]', instruction: '{"p', nth: 0 }), [], 'a few characters match nothing');
    assert.deepEqual(await findPictureTag(message, { src: '[IMG:GEN]', instruction: '{"prompt":"something else entirely', nth: 0 }), []);
});
