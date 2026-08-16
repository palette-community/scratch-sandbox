/**
 * 简易 JS 混淆器（无第三方依赖）。
 *
 * 变换：
 *  1. 删除注释（行注释 // 与块注释 /* *\/，跟踪引号状态避免误删字符串内 //）
 *  2. 字符串字面量转义变体：单/双引号字符串内每个字符用 \xNN 或 \uNNNN 表示；
 *     引号互换（'↔"）；template literal 保持原样（${} 插值复杂，不处理）
 *  3. 标识符重命名：对文件内 var/let/const/function/class 声明的绑定名
 *     统一改为 _obf_N（同名绑定统一映射）；保留全局白名单与属性访问（.foo）不动
 *  4. 空白压缩：token 间最多一个空格；保留必要间距防止 token 粘连
 *
 * 不做：作用域精确分析（全文件同名统一改名）、template literal 转义、regex 字面量修改。
 * 目标：验证 parseExtension 不依赖源码格式/注释/字符串字面量写法/局部变量名。
 */

const GLOBAL_WHITELIST = new Set([
    // JS 内建
    'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
    'Array', 'Object', 'String', 'Number', 'Boolean', 'Function',
    'Math', 'JSON', 'Date', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError',
    'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'Reflect', 'Proxy',
    'Promise', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
    'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'escape', 'unescape',
    'ArrayBuffer', 'DataView', 'Uint8Array', 'Uint8ClampedArray', 'Int8Array',
    'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
    'BigInt', 'Intl', 'WeakRef', 'FinalizationRegistry',
    // 保留字
    'var', 'let', 'const', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default',
    'break', 'continue', 'new', 'delete', 'typeof', 'instanceof', 'void', 'this', 'throw', 'try', 'catch', 'finally',
    'class', 'extends', 'super', 'import', 'export', 'from', 'as', 'async', 'await', 'yield', 'of', 'in',
    'static', 'get', 'set', 'with', 'debugger', 'arguments',
    // 浏览器/Node 全局（沙箱或宿主提供）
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

        // 空白
        if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
            let j = i;
            while (j < len && /\s/.test(source[j])) j++;
            tokens.push({type: 'ws', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // 行注释
        if (c === '/' && source[i + 1] === '/') {
            let j = i + 2;
            while (j < len && source[j] !== '\n') j++;
            tokens.push({type: 'comment', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // 块注释
        if (c === '/' && source[i + 1] === '*') {
            let j = i + 2;
            while (j < len && !(source[j] === '*' && source[j + 1] === '/')) j++;
            j = Math.min(j + 2, len);
            tokens.push({type: 'comment', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // 字符串：单引号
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

        // 字符串：双引号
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

        // 模板字符串
        if (c === '`') {
            let j = i + 1;
            while (j < len) {
                if (source[j] === '\\') { j += 2; continue; }
                if (source[j] === '`') { j++; break; }
                if (source[j] === '$' && source[j + 1] === '{') {
                    // 跳过 ${...} 嵌套（简单大括号匹配）
                    let depth = 1;
                    j += 2;
                    while (j < len && depth > 0) {
                        if (source[j] === '{') depth++;
                        else if (source[j] === '}') depth--;
                        if (source[j] === '\\') { j += 2; continue; }
                        if (source[j] === '`') {
                            // 嵌套模板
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

        // 正则字面量（启发式：前面非标识符/数字/')' ']'，且 '/' 后非空格）
        if (c === '/' && i > 0) {
            // 检查前一个非空白 token 是否可能是表达式结尾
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
                // 尝试匹配正则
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
                // 吃 flags
                while (j < len && /[gimsuy]/.test(source[j])) j++;
                tokens.push({type: 'regex', value: source.slice(i, j)});
                i = j;
                continue;
            }
        }

        // 标识符
        if (isIdentStart(c)) {
            let j = i + 1;
            while (j < len && isIdentPart(source[j])) j++;
            tokens.push({type: 'ident', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // 数字
        if (isDigit(c) || (c === '.' && isDigit(source[i + 1]))) {
            let j = i + 1;
            while (j < len && /[0-9a-fA-FxXoObBeE._+\-]/.test(source[j])) {
                // 防止吃掉太多（如 1.toString）—— 简化：吃到非数字字符
                if (source[j] === '.' && source[j - 1] === '.') break;
                if (/[+\-]/.test(source[j]) && !/[eE]/.test(source[j - 1])) break;
                j++;
            }
            tokens.push({type: 'number', value: source.slice(i, j)});
            i = j;
            continue;
        }

        // 标点
        tokens.push({type: 'punct', value: c});
        i++;
    }

    return tokens;
}

// 收集需要重命名的声明名
function collectDeclarations(tokens) {
    const decls = new Set();
    const declKeywords = new Set(['var', 'let', 'const', 'function', 'class']);

    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (tok.type !== 'ident') continue;

        // var/let/const NAME
        if (declKeywords.has(tok.value)) {
            // 找下一个非空白 token
            let j = i + 1;
            while (j < tokens.length && tokens[j].type === 'ws') j++;
            if (j < tokens.length && tokens[j].type === 'ident' && !RESERVED.has(tokens[j].value)) {
                decls.add(tokens[j].value);
            }
            continue;
        }

        // function NAME(
        // 已被上面的 var/let/const/function 分支覆盖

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

    // 移除白名单
    for (const w of GLOBAL_WHITELIST) decls.delete(w);
    return decls;
}

// 构建重命名映射
function buildRenameMap(decls) {
    const map = new Map();
    let n = 0;
    for (const name of decls) {
        map.set(name, `_obf_${n++}`);
    }
    return map;
}

// 转义字符串字面量内容
function escapeStringContent(raw) {
    // raw 包含引号，如 'hello' 或 "world"
    const quote = raw[0];
    const content = raw.slice(1, -1);
    let out = '';
    for (let i = 0; i < content.length; i++) {
        const ch = content[i];
        const code = content.charCodeAt(i);
        if (ch === '\\') {
            // 保留转义序列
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
    // 互换引号
    const newQuote = quote === "'" ? '"' : "'";
    return newQuote + out + newQuote;
}

export function obfuscate(source) {
    const tokens = tokenize(source);
    const decls = collectDeclarations(tokens);
    const renameMap = buildRenameMap(decls);

    // 是否在前一个 token 后面做属性访问（.ident 不重命名）
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];

        if (tok.type === 'comment') continue; // 删除注释

        if (tok.type === 'ws') {
            // 压缩为单个空格（保留换行→空格）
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

    // 清理：多个连续空格压缩为一个
    result = result.replace(/ {2,}/g, ' ');
    // 清理：行首/行尾空格
    result = result.split('\n').map(l => l.trim()).filter(l => l.length > 0).join('\n');
    // 压缩空行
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
