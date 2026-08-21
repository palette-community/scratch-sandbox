/**
 * Simple JS obfuscator (no third-party dependencies).
 *
 * Transformations:
 *  1. Remove comments (line comments // and block comments /* *\/, tracking quote state to avoid stripping // inside strings)
 *  2. String literal escape variants: every character inside single/double-quoted strings is expressed as \xNN or \uNNNN;
 *     swap the quote ('↔"); template literals are left intact (${} interpolation is complex, not handled)
 *  3. Identifier renaming: binding names declared with var/let/const/function/class in the file
 *     are uniformly renamed to _obf_N (same-name bindings mapped consistently); the global whitelist and property access (.foo) are untouched
 *  4. Whitespace compression: at most one space between tokens; keep the necessary spacing to prevent token coalescing
 *
 * Not done: precise scope analysis (same-name rename across the whole file), template literal escaping, regex literal modification.
 * Goal: verify parseExtension does not depend on source formatting/comments/string-literal style/local variable names.
 */

const GLOBAL_WHITELIST = new Set([
    // JS built-ins
    'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
    'Array', 'Object', 'String', 'Number', 'Boolean', 'Function',
    'Math', 'JSON', 'Date', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError',
    'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'Reflect', 'Proxy',
    'Promise', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
    'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'escape', 'unescape',
    'ArrayBuffer', 'DataView', 'Uint8Array', 'Uint8ClampedArray', 'Int8Array',
    'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
    'BigInt', 'Intl', 'WeakRef', 'FinalizationRegistry',
    // Reserved words
    'var', 'let', 'const', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'new', 'delete', 'typeof', 'instanceof', 'void', 'this', 'throw', 'try', 'catch', 'finally',
    'class', 'extends', 'super', 'import', 'export', 'from', 'as', 'async', 'await', 'yield', 'of', 'in',
    'static', 'get', 'set', 'with', 'debugger', 'arguments',
    // Browser/Node globals (provided by the sandbox or host)
    'Scratch', 'module', 'exports', 'require', 'globalThis', 'window', 'self', 'document', 'navigator', 'location',
    'console', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
    'queueMicrotask', 'structuredClone', 'fetch', 'XMLHttpRequest', 'URL', 'URLSearchParams',
    'TextEncoder', 'TextDecoder', 'btoa', 'atob', 'MutationObserver', 'Image', 'Headers', 'DOMParser',
    'localStorage', 'SpeechRecognition', 'webkitSpeechRecognition', 'process', 'Buffer',
    'AudioContext', 'webkitAudioContext', 'OfflineAudioContext', 'WebSocket', 'Worker', 'Blob',
    'Request', 'Response', 'FormData', 'FileReader', 'File', 'ChangeEvent',
    'performance', 'crypto', 'CSS', 'HTMLElement', 'HTMLCanvasElement', 'CanvasRenderingContext2D',
    'WebGLRenderingContext', 'WebGL2RenderingContext', 'OffscreenCanvas', 'ImageData',
    'Event', 'EventTarget', 'CustomEvent', 'MessageEvent', 'ErrorEvent', 'PromiseRejectionEvent',
    'Math', 'Number', 'String', 'Array', 'Object'
]);

const RESERVED = new Set([
    'var', 'let', 'const', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'new', 'delete', 'typeof', 'instanceof', 'void', 'this', 'throw', 'try', 'catch', 'finally',
    'class', 'extends', 'super', 'import', 'export', 'from', 'as', 'async', 'await', 'yield', 'of', 'in',
    'static', 'get', 'set', 'with', 'debugger', 'arguments', 'true', 'false', 'null', 'undefined'
]);

function tokenize(source) {
    const tokens = [];
    let i = 0;
    const len = source.length;
    const isIdentStart = c => /[A-Za-z_$]/.test(c);
    const isIdentPart = c => /[A-Za-z0-9_$]/.test(c);
    const isDigit = c => /[0-9]/.test(c);

    while (i < len) {
        const c = source[i];

        // whitespace
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
            let j = i;
            while (j < len && /\s/.test(source[j])) j++;
            tokens.push({type: 'ws', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // line comment
        if (c === '/' && source[i + 1] === '/') {
            let j = i + 2;
            while (j < len && source[j] !== '\n') j++;
            tokens.push({type: 'comment', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // block comment
        if (c === '/' && source[i + 1] === '*') {
            let j = i + 2;
            while (j < len && !(source[j] === '*' && source[j + 1] === '/')) j++;
            j = Math.min(j + 2, len);
            tokens.push({type: 'comment', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // string: single quote
        if (c === "'") {
            let j = i + 1;
            while (j < len) {
                if (source[j] === '\\') { j += 2; continue; }
                if (source[j] === "'") { j++; break; }
                j++;
            }
            tokens.push({type: 'string', value: source.slice(i, j), quote: "'"});
            i = j;
            continue;
        }

        // string: double quote
        if (c === '"') {
            let j = i + 1;
            while (j < len) {
                if (source[j] === '\\') { j += 2; continue; }
                if (source[j] === '"') { j++; break; }
                j++;
            }
            tokens.push({type: 'string', value: source.slice(i, j), quote: '"'});
            i = j;
            continue;
        }

        // template string
        if (c === '`') {
            let j = i + 1;
            while (j < len) {
                if (source[j] === '\\') { j += 2; continue; }
                if (source[j] === '`') { j++; break; }
                if (source[j] === '$' && source[j + 1] === '{') {
                    // skip ${...} nesting (simple brace matching)
                    let depth = 1;
                    j += 2;
                    while (j < len && depth > 0) {
                        if (source[j] === '{') depth++;
                        else if (source[j] === '}') depth--;
                        if (source[j] === '\\') { j += 2; continue; }
                        if (source[j] === '`') {
                            // nested template
                            let k = j + 1;
                            while (k < len) {
                                if (source[k] === '\\') { k += 2; continue; }
                                if (source[k] === '`') { k++; break; }
                                k++;
                            }
                            j = k;
                            continue;
                        }
                        j++;
                    }
                    continue;
                }
                j++;
            }
            tokens.push({type: 'template', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // regex literal (heuristic: preceded by neither identifier/digit/')' ']', and '/' not followed by whitespace)
        if (c === '/' && i > 0) {
            // check whether the previous non-whitespace token could end an expression
            let prev = tokens.length - 1;
            while (prev >= 0 && tokens[prev].type === 'ws') prev--;
            const prevTok = prev >= 0 ? tokens[prev] : null;
            const prevEndsExpr = prevTok && (
                prevTok.type === 'ident' || prevTok.type === 'number' ||
                (prevTok.type === 'punct' && [')', ']', '}', '"', "'", '`'].includes(prevTok.value)) ||
                (prevTok.type === 'string') || (prevTok.type === 'template')
            );
            const nextCh = source[i + 1];
            if (!prevEndsExpr && nextCh && nextCh !== ' ' && nextCh !== '\n' && nextCh !== '*' && nextCh !== '/') {
                // try to match a regex
                let j = i + 1;
                let inClass = false;
                while (j < len) {
                    if (source[j] === '\\') { j += 2; continue; }
                    if (source[j] === '[') inClass = true;
                    else if (source[j] === ']') inClass = false;
                    else if (source[j] === '/' && !inClass) { j++; break; }
                    if (source[j] === '\n') break;
                    j++;
                }
                // consume flags
                while (j < len && /[gimsuy]/.test(source[j])) j++;
                tokens.push({type: 'regex', value: source.slice(i, j)});
                i = j;
                continue;
            }
        }

        // identifier
        if (isIdentStart(c)) {
            let j = i + 1;
            while (j < len && isIdentPart(source[j])) j++;
            tokens.push({type: 'ident', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // number
        if (isDigit(c) || (c === '.' && isDigit(source[i + 1]))) {
            let j = i + 1;
            while (j < len && /[0-9a-fA-FxXoObBeE._+\-]/.test(source[j])) {
                // avoid eating too much (e.g. 1.toString) — simplify: stop at the first non-numeric char
                if (source[j] === '.' && source[j - 1] === '.') break;
                if (/[+\-]/.test(source[j]) && !/[eE]/.test(source[j - 1])) break;
                j++;
            }
            tokens.push({type: 'number', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // punctuation
        tokens.push({type: 'punct', value: c});
        i++;
    }

    return tokens;
}

// Collect declaration names that need renaming
function collectDeclarations(tokens) {
    const decls = new Set();
    const declKeywords = new Set(['var', 'let', 'const', 'function', 'class']);

    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (tok.type !== 'ident') continue;

        // var/let/const NAME
        if (declKeywords.has(tok.value)) {
            // find the next non-ws token
            let j = i + 1;
            while (j < tokens.length && tokens[j].type === 'ws') j++;
            if (j < tokens.length && tokens[j].type === 'ident' && !RESERVED.has(tokens[j].value)) {
                decls.add(tokens[j].value);
            }
            continue;
        }

        // function NAME(
        // already covered by the var/let/const/function branch above

        // catch (NAME)
        if (tok.value === 'catch') {
            let j = i + 1;
            while (j < tokens.length && tokens[j].type === 'ws') j++;
            if (j < tokens.length && tokens[j].type === 'punct' && tokens[j].value === '(') {
                j++;
                while (j < tokens.length && tokens[j].type === 'ws') j++;
                if (j < tokens.length && tokens[j].type === 'ident' && !RESERVED.has(tokens[j].value)) {
                    decls.add(tokens[j].value);
                }
            }
        }
    }

    // drop whitelisted names
    for (const w of GLOBAL_WHITELIST) decls.delete(w);
    return decls;
}

// Build the rename map
function buildRenameMap(decls) {
    const map = new Map();
    let n = 0;
    for (const name of decls) {
        map.set(name, `_obf_${n++}`);
    }
    return map;
}

// Escape string literal content
function escapeStringContent(raw) {
    // raw includes the quotes, e.g. 'hello' or "world"
    const quote = raw[0];
    const content = raw.slice(1, -1);
    let out = '';
    for (let i = 0; i < content.length; i++) {
        const ch = content[i];
        const code = content.charCodeAt(i);
        if (ch === '\\') {
            // keep escape sequences
            out += ch + (content[i + 1] || '');
            i++;
            continue;
        }
        if (code < 0x100) {
            out += '\\x' + code.toString(16).padStart(2, '0');
        } else {
            out += '\\u' + code.toString(16).padStart(4, '0');
        }
    }
    // swap the quote
    const newQuote = quote === "'" ? '"' : "'";
    return newQuote + out + newQuote;
}

export function obfuscate(source) {
    const tokens = tokenize(source);
    const decls = collectDeclarations(tokens);
    const renameMap = buildRenameMap(decls);

    // whether the previous token is a property access (.ident is not renamed)
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];

        if (tok.type === 'comment') continue; // remove comments

        if (tok.type === 'ws') {
            // compress to a single space (newlines preserved as a space)
            out.push(' ');
            continue;
        }

        if (tok.type === 'string') {
            out.push(escapeStringContent(tok.value));
            continue;
        }

        if (tok.type === 'template' || tok.type === 'regex') {
            out.push(tok.value);
            continue;
        }

        if (tok.type === 'ident') {
            let prev = i - 1;
            while (prev >= 0 && tokens[prev].type === 'ws') prev--;
            const prevTok = prev >= 0 ? tokens[prev] : null;
            const isPropertyAccess = prevTok && prevTok.type === 'punct' && prevTok.value === '.';

            let next = i + 1;
            while (next < tokens.length && tokens[next].type === 'ws') next++;
            const isObjectKey = prevTok && prevTok.type === 'punct' &&
                (prevTok.value === '{' || prevTok.value === ',') &&
                next < tokens.length && tokens[next].type === 'punct' && tokens[next].value === ':';

            if (isPropertyAccess || isObjectKey) {
                out.push(tok.value);
            } else if (renameMap.has(tok.value)) {
                out.push(renameMap.get(tok.value));
            } else {
                out.push(tok.value);
            }
            continue;
        }

        // number, punct
        out.push(tok.value);
    }

    let result = out.join('');

    // cleanup: collapse runs of consecutive spaces into one
    result = result.replace(/ {2,}/g, ' ');
    // cleanup: trim leading/trailing space per line
    result = result.split('\n').map(l => l.trim()).filter(l => l.length > 0).join('\n');
    // collapse empty lines
    result = result.replace(/\n{2,}/g, '\n');

    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const fs = await import('node:fs');
    const input = process.argv[2];
    const output = process.argv[3] || '-';
    if (!input) {
        console.error('Usage: node tools/obfuscate.mjs <input.js> [output.js]');
        process.exit(1);
    }
    const source = fs.readFileSync(input, 'utf8');
    const obf = obfuscate(source);
    if (output === '-') {
        process.stdout.write(obf);
    } else {
        fs.writeFileSync(output, obf, 'utf8');
    }
}
