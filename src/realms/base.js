/**
 * Sandbox shared layer: backend-agnostic pure-JS constants, shim constructors,
 * and realm scripts.
 *
 * Used by realms/node.js (node:vm backend) and realms/iframe.js (browser iframe
 * backend). Does not depend on any Node-specific API.
 */

import Cast from '../vendor/cast.js';

/** Aligns with vm `extension-support/argument-type.js` (spec §6.2 list) */
export const ArgumentType = Object.freeze({
    ANGLE: 'angle',
    BOOLEAN: 'Boolean',
    COLOR: 'color',
    NUMBER: 'number',
    STRING: 'string',
    MATRIX: 'matrix',
    NOTE: 'note',
    IMAGE: 'image'
});

/** Aligns with vm `extension-support/block-type.js` (incl. BUTTON/XML, matching vm public API) */
export const BlockType = Object.freeze({
    HAT: 'hat',
    COMMAND: 'command',
    REPORTER: 'reporter',
    BOOLEAN: 'Boolean',
    CONDITIONAL: 'conditional',
    LOOP: 'loop',
    EVENT: 'event',
    LABEL: 'label',
    BUTTON: 'button',
    XML: 'xml'
});

/** Aligns with vm `extension-support/target-type.js` */
export const TargetType = Object.freeze({
    SPRITE: 'sprite',
    STAGE: 'stage'
});

/** Aligns with TW `extension-support/tw-block-shape.js` (values = ScratchBlocksConstants.OUTPUT_SHAPE_*) */
export const BlockShape = Object.freeze({
    HEXAGONAL: 1,
    ROUND: 2,
    SQUARE: 3
});

/**
 * en passthrough translate: behavior aligns with vm `tw-l10n.js` (subset of format-message semantics).
 * @param {function} record Callback invoked when a translation dictionary is captured (snapshot side records it in state.translations)
 * @param {string} [initialLocale='en'] Initial active locale; driven by the `locale` option of parseExtension
 */
export const makeTranslate = (record, initialLocale = 'en') => {
    let storedTranslations = {};
    let currentLocale = initialLocale;
        // Under the active locale, maps resolved text → original {id, default} (used to recover text pre-resolved to a string by Scratch.translate())
    const resolvedIndex = new Map();
    const getLocale = () => currentLocale;
    const translate = (message, args) => {
        let defaultText;
        let id = null;
        if (message && typeof message === 'object') {
            defaultText = message.default;
            if (message.id) {
                id = String(message.id);
            }
        } else if (typeof message === 'string') {
            defaultText = message;
        } else {
            throw new Error('unsupported data type in translate()');
        }
        defaultText = String(defaultText ?? '');
        if (id === null) {
            id = `_${defaultText}`;
        }
        const localeMessages = storedTranslations[getLocale()];
        let text = defaultText;
        if (localeMessages && Object.prototype.hasOwnProperty.call(localeMessages, id)) {
            text = String(localeMessages[id]);
        }
        if (args && typeof args === 'object') {
            text = text.replace(/\{([^{}]+)\}/g, (match, key) =>
                Object.prototype.hasOwnProperty.call(args, key) ? String(args[key]) : match);
        }
        // Record active locale → (resolved text → original message), for the snapshot side to recover textI18n
        if (message && typeof message === 'object' && message.id && message.default !== undefined) {
            if (!resolvedIndex.has(currentLocale)) {
                resolvedIndex.set(currentLocale, new Map());
            }
            resolvedIndex.get(currentLocale).set(text, {id: String(message.id), default: String(message.default)});
        } else if (typeof message === 'string') {
            if (!resolvedIndex.has(currentLocale)) {
                resolvedIndex.set(currentLocale, new Map());
            }
            resolvedIndex.get(currentLocale).set(text, {id: `_${defaultText}`, default: defaultText});
        }
        return text;
    };
    translate.setup = newTranslations => {
        if (newTranslations && typeof newTranslations === 'object') {
            if (typeof newTranslations.locale === 'string' && newTranslations.messages && typeof newTranslations.messages === 'object') {
                // Official TurboWarp tw-l10n.js format: {locale, messages}
                // Merge into that locale's catalog without changing the active locale (active locale is controlled by parse's locale option)
                const locale = newTranslations.locale;
                const prev = (storedTranslations[locale] && typeof storedTranslations[locale] === 'object') ?
                    storedTranslations[locale] : {};
                storedTranslations[locale] = Object.assign({}, prev, newTranslations.messages);
            } else {
                // Full-dictionary format: {'zh-cn': {...}, 'en': {...}}
                storedTranslations = newTranslations;
            }
        }
        record(storedTranslations);
        return translate;
    };
    Object.defineProperty(translate, 'language', {
        configurable: true,
        enumerable: true,
        get: getLocale,
        set: locale => { currentLocale = String(locale); }
    });
    translate.getResolvedMessages = () => {
        const map = resolvedIndex.get(currentLocale);
        return map ? Object.fromEntries(map) : {};
    };
    return Object.freeze(translate);
};

export const PREFIX = '[scratch-sandbox]';

export const makeConsole = (consoleRef) => Object.freeze({
    log: (...args) => consoleRef.log(PREFIX, ...args),
    info: (...args) => consoleRef.info(PREFIX, ...args),
    warn: (...args) => consoleRef.warn(PREFIX, ...args),
    error: (...args) => consoleRef.error(PREFIX, ...args),
    debug: (...args) => consoleRef.debug(PREFIX, ...args),
    trace: (...args) => consoleRef.trace(PREFIX, ...args)
});

/** Universal fallback value (shared by host/realm) */
export const makeAnyValue = () => {
    let any;
    any = new Proxy(function anyValue () {}, {
        get: (target, prop) => {
            if (prop === Symbol.toPrimitive) return hint => (hint === 'number' ? 0 : '');
            if (prop === 'valueOf') return () => 0;
            if (prop === 'toString') return () => '';
            return any;
        },
        set: () => true,
        apply: () => any,
        construct: () => any
    });
    return any;
};

/**
 * Minimal document stub (host side, for allowDocument/unsandboxed modes).
 *
 * When `options.runScript` is provided (browser iframe backend), appended
 * `<script>` elements are actually executed inside the realm's global scope.
 * This mirrors the node:vm backend's `makeScriptExecutingDocument`:
 *   - a script whose `src` is a known `blob:` URL (see `URL.createObjectURL`
 *     in SANDBOX_WEB_APIS, which records blobURL -> source) runs that payload;
 *   - otherwise `script.code` / `script.textContent` is run.
 * Such injected bootstrap scripts (e.g. WitCatInput) wire `window`/`Scratch`
 * handles via `getElementById` and call `Scratch.extensions.register`, so the
 * extension registers instead of silently dropping its blocks.
 *
 * `options.getBlobSource(url)` resolves a `blob:` URL to its source string
 * (read from the realm's own global, which the host cannot see directly).
 * Elements appended with an `id` are tracked so `getElementById` recovers them.
 */
export const makeDocument = (options = {}) => {
    const anyVal = makeAnyValue();
    const runScript = typeof options.runScript === 'function' ? options.runScript : () => undefined;
    const getBlobSource = typeof options.getBlobSource === 'function' ? options.getBlobSource : () => null;
    const byId = new Map();
    const executeScript = script => {
        if (!script) return;
        let code = null;
        if (typeof script.src === 'string' && script.src.length > 0) {
            const blob = getBlobSource(script.src);
            if (typeof blob === 'string' && blob.length > 0) code = blob;
        }
        if (!code && typeof script.code === 'string' && script.code.length > 0) {
            code = script.code;
        }
        if (!code && typeof script.textContent === 'string' && script.textContent.length > 0) {
            code = script.textContent;
        }
        if (!code) return;
        try {
            runScript(code);
        } catch (e) {
            console.error(`[scratch-sandbox] injected script failed: ${e && e.message ? e.message : String(e)}`);
        }
    };
    const appendChild = child => {
        if (child && child.tagName === 'script') {
            if (child.id) byId.set(child.id, child);
            executeScript(child);
        } else if (child && child.id) {
            byId.set(child.id, child);
        }
        return child;
    };
    const makeElement = tag => {
        const el = {
            tagName: (tag || 'div').toLowerCase(),
            id: '',
            style: {},
            dataset: {},
            classList: Object.freeze({add: () => undefined, remove: () => undefined, contains: () => false}),
            setAttribute (k, v) { if (k === 'id') el.id = v; },
            getAttribute (k) { return k === 'id' ? el.id : null; },
            appendChild,
            removeChild: c => c,
            insertBefore: c => c,
            append: appendChild,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            cloneNode: () => makeElement(tag),
            querySelector: () => null,
            querySelectorAll: () => [],
            children: [],
            ownerDocument: null,
            parentNode: null,
            getBoundingClientRect: () => ({left: 0, top: 0, width: 480, height: 360}),
            getContext: () => anyVal,
            clientWidth: 480,
            clientHeight: 360,
            offsetWidth: 480,
            offsetHeight: 360,
            src: '',
            code: '',
            type: '',
            textContent: ''
        };
        return el;
    };
    const head = makeElement('head');
    const body = makeElement('body');
    const documentElement = makeElement('html');
    return Object.freeze({
        createElement: tag => makeElement(tag),
        createElementNS: (_ns, tag) => makeElement(tag),
        createTextNode: () => ({nodeType: 3, textContent: '', nodeValue: ''}),
        getElementById: id => (byId.has(id) ? byId.get(id) : null),
        getElementsByTagName: () => [],
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        body,
        head,
        documentElement,
        appendChild,
        readyState: 'complete',
        title: '',
        cookie: '',
        currentScript: null,
        location: Object.freeze({
            href: '', protocol: 'https:', origin: 'null',
            hostname: '', host: '', pathname: '', search: '', hash: ''
        })
    });
};

export const isExtensionLike = candidate =>
    candidate !== null && candidate !== undefined &&
    (typeof candidate === 'object' || typeof candidate === 'function') &&
    (typeof candidate.getInfo === 'function' ||
        (typeof candidate === 'object' && typeof candidate.id === 'string'));

/** Parse a data: URI */
export const decodeDataUri = uri => {
    const comma = uri.indexOf(',');
    if (comma < 0) {
        throw new Error('Invalid data: URI');
    }
    const meta = uri.slice(5, comma);
    const body = uri.slice(comma + 1);
    if (meta.includes(';base64')) {
        if (typeof Buffer !== 'undefined') {
            return Buffer.from(body, 'base64').toString('utf8');
        }
        return atob(body);
    }
    return decodeURIComponent(body);
};

/**
 * Cross-platform SHA-256 (hex).
 * Node: synchronous crypto.createHash.
 * Browser: async crypto.subtle.digest.
 */
export const sha256hex = async text => {
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
        const {createHash} = await import('node:crypto');
        return createHash('sha256').update(text, 'utf8').digest('hex');
    }
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
};

/**
 * Wraps the Scratch stub `builtins` object in a Proxy that lets extension code ADD new
 * properties (so extensions that hang state/helpers off `Scratch` keep working) but blocks
 * every attempt to override / delete / redefine a built-in member — via direct `set`,
 * `Object.defineProperty`, `delete`, or `Object.setPrototypeOf` — warning and silently
 * ignoring it instead of throwing (matching the old `Object.freeze` protection strength
 * without making the object non-extensible, so valid extensions that manipulate `Scratch`
 * do not error out and fail to load).
 *
 * Pure and dependency-free so it can be imported directly (node:vm) or serialized into the
 * iframe script via `protectScratchStub.toString()` (mirrors `makeTranslate`).
 *
 * @param {object} builtins The sandbox's own Scratch members (ArgumentType, BlockType,
 *   extensions, translate, vm, ...). Treated as the immutable built-in surface.
 * @param {(msg: string) => void} warn Warning sink (realm `warn`).
 * @returns {Proxy} The protected `Scratch` global.
 */
export const protectScratchStub = (builtins, warn) => {
    const isBuiltin = prop => Object.prototype.hasOwnProperty.call(builtins, prop);
    return new Proxy(builtins, {
        set (target, prop, value) {
            if (isBuiltin(prop)) {
                warn(`Ignored write to built-in Scratch.${String(prop)} (sandbox stub kept)`);
                return true;
            }
            target[prop] = value;
            return true;
        },
        defineProperty (target, prop, descriptor) {
            if (isBuiltin(prop)) {
                warn(`Ignored defineProperty on built-in Scratch.${String(prop)} (sandbox stub kept)`);
                return true;
            }
            return Reflect.defineProperty(target, prop, descriptor);
        },
        deleteProperty (target, prop) {
            if (isBuiltin(prop)) {
                warn(`Ignored delete of built-in Scratch.${String(prop)} (sandbox stub kept)`);
                return true;
            }
            return Reflect.deleteProperty(target, prop);
        },
        setPrototypeOf (target, prototype) {
            warn('Ignored setPrototypeOf on Scratch (sandbox stub kept)');
            return true;
        },
        has (target, prop) {
            return Object.prototype.hasOwnProperty.call(target, prop);
        }
    });
};

/**
 * Web API class shims defined inside the sandbox realm (pure JS string, backend-agnostic).
 * Executed via evaluate inside a node:vm context or an iframe.
 */
export const SANDBOX_WEB_APIS = `"use strict";
class TextEncoder {
    get encoding () { return 'utf-8'; }
    encode (input = '') {
        const str = String(input);
        const bytes = [];
        for (let i = 0; i < str.length;) {
            const cp = str.codePointAt(i);
            i += cp > 0xFFFF ? 2 : 1;
            if (cp < 0x80) {
                bytes.push(cp);
            } else if (cp < 0x800) {
                bytes.push(0xC0 | (cp >> 6), 0x80 | (cp & 0x3F));
            } else if (cp < 0x10000) {
                bytes.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
            } else {
                bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
                    0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
            }
        }
        return Uint8Array.from(bytes);
    }
}
class TextDecoder {
    constructor (encoding = 'utf-8') {
        this.encoding = String(encoding).toLowerCase() === 'utf-16le' ? 'utf-16le' : 'utf-8';
        this.fatal = false;
        this.ignoreBOM = false;
    }
    decode (bytes) {
        const array = bytes instanceof Uint8Array ? bytes : new Uint8Array();
        let out = '';
        for (let i = 0; i < array.length;) {
            const b0 = array[i];
            let cp;
            let len;
            if (b0 < 0x80) {
                cp = b0; len = 1;
            } else if (b0 < 0xE0) {
                cp = ((b0 & 0x1F) << 6) | (array[i + 1] & 0x3F); len = 2;
            } else if (b0 < 0xF0) {
                cp = ((b0 & 0x0F) << 12) | ((array[i + 1] & 0x3F) << 6) | (array[i + 2] & 0x3F); len = 3;
            } else {
                cp = ((b0 & 0x07) << 18) | ((array[i + 1] & 0x3F) << 12) |
                    ((array[i + 2] & 0x3F) << 6) | (array[i + 3] & 0x3F); len = 4;
            }
            if (cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) {
                out += '\\uFFFD';
                i += 1;
                continue;
            }
            out += String.fromCodePoint(cp);
            i += len;
        }
        return out;
    }
}
const __sbB64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function btoa (input) {
    const bytes = new TextEncoder().encode(String(input));
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
        const b = [bytes[i], i + 1 < bytes.length ? bytes[i + 1] : 0, i + 2 < bytes.length ? bytes[i + 2] : 0];
        out += __sbB64[b[0] >> 2] + __sbB64[((b[0] & 3) << 4) | (b[1] >> 4)] +
            (i + 1 < bytes.length ? __sbB64[((b[1] & 15) << 2) | (b[2] >> 6)] : '=') +
            (i + 2 < bytes.length ? __sbB64[b[2] & 63] : '=');
    }
    return out;
}
function atob (input) {
    const clean = String(input).replace(/[^A-Za-z0-9+/=]/g, '');
    const bytes = [];
    for (let i = 0; i < clean.length; i += 4) {
        const b0 = __sbB64.indexOf(clean[i]);
        const b1 = __sbB64.indexOf(clean[i + 1]);
        const b2 = clean[i + 2] === '=' ? 0 : __sbB64.indexOf(clean[i + 2]);
        const b3 = clean[i + 3] === '=' ? 0 : __sbB64.indexOf(clean[i + 3]);
        bytes.push((b0 << 2) | (b1 >> 4));
        if (clean[i + 2] !== '=') bytes.push(((b1 & 15) << 4) | (b2 >> 2));
        if (clean[i + 3] !== '=') bytes.push(((b2 & 3) << 6) | b3);
    }
    return bytes.map(n => String.fromCharCode(n)).join('');
}
function addEventListener () {}
function removeEventListener () {}
function alert () {}
function confirm () { return false; }
function prompt () { return null; }
const navigator = Object.freeze({
    userAgent: 'scratch-sandbox',
    language: 'en',
    languages: ['en'],
    platform: 'linux',
    hardwareConcurrency: 1,
    maxTouchPoints: 0,
    onLine: true
});
const location = Object.freeze({
    href: '', protocol: 'https:', origin: 'null',
    hostname: '', host: '', pathname: '', search: '', hash: ''
});
const __sbRendererExports = {
    Skin: class Skin {
        constructor (...args) {
            this._renderer = __sbRenderer;
            this._id = -1;
            this._silhouette = {update () {}, dispose () {}, drawSilhouette () {}};
        }
        emitWasAltered () {}
    },
    BitmapSkin: class BitmapSkin { constructor (...args) {} },
    CanvasMeasurementProvider: class CanvasMeasurementProvider {},
    RenderTarget: class RenderTarget { constructor (...args) {} },
    Texture: class Texture { constructor (...args) {} },
    Drawable: class Drawable { constructor (...args) {} },
    twgl: null
};
const __sbAny = new Proxy(function __sbAny () {}, {
    get (target, prop) {
        if (prop === Symbol.toPrimitive || prop === 'valueOf' || prop === 'toString') {
            const primitive = prop === Symbol.toPrimitive
                ? (hint) => hint === 'number' ? 0 : ''
                : prop === 'valueOf'
                    ? () => 0
                    : () => '';
            return primitive;
        }
        return __sbAny;
    },
    set () { return true; },
    apply () { return __sbAny; },
    construct () { return __sbAny; },
    has () { return true; }
});
__sbRendererExports.twgl = __sbAny;
const __sbRenderer = {
    gl: __sbAny,
    _gl: __sbAny,
    canvas: {
        width: 480,
        height: 360,
        addEventListener () {},
        removeEventListener () {},
        getContext () { return __sbAny; },
        getBoundingClientRect () { return {left: 0, top: 0, width: 480, height: 360}; }
    },
    exports: __sbRendererExports,
    _drawThese: [],
    _nativeSize: {width: 480, height: 360},
    useHighQualityRender: false,
    allSkins: [],
    _allSkins: [],
    _penSkinId: -1,
    _drawList: [],
    _groupOrdering: [],
    _layerGroups: {video: {drawListOffset: 0, useLayerGroup: false, group: {}}, pen: {drawListOffset: 0}},
    draw () {},
    getNativeSize () { return {width: 480, height: 360}; },
    getBounds () { return {left: 0, top: 0, right: 480, bottom: 360}; },
    createDrawable () {
        this._allDrawables.push({});
        return this._allDrawables.length - 1;
    },
    updateDrawableSkinId () {},
    updateDrawableBounds () {},
    getSkinSize () { return [480, 360]; },
    _allDrawables: [],
    _getDrawable () { return null; },
    _drawablePendingMips: [],
    addOverlay () {},
    on () {},
    off () {}
};
const __sbExtensionManager = {
    refreshBlocks () {},
    isExtensionLoaded () { return false; },
    loadExtensionId () {},
    loadExtensionIdSync () {},
    loadExtensionURL () {},
    loadExtensionBundle () {}
};
const __sbRuntimeCore = {
    targets: [],
    ioDevices: {
        mouse: {
            getScratchX () { return 0; },
            getScratchY () { return 0; },
            isDown () { return false; },
            postData () {},
            getClientX () { return 0; },
            getClientY () { return 0; },
            getX () { return 0; },
            getY () { return 0; },
            _pickTarget () { return null; }
        },
        video: {
            enableVideo () {},
            disableVideo () {},
            getVideo () { return null; },
            _frame: null
        },
        userData: {
            postData () {}
        }
    },
    extensionStorage: {},
    extensionManager: __sbExtensionManager,
    renderer: __sbRenderer,
    stageWidth: 480,
    stageHeight: 360,
    requestRedraw () {},
    startHats () {},
    startHatsWithEvents () {},
    frameLoop: {framerate: 30},
    runtimeOptions: {fencing: false},
    setInterpolation () {},
    hasInterpolation: false,
    storage: Object.freeze({
        DataFormat: {TTF: 'ttf', OTF: 'otf', WOFF: 'woff', WOFF2: 'woff2', SVG: 'svg', PNG: 'png', JPG: 'jpg'},
        createAsset () { return null; },
        loadType () { return null; }
    }),
    fontManager: {
        on () {}, off () {}, add () {}, remove () {},
        addFont () {}, removeFont () {},
        listFonts () { return []; }, lookupFont () { return null; }
    },
    ext_scratch3_looks: {
        _positionBubble () {}
    },
    ext_pen: {
        _getPenLayerID () { return -1; },
        _getPenSkinId () { return -1; },
        _resetPen () {}
    }
};
class SpeechRecognition {
    constructor () {}
    addEventListener () {}
    removeEventListener () {}
}
class Image {
    constructor () {}
    addEventListener () {}
    removeEventListener () {}
}
class MutationObserver {
    constructor () {}
    observe () {}
    disconnect () {}
    takeRecords () { return []; }
}
class Headers {
    constructor () {}
    append () {}
    get () { return null; }
    has () { return false; }
    set () {}
    delete () {}
    entries () { return [][Symbol.iterator](); }
    keys () { return [][Symbol.iterator](); }
    values () { return [][Symbol.iterator](); }
    forEach () {}
}
class DOMParser {
    parseFromString () {
        const element = {
            tagName: 'svg',
            innerHTML: '',
            outerHTML: '',
            children: [],
            getAttribute: () => null,
            getElementsByTagName: () => [],
            querySelector: () => null,
            querySelectorAll: () => []
        };
        return {
            documentElement: element,
            createElement: null,
            querySelector: () => null,
            querySelectorAll: () => []
        };
    }
}
const localStorage = Object.freeze({
    get length () { return 0; },
    clear () {},
    getItem () { return null; },
    key () { return null; },
    removeItem () {},
    setItem () {}
});
const __sbVmExports = {
    RenderedTarget: class RenderedTarget { constructor (...args) {} }
};
// Minimal Blob / File / FileReader / URL shims so browser-only extensions that
// build their payload via URL.createObjectURL(new Blob(...)) can load. The
// blob URL is never fetched (the bootstrap script is executed by the realm's
// fake document); createObjectURL just returns a stable-looking dummy handle.
class Blob {
    constructor (parts = [], options = {}) {
        this.parts = Array.isArray(parts) ? parts : [parts];
        this.type = (options && options.type) || '';
        this.size = this.parts.reduce((n, p) => n + (typeof p === 'string' ? p.length : (p && p.byteLength) || 0), 0);
    }
    slice () { return new Blob([], { type: this.type }); }
    stream () { return null; }
    text () { return Promise.resolve(this.parts.join('')); }
    arrayBuffer () { return Promise.resolve(new Uint8Array(0)); }
}
class File extends Blob {
    constructor (parts = [], name = '', options = {}) {
        super(parts, options);
        this.name = name;
        this.lastModified = (options && options.lastModified) || 0;
    }
}
class FileReader {
    readAsArrayBuffer () {}
    readAsBinaryString () {}
    readAsDataURL () {}
    readAsText () {}
    abort () {}
}
const __sbBlobURLs = (globalThis.__sbBlobURLs = globalThis.__sbBlobURLs || {});
const URL = Object.freeze({
    createObjectURL (blob) {
        const url = 'blob:scratch-sandbox/' + Math.random().toString(36).slice(2);
        __sbBlobURLs[url] = blob && blob.parts ? blob.parts.join('') : String(blob == null ? '' : blob);
        return url;
    },
    revokeObjectURL (u) { delete __sbBlobURLs[u]; }
});
const __sbDefine = (key, value) => {
    if (key in globalThis) {
        try {
            globalThis[key] = value;
            return;
        } catch (e) {}
    }
    Object.defineProperty(globalThis, key, {
        value: value,
        configurable: true,
        writable: true,
        enumerable: true
    });
};
__sbDefine('navigator', navigator);
__sbDefine('location', location);
__sbDefine('localStorage', localStorage);
__sbDefine('SpeechRecognition', SpeechRecognition);
__sbDefine('webkitSpeechRecognition', SpeechRecognition);
__sbDefine('MutationObserver', MutationObserver);
__sbDefine('Image', Image);
__sbDefine('Headers', Headers);
__sbDefine('DOMParser', DOMParser);
__sbDefine('URL', URL);
__sbDefine('Blob', Blob);
__sbDefine('File', File);
__sbDefine('FileReader', FileReader);
__sbDefine('__sbRuntimeCore', __sbRuntimeCore);
__sbDefine('__sbRenderer', __sbRenderer);
__sbDefine('__sbExtensionManager', __sbExtensionManager);
__sbDefine('__sbVmExports', __sbVmExports);
`;
