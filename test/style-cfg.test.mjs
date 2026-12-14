// A style's own CFG: kept in the entry, brought along from the gallery, used instead of the general CFG.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as nl from '../nai-library.js';
import { fineSummary } from '../src/core/summaries.js';

const fresh = () => { const s = { apiType: 'novelai', novelaiModel: 'nai-diffusion-5-full', novelaiCfgScale: 5 }; nl.ensureNaiLibrary(s); return s; };

test('cleanNaiScale: a number 0.1…10 in tenths, anything else is no CFG', () => {
    assert.equal(nl.cleanNaiScale(7), 7);
    assert.equal(nl.cleanNaiScale('6,5'), 6.5);
    assert.equal(nl.cleanNaiScale('4.84'), 4.8);
    for (const bad of ['', null, undefined, 0, -1, 11, 'abc', NaN]) assert.equal(nl.cleanNaiScale(bad), undefined, String(bad));
});

test('a style entry keeps its CFG through add, edit, copy, export and import; a negative never gets one', () => {
    const s = fresh();
    const e = nl.addNaiEntry(s, 'styles', { name: 'Ink', value: 'artist:a, ink', model: 'v5', scale: '7' });
    assert.equal(e.scale, 7);
    assert.equal(nl.addNaiEntry(s, 'styles', { name: 'Plain', value: 'artist:b', model: 'v5' }).scale, undefined);
    assert.equal(nl.addNaiEntry(s, 'negatives', { name: 'N', value: 'bad hands', scale: 7 }).scale, undefined);
    nl.updateNaiEntry(s, 'styles', e.id, { scale: 4.8 });
    assert.equal(e.scale, 4.8);
    nl.updateNaiEntry(s, 'styles', e.id, { name: 'Ink 2' });
    assert.equal(e.scale, 4.8, 'an edit of the name leaves the CFG');
    assert.equal(nl.duplicateNaiEntry(s, 'styles', e.id).scale, 4.8);
    const other = fresh();
    nl.importNaiLibrary(other, JSON.stringify(nl.exportNaiLibrary(s)));
    assert.equal(nl.findNaiEntry(other, 'styles', e.id).scale, 4.8);
    nl.updateNaiEntry(s, 'styles', e.id, { scale: '' });
    assert.equal('scale' in e, false, 'an emptied field removes the CFG');
    nl.ensureNaiLibrary(s);
    assert.equal(nl.findNaiEntry(s, 'styles', e.id).scale, undefined);
});

test('the style in use decides the CFG; without one the general CFG stays', () => {
    const s = fresh();
    const model = s.novelaiModel;
    assert.equal(nl.activeNaiStyleScale(s, model), null, 'the house style has no CFG');
    const e = nl.addNaiEntry(s, 'styles', { name: 'Ink', value: 'artist:a, ink', model: 'v5', scale: 7 });
    nl.setActiveNaiStyle(s, e.id, model);
    assert.equal(nl.activeNaiStyleScale(s, model), 7);
    assert.equal(nl.activeNaiStyleScale(s, 'nai-diffusion-4-5-full'), null, 'a V5 style says nothing for V4.5');
    assert.match(fineSummary(s, nl.normalizeNaiParams(s), nl.activeNaiStyleScale(s, model)), / · CFG 7 от стиля · /);
    assert.match(fineSummary(s, nl.normalizeNaiParams(s)), / · CFG 5 · /);
    nl.setActiveNaiStyle(s, '', model);
    assert.equal(nl.activeNaiStyleScale(s, model), null, 'no style = the general CFG');
});

test('the gallery brings the CFG: parse, try on, keep', () => {
    const g = nl.parseNaiGallery('window.LIB = ' + JSON.stringify({ kinds: [], styles: [
        { id: 'u1', name: 'Bold', model: 'v5', tags: 'artist:c, bold', scale: 6.5 },
        { id: 'u2', name: 'Soft', model: 'any', tags: 'artist:d, soft' },
        { id: 'u3', name: 'Odd', model: 'any', tags: 'artist:e', scale: 'lots' },
    ] }) + ';');
    assert.deepEqual(g.styles.map(x => x.scale), [6.5, undefined, undefined]);
    const s = fresh();
    const model = s.novelaiModel;
    nl.setNaiTryStyle(s, g.styles[0]);
    assert.equal(nl.naiTryStyle(s, model).scale, 6.5);
    assert.equal(nl.activeNaiStyleScale(s, model), 6.5, 'a try-on draws with its CFG');
    const kept = nl.keepNaiTryStyle(s, model);
    assert.equal(kept.scale, 6.5);
    assert.equal(nl.activeNaiStyleScale(s, model), 6.5, 'kept and switched on');
    nl.setNaiTryStyle(s, g.styles[1]);
    assert.equal(nl.activeNaiStyleScale(s, model), null, 'a try-on without a CFG uses the general one');
    assert.equal(nl.keepNaiTryStyle(s, model).scale, undefined);
});

test('keeping a gallery style whose tags are already in the library: an empty CFG is filled, a set one stays', () => {
    const s = fresh();
    const model = s.novelaiModel;
    const empty = nl.addNaiEntry(s, 'styles', { name: 'Mine', value: 'artist:c, bold', model: 'v5' });
    nl.setNaiTryStyle(s, { gid: 'u1', name: 'Bold', value: 'artist:c, bold', model: 'v5', scale: 6.5 });
    assert.equal(nl.keepNaiTryStyle(s, model), empty);
    assert.equal(empty.scale, 6.5);
    empty.scale = 4;
    nl.setNaiTryStyle(s, { gid: 'u1', name: 'Bold', value: 'artist:c, bold', model: 'v5', scale: 6.5 });
    nl.keepNaiTryStyle(s, model);
    assert.equal(empty.scale, 4);
});
