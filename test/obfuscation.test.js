import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {parseExtension} from '../src/index.js';
import {obfuscate} from '../tools/obfuscate.mjs';

const EXT_ROOT = join(import.meta.dirname, '..', 'extensions', 'extensions');

// Obfuscation comparison: pick 2 representative extensions — one parses by default in the sandbox, one needs unsandboxed:true.
const CASES = [
    {entry: 'gamejolt', options: {timeoutMs: 10000}},
    {entry: 'cursor', options: {timeoutMs: 10000, unsandboxed: true}}
];

for (const {entry, options} of CASES) {
    const file = join(EXT_ROOT, `${entry}.js`);

    test(`Obfuscation comparison: ${entry} (source vs obfuscated descriptor consistent)`, {skip: !existsSync(file) ? 'extension source not found (extensions/ not checked out)' : undefined}, async () => {
        const source = readFileSync(file, 'utf8');
        const obfuscated = obfuscate(source);

        // The obfuscated version must be valid JS (syntax check)
        assert.notEqual(obfuscated, source, 'obfuscated output must differ from source');

        const opts = {url: `https://extensions.turbowarp.org/${entry}.js`, ...options};

        const r1 = await parseExtension(source, opts);
        const r2 = await parseExtension(obfuscated, opts);

        assert.ok(r1.ok, `original parse failed: ${r1.errors[0]?.message}`);
        assert.ok(r2.ok, `obfuscated parse failed: ${r2.errors[0]?.message}`);

        // Deep-compare after excluding lockSha256 (source changed so the sha must change)
        const d1 = JSON.parse(JSON.stringify(r1.descriptor));
        const d2 = JSON.parse(JSON.stringify(r2.descriptor));
        delete d1.lockSha256;
        delete d2.lockSha256;

        const s1 = JSON.stringify(d1);
        const s2 = JSON.stringify(d2);
        assert.equal(s1, s2, 'descriptor differs before/after obfuscation');
    });
}
