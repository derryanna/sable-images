// Every line the code hands to tr(…), in the order it appears. `node dev/tr-keys.mjs` prints the ones without English.
import fs from 'node:fs';
import { CODE_FILES } from './ru-strings.mjs';

const BS = '\\';

export function trKeys(src) {
    const keys = [];
    const re = /\btr\(\s*(['"`])/g;
    let m;
    while ((m = re.exec(src))) {
        const q = m[1];
        let j = m.index + m[0].length, raw = '';
        while (j < src.length && src[j] !== q) { if (src[j] === BS) { raw += src.slice(j, j + 2); j += 2; continue; } raw += src[j]; j++; }
        // The literal as the engine reads it: escapes resolved, no ${} inside by construction.
        keys.push(Function(`return ${q}${raw}${q};`)());
    }
    return keys;
}

export function allKeys() {
    const seen = new Map();
    for (const f of CODE_FILES()) {
        if (f.endsWith('core/i18n.js') || f.endsWith('core/en.js')) continue;
        for (const k of trKeys(fs.readFileSync(f, 'utf8'))) if (!seen.has(k)) seen.set(k, f);
    }
    return seen;
}

if (process.argv[1] && process.argv[1].endsWith('tr-keys.mjs')) {
    const { EN } = await import('../src/core/en.js');
    let missing = 0;
    for (const [k, f] of allKeys()) if (!Object.hasOwn(EN, k)) { missing++; console.log(`${f}\t${JSON.stringify(k)}`); }
    console.error(`${allKeys().size} lines, ${missing} without English`);
}
