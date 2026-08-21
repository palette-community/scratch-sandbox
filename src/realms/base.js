/**
 * 沙箱共享层：后端无关的纯 JS 常量、shim 构造器、realm 脚本。
 *
 * 被 realms/node.js（node:vm 后端）和 realms/iframe.js（浏览器 iframe 后端）共同使用。
 * 不依赖任何 Node 专有 API。
 */

import Cast from '../vendor/cast.js';

/** 对齐 vm `extension-support/argument-type.js`（spec §6.2 列表） */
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

/** 对齐 vm `extension-support/block-type.js`（含 BUTTON/XML，对齐 vm 公共 API） */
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

/** 对齐 vm `extension-support/target-type.js` */
export const TargetType = Object.freeze({
    SPRITE: 'sprite',
    STAGE: 'stage'
});

/** 对齐 TW `extension-support/tw-block-shape.js`（值 = ScratchBlocksConstants.OUTPUT_SHAPE_*） */
export const BlockShape = Object.freeze({
    HEXAGONAL: 1,
    ROUND: 2,
    SQUARE: 3
});

/**
 * en 直通 translate：行为对齐 vm `tw-l10n.js`（format-message 语义子集）。
 * @param {function} record 捕获到翻译字典时回调（快照侧记录到 state.translations）
 * @param {string} [initialLocale='en'] 初始活动语言；由 parseExtension 的 locale 选项驱动
 */
export const makeTranslate = (record, initialLocale = 'en') => {
    let storedTranslations = {};
    let currentLocale = initialLocale;
    // 活动语言下，已解析文本 → 原始 {id, default} 的映射（用于恢复被 Scratch.translate() 提前解析成字符串的 text）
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
        // 记录 活动语言 → (解析文本 → 原始消息)，供快照侧恢复 textI18n
        if (message && typeof message === 'object' && message.id && message.default !== undefined) {
            if (!resolvedIndex.has(currentLocale)) {
                resolvedIndex.set(currentLocale, new Map());
            }
            resolvedIndex.get(currentLocale).set(text, {id: String(message.id), default: String(message.default)});
        }
        return text;
    };
    translate.setup = newTranslations => {
        if (newTranslations && typeof newTranslations === 'object') {
            if (typeof newTranslations.locale === 'string' && newTranslations.messages && typeof newTranslations.messages === 'object') {
                // 官方 TurboWarp tw-l10n.js 格式：{locale, messages}
                // 合并进该 locale 的目录，但不改变活动语言（活动语言由 parse 的 locale 选项控制）
                const locale = newTranslations.locale;
                const prev = (storedTranslations[locale] && typeof storedTranslations[locale] === 'object') ?
                    storedTranslations[locale] : {};
                storedTranslations[locale] = Object.assign({}, prev, newTranslations.messages);
            } else {
                // 全字典格式：{'zh-cn': {...}, 'en': {...}}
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

/** 万能兜底值（host/realm 通用） */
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

/** 最小 document stub（host 侧，用于 allowDocument/unsandboxed 模式） */
export const makeDocument = () => {
    const anyVal = makeAnyValue();
    const makeElement = () => ({
        style: {},
        dataset: {},
        classList: Object.freeze({add: () => undefined, remove: () => undefined, contains: () => false}),
        setAttribute: () => undefined,
        getAttribute: () => null,
        appendChild: () => undefined,
        removeChild: () => undefined,
        insertBefore: () => undefined,
        append: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        cloneNode: () => makeElement(),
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
        offsetHeight: 360
    });
    const element = makeElement();
    return Object.freeze({
        createElement: () => makeElement(),
        createElementNS: () => makeElement(),
        createTextNode: () => ({nodeType: 3, textContent: '', nodeValue: ''}),
        getElementById: () => element,
        body: element,
        head: element,
        documentElement: element,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        querySelector: () => null,
        querySelectorAll: () => [],
        readyState: 'loading',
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

/** 解析 data: URI */
export const decodeDataUri = uri => {
    const comma = uri.indexOf(',');
    if (comma < 0) {
        throw new Error('无效的 data: URI');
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
 * 跨平台 SHA-256（hex）。
 * Node: 同步 crypto.createHash。
 * 浏览器: async crypto.subtle.digest。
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
 * 沙箱 realm 内定义的 Web API 类 shim（纯 JS 字符串，后端无关）。
 * 在 node:vm context 或 iframe 内通过 evaluate 执行。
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
__sbDefine('__sbRuntimeCore', __sbRuntimeCore);
__sbDefine('__sbRenderer', __sbRenderer);
__sbDefine('__sbExtensionManager', __sbExtensionManager);
__sbDefine('__sbVmExports', __sbVmExports);
`;
