// The fixes of the audit of 22 December 2026: two tavern accounts in one browser, each with its own portrait backup.
import test from 'node:test';
import assert from 'node:assert/strict';

const memory = new Map();
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
const store = {};
globalThis.SillyTavern = { getContext: () => ({ extensionSettings: store, chat: [], characters: [], saveSettingsDebounced() {} }) };

const { SETTINGS_KEY } = await import('../src/core/settings.js');
const { REFS_BACKUP_KEY, refsBackupKey } = await import('../src/core/portraits.js');
const host = await import('../src/st/host.js');

const face = (path) => ({ Rin: { charRef: { name: 'Rin', imagePath: path }, userRef: { name: '' }, npcReferences: [] } });

test('refsBackupKey: one person keeps the old key, accounts get their own, an unknown account gets none', () => {
    assert.equal(refsBackupKey({ accountsEnabled: false, currentUser: null }), REFS_BACKUP_KEY);
    assert.equal(refsBackupKey(undefined), REFS_BACKUP_KEY);
    assert.equal(refsBackupKey({ accountsEnabled: true, currentUser: { handle: 'one' } }), `${REFS_BACKUP_KEY}:one`);
    assert.equal(refsBackupKey({ accountsEnabled: true, currentUser: null }), '');
});

test('a second account neither gets the first one\'s portraits nor writes over its backup', async () => {
    const shared = JSON.stringify({ savedAt: 9e15, perCharacterRefs: face('/user/images/refs/somebody.jpg') });
    const first = JSON.stringify({ savedAt: 9e15, perCharacterRefs: face('/user/images/refs/one.jpg') });
    memory.set(REFS_BACKUP_KEY, shared);
    memory.set(`${REFS_BACKUP_KEY}:one`, first);

    let answer;
    const known = host.findAccount(() => new Promise(r => { answer = r; }));
    // Read before the account is known: nothing is restored, nothing is written.
    assert.deepEqual(host.getSettings().perCharacterRefs, {});
    host.getSettings().sendCharAvatar = false;
    host.save();
    assert.equal(memory.size, 2);

    answer({ accountsEnabled: true, currentUser: { handle: 'two' } });
    await known;
    const s = host.getSettings();
    assert.deepEqual(s.perCharacterRefs, {}, 'nobody else\'s portraits');
    s.perCharacterRefs = face('/user/images/refs/two.jpg');
    host.save();
    assert.equal(JSON.parse(memory.get(`${REFS_BACKUP_KEY}:two`)).perCharacterRefs.Rin.charRef.imagePath, '/user/images/refs/two.jpg');
    assert.equal(memory.get(`${REFS_BACKUP_KEY}:one`), first);
    assert.equal(memory.get(REFS_BACKUP_KEY), shared);
    assert.equal(store[SETTINGS_KEY], s);
});

test('a tavern without the account module works as before', async () => {
    await host.findAccount(() => Promise.reject(new Error('no such file')));
    const s = host.getSettings();
    s.perCharacterRefs = face('/user/images/refs/new.jpg');
    host.save();
    assert.equal(JSON.parse(memory.get(REFS_BACKUP_KEY)).perCharacterRefs.Rin.charRef.imagePath, '/user/images/refs/new.jpg');
});
