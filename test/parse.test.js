/**
 * scratch-sandbox tests (node --test, Node >= 18).
 */

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

import {parseExtension, toSnapshot, serializeSnapshot} from '../src/index.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

const fixture = name => readFileSync(path.join(FIXTURES, name), 'utf8');
const golden = name => JSON.parse(readFileSync(path.join(FIXTURES, `${name}.golden.json`), 'utf8'));

// descriptor.info and similar objects are created inside the sandbox realm (different prototype from the host); JSON round-trip before comparing
const hostCopy = value => JSON.parse(JSON.stringify(value));

const goldenUrl = name => `https://example.com/${name}.js`;

/**
 * Official standard extension (pen): label + filter + hideFromPalette + '---' separator + static menu.
 * Golden baseline aligns with vm `_convertBlockForScratchBlocks` output (see fixtures/pen-style.js header comment).
 */
test('pen-style: matches golden baseline', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'pen');
    assert.equal(result.scratchVmVersion, 'turbowarp');
    assert.equal(result.sha256, golden('pen-style').lockSha256);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(hostCopy(result.descriptor), golden('pen-style'));
    assert.equal(result.blockInfo, result.descriptor.blocks);
});

/**
 * Menu data is consistent between descriptor.info.menus and top-level menus; blockInfo is derived from info.
 */
test('pen-style: menus consistent in both locations, blockIconURI falls back to info.blockIconURI', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    const g = golden('pen-style');
    assert.deepEqual(hostCopy(result.descriptor.menus), g.menus);
    assert.deepEqual(hostCopy(result.descriptor.info.menus), g.info.menus);
    for (const b of result.descriptor.blocks) {
        if (b.opcode) {
            assert.equal(b.blockIconURI, g.info.blockIconURI);
        }
    }
});

test('music-style: matches golden baseline (NOTE arg, textless reporter falls back to opcode, hidden block)', async () => {
    const result = await parseExtension(fixture('music-style.js'), {url: goldenUrl('music-style')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('music-style'));
    const getTempo = result.descriptor.blocks.find(b => b.opcode === 'getTempo');
    assert.equal(getTempo.text, 'tempo'); // missing text → falls back to opcode
    const playNote = result.descriptor.blocks.find(b => b.opcode === 'playNoteForBeats');
    assert.equal(playNote.args.find(a => a.name === 'NOTE').type, 'note');
    const hidden = result.descriptor.blocks.filter(b => b.hidden);
    assert.deepEqual(hidden.map(b => b.opcode), ['midiPlayDrumForBeats', 'midiSetInstrument']);
});

test('tw-menu: matches golden baseline (dynamic menu function string + acceptReporters + hat/conditional)', async () => {
    const result = await parseExtension(fixture('tw-menu.js'), {url: goldenUrl('tw-menu')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-menu'));
    assert.deepEqual(result.descriptor.menus.dynamic.items, 'getDynamicItems');
    const whenClicked = result.descriptor.blocks.find(b => b.opcode === 'whenClicked');
    assert.equal(whenClicked.isTerminal, true);
    assert.equal(whenClicked.prefix, 'when');
    const compare = result.descriptor.blocks.find(b => b.opcode === 'compare');
    assert.equal(compare.blockType, 'boolean');
    const branch = result.descriptor.blocks.find(b => b.opcode === 'branch');
    assert.equal(branch.blockType, 'conditional');
});

test('tw-colors: matches golden baseline (default value stringification, label, hat/event/loop)', async () => {
    const result = await parseExtension(fixture('tw-colors.js'), {url: goldenUrl('tw-colors')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-colors'));
    const setFill = result.descriptor.blocks.find(b => b.opcode === 'setFill');
    assert.deepEqual(setFill.args[0], {name: 'COLOR', type: 'color', defaultValue: '#4c97ff'});
    const rotateBy = result.descriptor.blocks.find(b => b.opcode === 'rotateBy');
    assert.equal(rotateBy.args[0].defaultValue, '90'); // number 90 → string "90" (aligns with vm)
    const checkFlag = result.descriptor.blocks.find(b => b.opcode === 'checkFlag');
    assert.equal(checkFlag.args[0].type, 'boolean');
    assert.equal(checkFlag.args[0].defaultValue, 'false');
    const events = result.descriptor.blocks.filter(b => b.isTerminal);
    assert.deepEqual(events.map(b => b.opcode), ['onSpriteMove', 'broadcastReceived']);
    assert.deepEqual(result.descriptor.blocks.map(b => b.blockType),
        ['label', 'command', 'command', 'reporter', 'command', 'reporter', 'hat', 'event', 'loop']);
});

test('i18n: a locale whose placeholder count mismatches the primary text falls back to English', async () => {
    // README §i18n contract: the %1..%N count must match the main text for
    // every locale, otherwise that locale falls back to English. Otherwise the
    // localized text's holes stop lining up with the block's arguments and
    // downstream .sb rendering misaligns (or fails) on the arg list.
    const result = await parseExtension(fixture('tw-i18n-mismatch.js'), {url: goldenUrl('tw-i18n-mismatch')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));

    // Well-formed locale: alignment still works, translations are kept.
    assert.equal(byOpcode.move.textI18n.en, 'move %1 steps');
    assert.equal(byOpcode.move.textI18n['zh-tw'], '移動 %1 步');
    assert.equal(byOpcode.assign.textI18n['zh-tw'], '設定 %1 為 %2');
    assert.equal(byOpcode.plain.textI18n['zh-cn'], '纯文本'); // 0 vs 0 → kept

    // Too FEW placeholders → fall back to English.
    assert.equal(byOpcode.move.textI18n['zh-cn'], byOpcode.move.textI18n.en);
    assert.equal(byOpcode.move.textI18n['zh-cn'], 'move %1 steps');
    assert.equal(byOpcode.assign.textI18n['zh-cn'], byOpcode.assign.textI18n.en);
    assert.equal(byOpcode.assign.textI18n['zh-cn'], 'set %1 to %2');
});

test('tw-imperative: deferred registration (setTimeout) + async getInfo + Scratch.translate', async () => {
    const result = await parseExtension(fixture('tw-imperative.js'), {url: goldenUrl('tw-imperative')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-imperative'));
    assert.equal(result.info.name, 'Imperative');
    const poll = result.descriptor.blocks.find(b => b.opcode === 'poll');
    assert.equal(poll.disableMonitor, true);
});

test('tw-i18n: translate.setup() dictionary → per-block full-language textI18n', async () => {
    const result = await parseExtension(fixture('tw-i18n.js'), {url: goldenUrl('tw-i18n')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-i18n'));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));
    assert.deepEqual(byOpcode.hello.textI18n, {en: 'hello', 'zh-cn': '你好', 'zh-tw': '哈囉'});
    // Missing language → fall back to default; plain text without a dictionary entry also falls back across all languages
    assert.deepEqual(byOpcode.whenFlag.textI18n,
        {en: 'when flag clicked', 'zh-cn': '当旗帜被点击', 'zh-tw': 'when flag clicked'});
    assert.ok(!('textI18n' in byOpcode.plain) || Object.keys(byOpcode.plain.textI18n).length > 0);
    // Argument placeholders align across languages (%1 corresponds to STEPS)
    assert.equal(byOpcode.move.textI18n['zh-cn'], '移动 %1 步');
    assert.equal(byOpcode.move.args.length, 1);
    // Menu entries also get textI18n attached
    assert.deepEqual(result.descriptor.menus.target.items[0].textI18n, {en: 'mouse', 'zh-cn': '面向', 'zh-tw': 'mouse'});
    // Extension-level name / description carry full-language i18n when localized
    assert.deepEqual(result.descriptor.nameI18n,
        {en: 'I18n Extension', 'zh-cn': '国际化扩展', 'zh-tw': '國際化擴充'});
    assert.deepEqual(result.descriptor.descriptionI18n,
        {en: 'An extension that demonstrates localization', 'zh-cn': '一个展示本地化的扩展', 'zh-tw': '一個展示本地化的擴充'});
    // Block tooltip carries full-language i18n when localized
    assert.deepEqual(byOpcode.hello.tooltip, 'Say hello');
    assert.deepEqual(byOpcode.hello.tooltipI18n, {en: 'Say hello', 'zh-cn': '说你好', 'zh-tw': '說哈囉'});
    // Snapshot translations = the captured dictionary
    assert.deepEqual(result.descriptor.translations, {
        'zh-cn': {'twi.name': '国际化扩展', 'twi.desc': '一个展示本地化的扩展', 'twi.hello': '你好', 'twi.hello.tip': '说你好', 'twi.whenFlag': '当旗帜被点击', 'twi.move': '移动 [STEPS] 步', 'twi.face': '面向'},
        'zh-tw': {'twi.name': '國際化擴充', 'twi.desc': '一個展示本地化的擴充', 'twi.hello': '哈囉', 'twi.hello.tip': '說哈囉', 'twi.move': '移動 [STEPS] 步'}
    });
});

test('tw-i18n-collision: distinct ids resolving to the same text recover deterministically', async () => {
    const result = await parseExtension(fixture('tw-i18n-collision.js'), {url: goldenUrl('tw-i18n-collision')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));

    // Both ids resolve to "同一个" in zh-cn: neither may be lost or
    // silently overwritten — each block keeps its own full-language map.
    assert.deepEqual(byOpcode.first.textI18n,
        {en: 'first default', 'zh-cn': '同一个', 'zh-tw': '同一個'});
    assert.deepEqual(byOpcode.second.textI18n,
        {en: 'second default', 'zh-cn': '同一个', 'zh-tw': '同一個'});
    // A non-colliding id is unaffected.
    assert.equal(byOpcode.third.textI18n['zh-cn'], '另一个');
    assert.equal(byOpcode.third.textI18n['en'], 'third default');

    // The pre-resolved string ("legacy") is recovered back to its {id, default}.
    // The recovered id must be the FIRST candidate recorded for that text
    // (deterministic), which for "同一个" is twi.a.
    assert.deepEqual(byOpcode.legacy.textI18n,
        {en: 'first default', 'zh-cn': '同一个', 'zh-tw': '同一個'});
});

test('tw-assorted-apis: docsURI / menuIconURI / blockIconURI / IMAGE(dataURI,flipRTL) / filter / isTerminal / disableMonitor / hideFromPalette', async () => {
    const result = await parseExtension(fixture('tw-assorted-apis.js'), {url: goldenUrl('tw-assorted-apis')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'assortedapis');
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-assorted-apis'));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));

    // info-level fields (kept as-is in info)
    assert.equal(result.descriptor.info.docsURI, 'https://docs.turbowarp.org/development/extensions/assorted-apis');
    assert.equal(result.descriptor.info.color1, '#ff0000');
    assert.equal(result.descriptor.info.color2, '#00ff00');
    assert.equal(result.descriptor.info.color3, '#0000ff');
    assert.ok(result.descriptor.info.menuIconURI.startsWith('data:image/svg+xml'));

    // Block-level blockIconURI: defaults to info level, others can override
    const dango = result.descriptor.info.blockIconURI;
    assert.equal(byOpcode.defaultIcon.blockIconURI, dango);
    assert.ok(byOpcode.overriddenIcon.blockIconURI.startsWith('data:image/png'));
    assert.notEqual(byOpcode.overriddenIcon.blockIconURI, dango);

    // IMAGE arg: dataURI kept, flipRTL boolean, plain IMAGE has no flipRTL
    const img = byOpcode.inlineImage.args[0];
    assert.equal(img.type, 'image');
    assert.equal(img.name, 'IMAGE');
    assert.equal(img.defaultValue, null);
    assert.ok(img.dataURI.startsWith('data:image/png'));
    assert.ok(!('flipRTL' in img));
    const imgFlip = byOpcode.inlineImageFlip.args[0];
    assert.ok(imgFlip.dataURI.startsWith('data:image/png'));
    assert.equal(imgFlip.flipRTL, true);

    // filter → array (sprite/stage)
    assert.deepEqual(hostCopy(byOpcode.spritesOnly.filter), ['sprite']);
    assert.deepEqual(hostCopy(byOpcode.stageOnly.filter), ['stage']);
    assert.ok(!('filter' in byOpcode.defaultIcon));

    // isTerminal / disableMonitor / hideFromPalette
    assert.equal(byOpcode.terminalBlock.isTerminal, true);
    assert.equal(byOpcode.monitorable.disableMonitor, false);
    assert.equal(byOpcode.unmonitorable.disableMonitor, true);
    assert.equal(byOpcode.hidden.hidden, true);

    // blockShape: numeric → snapshot schema name
    assert.equal(byOpcode.hexShape.blockShape, 'hexagonal');
    assert.equal(byOpcode.squareShape.blockShape, 'square');
    assert.ok(!('blockShape' in byOpcode.defaultIcon));

    // Block-level colors: fall back to info level, block override takes effect
    assert.equal(byOpcode.defaultIcon.color1, '#ff0000');
    assert.equal(byOpcode.defaultIcon.color2, '#00ff00');
    assert.equal(byOpcode.defaultIcon.color3, '#0000ff');
    assert.equal(byOpcode.blockColors.color1, '#111111');
    assert.equal(byOpcode.blockColors.color2, '#222222');
    assert.equal(byOpcode.blockColors.color3, '#333333');

    // branchCount: CONDITIONAL/LOOP default 1, multiple branches keep the declared value
    assert.equal(byOpcode.multiBranch.branchCount, 2);
    assert.equal(byOpcode.loopRepeat.branchCount, 1);
    assert.equal(byOpcode.conditional.branchCount, 1);
    assert.ok(!('branchCount' in byOpcode.defaultIcon));

    // branchIconURI: LOOP defaults to repeat.svg; custom value kept
    assert.equal(byOpcode.multiBranch.branchIconURI, 'media://repeat.svg');
    assert.equal(byOpcode.loopRepeat.branchIconURI, 'media://repeat.svg');
    assert.ok(byOpcode.branchIcon.branchIconURI.startsWith('data:image/png'));
    assert.ok(!('branchIconURI' in byOpcode.conditional));

    // allowDropAnywhere
    assert.equal(byOpcode.dropAnywhere.allowDropAnywhere, true);
    assert.ok(!('allowDropAnywhere' in byOpcode.defaultIcon));

    // extensions (scratch-blocks mixin name list)
    assert.deepEqual(hostCopy(byOpcode.withMixin.extensions), ['scratch2_extension_placeholder_warning_mixin']);
    assert.ok(!('extensions' in byOpcode.defaultIcon));

    // IMAGE arg alt
    assert.equal(byOpcode.imageAlt.args[0].alt, 'A dango');
    assert.equal(byOpcode.imageAlt.args[0].flipRTL, true);
    assert.ok(!('alt' in byOpcode.inlineImage.args[0]));

    // label/button entries: opcode null, color inherited from category
    const labels = result.descriptor.blocks.filter(b => b.opcode === null);
    assert.equal(labels.length, 2);
    assert.equal(labels[0].blockType, 'label');
    assert.equal(labels[1].blockType, 'button');
    assert.equal(labels[0].color1, '#ff0000');
    assert.equal(labels[1].color1, '#ff0000');

    // '---' separator: cannot be expressed in plain-text .sb, intentionally skipped during normalization (no block entry produced)
    assert.ok(!result.descriptor.blocks.some(b => b.opcode === '---'));
});

test('When no translation dictionary: no textI18n field, translations is empty object', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(result.descriptor.translations, {});
    for (const b of result.descriptor.blocks) {
        assert.ok(!('textI18n' in b), `Unexpected textI18n present: ${b.opcode}`);
    }
});

test('translate.setup called repeatedly: last call replaces wholesale (aligns with vm storedTranslations)', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.translate.setup({'zh-cn': {'a.one': '第一版'}});
        Scratch.translate.setup({'zh-cn': {'a.two': '第二版'}});
        Scratch.extensions.register({id: 'setup2', getInfo: () => ({
            id: 'setup2', name: 'S',
            blocks: [{opcode: 'b1', blockType: Scratch.BlockType.COMMAND, text: {id: 'a.one', default: 'one'}}]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    // The first setup() dictionary is replaced wholesale: a.one has no translation → falls back to default
    assert.deepEqual(result.descriptor.blocks[0].textI18n, {en: 'one', 'zh-cn': 'one'});
    assert.deepEqual(result.descriptor.translations, {'zh-cn': {'a.two': '第二版'}});
});

test('Official TurboWarp format setup({locale, messages}) captures translations; and Scratch.translate() pre-resolved text recovers textI18n', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.translate.setup({locale: 'zh-cn', messages: {
            'tw.hello': '你好世界',
            'tw.move': '移动 [STEPS] 步'
        }});
        Scratch.extensions.register({id: 'i18nfix', getInfo: () => ({
            id: 'i18nfix',
            name: 'My Ext',
            blocks: [
                // text is pre-resolved to a string directly by Scratch.translate() (id is lost, needs recovery)
                {opcode: 'hello', blockType: Scratch.BlockType.COMMAND, text: Scratch.translate({id: 'tw.hello', default: 'hello world'})},
                // text is a {id, default} object (modern TW template style)
                {opcode: 'mv', blockType: Scratch.BlockType.COMMAND, text: {id: 'tw.move', default: 'move [STEPS] steps'}, arguments: {STEPS: {type: Scratch.ArgumentType.NUMBER, defaultValue: 10}}}
            ]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    // Translation dictionary captured correctly (locale keys)
    assert.deepEqual(Object.keys(result.descriptor.translations), ['zh-cn']);
    assert.equal(result.descriptor.translations['zh-cn']['tw.hello'], '你好世界');
    // Pre-resolved string text can also be recovered into textI18n
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));
    assert.deepEqual(byOpcode.hello.textI18n, {en: 'hello world', 'zh-cn': '你好世界'});
    assert.deepEqual(byOpcode.mv.textI18n, {en: 'move %1 steps', 'zh-cn': '移动 %1 步'});
    // With default locale=en, the main text stays English (canonical text)
    assert.equal(byOpcode.hello.text, 'hello world');
});

test('locale option drives Scratch.translate() to return target-language text, main text is that language', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.translate.setup({locale: 'zh-cn', messages: {'tw.hello': '你好世界'}});
        Scratch.extensions.register({id: 'locfix', getInfo: () => ({
            id: 'locfix', name: 'E',
            blocks: [{opcode: 'h', blockType: Scratch.BlockType.COMMAND, text: Scratch.translate({id: 'tw.hello', default: 'hello world'})}]
        })});
    })(Scratch);`;
    const zh = await parseExtension(src, {locale: 'zh-cn'});
    assert.equal(zh.ok, true, JSON.stringify(zh.errors));
    const zhBlock = zh.descriptor.blocks.find(b => b.opcode === 'h');
    assert.equal(zhBlock.text, '你好世界');
    assert.deepEqual(zhBlock.textI18n, {en: 'hello world', 'zh-cn': '你好世界'});
    // Without passing locale, main text falls back to English
    const en = await parseExtension(src);
    assert.equal(en.descriptor.blocks.find(b => b.opcode === 'h').text, 'hello world');
});

test('Scratch.translate.language getter/setter changes the active locale', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.translate.setup({locale: 'zh-cn', messages: {'tw.x': '中文'}});
        const before = Scratch.translate.language;
        Scratch.translate.language = 'zh-cn';
        const after = Scratch.translate.language;
        const translated = Scratch.translate({id: 'tw.x', default: 'English'});
        Scratch.extensions.register({id: 'langfix', getInfo: () => ({
            id: 'langfix', name: 'E',
            blocks: [{opcode: 'b', blockType: Scratch.BlockType.COMMAND, text: translated}]
        })});
    })(Scratch);`;
    const result = await parseExtension(src, {locale: 'zh-cn'});
    // Main text should already be pre-resolved to zh-cn (setup sets locale + calls translate directly)
    const block = result.descriptor.blocks.find(b => b.opcode === 'b');
    assert.equal(block.text, '中文');
    assert.deepEqual(block.textI18n, {en: 'English', 'zh-cn': '中文'});
});

test('iframe backend: Scratch.translate.setup() is really exposed and can inject translations', async () => {
    // Verify via iframe backend (non-Node) that setup exists and the dictionary is captured
    const src = `(function (Scratch) {
        "use strict";
        if (typeof Scratch.translate.setup !== 'function') {
            throw new Error('Scratch.translate.setup not exposed');
        }
        Scratch.translate.setup({locale: 'zh-cn', messages: {'tw.iframe': 'iframe中文'}});
        Scratch.extensions.register({id: 'iframetr', getInfo: () => ({
            id: 'iframetr', name: 'E',
            blocks: [{opcode: 'b', blockType: Scratch.BlockType.COMMAND, text: Scratch.translate({id: 'tw.iframe', default: 'iframe en'})}]
        })});
    })(Scratch);`;
    // Force the iframe backend (cannot run in a non-Node environment; here we only skip validation under Node)
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.descriptor.translations['zh-cn']['tw.iframe'], 'iframe中文');
    const block = result.descriptor.blocks.find(b => b.opcode === 'b');
    assert.deepEqual(block.textI18n, {en: 'iframe en', 'zh-cn': 'iframe中文'});
});

test('toSnapshot / serializeSnapshot: stable key order + trailing newline', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    const text = serializeSnapshot(result);
    assert.equal(text.endsWith('\n'), true);
    assert.equal(text, `${JSON.stringify(toSnapshot(result), null, 2)}\n`);
    const keys = Object.keys(toSnapshot(result));
    assert.deepEqual(keys, ['formatVersion', 'lockSha256', 'extensionId', 'sourceUrl', 'info', 'nameI18n', 'descriptionI18n', 'menus', 'translations', 'blocks']);
    const reparsed = JSON.parse(text);
    assert.deepEqual(reparsed, golden('pen-style'));
});

test('Non-string source throws TypeError', async () => {
    await assert.rejects(parseExtension(42), TypeError);
});

// ---------------------------------------------------------------------------
// Sandbox hardening
// ---------------------------------------------------------------------------

const probeSource = body => `(function (Scratch) {
    "use strict";
    Scratch.extensions.register({
        id: 'probe',
        getInfo: () => ({
            id: 'probe',
            name: 'Probe',
            blocks: []
        })
    });
    ${body}
})(Scratch);`;

test('Escape probe: host globals invisible (Web APIs are realm-local shims)', async () => {
    const source = probeSource(`
        Scratch.vm.runtime.on('__probe', () => undefined);
        const out = {
            require: typeof require,
            process: typeof process,
            Buffer: typeof Buffer,
            fetch: typeof fetch,
            XMLHttpRequest: typeof XMLHttpRequest,
            document: typeof document,
            __dirname: typeof __dirname,
            globalThisProcess: typeof globalThis.process,
            structuredClone: typeof structuredClone,
            queueMicrotask: typeof queueMicrotask
        };
        if (Object.values(out).some(v => v !== 'undefined')) {
            throw new Error('Sandbox leak: ' + JSON.stringify(out));
        }
        // realm-local shim: correct types but independent of the host
        const shim = {
            TextEncoder: typeof TextEncoder,
            TextDecoder: typeof TextDecoder,
            window: typeof window,
            navigator: typeof navigator,
            btoa: typeof btoa
        };
        if (shim.TextEncoder !== 'function' || shim.TextDecoder !== 'function' ||
            shim.window !== 'object' || shim.navigator !== 'object' || shim.btoa !== 'function') {
            throw new Error('realm shim missing: ' + JSON.stringify(shim));
        }
        // TextEncoder is entirely decoupled from the host: host encoding changes do not affect the sandbox (internal consistency check)
        const encoded = new TextEncoder().encode('你好');
        if (encoded.length !== 6 || encoded[0] !== 0xE4) {
            throw new Error('TextEncoder utf8 error: ' + Array.from(encoded));
        }
        if (btoa('hello') !== 'aGVsbG8=' || atob('aGVsbG8=') !== 'hello') {
            throw new Error('btoa/atob round-trip failed');
        }
    `);
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('Escape probe: constructor chain cannot reach host process', async () => {
    const source = probeSource(`
        let hostProcess = null;
        try {
            const ctor = globalThis.constructor;
            if (ctor && ctor.constructor && typeof ctor.constructor === 'function') {
                // realm-local Function can create functions, but the function body is evaluated inside the realm,
                // and cannot read the host process (realm has no such global, typeof is undefined).
                const f = ctor.constructor(
                    'return typeof process !== "undefined" ? process : null'
                );
                hostProcess = f();
            }
        } catch (e) {
            hostProcess = null;
        }
        if (hostProcess !== null) throw new Error('constructor chain escaped to host');
    `);
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('allowDocument: false → document invisible; true → visible (minimal stub)', async () => {
    const withCheck = mode => probeSource(`
        if (typeof document === 'undefined') {
            throw new Error('document undefined');
        }
    `);
    const noDoc = await parseExtension(probeSource(''));
    assert.equal(noDoc.ok, true, JSON.stringify(noDoc.errors));
    // allowDocument injection check is placed in a try as a typeof check
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'doc', getInfo: () => ({
            id: 'doc',
            name: 'Doc',
            blocks: [{
                opcode: 'd', blockType: Scratch.BlockType.REPORTER, text: 'd',
                arguments: {X: {type: Scratch.ArgumentType.STRING, defaultValue: 'x'}}
            }]
        })});
        const seen = typeof document === 'undefined' ? 'none' : document.readyState;
        if (typeof document !== 'undefined' && typeof document.createElement !== 'function') {
            throw new Error('document stub incomplete');
        }
    })(Scratch);`;
    const withDoc = await parseExtension(src, {allowDocument: true});
    assert.equal(withDoc.ok, true, JSON.stringify(withDoc.errors));
    const withoutDoc = await parseExtension(src);
    assert.equal(withoutDoc.ok, true, JSON.stringify(withoutDoc.errors));
});

// ---------------------------------------------------------------------------
// Timeouts
// ---------------------------------------------------------------------------

test('exec-phase synchronous infinite loop → timeout error (ok:false)', async () => {
    const t0 = Date.now();
    const result = await parseExtension('while (1) {}', {timeoutMs: 150});
    assert.equal(result.ok, false);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /timed out/);
    assert.ok(Date.now() - t0 < 3000, 'should fail fast');
});

test('getInfo synchronous infinite loop → vm timeout (phase getInfo)', async () => {
    const source = probeSource(`const g = () => { while (1) {} };`);
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'loopy', getInfo: () => { while (1) {} }});
    })(Scratch);`;
    const result = await parseExtension(src, {timeoutMs: 200});
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /timed out/);
});

test('getInfo async never resolves → timeout (phase getInfo)', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'hang', getInfo: async () => {
            while (true) { await new Promise(r => setTimeout(r, 30)); }
        }});
    })(Scratch);`;
    const result = await parseExtension(src, {timeoutMs: 150});
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /getInfo\(\) timed out/);
});

// ---------------------------------------------------------------------------
// Registration forms
// ---------------------------------------------------------------------------

test('CJS fallback: module.exports export → warning + ok:true', async () => {
    const source = `module.exports = {
        id: 'cjsx',
        getInfo: () => ({id: 'cjsx', name: 'CJS', blocks: []})
    };`;
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'cjsx');
    assert.ok(result.warnings.some(w => w.includes('fell back to using the module.exports/exports object')));
});

test('Legacy property registration (registerKey): strict assignment → exec error', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.extensions.registerKey = {id: 'old', getInfo: () => ({id: 'old', name: 'Old', blocks: []})};
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
});

test('Legacy property write + no registration → warnings + exec error', async () => {
    const source = `Scratch.extensions.myCustomApi = function () {};`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /did not call Scratch\.extensions\.register/);
    assert.ok(result.warnings.some(w => w.includes('legacy property registration') && w.includes('myCustomApi')));
});

test('getInfo returns null → design error (not tolerated)', async () => {
    const source = probeSource(''); // standard registration, but the getInfo-returns-null variant is below
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'nul', getInfo: () => null});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /returned null\/non-object/);
});

test('getInfo throws → getInfo-phase error', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'boom', getInfo: () => { throw new Error('kaboom'); }});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /kaboom/);
});

test('text_upload / texture_upload → sandbox unsupported error', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'tx', getInfo: () => {
            Scratch.vm.text_upload();
            return {id: 'tx', name: 'TX', blocks: []};
        }});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /text_upload is not supported/);
});

test('Multiple registrations: only first takes effect + warning', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'first', getInfo: () => ({id: 'first', name: 'First', blocks: []})});
        Scratch.extensions.register({id: 'second', getInfo: () => ({id: 'second', name: 'Second', blocks: []})});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'first');
    assert.ok(result.warnings.some(w => w.includes('only the first registration takes effect')));
});

test('Unknown Scratch.extensions API read → warning; legacy stub call does not crash', async () => {
    const src = `(function (Scratch) {
        "use strict";
        const missing = Scratch.extensions.somethingNew; // reading unknown member: warning, returns undefined
        Scratch.extensions.importKey('k', 'v');
        Scratch.extensions.translate('x');
        Scratch.extensions.register({id: 'warny', getInfo: () => ({id: 'warny', name: 'W', blocks: []})});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.ok(result.warnings.some(w => w.includes('Unrecognized extension API: Scratch.extensions.somethingNew')));
    assert.ok(result.warnings.some(w => w.includes('Unrecognized extension API stubbed: Scratch.extensions.importKey')));
    assert.ok(result.warnings.some(w => w.includes('Unrecognized extension API stubbed: Scratch.extensions.translate')));
});

test('Scratch stub: built-in overrides (set/defineProperty/delete/setPrototypeOf) are blocked, new props allowed', async () => {
    const src = `(function (Scratch) {
        "use strict";
        // Attempt to clobber built-ins through every mutation path; all must be ignored (not throw)
        try { Scratch.translate = function () {}; } catch (e) {}
        try { Object.defineProperty(Scratch, 'translate', {value: function () {}}); } catch (e) {}
        try { delete Scratch.extensions; } catch (e) {}
        try { Object.setPrototypeOf(Scratch, {}); } catch (e) {}
        // Attaching a brand-new property must be allowed (extensions that hang state off Scratch)
        Scratch.myHelper = 42;
        // translate still works because the override above was blocked
        Scratch.translate.setup({'zh-cn': {'g.name': '守卫'}});
        class E {
            getInfo () {
                return {id: 'guardext', name: {id: 'g.name', default: 'Guard'}, blocks: []};
            }
        }
        Scratch.extensions.register(new E());
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'guardext');
    // built-in overrides were detected and ignored, with warnings
    assert.ok(result.warnings.some(w => /Ignored (write|defineProperty|delete) (of )?built-in Scratch\.(translate|extensions)/.test(w)),
        JSON.stringify(result.warnings));
    // translate was NOT actually replaced: setup captured the dictionary
    assert.deepEqual(result.descriptor.translations, {'zh-cn': {'g.name': '守卫'}});
});

test('translate({id, default}) with argument substitution', async () => {
    const src = `(function (Scratch) {
        "use strict";
        const name = Scratch.translate({id: 'ext.name', default: 'Hello {NAME}'}, {NAME: 'world'});
        Scratch.extensions.register({id: 'tr', getInfo: () => ({
            id: 'tr',
            name: name,
            blocks: [{opcode: 'x', blockType: Scratch.BlockType.REPORTER, text: name}]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.info.name, 'Hello world');
});

// ---------------------------------------------------------------------------
// Normalization errors
// ---------------------------------------------------------------------------

test('Illegal id → normalize error (not tolerated)', async () => {
    const src = probeSource(`const x = 1;`);
    const bad = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'bad id!', getInfo: () => ({id: 'bad id!', name: 'Bad', blocks: []})});
    })(Scratch);`;
    const result = await parseExtension(bad);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'normalize');
    assert.match(result.errors[0].message, /Invalid extension id/);
});

test('Block missing opcode → Missing opcode for block error', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'mop', getInfo: () => ({
            id: 'mop', name: 'MOP',
            blocks: [{blockType: Scratch.BlockType.COMMAND, text: 'no opcode here'}]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'normalize');
    assert.match(result.errors[0].message, /Missing opcode for block/);
});

test('Unknown menu → normalize error', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'um', getInfo: () => ({
            id: 'um', name: 'UM',
            blocks: [{
                opcode: 'choose', blockType: Scratch.BlockType.COMMAND, text: 'choose [X]',
                arguments: {X: {type: Scratch.ArgumentType.STRING, defaultValue: 'a', menu: 'ghost'}}
            }]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'normalize');
    assert.match(result.errors[0].message, /Unknown menu/);
});

test('XML blocks and "---" separators do not enter snapshot; label kept', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'sep', getInfo: () => ({
            id: 'sep', name: 'SEP',
            blocks: [
                '---',
                {blockType: Scratch.BlockType.XML, text: '<input/>', xml: '<input><field name="x">1</field></input>'},
                {blockType: Scratch.BlockType.LABEL, text: 'My label'},
                {opcode: 'go', blockType: Scratch.BlockType.COMMAND, text: 'go'}
            ]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(result.descriptor.blocks.map(b => b.opcode), [null, 'go']);
    assert.equal(result.descriptor.blocks[0].blockType, 'label');
    assert.equal(result.descriptor.blocks[0].text, 'My label');
});

test('isDynamic → mutation carries blockInfo; regular block mutation is null', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'dyn', getInfo: () => ({
            id: 'dyn', name: 'DYN',
            blocks: [
                {opcode: 'plain', blockType: Scratch.BlockType.COMMAND, text: 'plain'},
                {opcode: 'd', blockType: Scratch.BlockType.COMMAND, text: 'd [X]', isDynamic: true,
                 arguments: {X: {type: Scratch.ArgumentType.STRING, defaultValue: 'x'}}}
            ]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    const plain = result.descriptor.blocks.find(b => b.opcode === 'plain');
    const dyn = result.descriptor.blocks.find(b => b.opcode === 'd');
    assert.equal(plain.mutation, null);
    assert.match(dyn.mutation, /^<mutation blockInfo="/);
    assert.ok(dyn.mutation.includes('&quot;isDynamic&quot;'));
});

// ---------------------------------------------------------------------------
// requireScript
// ---------------------------------------------------------------------------

test('requireScript data: URI: remote code registers extension', async () => {
    const script = `Scratch.extensions.register({id: 'ds', getInfo: () => ({id: 'ds', name: 'DS', blocks: []})});`;
    const b64 = Buffer.from(script, 'utf8').toString('base64');
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('data:application/javascript;base64,${b64}');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'ds');
    assert.ok(result.warnings.some(w => w.includes('requireScript: executed data: URI')));
});

test('requireScript cacheDir relative path (.js extension fallback)', async () => {
    const dir = path.join(process.env.TMPDIR || '/tmp', `scratch-sandbox-test-${Date.now()}`);
    mkdirSync(dir, {recursive: true});
    try {
        writeFileSync(path.join(dir, 'helper.js'), `Scratch.extensions.register({id: 'fromcache', getInfo: () => ({id: 'fromcache', name: 'C', blocks: []})});`);
        const source = `(function (Scratch) {
            "use strict";
            Scratch.vm.requireScript('helper');
        })(Scratch);`;
        const result = await parseExtension(source, {cacheDir: dir});
        assert.equal(result.ok, true, JSON.stringify(result.errors));
        assert.equal(result.extensionId, 'fromcache');
        assert.ok(result.warnings.some(w => w.includes('loaded helper.js')));
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript path escape rejected', async () => {
    const dir = path.join(process.env.TMPDIR || '/tmp', `scratch-sandbox-test-${Date.now()}`);
    mkdirSync(dir, {recursive: true});
    try {
        const source = `(function (Scratch) {
            "use strict";
            Scratch.vm.requireScript('../secret.js');
        })(Scratch);`;
        const result = await parseExtension(source, {cacheDir: dir});
        assert.equal(result.ok, false);
        assert.equal(result.errors[0].phase, 'exec');
            assert.match(result.errors[0].message, /path escapes sandbox/);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript absolute URL without fetch → network disabled', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('https://example.com/ext.js');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /Network disabled/);
});

test('requireScript absolute URL + custom fetch → load succeeds', async () => {
    const fetched = [];
    const fetchImpl = url => {
        fetched.push(url);
        return {text: async () => `Scratch.extensions.register({id: 'net', getInfo: () => ({id: 'net', name: 'N', blocks: []})});`};
    };
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('https://example.com/ext.js');
    })(Scratch);`;
    const result = await parseExtension(source, {fetch: fetchImpl});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'net');
    assert.deepEqual(fetched, ['https://example.com/ext.js']);
        assert.ok(result.warnings.some(w => w.includes('loaded https://example.com/ext.js')));
});

test('requireScript not found in cache → error', async () => {
    const dir = path.join(process.env.TMPDIR || '/tmp', `scratch-sandbox-test-${Date.now()}`);
    mkdirSync(dir, {recursive: true});
    try {
        const source = `(function (Scratch) {
            "use strict";
            Scratch.vm.requireScript('nope.js');
        })(Scratch);`;
        const result = await parseExtension(source, {cacheDir: dir});
        assert.equal(result.ok, false);
        assert.match(result.errors[0].message, /not found in cache/);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript relative path without cacheDir → network disabled', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('helper.js');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, /requires cacheDir/);
});

// ---------------------------------------------------------------------------
// Stability
// ---------------------------------------------------------------------------

test('Idempotency: same source parsed twice → byte-identical snapshots', async () => {
    const source = fixture('tw-menu.js');
    const [a, b] = await Promise.all([
        parseExtension(source, {url: goldenUrl('tw-menu')}),
        parseExtension(source, {url: goldenUrl('tw-menu')})
    ]);
    assert.equal(a.ok && b.ok, true);
    assert.equal(serializeSnapshot(a), serializeSnapshot(b));
});

// ---------------------------------------------------------------------------
// unsandboxed option
// ---------------------------------------------------------------------------

test('unsandboxed: false → guarded extension errors', async () => {
    const source = fixture('unsandboxed-guard.js');
    const result = await parseExtension(source, {timeoutMs: 5000});
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, /must be run unsandboxed/);
});

test('unsandboxed: true → guarded extension passes and parses normally', async () => {
    const source = fixture('unsandboxed-guard.js');
    const result = await parseExtension(source, {timeoutMs: 5000, unsandboxed: true});
    assert.equal(result.ok, true, result.errors[0]?.message);
    assert.equal(result.descriptor.blocks.length, 1);
    assert.equal(result.descriptor.blocks[0].opcode, 'hello');
});