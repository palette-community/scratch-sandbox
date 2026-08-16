/**
 * 沙箱执行层：基于 node:vm 的隔离 context、Scratch shim 注入、requireScript 实现。
 *
 * 契约要点（与 scratch-sandbox-requirements.md §6 一致）：
 * - 代码以脚本方式执行；context 内提供 module/exports 简单对象（CJS 风格），不提供 require。
 * - 注入的 shim 全部浅层 Object.freeze。
 * - node:vm 不是安全边界（README §安全声明）；此处仅做尽力而为的加固
 *   （context 全局对象以 Object.create(null) 创建、不注入宿主内建对象，
 *   使沙箱内 constructor 链只能触达 realm 本地内建，无法触达宿主 process 等全局）。
 */

import vm from 'node:vm';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

import Cast from './vendor/cast.js';

/** 对齐 vm `extension-support/argument-type.js`（spec §6.2 列表） */
const ArgumentType = Object.freeze({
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
const BlockType = Object.freeze({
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
const TargetType = Object.freeze({
    SPRITE: 'sprite',
    STAGE: 'stage'
});

/**
 * en 直通 translate：行为对齐 vm `tw-l10n.js`（format-message 语义子集）。
 * - setup(translations)：整体替换 {locale: {id: text}} 字典（对齐 vm 的 storedTranslations 替换语义），
 *   并回调 record 把字典交给上层（快照的全语言翻译数据）。
 * - translate(message, args)：id 规则同 vm —— 显式 message.id，否则 generateId `_${default}`；
 *   lang = 'en'（沙箱恒为 en），命中字典取字典文本，否则回退 default，再做 {占位符} 替换。
 */
const makeTranslate = record => {
    let storedTranslations = {};
    const getLocale = () => 'en';
    const translate = (message, args) => {
        let defaultText;
        if (message && typeof message === 'object') {
            defaultText = message.default;
        } else if (typeof message === 'string') {
            defaultText = message;
        } else {
            throw new Error('unsupported data type in translate()');
        }
        defaultText = String(defaultText ?? '');
        const id = (message && typeof message === 'object' && message.id) ?
            String(message.id) :
            `_${defaultText}`;
        const localeMessages = storedTranslations[getLocale()];
        let text = defaultText;
        if (localeMessages && Object.prototype.hasOwnProperty.call(localeMessages, id)) {
            text = String(localeMessages[id]);
        }
        if (args && typeof args === 'object') {
            text = text.replace(/\{([^{}]+)\}/g, (match, key) =>
                Object.prototype.hasOwnProperty.call(args, key) ? String(args[key]) : match);
        }
        return text;
    };
    translate.setup = newTranslations => {
        if (newTranslations && typeof newTranslations === 'object') {
            storedTranslations = newTranslations;
        }
        record(storedTranslations);
    };
    Object.defineProperty(translate, 'language', {
        configurable: true,
        enumerable: true,
        get: getLocale
    });
    return Object.freeze(translate);
};

const PREFIX = '[scratch-sandbox]';
const makeConsole = () => Object.freeze({
    log: (...args) => globalThis.console.log(PREFIX, ...args),
    info: (...args) => globalThis.console.info(PREFIX, ...args),
    warn: (...args) => globalThis.console.warn(PREFIX, ...args),
    error: (...args) => globalThis.console.error(PREFIX, ...args),
    debug: (...args) => globalThis.console.debug(PREFIX, ...args),
    trace: (...args) => globalThis.console.trace(PREFIX, ...args)
});

/**
 * allowDocument/unsandboxed 模式下的最小 document stub
 * （极少扩展在 getInfo 中必须 document；host 对象 —— README §安全声明已注明边界）。
 */
const makeAnyValue = () => {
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

const makeDocument = () => {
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
        getContext: () => makeAnyValue(),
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

/**
 * 沙箱 realm 内定义的 Web API 类 shim（纯 JS，全部 realm 本地对象/函数）：
 * - TextEncoder/TextDecoder（Node vm realm 默认没有；encoding.js 等在 getInfo 用到）
 * - btoa/atob
 * - addEventListener/removeEventListener/alert/confirm/prompt
 * - navigator / location / window 别名对象
 * - renderer 内部类（Skin/BitmapSkin/CanvasMeasurementProvider/RenderTarget/Texture）；
 *   部分扩展在顶层 `class X extends Skin`（lab/text、Xeltalliv/simple3D、Lily/Video）
 * - runtime 核心数据（targets/ioDevices/extensionStorage/extensionManager 等）
 *
 * 注意：任何宿主对象/函数都不会注入沙箱（见 makeDocument/console 的宿主对象
 * 会暴露宿主 Function 链 —— README §安全声明已如实说明该边界）。
 */
const SANDBOX_WEB_APIS = `
"use strict";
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
            // 对齐 vm：真实 Skin 基类在构造时保存 renderer 引用（扩展子类依赖 this._renderer）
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
// 万能兜底值：任何属性访问/调用/构造都返回自身（WebGL 常量、canvas 2d/webgl 上下文等）。
// 满足"取常量→传参""链式调用"两类用法；数值语义无法保证，但 getInfo 阶段足够。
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
// const 声明是词法绑定（typeof/直接引用可见，但 window.location 等属性访问不可见），
// 因此额外挂到 globalThis 上，供 window.X / globalThis.X 属性路径访问。
globalThis.navigator = navigator;
globalThis.location = location;
globalThis.localStorage = localStorage;
globalThis.SpeechRecognition = SpeechRecognition;
globalThis.webkitSpeechRecognition = SpeechRecognition;
globalThis.MutationObserver = MutationObserver;
globalThis.Image = Image;
globalThis.Headers = Headers;
globalThis.DOMParser = DOMParser;
globalThis.__sbRuntimeCore = __sbRuntimeCore;
globalThis.__sbRenderer = __sbRenderer;
globalThis.__sbExtensionManager = __sbExtensionManager;
globalThis.__sbVmExports = __sbVmExports;
`;

/**
 * 解析 data: URI（data:text/javascript;base64,.. 或 data:application/javascript,..）。
 */
const decodeDataUri = uri => {
    const comma = uri.indexOf(',');
    if (comma < 0) {
        throw new Error('无效的 data: URI');
    }
    const meta = uri.slice(5, comma);
    const body = uri.slice(comma + 1);
    if (meta.includes(';base64')) {
        return Buffer.from(body, 'base64').toString('utf8');
    }
    return decodeURIComponent(body);
};

const sha256hex = text => createHash('sha256').update(text, 'utf8').digest('hex');

const isExtensionLike = candidate =>
    candidate !== null && candidate !== undefined &&
    (typeof candidate === 'object' || typeof candidate === 'function') &&
    (typeof candidate.getInfo === 'function' ||
        (typeof candidate === 'object' && typeof candidate.id === 'string'));

/**
 * 创建沙箱。
 * @param {object} options
 *   cacheDir: string|null——requireScript 相对路径的解析根
 *   fetchImpl: function|null——自定义 fetch（未提供且无缓存命中时 requireScript 报"网络已禁用"）
 *   allowDocument: boolean——是否注入最小 document stub
 *   unsandboxed: boolean——是否模拟 TW 的 unsandboxed 标志（Scratch.extensions.unsandboxed=true）
 *   onWarn: function——warning 收集（字符串）
 *   deadline: number——执行总超时时间戳（ms）
 */
export const createSandbox = options => {
    const {
        cacheDir,
        fetchImpl,
        allowDocument,
        unsandboxed,
        onWarn,
        deadline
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

    // ---- context 全局对象 ----
    // Object.create(null)：沙箱全局对象无宿主原型链（`this.constructor`、`.__proto__` 等
    // 不再能触达宿主内建）。注意 node:vm 仍非安全边界，见 README。
    const context = vm.createContext(Object.create(null));

    // ---- 计时器（跟踪以便 dispose 清理；回调抛错不击穿宿主循环）----
    const timerIds = new Set();
    const scheduleTimer = setFn => (fn, ms = 0, ...args) => {
        const id = setFn(() => {
            timerIds.delete(id);
            if (typeof fn === 'function') {
                try {
                    fn(...args);
                } catch (e) {
                    // 沙箱定时器回调（扩展代码）抛错：收集为 warning，不击穿 host 事件循环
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

    // ---- requireScript（§6.3）----
    // data: URI / 相对路径（cacheDir）同步执行（对齐旧 TW API 的同步语义），返回已 resolve 的
    // Promise（await 也能用）；绝对 URL 且提供 fetch 时异步执行。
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
            warn(`requireScript: 已执行 data: URI（sha256 ${sha256hex(code)}）`);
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
                warn(`requireScript: 已加载 ${url}（sha256 ${sha256hex(text)}）`);
            })();
        }

        // 相对路径/纯文件名 → cacheDir 下解析（.scratchdeps 锁定的文件名场景）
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
        warn(`requireScript: 已加载 ${path.relative(base, filePath)}（sha256 ${sha256hex(code)}）`);
        return Promise.resolve();
    };

    // ---- Web API 类 shim（realm 内）----
    // 核心原则：不注入宿主内建；Web API 类 shim（TextEncoder/btoa/navigator/renderer/
    // runtimeCore 等）全部在 realm 内定义。宿主注入仅限：Scratch 结构（见 README
    // §安全声明的已知边界）、console、module/exports、计时器包装（宿主调度）。
    vm.runInContext(SANDBOX_WEB_APIS, context, {
        filename: 'scratch-sandbox-web-apis.js',
        timeout: remaining(),
        displayErrors: true
    });

    // ---- Scratch.vm stub ----
    // 注意：不冻结。真实 vm 对象可被扩展打补丁（如 Scratch.vm.runtime.ext_lmsTempVars2 =
    // extension 模式写扩展 API），冻结会制造与真实行为的差异；补丁只落在沙箱本地对象上。
    // 核心数据（targets/renderer/extensionManager 等）为 realm 对象；事件方法为宿主 noop
    // （宿主函数暴露在沙箱内属已知边界，见 README §安全声明）。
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

    // ---- Scratch.extensions（Proxy：未知 API stub / 写操作记录旧式属性注册）----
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
                // proxy 不变量：目标上已存在的不可写属性不能报告写入成功；
                // 返回 false → 非严格模式下静默失败（与冻结对象赋值行为一致）
                return false;
            }
            return true; // 写入被静默忽略（旧式属性注册）
        },
        has (target, prop) {
            return Object.prototype.hasOwnProperty.call(target, prop);
        }
    });

    // ---- Scratch 主对象（浅层冻结，防篡改）----
    const translate = makeTranslate(dict => {
        state.translations = dict;
    });
    const Scratch = Object.freeze({
        ArgumentType,
        BlockType,
        TargetType,
        Cast,
        extensions,
        vm: vmStub,
        renderer: context.__sbRenderer,
        canRecordAudio: () => Promise.resolve(false),
        translate
    });

    // ---- 注入全局 ----
    context.Scratch = Scratch;
    context.console = makeConsole();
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
        /** 执行扩展源码（脚本方式；CJS 风格通过 module/exports 支持） */
        runSource (source, url) {
            runInContext(source, url || 'scratch-sandbox-extension.js');
        },
        /** 等待首次注册；不 resolve 时由调用方按超时处理 */
        waitForRegistration () {
            if (state.registrationDone) {
                return Promise.resolve();
            }
            return new Promise(resolve => {
                state.registrationWaiters.push(resolve);
            });
        },
        /**
         * 调用已注册对象的 getInfo()。
         * 在 context 内以脚本方式调用：同步死循环会被 vm timeout 中断（async 死循环例外，见 README）。
         */
        callGetInfo (descriptor) {
            context.__sandboxExtension = descriptor;
            return vm.runInContext(
                '(function () {\n' +
                '  const ext = __sandboxExtension;\n' +
                '  return Reflect.apply(ext.getInfo, ext, []);\n' +
                '})()',
                context,
                {
                    filename: 'scratch-sandbox-getInfo.js',
                    timeout: remaining(),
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
        /** 旧式属性注册（写入 Scratch.extensions.* 的键名） */
        legacyPropertyNames () {
            return state.legacyProps.slice();
        },
        /** Scratch.translate.setup() 捕获的 {locale: {id: text}} 字典（深拷贝） */
        translations () {
            return JSON.parse(JSON.stringify(state.translations));
        },
        /** CJS 风格导出（module.exports / exports 被替换或写入时返回导出的对象） */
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
        /** 回退注册（index.js 在检测到 CJS 导出时调用） */
        registerFallback (descriptor) {
            onRegister(descriptor);
        },
        /** 清理沙箱内计时器（防泄漏，不等待） */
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