/**
 * 浏览器 iframe 后端：使用 `<iframe sandbox="allow-scripts allow-same-origin">` 创建隔离 realm。
 *
 * 设计：
 * - iframe 提供独立的 global scope（独立的原型链、内建对象），与主页面隔离
 * - allow-same-origin 使宿主可直接通过 iframeWindow.eval() 同步执行代码（对齐 node:vm 的同步模型）
 * - Scratch API（extensions.register / vm / translate 等）在 iframe 内构建，
 *   通过注入的脚本设置；对象不跨边界——getInfo() 的返回值直接在宿主侧读取
 *
 * 安全边界（对齐 README §安全声明）：
 * - iframe sandbox="allow-scripts allow-same-origin"：iframe 可访问 parent（已知边界，
 *   同 README 声明 node:vm 非安全边界）
 * - 但 iframe 的全局对象（globalThis.constructor 链）是 iframe 自己的，与宿主不同
 * - iframe 内的 console / setTimeout 为浏览器原生（已知边界）
 *
 * 对比 node:vm 后端：API 接口完全一致（runSource 同步、callGetInfo 同步返回值/Promise），
 * index.js 无需修改。
 */

import {
    ArgumentType,
    BlockType,
    BlockShape,
    TargetType,
    makeTranslate,
    makeConsole,
    makeDocument,
    isExtensionLike,
    decodeDataUri,
    sha256hex,
    SANDBOX_WEB_APIS,
    PREFIX
} from './base.js';
import Cast from '../vendor/cast.js';

/**
 * 在 iframe 内构建完整的 Scratch API 环境（作为一段 JS 字符串在 iframe 内 eval）。
 * 这些函数/常量从 base.js 导入后在宿主侧序列化为字符串，在 iframe 内重建。
 */
const buildScratchApiScript = (options) => `
${SANDBOX_WEB_APIS}

// ---- Scratch API ----
const noop = () => undefined;
const runtimeCore = globalThis.__sbRuntimeCore;
const runtimeStub = Object.assign(runtimeCore, {
    on: noop, once: noop, emit: noop, addEventListener: noop, removeEventListener: noop
});

// requireScript：data: URI 同步执行；绝对/相对 URL 异步 fetch
const __sbFetchImpl = ${options.fetchImpl ? '__sbHostFetch' : 'null'};
const __sbCacheDir = ${options.cacheDir ? JSON.stringify(options.cacheDir) : 'null'};
const requireScript = (url) => {
    if (typeof url !== 'string' || url.length === 0) {
        throw new Error('Scratch.vm.requireScript 要求非空字符串 URL');
    }
    if (url.startsWith('data:')) {
        const comma = url.indexOf(',');
        if (comma < 0) throw new Error('无效的 data: URI');
        const meta = url.slice(5, comma);
        const body = url.slice(comma + 1);
        let code;
        if (meta.includes(';base64')) {
            code = atob(body);
        } else {
            code = decodeURIComponent(body);
        }
        globalThis.__sbEval(code);
        return Promise.resolve();
    }
    let isAbsolute = false;
    try {
        const parsed = new URL(url);
        isAbsolute = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (e) {}
    if (isAbsolute) {
        if (!__sbFetchImpl) {
            throw new Error('网络已禁用（未提供 fetch，无法加载绝对 URL: ' + url + '）');
        }
        return (async () => {
            const resp = await __sbFetchImpl(url);
            if (!resp || typeof resp.text !== 'function') {
                throw new Error('requireScript: fetch() 返回值缺少 text()（' + url + '）');
            }
            const text = await resp.text();
            globalThis.__sbEval(text);
        })();
    }
    if (!__sbCacheDir) {
        throw new Error('网络已禁用（相对路径 ' + url + ' 需要 cacheDir）');
    }
    throw new Error('浏览器 iframe 后端不支持 cacheDir 相对路径加载（请使用 data: URI 或绝对 URL + fetch）');
};

const vmStub = {
    requireScript,
    text_upload: () => { throw new Error('Scratch.vm.text_upload 不支持'); },
    texture_upload: () => { throw new Error('Scratch.vm.texture_upload 不支持'); },
    runtime: runtimeStub,
    renderer: globalThis.__sbRenderer,
    extensionManager: globalThis.__sbExtensionManager,
    exports: globalThis.__sbVmExports,
    on: noop, once: noop, emit: noop,
    addListener: noop, removeListener: noop, prependListener: noop, off: noop,
    setInterpolation: noop
};

const EXTENSIONS_STUBS = ['importKey', 'exportKey', 'registerKey', 'translate'];
const extensionsTarget = {};
for (const name of EXTENSIONS_STUBS) {
    extensionsTarget[name] = function () {};
}
extensionsTarget.unsandboxed = ${JSON.stringify(!!options.unsandboxed)};
const __sbOnRegister = (descriptor) => {
    globalThis.__sbOnRegister(descriptor);
};
extensionsTarget.register = __sbOnRegister;
Object.freeze(extensionsTarget);
const extensions = new Proxy(extensionsTarget, {
    get (target, prop, receiver) {
        if (typeof prop === 'symbol') return undefined;
        if (Object.prototype.hasOwnProperty.call(target, prop)) {
            return Reflect.get(target, prop, receiver);
        }
        return undefined;
    },
    set (target, prop, value) {
        globalThis.__sbOnLegacyProp(String(prop));
        if (Object.prototype.hasOwnProperty.call(target, prop)) return false;
        return true;
    },
    has (target, prop) {
        return Object.prototype.hasOwnProperty.call(target, prop);
    }
});

const translate = (${makeTranslate.toString()})(dict => {
    globalThis.__sbOnTranslations(dict);
}, ${JSON.stringify(locale || 'en')});

const moduleObj = {exports: {}};

const Scratch = Object.freeze({
    ArgumentType: ${JSON.stringify(ArgumentType)},
    BlockType: ${JSON.stringify(BlockType)},
    BlockShape: ${JSON.stringify(BlockShape)},
    TargetType: ${JSON.stringify(TargetType)},
    Cast: Object.freeze(${JSON.stringify(Object.assign({}, Cast))}),
    extensions: extensions,
    vm: vmStub,
    renderer: globalThis.__sbRenderer,
    canRecordAudio: () => Promise.resolve(false),
    translate: translate
});

globalThis.Scratch = Scratch;
globalThis.console = globalThis.__sbConsole;
globalThis.module = moduleObj;
globalThis.exports = moduleObj.exports;
globalThis.__sandboxExtension = null;
const __sbBindSelf = (key, value) => {
    if (key in globalThis) {
        try {
            globalThis[key] = value;
            return;
        } catch (e) {}
        try {
            Object.defineProperty(globalThis, key, { value: value, configurable: true, writable: true });
            return;
        } catch (e) {}
        return;
    }
    Object.defineProperty(globalThis, key, { value: value, configurable: true, writable: true });
};
__sbBindSelf('global', globalThis);
__sbBindSelf('self', globalThis);
__sbBindSelf('window', globalThis);
globalThis.__sandboxExtension = null;
${options.allowDocument || options.unsandboxed ? 'globalThis.document = globalThis.__sbDocument;' : ''}
`;

export const createIframeRealm = options => {
    const {
        cacheDir,
        fetchImpl,
        allowDocument,
        unsandboxed,
        onWarn,
        deadline,
        locale
    } = options;

    const remaining = () => Math.max(1, deadline - Date.now());

    const state = {
        registered: [],
        registrationDone: false,
        registrationWaiters: [],
        legacyProps: [],
        translations: {}
    };

    const warn = message => onWarn(String(message));

    // 创建 iframe
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);

    const iframeWindow = iframe.contentWindow;

    // 计时器（宿主侧跟踪以便 dispose 清理）
    const timerIds = new Set();
    const scheduleTimer = setFn => (fn, ms = 0, ...args) => {
        const id = setFn(() => {
            timerIds.delete(id);
            if (typeof fn === 'function') {
                try {
                    fn(...args);
                } catch (e) {
                    warn(`沙箱定时器回调出错: ${e && e.message ? e.message : String(e)}`);
                }
            }
        }, Math.max(0, Number(ms) || 0));
        timerIds.add(id);
        return id;
    };
    iframeWindow.setTimeout = scheduleTimer(globalThis.setTimeout);
    iframeWindow.clearTimeout = id => {
        timerIds.delete(id);
        globalThis.clearTimeout(id);
    };
    iframeWindow.setInterval = scheduleTimer(globalThis.setInterval);
    iframeWindow.clearInterval = id => {
        timerIds.delete(id);
        globalThis.clearInterval(id);
    };

    // 注入宿主回调到 iframe globalThis
    Object.defineProperty(iframeWindow, '__sbOnRegister', {
        value: descriptor => {
            if (!isExtensionLike(descriptor)) {
                warn('Scratch.extensions.register 收到的对象缺少 getInfo()/id，将被忽略');
                return;
            }
            if (state.registered.length > 0) {
                warn('Scratch.extensions.register 被多次调用，仅首个注册生效');
                return;
            }
            state.registered.push(descriptor);
            iframeWindow.__sandboxExtension = descriptor;
            state.registrationDone = true;
            for (const waiter of state.registrationWaiters) {
                waiter();
            }
            state.registrationWaiters = [];
        },
        writable: false, configurable: false
    });

    Object.defineProperty(iframeWindow, '__sbOnLegacyProp', {
        value: name => {
            state.legacyProps.push(name);
        },
        writable: false, configurable: false
    });

    Object.defineProperty(iframeWindow, '__sbOnTranslations', {
        value: dict => {
            state.translations = dict;
        },
        writable: false, configurable: false
    });

    Object.defineProperty(iframeWindow, '__sbEval', {
        value: code => {
            iframeWindow.eval(code);
        },
        writable: false, configurable: false
    });

    Object.defineProperty(iframeWindow, '__sbConsole', {
        value: makeConsole(globalThis.console),
        writable: false, configurable: false
    });

    if (fetchImpl) {
        Object.defineProperty(iframeWindow, '__sbHostFetch', {
            value: fetchImpl,
            writable: false, configurable: false
        });
    }

    if (allowDocument || unsandboxed) {
        Object.defineProperty(iframeWindow, '__sbDocument', {
            value: makeDocument(),
            writable: false, configurable: false
        });
    }

    // 注入 Scratch API 环境脚本
    const apiScript = buildScratchApiScript({cacheDir, fetchImpl, allowDocument, unsandboxed});
    iframeWindow.eval(apiScript);

    return {
        runSource (source, url) {
            iframeWindow.eval(source);
        },
        waitForRegistration () {
            if (state.registrationDone) {
                return Promise.resolve();
            }
            return new Promise(resolve => {
                state.registrationWaiters.push(resolve);
            });
        },
        callGetInfo (descriptor) {
            iframeWindow.__sandboxExtension = descriptor;
            return iframeWindow.eval(
                '(function () {\n' +
                '  const ext = __sandboxExtension;\n' +
                '  return Reflect.apply(ext.getInfo, ext, []);\n' +
                '})()'
            );
        },
        firstRegistered () {
            return state.registered.length > 0 ? state.registered[0] : undefined;
        },
        registeredCount () {
            return state.registered.length;
        },
        legacyPropertyNames () {
            return state.legacyProps.slice();
        },
        translations () {
            return JSON.parse(JSON.stringify(state.translations));
        },
        translatedMessages () {
            return translate.getResolvedMessages();
        },
        cjsExports () {
            const moduleObj = iframeWindow.module;
            if (!moduleObj || typeof moduleObj !== 'object') {
                return null;
            }
            let candidate = null;
            if (moduleObj.exports !== iframeWindow.exports) {
                candidate = moduleObj.exports;
            } else if (iframeWindow.exports !== null && typeof iframeWindow.exports === 'object') {
                if (Object.keys(iframeWindow.exports).length > 0) {
                    candidate = iframeWindow.exports;
                }
            }
            return candidate;
        },
        registerFallback (descriptor) {
            iframeWindow.__sandboxExtension = descriptor;
            state.registered.push(descriptor);
            state.registrationDone = true;
        },
        dispose () {
            for (const id of timerIds) {
                try {
                    globalThis.clearTimeout(id);
                    globalThis.clearInterval(id);
                } catch (e) {}
            }
            timerIds.clear();
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        }
    };
};
