/**
 * Batch-parse all extensions under extensions/extensions (entry list from extensions.json, which is JSONC with comments).
 * Usage: node tools/parse-all.mjs
 */
import {readFileSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseExtension} from '../src/index.js';

// Resolve from this file, not an absolute path: the tool must work on any
// machine / CI checkout.
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXT_ROOT = join(ROOT, 'extensions/extensions');

// Simple JSONC stripping: remove // and /* */ comments (track quote state to avoid stripping '//' inside strings)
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

const results = [];
for (const entry of entries) {
    const file = join(EXT_ROOT, `${entry}.js`);
    if (!existsSync(file)) {
        results.push({entry, status: 'no-file', detail: file});
        continue;
    }
    const source = readFileSync(file, 'utf8');
    const t0 = Date.now();
    let result = await parseExtension(source, {url: `https://extensions.turbowarp.org/${entry}.js`, timeoutMs: 10000});
    const attempt = result.warnings.filter(w => w.includes('Unrecognized extension API')).length;
    if (!result.ok && /document is not defined|document is undefined/.test(result.errors.map(e => e.message).join(';'))) {
        result = await parseExtension(source, {url: `https://extensions.turbowarp.org/${entry}.js`, timeoutMs: 10000, allowDocument: true});
    }
    const ms = Date.now() - t0;
    results.push({
        entry,
        status: result.ok ? 'ok' : 'FAIL',
        ms,
        blocks: result.ok ? result.descriptor.blocks.length : -1,
        langs: result.ok ? Object.keys(result.descriptor.translations).length : -1,
        firstError: result.errors[0] ? `${result.errors[0].phase}: ${result.errors[0].message.slice(0, 160)}` : null,
        warnCount: result.warnings.length,
        retriedWithDocument: attempt > 0
    });
}

const fails = results.filter(r => r.status === 'FAIL');
const oks = results.filter(r => r.status === 'ok');
const nofile = results.filter(r => r.status === 'no-file');
console.log(`\n==== Summary: ${results.length} entries | ok ${oks.length} | FAIL ${fails.length} | no file ${nofile.length} ====`);
for (const r of [...oks, ...fails, ...nofile]) {
    console.log(`${r.status.padEnd(4)} ${r.entry.padEnd(28)} blocks=${String(r.blocks).padStart(4)} langs=${r.langs} warn=${r.warnCount} ${r.ms}ms${r.firstError ? ' | ' + r.firstError : ''}${r.retriedWithDocument ? ' [retried+document]' : ''}`);
}
console.log(`\nTotal time ${(oks.reduce((a, r) => a + r.ms, 0) / 1000).toFixed(1)}s (excluding failures)`);