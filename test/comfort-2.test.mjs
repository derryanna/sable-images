// Release 0.10.0 (comfort plan, release 2): the pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { failureCode, failureAdvice, knownFailureCode, failure, FAILURE_CODES } from '../src/core/failures.js';
import { markFailed, clearFailed, failedCode, parseImageTags, ERROR_SRC } from '../src/core/tags.js';
import { collectPictureTags, addedRoots } from '../src/core/message.js';
import { clampView, zoomAt, toggleZoom, swipeStep, stepIndex, instructionText, downloadName, ZOOM_MAX } from '../src/core/viewer.js';

const tag = (prompt, src = '[IMG:GEN]') => `<img data-iig-instruction='{"style":"s","prompt":"${prompt}"}' src="${src}">`;

// ── C2: why a picture failed ──

test('a failure gets a short code from what is known for sure, then the status, then the words', () => {
    assert.equal(failureCode(failure('whatever', 'setup')), 'setup');
    assert.equal(failureCode(new Error('API Error (401): no')), 'key');
    assert.equal(failureCode(new Error('NovelAI (402): Anlas')), 'paid');
    assert.equal(failureCode(new Error('API Error (429): slow down')), 'rate');
    assert.equal(failureCode(new Error('API Error (503): upstream')), 'busy');
    assert.equal(failureCode(new Error('HTTP 500')), 'busy');
    assert.equal(failureCode(new Error('Request timed out after 5 minutes')), 'timeout');
    assert.equal(failureCode(new Error('Failed to fetch')), 'network');
    assert.equal(failureCode(new Error('API Error (400): blocked by the content policy')), 'refused');
    assert.equal(failureCode(new Error('something odd')), 'unknown');
    assert.equal(failureCode(Object.assign(new Error('x'), { code: 'EWEIRD' })), 'unknown', 'a foreign code is not taken over');
});

test('every code has its own advice, and an unknown one falls back to the plain line', () => {
    const texts = new Set(FAILURE_CODES.map(failureAdvice));
    assert.equal(texts.size, FAILURE_CODES.length);
    assert.equal(failureAdvice('1'), failureAdvice('unknown'));
    assert.equal(failureAdvice(''), failureAdvice('unknown'));
    assert.equal(knownFailureCode('KEY '), 'key');
    assert.equal(knownFailureCode('<b>'), '');
});

test('the code is stored with the failed picture and nothing else is', async () => {
    const failed = markFailed(tag('a cat'), 'rate');
    assert.ok(failed.includes('data-iig-error="rate"'));
    assert.ok(failed.includes(ERROR_SRC));
    assert.equal(failedCode(failed), 'rate');
    assert.equal(failedCode(markFailed(tag('a cat'))), '', 'no code: the bare mark of older versions');
    assert.ok(markFailed(tag('a cat'), 'API Error (401): secret').includes('data-iig-error="1"'), 'only a plain code goes into the chat');
    assert.equal(clearFailed(failed).includes('data-iig-error'), false);
    assert.equal((await parseImageTags(failed)).length, 0, 'a failed picture is still never drawn by itself');
    assert.equal((await parseImageTags(failed, { forceAll: true })).length, 1);
});

// ── C3: the batch of «redraw all» ──

test('redraw all: every picture on screen is found the way its own button finds it', async () => {
    const message = { mes: `a ${tag('one', '/user/images/x/1.png')} b ${tag('two', '/user/images/x/2.png')}`, extra: { extblocks: tag('block', '/user/images/x/3.png') } };
    const onScreen = [
        { src: '/user/images/x/1.png', instruction: '{"style":"s","prompt":"one"}', nth: 0 },
        { src: '/user/images/x/2.png', instruction: '{"style":"s","prompt":"two"}', nth: 0 },
        { src: '/user/images/x/3.png', instruction: '{"style":"s","prompt":"block"}', nth: 0 },
    ];
    // ExtBlocks is off in the settings, yet its picture is on screen: the button covers it.
    const jobs = await collectPictureTags(message, onScreen, { externalBlocks: false });
    assert.deepEqual(jobs.map(j => j.tag.prompt), ['one', 'two', 'block']);
    assert.deepEqual(jobs.map(j => j.picture), onScreen);
});

test('redraw all: one stored instruction is counted once, twins are counted each', async () => {
    const message = { mes: `${tag('same')} and ${tag('same')}` };
    const twins = [{ src: '[IMG:GEN]', instruction: '{"style":"s","prompt":"same"}', nth: 0 }, { src: '[IMG:GEN]', instruction: '{"style":"s","prompt":"same"}', nth: 1 }];
    assert.equal((await collectPictureTags(message, twins)).length, 2);
    const single = { mes: tag('same') };
    assert.equal((await collectPictureTags(single, twins)).length, 1, 'two elements pointing at one stored tag: one draw');
});

test('redraw all: a stored instruction without a picture on screen is added, unless a picture was found outside the stored text', async () => {
    const message = { mes: `${tag('one', '/user/images/x/1.png')} [IMG:GEN:{"prompt":"old marker"}]` };
    const seen = [{ src: '/user/images/x/1.png', instruction: '{"style":"s","prompt":"one"}', nth: 0 }];
    assert.deepEqual((await collectPictureTags(message, seen)).map(j => j.tag.prompt), ['one', 'old marker']);
    // The picture on screen is not in the stored text (drawn from its own attributes): the stored ones may be the same picture.
    const stray = [{ src: '', instruction: '{"prompt":"only on the page"}', nth: 0 }];
    assert.deepEqual((await collectPictureTags(message, stray)).map(j => j.tag.prompt), ['only on the page']);
    assert.deepEqual((await collectPictureTags(message, [])).map(j => j.tag.prompt), ['one', 'old marker'], 'nothing on screen: the stored text is the batch');
});

test('the «drawing» strip over a picture is the extension\'s own element for the page watcher', () => {
    const node = (cls) => ({ nodeType: 1, classList: { contains: (c) => cls.split(' ').includes(c) } });
    assert.equal(addedRoots([{ addedNodes: [node('sbi sbi-busy'), node('sbi sbi-ph sbi-ph-error sbi-note')] }]).length, 0);
});

// ── Y2: the full-screen picture ──

const stage = { w: 400, h: 600 };

test('a whole picture does not move; a zoomed one stays inside its limits', () => {
    assert.deepEqual(clampView({ scale: 1, x: 80, y: -80 }, stage), { scale: 1, x: 0, y: 0 });
    assert.deepEqual(clampView({ scale: 2, x: 900, y: -900 }, stage), { scale: 2, x: 200, y: -300 });
    assert.equal(clampView({ scale: 99 }, stage).scale, ZOOM_MAX);
    assert.equal(clampView({ scale: 0.2 }, stage).scale, 1);
});

test('zoom keeps the point under the finger where it was', () => {
    const point = { x: 100, y: -50 };
    const v = zoomAt({ scale: 1, x: 0, y: 0 }, 2, point, stage);
    // The picture point that was under the finger: (point - translate) / scale must not change.
    assert.deepEqual([(point.x - v.x) / v.scale, (point.y - v.y) / v.scale], [100, -50]);
    assert.deepEqual(zoomAt(v, 1, point, stage), { scale: 1, x: 0, y: 0 });
});

test('a double tap zooms in on a whole picture and back out of a zoomed one', () => {
    const zoomed = toggleZoom({ scale: 1, x: 0, y: 0 }, { x: 0, y: 0 }, stage);
    assert.ok(zoomed.scale > 2);
    assert.deepEqual(toggleZoom(zoomed, { x: 30, y: 30 }, stage), { scale: 1, x: 0, y: 0 });
});

test('a swipe is sideways and long enough; the ends of the list do not wrap', () => {
    assert.equal(swipeStep(-80, 10), 1);
    assert.equal(swipeStep(80, -10), -1);
    assert.equal(swipeStep(-30, 0), 0);
    assert.equal(swipeStep(-80, 70), 0, 'mostly down: not a swipe');
    assert.equal(stepIndex(0, -1, 5), 0);
    assert.equal(stepIndex(4, 1, 5), 4);
    assert.equal(stepIndex(2, 1, 5), 3);
    assert.equal(stepIndex(7, 0, 3), 2);
});

test('the words under a picture: a prompt, or a NovelAI block with its characters', () => {
    assert.equal(instructionText('{"style":"s","prompt":" a cat "}'), 'a cat');
    assert.equal(instructionText({ base: 'garden, evening', characters: [{ name: 'Mira', prompt: 'girl, red dress' }, { prompt: 'boy' }, {}] }), 'garden, evening\nMira: girl, red dress\nboy');
    assert.equal(instructionText('{"prompt":"cut by an apostrophe'), '');
    assert.equal(instructionText(null), '');
});

test('a saved picture keeps its file name', () => {
    assert.equal(downloadName('/user/images/Mira/pic%201.png?x=1'), 'pic 1.png');
    assert.equal(downloadName('data:image/png;base64,AAAA'), 'picture.png');
    assert.equal(downloadName('/user/images/Mira/noext'), 'noext.png');
    assert.equal(downloadName(''), 'picture.png');
});
