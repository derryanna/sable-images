// Lists every string literal with Russian letters in the extension's code: file, line, text.
// Used by hand (`node dev/ru-strings.mjs`) and by the test that keeps the English dictionary complete.
import fs from 'node:fs';

export const CODE_FILES = () => {
    const files = ['index.js', 'nai-library.js', 'nai-comics.js'];
    for (const d of ['src/core', 'src/engine', 'src/st', 'src/ui']) for (const f of fs.readdirSync(d)) if (f.endsWith('.js')) files.push(`${d}/${f}`);
    return files;
};

const RU = /[А-Яа-яЁё]/;
const BS = '\\';

/** Walk the source once, skipping comments, and return the string literals that hold Russian letters. */
export function literals(src) {
    const out = [];
    let i = 0, line = 1;
    const n = src.length;
    const prevWord = (at) => { const m = /([A-Za-z_$][\w$]*)$/.exec(src.slice(Math.max(0, at - 30), at)); return m ? m[1] : ''; };
    function readQuoted(start) {
        const q = src[start]; let j = start + 1;
        while (j < n && src[j] !== q) { if (src[j] === BS) j++; if (src[j] === '\n') break; j++; }
        return j + 1;
    }
    function readTemplate(start) {
        let j = start + 1;
        while (j < n) {
            const c = src[j];
            if (c === BS) { j += 2; continue; }
            if (c === '`') return j + 1;
            if (c === '$' && src[j + 1] === '{') {
                let depth = 1; j += 2;
                while (j < n && depth) {
                    const d = src[j];
                    if (d === '`') { j = readTemplate(j); continue; }
                    if (d === '\'' || d === '"') { j = readQuoted(j); continue; }
                    if (d === '{') depth++; else if (d === '}') depth--;
                    j++;
                }
                continue;
            }
            j++;
        }
        return j;
    }
    while (i < n) {
        const c = src[i];
        if (c === '\n') { line++; i++; continue; }
        if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; line += src.slice(i, end).split('\n').length - 1; i = end; continue; }
        if (c === '\'' || c === '"' || c === '`') {
            const end = c === '`' ? readTemplate(i) : readQuoted(i);
            const raw = src.slice(i, end);
            out.push({ line, quote: c, raw, start: i, end, tagged: prevWord(i) });
            line += raw.split('\n').length - 1;
            i = end; continue;
        }
        // A regex literal: skipped when the slash follows an operator, so its quotes are not read as strings.
        if (c === '/' && /[=(,:!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 20), i))) {
            let j = i + 1, inClass = false;
            while (j < n && src[j] !== '\n') {
                if (src[j] === BS) { j += 2; continue; }
                if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false; else if (src[j] === '/' && !inClass) break;
                j++;
            }
            i = j + 1; continue;
        }
        i++;
    }
    return out.filter(l => RU.test(l.raw));
}

if (process.argv[1] && process.argv[1].endsWith('ru-strings.mjs')) {
    let total = 0;
    for (const f of CODE_FILES()) {
        for (const l of literals(fs.readFileSync(f, 'utf8'))) { total++; console.log(`${f}:${l.line}\t${l.tagged === 't' ? 'T ' : '  '}${l.raw.replace(/\n/g, ' ⏎ ')}`); }
    }
    console.error(`${total} strings`);
}
