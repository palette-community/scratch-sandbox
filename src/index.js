/**
 * scratch-sandbox 公共 API（ESM，Node >= 18）。
 *
 * 从扩展 JS 源码提取积木元数据（blockInfo 快照），供 git-palette 渲染 .sb 文本。
 * 详见 README.md 与 scratch-sandbox-requirements.md。
 */

import {createHash} from 'node:crypto';

import {createSandbox} from './sandbox.js';
import {normalizeExtensionInfo} from './normalize.js';

const DEFAULT_TIMEOUT_MS = 5000;
const FORMAT_VERSION = 1;

const SNAPSHOT_KEYS = [
    'formatVersion',
    'lockSha256',
    'extensionId',
    'sourceUrl',
    'info',
    'menus',
    'translations',
    'blocks'
];

const mkError = (phase, error) => {
    const message = error && error.message ? String(error.message) : String(error);
    const stack = error && typeof error.stack === 'string' ? error.stack : undefined;
    return {phase, message, stack};
};

/**
 * 沙箱异步错误安全网：扩展常以 async IIFE / Promise 链启动（如 async 顶层 await 加载
 * 依赖），其 rejection 会绕过 vm 同步执行窗口，成为宿主进程的 unhandledRejection /
 * uncaughtException。解析窗口内挂载全局监听，仅吞掉与本沙箱执行栈相关的错误
 * （转成 warning），与沙箱无关的错误按原样重新抛出。
 */
const guardState = {
    depth: 0,
    filenames: new Set(),
    onEvent: null
};

const stackMentionsSandbox = (error, filenames) => {
    const stack = error && typeof error.stack === 'string' ? error.stack : String(error);
    for (const name of filenames) {
        if (name && stack.includes(name)) {
            return true;
        }
    }
    return false;
};

const attachAsyncGuard = (filenames, onEvent) => {
    guardState.filenames = filenames;
    guardState.onEvent = onEvent;
    guardState.depth += 1;
    if (guardState.depth === 1) {
        process.on('unhandledRejection', guardStateEvents.unhandledRejection);
        process.on('uncaughtException', guardStateEvents.uncaughtException);
    }
};

const detachAsyncGuard = () => {
    guardState.depth -= 1;
    if (guardState.depth <= 0) {
        guardState.depth = 0;
        process.removeListener('unhandledRejection', guardStateEvents.unhandledRejection);
        process.removeListener('uncaughtException', guardStateEvents.uncaughtException);
        guardState.filenames = new Set();
        guardState.onEvent = null;
    }
};

const guardStateEvents = {
    unhandledRejection (reason) {
        if (stackMentionsSandbox(reason, guardState.filenames)) {
            if (guardState.onEvent) {
                guardState.onEvent(reason);
            }
            return;
        }
        // 与沙箱无关：恢复默认行为（Node 默认以 throw 模式崩溃）
        setImmediate(() => {
            throw (reason instanceof Error ? reason : new Error(String(reason)));
        });
    },
    uncaughtException (error) {
        if (stackMentionsSandbox(error, guardState.filenames)) {
            if (guardState.onEvent) {
                guardState.onEvent(error);
            }
            return;
        }
        setImmediate(() => {
            throw error;
        });
    }
};

/**
 * 等待 promise，带超时。resolve 为 {timedOut, value?, error?}。
 */
const withDeadline = (promise, ms) => new Promise(resolve => {
    const timer = setTimeout(() => resolve({timedOut: true}), Math.max(1, ms));
    Promise.resolve(promise).then(
        value => {
            clearTimeout(timer);
            resolve({timedOut: false, value});
        },
        error => {
            clearTimeout(timer);
            resolve({timedOut: false, error});
        }
    );
});

/**
 * 解析扩展 JS 源码。
 * @param {string} source 扩展 JS 源码字符串
 * @param {object} [options]
 *   url: string|null 源码 URL（用于 requireScript 解析与快照记录）
 *   cacheDir: string|null requireScript 相对路径的解析根
 *   fetch: function|null 自定义 fetch；未提供且无缓存命中时 requireScript 报"网络已禁用"
 *   timeoutMs: number 总超时（默认 5000），从执行源码到 getInfo 完成
 *   allowDocument: boolean 是否注入最小 document stub（默认 false）
 *   unsandboxed: boolean 是否模拟 TW 的 unsandboxed 标志：Scratch.extensions.unsandboxed=true
 *      （默认 false）。仅影响该标志与后续按需 realm stub，不引入任何宿主 API。
 *   scratchVmVersion: string 预留（v1 恒为 'turbowarp'）
 * @returns {Promise<object>} ParseResult：{ok, extensionId, sha256, info,
 *   descriptor（§4 快照对象）, blockInfo（快照 blocks）, errors, warnings}
 */
export async function parseExtension (source, options = {}) {
    const timeoutMs = typeof options.timeoutMs === 'number' ? Math.max(1, options.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const url = options.url ?? null;
    const cacheDir = options.cacheDir ?? null;
    const fetchImpl = options.fetch ?? null;
    const allowDocument = options.allowDocument ?? false;
    const unsandboxed = options.unsandboxed ?? false;
    const scratchVmVersion = options.scratchVmVersion ?? 'turbowarp';

    if (typeof source !== 'string') {
        throw new TypeError('parseExtension: source 必须是字符串');
    }

    const sha256 = createHash('sha256').update(source, 'utf8').digest('hex');
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());

    const warnings = [];
    const errors = [];
    const onWarn = message => warnings.push(String(message));

    const sandbox = createSandbox({cacheDir, fetchImpl, allowDocument, unsandboxed, onWarn, deadline});

    // 沙箱异步代码（async IIFE 等的 rejection）安全网：只在本解析窗口内生效
    attachAsyncGuard(
        [url || 'scratch-sandbox-extension.js', 'scratch-sandbox-getInfo.js'],
        e => onWarn(`沙箱异步错误（已忽略）: ${e && e.message ? String(e.message) : String(e)}`)
    );

    const fail = () => {
        sandbox.dispose();
        detachAsyncGuard();
        return {
            ok: false,
            extensionId: null,
            sha256,
            info: null,
            descriptor: null,
            blockInfo: [],
            errors,
            warnings
        };
    };

    // ---- 执行源码 ----
    try {
        sandbox.runSource(source, url);
    } catch (e) {
        errors.push(mkError('exec', e));
        if (errors.length > 0) return fail();
    }

    // ---- 等待注册（含异步注册 / 延迟注册）----
    const registration = await withDeadline(sandbox.waitForRegistration(), remaining());
    if (registration.timedOut) {
        const legacy = sandbox.legacyPropertyNames();
        if (legacy.length > 0) {
            onWarn(`扩展未调用 Scratch.extensions.register，检测到旧式属性注册被忽略：${legacy.join(', ')}`);
        }
        const cjs = sandbox.cjsExports();
        if (cjs !== null) {
            if (cjs && (typeof cjs === 'object' || typeof cjs === 'function') &&
                (typeof cjs.getInfo === 'function' || (typeof cjs === 'object' && typeof cjs.id === 'string'))) {
                onWarn('扩展未调用 Scratch.extensions.register，已回退使用 module.exports/exports 导出对象');
                sandbox.registerFallback(cjs);
            } else {
                onWarn('module.exports/exports 导出的对象缺少 getInfo()/id，已忽略');
            }
        }
    }

    let descriptor = sandbox.firstRegistered();
    if (descriptor === undefined && errors.length === 0) {
        errors.push(mkError('exec', new Error('扩展未调用 Scratch.extensions.register（也无可用的 module.exports 导出）')));
        return fail();
    }
    if (sandbox.registeredCount() > 1) {
        onWarn('Scratch.extensions.register 被多次调用，仅首个注册生效');
    }

    // ---- resolve 异步注册的 descriptor ----
    if (descriptor && typeof descriptor.then === 'function') {
        const resolved = await withDeadline(descriptor, remaining());
        if (resolved.timedOut) {
            errors.push(mkError('getInfo', new Error(`注册的 descriptor 异步解析超时（timeoutMs: ${timeoutMs}）`)));
            return fail();
        }
        if (resolved.error) {
            errors.push(mkError('getInfo', resolved.error));
            return fail();
        }
        descriptor = resolved.value;
    }

    // ---- 执行 getInfo() ----
    let info = null;
    if (errors.length === 0) {
        try {
            if (descriptor === null || (typeof descriptor !== 'object' && typeof descriptor !== 'function')) {
                throw new Error('Scratch.extensions.register 的参数不是对象');
            }
            if (typeof descriptor.getInfo === 'function') {
                const result = sandbox.callGetInfo(descriptor);
                if (result && typeof result.then === 'function') {
                    const awaited = await withDeadline(result, remaining());
                    if (awaited.timedOut) {
                        throw new Error(`getInfo() 超时（timeoutMs: ${timeoutMs}）`);
                    }
                    if (awaited.error) {
                        throw awaited.error;
                    }
                    info = awaited.value;
                } else {
                    info = result;
                }
            } else if (typeof descriptor.id === 'string' || typeof descriptor.id === 'number') {
                onWarn('注册对象没有 getInfo() 方法，已直接当作 descriptor 处理');
                info = descriptor;
            } else {
                throw new Error('注册对象缺少 getInfo() 方法或 id');
            }
        } catch (e) {
            errors.push(mkError('getInfo', e));
        }
    }
    if (errors.length === 0 && (info === null || typeof info !== 'object')) {
        errors.push(mkError('getInfo', new Error('getInfo() 返回 null/非对象（design 错误，不宽容）')));
    }
    if (errors.length > 0) return fail();

    // ---- 全语言翻译：Scratch.translate.setup() 字典 ⊕ info.translations ----
    const captured = sandbox.translations();
    const infoTranslations = info.translations && typeof info.translations === 'object' ?
        info.translations :
        {};
    const translations = {};
    for (const locale of new Set([...Object.keys(captured), ...Object.keys(infoTranslations)])) {
        translations[locale] = {
            ...(captured[locale] && typeof captured[locale] === 'object' ? captured[locale] : {}),
            ...(infoTranslations[locale] && typeof infoTranslations[locale] === 'object' ? infoTranslations[locale] : {})
        };
    }

    // ---- 归一化 ----
    const normalized = normalizeExtensionInfo(info, {translations});
    for (const e of normalized.errors) {
        errors.push(e);
    }
    if (errors.length > 0) return fail();

    const snapshot = {
        formatVersion: FORMAT_VERSION,
        lockSha256: sha256,
        extensionId: normalized.extensionId,
        sourceUrl: url,
        info,
        menus: normalized.menus,
        translations,
        blocks: normalized.blocks
    };

    sandbox.dispose();
    detachAsyncGuard();
    return {
        ok: true,
        extensionId: normalized.extensionId,
        sha256,
        scratchVmVersion,
        info,
        descriptor: snapshot,
        blockInfo: normalized.blocks,
        errors,
        warnings
    };
}

/**
 * 从 ParseResult 提取 §4 快照对象（CLI 写入磁盘的稳定 JSON）。
 */
export const toSnapshot = result => {
    const snapshot = {};
    for (const key of SNAPSHOT_KEYS) {
        snapshot[key] = result.descriptor[key];
    }
    return snapshot;
};

/**
 * 快照 JSON 序列化（稳定：固定 key 顺序、2 空格缩进、末尾换行）。
 */
export const serializeSnapshot = result =>
    `${JSON.stringify(toSnapshot(result), null, 2)}\n`;