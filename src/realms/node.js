/**
 * node:vm backend: isolated context execution (former sandbox.js logic).
 *
 * Uses node:vm in a Node environment to create an isolated realm and inject the Scratch API shim.
 */

import vm from 'node:vm';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';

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
    SANDBOX_WEB_APIS
} from './base.js';
import Cast from '../vendor/cast.js';

export const createNodeRealm = options => {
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
        warnOnce: new Set(),
        translations: {}
    };

    const warn = message => onWarn(String(message));
    const warnOnce = message => {
        if (!state.warnOnce.has(message)) {
            state.warnOnce.add(message);
            warn(message);
        }
    };

    const context = vm.createContext(Object.create(null));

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
    const sandboxSetTimeout = scheduleTimer(globalThis.setTimeout);
    const sandboxClearTimeout = id => {
        timerIds.delete(id);
        globalThis.clearTimeout(id);
    };
    const sandboxSetInterval = scheduleTimer(globalThis.setInterval);
    const sandboxClearInterval = id => {
        timerIds.delete(id);
        globalThis.clearInterval(id);
    };

    const runRequiredScript = (code, label) => {
        vm.runInContext(code, context, {
            filename: label,
            timeout: remaining(),
            displayErrors: true
        });
    };

    const requireScript = url => {
        if (typeof url !== 'string' || url.length === 0) {
            throw new Error('Scratch.vm.requireScript requires a non-empty string URL');
        }
        if (url.startsWith('data:')) {
            const code = decodeDataUri(url);
            runRequiredScript(code, url);
            warn(`requireScript: executed data: URI (sha256 ${sha256hexSync(code)})`);
            return Promise.resolve();
        }

        let isAbsolute;
        try {
            const parsed = new URL(url);
            isAbsolute = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch (e) {
            isAbsolute = false;
        }

        if (isAbsolute) {
            if (!fetchImpl) {
                throw new Error(`Network disabled (no fetch provided, cannot load absolute URL: ${url})`);
            }
            return (async () => {
                const response = await fetchImpl(url);
                if (!response || typeof response.text !== 'function') {
                    throw new Error(`requireScript: fetch() returned value missing text() (${url})`);
                }
                const text = await response.text();
                runRequiredScript(text, url);
                warn(`requireScript: loaded ${url} (sha256 ${sha256hexSync(text)})`);
            })();
        }

        if (!cacheDir) {
            throw new Error(`Network disabled (relative path ${url} requires cacheDir)`);
        }
        // Resolve symlinks before the containment check: a lexical
        // prefix check alone lets a symlink INSIDE cacheDir point at an
        // arbitrary host path, which readFileSync would then follow.
        let base;
        try {
            base = realpathSync(path.resolve(cacheDir));
        } catch (e) {
            throw new Error(`requireScript: cacheDir does not exist: ${cacheDir}`);
        }
        let filePath = path.resolve(base, url);
        if (!(filePath === base || filePath.startsWith(`${base}${path.sep}`))) {
            throw new Error(`requireScript: path escapes sandbox (not allowed to access outside cacheDir: ${url})`);
        }
        if (!existsSync(filePath) && path.extname(filePath) === '') {
            const alt = `${filePath}.js`;
            if (existsSync(alt)) {
                filePath = alt;
            }
        }
        // A resolved file may still be a symlink pointing outside base.
        if (existsSync(filePath)) {
            let real;
            try {
                real = realpathSync(filePath);
            } catch (e) {
                throw new Error(`requireScript: cannot resolve ${filePath}: ${e.message}`);
            }
            if (!(real === base || real.startsWith(`${base}${path.sep}`))) {
                throw new Error(`requireScript: path escapes sandbox (symlink target outside cacheDir: ${url})`);
            }
        }
        if (!existsSync(filePath)) {
            throw new Error(`requireScript: not found in cache ${url} (cacheDir: ${cacheDir})`);
        }
        const code = readFileSync(filePath, 'utf8');
        runRequiredScript(code, filePath);
        warn(`requireScript: loaded ${path.relative(base, filePath)} (sha256 ${sha256hexSync(code)})`);
        return Promise.resolve();
    };

    vm.runInContext(SANDBOX_WEB_APIS, context, {
        filename: 'scratch-sandbox-web-apis.js',
        timeout: remaining(),
        displayErrors: true
    });

    const noop = () => undefined;
    const runtimeCore = context.__sbRuntimeCore;
    const runtimeStub = Object.assign(runtimeCore, {
        on: noop,
        once: noop,
        emit: noop,
        addEventListener: noop,
        removeEventListener: noop
    });
    const vmStub = {
        requireScript,
        text_upload: () => {
            throw new Error('Scratch.vm.text_upload is not supported in the sandbox');
        },
        texture_upload: () => {
            throw new Error('Scratch.vm.texture_upload is not supported in the sandbox');
        },
        runtime: runtimeStub,
        renderer: context.__sbRenderer,
        extensionManager: context.__sbExtensionManager,
        exports: context.__sbVmExports,
        on: noop,
        once: noop,
        emit: noop,
        addListener: noop,
        removeListener: noop,
        prependListener: noop,
        off: noop,
        setInterpolation: noop
    };

    const EXTENSIONS_STUBS = ['importKey', 'exportKey', 'registerKey', 'translate'];
    const extensionsTarget = {};
    for (const name of EXTENSIONS_STUBS) {
        extensionsTarget[name] = function legacyStub () {
            warn(`Unrecognized extension API stubbed: Scratch.extensions.${name} (call ignored, returns undefined)`);
            return undefined;
        };
    }
    extensionsTarget.unsandboxed = !!unsandboxed;
    const onRegister = descriptor => {
        if (!isExtensionLike(descriptor)) {
            warn('Scratch.extensions.register received an object missing getInfo()/id; it will be ignored');
            return;
        }
        if (state.registered.length > 0) {
            warn('Scratch.extensions.register called multiple times; only the first registration takes effect');
            return;
        }
        state.registered.push(descriptor);
        context.__sandboxExtension = descriptor;
        state.registrationDone = true;
        for (const waiter of state.registrationWaiters) {
            waiter();
        }
        state.registrationWaiters = [];
    };
    extensionsTarget.register = onRegister;
    Object.freeze(extensionsTarget);
    const extensions = new Proxy(extensionsTarget, {
        get (target, prop, receiver) {
            if (typeof prop === 'symbol') {
                return undefined;
            }
            if (Object.prototype.hasOwnProperty.call(target, prop)) {
                return Reflect.get(target, prop, receiver);
            }
            warnOnce(`Unrecognized extension API: Scratch.extensions.${prop} (returns undefined)`);
            return undefined;
        },
        set (target, prop, value) {
            state.legacyProps.push(String(prop));
            if (Object.prototype.hasOwnProperty.call(target, prop)) {
                return false;
            }
            return true;
        },
        has (target, prop) {
            return Object.prototype.hasOwnProperty.call(target, prop);
        }
    });

    const translate = makeTranslate(dict => {
        state.translations = dict;
    }, locale);
    vmStub.extensionManager.vm = vmStub;
    const scratchTarget = {
        ArgumentType,
        BlockType,
        BlockShape,
        TargetType,
        Cast,
        extensions,
        vm: vmStub,
        renderer: context.__sbRenderer,
        canRecordAudio: () => Promise.resolve(false),
        translate
    };
    const Scratch = protectScratchStub(scratchTarget, warn);

    context.Scratch = Scratch;
    context.console = makeConsole(globalThis.console);
    context.module = {exports: {}};
    context.exports = context.module.exports;
    context.setTimeout = sandboxSetTimeout;
    context.clearTimeout = sandboxClearTimeout;
    context.setInterval = sandboxSetInterval;
    context.clearInterval = sandboxClearInterval;
    context.global = context;
    context.self = context;
    context.window = context;
    context.__sandboxExtension = null;
    if (allowDocument || unsandboxed) {
        context.document = makeDocument();
    }

    const runInContext = (code, filename) =>
        vm.runInContext(code, context, {
            filename,
            timeout: remaining(),
            displayErrors: true
        });

    return {
        runSource (source, url) {
            runInContext(source, url || 'scratch-sandbox-extension.js');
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
            context.__sandboxExtension = descriptor;
            // Honor the deadline as-is: Math.max(remaining(), 100) used to
            // hand getInfo a fresh 100ms even after the total budget was
            // exhausted, letting a slow extension overrun timeoutMs.
            // The floor is 1ms because vm rejects timeout: 0 with a
            // RangeError (an expired budget must fail fast, not crash).
            const infoTimeout = Math.max(1, remaining());
            return vm.runInContext(
                '(function () {\n' +
                '  const ext = __sandboxExtension;\n' +
                '  return Reflect.apply(ext.getInfo, ext, []);\n' +
                '})()',
                context,
                {
                    filename: 'scratch-sandbox-getInfo.js',
                    timeout: infoTimeout,
                    displayErrors: true
                }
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
            const moduleObj = context.module;
            if (!moduleObj || typeof moduleObj !== 'object') {
                return null;
            }
            let candidate = null;
            if (moduleObj.exports !== context.exports) {
                candidate = moduleObj.exports;
            } else if (context.exports !== null && typeof context.exports === 'object') {
                if (Object.keys(context.exports).length > 0) {
                    candidate = context.exports;
                }
            }
            return candidate;
        },
        registerFallback (descriptor) {
            onRegister(descriptor);
        },
        dispose () {
            for (const id of timerIds) {
                try {
                    globalThis.clearTimeout(id);
                    globalThis.clearInterval(id);
                } catch (e) {
                    // ignore
                }
            }
            timerIds.clear();
        }
    };
};

// Synchronous SHA-256 in a Node environment (for requireScript logging)
import {createHash as _createHash} from 'node:crypto';
const sha256hexSync = text => _createHash('sha256').update(text, 'utf8').digest('hex');
