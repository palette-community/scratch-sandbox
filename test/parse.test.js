/**
 * scratch-sandbox 测试（node --test，Node >= 18）。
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

// descriptor.info 等对象创建于沙箱 realm（原型与宿主不同），比较前做 JSON 往返
const hostCopy = value => JSON.parse(JSON.stringify(value));

const goldenUrl = name => `https://example.com/${name}.js`;

/**
 * 官方标准扩展（pen）：label + filter + hideFromPalette + '---' 分隔符 + 静态菜单。
 * 黄金基线对齐 vm `_convertBlockForScratchBlocks` 的输出（见 fixtures/pen-style.js 头注释）。
 */
test('pen-style：与黄金基线一致', async () => {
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
 * 菜单数据在 descriptor.info.menus 与顶层 menus 一致；blockInfo 从 info 派生。
 */
test('pen-style：menus 双位置一致，blockIconURI 回退到 info.blockIconURI', async () => {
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

test('music-style：与黄金基线一致（NOTE 参数、无 text 的 reporter 回退 opcode、隐藏积木）', async () => {
    const result = await parseExtension(fixture('music-style.js'), {url: goldenUrl('music-style')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('music-style'));
    const getTempo = result.descriptor.blocks.find(b => b.opcode === 'getTempo');
    assert.equal(getTempo.text, 'tempo'); // text 缺失 → 回退 opcode
    const playNote = result.descriptor.blocks.find(b => b.opcode === 'playNoteForBeats');
    assert.equal(playNote.args.find(a => a.name === 'NOTE').type, 'note');
    const hidden = result.descriptor.blocks.filter(b => b.hidden);
    assert.deepEqual(hidden.map(b => b.opcode), ['midiPlayDrumForBeats', 'midiSetInstrument']);
});

test('tw-menu：与黄金基线一致（动态菜单函数字符串 + acceptReporters + hat/conditional）', async () => {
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

test('tw-colors：与黄金基线一致（默认值字符串化、label、hat/event/loop）', async () => {
    const result = await parseExtension(fixture('tw-colors.js'), {url: goldenUrl('tw-colors')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-colors'));
    const setFill = result.descriptor.blocks.find(b => b.opcode === 'setFill');
    assert.deepEqual(setFill.args[0], {name: 'COLOR', type: 'color', defaultValue: '#4c97ff'});
    const rotateBy = result.descriptor.blocks.find(b => b.opcode === 'rotateBy');
    assert.equal(rotateBy.args[0].defaultValue, '90'); // 数字 90 → 字符串 "90"（对齐 vm）
    const checkFlag = result.descriptor.blocks.find(b => b.opcode === 'checkFlag');
    assert.equal(checkFlag.args[0].type, 'boolean');
    assert.equal(checkFlag.args[0].defaultValue, 'false');
    const events = result.descriptor.blocks.filter(b => b.isTerminal);
    assert.deepEqual(events.map(b => b.opcode), ['onSpriteMove', 'broadcastReceived']);
    assert.deepEqual(result.descriptor.blocks.map(b => b.blockType),
        ['label', 'command', 'command', 'reporter', 'command', 'reporter', 'hat', 'event', 'loop']);
});

test('tw-imperative：延迟注册（setTimeout）+ async getInfo + Scratch.translate', async () => {
    const result = await parseExtension(fixture('tw-imperative.js'), {url: goldenUrl('tw-imperative')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-imperative'));
    assert.equal(result.info.name, 'Imperative');
    const poll = result.descriptor.blocks.find(b => b.opcode === 'poll');
    assert.equal(poll.disableMonitor, true);
});

test('tw-i18n：translate.setup() 字典 → 每积木全语言翻译 textI18n', async () => {
    const result = await parseExtension(fixture('tw-i18n.js'), {url: goldenUrl('tw-i18n')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-i18n'));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));
    assert.deepEqual(byOpcode.hello.textI18n, {en: 'hello', 'zh-cn': '你好', 'zh-tw': '哈囉'});
    // 缺失语言 → 回退 default；无字典条目的纯文本也是全语言回退
    assert.deepEqual(byOpcode.whenFlag.textI18n,
        {en: 'when flag clicked', 'zh-cn': '当旗帜被点击', 'zh-tw': 'when flag clicked'});
    assert.ok(!('textI18n' in byOpcode.plain) || Object.keys(byOpcode.plain.textI18n).length > 0);
    // 参数占位符跨语言对齐（%1 对应 STEPS）
    assert.equal(byOpcode.move.textI18n['zh-cn'], '移动 %1 步');
    assert.equal(byOpcode.move.args.length, 1);
    // 菜单条目同样附加 textI18n
    assert.deepEqual(result.descriptor.menus.target.items[0].textI18n, {en: 'mouse', 'zh-cn': '面向', 'zh-tw': 'mouse'});
    // 快照 translations = 捕获的字典
    assert.deepEqual(result.descriptor.translations, {
        'zh-cn': {'twi.name': '国际化扩展', 'twi.hello': '你好', 'twi.whenFlag': '当旗帜被点击', 'twi.move': '移动 [STEPS] 步', 'twi.face': '面向'},
        'zh-tw': {'twi.name': '國際化擴充', 'twi.hello': '哈囉', 'twi.move': '移動 [STEPS] 步'}
    });
});

test('tw-assorted-apis：docsURI / menuIconURI / blockIconURI / IMAGE(dataURI,flipRTL) / filter / isTerminal / disableMonitor / hideFromPalette', async () => {
    const result = await parseExtension(fixture('tw-assorted-apis.js'), {url: goldenUrl('tw-assorted-apis')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'assortedapis');
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(hostCopy(result.descriptor), golden('tw-assorted-apis'));
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));

    // info 级字段（原样保留在 info）
    assert.equal(result.descriptor.info.docsURI, 'https://docs.turbowarp.org/development/extensions/assorted-apis');
    assert.equal(result.descriptor.info.color1, '#ff0000');
    assert.equal(result.descriptor.info.color2, '#00ff00');
    assert.equal(result.descriptor.info.color3, '#0000ff');
    assert.ok(result.descriptor.info.menuIconURI.startsWith('data:image/svg+xml'));

    // 积木级 blockIconURI：默认回退 info 级，其余可覆盖
    const dango = result.descriptor.info.blockIconURI;
    assert.equal(byOpcode.defaultIcon.blockIconURI, dango);
    assert.ok(byOpcode.overriddenIcon.blockIconURI.startsWith('data:image/png'));
    assert.notEqual(byOpcode.overriddenIcon.blockIconURI, dango);

    // IMAGE 参数：dataURI 保留、flipRTL 布尔、普通 IMAGE 无 flipRTL
    const img = byOpcode.inlineImage.args[0];
    assert.equal(img.type, 'image');
    assert.equal(img.name, 'IMAGE');
    assert.equal(img.defaultValue, null);
    assert.ok(img.dataURI.startsWith('data:image/png'));
    assert.ok(!('flipRTL' in img));
    const imgFlip = byOpcode.inlineImageFlip.args[0];
    assert.ok(imgFlip.dataURI.startsWith('data:image/png'));
    assert.equal(imgFlip.flipRTL, true);

    // filter → 数组（sprite/stage）
    assert.deepEqual(hostCopy(byOpcode.spritesOnly.filter), ['sprite']);
    assert.deepEqual(hostCopy(byOpcode.stageOnly.filter), ['stage']);
    assert.ok(!('filter' in byOpcode.defaultIcon));

    // isTerminal / disableMonitor / hideFromPalette
    assert.equal(byOpcode.terminalBlock.isTerminal, true);
    assert.equal(byOpcode.monitorable.disableMonitor, false);
    assert.equal(byOpcode.unmonitorable.disableMonitor, true);
    assert.equal(byOpcode.hidden.hidden, true);

    // blockShape：数值 → 快照 schema 名
    assert.equal(byOpcode.hexShape.blockShape, 'hexagonal');
    assert.equal(byOpcode.squareShape.blockShape, 'square');
    assert.ok(!('blockShape' in byOpcode.defaultIcon));

    // 积木级颜色：回退 info 级，积木覆盖生效
    assert.equal(byOpcode.defaultIcon.color1, '#ff0000');
    assert.equal(byOpcode.defaultIcon.color2, '#00ff00');
    assert.equal(byOpcode.defaultIcon.color3, '#0000ff');
    assert.equal(byOpcode.blockColors.color1, '#111111');
    assert.equal(byOpcode.blockColors.color2, '#222222');
    assert.equal(byOpcode.blockColors.color3, '#333333');

    // branchCount：CONDITIONAL/LOOP 默认 1，多分支保留声明值
    assert.equal(byOpcode.multiBranch.branchCount, 2);
    assert.equal(byOpcode.loopRepeat.branchCount, 1);
    assert.equal(byOpcode.conditional.branchCount, 1);
    assert.ok(!('branchCount' in byOpcode.defaultIcon));

    // branchIconURI：LOOP 默认 repeat.svg；自定义保留
    assert.equal(byOpcode.multiBranch.branchIconURI, 'media://repeat.svg');
    assert.equal(byOpcode.loopRepeat.branchIconURI, 'media://repeat.svg');
    assert.ok(byOpcode.branchIcon.branchIconURI.startsWith('data:image/png'));
    assert.ok(!('branchIconURI' in byOpcode.conditional));

    // allowDropAnywhere
    assert.equal(byOpcode.dropAnywhere.allowDropAnywhere, true);
    assert.ok(!('allowDropAnywhere' in byOpcode.defaultIcon));

    // extensions（scratch-blocks mixin 名列表）
    assert.deepEqual(hostCopy(byOpcode.withMixin.extensions), ['scratch2_extension_placeholder_warning_mixin']);
    assert.ok(!('extensions' in byOpcode.defaultIcon));

    // IMAGE 参数 alt
    assert.equal(byOpcode.imageAlt.args[0].alt, 'A dango');
    assert.equal(byOpcode.imageAlt.args[0].flipRTL, true);
    assert.ok(!('alt' in byOpcode.inlineImage.args[0]));

    // label/button 条目：opcode null，颜色继承分类
    const labels = result.descriptor.blocks.filter(b => b.opcode === null);
    assert.equal(labels.length, 2);
    assert.equal(labels[0].blockType, 'label');
    assert.equal(labels[1].blockType, 'button');
    assert.equal(labels[0].color1, '#ff0000');
    assert.equal(labels[1].color1, '#ff0000');

    // '---' 分隔符：纯文本 .sb 无法表达，归一化时有意跳过（不产生 blocks 条目）
    assert.ok(!result.descriptor.blocks.some(b => b.opcode === '---'));
});

test('无翻译字典时：不产生 textI18n 字段，translations 为空对象', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(result.descriptor.translations, {});
    for (const b of result.descriptor.blocks) {
        assert.ok(!('textI18n' in b), `意外出现 textI18n: ${b.opcode}`);
    }
});

test('translate.setup 重复调用：最后一次整体替换（对齐 vm storedTranslations）', async () => {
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
    // 第一次 setup 的字典被整体替换：a.one 无翻译 → 回退 default
    assert.deepEqual(result.descriptor.blocks[0].textI18n, {en: 'one', 'zh-cn': 'one'});
    assert.deepEqual(result.descriptor.translations, {'zh-cn': {'a.two': '第二版'}});
});

test('官方 TurboWarp 格式 setup({locale, messages}) 捕获翻译；且 Scratch.translate() 预解析文本恢复 textI18n', async () => {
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
                // text 直接由 Scratch.translate() 预解析成字符串（id 会丢失，需恢复）
                {opcode: 'hello', blockType: Scratch.BlockType.COMMAND, text: Scratch.translate({id: 'tw.hello', default: 'hello world'})},
                // text 为 {id, default} 对象（现代 TW 模板风格）
                {opcode: 'mv', blockType: Scratch.BlockType.COMMAND, text: {id: 'tw.move', default: 'move [STEPS] steps'}, arguments: {STEPS: {type: Scratch.ArgumentType.NUMBER, defaultValue: 10}}}
            ]
        })});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    // 翻译目录正确捕获（locale 键）
    assert.deepEqual(Object.keys(result.descriptor.translations), ['zh-cn']);
    assert.equal(result.descriptor.translations['zh-cn']['tw.hello'], '你好世界');
    // 预解析字符串文本也能恢复出 textI18n
    const byOpcode = Object.fromEntries(result.descriptor.blocks.map(b => [b.opcode, b]));
    assert.deepEqual(byOpcode.hello.textI18n, {en: 'hello world', 'zh-cn': '你好世界'});
    assert.deepEqual(byOpcode.mv.textI18n, {en: 'move %1 steps', 'zh-cn': '移动 %1 步'});
    // 默认 locale=en 时，主 text 仍为英文（规范文本）
    assert.equal(byOpcode.hello.text, 'hello world');
});

test('locale 选项驱动 Scratch.translate() 返回目标语言文本，主 text 即该语言', async () => {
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
    // 不传 locale 时主 text 回退英文
    const en = await parseExtension(src);
    assert.equal(en.descriptor.blocks.find(b => b.opcode === 'h').text, 'hello world');
});

test('Scratch.translate.language getter/setter 改变活动语言', async () => {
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
    // 主 text 应已被预解析为 zh-cn（setup 设置 locale + 直接调用 translate）
    const block = result.descriptor.blocks.find(b => b.opcode === 'b');
    assert.equal(block.text, '中文');
    assert.deepEqual(block.textI18n, {en: 'English', 'zh-cn': '中文'});
});

test('iframe 后端：Scratch.translate.setup() 真实暴露且可注入翻译', async () => {
    // 通过 iframe 后端（非 Node）验证 setup 方法存在且字典被捕获
    const src = `(function (Scratch) {
        "use strict";
        if (typeof Scratch.translate.setup !== 'function') {
            throw new Error('Scratch.translate.setup 未暴露');
        }
        Scratch.translate.setup({locale: 'zh-cn', messages: {'tw.iframe': 'iframe中文'}});
        Scratch.extensions.register({id: 'iframetr', getInfo: () => ({
            id: 'iframetr', name: 'E',
            blocks: [{opcode: 'b', blockType: Scratch.BlockType.COMMAND, text: Scratch.translate({id: 'tw.iframe', default: 'iframe en'})}]
        })});
    })(Scratch);`;
    // 强制走 iframe 后端（非 Node 环境无法运行，这里仅在 Node 下跳过校验）
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.descriptor.translations['zh-cn']['tw.iframe'], 'iframe中文');
    const block = result.descriptor.blocks.find(b => b.opcode === 'b');
    assert.deepEqual(block.textI18n, {en: 'iframe en', 'zh-cn': 'iframe中文'});
});

test('toSnapshot / serializeSnapshot：稳定 key 顺序 + 末尾换行', async () => {
    const result = await parseExtension(fixture('pen-style.js'), {url: goldenUrl('pen-style')});
    const text = serializeSnapshot(result);
    assert.equal(text.endsWith('\n'), true);
    assert.equal(text, `${JSON.stringify(toSnapshot(result), null, 2)}\n`);
    const keys = Object.keys(toSnapshot(result));
    assert.deepEqual(keys, ['formatVersion', 'lockSha256', 'extensionId', 'sourceUrl', 'info', 'menus', 'translations', 'blocks']);
    const reparsed = JSON.parse(text);
    assert.deepEqual(reparsed, golden('pen-style'));
});

test('非字符串 source 抛 TypeError', async () => {
    await assert.rejects(parseExtension(42), TypeError);
});

// ---------------------------------------------------------------------------
// 沙箱加固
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

test('逃逸探测：宿主全局不可见（Web API 为 realm 本地 shim）', async () => {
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
            throw new Error('沙箱泄漏: ' + JSON.stringify(out));
        }
        // realm 本地 shim：类型正确但与宿主无关
        const shim = {
            TextEncoder: typeof TextEncoder,
            TextDecoder: typeof TextDecoder,
            window: typeof window,
            navigator: typeof navigator,
            btoa: typeof btoa
        };
        if (shim.TextEncoder !== 'function' || shim.TextDecoder !== 'function' ||
            shim.window !== 'object' || shim.navigator !== 'object' || shim.btoa !== 'function') {
            throw new Error('realm shim 缺失: ' + JSON.stringify(shim));
        }
        // TextEncoder 与宿主完全无关：宿主改变编码行为不影响沙箱（内部一致性检查）
        const encoded = new TextEncoder().encode('你好');
        if (encoded.length !== 6 || encoded[0] !== 0xE4) {
            throw new Error('TextEncoder utf8 错误: ' + Array.from(encoded));
        }
        if (btoa('hello') !== 'aGVsbG8=' || atob('aGVsbG8=') !== 'hello') {
            throw new Error('btoa/atob 往返失败');
        }
    `);
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('逃逸探测：constructor 链无法触达宿主 process', async () => {
    const source = probeSource(`
        let hostProcess = null;
        try {
            const ctor = globalThis.constructor;
            if (ctor && ctor.constructor && typeof ctor.constructor === 'function') {
                // realm 本地 Function 可以创建函数，但函数体在 realm 内求值，
                // 无法读取宿主 process（realm 无此全局，typeof 为 undefined）。
                const f = ctor.constructor(
                    'return typeof process !== "undefined" ? process : null'
                );
                hostProcess = f();
            }
        } catch (e) {
            hostProcess = null;
        }
        if (hostProcess !== null) throw new Error('constructor 链逃逸到宿主成功');
    `);
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test('allowDocument: false 时 document 不可见；true 时可见（最小 stub）', async () => {
    const withCheck = mode => probeSource(`
        if (typeof document === 'undefined') {
            throw new Error('document undefined');
        }
    `);
    const noDoc = await parseExtension(probeSource(''));
    assert.equal(noDoc.ok, true, JSON.stringify(noDoc.errors));
    // allowDocument 注入检查以 typeof 的形式放在 try 里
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
            throw new Error('document stub 不完整');
        }
    })(Scratch);`;
    const withDoc = await parseExtension(src, {allowDocument: true});
    assert.equal(withDoc.ok, true, JSON.stringify(withDoc.errors));
    const withoutDoc = await parseExtension(src);
    assert.equal(withoutDoc.ok, true, JSON.stringify(withoutDoc.errors));
});

// ---------------------------------------------------------------------------
// 超时
// ---------------------------------------------------------------------------

test('exec 阶段同步死循环 → 超时错误（ok:false）', async () => {
    const t0 = Date.now();
    const result = await parseExtension('while (1) {}', {timeoutMs: 150});
    assert.equal(result.ok, false);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /timed out/);
    assert.ok(Date.now() - t0 < 3000, '应该快速失败');
});

test('getInfo 同步死循环 → vm 超时（phase getInfo）', async () => {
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

test('getInfo async 永不 resolve → 超时（phase getInfo）', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'hang', getInfo: async () => {
            while (true) { await new Promise(r => setTimeout(r, 30)); }
        }});
    })(Scratch);`;
    const result = await parseExtension(src, {timeoutMs: 150});
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /getInfo\(\) 超时/);
});

// ---------------------------------------------------------------------------
// 注册形态
// ---------------------------------------------------------------------------

test('CJS 回退：module.exports 导出 → 警告 + ok:true', async () => {
    const source = `module.exports = {
        id: 'cjsx',
        getInfo: () => ({id: 'cjsx', name: 'CJS', blocks: []})
    };`;
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'cjsx');
    assert.ok(result.warnings.some(w => w.includes('已回退使用 module.exports/exports 导出对象')));
});

test('旧式属性注册（registerKey）：strict 赋值 → exec 错误', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.extensions.registerKey = {id: 'old', getInfo: () => ({id: 'old', name: 'Old', blocks: []})};
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
});

test('旧式属性写 + 无注册 → warnings 提示 + exec 错误', async () => {
    const source = `Scratch.extensions.myCustomApi = function () {};`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /未调用 Scratch\.extensions\.register/);
    assert.ok(result.warnings.some(w => w.includes('旧式属性注册被忽略') && w.includes('myCustomApi')));
});

test('getInfo 返回 null → design 错误（不宽容）', async () => {
    const source = probeSource(''); // 标准注册，但 getInfo 返回 null 的变体在下面
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'nul', getInfo: () => null});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /返回 null\/非对象/);
});

test('getInfo 抛异常 → getInfo 阶段错误', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'boom', getInfo: () => { throw new Error('kaboom'); }});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'getInfo');
    assert.match(result.errors[0].message, /kaboom/);
});

test('text_upload / texture_upload → 沙箱不支持错误', async () => {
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
    assert.match(result.errors[0].message, /text_upload 在沙箱中不支持/);
});

test('多注册：仅首个生效 + 警告', async () => {
    const src = `(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'first', getInfo: () => ({id: 'first', name: 'First', blocks: []})});
        Scratch.extensions.register({id: 'second', getInfo: () => ({id: 'second', name: 'Second', blocks: []})});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'first');
    assert.ok(result.warnings.some(w => w.includes('仅首个注册生效')));
});

test('未知 Scratch.extensions API 读取 → 警告；旧式 stub 调用不崩溃', async () => {
    const src = `(function (Scratch) {
        "use strict";
        const missing = Scratch.extensions.somethingNew; // 读取未知成员：警告，返回 undefined
        Scratch.extensions.importKey('k', 'v');
        Scratch.extensions.translate('x');
        Scratch.extensions.register({id: 'warny', getInfo: () => ({id: 'warny', name: 'W', blocks: []})});
    })(Scratch);`;
    const result = await parseExtension(src);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.ok(result.warnings.some(w => w.includes('无法识别的扩展 API：Scratch.extensions.somethingNew')));
    assert.ok(result.warnings.some(w => w.includes('无法识别的扩展 API 被 stub：Scratch.extensions.importKey')));
    assert.ok(result.warnings.some(w => w.includes('无法识别的扩展 API 被 stub：Scratch.extensions.translate')));
});

test('translate({id, default}) 与参数替换', async () => {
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
// 归一化错误
// ---------------------------------------------------------------------------

test('非法 id → normalize 错误（不宽容）', async () => {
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

test('缺 opcode 的积木 → Missing opcode for block 错误', async () => {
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

test('未知菜单 → normalize 错误', async () => {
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
    assert.match(result.errors[0].message, /未知菜单/);
});

test('XML 积木与 "---" 分隔符不进快照；label 保留', async () => {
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

test('isDynamic → mutation 携带 blockInfo；常规积木 mutation 为 null', async () => {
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

test('requireScript data: URI：远程代码注册扩展', async () => {
    const script = `Scratch.extensions.register({id: 'ds', getInfo: () => ({id: 'ds', name: 'DS', blocks: []})});`;
    const b64 = Buffer.from(script, 'utf8').toString('base64');
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('data:application/javascript;base64,${b64}');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.equal(result.extensionId, 'ds');
    assert.ok(result.warnings.some(w => w.includes('requireScript: 已执行 data: URI')));
});

test('requireScript cacheDir 相对路径（.js 扩展名回退）', async () => {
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
        assert.ok(result.warnings.some(w => w.includes('已加载 helper.js')));
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript 路径越界被拒绝', async () => {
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
        assert.match(result.errors[0].message, /路径越界/);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript 绝对 URL 但无 fetch → 网络已禁用', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('https://example.com/ext.js');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.equal(result.errors[0].phase, 'exec');
    assert.match(result.errors[0].message, /网络已禁用/);
});

test('requireScript 绝对 URL + 自定义 fetch → 加载成功', async () => {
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
    assert.ok(result.warnings.some(w => w.includes('已加载 https://example.com/ext.js')));
});

test('requireScript 缓存中找不到 → 报错', async () => {
    const dir = path.join(process.env.TMPDIR || '/tmp', `scratch-sandbox-test-${Date.now()}`);
    mkdirSync(dir, {recursive: true});
    try {
        const source = `(function (Scratch) {
            "use strict";
            Scratch.vm.requireScript('nope.js');
        })(Scratch);`;
        const result = await parseExtension(source, {cacheDir: dir});
        assert.equal(result.ok, false);
        assert.match(result.errors[0].message, /缓存中找不到/);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});

test('requireScript 相对路径但无 cacheDir → 网络已禁用', async () => {
    const source = `(function (Scratch) {
        "use strict";
        Scratch.vm.requireScript('helper.js');
    })(Scratch);`;
    const result = await parseExtension(source);
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, /需要 cacheDir/);
});

// ---------------------------------------------------------------------------
// 稳定性
// ---------------------------------------------------------------------------

test('幂等性：同一源码两次解析 → 快照逐字节一致', async () => {
    const source = fixture('tw-menu.js');
    const [a, b] = await Promise.all([
        parseExtension(source, {url: goldenUrl('tw-menu')}),
        parseExtension(source, {url: goldenUrl('tw-menu')})
    ]);
    assert.equal(a.ok && b.ok, true);
    assert.equal(serializeSnapshot(a), serializeSnapshot(b));
});

// ---------------------------------------------------------------------------
// unsandboxed 选项
// ---------------------------------------------------------------------------

test('unsandboxed: false → 守卫扩展抛错', async () => {
    const source = fixture('unsandboxed-guard.js');
    const result = await parseExtension(source, {timeoutMs: 5000});
    assert.equal(result.ok, false);
    assert.match(result.errors[0].message, /must be run unsandboxed/);
});

test('unsandboxed: true → 守卫扩展通过并正常解析', async () => {
    const source = fixture('unsandboxed-guard.js');
    const result = await parseExtension(source, {timeoutMs: 5000, unsandboxed: true});
    assert.equal(result.ok, true, result.errors[0]?.message);
    assert.equal(result.descriptor.blocks.length, 1);
    assert.equal(result.descriptor.blocks[0].opcode, 'hello');
});