import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImageTags, findJsonEnd, isLiveImagePath, instructionAttribute, withSrc, currentSrc } from '../src/core/tags.js';
import { parseMessageImageTags, replaceTagInMessageSource } from '../src/core/message.js';
import { parseNameTokens, nameIsInPrompt, matchNpcReferences, decodeNumericEntities } from '../src/core/names.js';

const NEW = `<img data-iig-instruction='{"style":"noir","prompt":"Rin by the window","aspect_ratio":"2:3"}' src="[IMG:GEN]">`;

test('new format: prompt, style and ratio', async () => {
    const [t] = await parseImageTags(`text ${NEW} more`);
    assert.equal(t.prompt, 'Rin by the window');
    assert.equal(t.style, 'noir');
    assert.equal(t.aspectRatio, '2:3');
    assert.equal(t.isNewFormat, true);
    assert.equal(t.fullMatch, NEW);
    assert.equal(t.index, 5);
});

test('new format: entity-encoded JSON, as SillyTavern stores it in attributes', async () => {
    const [t] = await parseImageTags(`<img data-iig-instruction="{&quot;prompt&quot;:&quot;a &amp; b&quot;}" src="[IMG:GEN]">`);
    assert.equal(t.prompt, 'a & b');
});

test('NovelAI block format { base, characters } travels along whole', async () => {
    const [t] = await parseImageTags(`<img data-iig-instruction='{"base":"2people, rain","characters":[{"name":"Rin","prompt":"girl"}],"model":"4.5"}' src="[IMG:GEN]">`);
    assert.equal(t.prompt, '2people, rain');
    assert.equal(t.instruction.characters[0].name, 'Rin');
    assert.equal(t.instruction.model, '4.5');
});

test('a finished picture is left alone; forceAll returns it', async () => {
    const done = NEW.replace('[IMG:GEN]', '/user/images/Rin/iig_1.png');
    assert.equal((await parseImageTags(done)).length, 0);
    const [t] = await parseImageTags(done, { forceAll: true });
    assert.equal(t.existingSrc, '/user/images/Rin/iig_1.png');
});

test('a path to a missing file is regenerated only when the check says so', async () => {
    const done = NEW.replace('[IMG:GEN]', '/user/images/Rin/gone.png');
    assert.equal((await parseImageTags(done, { fileExists: async () => true })).length, 0);
    assert.equal((await parseImageTags(done, { fileExists: async () => false })).length, 1);
});

test('an error picture is not retried on its own', async () => {
    const err = NEW.replace('[IMG:GEN]', '/scripts/extensions/third-party/x/error.svg');
    assert.equal((await parseImageTags(err)).length, 0);
    assert.equal((await parseImageTags(err, { forceAll: true })).length, 1);
});

test('legacy format', async () => {
    const [t] = await parseImageTags(`before [IMG:GEN:{"style":"s","prompt":"a cat","aspect_ratio":"1:1"}] after`);
    assert.equal(t.prompt, 'a cat');
    assert.equal(t.isNewFormat, false);
    assert.equal(t.fullMatch, '[IMG:GEN:{"style":"s","prompt":"a cat","aspect_ratio":"1:1"}]');
});

test('several tags, braces inside strings, broken JSON skipped', async () => {
    const text = `${NEW} <img data-iig-instruction='{"prompt":"curly } brace {"}' src="[IMG:GEN]"> <img data-iig-instruction='{broken' src="[IMG:GEN]"> [IMG:GEN:{"prompt":"x"}]`;
    const tags = await parseImageTags(text);
    assert.deepEqual(tags.map(t => t.prompt), ['Rin by the window', 'curly } brace {', 'x']);
});

test('video tags are recognised', async () => {
    const [t] = await parseImageTags(`<video data-iig-instruction='{"prompt":"p"}' src="[IMG:GEN]"></video>`);
    assert.equal(t.mediaTagName, 'video');
    assert.ok(t.fullMatch.endsWith('</video>'));
});

test('small helpers', () => {
    assert.equal(findJsonEnd('{"a":{"b":"}"}} tail', 0), 15);
    assert.equal(findJsonEnd('{"a":', 0), -1);
    assert.equal(isLiveImagePath('/user/images/a.png'), true);
    assert.equal(isLiveImagePath('[IMG:GEN]'), false);
    assert.equal(isLiveImagePath('/x/error.svg'), false);
    assert.equal(instructionAttribute(NEW), '{"style":"noir","prompt":"Rin by the window","aspect_ratio":"2:3"}');
    assert.equal(currentSrc(NEW), '[IMG:GEN]');
    assert.equal(currentSrc(withSrc(NEW, '/user/images/a.png')), '/user/images/a.png');
});

test('ExtBlocks: tags in message.extra.extblocks are read only when the chip is on', async () => {
    const message = { mes: 'plain', extra: { extblocks: NEW } };
    assert.equal((await parseMessageImageTags(message)).length, 0);
    const [t] = await parseMessageImageTags(message, { externalBlocks: true });
    assert.equal(t.sourceKey, 'extblocks');
});

test('replaceTagInMessageSource updates text, display text and every swipe', async () => {
    const message = { mes: `a ${NEW} b`, extra: { display_text: `a ${NEW} b` }, swipes: [`a ${NEW} b`, 'other'], swipe_info: [{ extra: { display_text: NEW } }, {}] };
    const [tag] = await parseMessageImageTags(message);
    const done = withSrc(tag.fullMatch, '/user/images/Rin/$1.png');
    replaceTagInMessageSource(message, tag, done);
    assert.ok(message.mes.includes('/user/images/Rin/$1.png'), 'a "$" in the path is not treated as a replacement pattern');
    assert.equal(message.extra.display_text, message.mes);
    assert.equal(message.swipes[0], message.mes);
    assert.equal(message.swipes[1], 'other');
    assert.equal(message.swipe_info[0].extra.display_text, done);
});

test('replaceTagInMessageSource for a tag from ExtBlocks leaves the text alone', async () => {
    const message = { mes: 'plain', swipe_id: 0, swipe_info: [{ extra: { extblocks: NEW } }], extra: { extblocks: NEW, display_text: `x ${NEW}` } };
    const [tag] = await parseMessageImageTags(message, { externalBlocks: true });
    replaceTagInMessageSource(message, tag, 'DONE');
    assert.equal(message.mes, 'plain');
    assert.equal(message.extra.extblocks, 'DONE');
    assert.equal(message.swipe_info[0].extra.extblocks, 'DONE');
    assert.equal(message.extra.display_text, 'x DONE');
});

test('names: aliases, word boundaries, generic placeholders', () => {
    assert.deepEqual(parseNameTokens('Rin, Рин; R'), ['Rin', 'Рин']);
    assert.equal(nameIsInPrompt('Rin, Рин', 'rin by the window'), true);
    assert.equal(nameIsInPrompt('Rin, Рин', 'у окна стоит рин'), true);
    assert.equal(nameIsInPrompt('Eva', 'an evangelion poster'), false);
    assert.equal(nameIsInPrompt('User', 'the user walks'), false);
    assert.equal(nameIsInPrompt('', 'anything'), false);
});

test('extra characters match only with a name, a picture and a mention', () => {
    const list = [{ name: 'Ren', imagePath: '/a.jpg' }, { name: 'Mira', imagePath: '' }, { name: '', imagePath: '/b.jpg' }, { name: 'Kai', imageBase64: 'xx' }];
    assert.deepEqual(matchNpcReferences('Ren and Mira talk, Kai watches', list).map(n => n.name), ['Ren', 'Kai']);
    assert.deepEqual(matchNpcReferences('nobody here', list), []);
});

test('decodeNumericEntities', () => {
    assert.equal(decodeNumericEntities('&#1056;&#1080;&#1085; &#x41;'), 'Рин A');
});

test('pickTag: one picture by its file, else by its instruction text', async () => {
    const { pickTag, parseImageTags } = await import('../src/core/tags.js');
    const text = `<img data-iig-instruction='{"prompt":"a cat"}' src="/user/images/a.png"> and <img data-iig-instruction='{"prompt":"a dog"}' src="/user/images/b.png">`;
    const tags = await parseImageTags(text, { forceAll: true });
    assert.equal(tags.length, 2);
    assert.deepEqual(pickTag(tags, { src: '/user/images/b.png' }).map(t => t.prompt), ['a dog']);
    assert.deepEqual(pickTag(tags, { src: '/gone.png', instruction: '{"prompt":"a cat"}' }).map(t => t.prompt), ['a cat']);
    assert.deepEqual(pickTag(tags, { src: '/gone.png', instruction: 'nothing' }), []);
});
