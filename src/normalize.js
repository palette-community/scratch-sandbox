/**
 * BlockInfo 归一化逻辑（参考 TurboWarp scratch-vm，上游仓库 MPL-2.0）。
 *
 * 权威实现参考：
 * - TurboWarp/scratch-vm commit c4823421 ("Fix toggleScript confusion when block ID is reused across targets (#347)")
 *   - `src/extension-support/extension-manager.js` 的 `_prepareExtensionInfo` / `_prepareBlockInfo` / `_prepareMenuInfo`
 *   - `src/engine/runtime.js` 的 `_convertBlockForScratchBlocks` / `_convertPlaceholders`
 *   - `src/util/maybe-format-message.js`（简化版，无 format-message 依赖，见下）
 *
 * 与 vm 的一致性 & 有意差异（均记录在 README）：
 * 1. 占位符编号：vm 按"输出行"重新从 %1 编号（有块图标时还从 %3 开始）；
 *    本快照对 text 全文连续编号 %1..%N，args[] 按同一顺序，保证 args[i] ↔ %(i+1)。
 * 2. defaultValue 与 vm 一致：`String(maybeFormatMessage(...))`（数字 10 输出为 "10"）。
 * 3. blockType / arg 类型输出短横线格式：vm 内部值 'Boolean' 输出为 'boolean'，其余原样。
 * 4. '---' 分隔符与 XML 积木不进入快照（无法在纯文本 .sb 中表达）；label/button 保留。
 * 5. 设计错误（缺 opcode、未知菜单、getInfo 返回 null 等）按 spec §6.4 不宽容：记录 normalize error。
 */

/**
 * 对齐 vm `src/extension-support/block-type.js` 的常量值（沙箱侧由 realms/base.js 注入）。
 * 注意：spec 要求的公共常量不含 BUTTON/XML；此处仅用于归一化识别。
 */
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

/**
 * 对齐 vm `src/extension-support/argument-type.js`（只含 spec §6.2 列表）。
 */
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

/**
 * 对齐 TW `src/extension-support/tw-block-shape.js`：
 * 枚举值 = ScratchBlocksConstants.OUTPUT_SHAPE_*（HEXAGONAL=1, ROUND=2, SQUARE=3）。
 * vm 中 `blockInfo.blockShape` 原样赋给 blockJSON.outputShape，本快照输出规范化名称。
 */
const BlockShape = Object.freeze({
    HEXAGONAL: 1,
    ROUND: 2,
    SQUARE: 3
});

/** blockShape 数值 → 快照 schema 名（'hexagonal'|'round'|'square'），未知值返回 null */
const schemaBlockShape = value => {
    if (value === BlockShape.HEXAGONAL) return 'hexagonal';
    if (value === BlockShape.ROUND) return 'round';
    if (value === BlockShape.SQUARE) return 'square';
    return null;
};

/**
 * vm `_prepareBlockInfo` 的默认值（extension-manager.js）。
 */
const DEFAULT_BLOCK_INFO = Object.freeze({
    blockType: BlockType.COMMAND,
    terminal: false,
    blockAllThreads: false,
    arguments: {}
});

/**
 * 简化版 maybe-format-message（无 format-message 依赖；无翻译时 format-message 对
 * {id, default} 就返回 default，这里等价复刻；args 存在时替换 {占位符}）。
 */
const maybeFormatMessage = (maybeMessage, args) => {
    if (maybeMessage && typeof maybeMessage === 'object' && maybeMessage.id && maybeMessage.default !== undefined) {
        let out = String(maybeMessage.default);
        if (args && typeof args === 'object') {
            out = out.replace(/\{([^{}]+)\}/g, (match, key) =>
                Object.prototype.hasOwnProperty.call(args, key) ? String(args[key]) : match);
        }
        return out;
    }
    return maybeMessage;
};

const xmlEscape = value => String(value).replace(/[<>&'"]/g, c =>
    ({'<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;'}[c]));

/**
 * 快照内嵌全语言翻译：Scratch.translate.setup() 字典为 {locale: {id: text}}，
 * 命中规则对齐 vm tw-l10n.js / format-message：显式 message.id，否则 generateId `_${default}`；
 * 未命中回退 default。块文本可能为 {id, default} 对象（现代 TW 模板风格）或字符串。
 */
const hasTranslations = translations =>
    translations !== null && translations !== undefined &&
    typeof translations === 'object' && Object.keys(translations).length > 0;

const localeText = (maybeMessage, locale, translations, recover) => {
    let message = maybeMessage;
    // 恢复被 Scratch.translate() 提前解析成字符串的 text：用活动语言解析文本反查 {id, default}
    if (typeof maybeMessage === 'string' && recover && Object.prototype.hasOwnProperty.call(recover, maybeMessage)) {
        message = recover[maybeMessage];
    }
    if (message && typeof message === 'object' &&
        message.id && message.default !== undefined) {
        const localeMessages = translations[locale];
        if (localeMessages && Object.prototype.hasOwnProperty.call(localeMessages, message.id)) {
            return String(localeMessages[message.id]);
        }
        return maybeFormatMessage(message, undefined);
    }
    return maybeFormatMessage(maybeMessage, undefined);
};

const resolveLines = (textLines, translations, locale, recover) =>
    textLines.map(line => localeText(line, locale, translations, recover));

/**
 * vm 内部 blockType 名 → 快照 schema 名（§4: hat|command|reporter|boolean|conditional|loop|event|label）。
 */
const schemaBlockType = type => {
    if (type === BlockType.BOOLEAN) return 'boolean';
    return type;
};

/**
 * vm 内部参数类型 → 快照 schema 名（§4: string|number|boolean|angle|color|matrix|note|image）。
 */
const schemaArgType = type => {
    if (type === ArgumentType.BOOLEAN) return 'boolean';
    return type;
};

/**
 * 对齐 vm `_prepareMenuInfo`：短格式（无 items 键）归一化为 {items}；items 为函数名字符串时保持原样。
 * 非空翻译字典时，为 {text, value} 形式的条目附加 textI18n（全语言）。
 */
const prepareMenus = (menus, translations, recover) => {
    const result = {};
    const names = Object.getOwnPropertyNames(menus);
    for (const name of names) {
        let menuInfo = menus[name];
        if (!menuInfo.items) {
            menuInfo = {
                items: menuInfo
            };
        }
        if (hasTranslations(translations) && Array.isArray(menuInfo.items)) {
            menuInfo = {
                ...menuInfo,
                items: menuInfo.items.map(item => {
                    if (item && typeof item === 'object' && 'text' in item) {
                        const i18n = makeTextI18n([item.text], {arguments: {}}, {}, translations, recover);
                        return i18n === null ? item : {...item, textI18n: i18n};
                    }
                    return item;
                })
            };
        }
        result[name] = menuInfo;
    }
    return result;
};

/**
 * 对齐 vm `_prepareBlockInfo`（extension-manager.js）：合并默认值与 text 回退。
 * @param {object} rawBlock 注册 descriptor 中的单个积木条目
 * @returns {object} 与 vm 一致的 blockInfo（含默认为 command 等）
 */
const prepareBlockInfo = rawBlock => {
    if (!rawBlock || typeof rawBlock !== 'object') {
        throw new Error('积木条目不是对象');
    }
    if (rawBlock.blockType === BlockType.XML) {
        const copy = Object.assign({}, rawBlock);
        copy.xml = String(rawBlock.xml) || '';
        return copy;
    }
    const blockInfo = Object.assign({}, DEFAULT_BLOCK_INFO, rawBlock);
    blockInfo.text = blockInfo.text || blockInfo.opcode;
    if (blockInfo.blockType !== BlockType.XML && blockInfo.blockType !== BlockType.BUTTON &&
        blockInfo.blockType !== BlockType.LABEL && blockInfo.blockType !== BlockType.EVENT &&
        !blockInfo.opcode) {
        // vm: default 分支抛 'Missing opcode for block'（EVENT/BUTTON/LABEL/XML 分支允许无 opcode）
        throw new Error('Missing opcode for block');
    }
    return blockInfo;
};

const computePrefix = text => {
    if (text.length === 0) {
        return null;
    }
    const match = text.match(/%\d+/);
    if (!match) {
        return text;
    }
    return text.slice(0, match.index).trimEnd();
};

/**
 * 解析后的文本行 → (text, args)：对齐 vm `_convertPlaceholders` 的 [X]→%N 转换。
 * 参数位按出现顺序连续编号；每行行尾 arg-value 行（'\\n' 连接）目前不拆分（README 差异 #1）。
 */
const convertLinesToEntry = (resolvedLines, blockInfo, menus) => {
    const args = [];
    let text = '';
    for (let i = 0; i < resolvedLines.length; i++) {
        const lineText = resolvedLines[i];
        if (typeof lineText !== 'string') {
            throw new Error(`积木文本不是字符串: ${JSON.stringify(lineText)}`);
        }
        const converted = lineText.replace(/\[(.+?)]/g, (match, placeholder) => {
            const argInfo = (blockInfo.arguments && blockInfo.arguments[placeholder]) || {};
            if (argInfo.type === ArgumentType.IMAGE) {
                // vm: field_image，无 defaultValue，但保留 dataURI / flipRTL / alt（对齐 TW assorted-apis）
                const imageArg = {
                    name: placeholder,
                    type: schemaArgType(ArgumentType.IMAGE),
                    defaultValue: null
                };
                if (argInfo.dataURI !== undefined) {
                    imageArg.dataURI = String(argInfo.dataURI);
                }
                if (argInfo.alt !== undefined) {
                    imageArg.alt = String(argInfo.alt);
                }
                if (argInfo.flipRTL) {
                    imageArg.flipRTL = true;
                }
                args.push(imageArg);
                return `%${args.length}`;
            }
            // vm: typeof defaultValue === 'undefined' ? null : maybeFormatMessage(...).toString()
            const defaultValue = typeof argInfo.defaultValue === 'undefined' ?
                null :
                maybeFormatMessage(argInfo.defaultValue, undefined).toString();
            let menuName = null;
            let acceptReporters = false;
            if (argInfo.menu) {
                const menuInfo = menus[argInfo.menu];
                if (!menuInfo) {
                    throw new Error(`未知菜单: ${argInfo.menu}`);
                }
                menuName = argInfo.menu;
                acceptReporters = !!menuInfo.acceptReporters;
            }
            const arg = {
                name: placeholder,
                type: argInfo.type ? schemaArgType(argInfo.type) : ''
            };
            if (menuName !== null) {
                arg.menu = menuName;
                arg.acceptReporters = acceptReporters;
            }
            arg.defaultValue = defaultValue;
            args.push(arg);
            return `%${args.length}`;
        });
        text += (i > 0 ? '\n' : '') + converted;
    }
    return {text, args};
};

/**
 * 全语言翻译 = {'en', ...字典语言} → 该语言下的转换后块文本。
 * 占位符是结构性的，各语言 [X] 转换一致 → %N 编号与主 text/args 严格对齐。
 */
const makeTextI18n = (textLines, blockInfo, menus, translations, recover) => {
    if (!hasTranslations(translations)) {
        return null;
    }
    const locales = new Set(['en', ...Object.keys(translations)]);
    const i18n = {};
    for (const locale of locales) {
        const resolved = resolveLines(textLines, translations, locale, recover);
        i18n[locale] = convertLinesToEntry(resolved, blockInfo, menus).text;
    }
    return i18n;
};

/**
 * 对齐 vm `_convertBlockForScratchBlocks` + `_convertPlaceholders` 的参数/文本归一化。
 * 差异见文件头注释（编号连续化、文字行 '\\n' 连接）。
 */
const convertBlock = (blockInfo, extensionInfo, menus, translations, recover, locale) => {
    const blockType = schemaBlockType(blockInfo.blockType);
    const isHatOrEvent = blockInfo.blockType === BlockType.HAT || blockInfo.blockType === BlockType.EVENT;

    if (blockInfo.blockType !== BlockType.EVENT && !blockInfo.opcode) {
        throw new Error('Missing opcode for block');
    }

    const textLines = Array.isArray(blockInfo.text) ? blockInfo.text : [blockInfo.text];
    const resolved = resolveLines(textLines, translations, locale, recover);
    const {text, args} = convertLinesToEntry(resolved, blockInfo, menus);

    // vm: blockInfo.blockIconURI || categoryInfo.blockIconURI（category 即 info 顶层）
    const iconURI = blockInfo.blockIconURI || extensionInfo.blockIconURI || null;
    // vm: blockInfo.colorX ?? categoryInfo.colorX（runtime.js `_convertBlockForScratchBlocks`）
    const color1 = blockInfo.color1 ?? extensionInfo.color1 ?? null;
    const color2 = blockInfo.color2 ?? extensionInfo.color2 ?? null;
    const color3 = blockInfo.color3 ?? extensionInfo.color3 ?? null;
    // vm: 仅 isDynamic 积木生成 mutation（空字符串表示无）
    let mutation = null;
    if (blockInfo.isDynamic) {
        mutation = `<mutation blockInfo="${xmlEscape(JSON.stringify(blockInfo))}"/>`;
    }

    const entry = {
        opcode: blockInfo.opcode,
        blockType,
        text,
        args,
        isTerminal: isHatOrEvent || !!blockInfo.isTerminal,
        prefix: computePrefix(text),
        mutation,
        blockIconURI: iconURI,
        disableMonitor: !!blockInfo.disableMonitor,
        hidden: !!blockInfo.hideFromPalette,
        color1,
        color2,
        color3
    };
    if (Array.isArray(blockInfo.filter) && blockInfo.filter.length > 0) {
        entry.filter = blockInfo.filter;
    }
    const blockShape = schemaBlockShape(blockInfo.blockShape);
    if (blockShape !== null) {
        entry.blockShape = blockShape;
    }
    // vm: CONDITIONAL/LOOP 分支插槽数，默认 1（blockInfo.branchCount || 1）
    if (blockInfo.blockType === BlockType.CONDITIONAL || blockInfo.blockType === BlockType.LOOP) {
        const branchCount = Number(blockInfo.branchCount);
        entry.branchCount = (!Number.isNaN(branchCount) && branchCount !== 0) ? branchCount : 1;
    }
    // vm: LOOP 右下角图标，默认 media://repeat.svg
    if (blockInfo.branchIconURI) {
        entry.branchIconURI = String(blockInfo.branchIconURI);
    } else if (blockInfo.blockType === BlockType.LOOP &&
        !Object.prototype.hasOwnProperty.call(blockInfo, 'branchIconURI')) {
        entry.branchIconURI = 'media://repeat.svg';
    }
    if (blockInfo.allowDropAnywhere) {
        entry.allowDropAnywhere = true;
    }
    if (Array.isArray(blockInfo.extensions) && blockInfo.extensions.length > 0) {
        entry.extensions = blockInfo.extensions;
    }
    const textI18n = makeTextI18n(textLines, blockInfo, menus, translations, recover);
    if (textI18n !== null) {
        entry.textI18n = textI18n;
    }
    return entry;
};

const labelOrButtonEntry = (blockType, blockInfo, extensionInfo, translations, recover, locale) => {
    const text = String(localeText(blockInfo.text, locale, translations, recover) ?? '');
    const entry = {
        opcode: null,
        blockType,
        text,
        args: [],
        isTerminal: false,
        prefix: null,
        mutation: null,
        blockIconURI: null,
        disableMonitor: false,
        hidden: !!blockInfo.hideFromPalette,
        color1: blockInfo.color1 ?? extensionInfo.color1 ?? null,
        color2: blockInfo.color2 ?? extensionInfo.color2 ?? null,
        color3: blockInfo.color3 ?? extensionInfo.color3 ?? null
    };
    if (hasTranslations(translations)) {
        entry.textI18n = makeTextI18n([blockInfo.text], {arguments: {}}, {}, translations, recover);
    }
    return entry;
};

/**
 * 归一化注册 descriptor（getInfo() 返回值）为快照 blocks/menus。
 * @param {object} extensionInfo getInfo() 原始返回值
 * @param {object} [options]
 *   translations: object|null Scratch.translate.setup() 捕获的 {locale: {id: text}} 字典
 * @returns {{extensionId: string|null, menus: object, blocks: Array, errors: Array}}
 *   errors 成员形如 {phase: 'normalize', message: string}；出现任何错误即整个解析 ok:false（spec §6.4）。
 */
export const normalizeExtensionInfo = (extensionInfo, options = {}) => {
    const translations = options.translations ?? null;
    const recover = options.recover ?? null;
    const locale = options.locale ?? 'en';
    const errors = [];

    if (!extensionInfo || typeof extensionInfo !== 'object') {
        errors.push({
            phase: 'normalize',
            message: 'getInfo() 返回 null/非对象'
        });
        return {extensionId: null, menus: {}, blocks: [], errors};
    }

    // vm `_prepareExtensionInfo`：id 必须是 ^[a-z0-9]+$（大小写不敏感）
    if (typeof extensionInfo.id !== 'string' || !/^[a-z0-9]+$/i.test(extensionInfo.id)) {
        errors.push({
            phase: 'normalize',
            message: `Invalid extension id: ${String(extensionInfo.id)}`
        });
        return {extensionId: null, menus: {}, blocks: [], errors};
    }

    let menus;
    try {
        menus = prepareMenus(extensionInfo.menus || {}, translations, recover);
    } catch (e) {
        errors.push({
            phase: 'normalize',
            message: `处理 menus 出错: ${e.message}`
        });
        return {extensionId: extensionInfo.id, menus: {}, blocks: [], errors};
    }

    const blocks = [];
    for (const rawBlock of extensionInfo.blocks || []) {
        let blockInfo;
        try {
            if (rawBlock === '---') {
                continue; // 分隔符：不入快照（README 说明）
            }
            blockInfo = prepareBlockInfo(rawBlock);
            if (blockInfo.blockType === BlockType.XML) {
                continue; // xml 积木：不入快照（README 说明）
            }
            if (blockInfo.blockType === BlockType.LABEL) {
                blocks.push(labelOrButtonEntry('label', blockInfo, extensionInfo, translations, recover, locale));
                continue;
            }
            if (blockInfo.blockType === BlockType.BUTTON) {
                blocks.push(labelOrButtonEntry('button', blockInfo, extensionInfo, translations, recover, locale));
                continue;
            }
            blocks.push(convertBlock(blockInfo, extensionInfo, menus, translations, recover, locale));
        } catch (e) {
            const opcode = blockInfo && blockInfo.opcode ? `（${blockInfo.opcode}）` : '';
            errors.push({
                phase: 'normalize',
                message: `处理积木出错${opcode}: ${e.message}`
            });
        }
    }

    return {
        extensionId: extensionInfo.id,
        menus,
        blocks,
        errors
    };
};