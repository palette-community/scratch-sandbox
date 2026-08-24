/**
 * scratch-sandbox public API (ESM, Node >= 18 / browser).
 *
 * Extracts block metadata (blockInfo snapshots) from extension JS source, for scratch-toolchain
 * to render .sb text. See README.md and scratch-sandbox-requirements.md for details.
 *
 * The backend is chosen automatically: node:vm on Node, sandboxed iframe in the browser.
 * The caller-facing interface is unchanged; only the internal implementation differs.
 */

import {sha256hex} from './realms/base.js';
import {createRealm} from './realms/auto.js';
import {normalizeExtensionInfo} from './normalize.js';

const DEFAULT_TIMEOUT_MS = 5000;
const FORMAT_VERSION = 1;

const SNAPSHOT_KEYS = [
    'formatVersion',
    'lockSha256',
    'extensionId',
    'sourceUrl',
    'info',
    'nameI18n',
    'descriptionI18n',
    'menus',
    'translations',
    'blocks'
];

const mkError = (phase, error) => {
    const message = error && error.message ? String(error.message) : String(error);
    const stack = error && typeof error.stack === 'string' ? error.stack : undefined;
    return {phase, message, stack};
};

const isNode = typeof process !== 'undefined' &&
    process.versions && process.versions.node;

/**
 * Sandbox async-error safety net (Node environment only).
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

const guardStateEvents = {
    unhandledRejection (reason) {
        if (stackMentionsSandbox(reason, guardState.filenames)) {
            if (guardState.onEvent) {
                guardState.onEvent(reason);
            }
            return;
        }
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

const attachAsyncGuard = (filenames, onEvent) => {
    if (!isNode) return;
    guardState.filenames = filenames;
    guardState.onEvent = onEvent;
    guardState.depth += 1;
    if (guardState.depth === 1) {
        process.on('unhandledRejection', guardStateEvents.unhandledRejection);
        process.on('uncaughtException', guardStateEvents.uncaughtException);
    }
};

const detachAsyncGuard = () => {
    if (!isNode) return;
    guardState.depth -= 1;
    if (guardState.depth <= 0) {
        guardState.depth = 0;
        process.removeListener('unhandledRejection', guardStateEvents.unhandledRejection);
        process.removeListener('uncaughtException', guardStateEvents.uncaughtException);
        guardState.filenames = new Set();
        guardState.onEvent = null;
    }
};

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
 * Parse extension JS source.
 * @param {string} source Extension JS source string
 * @param {object} [options]
 *   url: string|null Source URL (for requireScript resolution and snapshot recording)
 *   cacheDir: string|null Root for resolving requireScript relative paths
 *   fetch: function|null Custom fetch; when absent and cache misses, requireScript reports "network disabled"
 *   timeoutMs: number Total timeout (default 5000), from executing source to getInfo completion
 *   allowDocument: boolean Whether to inject a minimal document stub (default false)
 *   unsandboxed: boolean Whether to simulate TW's unsandboxed flag (default false)
 *   locale: string Active locale (default 'en'), drives the language returned by Scratch.translate() and the snapshot's main text; textI18n always carries all captured languages
 *   scratchVmVersion: string Reserved (v1 is always 'turbowarp')
 * @returns {Promise<object>} ParseResult (includes translations: the {locale:{id:text}} dictionary captured by Scratch.translate.setup())
 */
export async function parseExtension (source, options = {}) {
    const timeoutMs = typeof options.timeoutMs === 'number' ? Math.max(1, options.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const url = options.url ?? null;
    const cacheDir = options.cacheDir ?? null;
    const fetchImpl = options.fetch ?? null;
    const allowDocument = options.allowDocument ?? false;
    const unsandboxed = options.unsandboxed ?? false;
    const locale = options.locale ?? 'en';
    const scratchVmVersion = options.scratchVmVersion ?? 'turbowarp';

    if (typeof source !== 'string') {
        throw new TypeError('parseExtension: source must be a string');
    }

    const sha256 = await sha256hex(source);
    const deadline = Date.now() + timeoutMs;
    const remaining = () => Math.max(1, deadline - Date.now());

    const warnings = [];
    const errors = [];
    const onWarn = message => warnings.push(String(message));

    const sandbox = await createRealm({cacheDir, fetchImpl, allowDocument, unsandboxed, onWarn, deadline, locale});

    attachAsyncGuard(
        [url || 'scratch-sandbox-extension.js', 'scratch-sandbox-getInfo.js'],
        e => onWarn(`Sandbox async error (ignored): ${e && e.message ? String(e.message) : String(e)}`)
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

    try {
        sandbox.runSource(source, url);
    } catch (e) {
        errors.push(mkError('exec', e));
        if (errors.length > 0) return fail();
    }

    const registration = await withDeadline(sandbox.waitForRegistration(), remaining());
    if (registration.timedOut) {
        const legacy = sandbox.legacyPropertyNames();
        if (legacy.length > 0) {
            onWarn(`Extension did not call Scratch.extensions.register; detected and ignored legacy property registration: ${legacy.join(', ')}`);
        }
        const cjs = sandbox.cjsExports();
        if (cjs !== null) {
            if (cjs && (typeof cjs === 'object' || typeof cjs === 'function') &&
                (typeof cjs.getInfo === 'function' || (typeof cjs === 'object' && typeof cjs.id === 'string'))) {
                onWarn('Extension did not call Scratch.extensions.register; fell back to using the module.exports/exports object');
                sandbox.registerFallback(cjs);
            } else {
                onWarn('The object exported by module.exports/exports lacks getInfo()/id and was ignored');
            }
        }
    }

    let descriptor = sandbox.firstRegistered();
    if (descriptor === undefined && errors.length === 0) {
        errors.push(mkError('exec', new Error('Extension did not call Scratch.extensions.register (and no usable module.exports export is available)')));
        return fail();
    }
    if (sandbox.registeredCount() > 1) {
        onWarn('Scratch.extensions.register called multiple times; only the first registration takes effect');
    }

    if (descriptor && typeof descriptor.then === 'function') {
        const resolved = await withDeadline(descriptor, remaining());
        if (resolved.timedOut) {
            errors.push(mkError('getInfo', new Error(`Registered descriptor async resolution timed out (timeoutMs: ${timeoutMs})`)));
            return fail();
        }
        if (resolved.error) {
            errors.push(mkError('getInfo', resolved.error));
            return fail();
        }
        descriptor = resolved.value;
    }

    let info = null;
    if (errors.length === 0) {
        try {
            if (descriptor === null || (typeof descriptor !== 'object' && typeof descriptor !== 'function')) {
                throw new Error('Scratch.extensions.register argument is not an object');
            }
            if (typeof descriptor.getInfo === 'function') {
                const result = sandbox.callGetInfo(descriptor);
                if (result && typeof result.then === 'function') {
                    const awaited = await withDeadline(result, remaining());
                    if (awaited.timedOut) {
                        throw new Error(`getInfo() timed out (timeoutMs: ${timeoutMs})`);
                    }
                    if (awaited.error) {
                        throw awaited.error;
                    }
                    info = awaited.value;
                } else {
                    info = result;
                }
            } else if (typeof descriptor.id === 'string' || typeof descriptor.id === 'number') {
                onWarn('Registered object has no getInfo() method; treating it directly as a descriptor');
                info = descriptor;
            } else {
                throw new Error('Registered object lacks a getInfo() method or id');
            }
        } catch (e) {
            errors.push(mkError('getInfo', e));
        }
    }
    if (errors.length === 0 && (info === null || typeof info !== 'object')) {
        errors.push(mkError('getInfo', new Error('getInfo() returned null/non-object (design error, not tolerated)')));
    }
    if (errors.length > 0) return fail();

    const captured = sandbox.translations();
    const recovered = sandbox.translatedMessages();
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

    const normalized = normalizeExtensionInfo(info, {translations, recover: recovered, locale});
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
        ...(normalized.nameI18n ? {nameI18n: normalized.nameI18n} : {}),
        ...(normalized.descriptionI18n ? {descriptionI18n: normalized.descriptionI18n} : {}),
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

export const toSnapshot = result => {
    const snapshot = {};
    for (const key of SNAPSHOT_KEYS) {
        snapshot[key] = result.descriptor[key];
    }
    return snapshot;
};

export const serializeSnapshot = result =>
    `${JSON.stringify(toSnapshot(result), null, 2)}\n`;
