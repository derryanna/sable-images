// Descriptions through a connection profile: what is said when it cannot be asked, and what is sent when it can.
import test from 'node:test';
import assert from 'node:assert/strict';

const memory = new Map([['sable_images_lang', 'ru']]);
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
const toasts = [], calls = [];
globalThis.toastr = Object.fromEntries(['info', 'success', 'warning', 'error'].map(kind => [kind, (text) => toasts.push([kind, text])]));
globalThis.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
let answer = async () => ({ content: 'NAME: Красное платье\nRed silk dress.' });
const context = {
    extensionSettings: { connectionManager: { profiles: [{ id: 'eyes', name: 'Eyes', mode: 'cc' }, { id: 'old', mode: 'tc' }] } },
    chat: [], chatMetadata: {}, characterId: 0, characters: [{ name: 'Rin', avatar: 'Rin.png' }], name1: 'Nora',
    saveSettingsDebounced() {}, getRequestHeaders: () => ({}), eventSource: { on() {} }, event_types: {},
    ConnectionManagerRequestService: { sendRequest: (...args) => { calls.push(args); return answer(); } },
};
globalThis.SillyTavern = { getContext: () => context };

const { getSettings } = await import('../src/st/host.js');
const { describeOutfit, describeProblem, tavernProfiles } = await import('../src/engine/wardrobe-run.js');

test('the profile list and every reason not to ask', () => {
    const wardrobe = getSettings().wardrobe;
    assert.deepEqual(tavernProfiles(), [{ id: 'eyes', name: 'Eyes', cc: true }, { id: 'old', name: 'old', cc: false }]);
    const problem = (id) => { wardrobe.describeProfileId = id; return describeProblem(); };
    assert.match(problem(''), /не выбран/);
    assert.match(problem('gone'), /удалён/);
    assert.match(problem('old'), /Chat Completion/);
    assert.equal(problem('eyes'), '');
    const service = context.ConnectionManagerRequestService;
    delete context.ConnectionManagerRequestService;
    assert.match(problem('eyes'), /версия таверны/);
    context.ConnectionManagerRequestService = service;
});

test('one request; the answer gives a name and a description, a failure gives a toast and no repeat', async () => {
    getSettings().wardrobe.describeProfileId = 'eyes';
    assert.deepEqual(await describeOutfit('AAAA', 'full'), { text: 'Red silk dress.', name: 'Красное платье' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'eyes');
    assert.deepEqual(calls[0][3], { stream: false, extractData: true, includePreset: false });
    answer = async () => { throw Object.assign(new Error('no'), { status: 400 }); };
    assert.equal(await describeOutfit('AAAA', 'full'), null);
    assert.equal(calls.length, 2);
    assert.match(toasts.at(-1)[1], /Не получилось описать/);
});
