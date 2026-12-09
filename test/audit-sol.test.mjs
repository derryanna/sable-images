import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ERROR_SRC, clearFailed, currentSrc, instructionAttribute, legacyToImgTag, markFailed, parseImageTags,
    pictureState, withSrc,
} from '../src/core/tags.js';
import {
    findPictureTag, parseMessageImageTags, recordPathChange, replacePathInMessage, replaceTagInMessageSource,
} from '../src/core/message.js';
import {
    KEY_MISMATCH_TEXT, NAISTERA_BASE, bindLegacyKey, connectionProblem, keyBinding, keyUsable,
    naisteraAutoSize, naisteraBaseFrom, originOf, rebindAfterAddress,
} from '../src/core/routes.js';
import { applyProfile, jobSettings, saveProfile, textConnection } from '../src/core/profiles.js';
import { planReferences, takeUsable } from '../src/core/refs.js';
import { base64ImageMime, buildOpenAIImagesRequest, mapRatioToImagesApiSize, withImageMime } from '../src/core/requests.js';
import { convertSlayV3Wardrobe, moveFlatRefsOnce } from '../src/core/migrate.js';
import { restoreRefs } from '../src/core/portraits.js';
import {
    canonicalWardrobePath, fileStillUsed, fullItem, injectionDepth, mayDeleteItemFile, outfitInjection,
    pathKey, pictureMimeOf, toggleItem, wornCount,
} from '../src/core/wardrobe.js';
import { extractNaiStyle, splitNaiTags } from '../nai-library.js';
import { buildNaisteraNaiBody, composeNaiPrompt } from '../nai-comics.js';

const pending = '[IMG:GEN]';
const finished = '/user/images/scene/new $2 frame.png';
const image = (prompt, src = pending) => `<img data-iig-instruction='${JSON.stringify({ prompt })}' src="${src}">`;
const legacy = (instruction) => `[IMG:GEN:${JSON.stringify(instruction)}]`;

// Message markup and persistence.

test('src replacement preserves surrounding attributes and both kinds of quoted paths', () => {
    const before = `<img data-src='/lazy frame.png' alt="src='/preview.png'" SRC \t=\n'/old frame.png' title='frame'>`;
    const after = `<img data-src='/lazy frame.png' alt="src='/preview.png'" src="${finished}" title='frame'>`;
    assert.equal(currentSrc(before), '/old frame.png');
    assert.equal(withSrc(before, finished), after);
    assert.equal(currentSrc(after), finished);
});

test('src insertion skips data-src and a quoted greater-than sign on a tag without src', () => {
    const before = `<img data-src=/lazy.png title='frame > margin' />`;
    assert.equal(currentSrc(before), '');
    assert.equal(withSrc(before, finished), `<img data-src=/lazy.png title='frame > margin' src="${finished}"/>`);
});

test('an entity-encoded instruction containing src= survives replacing an unquoted src', async () => {
    const encoded = '{&quot;prompt&quot;:&quot;label: src=&apos;draft&apos; &amp; paper&quot;}';
    const before = `<img data-iig-instruction="${encoded}" src=/user/images/draft.png?view=1 data-src=/lazy.png>`;
    assert.equal(currentSrc(before), '/user/images/draft.png?view=1');
    const after = withSrc(before, finished);
    assert.equal(after, `<img data-iig-instruction="${encoded}" src="${finished}" data-src=/lazy.png>`);
    assert.equal(instructionAttribute(after), encoded);
    const [tag] = await parseImageTags(after, { forceAll: true });
    assert.equal(tag.prompt, "label: src='draft' & paper");
});

test('a replaced src round-trips a literal ampersand followed by an entity name', { todo: 'withSrc does not escape ampersands before currentSrc decodes entities' }, () => {
    const path = '/user/images/scene/paper &quot; cut.png';
    assert.equal(currentSrc(withSrc(image('paper'), path)), path);
});

test('tag parsing keeps a quoted greater-than sign after the instruction inside the opening tag', { todo: 'the opening tag stops at a greater-than sign inside alt' }, async () => {
    const markup = `<img data-iig-instruction='{"prompt":"ink"}' alt="dark > light" src='${pending}'>`;
    const [tag] = await parseImageTags(`before ${markup} after`);
    assert.equal(tag.fullMatch, markup);
});

test('entity-quoted JSON strings can contain a literal closing brace', { todo: 'a brace inside an entity-quoted JSON string ends the scan early' }, async () => {
    const markup = `<img data-iig-instruction="{&quot;prompt&quot;:&quot;label } src=draft&quot;}" src="${pending}">`;
    const tags = await parseImageTags(markup);
    assert.deepEqual(tags.map(t => t.prompt), ['label } src=draft']);
});

test('adding a video src leaves its poster, child source and fallback text intact', async () => {
    const opening = `<video poster='/still frame.png' data-iig-instruction='{"prompt":"a turning page"}' controls>`;
    const content = `<source src='/user/images/example.webm'>Fallback</video>`;
    const [tag] = await parseImageTags(opening + content);
    assert.equal(tag.mediaTagName, 'video');
    assert.equal(tag.fullMatch, opening + content);
    assert.equal(currentSrc(tag.fullMatch), '');
    const path = '/user/images/scene/turning page.webm';
    assert.equal(withSrc(tag.fullMatch, path), opening.slice(0, -1) + ` src="${path}">` + content);
});

test('replacing a video src reads the opening tag even when a nested source uses the old path', () => {
    const old = '/user/images/scene/old clip.webm';
    const next = '/user/images/scene/new clip.webm';
    const content = `<source src='${old}'></video>`;
    const video = `<video data-src=/lazy.webm src='${old}'>${content}`;
    assert.equal(currentSrc(video), old);
    assert.equal(withSrc(video, next), `<video data-src=/lazy.webm src="${next}">${content}`);
});

test('a generation marker in a following non-picture attribute is not attached to an earlier image', { todo: 'the parser crosses the earlier image closing bracket to associate the marker' }, async () => {
    const text = `<img src='/decor.png'><span data-iig-instruction='{"prompt":"label"}'>label</span>`;
    assert.deepEqual(await parseImageTags(text, { forceAll: true }), []);
});

test('write-back targets the clicked copy of two identical tags on the same swipe', { todo: 'write-back replaces the first string match despite the selected tag index' }, async () => {
    const marker = image('folded paper');
    const text = `first ${marker} second ${marker}`;
    const message = { mes: text, swipe_id: 0, swipes: [text, text] };
    const [tag] = await findPictureTag(message, { src: pending, instruction: instructionAttribute(marker), nth: 1 });
    assert.equal(tag.index, text.lastIndexOf(marker));
    const drawn = withSrc(marker, finished);
    replaceTagInMessageSource(message, tag, drawn, { swipeId: 0 });
    const expected = `first ${marker} second ${drawn}`;
    assert.deepEqual([message.mes, ...message.swipes], [expected, expected, text]);
});

test('write-back without a swipe number uses the one stored swipe matching live text', async () => {
    const marker = image('folded paper');
    const text = `open ${marker}`;
    const message = { mes: text, swipes: [`other ${marker}`, text], swipe_info: [{}, { extra: { display_text: text } }] };
    const [tag] = await parseMessageImageTags(message);
    const drawn = withSrc(marker, finished);
    replaceTagInMessageSource(message, tag, drawn);
    assert.equal(message.mes, `open ${drawn}`);
    assert.deepEqual(message.swipes, [`other ${marker}`, `open ${drawn}`]);
    assert.equal(message.swipe_info[1].extra.display_text, `open ${drawn}`);
});

test('a completed block updates its original swipe display cache after swiping away', { todo: 'block write-back skips the original swipe display cache' }, async () => {
    const marker = image('paper lantern');
    const text = `block shown ${marker}`;
    const message = {
        mes: 'other', swipe_id: 1, swipes: ['first', 'other'],
        extra: { display_text: text, extblocks: marker },
        swipe_info: [
            { extra: { display_text: text, extblocks: marker } },
            { extra: { display_text: text, extblocks: marker } },
        ],
    };
    const [tag] = await parseMessageImageTags({ mes: 'first', extra: { extblocks: marker } }, { externalBlocks: true });
    const drawn = withSrc(marker, finished);
    replaceTagInMessageSource(message, tag, drawn, { swipeId: 0 });
    assert.deepEqual(message, {
        mes: 'other', swipe_id: 1, swipes: ['first', 'other'],
        extra: { display_text: text, extblocks: marker },
        swipe_info: [
            { extra: { display_text: `block shown ${drawn}`, extblocks: drawn } },
            { extra: { display_text: text, extblocks: marker } },
        ],
    });
});

test('path healing updates the copies of its own swipe, leaves other swipes alone, and is a no-op on a second pass', () => {
    const old = '/user/images/scene/old frame.png';
    const stale = image('folded paper', old);
    const drawn = withSrc(stale, finished);
    const message = { swipe_id: 0, mes: stale, swipes: [stale, null, stale], swipe_info: [{ extra: { extblocks: stale } }, {}, { extra: { extblocks: stale } }] };
    assert.equal(replacePathInMessage(message, old, finished, { swipeId: 0 }), true);
    assert.equal(message.mes, drawn);
    assert.deepEqual(message.swipes, [drawn, null, stale]);
    assert.equal(message.swipe_info[0].extra.extblocks, drawn);
    assert.equal(message.swipe_info[2].extra.extblocks, stale);
    assert.equal(replacePathInMessage(message, old, finished, { swipeId: 0 }), false);
});

test('path healing leaves a different picture whose filename extends the old path intact', () => {
    const old = '/user/images/scene/frame.png';
    const other = image('second', `${old}.webp`);
    const stale = image('first', old);
    const message = { mes: `${stale} ${other}` };
    assert.equal(replacePathInMessage(message, old, finished), true);
    assert.equal(message.mes, `${withSrc(stale, finished)} ${other}`);
});

test('path-change tracking keeps independent redraw chains apart', () => {
    const [first, second, third, other, later] = ['first', 'second', 'third', 'other', 'later'].map(n => `/user/images/${n}.png`);
    const moved = new Map();
    recordPathChange(moved, first, second);
    recordPathChange(moved, other, later);
    recordPathChange(moved, second, third);
    recordPathChange(moved, third, pending);
    assert.deepEqual(moved, new Map([[first, third], [other, later], [second, third]]));
});

test('a structured legacy marker is saved as a finished tag with its exact instruction', async () => {
    const instruction = {
        base: 'a sign reading "end } ]" & paper',
        characters: [{ name: 'Figure Cedar', prompt: 'ink \\ wash' }],
        bubbles: [{ text: 'next }]' }],
        aspect_ratio: '3:2',
    };
    const text = `before ${legacy(instruction)} after`;
    const message = { mes: text, swipe_id: 0, swipes: [text, text] };
    const [tag] = await parseMessageImageTags(message);
    assert.equal(tag.isNewFormat, false);
    replaceTagInMessageSource(message, tag, withSrc(legacyToImgTag(tag), finished));
    assert.equal(message.swipes[1], text);
    assert.equal(message.swipes[0], message.mes);
    assert.match(message.mes, /^before <img .*?> after$/);
    const [saved] = await parseImageTags(message.mes, { forceAll: true });
    assert.deepEqual(saved.instruction, instruction);
    assert.equal(saved.existingSrc, finished);
});

test('a valid legacy JSON prompt containing an apostrophe can be drawn', { todo: 'the legacy parser changes an apostrophe inside valid JSON into a double quote' }, async () => {
    const instruction = { prompt: "a fox's paper boat" };
    const tags = await parseImageTags(legacy(instruction));
    assert.deepEqual(tags.map(t => t.instruction), [instruction]);
});

test('a failed legacy block persists its instruction and a successful retry clears its failure mark', async () => {
    const instruction = { prompt: 'paper &quot; ribbon', quality: 'high', aspect_ratio: '4:3' };
    const message = { mes: 'caption', extra: { extblocks: `prefix ${legacy(instruction)} suffix` } };
    const [tag] = await parseMessageImageTags(message, { externalBlocks: true });
    const failed = markFailed(legacyToImgTag(tag));
    replaceTagInMessageSource(message, tag, failed);
    assert.equal(message.mes, 'caption');
    assert.equal(message.extra.extblocks, `prefix ${failed} suffix`);
    assert.deepEqual(await parseMessageImageTags(message, { externalBlocks: true }), []);
    assert.equal(currentSrc(failed), ERROR_SRC);
    const [retry] = await parseMessageImageTags(message, { externalBlocks: true, forceAll: true });
    assert.deepEqual(retry.instruction, instruction);
    replaceTagInMessageSource(message, retry, withSrc(clearFailed(retry.fullMatch), finished));
    assert.doesNotMatch(message.extra.extblocks, /data-iig-error/);
    assert.equal(pictureState(currentSrc(withSrc(clearFailed(retry.fullMatch), finished))), 'live');
});

test('marking the same stored failure twice leaves a single error attribute', () => {
    const original = image('paper');
    const failed = markFailed(original);
    assert.equal(markFailed(failed), failed);
    assert.equal(pictureState(currentSrc(failed)), 'error');
    assert.equal(withSrc(clearFailed(failed), pending), original);
});

test('a stored legacy error src is available to retry without being queued automatically', async () => {
    const markup = image('paper', '[IMG:ERROR]');
    assert.equal(pictureState(currentSrc(markup)), 'error');
    assert.deepEqual((await parseImageTags(markup, { forceAll: true })).map(t => t.prompt), ['paper']);
    assert.deepEqual(await parseImageTags(markup), []);
});

test('a stored failure attribute suppresses automatic drawing if its src is missing', async () => {
    const markup = `<img data-iig-error='1' data-iig-instruction='{"prompt":"paper"}'>`;
    assert.equal(pictureState(currentSrc(markup), true), 'error');
    assert.deepEqual((await parseImageTags(markup, { forceAll: true })).map(t => t.prompt), ['paper']);
    assert.deepEqual(await parseImageTags(markup), []);
});

// Connection identity, route changes and settings snapshots.

// A boolean exercises credential presence without a credential string in the fixture.
const connection = (extra = {}) => ({ apiType: 'openai', endpoint: 'https://example.com/v1', apiKey: true, model: 'image-model', ...extra });

test('origin normalizes case, default ports, trailing slashes and paths while keeping a custom port', () => {
    assert.equal(originOf('  HTTPS://EXAMPLE.COM:443/nested/v1///  '), 'https://example.com');
    assert.equal(originOf('http://EXAMPLE.COM:80/'), 'http://example.com');
    assert.equal(originOf('HTTPS://EXAMPLE.COM:8443/v1/'), 'https://example.com:8443');
    assert.equal(originOf(' EXAMPLE.COM:8443/v1/ '), 'https://example.com:8443');
    assert.equal(originOf('example.com'), 'https://example.com');
});

test('an address with spaces has no origin', () => {
    assert.equal(originOf('not an address'), '');
});

test('an invalid port on an explicit URL does not produce an origin from the scheme', () => {
    assert.equal(originOf('https://example.com:invalid'), '');
});

test('a connection binding survives address spelling changes but distinguishes scheme and custom port', () => {
    const live = connection({ endpoint: 'EXAMPLE.COM:8443/v1' });
    assert.equal(bindLegacyKey(live), true);
    assert.equal(live.apiKeyFor, 'openai|https://example.com:8443');
    for (const [endpoint, allowed] of [
        ['https://example.com:8443/other/', true],
        ['http://example.com:8443/other/', false],
        ['https://example.com:443/other/', false],
        ['https://example.com:8443/', true],
    ]) {
        live.endpoint = endpoint;
        assert.equal(keyUsable(live), allowed, endpoint);
        assert.equal(connectionProblem(live), allowed ? '' : KEY_MISMATCH_TEXT, endpoint);
    }
});

test('switching away and back keeps a connection binding with the original route', () => {
    const live = connection({ apiType: 'novelai', novelaiVia: 'proxy' });
    live.apiKeyFor = keyBinding(live);
    const original = live.apiKeyFor;
    live.apiType = 'gemini';
    assert.equal(keyUsable(live), false);
    assert.equal(textConnection(live), null);
    live.apiType = 'novelai';
    live.novelaiVia = 'account';
    assert.equal(connectionProblem(live), '');
    assert.equal(textConnection(live), null);
    assert.equal(bindLegacyKey(live), false);
    live.novelaiVia = 'proxy';
    assert.equal(live.apiKeyFor, original);
    assert.equal(keyUsable(live), true);
});

test('filling an address can bind a waiting connection once, without reassigning it to a new port', () => {
    const live = connection({ endpoint: '' });
    live.apiKeyFor = keyBinding(live);
    let before = keyBinding(live);
    live.endpoint = 'example.com:8443';
    assert.equal(rebindAfterAddress(live, before), true);
    assert.equal(keyUsable(live), true);
    before = keyBinding(live);
    live.endpoint = 'example.com:9443';
    assert.equal(rebindAfterAddress(live, before), false);
    assert.equal(keyUsable(live), false);
});

test('a saved profile retains its original binding even if saved with a mismatched endpoint', () => {
    const live = connection();
    live.apiKeyFor = keyBinding(live);
    live.endpoint = 'http://example.com/v1';
    const profile = saveProfile(live, 'Card Quartz');
    assert.equal(profile.apiKeyFor, 'openai|https://example.com');
    assert.equal(textConnection(live, 'Card Quartz'), null);
    live.endpoint = 'https://example.com/v1';
    assert.equal(applyProfile(live, 'Card Quartz'), true);
    assert.equal(keyUsable(live), false);
    assert.equal(connectionProblem(live), KEY_MISMATCH_TEXT);
});

test('a legacy proxy profile without a binding uses its own origin on apply', () => {
    const profile = connection({ name: 'Card Flint', apiType: 'novelai', novelaiVia: 'proxy', endpoint: 'EXAMPLE.COM:9443/v1/' });
    const live = connection({ apiType: 'gemini', connectionProfiles: [profile] });
    live.apiKeyFor = keyBinding(live);
    assert.equal(applyProfile(live, profile.name), true);
    assert.equal(live.apiKeyFor, 'novelai|proxy|https://example.com:9443');
    assert.equal(keyUsable(live), true);
    assert.equal(Object.hasOwn(profile, 'apiKeyFor'), false);
});

const serviceHost = new URL(NAISTERA_BASE).hostname;

test('an idle account credential belongs to the proxy address and is never handed to Naistera', () => {
    const live = connection({ apiType: 'novelai', novelaiVia: 'account' });
    assert.equal(bindLegacyKey(live), true);
    assert.equal(live.apiKeyFor.startsWith('novelai|proxy|'), true);
    assert.equal(connectionProblem(live), '');
    const other = { ...live, endpoint: '', apiKeyFor: undefined };
    bindLegacyKey(other);
    other.novelaiVia = 'naistera';
    assert.equal(keyUsable(other), false);
    other.novelaiVia = 'account';
    assert.equal(connectionProblem(other), '');
});

test('Naistera strips a generation suffix from an HTTPS subdomain with a port', () => {
    const base = `https://audit.${serviceHost.toUpperCase()}:8443`;
    assert.equal(naisteraBaseFrom(`  ${base}/API/GENERATE///  `), base);
    const live = connection({ apiType: 'novelai', novelaiVia: 'naistera', endpoint: `${base}/api/generate` });
    assert.equal(keyBinding(live), `novelai|naistera|https://audit.${serviceHost}:8443`);
});

test('Naistera ignores a look-alike host, user info, path and query mentions', () => {
    for (const endpoint of [
        `https://${serviceHost}.example.com:8443`,
        `https://${serviceHost}@example.com`,
        `https://example.com/${serviceHost}/api/generate`,
        `https://example.com/?target=https://${serviceHost}`,
    ]) assert.equal(naisteraBaseFrom(endpoint), NAISTERA_BASE, endpoint);
});

test('HTTP on a Naistera subdomain falls back to the default HTTPS service', () => {
    assert.equal(naisteraBaseFrom(`http://audit.${serviceHost}:8443/api/generate`), NAISTERA_BASE);
});

test('a draw snapshot holds its connection binding and tuning across two live edits', () => {
    const live = connection({ apiType: 'novelai', novelaiVia: 'proxy', novelaiSteps: 17, novelaiSeed: 0 });
    live.apiKeyFor = keyBinding(live);
    const first = jobSettings(live);
    Object.assign(live, { endpoint: 'https://example.com:9443/v1', novelaiSteps: 22 });
    const second = jobSettings(live);
    Object.assign(live, { novelaiVia: 'account', apiKey: false, novelaiSteps: 28, novelaiSeed: 42 });
    assert.deepEqual([first.novelaiVia, first.endpoint, first.novelaiSteps, first.novelaiSeed], ['proxy', 'https://example.com/v1', 17, 0]);
    assert.equal(keyUsable(first), true);
    assert.deepEqual([second.novelaiVia, second.endpoint, second.novelaiSteps, second.novelaiSeed], ['proxy', 'https://example.com:9443/v1', 22, 0]);
    assert.equal(keyUsable(second), false);
});

test('a draw snapshot keeps the outfit selected before live settings are edited', { todo: 'the shallow job snapshot shares live wardrobe slots used during reference loading' }, () => {
    const figure = 'FigureCedar';
    const live = connection({ wardrobe: {
        items: [{ id: 'coat', category: 'full' }, { id: 'cape', category: 'full' }],
        activeOutfits: { [figure]: { bot: { full: 'coat' } } },
    } });
    const draw = jobSettings(live);
    assert.equal(toggleItem(live.wardrobe, figure, 'bot', 'cape'), 'on');
    assert.equal(fullItem(live.wardrobe, figure, 'bot')?.id, 'cape');
    assert.equal(fullItem(draw.wardrobe, figure, 'bot')?.id, 'coat');
});

// Request preparation and style import.

test('reference planning skips unpictured and unnamed portraits and preserves load priority', async () => {
    const refs = {
        charRef: { name: 'FigureCedar', imagePath: '/user/images/old portrait.png' },
        userRef: { name: 'FigureFlint', imagePath: '' },
        npcReferences: [
            null, { name: 'FigureSlate' }, { name: '', imagePath: '/user/images/other.png' },
            { name: 'FigureSlate', imageBase64: 'cGljdHVyZQ==' },
        ],
    };
    const settings = { apiType: 'openai', wardrobe: { sendBot: 'both', sendUser: 'photo' } };
    const plan = planReferences({ settings, refs, prompt: 'FigureCedar, FigureFlint and FigureSlate wait.' });
    assert.deepEqual(plan.all.map(d => d.label), ['char_face', 'char_outfit', 'user_outfit', 'npc_matched']);
    assert.equal(plan.textBot, true);
    assert.equal(plan.textUser, false);
    const loaded = await takeUsable(plan.all, plan.max, async d => d.ref?.imageBase64 || '');
    assert.deepEqual(loaded.map(({ d }) => d.name), ['FigureSlate']);
});

test('fourteen usable Gemini slots can be filled even after empty and unreadable earlier slots', async () => {
    const npcReferences = [...'ABCDEFGHIJKLMNOP'].map(letter => ({
        name: `Figure${letter}`, imagePath: `/user/images/ref-${letter}.png`,
    }));
    const settings = { apiType: 'gemini', wardrobe: { sendBot: 'photo', sendUser: 'none' } };
    const plan = planReferences({
        settings, refs: { npcReferences }, charName: 'FigureQuartz',
        prompt: ['FigureQuartz', ...npcReferences.map(n => n.name)].join(', '),
    });
    assert.equal(plan.max, 14);
    assert.equal(plan.plan.length, 14);
    assert.equal(plan.all.length, 17);
    const called = [];
    const loaded = await takeUsable(plan.all, plan.max, async d => {
        called.push(d.name);
        if (d.kind === 'outfit') return undefined;
        if (d.ref === npcReferences[0]) throw new Error('unreadable portrait');
        return d.ref.imagePath;
    });
    assert.deepEqual(loaded.map(({ d }) => d.name), npcReferences.slice(1, 15).map(n => n.name));
    assert.deepEqual(called, ['FigureQuartz', ...npcReferences.slice(0, 15).map(n => n.name)]);
});

test('a zero reference limit never initiates a load, even if a slot is usable', async () => {
    let called = false;
    const result = await takeUsable([{ name: 'FigureCedar' }], 0, async () => { called = true; return 'picture'; });
    assert.deepEqual(result, []);
    assert.equal(called, false);
});

const b64 = (bytes) => Buffer.from(bytes, 'latin1').toString('base64');

test('picture signatures identify PNG, JPEG, GIF87a and WEBP independently of a data URL label', () => {
    const cases = [
        ['\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'image/png'],
        ['\xff\xd8\xff\xdb\0\x04\0\0', 'image/jpeg'],
        ['GIF87a\x01\0\x01\0', 'image/gif'],
        ['RIFF\x18\0\0\0WEBPVP8L', 'image/webp'],
    ];
    for (const [bytes, mime] of cases) {
        assert.equal(pictureMimeOf(`data:text/plain;base64,\n${b64(bytes)}`), mime);
        assert.equal(base64ImageMime(b64(bytes)), mime);
        assert.equal(withImageMime(`data:;base64,${b64(bytes)}`), `data:${mime};base64,${b64(bytes)}`);
    }
});

test('strict picture detection rejects partial magic, empty bytes and base64-looking text', () => {
    for (const bytes of ['\x89PNG\r\n\x1a', '\xff\xd8', 'GIF89', 'RIFF\x18\0\0\0WEB', '', 'iVBORw0KGgoAAAANSUhEUg']) {
        assert.equal(pictureMimeOf(b64(bytes)), '', JSON.stringify(bytes));
    }
    assert.equal(base64ImageMime(''), 'image/jpeg');
    assert.equal(base64ImageMime(b64('iVBORw0KGgoAAAANSUhEUg')), 'image/jpeg');
    assert.equal(withImageMime(`data:text/plain;base64,${b64('R0lGODlh')}`), `data:text/plain;base64,${b64('R0lGODlh')}`);
});

test('the request MIME helper takes its JPEG fallback for a truncated GIF signature', { todo: 'five bytes of the GIF signature are enough to be labeled GIF' }, () => {
    assert.equal(base64ImageMime(b64('GIF89')), 'image/jpeg');
});

test('a RIFF WAVE header alone does not identify a WEBP reference or download', { todo: 'both helpers label RIFF data WEBP without checking the form type' }, () => {
    const bytes = b64('RIFF\x18\0\0\0WAVEfmt ');
    assert.deepEqual([
        base64ImageMime(bytes),
        withImageMime(`data:application/octet-stream;base64,${bytes}`),
    ], ['image/jpeg', `data:image/png;base64,${bytes}`]);
});

test('dall-e sizes work with an upper-case namespaced model and fractional dimensions', () => {
    const model = 'vendor/DALL-E-3';
    assert.equal(mapRatioToImagesApiSize('2.5 : 2.4', model), '1792x1024');
    assert.equal(mapRatioToImagesApiSize('2.4:2.5', model), '1024x1792');
    assert.equal(mapRatioToImagesApiSize('2.5:2.5', model), '1024x1024');
    assert.equal(mapRatioToImagesApiSize('2.4:2.5', 'vendor/DALL-E-2'), '1024x1024');
});

test('dall-e generation uses the configured ratio and a square fallback for an invalid auto ratio', () => {
    const settings = { apiType: 'openai', endpoint: 'https://example.com/v1/', model: 'vendor/dall-e-3', aspectRatio: '9:16' };
    const refs = [{ label: 'char_face', name: 'FigureFlint', base64: b64('\xff\xd8\xff') }];
    const tall = buildOpenAIImagesRequest({ settings, prompt: 'paper boat', refs, blockRatio: '21:9' });
    assert.equal(tall.url, 'https://example.com/v1/images/generations');
    assert.equal(tall.json.size, '1024x1792');
    assert.equal(tall.refsSent, 0);
    const square = buildOpenAIImagesRequest({ settings: { ...settings, aspectRatio: 'auto' }, prompt: 'paper boat', blockRatio: 'almost square' });
    assert.equal(square.json.size, '1024x1024');
});

const autoNaisteraRatio = (ratio, fallback) => buildNaisteraNaiBody(
    { base: 'paper boat' }, naisteraAutoSize({ novelaiAspectRatio: 'auto' }, ratio, fallback),
).aspect_ratio;

test('Naistera auto sizing sends the closest supported ratio for odd and decimal dimensions', () => {
    assert.deepEqual(naisteraAutoSize({}, '17 : 10'), { width: 17, height: 10 });
    assert.equal(autoNaisteraRatio('17 : 10'), '16:9');
    assert.equal(autoNaisteraRatio('4.5:8'), '9:16');
    assert.equal(autoNaisteraRatio('7:6'), '1:1');
});

test('Naistera auto sizing falls through zero dimensions and free text to the next valid ratio', () => {
    for (const ratio of ['0:9', '9:0', '0:0', 'wide', '16:9 text']) {
        assert.equal(autoNaisteraRatio(ratio, '2:3'), '2:3', ratio);
    }
    assert.equal(autoNaisteraRatio('360x640', 'zero'), '1:1');
});

test('Naistera auto sizing skips a dimension too large to represent as a finite number', { todo: 'an infinite parsed width prevents trying the configured fallback ratio' }, () => {
    assert.equal(autoNaisteraRatio(`${'9'.repeat(310)}:9`, '2:3'), '2:3');
});

test('weight splitting keeps nested-looking switches together and resumes at the plain closer', () => {
    const group = '1.25::ink, -0.75::fine lines, 0::rough paper, ::';
    assert.deepEqual(splitNaiTags(`grain, ${group}, 1girl`), ['grain', group, '1girl']);
    assert.equal(extractNaiStyle(`grain, ${group}, 1girl, street`), `grain, ${group}`);
});

test('weight splitting recognizes zero, negative decimals and adjacent groups', () => {
    assert.deepEqual(splitNaiTags('0::ink, paper::, -.5::wash, grain::, 01::line, dots::, scene'), [
        '0::ink, paper::', '-.5::wash, grain::', '01::line, dots::', 'scene',
    ]);
});

test('digits attached to a word just before the closer do not open a new weight', () => {
    assert.deepEqual(splitNaiTags('.8::ink, panel2::, .4::grain, sample_3::, 1girl'), [
        '.8::ink, panel2::', '.4::grain, sample_3::', '1girl',
    ]);
});

test('an unclosed weight stays whole when split but is closed before an imported style reaches a new scene', () => {
    const source = 'grain, 0.5::ink, paper';
    assert.deepEqual(splitNaiTags(source), ['grain', '0.5::ink, paper']);
    const composed = composeNaiPrompt({ base: '1girl, street' }, extractNaiStyle(source));
    assert.match(composed, /paper\s*::,\s*1girl, street$/);
});

// Stored wardrobe and portrait data.

const wardrobeRoot = '/user/images/wardrobe_refs/';
const coatPath = `${wardrobeRoot}coat.png`;
const coat = { id: 'coat', name: 'Coat', imagePath: coatPath, ownFile: true };

test('canonical wardrobe paths reject traversal, encoded and backslash separators, and repeated slashes', () => {
    for (const path of [
        `${wardrobeRoot}../wardrobe_refs/coat.png`,
        `${wardrobeRoot}%2e%2e%2fcoat.png`,
        `${wardrobeRoot}part%252Fcoat.png`,
        `${wardrobeRoot}part\\coat.png`,
        `${wardrobeRoot}/coat.png`,
        `/${coatPath}`,
    ]) assert.equal(canonicalWardrobePath(path), '', path);
});

test('canonical wardrobe paths preserve upper-case extensions and reject URL suffixes', () => {
    for (const extension of ['PNG', 'JPEG', 'WEBP', 'GIF']) {
        const path = `${wardrobeRoot}Coat-2.${extension}`;
        assert.equal(canonicalWardrobePath(path.slice(1)), path);
        assert.equal(canonicalWardrobePath(`${path}?size=1`), '');
        assert.equal(canonicalWardrobePath(`${path}#preview`), '');
    }
});

test('same-file comparison normalizes encoded slashes, separators, dot segments and URL suffixes', () => {
    const alias = 'https://example.com/user%252Fimages//wardrobe_refs/side\\..\\COAT%2EPNG?preview=1#detail';
    assert.equal(pathKey(alias), pathKey(coatPath));
    assert.equal(fileStillUsed({ items: [{ id: 'also', imagePath: alias }] }, coatPath), true);
    assert.equal(mayDeleteItemFile({ items: [] }, coat, new Set([alias])), false);
    assert.notEqual(pathKey(`${wardrobeRoot}coat-copy.png`), pathKey(coatPath));
});

test('file deletion requires explicit ownership, a writable path and no other item alias', () => {
    const w = { items: [coat, { id: 'different', imagePath: `${wardrobeRoot}coat-copy.png` }] };
    assert.equal(mayDeleteItemFile(w, coat), true);
    assert.equal(mayDeleteItemFile(w, { ...coat, ownFile: 'true' }), false);
    assert.equal(mayDeleteItemFile(w, { ...coat, imagePath: `${coatPath}?preview=1` }), false);
    w.items.push({ id: 'shared', ownFile: false, imagePath: `${wardrobeRoot}COAT.PNG` });
    assert.equal(mayDeleteItemFile(w, coat), false);
});

test('the v3 conversion deduplicates items across figures and stays stable on a second run', () => {
    const old = { id: 'coat', name: 'Paper coat', imagePath: coatPath, addedAt: 123 };
    const w = {
        wardrobes: { FigureCedar: { bot: [old] }, FigureFlint: { user: [old] } },
        activeOutfits: { FigureCedar: { bot: old.id }, FigureFlint: { user: old.id } },
    };
    const once = convertSlayV3Wardrobe(w);
    assert.deepEqual(once.items.map(({ id, category, addedAt }) => [id, category, addedAt]), [['coat', 'full', 123]]);
    assert.equal(once.activeOutfits.FigureCedar.bot.full, 'coat');
    assert.equal(once.activeOutfits.FigureFlint.user.full, 'coat');
    assert.equal(Object.hasOwn(once, 'wardrobes'), false);
    const snapshot = structuredClone(once);
    assert.deepEqual(convertSlayV3Wardrobe(once), snapshot);
});

test('empty v3 wardrobes and non-list figure entries convert to an empty inventory', () => {
    assert.deepEqual(convertSlayV3Wardrobe({ wardrobes: {} }), { items: [], activeOutfits: {} });
    assert.deepEqual(convertSlayV3Wardrobe({ wardrobes: { FigureCedar: null, FigureFlint: { bot: 'coat', user: null } } }), {
        items: [], activeOutfits: {},
    });
});

test('a malformed row already in the wardrobe does not block conversion of a valid v3 row', () => {
    const w = { items: [null], wardrobes: { FigureCedar: { bot: [{ id: 'coat', name: 'Coat', addedAt: 123 }] } } };
    const converted = convertSlayV3Wardrobe(w);
    assert.deepEqual(converted.items.filter(Boolean).map(item => item.id), ['coat']);
});

test('an NPC-only flat portrait move survives serialization and runs at most once', () => {
    const npc = { name: 'FigureFlint', imagePath: '/user/images/refs/flint.jpg' };
    const settings = { npcReferences: [npc] };
    assert.equal(moveFlatRefsOnce(settings, ''), false);
    assert.equal(Object.hasOwn(settings, 'flatRefsMigrated'), false);
    assert.equal(moveFlatRefsOnce(settings, 'FigureCedar'), true);
    const saved = JSON.parse(JSON.stringify(settings));
    assert.deepEqual(saved.perCharacterRefs.FigureCedar.npcReferences, [npc]);
    assert.notEqual(settings.perCharacterRefs.FigureCedar.npcReferences[0], npc);
    assert.equal(moveFlatRefsOnce(saved, 'FigureSlate'), false);
    assert.deepEqual(Object.keys(saved.perCharacterRefs), ['FigureCedar']);
});

test('empty and malformed flat portrait inputs do not create a character slot', () => {
    for (const slots of [{}, { charRef: 'bad row', userRef: null, npcReferences: { broken: true } }]) {
        const settings = { ...slots, perCharacterRefs: {} };
        assert.equal(moveFlatRefsOnce(settings, 'FigureCedar'), true);
        assert.deepEqual(settings.perCharacterRefs, {});
        assert.equal(moveFlatRefsOnce(settings, 'FigureFlint'), false);
    }
});

test('a malformed array in per-character settings does not swallow the one-time portrait move on save', { todo: 'serialization drops the character property written on the malformed array' }, () => {
    const charRef = { name: 'FigureCedar', imagePath: '/user/images/refs/cedar.jpg' };
    const settings = { charRef, perCharacterRefs: [] };
    assert.equal(moveFlatRefsOnce(settings, 'FigureCedar'), true);
    const saved = JSON.parse(JSON.stringify(settings));
    assert.deepEqual(saved.perCharacterRefs.FigureCedar?.charRef, charRef);
});

const portrait = (name, stem) => ({ charRef: { name, imagePath: `/user/images/refs/${stem}.jpg` } });

test('a newer partial backup replaces only fields present and copies them independently', () => {
    const old = portrait('FigureCedar', 'old');
    const newer = portrait('FigureCedar', 'new');
    const settings = { refsSavedAt: 2, perCharacterRefs: { FigureCedar: old }, userRef: { name: 'FigureFlint' } };
    const backup = { savedAt: '3', perCharacterRefs: { FigureCedar: newer } };
    assert.equal(restoreRefs(settings, backup), true);
    assert.deepEqual(settings.perCharacterRefs, backup.perCharacterRefs);
    assert.equal(settings.refsSavedAt, 3);
    assert.deepEqual(settings.userRef, { name: 'FigureFlint' });
    assert.notEqual(settings.perCharacterRefs.FigureCedar.charRef, newer.charRef);
    assert.equal(restoreRefs(settings, backup), false);
});

test('an older backup without a character map leaves newer flat portrait settings intact', () => {
    const settings = { refsSavedAt: 5, ...portrait('FigureSlate', 'new') };
    const snapshot = structuredClone(settings);
    assert.equal(restoreRefs(settings, { savedAt: 4, ...portrait('FigureSlate', 'old') }), false);
    assert.deepEqual(settings, snapshot);
});

test('equal-stamp backups can fill an absent character without replacing an existing entry', () => {
    const live = portrait('FigureCedar', 'live');
    const missing = portrait('FigureFlint', 'backup');
    const settings = { refsSavedAt: 5, perCharacterRefs: { FigureCedar: live } };
    const backup = { savedAt: 5, perCharacterRefs: { FigureCedar: portrait('FigureCedar', 'stale'), FigureFlint: missing } };
    assert.equal(restoreRefs(settings, backup), true);
    assert.deepEqual(settings, { refsSavedAt: 5, perCharacterRefs: { FigureCedar: live, FigureFlint: missing } });
    assert.equal(restoreRefs(settings, backup), false);
});

test('an absent timestamp does not make a backup replace a live portrait', () => {
    const live = portrait('FigureCedar', 'live');
    const settings = { perCharacterRefs: { FigureCedar: live } };
    assert.equal(restoreRefs(settings, { perCharacterRefs: { FigureCedar: portrait('FigureCedar', 'stale') } }), false);
    assert.deepEqual(settings, { perCharacterRefs: { FigureCedar: live } });
});

test('a newer malformed backup map leaves live portraits usable', () => {
    const live = { FigureCedar: portrait('FigureCedar', 'live') };
    const settings = { refsSavedAt: 5, perCharacterRefs: structuredClone(live) };
    assert.equal(restoreRefs(settings, 'bad backup'), false);
    restoreRefs(settings, { savedAt: 6, perCharacterRefs: 'bad map' });
    assert.deepEqual(settings.perCharacterRefs, live);
});

test('outfit note depth rounds fractional values and clamps safely at each endpoint', () => {
    for (const [injectDepth, expected] of [[' 0.49 ', 0], ['0.5', 1], [49.5, 50], [50.5, 50], [-0.5, 0], ['Infinity', 0]]) {
        assert.equal(injectionDepth({ injectDepth }), expected, String(injectDepth));
    }
    assert.equal(injectionDepth(undefined), 0);
});

test('worn count follows each figure mode, ignores missing items and counts undescribed pieces', () => {
    const w = {
        items: [
            { id: 'coat', category: 'full', description: 'paper coat' },
            { id: 'shirt', category: 'top', description: 'linen shirt' },
            { id: 'pin', category: 'accessories', description: '' },
        ],
        activeOutfits: {
            FigureCedar: {
                botMode: 'full', userMode: 'parts',
                bot: { full: 'coat', top: 'shirt', shoes: 'missing', accessories: 'pin' },
                user: { full: 'coat', top: 'shirt', bottom: 'missing', accessories: 'pin' },
            },
        },
    };
    assert.equal(wornCount(w, 'FigureCedar'), 4);
    const lines = outfitInjection(w, 'FigureCedar').split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[0], /FigureCedar is currently wearing: FULL: paper coat\./);
    assert.match(lines[1], /\{\{user\}\} is currently wearing: TOP: linen shirt\./);
    assert.equal(toggleItem(w, 'FigureCedar', 'bot', 'shirt'), 'on');
    assert.equal(wornCount(w, 'FigureCedar'), 4);
    assert.equal(toggleItem(w, 'FigureCedar', 'bot', 'shirt'), 'off');
    assert.equal(wornCount(w, 'FigureCedar'), 3);
    assert.equal(wornCount(w, 'FigureFlint'), 0);
});

test('the wardrobe switch suppresses the note and worn count even at nonzero depth', () => {
    const w = {
        wardrobeEnabled: false, injectDepth: 18,
        items: [{ id: 'coat', description: 'paper coat' }],
        activeOutfits: { FigureCedar: { bot: { full: 'coat' } } },
    };
    assert.equal(injectionDepth(w), 18);
    assert.equal(outfitInjection(w, 'FigureCedar'), '');
    assert.equal(wornCount(w, 'FigureCedar'), 0);
});
