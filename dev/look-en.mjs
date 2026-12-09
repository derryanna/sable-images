// Opens the look page in English at phone width, unfolds everything, and reports Russian text left on screen,
// sideways scroll and page errors. Screenshots go to dev/shots/. Usage: node dev/look-en.mjs <path to playwright> [lang]
// PORT=8799 picks another port when 8791 is taken by a look page that is already running.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(path.resolve(process.argv[2]));
const lang = process.argv[3] || 'en';
const PORT = process.env.PORT || '8791';
const server = spawn(process.execPath, ['dev/look-server.mjs'], { stdio: 'ignore', env: { ...process.env, PORT } });
await new Promise(r => setTimeout(r, 800));

const RU = /[А-Яа-яЁё]/;
const browser = await chromium.launch();
const out = [];
try {
    const variants = ['?api=openai', '?via=account&model=nai-diffusion-5-full', '?via=proxy', '?fresh=1'];
    for (const [i, query] of variants.entries()) {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
        await page.addInitScript((l) => localStorage.setItem('sable_images_lang', l), lang);
        await page.goto(`http://localhost:${PORT}/dev/look.html${query}`);
        await page.waitForSelector('#sable_images_panel');
        // Unfold the tavern drawer and every card.
        await page.evaluate(() => {
            document.querySelectorAll('#sable_images_panel .inline-drawer-content').forEach(e => { e.style.display = 'block'; });
            document.querySelectorAll('#sable_images_panel details').forEach(d => { d.open = true; });
        });
        await page.waitForTimeout(200);
        const scan = async (label) => {
            const found = await page.evaluate((src) => {
                const re = new RegExp(src);
                const hits = new Set();
                const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                    const el = n.parentElement;
                    if (!el || !el.closest('.sbi, [id^="sable_images"]')) continue;
                    if (re.test(n.nodeValue)) hits.add(n.nodeValue.trim().slice(0, 80));
                }
                for (const el of document.querySelectorAll('.sbi [title], .sbi [aria-label], .sbi [placeholder], [id^="sable_images"] [title], [id^="sable_images"] [aria-label], [id^="sable_images"] [placeholder]')) {
                    for (const a of ['title', 'aria-label', 'placeholder']) { const v = el.getAttribute(a); if (v && re.test(v)) hits.add(`@${a}: ${v.slice(0, 80)}`); }
                }
                return { hits: [...hits], sideways: document.documentElement.scrollWidth > window.innerWidth + 1 };
            }, RU.source);
            out.push({ view: `${query} ${label}`, ...found });
        };
        await scan('panel');
        await page.screenshot({ path: `dev/shots/${lang}-panel-${i}.png`, fullPage: true });
        if (i === 1) {
            for (const [name, text] of [['wardrobe', lang === 'en' ? 'Open the wardrobe' : 'Открыть гардероб'], ['portraits', lang === 'en' ? 'Open the portraits' : 'Открыть портреты']]) {
                await page.getByRole('button', { name: text, exact: true }).first().click();
                await page.waitForTimeout(300);
                await scan(name);
                await page.screenshot({ path: `dev/shots/${lang}-${name}.png` });
                await page.getByRole('button', { name: lang === 'en' ? 'Close' : 'Закрыть', exact: true }).first().click();
                await page.waitForTimeout(150);
            }
            const choose = page.getByRole('button', { name: lang === 'en' ? 'Choose' : 'Выбрать', exact: true });
            const count = await choose.count();
            for (let k = 0; k < count; k++) {
                await choose.nth(k).click();
                await page.waitForTimeout(300);
                await scan(`picker ${k}`);
                await page.screenshot({ path: `dev/shots/${lang}-picker-${k}.png` });
                const more = page.locator('.sbi-winhead').getByRole('button', { name: lang === 'en' ? 'More' : 'Ещё', exact: true });
                if (await more.count()) { await more.first().click(); await page.waitForTimeout(150); await scan(`picker ${k} menu`); await page.keyboard.press('Escape'); await page.mouse.click(5, 5); }
                const close = page.getByRole('button', { name: lang === 'en' ? 'Close' : 'Закрыть', exact: true });
                if (await close.count()) await close.first().click();
                await page.waitForTimeout(150);
            }
        }
        out.push({ view: `${query} errors`, hits: errors, sideways: false });
        await page.close();
    }
} finally {
    await browser.close();
    server.kill();
}
for (const o of out) if (o.hits.length || o.sideways) console.log(`${o.view}${o.sideways ? '  SIDEWAYS SCROLL' : ''}\n   ${o.hits.join('\n   ')}`);
console.log(`views checked: ${out.length}`);
