// The «Нарисовать» button's work: ask ExtBlocks for one of the person's blocks by name, wait until its answer is in
// the last message, then draw the picture it asks for. ExtBlocks writes the block with its own preset and context;
// nothing of the block's text is made here.

import { ctx, getSettings, save, log } from '../st/host.js';
import { blockCommand, STOP_COMMAND, answerHasBlock, drawButtonSettings, editableTexts, withTexts, blockText, swapBlock } from '../core/draw-button.js';
import { parseImageTags, withInstruction } from '../core/tags.js';
import { replaceTagInMessageSource } from '../core/message.js';
import { processMessage } from './process.js';

// ExtBlocks says this on the tavern's event bus the moment a block's answer has arrived: { blocks, messageId }.
const GENERATED = '/extblocks/generated';
export const WAIT_MS = 180000;

/** An error with a short reason the bar turns into words: stopped, gone, nocommand, noblock, notag, slow. */
const why = (reason, detail = '') => Object.assign(new Error(detail || reason), { reason });
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function run(command) {
    const c = ctx();
    const exec = c.executeSlashCommandsWithOptions || c.executeSlashCommands;
    if (typeof exec !== 'function' || !command) throw why('nocommand');
    return exec(command);
}

/** Tell ExtBlocks to give up what it is writing (its own command). */
export function stopBlocks() {
    try { Promise.resolve(run(STOP_COMMAND)).catch(() => {}); } catch { /* nothing to stop with */ }
}

const sameSpot = (job) => ctx().chat?.[job.messageId] === job.message && job.message.swipe_id === job.swipeId;

/**
 * Ask for one block and wait until its answer stands in the last message.
 * block = { name, tag, background }: the command takes the name, the answer is known by its tag (the name when no
 * tag is given). Resolves to the job: { message, messageId, swipeId, name, tag, before, tags }, where tags are the
 * picture instructions of this block that still wait for a picture. Rejects with a reason (see why).
 */
export async function writeBlock(block, { signal = null, waitMs = WAIT_MS } = {}) {
    const c = ctx();
    const messageId = (c.chat?.length || 0) - 1;
    const message = c.chat?.[messageId];
    if (!message || message.is_user || message.is_system) throw why('gone');
    const name = block.name;
    const command = blockCommand(name);
    if (!command) throw why('nocommand');
    const swipeId = message.swipe_id;
    const tag = block.tag || name;
    const job = { message, messageId, swipeId, name, tag, tags: [],
        before: { live: blockText(message.extra?.extblocks, tag), swipe: blockText(message.swipe_info?.[swipeId]?.extra?.extblocks, tag) } };

    const cfg = drawButtonSettings(getSettings());
    if (cfg.last !== name) { cfg.last = name; save(); }

    let heard = null, timer = null;
    const landed = new Promise((resolve) => {
        heard = (data) => { if (Number(data?.messageId) === messageId && answerHasBlock(data?.blocks, tag)) resolve(String(data.blocks)); };
        c.eventSource.on(GENERATED, heard);
    });
    const stopped = new Promise((_, reject) => {
        if (signal?.aborted) reject(why('stopped'));
        signal?.addEventListener('abort', () => reject(why('stopped')), { once: true });
    });
    const slow = new Promise((_, reject) => { timer = setTimeout(() => reject(why('slow')), waitMs); });
    // A block that works in the background lets the command return at once; any other block is written before it
    // returns, so a command that is over with nothing heard means ExtBlocks could not write the block.
    const over = Promise.resolve().then(() => run(command)).then(
        () => (block.background ? new Promise(() => {}) : wait(1500).then(() => { throw why('noblock'); })),
        (e) => { throw e?.reason ? e : why('noblock', e?.message); });
    let answer;
    try {
        answer = await Promise.race([landed, stopped, slow, over]);
    } finally {
        clearTimeout(timer);
        c.eventSource.removeListener?.(GENERATED, heard);
        // Whatever lost the race may still fail later: that is no longer anybody's business.
        for (const p of [stopped, slow, over]) p.catch(() => {});
    }
    // ExtBlocks says «generated» just before it stores the answer and shows the message again.
    for (let i = 0; i < 80 && !String(message.extra?.extblocks || '').includes(answer.trim()); i++) await wait(100);
    await wait(60);
    if (signal?.aborted) throw why('stopped');
    if (!sameSpot(job)) throw why('gone');
    job.tags = await parseImageTags(blockText(message.extra?.extblocks, tag) || answer);
    if (!job.tags.length) throw why('notag');
    log('INFO', `button: block ${name} answered with ${job.tags.length} picture instruction(s)`);
    return job;
}

/** What of the block's answer can be changed before the draw: [{ tag, path, label, value }], tag = its number in job.tags. */
export function blockTexts(job) {
    return job.tags.flatMap((t, tag) => editableTexts(t.instruction).map(part => ({ tag, ...part })));
}

/**
 * Draw the block's pictures. texts = the words as the person left them ([{ tag, path, value }]); what differs from
 * the block's answer is written into the stored instruction first, so a later redraw uses the changed words too.
 */
export async function drawBlock(job, texts = null) {
    if (!sameSpot(job)) throw why('gone');
    let changed = false;
    job.tags.forEach((t, index) => {
        const mine = (texts || []).filter(x => x.tag === index);
        const next = withTexts(t.instruction, mine);
        if (!mine.length || JSON.stringify(next) === JSON.stringify(t.instruction)) return;
        replaceTagInMessageSource(job.message, { fullMatch: t.fullMatch, sourceKey: 'extblocks' }, withInstruction(t.fullMatch, next), { swipeId: job.swipeId });
        changed = true;
    });
    if (changed) try { ctx().updateMessageBlock?.(job.messageId, job.message); } catch (e) { log('WARN', `button: message not shown again: ${e.message}`); }
    return processMessage(job.messageId, { blocks: true, now: true });
}

/** «Отмена» before the draw: the block goes back to what it was before the button (gone, or its earlier answer). */
export async function dropBlock(job) {
    const c = ctx();
    const { message, before, swipeId } = job;
    const tag = job.tag || job.name;
    if (message.swipe_id === swipeId && typeof message.extra?.extblocks === 'string') message.extra.extblocks = swapBlock(message.extra.extblocks, tag, before.live);
    const stored = message.swipe_info?.[swipeId]?.extra;
    if (typeof stored?.extblocks === 'string') stored.extblocks = swapBlock(stored.extblocks, tag, before.swipe);
    if (c.chat?.[job.messageId] !== message) return;
    // ExtBlocks builds what the message shows from its blocks whenever a message is said to have changed.
    try { await c.eventSource.emit(c.event_types.MESSAGE_UPDATED, job.messageId); } catch (e) { log('WARN', `button: ${e.message}`); }
    try { await c.saveChat(); } catch (e) { log('WARN', `chat not saved: ${e.message}`); }
}
