// One NovelAI generation at a time per account; the next ones wait their turn, first in, first out.
// NovelAI answers a second generation on the same account with 429 «Concurrent generation is locked»,
// so two pictures asked for together are run back to back here instead.
// Pure: no SillyTavern, no Express, no network, so node --test can drive it.
import { createHash } from 'node:crypto';

export const MAX_WAITING = 6;                    // per account; one more is refused like NovelAI's own 429
export const QUEUE_FULL = 'queue-full';
export const LEFT_LINE = 'left-line';

/** The queue key for a token: a hash, so the token itself is not kept. Never log it. */
export function accountKey(token) {
    return createHash('sha256').update(String(token ?? '')).digest('hex');
}

const fail = (code, message) => Object.assign(new Error(message), { code });

/**
 * run(key, task, { signal, onWaited }) runs task() when it is this key's turn and returns its result.
 * Idle key: task starts at once, no added wait. Busy key: the call waits (at most `maxWaiting` per key, else it is
 * refused with code QUEUE_FULL). A waiter whose `signal` aborts leaves the line (code LEFT_LINE) and its task is never
 * called. The turn is handed on in a finally, however the task ends. onWaited({ waitedMs, ahead }) is called when a
 * call that had to wait gets its turn; `ahead` = how many were before it when it came.
 */
export function createGenerationQueue({ maxWaiting = MAX_WAITING, now = () => Date.now() } = {}) {
    const lines = new Map();   // key → { waiting: [{ start }] }; a key is in the map while one task of it runs

    function release(key) {
        const line = lines.get(key);
        if (!line) return;
        const next = line.waiting.shift();
        if (next) next.start();   // the turn passes straight on: nobody can slip in between
        else lines.delete(key);
    }

    async function run(key, task, { signal = null, onWaited = null } = {}) {
        if (signal?.aborted) throw fail(LEFT_LINE, 'The client left before its turn');
        let line = lines.get(key);
        if (!line) {
            lines.set(key, { waiting: [] });
            try { return await task(); } finally { release(key); }
        }
        if (line.waiting.length >= maxWaiting) throw fail(QUEUE_FULL, 'Too many generations waiting for this account');
        const ahead = line.waiting.length + 1;
        const since = now();
        let onAbort = null;
        await new Promise((resolve, reject) => {
            const waiter = { start: resolve };
            line.waiting.push(waiter);
            onAbort = () => {
                const i = line.waiting.indexOf(waiter);
                if (i >= 0) { line.waiting.splice(i, 1); reject(fail(LEFT_LINE, 'The client left before its turn')); }
            };
            signal?.addEventListener('abort', onAbort, { once: true });
        }).finally(() => signal?.removeEventListener('abort', onAbort));
        // The turn is ours now; it must be handed on whatever happens below.
        try {
            if (signal?.aborted) throw fail(LEFT_LINE, 'The client left before its turn');
            onWaited?.({ waitedMs: now() - since, ahead });
            return await task();
        } finally { release(key); }
    }

    /** For tests and diagnostics: is the key running, and how many wait behind it. */
    const state = (key) => {
        const line = lines.get(key);
        return { busy: !!line, waiting: line ? line.waiting.length : 0 };
    };

    return { run, state };
}
