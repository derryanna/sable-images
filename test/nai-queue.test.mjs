// Unit tests for the nai-vibe generation queue: one NovelAI generation per account at a time (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGenerationQueue, accountKey, MAX_WAITING, QUEUE_FULL, LEFT_LINE } from '../server-plugin/nai-vibe/queue.mjs';

// A task the test finishes by hand: started tells whether the queue called it.
function gate(value) {
    let resolve, reject;
    const done = new Promise((res, rej) => { resolve = res; reject = rej; });
    const g = { started: false, task: () => { g.started = true; return done; }, finish: () => resolve(value), fail: (e) => reject(e) };
    return g;
}
const tick = () => new Promise(r => setImmediate(r));

test('an idle account runs at once: same tick, no wait reported, result passed back', async () => {
    const q = createGenerationQueue();
    let waited = null;
    let called = false;
    const p = q.run('a', () => { called = true; return 'png'; }, { onWaited: (w) => { waited = w; } });
    assert.equal(called, true);   // called synchronously inside run(), before any await
    assert.equal(await p, 'png');
    assert.equal(waited, null);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('requests for one account run one at a time, first in first out', async () => {
    const q = createGenerationQueue();
    const order = [];
    const gates = [gate(1), gate(2), gate(3)];
    const runs = gates.map((g, i) => q.run('a', () => { order.push(i); return g.task(); }));
    await tick();
    assert.deepEqual(order, [0]);
    assert.deepEqual(q.state('a'), { busy: true, waiting: 2 });
    gates[0].finish();
    await tick();
    assert.deepEqual(order, [0, 1]);
    assert.equal(gates[2].started, false);
    gates[1].finish();
    await tick();
    assert.deepEqual(order, [0, 1, 2]);
    gates[2].finish();
    assert.deepEqual(await Promise.all(runs), [1, 2, 3]);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('a newcomer cannot slip in while the turn passes to the next waiter', async () => {
    const q = createGenerationQueue();
    const order = [];
    const first = gate('x');
    const r1 = q.run('a', () => { order.push('first'); return first.task(); });
    const r2 = q.run('a', () => { order.push('second'); return 'y'; });
    first.finish();
    await r1;   // the turn is handed to the second, whose code has not resumed yet
    assert.deepEqual(q.state('a'), { busy: true, waiting: 0 });
    const r3 = q.run('a', () => { order.push('third'); return 'z'; });
    await Promise.all([r1, r2, r3]);
    assert.deepEqual(order, ['first', 'second', 'third']);
});

test('two accounts do not wait for each other', async () => {
    const q = createGenerationQueue();
    const a = gate('a'), b = gate('b');
    const ra = q.run(accountKey('token-a'), a.task);
    const rb = q.run(accountKey('token-b'), b.task);
    await tick();
    assert.equal(a.started, true);
    assert.equal(b.started, true);
    b.finish();
    assert.equal(await rb, 'b');   // b done while a still runs
    a.finish();
    assert.equal(await ra, 'a');
});

test('the account key is a hash, stable per token, never the token', () => {
    const k = accountKey('pst-secret');
    assert.match(k, /^[0-9a-f]{64}$/);
    assert.equal(k.includes('secret'), false);
    assert.equal(accountKey('pst-secret'), k);
    assert.notEqual(accountKey('pst-other'), k);
});

test('the turn is handed on when the task rejects (a NovelAI error or a timeout)', async () => {
    const q = createGenerationQueue();
    const first = gate();
    const r1 = q.run('a', first.task);
    const r2 = q.run('a', () => 'next');
    first.fail(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }));
    await assert.rejects(r1, /timeout/);
    assert.equal(await r2, 'next');
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('the turn is handed on when the task throws synchronously', async () => {
    const q = createGenerationQueue();
    await assert.rejects(q.run('a', () => { throw new Error('boom'); }), /boom/);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
    const first = gate();
    const r1 = q.run('a', first.task);
    const r2 = q.run('a', () => { throw new Error('boom 2'); });
    const r3 = q.run('a', () => 'third');
    first.finish();
    await r1;
    await assert.rejects(r2, /boom 2/);
    assert.equal(await r3, 'third');
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('a waiter whose client leaves is dropped and its task is never called', async () => {
    const q = createGenerationQueue();
    const first = gate('one');
    const r1 = q.run('a', first.task);
    const gone = new AbortController();
    let called = false;
    const r2 = q.run('a', () => { called = true; return 'two'; }, { signal: gone.signal });
    const r3 = q.run('a', () => 'three');
    assert.deepEqual(q.state('a'), { busy: true, waiting: 2 });
    gone.abort();
    await assert.rejects(r2, (e) => e.code === LEFT_LINE);
    assert.deepEqual(q.state('a'), { busy: true, waiting: 1 });
    first.finish();
    assert.equal(await r1, 'one');
    assert.equal(await r3, 'three');
    await tick();
    assert.equal(called, false);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('a client that left before asking never runs, even on an idle account', async () => {
    const q = createGenerationQueue();
    const gone = new AbortController();
    gone.abort();
    let called = false;
    await assert.rejects(q.run('a', () => { called = true; }, { signal: gone.signal }), (e) => e.code === LEFT_LINE);
    assert.equal(called, false);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('a client that leaves just as its turn comes does not run, and the turn moves on', async () => {
    const q = createGenerationQueue();
    const first = gate();
    const r1 = q.run('a', first.task);
    const gone = new AbortController();
    let called = false;
    const r2 = q.run('a', () => { called = true; }, { signal: gone.signal });
    const r3 = q.run('a', () => 'three');
    first.finish();
    await r1;               // r2 now holds the turn, but its code has not resumed yet
    gone.abort();
    await assert.rejects(r2, (e) => e.code === LEFT_LINE);
    assert.equal(called, false);
    assert.equal(await r3, 'three');
});

test('at most MAX_WAITING wait per account; one more is refused at once, others are not affected', async () => {
    assert.equal(MAX_WAITING, 6);
    const q = createGenerationQueue();
    const first = gate();
    const runs = [q.run('a', first.task)];
    for (let i = 0; i < MAX_WAITING; i++) runs.push(q.run('a', () => i));
    let called = false;
    await assert.rejects(q.run('a', () => { called = true; }), (e) => e.code === QUEUE_FULL);
    assert.equal(called, false);
    assert.deepEqual(q.state('a'), { busy: true, waiting: MAX_WAITING });
    assert.equal(await q.run('b', () => 'other account'), 'other account');
    first.finish();
    await Promise.all(runs);
    assert.deepEqual(q.state('a'), { busy: false, waiting: 0 });
});

test('onWaited reports the wait and how many were ahead, only for calls that waited', async () => {
    let clock = 1000;
    const q = createGenerationQueue({ now: () => clock });
    const seen = [];
    const onWaited = (w) => seen.push(w);
    const first = gate(), second = gate();
    const r1 = q.run('a', first.task, { onWaited });
    const r2 = q.run('a', second.task, { onWaited });
    const r3 = q.run('a', () => 'c', { onWaited });
    clock = 9200;
    first.finish();
    await tick();
    clock = 21000;
    second.finish();
    await Promise.all([r1, r2, r3]);
    assert.deepEqual(seen, [{ waitedMs: 8200, ahead: 1 }, { waitedMs: 20000, ahead: 2 }]);
});
