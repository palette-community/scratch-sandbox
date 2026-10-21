/**
 * BlockInfo normalization logic (reference: TurboWarp scratch-vm, upstream MPL-2.0).
 *
 * Authoritative implementation references:
 * - TurboWarp/scratch-vm commit c4823421 ("Fix toggleScript confusion when block ID is reused across targets (#347)")
 *   - `src/extension-support/extension-manager.js` `_prepareExtensionInfo` / `_prepareBlockInfo` / `_prepareMenuInfo`
 *   - `src/engine/runtime.js` `_convertBlockForScratchBlocks` / `_convertPlaceholders`
 *   - `src/util/maybe-format-message.js` (simplified, no format-message dependency; see below)
 *
 * Consistency with vm & intentional differences (all documented in README):
 * 1. Placeholder numbering: vm renumbers from %1 by "output line" (and starts from %3 when a block icon is present);
 *    this snapshot numbers the full text continuously %1..%N, with args[] in the same order, ensuring args[i] ↔ %(i+1).
 * 2. defaultValue matches vm: `String(maybeFormatMessage(...))` (number 10 outputs as "10").
 * 3. blockType / arg type output in kebab-case: vm's internal value 'Boolean' outputs as 'boolean', others as-is.
 * 4. '---' separators and XML blocks do not enter the snapshot (cannot be expressed in plain-text .sb); label/button are kept.
 * 5. Design errors (missing opcode, unknown menu, getInfo returns null, etc.) are not tolerated per spec §6.4: recorded as normalize error.
 */

/**
 * Aligns with vm `src/extension-support/block-type.js` constant values (injected by realms/base.js on the sandbox side).
 * Note: the public constants required by spec do not include BUTTON/XML; these are used here only for normalization recognition.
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
 * Aligns with vm `src/extension-support/argument-type.js` (only the spec §6.2 list).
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
 * Aligns with TW `src/extension-support/tw-block-shape.js`:
 * enum values = ScratchBlocksConstants.OUTPUT_SHAPE_* (HEXAGONAL=1, ROUND=2, SQUARE=3).
 * In vm, `blockInfo.blockShape` is assigned as-is to blockJSON.outputShape; this snapshot outputs the normalized name.
 */
const BlockShape = Object.freeze({
    HEXAGONAL: 1,
    ROUND: 2,
    SQUARE: 3
});

/** blockShape numeric value → snapshot schema name ('hexagonal'|'round'|'square'); unknown values return null */
const schemaBlockShape = value => {
    if (value === BlockShape.HEXAGONAL) return 'hexagonal';
    if (value === BlockShape.ROUND) return 'round';
    if (value === BlockShape.SQUARE) return 'square';
    return null;
};

/**
 * Defaults from vm `_prepareBlockInfo` (extension-manager.js).
 */
const DEFAULT_BLOCK_INFO = Object.freeze({
    blockType: BlockType.COMMAND,
    terminal: false,
    blockAllThreads: false,
    arguments: {}
});

/**
 * Simplified maybe-format-message (no format-message dependency; without translation, format-message
 * returns default for {id, default}, which is reproduced equivalently here; when args exist, replace {placeholders}).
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
 * Snapshot-embedded full-language translations: the Scratch.translate.setup() dictionary is
 * {locale: {id: text}}, and the matching rule aligns with vm tw-l10n.js / format-message: explicit
 * message.id, otherwise generateId `_${default}`; on miss, fall back to default. A block's text may be
 * a {id, default} object (modern TW template style) or a string.
 */
const hasTranslations = translations =>
    translations !== null && translations !== undefined &&
    typeof translations === 'object' && Object.keys(translations).length > 0;

const localeText = (maybeMessage, locale, translations, recover) => {
    let message = maybeMessage;
    // Recover text pre-resolved to a string by Scratch.translate(): reverse-lookup {id, default} from the resolved text in the active locale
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
 * vm internal blockType name → snapshot schema name (§4: hat|command|reporter|boolean|conditional|loop|event|label).
 */
const schemaBlockType = type => {
    if (type === BlockType.BOOLEAN) return 'boolean';
    return type;
};

/**
 * vm internal argument type → snapshot schema name (§4: string|number|boolean|angle|color|matrix|note|image).
 */
const schemaArgType = type => {
    if (type === ArgumentType.BOOLEAN) return 'boolean';
    return type;
};

/**
 * Aligns with vm `_prepareMenuInfo`: short format (no items key) is normalized to {items}; when items is
 * a function-name string it is kept as-is. When the translation dictionary is non-empty, entries of the
 * form {text, value} get a textI18n appended (all languages).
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
 * Aligns with vm `_prepareBlockInfo` (extension-manager.js): merges defaults with text fallback.
 * @param {object} rawBlock A single block entry in the registered descriptor
 * @returns {object} blockInfo consistent with vm (defaults to command, etc.)
 */
const prepareBlockInfo = rawBlock => {
    if (!rawBlock || typeof rawBlock !== 'object') {
        throw new Error('Block entry is not an object');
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
        // vm: the default branch throws 'Missing opcode for block' (EVENT/BUTTON/LABEL/XML branches allow no opcode)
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
 * Resolved text lines → (text, args): aligns with vm `_convertPlaceholders` [X]→%N conversion.
 * Argument slots are numbered sequentially in order of appearance; line-trailing arg-value lines
 * (joined by '\\n') are not split for now (README diff #1).
 */
const convertLinesToEntry = (resolvedLines, blockInfo, menus, translations, recover) => {
    const args = [];
    let text = '';
    for (let i = 0; i < resolvedLines.length; i++) {
        const lineText = resolvedLines[i];
        if (typeof lineText !== 'string') {
            throw new Error(`Block text is not a string: ${JSON.stringify(lineText)}`);
        }
        const converted = lineText.replace(/\[(.+?)]/g, (match, placeholder) => {
            const argInfo = (blockInfo.arguments && blockInfo.arguments[placeholder]) || {};
            if (argInfo.type === ArgumentType.IMAGE) {
                // vm: field_image, no defaultValue, but keep dataURI / flipRTL / alt (aligns with TW assorted-apis)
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
                    throw new Error(`Unknown menu: ${argInfo.menu}`);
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
            if (
                typeof argInfo.defaultValue === "string" &&
                hasTranslations(translations) &&
                recover &&
                recover[argInfo.defaultValue]
            ) {
                const id = recover[argInfo.defaultValue].id;
                const i18n = {};
                let any = false;
                for (const locale of ["en", ...Object.keys(translations)]) {
                    const lm = translations[locale];
                    if (lm && Object.prototype.hasOwnProperty.call(lm, id)) {
                        i18n[locale] = String(lm[id]);
                        any = true;
                    } else {
                        i18n[locale] = defaultValue;
                    }
                }
                if (any) arg.defaultValueI18n = i18n;
            }
            args.push(arg);
            return `%${args.length}`;
        });
        text += (i > 0 ? '\n' : '') + converted;
    }
    return {text, args};
};

/**
 * All-language translation = {'en', ...dictionary languages} → the converted block text under that language.
 * Placeholders are structural; [X] conversion is identical across languages → %N numbering stays strictly
 * aligned with the main text/args.
 */
const makeTextI18n = (textLines, blockInfo, menus, translations, recover) => {
    if (!hasTranslations(translations)) {
        return null;
    }
    const locales = new Set(['en', ...Object.keys(translations)]);
    const i18n = {};
    let primaryPlaceholderCount = null;
    for (const locale of locales) {
        const resolved = resolveLines(textLines, translations, locale, recover);
        const entry = convertLinesToEntry(resolved, blockInfo, menus, translations, recover);
        // README contract: every locale's %1..%N count must match the primary
        // (English) text, otherwise that locale falls back to English. A
        // translation that drops or adds a placeholder ships text whose holes
        // no longer line up with the arguments — downstream .sb rendering
        // misaligns or fails outright.
        const placeholderCount = (entry.text.match(/%\d+/g) || []).length;
        if (locale === 'en') {
            primaryPlaceholderCount = placeholderCount;
            i18n[locale] = entry.text;
        } else if (placeholderCount === primaryPlaceholderCount) {
            i18n[locale] = entry.text;
        } else {
            i18n[locale] = i18n.en;
        }
    }
    return i18n;
};

/**
 * Aligns with vm `_convertBlockForScratchBlocks` + `_convertPlaceholders` argument/text normalization.
 * Differences are noted in the file header comment (continuous numbering, text lines joined by '\\n').
 */
const convertBlock = (blockInfo, extensionInfo, menus, translations, recover, locale) => {
    const blockType = schemaBlockType(blockInfo.blockType);
    const isHatOrEvent = blockInfo.blockType === BlockType.HAT || blockInfo.blockType === BlockType.EVENT;

    if (blockInfo.blockType !== BlockType.EVENT && !blockInfo.opcode) {
        throw new Error('Missing opcode for block');
    }

    const textLines = Array.isArray(blockInfo.text) ? blockInfo.text : [blockInfo.text];
    const resolved = resolveLines(textLines, translations, locale, recover);
    const {text, args} = convertLinesToEntry(resolved, blockInfo, menus, translations, recover);

    // vm: blockInfo.blockIconURI || categoryInfo.blockIconURI (category is the info top level)
    const iconURI = blockInfo.blockIconURI || extensionInfo.blockIconURI || null;
    // vm: blockInfo.colorX ?? categoryInfo.colorX（runtime.js `_convertBlockForScratchBlocks`）
    const color1 = blockInfo.color1 ?? extensionInfo.color1 ?? null;
    const color2 = blockInfo.color2 ?? extensionInfo.color2 ?? null;
    const color3 = blockInfo.color3 ?? extensionInfo.color3 ?? null;
    // vm: only isDynamic blocks generate a mutation (empty string means none)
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
    // vm: CONDITIONAL/LOOP branch slot count, default 1 (blockInfo.branchCount || 1)
    if (blockInfo.blockType === BlockType.CONDITIONAL || blockInfo.blockType === BlockType.LOOP) {
        const branchCount = Number(blockInfo.branchCount);
        entry.branchCount = (!Number.isNaN(branchCount) && branchCount !== 0) ? branchCount : 1;
    }
    // vm: LOOP bottom-right icon, default media://repeat.svg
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
    // vm: blockInfo.tooltip is localized via formatMessage (_convertBlockForScratchBlocks)
    if (blockInfo.tooltip !== undefined && blockInfo.tooltip !== null) {
        const tooltipI18n = makeTextI18n([blockInfo.tooltip], blockInfo, menus, translations, recover);
        if (tooltipI18n !== null) {
            entry.tooltip = String(localeText(blockInfo.tooltip, locale, translations, recover));
            entry.tooltipI18n = tooltipI18n;
        }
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
 * Normalize the registered descriptor (getInfo() return value) into snapshot blocks/menus.
 * @param {object} extensionInfo The raw getInfo() return value
 * @param {object} [options]
 *   translations: object|null The {locale: {id: text}} dictionary captured by Scratch.translate.setup()
 * @returns {{extensionId: string|null, menus: object, blocks: Array, errors: Array}}
 *   error members are of the form {phase: 'normalize', message: string}; any error makes the whole parse
 *   ok:false (spec §6.4).
 */
export const normalizeExtensionInfo = (extensionInfo, options = {}) => {
    const translations = options.translations ?? null;
    const recover = options.recover ?? null;
    const locale = options.locale ?? 'en';
    const errors = [];

    if (!extensionInfo || typeof extensionInfo !== 'object') {
        errors.push({
            phase: 'normalize',
            message: 'getInfo() returned null/non-object'
        });
        return {extensionId: null, menus: {}, blocks: [], errors};
    }

    // vm `_prepareExtensionInfo`: id must match ^[a-z0-9]+$ (case-insensitive)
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
            message: `Error processing menus: ${e.message}`
        });
        return {extensionId: extensionInfo.id, menus: {}, blocks: [], errors};
    }

    // vm: info.name / info.description are localized via formatMessage (_prepareExtensionInfo)
    // A non-string (number, boolean, {id} without default, array...) makes
    // makeTextI18n throw; the blocks loop below is individually guarded, so
    // these must be too — otherwise the error escapes normalizeExtensionInfo
    // and breaks the "errors converge into ok:false + errors[]" contract.
    let nameI18n = null;
    let descriptionI18n = null;
    if (extensionInfo.name !== undefined && extensionInfo.name !== null) {
        try {
            nameI18n = makeTextI18n([extensionInfo.name], {arguments: {}}, {}, translations, recover);
        } catch (e) {
            errors.push({phase: 'normalize', message: `Error processing name: ${e.message}`});
        }
    }
    if (extensionInfo.description !== undefined && extensionInfo.description !== null) {
        try {
            descriptionI18n = makeTextI18n([extensionInfo.description], {arguments: {}}, {}, translations, recover);
        } catch (e) {
            errors.push({phase: 'normalize', message: `Error processing description: ${e.message}`});
        }
    }

    // A non-array `blocks` ({} / 5 / "x") would throw "is not iterable" out of
    // the public API; report it like any other normalize error instead.
    const rawBlocks = extensionInfo.blocks;
    if (rawBlocks !== undefined && rawBlocks !== null && !Array.isArray(rawBlocks)) {
        errors.push({
            phase: 'normalize',
            message: `blocks must be an array, got ${typeof rawBlocks}`
        });
        return {
            extensionId: extensionInfo.id,
            menus,
            blocks: [],
            errors,
            ...(nameI18n ? {nameI18n} : {}),
            ...(descriptionI18n ? {descriptionI18n} : {}),
        };
    }

    const blocks = [];
    for (const rawBlock of rawBlocks || []) {
        let blockInfo;
        try {
            if (rawBlock === '---') {
                continue; // separator: not included in the snapshot (per README)
            }
            blockInfo = prepareBlockInfo(rawBlock);
            if (blockInfo.blockType === BlockType.XML) {
                continue; // xml block: not included in the snapshot (per README)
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
            const opcode = blockInfo && blockInfo.opcode ? `(${blockInfo.opcode})` : '';
            errors.push({
                phase: 'normalize',
                message: `Error processing block${opcode}: ${e.message}`
            });
        }
    }

    return {
        extensionId: extensionInfo.id,
        menus,
        blocks,
        errors,
        ...(nameI18n ? {nameI18n} : {}),
        ...(descriptionI18n ? {descriptionI18n} : {})
    };
};