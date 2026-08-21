#!/usr/bin/env node
/**
 * scratch-sandbox CLI
 *
 * Usage:
 *   scratch-sandbox <js file|url> [-o out.json] [--cache-dir dir]
 *
 * stdout/file output is the §4 snapshot schema (no ok/errors fields); on failure it prints the error
 * to stderr and exits with a non-zero code. Output is byte-stable (fixed key order, 2-space indent).
 */

import {readFile, writeFile} from 'node:fs/promises';
import process from 'node:process';

import {parseExtension, serializeSnapshot} from './index.js';

const USAGE = `Usage: scratch-sandbox <js file|url> [-o out.json] [--cache-dir dir]

Arguments:
  <js file|url>   Path to an extension JS source file, or an http(s) URL (URL needs network)
  -o, --out       File to write the snapshot JSON to (default: stdout)
  -h, --help      Show this help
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
                process.stderr.write(`${USAGE}\n[scratch-sandbox] missing filename for -o\n`);
                process.exit(2);
            }
        } else if (arg === '--cache-dir') {
            cacheDir = argv[++i];
            if (!cacheDir) {
                process.stderr.write(`${USAGE}\n[scratch-sandbox] missing directory for --cache-dir\n`);
                process.exit(2);
            }
        } else if (arg.startsWith('-')) {
            process.stderr.write(`${USAGE}\n[scratch-sandbox] unknown argument: ${arg}\n`);
            process.exit(2);
        } else if (source === null) {
            source = arg;
        } else {
            process.stderr.write(`${USAGE}\n[scratch-sandbox] extra argument: ${arg}\n`);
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
            throw new Error(`Input URL request failed: HTTP ${response.status} (${url})`);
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