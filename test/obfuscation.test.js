import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {parseExtension} from '../src/index.js';
import {obfuscate} from '../tools/obfuscate.mjs';

const EXT_ROOT = join(import.meta.dirname, '..', 'extensions', 'extensions');

// 混淆对比：选 2 个代表性扩展——一个沙箱默认可解析、一个需 unsandboxed:true。
const CASES = [
    {entry: 'gamejolt', options: {timeoutMs: 10000}},
    {entry: 'cursor', options: {timeoutMs: 10000, unsandboxed: true}}
];

for (const {entry, options} of CASES) {
    const file = join(EXT_ROOT, `${entry}.js`);

    test(`混淆对比: ${entry}（源码 vs 混淆版 descriptor 一致）`, {skip: !existsSync(file) ? '扩展源码不存在（extensions/ 未检出）' : undefined}, async () => {
        const source = readFileSync(file, 'utf8');
        const obfuscated = obfuscate(source);

        // 混淆版必须是合法 JS（语法检查）
        assert.notEqual(obfuscated, source, '混淆输出不应与源码相同');

        const opts = {url: `https://extensions.turbowarp.org/${entry}.js`, ...options};

        const r1 = await parseExtension(source, opts);
        const r2 = await parseExtension(obfuscated, opts);

        assert.ok(r1.ok, `原始解析失败: ${r1.errors[0]?.message}`);
        assert.ok(r2.ok, `混淆版解析失败: ${r2.errors[0]?.message}`);

        // 排除 lockSha256（源码变了所以 sha 必变）后深比较
        const d1 = JSON.parse(JSON.stringify(r1.descriptor));
        const d2 = JSON.parse(JSON.stringify(r2.descriptor));
        delete d1.lockSha256;
        delete d2.lockSha256;

        const s1 = JSON.stringify(d1);
        const s2 = JSON.stringify(d2);
        assert.equal(s1, s2, '混淆前后 descriptor 不一致');
    });
}
