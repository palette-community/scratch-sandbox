/**
 * 批量解析 extensions/extensions 下所有扩展（入口列表来自 extensions.json，JSONC 带注释）。
 * 用法: node /tmp/opencode/parse-all.mjs
 */
import {readFileSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseExtension} from '/home/neuronpulse/palette-community/scratch-sandbox/src/index.js';

const ROOT = '/home/neuronpulse/palette-community/scratch-sandbox';
const EXT_ROOT = join(ROOT, 'extensions/extensions');

// 简易 JSONC 清理：移除 // 与 /* */ 注释（跟踪引号状态，避免误删字符串内 '//'）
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
    const attempt = result.warnings.filter(w => w.includes('无法识别的扩展 API')).length;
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
console.log(`\n==== 汇总: ${results.length} 项 | ok ${oks.length} | FAIL ${fails.length} | 无文件 ${nofile.length} ====`);
for (const r of [...oks, ...fails, ...nofile]) {
    console.log(`${r.status.padEnd(4)} ${r.entry.padEnd(28)} blocks=${String(r.blocks).padStart(4)} langs=${r.langs} warn=${r.warnCount} ${r.ms}ms${r.firstError ? ' | ' + r.firstError : ''}${r.retriedWithDocument ? ' [retried+document]' : ''}`);
}
console.log(`\n总耗时 ${(oks.reduce((a, r) => a + r.ms, 0) / 1000).toFixed(1)}s（不含失败项）`);