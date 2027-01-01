// The «Нарисовать» button: which ExtBlocks blocks its menu offers, how one is asked for by name, what happens while
// ExtBlocks writes it, and what «Отмена» and changed words do to the stored block. ExtBlocks is a stand-in here: the
// slash command is recorded, and its answer is put into the message the way ExtBlocks does it.
import test from 'node:test';
import assert from 'node:assert/strict';

const memory = new Map([['sable_images_lang', 'ru']]);
globalThis.localStorage = { getItem: (k) => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => memory.set(k, String(v)) };
globalThis.toastr = Object.fromEntries(['info', 'success', 'warning', 'error'].map(kind => [kind, () => {}]));
globalThis.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => ({ setAttribute() {}, appendChild() {}, addEventListener() {} }), createTextNode: (t) => ({ data: t }) };

const listeners = {};
const commands = [];
const emitted = [];
let onCommand = async () => {};
const store = {};
const context = {
    extensionSettings: store, chat: [], chatMetadata: {}, characterId: 0, characters: [{ name: 'Rin', avatar: 'Rin.png' }], name1: 'Nora',
    saveSettingsDebounced() {}, saveChat: async () => {}, getRequestHeaders: () => ({}),
    event_types: { MESSAGE_UPDATED: 'message_updated' },
    eventSource: {
        on(e, f) { (listeners[e] ||= []).push(f); },
        removeListener(e, f) { listeners[e] = (listeners[e] || []).filter(x => x !== f); },
        async emit(e, ...a) { emitted.push([e, ...a]); for (const f of [...(listeners[e] || [])]) await f(...a); },
    },
    executeSlashCommandsWithOptions: (text) => { commands.push(text); return onCommand(text); },
    updateMessageBlock: (id) => { context.shown = id; },
};
globalThis.SillyTavern = { getContext: () => context };

const core = await import('../src/core/draw-button.js');
const { parseImageTags, withInstruction, decodeAttributeEntities, instructionAttribute } = await import('../src/core/tags.js');
const engine = await import('../src/engine/draw-button.js');
const { getSettings } = await import('../src/st/host.js');

const GENERATED = '/extblocks/generated';
const tag = (data, src = '[IMG:GEN]') => `<img data-iig-instruction='${JSON.stringify(data).replace(/&/g, '&amp;').replace(/'/g, '&#39;')}' src="${src}">`;
const answerOf = (name, data, src) => `<${name}>\n${tag(data, src)}\n</${name}>`;
/** ExtBlocks' own way of storing an answer: the block of the same name goes, the new one is added at the end. */
function storeAnswer(message, answer) {
    const names = [...answer.matchAll(/<([^/\s>]+)/g)].map(m => m[1]);
    const put = (holder) => {
        let now = holder.extblocks || '';
        for (const n of names) now = now.replace(new RegExp(`(\\n*<${n}(\\s+[^>]+)?>[\\s\\S]*?<\\/${n}>)`, 'g'), '').trim();
        holder.extblocks = (now === '' ? answer : `${now}\n${answer}`).trim();
    };
    message.extra ||= {};
    put(message.extra);
    if (message.swipe_id) { message.swipe_info ||= []; message.swipe_info[message.swipe_id] ||= { extra: {} }; put(message.swipe_info[message.swipe_id].extra); }
}
/** A background block: the command returns at once, the answer comes `after` ms later. */
const background = (answer, after = 20) => async () => { setTimeout(() => { const id = context.chat.length - 1; context.eventSource.emit(GENERATED, { blocks: answer, messageId: id }); storeAnswer(context.chat[id], answer); }, after); };
function chatWith(last) { context.chat.length = 0; context.chat.push({ is_user: true, mes: 'Hi' }, last); commands.length = 0; emitted.length = 0; return last; }
const reason = (p) => p.then(() => 'resolved', (e) => e.reason || `error: ${e.message}`);

// ── the list and the menu ──

const SET = { extblocks_is_enabled: true, active_set_idx: 1, sets: [
    { name: 'Default', global_blocks: [{ name: 'old_set_block', prompt: 'data-iig-instruction' }] },
    { name: 'Comic', global_blocks: [
        { name: 'novelka', block_type: 'generated', disabled: true, background: true, prompt: `Return <img data-iig-instruction='{…}' src="[IMG:GEN]">` },
        { name: 'sable_state', disabled: false, prompt: 'Write the state of every person.' },
        { name: 'naicom_q', block_type: 'generated', disabled: false, template: '<naicom_q>\n...\n</naicom_q>', prompt: 'One comic page. data-iig-instruction' },
        { name: 'mixer', block_type: 'accumulation', prompt: 'data-iig-instruction' },
        { name: 'two words', prompt: 'data-iig-instruction' },
        { name: 'a,b', prompt: 'data-iig-instruction' },
    ] }] };

test('the list is ExtBlocks\' own: the active set, the card\'s blocks first, only blocks a model writes, only names that can be asked for', () => {
    const card = { data: { extensions: { ExtBlocks: [{ name: 'novelka', disabled: false, prompt: 'no picture here' }, { name: 'card_cg', prompt: '[IMG:GEN:{}]' }] } } };
    assert.deepEqual(core.extBlocksList({ ExtBlocks: SET }).map(b => b.name), ['novelka', 'sable_state', 'naicom_q']);
    const withCard = core.extBlocksList({ ExtBlocks: SET }, card);
    assert.deepEqual(withCard.map(b => b.name), ['novelka', 'card_cg', 'sable_state', 'naicom_q']);
    assert.deepEqual(withCard[0], { name: 'novelka', tag: 'novelka', picture: false, background: false, auto: true }, 'the card\'s block of the same name is the one ExtBlocks runs');
    assert.deepEqual(core.extBlocksList({ ExtBlocks: SET })[0], { name: 'novelka', tag: 'novelka', picture: true, background: true, auto: false });
    assert.deepEqual(core.extBlocksList({}), []);
    assert.equal(core.extBlocksOn({ ExtBlocks: SET }), true);
    assert.equal(core.extBlocksOn({ ExtBlocks: { ...SET, extblocks_is_enabled: false } }), false);
    assert.equal(core.extBlocksOn({}), false);
});

test('a block\'s answer is known by the tag of its template, which a renamed block keeps', () => {
    assert.equal(core.blockTag({ name: 'naicom_q', template: '<naicom_q>\n...\n</naicom_q>\n' }), 'naicom_q');
    assert.equal(core.blockTag({ name: 'naicom_mini2', template: '<naicom_mini>\n...\n</naicom_mini>\n' }), 'naicom_mini', 'renamed: the answer still comes under the old word');
    assert.equal(core.blockTag({ name: 'page', template: '<div class="x">\n<page>\n...\n</page>\n</div>' }), 'page', 'the name wins wherever the template opens it');
    assert.equal(core.blockTag({ name: 'page2', template: 'Write it like this:\n<br>\n<page mood="calm">\n...\n</page>' }), 'page', 'a tag that is never closed is not the wrapper');
    assert.equal(core.blockTag({ name: 'novelka' }), 'novelka', 'no template: the name');
    assert.equal(core.blockTag({ name: 'novelka', template: 'plain words' }), 'novelka');
    assert.equal(core.blockTag({ name: 'two words', template: '<a>\n</a>' }), '', 'a name that cannot be asked for has no tag');
    const set = { extblocks_is_enabled: true, sets: [{ global_blocks: [{ name: 'naicom_mini2', template: '<naicom_mini>\n...\n</naicom_mini>\n', prompt: 'data-iig-instruction' }] }] };
    const [block] = core.extBlocksList({ ExtBlocks: set });
    assert.equal(block.tag, 'naicom_mini');
    assert.deepEqual(core.menuBlocks([block], core.drawButtonSettings({})).map(b => [b.name, b.tag]), [['naicom_mini2', 'naicom_mini']], 'the menu hands the tag on to the button');
});

test('the menu: ticks start on the blocks that write a picture, the person\'s own tick and name win, last time\'s block is first', () => {
    const blocks = core.extBlocksList({ ExtBlocks: SET });
    const cfg = core.drawButtonSettings({});
    assert.deepEqual(cfg, { on: true, preview: false, last: '', blocks: {} });
    assert.equal(core.drawButtonSettings({ drawButton: { on: false } }).on, false, 'switched off stays off');
    assert.deepEqual(core.menuBlocks(blocks, cfg).map(b => b.label), ['novelka', 'naicom_q']);
    core.setBlockChoice(cfg, blocks[2], { label: '  Тихий комикс ' });
    core.setBlockChoice(cfg, blocks[1], { show: true });
    core.setBlockChoice(cfg, blocks[0], { show: false });
    cfg.last = 'naicom_q';
    assert.deepEqual(core.menuBlocks(blocks, cfg).map(b => [b.name, b.label, b.again]), [['naicom_q', 'Тихий комикс', true], ['sable_state', 'sable_state', false]]);
    // Back to how it started: nothing is kept for a block that is as it would be anyway.
    core.setBlockChoice(cfg, blocks[0], { show: true });
    core.setBlockChoice(cfg, blocks[1], { show: false });
    core.setBlockChoice(cfg, blocks[2], { label: '' });
    assert.deepEqual(cfg.blocks, {});
    assert.deepEqual(core.drawButtonSettings({ drawButton: { preview: 'yes', blocks: [] } }), { on: true, preview: false, last: '', blocks: {} });
});

test('a block is asked for with ExtBlocks\' own command, and only by a name that is one plain word', () => {
    assert.equal(core.blockCommand('novelka_cg'), '/extblocks-generate name="novelka_cg"');
    for (const bad of ['two words', 'a,b', 'x"y', 'a|b', '{{char}}', '', 'a/b', '<b>', null]) assert.equal(core.blockCommand(bad), '', String(bad));
    assert.equal(core.answerHasBlock('<novelka>\n…\n</novelka>', 'novelka'), true);
    assert.equal(core.answerHasBlock('<novelka_cg>\n…\n</novelka_cg>', 'novelka'), false, 'a longer name is another block');
    assert.equal(core.answerHasBlock('plain text', 'novelka'), false);
});

test('the words that can be changed: the scene and each character\'s part; everything else of the instruction stays', () => {
    const plain = { style: 'soft', prompt: 'a garden', aspect_ratio: '2:3' };
    assert.deepEqual(core.editableTexts(plain), [{ path: ['prompt'], label: 'scene', value: 'a garden' }]);
    const nai = { base: '2girls, rain', characters: [{ name: 'Rin', prompt: 'girl, red hair', center: 'B2' }, { prompt: 'girl, hat' }, { name: 'ghost' }], bubbles: [{ speaker: 'Rin', text: 'Hi' }] };
    const parts = core.editableTexts(nai);
    assert.deepEqual(parts.map(p => [p.path.join('.'), p.label]), [['base', 'scene'], ['characters.0.prompt', 'Rin'], ['characters.1.prompt', '']]);
    const next = core.withTexts(nai, [{ path: ['base'], value: '2girls, sun' }, { path: ['characters', 1, 'prompt'], value: 'girl, cap' }, { path: ['bubbles', 0, 'text'], value: 5 }, { path: ['nothing', 'here'], value: 'x' }]);
    assert.equal(next.base, '2girls, sun');
    assert.equal(next.characters[1].prompt, 'girl, cap');
    assert.deepEqual(next.characters[0], nai.characters[0]);
    assert.equal(next.bubbles[0].text, '5');
    assert.equal(nai.base, '2girls, rain', 'the instruction given is not touched');
    assert.deepEqual(core.editableTexts(null), []);
});

test('one block inside the stored blocks: read it, put the earlier one back, take it away; the others stay', () => {
    const stored = `<sable_state>\nRin: calm\n</sable_state>\n<novelka>\nnew\n</novelka>\n<novelka_cg>\ncg\n</novelka_cg>`;
    assert.equal(core.blockText(stored, 'novelka'), '<novelka>\nnew\n</novelka>');
    assert.equal(core.blockText(stored, 'missing'), '');
    assert.equal(core.swapBlock(stored, 'novelka', '<novelka>\nold\n</novelka>'), `<sable_state>\nRin: calm\n</sable_state>\n<novelka>\nold\n</novelka>\n<novelka_cg>\ncg\n</novelka_cg>`);
    assert.equal(core.swapBlock(stored, 'novelka', ''), `<sable_state>\nRin: calm\n</sable_state>\n<novelka_cg>\ncg\n</novelka_cg>`);
    assert.equal(core.swapBlock('<novelka>\nnew\n</novelka>', 'novelka', ''), '');
    assert.equal(core.swapBlock(stored, 'a b', ''), stored);
});

test('a changed instruction goes back into its tag and is read again as written', async () => {
    const before = tag({ prompt: 'a garden', style: 'soft' }, '/user/images/Rin/a.png').replace('<img ', '<img class="x" ');
    const data = { prompt: `Rin's "quiet" garden & gate`, style: 'soft' };
    const after = withInstruction(before, data);
    assert.match(after, /^<img class="x" data-iig-instruction='/);
    assert.match(after, /src="\/user\/images\/Rin\/a\.png">$/);
    assert.deepEqual(JSON.parse(decodeAttributeEntities(instructionAttribute(after))), data);
    const [read] = await parseImageTags(after, { forceAll: true });
    assert.deepEqual(read.instruction, data);
    assert.equal(withInstruction('<img src="a.png">', data), '<img src="a.png">', 'a tag without an instruction is left alone');
});

// ── asking ExtBlocks ──

test('a background block: the command goes out once, the wait ends when the answer stands in the message, other blocks\' answers do not count', async () => {
    const message = chatWith({ is_user: false, mes: 'She opened the door.', extra: { extblocks: '<sable_state>\ncalm\n</sable_state>' } });
    const answer = answerOf('novelka', { prompt: 'an open door' });
    onCommand = async () => {
        const id = context.chat.length - 1;
        setTimeout(() => context.eventSource.emit(GENERATED, { blocks: '<sable_state>\nawake\n</sable_state>', messageId: id }), 5);
        setTimeout(() => context.eventSource.emit(GENERATED, { blocks: answer, messageId: 0 }), 10);
        await background(answer, 30)();
    };
    const job = await engine.writeBlock({ name: 'novelka', background: true });
    assert.deepEqual(commands, ['/extblocks-generate name="novelka"']);
    assert.equal(job.messageId, 1);
    assert.equal(job.tags.length, 1);
    assert.equal(job.tags[0].prompt, 'an open door');
    assert.deepEqual(job.before, { live: '', swipe: '' });
    assert.match(message.extra.extblocks, /<sable_state>[\s\S]*<novelka>/);
    assert.equal(getSettings().drawButton.last, 'novelka', 'the menu puts this block first next time');
    assert.equal((listeners[GENERATED] || []).length, 0, 'nothing keeps listening afterwards');
    assert.deepEqual(engine.blockTexts(job), [{ tag: 0, path: ['prompt'], label: 'scene', value: 'an open door' }]);
});

test('a block whose answer comes under another word than its name: asked by name, heard and put back by its tag', async () => {
    const earlier = answerOf('naicom_mini', { prompt: 'yesterday' }, '/user/images/Rin/old.png');
    const message = chatWith({ is_user: false, mes: 'She opened the door.', extra: { extblocks: earlier } });
    const answer = answerOf('naicom_mini', { prompt: 'an open door' });
    onCommand = background(answer, 20);
    const job = await engine.writeBlock({ name: 'naicom_mini2', tag: 'naicom_mini', background: true }, { waitMs: 400 });
    assert.deepEqual(commands, ['/extblocks-generate name="naicom_mini2"']);
    assert.equal(job.tags.length, 1);
    assert.equal(job.tags[0].prompt, 'an open door');
    assert.equal(job.before.live, earlier, 'what stood there before is remembered under the tag');
    await engine.dropBlock(job);
    assert.equal(message.extra.extblocks, earlier, '«Отмена» puts the earlier answer back');
    // Without the tag the button knows only the name and cannot tell that this answer is the block's own.
    chatWith({ is_user: false, mes: 'She opened the door.' });
    onCommand = background(answer, 20);
    assert.equal(await reason(engine.writeBlock({ name: 'naicom_mini2', background: true }, { waitMs: 80 })), 'slow');
});

test('a block that is not in the background and wrote nothing: the wait ends as soon as the command is over', async () => {
    chatWith({ is_user: false, mes: 'Rain.' });
    onCommand = async () => {};
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: false })), 'noblock');
    onCommand = async () => { throw new Error('parser'); };
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true })), 'noblock');
});

test('«Стоп», a block that never answers, an answer without a picture, a reply that is not the character\'s', async () => {
    chatWith({ is_user: false, mes: 'Rain.' });
    onCommand = async () => {};
    const stopper = new AbortController();
    const waiting = reason(engine.writeBlock({ name: 'novelka', background: true }, { signal: stopper.signal }));
    setTimeout(() => stopper.abort(), 20);
    assert.equal(await waiting, 'stopped');
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true }, { waitMs: 40 })), 'slow');
    onCommand = background('<novelka>\nonly words\n</novelka>');
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true })), 'notag');
    assert.equal(await reason(engine.writeBlock({ name: 'two words', background: true })), 'nocommand');
    chatWith({ is_user: true, mes: 'Me.' });
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true })), 'gone');
    assert.equal(commands.length, 0, 'nothing is asked for a message of the person');
    context.chat.length = 0;
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true })), 'gone');
});

test('the swipe changed while the block was being written: nothing is drawn into the other swipe', async () => {
    const message = chatWith({ is_user: false, mes: 'One.', swipe_id: 0, swipes: ['One.', 'Two.'] });
    onCommand = async () => { message.swipe_id = 1; await background(answerOf('novelka', { prompt: 'one' }), 10)(); };
    assert.equal(await reason(engine.writeBlock({ name: 'novelka', background: true })), 'gone');
});

test('«Отмена» before the draw puts the block back as it was: its earlier answer with its picture, or nothing', async () => {
    const earlier = answerOf('novelka', { prompt: 'yesterday' }, '/user/images/Rin/old.png');
    const message = chatWith({ is_user: false, mes: 'Rain.', swipe_id: 1, swipes: ['a', 'Rain.'], swipe_info: [{ extra: {} }, { extra: { extblocks: `<sable_state>\ncalm\n</sable_state>\n${earlier}` } }],
        extra: { extblocks: `<sable_state>\ncalm\n</sable_state>\n${earlier}` } });
    onCommand = background(answerOf('novelka', { prompt: 'today' }));
    const job = await engine.writeBlock({ name: 'novelka', background: true });
    assert.equal(job.before.live, earlier);
    assert.match(message.extra.extblocks, /today/);
    await engine.dropBlock(job);
    assert.equal(message.extra.extblocks, `<sable_state>\ncalm\n</sable_state>\n${earlier}`);
    assert.equal(message.swipe_info[1].extra.extblocks, `<sable_state>\ncalm\n</sable_state>\n${earlier}`);
    assert.deepEqual(emitted.at(-1), ['message_updated', 1], 'ExtBlocks is told the message changed, so it shows it again');

    const fresh = chatWith({ is_user: false, mes: 'Sun.' });
    onCommand = background(answerOf('novelka', { prompt: 'today' }));
    await engine.dropBlock(await engine.writeBlock({ name: 'novelka', background: true }));
    assert.equal(fresh.extra.extblocks, '');
});

test('changed words are written into the stored instruction before the draw; untouched words change nothing', async () => {
    const message = chatWith({ is_user: false, mes: 'Rain.', swipe_id: 1, swipes: ['a', 'Rain.'] });
    onCommand = background(answerOf('naicom_q', { base: '2girls, rain', characters: [{ name: 'Rin', prompt: 'girl, red hair' }] }));
    const job = await engine.writeBlock({ name: 'naicom_q', background: true });
    const texts = engine.blockTexts(job);
    assert.deepEqual(texts.map(t => t.label), ['scene', 'Rin']);
    const stored = message.extra.extblocks;
    context.shown = null;
    await engine.drawBlock(job, texts);
    assert.equal(message.extra.extblocks, stored);
    assert.equal(context.shown, null);
    texts[1].value = `girl, red hair, Rin's coat`;
    await engine.drawBlock(job, texts);
    for (const holder of [message.extra, message.swipe_info[1].extra]) {
        const [read] = await parseImageTags(holder.extblocks, { forceAll: true });
        assert.equal(read.instruction.characters[0].prompt, `girl, red hair, Rin's coat`);
        assert.equal(read.instruction.base, '2girls, rain');
        assert.match(holder.extblocks, /^<naicom_q>\n<img [\s\S]*\n<\/naicom_q>$/);
    }
    assert.equal(context.shown, 1, 'the message is shown again with the changed instruction');
});
