// The two public style catalogues, fetched when their tab is opened. Both are read as text and parsed into plain
// strings: nothing from them is run or put on the page as markup.

import * as nl from '../../nai-library.js';
import { parseProseCatalogue, PROSE_CATALOGUE_URL } from '../core/text-styles.js';
import { getLanguage, tr } from '../core/i18n.js';
import { timedFetch } from './files.js';
import { log } from './host.js';

const FETCH = { credentials: 'omit', cache: 'no-cache' };
const WAIT = 30000;

let naiGallery = null;

/** The NovelAI styles gallery: { styles: [{ gid, name, value, model, kinds, negative? }], kinds }. Kept for the page's life. */
export function loadNaiGallery() {
    if (!naiGallery) {
        naiGallery = (async () => {
            const r = await timedFetch(`${nl.NAI_GALLERY_URL}styles.js`, FETCH, WAIT);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const g = nl.parseNaiGallery(await r.text());
            if (!g || !g.styles.length) throw new Error(tr('файл галереи не разобрался'));
            // The negatives paired with a style travel with its try-on; the gallery works without this file too.
            try {
                const rn = await timedFetch(`${nl.NAI_GALLERY_URL}negatives.js`, FETCH, WAIT);
                if (rn.ok) nl.attachNaiGalleryNegatives(g, nl.parseNaiGalleryNegatives(await rn.text()));
            } catch (e) { log('WARN', `gallery negatives did not load: ${e.message}`); }
            return g;
        })();
        naiGallery.catch(() => { naiGallery = null; });
    }
    return naiGallery;
}

const PROSE_KEY = 'sable_images_prose_v1';
const PROSE_TTL = 24 * 60 * 60 * 1000;
let prose = null;

function proseFromCache(lang) {
    try {
        const c = JSON.parse(localStorage.getItem(PROSE_KEY) || 'null');
        return c && c.lang === lang && Array.isArray(c.styles) && c.styles.length && Date.now() - c.ts < PROSE_TTL ? c.styles : null;
    } catch { return null; }
}

/** The ready-made text styles: [{ id, name, about, kinds, images, value }]. The page is large, so the parsed list is kept for a day. */
export function loadProseCatalogue() {
    if (!prose) {
        prose = (async () => {
            const lang = getLanguage();
            const cached = proseFromCache(lang);
            if (cached) return cached;
            const r = await timedFetch(PROSE_CATALOGUE_URL, FETCH, WAIT);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const styles = parseProseCatalogue(new DOMParser().parseFromString(await r.text(), 'text/html'), { lang });
            if (!styles.length) throw new Error(tr('каталог не разобрался'));
            try { localStorage.setItem(PROSE_KEY, JSON.stringify({ ts: Date.now(), lang, styles })); } catch { /* no room: fetched again next time */ }
            return styles;
        })();
        prose.catch(() => { prose = null; });
    }
    return prose;
}
