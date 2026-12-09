// Reading instructions from a chat message and writing the finished picture back into it. Pure.

import { parseImageTags, pickTag, tagFromPicture, isLiveImagePath, currentSrc } from './tags.js';

/** Instructions from the message text and, with ExtBlocks on, from its blocks. */
export async function parseMessageImageTags(message, { externalBlocks = false, ...options } = {}) {
    const tags = (await parseImageTags(message?.mes || '', options)).map(t => ({ ...t, sourceKey: 'mes' }));
    if (externalBlocks && message?.extra?.extblocks) {
        tags.push(...(await parseImageTags(message.extra.extblocks, options)).map(t => ({ ...t, sourceKey: 'extblocks' })));
    }
    return tags;
}

/**
 * The instruction behind one picture on screen ({ src, instruction, nth } of its element), as a list of 0 or 1.
 * The picture is visible, so its blocks are read whatever the ExtBlocks switch says, then the display text,
 * and last the element's own instruction: its button must never do nothing.
 */
export async function findPictureTag(message, picture) {
    let found = pickTag(await parseMessageImageTags(message, { externalBlocks: true, forceAll: true }), picture);
    if (!found.length && message?.extra?.display_text) {
        found = pickTag(await parseImageTags(message.extra.display_text, { forceAll: true }), picture).map(t => ({ ...t, sourceKey: 'display_text' }));
    }
    if (!found.length) found = (await tagFromPicture(picture)).map(t => ({ ...t, sourceKey: 'element' }));
    return found;
}

/**
 * The batch for a message's own «redraw all» button. pictures = what is on screen, each { src, instruction, nth }:
 * every one is looked up the way its own button would, and one stored instruction is counted once however many
 * elements point at it. Stored instructions with no picture on screen (an old text marker) come after them, but only
 * when every picture on screen was found in the stored text: otherwise one of them may be the same picture, and it
 * would be drawn twice.
 * Returns [{ tag, picture }]; picture is null for an instruction taken from the stored text alone.
 */
export async function collectPictureTags(message, pictures, { externalBlocks = false } = {}) {
    const seen = new Set();
    const out = [];
    let allStored = true;
    for (const [n, picture] of (pictures || []).entries()) {
        const [tag] = await findPictureTag(message, picture);
        if (!tag) continue;
        const stored = tag.sourceKey === 'mes' || tag.sourceKey === 'extblocks';
        if (!stored) allStored = false;
        const key = stored ? `${tag.sourceKey}:${tag.index}` : `screen:${n}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ tag, picture });
    }
    if (!allStored) return out;
    for (const tag of await parseMessageImageTags(message, { externalBlocks, forceAll: true })) {
        const key = `${tag.sourceKey}:${tag.index}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ tag, picture: null });
    }
    return out;
}

const swap = (text, from, to) => (typeof text === 'string' ? text.replace(from, () => to) : text);

/**
 * Replace one tag where SillyTavern keeps the swipe the job started on: its stored text and extras, and the live
 * fields (text, display text, blocks) only while that swipe is still the one shown. Another swipe may hold the very
 * same tag and must keep it. Without swipeId the swipe shown now is meant.
 */
export function replaceTagInMessageSource(message, tag, replacement, { swipeId = message?.swipe_id } = {}) {
    if (!message || !tag) return;
    const from = tag.fullMatch;
    const fromBlocks = tag.sourceKey === 'extblocks';
    const hasSwipe = Number.isInteger(swipeId);
    // A message without a swipe number: its stored copy is the swipe that holds the same text as the live one.
    const slot = hasSwipe ? swipeId : (Array.isArray(message.swipes) ? message.swipes.indexOf(message.mes) : -1);
    if (!hasSwipe || message.swipe_id === undefined || message.swipe_id === swipeId) {
        if (fromBlocks) {
            if (!message.extra) message.extra = {};
            message.extra.extblocks = swap(message.extra.extblocks || '', from, replacement);
        } else {
            message.mes = swap(message.mes || '', from, replacement);
        }
        if (message.extra?.display_text) message.extra.display_text = swap(message.extra.display_text, from, replacement);
    }
    if (slot < 0) return;
    if (!fromBlocks && typeof message.swipes?.[slot] === 'string') message.swipes[slot] = swap(message.swipes[slot], from, replacement);
    const extra = message.swipe_info?.[slot]?.extra;
    if (extra) {
        extra.extblocks = swap(extra.extblocks, from, replacement);
        if (!fromBlocks) extra.display_text = swap(extra.display_text, from, replacement);
    }
}

/** Every whole occurrence of a path: `a/frame.png` is not touched inside `a/frame.png.webp`. */
function everywhere(text, from, to) {
    if (typeof text !== 'string' || !text.includes(from)) return text;
    const pattern = new RegExp(`${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.%-])`, 'g');
    return text.replace(pattern, () => to);
}

/**
 * A redrawn picture has a new file: put the new path in place of the old one in the copies of ONE swipe that still
 * have it (its stored text and extras, and the live text, display text and blocks while that swipe is the one
 * shown). Other swipes keep their own pictures. Without swipeId the swipe shown now is meant.
 * Returns true when something changed.
 */
export function replacePathInMessage(message, oldPath, newPath, { swipeId = message?.swipe_id } = {}) {
    if (!message || !oldPath || !newPath || oldPath === newPath) return false;
    let changed = false;
    const fix = (holder, key) => {
        if (!holder) return;
        const next = everywhere(holder[key], oldPath, newPath);
        if (next !== holder[key]) { holder[key] = next; changed = true; }
    };
    const hasSwipe = Number.isInteger(swipeId);
    if (!hasSwipe || message.swipe_id === undefined || message.swipe_id === swipeId) {
        fix(message, 'mes');
        fix(message.extra, 'display_text');
        fix(message.extra, 'extblocks');
    }
    const slot = hasSwipe ? swipeId : (Array.isArray(message.swipes) ? message.swipes.indexOf(message.mes) : -1);
    if (slot >= 0) {
        if (typeof message.swipes?.[slot] === 'string') fix(message.swipes, slot);
        const extra = message.swipe_info?.[slot]?.extra;
        fix(extra, 'display_text'); fix(extra, 'extblocks');
    }
    return changed;
}

/** Remember that a redraw moved a picture from one file to another (a Map kept for the session). */
export function recordPathChange(moved, oldPath, newPath) {
    if (!isLiveImagePath(oldPath) || !isLiveImagePath(newPath) || oldPath === newPath) return;
    for (const [from, to] of moved) if (to === oldPath) moved.set(from, newPath);
    moved.set(oldPath, newPath);
}

const OWN_CLASSES = ['sbi-imgwrap', 'sbi-stylecap', 'sbi-usedcap', 'sbi-ph', 'sbi-redo', 'sbi-busy'];

/**
 * From a batch of page changes: the added elements worth a look. Text nodes do not count, and neither do the
 * extension's own buttons, captions and placeholders (looking at those again would never end).
 */
export function addedRoots(records) {
    const out = [];
    for (const record of records || []) {
        for (const node of record?.addedNodes || []) {
            if (node?.nodeType !== 1) continue;
            if (OWN_CLASSES.some(c => node.classList?.contains(c))) continue;
            out.push(node);
        }
    }
    return out;
}

/**
 * The nearest picture drawn earlier in the chat: the path of the last saved picture in the closest message before
 * `messageId` that has one, '' when there is none. Only `reach` messages back are read. Pictures of the message
 * itself are never taken: they are drawn at the same time, and a redraw must not be fed its own old picture.
 */
export async function previousPicturePath(chat, messageId, { reach = 30 } = {}) {
    if (!Array.isArray(chat) || !Number.isInteger(messageId)) return '';
    for (let i = Math.min(messageId, chat.length) - 1; i >= 0 && i >= messageId - reach; i--) {
        const tags = await parseMessageImageTags(chat[i], { externalBlocks: true, forceAll: true });
        const paths = tags.filter(t => t.isNewFormat).sort((a, b) => (a.sourceKey === b.sourceKey ? a.index - b.index : a.sourceKey === 'mes' ? -1 : 1))
            .map(t => currentSrc(t.fullMatch)).filter(isLiveImagePath);
        if (paths.length) return paths[paths.length - 1];
    }
    return '';
}
