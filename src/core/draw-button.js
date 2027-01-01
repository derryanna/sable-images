// The «Нарисовать» button: which of the person's own ExtBlocks blocks it offers, how one is asked for, and the
// words of a picture instruction that can be changed before the draw. Pure: no browser, no SillyTavern.

const PICTURE_MARKS = ['data-iig-instruction', '[IMG:GEN'];

/** ExtBlocks is installed and switched on (its settings live under its own key in the tavern's extension settings). */
export function extBlocksOn(store) {
    return store?.ExtBlocks?.extblocks_is_enabled === true;
}

/**
 * A block name that can be asked for by name: ExtBlocks takes a comma-separated list inside a slash command, and the
 * name is also the block's tag in the reply. Anything that would be read as more than one plain word is left out.
 */
export function runnableName(name) {
    return typeof name === 'string' && /^[^\s,"'|{}\\/<>=]{1,80}$/.test(name);
}

const escapeName = (name) => name.replace(/[.*+?^$()[\]]/g, '\\$&');

/**
 * The tag a block's answer comes wrapped in. ExtBlocks shows the model the block's template and stores the answer
 * as it came, so the tag is the template's, not the block's name: a block renamed after its template was written
 * answers under the old word. The name when the template opens it or holds no pair of tags of its own.
 */
export function blockTag(block) {
    const name = block?.name;
    if (!runnableName(name)) return '';
    const template = String(block?.template || '');
    if (new RegExp(`<${escapeName(name)}[\\s>]`).test(template)) return name;
    for (const found of template.matchAll(/<([^\s,"'|{}\\/<>=]{1,80})[\s>]/g)) {
        if (template.includes(`</${found[1]}>`)) return found[1];
    }
    return name;
}

/**
 * The generated blocks ExtBlocks knows in the open chat, the way ExtBlocks itself lists them: the open character's
 * own blocks first, then the active set's, one per name. `card` = the open character.
 * Each: { name, tag, picture, background, auto }. tag = the word its answer is wrapped in (see blockTag);
 * picture = its text asks for a picture instruction; auto = it is switched on in ExtBlocks, so it also runs by itself.
 */
export function extBlocksList(store, card = null) {
    const ext = store?.ExtBlocks;
    if (!ext || typeof ext !== 'object') return [];
    const own = card?.data?.extensions?.ExtBlocks;
    const set = Array.isArray(ext.sets) ? ext.sets[Number(ext.active_set_idx) || 0] : null;
    const seen = new Set();
    const out = [];
    for (const block of [...(Array.isArray(own) ? own : []), ...(Array.isArray(set?.global_blocks) ? set.global_blocks : [])]) {
        if (!block || typeof block !== 'object' || seen.has(block.name)) continue;
        seen.add(block.name);
        if ((block.block_type ?? 'generated') !== 'generated' || !runnableName(block.name)) continue;
        const text = `${block.template || ''}\n${block.prompt || ''}`;
        out.push({ name: block.name, tag: blockTag(block), picture: PICTURE_MARKS.some(m => text.includes(m)), background: block.background === true, auto: block.disabled !== true });
    }
    return out;
}

/** The button's own settings inside the extension's settings object, created and repaired in place. */
export function drawButtonSettings(settings) {
    if (!settings.drawButton || typeof settings.drawButton !== 'object') settings.drawButton = {};
    const d = settings.drawButton;
    // The button itself: on until the person switches it off in the blocks window.
    if (typeof d.on !== 'boolean') d.on = true;
    if (typeof d.preview !== 'boolean') d.preview = false;
    if (typeof d.last !== 'string') d.last = '';
    if (!d.blocks || typeof d.blocks !== 'object' || Array.isArray(d.blocks)) d.blocks = {};
    return d;
}

/** Is this block in the menu: the person's own tick when there is one, otherwise «it writes a picture». */
export function blockShown(block, cfg) {
    const own = cfg?.blocks?.[block.name]?.show;
    return typeof own === 'boolean' ? own : block.picture === true;
}

/** The name a block goes by in the menu: the person's own label, or the block's name. */
export function blockLabel(block, cfg) {
    const own = cfg?.blocks?.[block.name]?.label;
    return (typeof own === 'string' && own.trim()) || block.name;
}

/** The menu: the ticked blocks with their labels, the one used last time first. [{ name, tag, label, again, background, auto }] */
export function menuBlocks(blocks, cfg) {
    const shown = (blocks || []).filter(b => blockShown(b, cfg)).map(b => ({ name: b.name, tag: b.tag, label: blockLabel(b, cfg), again: b.name === cfg?.last, background: b.background, auto: b.auto }));
    return [...shown.filter(b => b.again), ...shown.filter(b => !b.again)];
}

/** Remember a tick or a label for one block. An empty label and the default tick are not stored. */
export function setBlockChoice(cfg, block, { show, label } = {}) {
    const row = { ...(cfg.blocks[block.name] || {}) };
    if (typeof show === 'boolean') { if (show === (block.picture === true)) delete row.show; else row.show = show; }
    if (typeof label === 'string') { const text = label.trim().slice(0, 40); if (text) row.label = text; else delete row.label; }
    if (Object.keys(row).length) cfg.blocks[block.name] = row; else delete cfg.blocks[block.name];
    return cfg;
}

/** ExtBlocks' own slash command that writes one block by name for the last message. */
export const blockCommand = (name) => (runnableName(name) ? `/extblocks-generate name="${name}"` : '');
export const STOP_COMMAND = '/extblocks-abort-generation';

/** Does a block's answer hold this block: its tag (see blockTag) opens somewhere in the text. */
export function answerHasBlock(answer, name) {
    return runnableName(name) && new RegExp(`<${escapeName(name)}[\\s>]`).test(String(answer || ''));
}

/**
 * The words of an instruction a person may change before the draw: the scene, and each character's own part.
 * [{ path, label, value }]: path = where the text sits in the instruction; label = 'scene' or the character's name
 * ('' when it has none).
 */
export function editableTexts(data) {
    const out = [];
    if (!data || typeof data !== 'object') return out;
    for (const key of ['prompt', 'base']) if (typeof data[key] === 'string') out.push({ path: [key], label: 'scene', value: data[key] });
    if (Array.isArray(data.characters)) {
        data.characters.forEach((c, i) => {
            if (c && typeof c === 'object' && typeof c.prompt === 'string') out.push({ path: ['characters', i, 'prompt'], label: typeof c.name === 'string' ? c.name.trim() : '', value: c.prompt });
        });
    }
    return out;
}

/** A copy of the instruction with the changed texts put back: [{ path, value }]. Everything else stays as it was. */
export function withTexts(data, texts) {
    const copy = JSON.parse(JSON.stringify(data ?? {}));
    for (const { path, value } of texts || []) {
        let at = copy;
        for (const step of path.slice(0, -1)) at = at?.[step];
        const last = path[path.length - 1];
        if (at && typeof at === 'object' && typeof at[last] === 'string') at[last] = String(value ?? '');
    }
    return copy;
}

const blockPattern = (name) => new RegExp(`\\n*<${escapeName(name)}(\\s[^>]*)?>[\\s\\S]*?</${escapeName(name)}>`);

/** One block, tags included, as it stands in a message's stored blocks; '' when it is not there. */
export function blockText(text, name) {
    const found = runnableName(name) ? String(text || '').match(blockPattern(name)) : null;
    return found ? found[0].trim() : '';
}

/** The stored blocks with one block put back as it was before (`old`; '' = it was not there). The other blocks stay. */
export function swapBlock(text, name, old = '') {
    const s = String(text || '');
    if (!runnableName(name)) return s;
    return s.replace(blockPattern(name), () => (old ? `\n${old}` : '')).trim();
}
