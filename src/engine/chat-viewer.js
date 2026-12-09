// A tap on a picture in the chat opens it on the whole screen, with the other pictures of the open chat behind the arrows.

import { ctx, log } from '../st/host.js';
import { findPictureTag } from '../core/message.js';
import { decodeAttributeEntities, pictureState } from '../core/tags.js';
import { styleLabelFor } from '../core/captions.js';
import { instructionText } from '../core/viewer.js';
import { openViewer } from '../ui/viewer.js';
import { redrawPicture } from './process.js';

const instructionOf = (el) => decodeAttributeEntities(el.getAttribute('data-iig-instruction') || '');
const brokenNow = (img) => img.complete && img.naturalWidth === 0;

/** The drawn pictures of the chat as it is on the page now, top to bottom. */
function chatPictures() {
    return [...document.querySelectorAll('#chat img[data-iig-instruction]')].filter((img) => {
        if (img.closest('.sbi-ph') || brokenNow(img)) return false;
        const state = pictureState(img.getAttribute('src'), img.hasAttribute('data-iig-error'));
        return state === 'live' || state === 'other';
    });
}

/** The words the picture was drawn from: its own instruction, or the stored one when the page cut the attribute short. */
async function wordsOf(img) {
    const direct = instructionText(instructionOf(img));
    if (direct) return direct;
    try {
        const mesEl = img.closest('.mes');
        const message = ctx().chat?.[Number(mesEl?.getAttribute('mesid'))];
        const [tag] = message ? await findPictureTag(message, { src: img.getAttribute('src') || '', instruction: instructionOf(img), nth: 0 }) : [];
        return instructionText(tag?.instruction) || tag?.prompt || img.getAttribute('alt') || '';
    } catch (e) { log('WARN', `picture words not found: ${e.message}`); return img.getAttribute('alt') || ''; }
}

function viewerItems() {
    const imgs = chatPictures();
    let meta = null;
    try { meta = ctx().chatMetadata; } catch { /* no chat open */ }
    return imgs.map((img, n) => {
        const style = styleLabelFor(meta, img.getAttribute('src'));
        return {
            src: img.getAttribute('src'),
            caption: style ? `🎨 ${style}` : '',
            text: () => wordsOf(img),
            // The redrawn picture is a new element at the same place in the chat.
            redraw: async () => { await redrawPicture(img); return { items: viewerItems(), index: n }; },
        };
    });
}

let watching = false;
/** One listener for the whole chat: pictures come and go with every render. */
export function watchPictureTaps() {
    const chat = document.getElementById('chat');
    if (!chat || watching) return;
    watching = true;
    chat.addEventListener('click', (e) => {
        const img = e.target?.closest?.('img[data-iig-instruction]');
        if (!img || !chat.contains(img) || e.target.closest('button')) return;
        const index = chatPictures().indexOf(img);
        // A picture that is not there (broken, never drawn) has its redraw button instead.
        if (index === -1 || !img.naturalWidth) return;
        e.preventDefault();
        e.stopPropagation();
        openViewer({ items: viewerItems(), index });
    });
}
