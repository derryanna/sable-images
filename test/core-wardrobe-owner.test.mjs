import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/wardrobe.js';

const mk = () => ({ items: [{ id: 'a', category: 'full' }, { id: 'b', category: 'full', owner: 'Rin' }, { id: 'c', category: 'hair', owner: W.USER_OWNER }, { id: 'd', category: 'top', owner: 'Other' }], activeOutfits: {} });

test('shared items show on every tab, owned ones only on their owner tab', () => {
    const w = mk();
    const ids = (who, charName) => W.filterItems(w.items, { who, charName }).map(o => o.id).sort();
    assert.deepEqual(ids('bot', 'Rin'), ['a', 'b']);
    assert.deepEqual(ids('user', 'Rin'), ['a', 'c']);
    assert.deepEqual(ids('bot', 'Other'), ['a', 'd']);
    assert.deepEqual(ids(null, ''), ['a', 'b', 'c', 'd']);
});

test('owner choices: shared, the open character, the person, and a foreign owner kept', () => {
    const w = mk();
    const c = W.ownerChoices(w.items[3], { charName: 'Rin', userName: 'Me' });
    assert.deepEqual(c.map(x => x.value), ['', 'Rin', W.USER_OWNER, 'Other']);
    assert.equal(c.find(x => x.on).value, 'Other');
    assert.equal(W.ownerChoices(w.items[0], {}).find(x => x.on).value, '');
    assert.equal(W.ownerLabel(w.items[0]), 'общая');
    assert.equal(W.ownerLabel(w.items[2], { userName: 'Me' }), 'Me');
});

test('giving an item away takes it off the figures it no longer fits', () => {
    const w = mk();
    W.toggleItem(w, 'Rin', 'bot', 'a');
    W.toggleItem(w, 'Rin', 'user', 'a');
    W.setOwner(w, 'a', W.USER_OWNER);
    assert.equal(W.isWorn(w, 'Rin', 'bot', 'a'), false);
    assert.equal(W.isWorn(w, 'Rin', 'user', 'a'), true);
    W.setOwner(w, 'a', '');
    assert.equal(w.items[0].owner, undefined);
    assert.equal(W.setOwner(w, 'zz', 'x'), null);
});
