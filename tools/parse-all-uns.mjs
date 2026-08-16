import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {parseExtension} from '/home/neuronpulse/palette-community/scratch-sandbox/src/index.js';

const ROOT = '/home/neuronpulse/palette-community/scratch-sandbox';
const EXT_ROOT = join(ROOT, 'extensions/extensions');

const stripComments = raw => {
    let out = '';
    let inString = false;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        const next = raw[i + 1];
        if (inString) {
            out += c;
            if (c === '\\') { out += raw[i + 1]; i++; }
            else if (c === '"') inString = false;
            continue;
        }
        if (c === '"') { inString = true; out += c; continue; }
        if (c === '/' && next === '/') { while (i < raw.length && raw[i] !== '\n') i++; continue; }
        if (c === '/' && next === '*') { i += 2; while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i++; i++; continue; }
        out += c;
    }
    return out;
};

const jsonc = stripComments(readFileSync(join(EXT_ROOT, 'extensions.json'), 'utf8'));
const entries = JSON.parse(jsonc);

let okN = 0, failN = 0;
const fails = [];
for (const entry of entries) {
    const file = join(EXT_ROOT, `${entry}.js`);
    if (!existsSync(file)) { failN++; fails.push({entry, msg: 'no file'}); continue; }
    const source = readFileSync(file, 'utf8');
    const result = await parseExtension(source, {
        url: `https://extensions.turbowarp.org/${entry}.js`,
        timeoutMs: 10000,
        unsandboxed: true,
        allowDocument: true
    });
    if (result.ok) okN++;
    else {
        failN++;
        const e = result.errors[0];
        fails.push({entry, msg: e ? `${e.phase}: ${e.message.slice(0, 120)}` : '?'});
    }
}
console.log(`==== unsandboxed+document: ok ${okN} | FAIL ${failN}`);
for (const f of fails) console.log('FAIL ' + f.entry.padEnd(38), f.msg);
