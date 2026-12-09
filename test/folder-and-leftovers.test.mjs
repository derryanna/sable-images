import test from 'node:test';
import assert from 'node:assert/strict';
import { imageFolderFor } from '../src/core/names.js';
import { parseImageTags, legacyToImgTag, keepsOnFailure, withSrc, markFailed, clearFailed, instructionAttribute } from '../src/core/tags.js';
import { hasImageSignature, withImageMime } from '../src/core/requests.js';

// ── Picture folder: twins by name get the card's own file name ──

test('a card with a name of its own saves under that name', () => {
    const a = { name: 'Mira', avatar: 'Mira_3.png' }, b = { name: 'Other', avatar: 'Other.png' };
    assert.equal(imageFolderFor(a, [a, b]), 'Mira');
    assert.equal(imageFolderFor(a, [a]), 'Mira');
    assert.equal(imageFolderFor(a), 'Mira');
});

test('two cards with one name: each saves under its card file', () => {
    const first = { name: 'Loser Hero', avatar: 'Loser Hero.png' }, second = { name: 'Loser Hero', avatar: 'Loser Hero_1.png' };
    const all = [first, second, { name: 'Else', avatar: 'Else.png' }];
    assert.equal(imageFolderFor(first, all), 'Loser Hero');
    assert.equal(imageFolderFor(second, all), 'Loser Hero_1');
});

test('a card filed under another card\'s name counts as its twin', () => {
    const renamed = { name: 'Mira', avatar: 'Old card.png' }, squatter = { name: 'Someone', avatar: 'Mira.png' };
    assert.equal(imageFolderFor(renamed, [renamed, squatter]), 'Old card');
    assert.equal(imageFolderFor(squatter, [renamed, squatter]), 'Someone');
});

test('no card, no name, holes in the list', () => {
    assert.equal(imageFolderFor(null, []), '');
    assert.equal(imageFolderFor(undefined), '');
    assert.equal(imageFolderFor({ name: '', avatar: 'File.png' }, []), 'File');
    assert.equal(imageFolderFor({ name: 'Solo' }, [null, undefined]), 'Solo');
    const a = { name: 'A', avatar: 'A.name.v2.png' };
    assert.equal(imageFolderFor(a, [a, { name: 'A', avatar: 'A.png' }]), 'A.name.v2');
});

// ── A failed redraw keeps a working picture whatever its address ──

test('a loaded picture with a full address is kept on a failed redraw; markers and error pictures are not', () => {
    assert.equal(keepsOnFailure('/user/images/x/a.png'), true);
    assert.equal(keepsOnFailure('https://files.example/a.png'), true);
    assert.equal(keepsOnFailure('user/images/x/a.png'), true);
    assert.equal(keepsOnFailure('[IMG:GEN]'), false);
    assert.equal(keepsOnFailure(''), false);
    assert.equal(keepsOnFailure('/scripts/extensions/third-party/sable-images/error.svg'), false);
});

// ── A legacy marker stored as a picture tag stays known as legacy ──

test('a converted legacy marker is still marked after saving, failing and redrawing', async () => {
    const [legacy] = await parseImageTags('text [IMG:GEN:{"prompt":"a girl, rain"}] more', { forceAll: true });
    assert.equal(legacy.isNewFormat, false);
    const markup = legacyToImgTag(legacy);
    for (const stored of [withSrc(markup, '/user/images/x/a.png'), markFailed(markup), clearFailed(markFailed(markup))]) {
        const [again] = await parseImageTags(`before ${stored} after`, { forceAll: true });
        assert.equal(again.isNewFormat, true);
        assert.equal(again.fromLegacy, true, stored);
        assert.equal(again.prompt, legacy.prompt);
        assert.ok(instructionAttribute(stored));
    }
});

test('an ordinary picture tag is not marked as legacy', async () => {
    const [tag] = await parseImageTags(`<img data-iig-instruction='{"prompt":"x"}' src="[IMG:GEN]">`, { forceAll: true });
    assert.equal(tag.fromLegacy, false);
});

// ── A download that is not a picture ──

test('only real picture bytes count as a picture signature', () => {
    assert.equal(hasImageSignature('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg'), true);
    assert.equal(hasImageSignature(withImageMime('data:application/octet-stream;base64,/9j/4AAQSkZJRg')), true);
    assert.equal(hasImageSignature(withImageMime('data:application/octet-stream;base64,QUJDRA==')), false, 'relabelled as png, still not a picture');
    assert.equal(hasImageSignature('data:image/png;base64,PGh0bWw+'), false);
    assert.equal(hasImageSignature('not a data url'), false);
    assert.equal(hasImageSignature(''), false);
});
