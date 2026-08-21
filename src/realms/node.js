/**
 * node:vm 后端：隔离 context 执行（原 sandbox.js 逻辑）。
 *
 * 在 Node 环境使用 node:vm 创建独立 realm，注入 Scratch API shim。
 */

import vm from 'node:vm';
import {existsSync, readFileSync} from 'node:fs';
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
                    warn(`沙箱定时器回调出错: ${e && e.message ? e.message : String(e)}`);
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
            throw new Error('Scratch.vm.requireScript 要求非空字符串 URL');
        }
        if (url.startsWith('data:')) {
            const code = decodeDataUri(url);
            runRequiredScript(code, url);
            warn(`requireScript: 已执行 data: URI（sha256 ${sha256hexSync(code)}）`);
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
                throw new Error(`网络已禁用（未提供 fetch，无法加载绝对 URL: ${url}）`);
            }
            return (async () => {
                const response = await fetchImpl(url);
                if (!response || typeof response.text !== 'function') {
                    throw new Error(`requireScript: fetch() 返回值缺少 text()（${url}）`);
                }
                const text = await response.text();
                runRequiredScript(text, url);
                warn(`requireScript: 已加载 ${url}（sha256 ${sha256hexSync(text)}）`);
            })();
        }

        if (!cacheDir) {
            throw new Error(`网络已禁用（相对路径 ${url} 需要 cacheDir）`);
        }
        const base = path.resolve(cacheDir);
        let filePath = path.resolve(base, url);
        if (!(filePath === base || filePath.startsWith(`${base}${path.sep}`))) {
            throw new Error(`requireScript: 路径越界（不允许访问 cacheDir 之外: ${url}）`);
        }
        if (!existsSync(filePath) && path.extname(filePath) === '') {
            const alt = `${filePath}.js`;
            if (existsSync(alt)) {
                filePath = alt;
            }
        }
        if (!existsSync(filePath)) {
            throw new Error(`requireScript: 缓存中找不到 ${url}（cacheDir: ${cacheDir}）`);
        }
        const code = readFileSync(filePath, 'utf8');
        runRequiredScript(code, filePath);
        warn(`requireScript: 已加载 ${path.relative(base, filePath)}（sha256 ${sha256hexSync(code)}）`);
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
            throw new Error('Scratch.vm.text_upload 在沙箱中不支持（沙箱不支持）');
        },
        texture_upload: () => {
            throw new Error('Scratch.vm.texture_upload 在沙箱中不支持（沙箱不支持）');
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
            warn(`无法识别的扩展 API 被 stub：Scratch.extensions.${name}（调用被忽略，返回 undefined）`);
            return undefined;
        };
    }
    extensionsTarget.unsandboxed = !!unsandboxed;
    const onRegister = descriptor => {
        if (!isExtensionLike(descriptor)) {
            warn('Scratch.extensions.register 收到的对象缺少 getInfo()/id，将被忽略');
            return;
        }
        if (state.registered.length > 0) {
            warn('Scratch.extensions.register 被多次调用，仅首个注册生效');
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
            warnOnce(`无法识别的扩展 API：Scratch.extensions.${prop}（返回 undefined）`);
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
    const Scratch = Object.freeze({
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
    });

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
            const infoTimeout = Math.max(remaining(), 100);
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
                    // 忽略
                }
            }
            timerIds.clear();
        }
    };
};

// Node 环境下同步 SHA-256（requireScript 日志用）
import {createHash as _createHash} from 'node:crypto';
const sha256hexSync = text => _createHash('sha256').update(text, 'utf8').digest('hex');
