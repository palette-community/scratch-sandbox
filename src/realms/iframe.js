/**
 * Browser iframe backend: uses `<iframe sandbox="allow-scripts allow-same-origin">` to create an
 * isolated realm.
 *
 * Design:
 * - An iframe provides an independent global scope (independent prototype chain and built-ins),
 *   isolated from the host page.
 * - allow-same-origin lets the host execute code synchronously via iframeWindow.eval() (matching
 *   node:vm's synchronous model).
 * - The Scratch API (extensions.register / vm / translate, etc.) is built inside the iframe through
 *   an injected script; objects never cross the boundary — the getInfo() return value is read
 *   directly on the host side.
 *
 * Security boundary (matches README §Security Statement):
 * - iframe sandbox="allow-scripts allow-same-origin": the iframe can access parent (a known boundary,
 *   same as README stating node:vm is not a security boundary).
 * - But the iframe's global object (globalThis.constructor chain) is the iframe's own, different
 *   from the host.
 * - console / setTimeout inside the iframe are browser-native (a known boundary).
 *
 * Compared to the node:vm backend: the API interface is exactly the same (runSource synchronous,
 * callGetInfo returns a value synchronously/Promise), so index.js needs no changes.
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
    protectScratchStub,
    sha256hex,
    SANDBOX_WEB_APIS,
    PREFIX
} from './base.js';
import Cast from '../vendor/cast.js';

/**
 * Build the complete Scratch API environment inside the iframe (as a JS string evaluated in the
 * iframe). These functions/constants are imported from base.js, serialized to a string on the host
 * side, and reconstructed inside the iframe.
 */
export const buildScratchApiScript = (options) => `
${SANDBOX_WEB_APIS}

// ---- Scratch API ----
const noop = () => undefined;
const runtimeCore = globalThis.__sbRuntimeCore;
const runtimeStub = Object.assign(runtimeCore, {
    on: noop, once: noop, emit: noop, addEventListener: noop, removeEventListener: noop
});

// requireScript: data: URI executes synchronously; absolute/relative URLs fetch asynchronously
const __sbFetchImpl = ${options.fetchImpl ? '__sbHostFetch' : 'null'};
const __sbCacheDir = ${options.cacheDir ? JSON.stringify(options.cacheDir) : 'null'};
const requireScript = (url) => {
    if (typeof url !== 'string' || url.length === 0) {
        throw new Error('Scratch.vm.requireScript requires a non-empty string URL');
    }
    if (url.startsWith('data:')) {
        const comma = url.indexOf(',');
        if (comma < 0) throw new Error('Invalid data: URI');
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
            throw new Error('Network disabled (no fetch provided, cannot load absolute URL: ' + url + ')');
        }
        return (async () => {
            const resp = await __sbFetchImpl(url);
            if (!resp || typeof resp.text !== 'function') {
                throw new Error('requireScript: fetch() returned value missing text() (' + url + ')');
            }
            const text = await resp.text();
            globalThis.__sbEval(text);
        })();
    }
    if (!__sbCacheDir) {
        throw new Error('Network disabled (relative path ' + url + ' requires cacheDir)');
    }
    throw new Error('Browser iframe backend does not support cacheDir relative-path loading (use a data: URI or absolute URL + fetch)');
};

const vmStub = {
    requireScript,
    text_upload: () => { throw new Error('Scratch.vm.text_upload is not supported'); },
    texture_upload: () => { throw new Error('Scratch.vm.texture_upload is not supported'); },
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
    // The warning text is identical to the node backend's (realms/node.js):
    // the same source must produce the same warnings in both backends.
    extensionsTarget[name] = function legacyStub () {
        globalThis.__sbOnWarn('Unrecognized extension API stubbed: Scratch.extensions.' + name + ' (call ignored, returns undefined)');
        return undefined;
    };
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
}, ${JSON.stringify(options.locale || 'en')});

const moduleObj = {exports: {}};

const protectScratchStub = ${protectScratchStub.toString()};
const warn = message => globalThis.__sbOnWarn(String(message));

const Scratch = protectScratchStub({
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
}, warn);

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
// "document" must go through __sbBindSelf: this whole script is evaluated in
// strict mode (SANDBOX_WEB_APIS starts with "use strict"), and window.document
// is a getter-only property — a plain assignment throws TypeError, which used
// to abort createIframeRealm() for every allowDocument/unsandboxed run.
// NOTE: no backticks in this comment — it lives inside a template literal,
// and a backtick here terminates the whole script string.
${options.allowDocument || options.unsandboxed ? "__sbBindSelf('document', globalThis.__sbDocument);" : ''}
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

    // Create the iframe. Guard for early execution: when this module runs
    // before <body> exists (script in <head>, or a bundler hoisting imports),
    // appendChild used to throw "Failed to execute 'appendChild' on 'Node'".
    // Fall back to documentElement so the realm still initializes.
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.style.display = 'none';
    const mountPoint = document.body || document.documentElement;
    if (!mountPoint) {
        throw new Error('scratch-sandbox: no document to mount the sandbox iframe into');
    }
    mountPoint.appendChild(iframe);

    const iframeWindow = iframe.contentWindow;

    // Timers (tracked on the host side so dispose can clean them up)
    const timerIds = new Set();
    const scheduleTimer = setFn => (fn, ms = 0, ...args) => {
        const id = setFn(() => {
            timerIds.delete(id);
            if (typeof fn === 'function') {
                try {
                    fn(...args);
                } catch (e) {
                    warn(`Sandbox timer callback error: ${e && e.message ? e.message : String(e)}`);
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

    // Inject host callbacks into the iframe globalThis
    Object.defineProperty(iframeWindow, '__sbOnRegister', {
        value: descriptor => {
            if (!isExtensionLike(descriptor)) {
                warn('Scratch.extensions.register received an object missing getInfo()/id; it will be ignored');
                return;
            }
            if (state.registered.length > 0) {
                warn('Scratch.extensions.register called multiple times; only the first registration takes effect');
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

    Object.defineProperty(iframeWindow, '__sbOnWarn', {
        value: message => onWarn(String(message)),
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

    // Inject the Scratch API environment script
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
            return iframeWindow.Scratch.translate.getResolvedMessages();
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
            // Same validation as the node backend (which routes through
            // onRegister): a malformed CJS export must be rejected, not
            // pushed, or firstRegistered() hands garbage to getInfo.
            if (!isExtensionLike(descriptor)) {
                warn('Scratch.extensions.register received an object missing getInfo()/id; it will be ignored');
                return;
            }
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
