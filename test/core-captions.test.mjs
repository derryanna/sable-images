import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLE_META_KEY, imageFileKey, rememberStyle, styleLabelFor } from '../src/core/captions.js';

test('style name is kept by picture file name, under the key SLAY Images used', () => {
    const meta = {};
    assert.equal(rememberStyle(meta, '/user/images/Mira/pic%201.png?x=1', '  Ар-нуво  '), true);
    assert.deepEqual(meta[STYLE_META_KEY], { 'pic 1.png': 'Ар-нуво' });
    assert.equal(styleLabelFor(meta, 'https://host/user/images/Mira/pic%201.png#a'), 'Ар-нуво');
    assert.equal(styleLabelFor(meta, '/other.png'), '');
    assert.equal(styleLabelFor(null, '/other.png'), '');
});

test('nothing is written without a name, a path or a place to write', () => {
    const meta = {};
    assert.equal(rememberStyle(meta, '/a.png', ''), false);
    assert.equal(rememberStyle(meta, '', 'x'), false);
    assert.equal(rememberStyle(null, '/a.png', 'x'), false);
    assert.deepEqual(meta, {});
    assert.equal(imageFileKey('data:image/gif;base64,AAAA'), 'gif;base64,AAAA');
    assert.equal(rememberStyle(meta, '/a.png', 'y'.repeat(300)), true);
    assert.equal(meta[STYLE_META_KEY]['a.png'].length, 140);
});
