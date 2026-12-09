// Look-only page: serves the extension next to a fake tavern (dev/look.html). Nothing here ships.
// npm run look  →  http://localhost:8791/dev/look.html

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT || 8791);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

// 64×64 grey PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsIvt2xDmNYJvYbACS/W8FgEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQGBywKpDwF4FxYNTQAAAABJRU5ErkJggg==';
const last = {};
// /mock/mode?fail=429&slow=1500 makes the pretend service fail with that status or answer late; fail=0&slow=0 puts it back.
// noplugin=1 takes the pretend nai-vibe plugin away. token=1: NovelAI turns the tavern's token down, token=2: the tavern has none.
// house=1 puts the built-in vibe's file on the pretend server.
const mode = { fail: 0, slow: 0, noplugin: 0, token: 0, house: 0 };
const HOUSE_VIBE = 'aur10';
let saved = 0;
const uploaded = { vibes: [], refs: [] };
const json = (res, data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    // A pretend nai-vibe plugin, so the vibes and references windows have something to show.
    if (mode.noplugin && url.pathname.startsWith('/api/plugins/nai-vibe/')) return json(res, { error: 'no plugin' }, 404);
    // The tavern's own NovelAI status call, as SillyTavern answers it.
    if (url.pathname === '/api/novelai/status') { if (mode.token === 2) { res.writeHead(400); return res.end(); } return json(res, mode.token === 1 ? { error: true } : { tier: 3, trainingStepsLeft: { fixedTrainingStepsLeft: 9000, purchasedTrainingSteps: 150 } }); }
    // Uploads to the pretend plugin: a file whose name has «bad» in it is refused.
    if (req.method === 'POST' && (url.pathname === '/api/plugins/nai-vibe/vibes' || url.pathname === '/api/plugins/nai-vibe/refs')) {
        let raw = ''; for await (const chunk of req) raw += chunk;
        const name = String(JSON.parse(raw).name || '');
        if (name.includes('bad')) { res.writeHead(400); return res.end('not a file this plugin takes'); }
        uploaded[url.pathname.endsWith('vibes') ? 'vibes' : 'refs'].push(name);
        return json(res, { name });
    }
    if (url.pathname === '/api/plugins/nai-vibe/vibes') return json(res, [{ name: 'soft-light.naiv4vibe', strength: 0.6, models: ['v4-5full'] }, { name: 'ink.naiv4vibe', strength: 0.4, models: ['v4-5full'] }, ...(mode.house ? [{ name: HOUSE_VIBE, strength: 0.6, models: ['v4-5full'] }] : []), ...uploaded.vibes.map(name => ({ name, strength: 0.6, models: [] }))]);
    if (url.pathname === '/api/plugins/nai-vibe/refs') return json(res, [{ name: 'hero.png' }, ...uploaded.refs.map(name => ({ name }))]);
    // A pretend picture service and a pretend tavern upload, for ?e2e=1: one picture drawn end to end.
    if (url.pathname === '/mock/last') return json(res, last);
    if (url.pathname === '/mock/mode') { for (const k of ['fail', 'slow', 'noplugin', 'token', 'house']) if (url.searchParams.has(k)) mode[k] = Number(url.searchParams.get(k)) || 0; return json(res, mode); }
    // A pretend NovelAI: the plugin's generate call and the tavern's own. The body is kept for /mock/last, the answer is bare base64.
    if (req.method === 'POST' && (url.pathname === '/api/plugins/nai-vibe/generate' || url.pathname === '/api/novelai/generate-image')) {
        let raw = ''; for await (const chunk of req) raw += chunk;
        last.nai = { path: url.pathname, body: JSON.parse(raw) };
        last.draws = (last.draws || 0) + 1;
        if (mode.slow) await new Promise(r => setTimeout(r, mode.slow));
        if (mode.fail) { res.writeHead(mode.fail); return res.end('the pretend NovelAI says no'); }
        res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(PNG);
    }
    if (req.method === 'POST' && (url.pathname.startsWith('/mock/') || url.pathname === '/api/images/upload')) {
        let raw = ''; for await (const chunk of req) raw += chunk;
        let body = {}; try { body = JSON.parse(raw); } catch { /* form data */ }
        if (url.pathname === '/api/images/upload') { last.upload = { format: body.format, folder: body.ch_name, bytes: String(body.image || '').length }; return json(res, { path: `/mock/saved-${++saved}.png` }); }
        const content = body.messages?.[0]?.content || [];
        last.request = { path: url.pathname, model: body.model, text: content.find(c => c.type === 'text')?.text, images: content.filter(c => c.type === 'image_url').length };
        last.draws = (last.draws || 0) + 1;
        if (mode.slow) await new Promise(r => setTimeout(r, mode.slow));
        if (mode.fail) return json(res, { error: { message: 'the pretend service says no' } }, mode.fail);
        return json(res, { choices: [{ message: { images: [{ image_url: { url: `data:image/png;base64,${PNG}` } }] } }] });
    }
    // A saved picture, also under the path the tavern itself gives a chat's pictures.
    if (/^\/(mock|user\/images\/[^/]+)\/saved(-\d+)?\.png$/.test(url.pathname)) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.from(PNG, 'base64')); }
    if (url.pathname.startsWith('/api/')) return json(res, { error: 'look-only page' }, 404);
    const file = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) { res.writeHead(403); return res.end(); }
    try {
        const data = await readFile(file);
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
    } catch { res.writeHead(404); res.end('not found'); }
}).listen(PORT, 'localhost', () => console.log(`look page: http://localhost:${PORT}/dev/look.html`));
