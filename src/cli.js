#!/usr/bin/env node
/**
 * scratch-sandbox CLI
 *
 * 用法：
 *   scratch-sandbox <js文件|url> [-o out.json] [--cache-dir dir]
 *
 * stdout/文件输出为 §4 快照 schema（无 ok/errors 字段）；失败时向 stderr 打印
 * 错误并以非零码退出。输出字节级稳定（固定 key 顺序、2 空格缩进）。
 */

import {readFile, writeFile} from 'node:fs/promises';
import process from 'node:process';

import {parseExtension, serializeSnapshot} from './index.js';

const USAGE = `用法: scratch-sandbox <js文件|url> [-o out.json] [--cache-dir dir]

参数:
  <js文件|url>   扩展 JS 源码文件路径，或 http(s) URL（URL 需要网络）
  -o, --out      写入快照 JSON 的文件（默认输出到 stdout）
  -h, --help     显示本帮助
`;

const INPUT_NETWORK_TIMEOUT_MS = 15000;

const parseArgs = argv => {
    let source = null;
    let outFile = null;
    let cacheDir = null;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '-h' || arg === '--help') {
            process.stdout.write(USAGE);
            process.exit(0);
        } else if (arg === '-o' || arg === '--out') {
            outFile = argv[++i];
            if (!outFile) {
                process.stderr.write(`${USAGE}\n[scratch-sandbox] 缺少 -o 的文件名\n`);
                process.exit(2);
            }
        } else if (arg === '--cache-dir') {
            cacheDir = argv[++i];
            if (!cacheDir) {
                process.stderr.write(`${USAGE}\n[scratch-sandbox] 缺少 --cache-dir 的目录\n`);
                process.exit(2);
            }
        } else if (arg.startsWith('-')) {
            process.stderr.write(`${USAGE}\n[scratch-sandbox] 未知参数: ${arg}\n`);
            process.exit(2);
        } else if (source === null) {
            source = arg;
        } else {
            process.stderr.write(`${USAGE}\n[scratch-sandbox] 多余的参数: ${arg}\n`);
            process.exit(2);
        }
    }
    if (source === null) {
        process.stderr.write(USAGE);
        process.exit(2);
    }
    return {source, outFile, cacheDir};
};

const run = async () => {
    const {source, outFile, cacheDir} = parseArgs(process.argv.slice(2));

    let code;
    let url = null;
    if (/^https?:\/\//i.test(source)) {
        url = source;
        const response = await fetch(url, {signal: AbortSignal.timeout(INPUT_NETWORK_TIMEOUT_MS)});
        if (!response.ok) {
            throw new Error(`输入 URL 请求失败: HTTP ${response.status}（${url}）`);
        }
        code = await response.text();
    } else {
        code = await readFile(source, 'utf8');
    }

    const result = await parseExtension(code, {url, cacheDir});

    for (const warning of result.warnings) {
        process.stderr.write(`[scratch-sandbox] warning: ${warning}\n`);
    }

    if (!result.ok) {
        for (const e of result.errors) {
            process.stderr.write(`[scratch-sandbox] error (${e.phase}): ${e.message}\n`);
        }
        process.exitCode = 1;
        return;
    }

    const json = serializeSnapshot(result);
    if (outFile) {
        await writeFile(outFile, json, 'utf8');
    } else {
        process.stdout.write(json);
    }
};

run().catch(error => {
    process.stderr.write(`[scratch-sandbox] error: ${error && error.message ? error.message : String(error)}\n`);
    process.exitCode = 1;
});