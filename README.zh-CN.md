**[English](README.md)** | 中文

# scratch-sandbox

在沙箱中执行 Scratch/TurboWarp 扩展 JS 源码，提取积木元数据（blockInfo 快照）。
被 [scratch-toolchain](https://github.com/palette-community/scratch-toolchain) 用于扩展高度
`.sb` 文本渲染，也被 [scratchblocks](https://github.com/palette-community/scratchblocks) 用于
从文本创建 Scratch 积木图片（支持扩展）。零运行时依赖，Node >= 18 / 现代浏览器，纯 ESM。

**双后端**：自动选择 `node:vm`（Node）或 sandboxed `<iframe>`（浏览器）——
`parseExtension()` API 在两个环境中完全一致。

**[English](README.md)** | 中文

## 目录

- [安装与使用](#安装与使用)
- [快照 schema](#快照-schemaformatversion-1)
- [本地化](#本地化texti18n--translations)
- [与 TurboWarp scratch-vm 的一致性](#与-turbowarp-scratch-vm-的一致性)
- [requireScript 语义](#requirescript-语义)
- [unsandboxed 模式](#unsandboxed-模式)
- [安全声明](#安全声明)
- [批量解析结果](#批量解析结果)
- [混淆对比测试](#混淆对比测试)
- [许可](#许可)
- [开发](#开发)

---

## 安装与使用

```sh
npm install github:palette-community/scratch-sandbox
```

```js
import {parseExtension} from 'scratch-sandbox';

const result = await parseExtension(sourceString, {
    url: 'https://example.com/my-extension.js', // 源码 URL（用于 requireScript 解析与快照记录）
    cacheDir: null,     // requireScript 相对路径的解析根（可选）
    fetch: null,        // 自定义 fetch（可选；不提供时绝对 URL 加载报"网络已禁用"）
    timeoutMs: 5000,    // 总超时（执行源码 → getInfo 完成）
    allowDocument: false, // 是否注入最小 document stub（极少扩展需要）
    unsandboxed: false, // 模拟 TW unsandboxed 标志 + realm 本地 stub（见下文）
    locale: 'en'        // Scratch.translate() 的活动语言：决定主 text 语言；textI18n 始终携带所有已捕获语言
});
```

### ParseResult

| 字段 | 说明 |
| --- | --- |
| `ok` | 是否成功（false 时 `errors` 含失败原因） |
| `extensionId` | 扩展 id（VM 规则：`^[a-z0-9]+$`，大小写不敏感） |
| `sha256` | 源码 SHA-256（hex） |
| `scratchVmVersion` | 对齐的 VM 版本标识（默认 `'turbowarp'`） |
| `info` | `getInfo()` 原始返回值（descriptor 原文） |
| `translations` | 捕获的翻译目录 `{locale: {id: text}}`（来自 `Scratch.translate.setup()`） |
| `descriptor` | [快照对象](#快照-schemaformatversion-1)（含 `formatVersion`、`lockSha256`、`blocks` 等） |
| `blockInfo` | 快照内的 `blocks` 数组（即 `descriptor.blocks`） |
| `errors` | `[{phase, message, stack?}]`；`phase` ∈ `exec` \| `getInfo` \| `normalize` |
| `warnings` | 非致命提示（回退、stub、多注册等），字符串数组 |

`toSnapshot(result)` / `serializeSnapshot(result)` 提供稳定 JSON 输出
（固定 key 顺序 `formatVersion, lockSha256, extensionId, sourceUrl, info, menus, translations, blocks`，
2 空格缩进 + 末尾换行）。

### CLI

```sh
scratch-sandbox extension.js -o snapshot.json
scratch-sandbox https://example.com/music.js --cache-dir ./cache
```

---

## 快照 schema（formatVersion 1）

```jsonc
{
  "formatVersion": 1,
  "lockSha256": "<源码 sha256>",
  "extensionId": "pen",
  "sourceUrl": "https://example.com/pen-style.js",
  "info": { /* getInfo() 原文 */ },
  "menus": {
    "colorParam": {
      "acceptReporters": true,
      "items": [{"text": "Color", "value": "1", "textI18n": {"en": "Color"}}]
    }
  },
  "translations": { "zh-cn": { "_LABEL_TEXT": "颜色" } },
  "blocks": [
    {
      "opcode": "clear",
      "blockType": "command",      // hat|command|reporter|boolean|conditional|loop|event|label|button
      "text": "erase all",         // [X] 已转为 %1..%N；多行文本以 '\n' 连接
      "textI18n": { "zh-cn": "清除全部" }, // 各语言文本；'en' 恒存在；无翻译字典时整个字段省略
      "args": [
        {"name": "COLOR", "type": "color", "defaultValue": null}  // defaultValue 始终为字符串（对齐 vm String(...)）
      ],
      "isTerminal": false,          // hat/event 恒为 true
      "prefix": "erase all",       // 第一个 %N 之前的文本（trim 尾空白）
      "mutation": null,            // isDynamic 积木为 <mutation blockInfo="..."/>
      "blockIconURI": "data:...",   // 积木级回退到 info.blockIconURI
      "disableMonitor": false,
      "hidden": false,              // hideFromPalette
      "filter": ["sprite"],         // 仅声明了 [sprite]/[stage] 的积木才出现（对齐 TW assorted-apis）
      "color1": "#ff0000",          // 积木级回退 info.color1；未设置时为 null
      "color2": "#00ff00",
      "color3": "#0000ff",
      "blockShape": "hexagonal",    // 仅声明 Scratch.BlockShape.HEXAGONAL/ROUND/SQUARE 时出现
      "branchCount": 1,             // 仅 conditional/loop：vm 默认 1（blockInfo.branchCount || 1）
      "branchIconURI": "media://repeat.svg", // 仅 conditional/loop 声明时；loop 未声明回退默认 repeat.svg
      "allowDropAnywhere": true,    // 仅声明时出现
      "extensions": ["mixin"]       // 仅声明 scratch-blocks mixin 列表时出现
    }
    // 以及 label/button 条目（opcode: null, args: [], prefix: null，同样含 color1/2/3）
  ]
}
```

**参数类型**（schema 小写）：`string | number | boolean | angle | color | matrix | note | image`

IMAGE 参数附带：`dataURI`（内联图 data URI）、`alt`（替代文本）、`flipRTL`（RTL 镜像），
未声明时对应字段省略。其余参数类型仅 `name/type/defaultValue`。

**菜单位条目**：静态 `[{text, value}]`；动态菜单保留 `items` 为函数名字符串（`"getDynamicItems"`）。

> `getInfo()` 的 `translations`、`targetTypes`、`hideFromPalette` 等非积木字段原样保留在 `info`；
> 积木级 `filter`（`[Scratch.TargetType.SPRITE/STAGE]`）归一化为 `entry.filter` 数组；
> 积木级 `blockShape` 值（`Scratch.BlockShape.*`，HEXAGONAL=1/ROUND=2/SQUARE=3）归一化为 schema 名称。

---

## 本地化（textI18n / translations）

- 扩展内调用 `Scratch.translate.setup({locale, messages})`（官方 TurboWarp `tw-l10n.js` 格式）**或**
  `Scratch.translate.setup({'zh-cn': {...}, 'en': {...}})`（全字典格式）会捕获 `{locale: {id: text}}` 字典。
  两种格式均支持；`{locale, messages}` 形式并入该语言的目录且**不改变**活动语言。
- `Scratch.translate()` 已支持语言感知：`getLocale()` 不再硬编码为 `'en'`，活动语言由 `parseExtension` 的
  `locale` 选项驱动（默认 `'en'`）。`Scratch.translate.language` 是可读写的属性，反映当前活动语言。
- 若积木的 `text` 由 `Scratch.translate({id, default})`（已解析为字符串）生成，仍可得到正确的 `textI18n`：
  沙箱会记录"已解析文本 → `{id, default}`"映射，并在归一化阶段恢复。
- 快照中每个积木/菜单项的 `textI18n = {locale: text}`：恒含 `'en'`（即主 `text`），加捕获过的语言。
- 主 `text` 字段反映**活动语言**（即 `locale` 选项）：`locale: 'zh-cn'` 时 `text` 为中文，默认 `'en'` 时为英文。
  `textI18n` 始终携带每一种已捕获语言，因此消费方无论从哪个活动语言出发，都能用 `textI18n[lang]` 注册多语言命令。
- 各语言的 `%1..%N` 占位符个数必须与主文本一致，否则该语言条目回退到英文（`convertLinesToEntry` 校验）。
- 顶层 `translations` 为合并后的翻译字典：`捕获字典 ⊕ getInfo().translations`（按 locale 合并，
  沙箱捕获优先）；仅当解析窗口内捕获到非空字典时才出现。

---

## 与 TurboWarp scratch-vm 的一致性

归一化以 TurboWarp/scratch-vm（commit `c4823421`，v2.1.46）为权威实现：

- `extension-manager.js` 的 `_prepareExtensionInfo` / `_prepareBlockInfo` / `_prepareMenuInfo`（菜单短格式归一化、text 回退 opcode、'Missing opcode for block'）
- `engine/runtime.js` 的 `_convertBlockForScratchBlocks` / `_convertPlaceholders`（`[X]` → `%N` 占位、默认值 String() 化、prefix 截取）
- `util/cast.js`、`util/color.js` 以 vendored 方式逐字引入（`src/vendor/`，上游 MPL-2.0）

### 有意差异（快照设计决策）

1. **占位符连续编号**：vm 按"输出行"重新从 `%1` 编号（有块图标时从 `%3` 开始）；本快照对全文连续编号
   `%1..%N`，保证 `args[i] ↔ %(i+1)`。
2. **label/button 保留、`'---'` 分隔符与 XML 积木不进快照**（纯文本 .sb 无法表达）。
3. **类型输出小写短横线**：vm 内部值 `'Boolean'` 输出为 `'boolean'`。
4. **错误不宽容**（spec §6.4）：缺 opcode、未知菜单、非法 id、`getInfo()` 返回 null、超时等 → `ok:false`。
5. **沙箱内 `Scratch.extensions` 未知成员访问仅警告**（返回 undefined），写入属性视为旧式注册（记录 + 忽略）。

---

## requireScript 语义（§6.3）

- `data:` URI：同步执行（对齐旧 TW API），记录执行告警。
- 绝对 `http(s)` URL：需要 `fetch` 选项，否则抛「网络已禁用（未提供 fetch，无法加载绝对 URL: …）」。
- 相对路径 / 纯文件名：在 `cacheDir` 下解析（`..` 越界拒绝）；无扩展名时尝试补 `.js`；不存在则报「缓存中找不到」。
- 未提供 `cacheDir` 时相对路径报「网络已禁用（相对路径 … 需要 cacheDir）」。
- 所有 requireScript 返回已 resolve 的 Promise（await 兼容）；加载日志带 sha256。

---

## unsandboxed 模式

许多 TurboWarp 扩展在注册时检查 `Scratch.extensions.unsandboxed`，为 true 时才继续。默认沙箱
`unsandboxed: false`（对齐真实 sandboxed 行为），这些扩展会拒绝注册。

`unsandboxed: true` 选项**在沙箱内**模拟该标志，使守卫通过——不引入任何真实宿主 API：

### 工作原理

1. **标志模拟**：设置 `Scratch.extensions.unsandboxed = true`，使
   `if (!Scratch.extensions.unsandboxed) throw` 守卫通过。
2. **realm 本地 document stub**：`createElement` 返回带 `getContext`/`getBoundingClientRect`/
   `append` 等方法的元素。
3. **万能兜底值 `__sbAny`**：一个 Proxy——任何属性访问/调用/构造都返回自身。覆盖 WebGL 常量链式调用
   （`gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT`）、Canvas 2d 上下文方法、twgl 等。
4. **realm 新增类 shim**：`MutationObserver`、`Headers`、`DOMParser`、`Image`、`localStorage`、
   `SpeechRecognition`。
5. **renderer/runtime stub 扩展**：`_allDrawables`/`createDrawable`/`getNativeSize`/
   `_layerGroups`/`_groupOrdering`/`frameLoop`/`runtimeOptions`/`setInterpolation`/
   `storage.DataFormat`/`fontManager`/`ext_scratch3_looks`/`ext_pen`/`ioDevices.mouse|video|userData` 等。
6. **Skin 基类对齐**：`renderer.exports.Skin` 构造时保存 `_renderer`/`_silhouette`/`_id`，
   并提供 `emitWasAltered()` 方法。

**不引入任何真实宿主 API**（无网络/fetch/WebSocket/音视频设备/wasm），仍走 node:vm 沙箱执行。

### 效果

将 31 个"must run unsandboxed"守卫扩展中的 25 个转为成功解析（加上原有 ok，总计 98/104）。
剩余 6 个依赖 `Scratch.external.importModule/evalAndReturn` 异步加载外部 CDN 库，不可伪造。

---

## 架构

```
src/
  index.js          # 公共 API (parseExtension) — 后端无关
  normalize.js      # blockInfo 归一化（纯 JS，无后端依赖）
  realms/
    base.js         # 共享：常量、SANDBOX_WEB_APIS 脚本、shim、跨平台 SHA-256
    auto.js         # 自动选择：node:vm (Node) 或 iframe (浏览器)
    node.js         # node:vm 后端（隔离 context，同步执行，vm timeout）
    iframe.js       # 浏览器 iframe 后端（sandboxed <iframe>，同步 eval，API 一致）
  vendor/
    cast.js         # vendored from TurboWarp/scratch-vm (MPL-2.0)
    color.js
```

**后端选择**（自动，对调用方透明）：

| 环境 | 后端 | 隔离 | 同步执行 | 超时中断 |
| --- | --- | --- | --- | --- |
| Node | `node:vm` | `vm.createContext(Object.create(null))` | ✅ `vm.runInContext()` | ✅ `timeout` |
| 浏览器 | `<iframe sandbox="allow-scripts allow-same-origin">` | 独立 global scope | ✅ `iframeWindow.eval()` | ⚠️ 仅异步（同步 eval 无法中断） |

两个后端暴露相同接口（`runSource`、`waitForRegistration`、`callGetInfo`、
`firstRegistered`、`cjsExports`、`translations`、`dispose` 等），`index.js` 无需修改。

**浏览器后端细节**：
- `<iframe sandbox="allow-scripts allow-same-origin">` 提供独立 global scope
  （独立原型链、内建对象等）
- `allow-same-origin` 使宿主可直接 `iframeWindow.eval()` 同步执行（对齐 `vm.runInContext`）
- `SANDBOX_WEB_APIS` + `Scratch` API 在 iframe 内通过 `eval()` 构建——无宿主对象泄漏
  （`console`/计时器除外，同 Node——见安全声明）
- `Cast` 序列化为 JSON 在 iframe 内重建（无宿主对象引用）
- 已知限制：`getInfo()` 中的同步死循环无法中断（浏览器 `eval` 无超时机制）。
  异步 `getInfo()`（返回 Promise）通过 `withDeadline` 处理。

---

## 安全声明

- **node:vm 不是安全边界**。本包只应执行受信任扩展；`parseExtension` 的职责是"受控执行"，
  不是恶意代码隔离。
- **realm 本地 shim**：context 全局以 `Object.create(null)` 创建；`TextEncoder`/`TextDecoder`/
  `btoa`/`atob`/`navigator`/`location`/`window`/`renderer`/`SpeechRecognition` 等 shim 全部在
  **realm 脚本内部定义**（vm.runInContext 里用 realm 本地内建拼装），使沙箱内 `constructor`
  链只能触达 realm 本地内建，无法触达宿主 `process` 等全局。部分纯函数 shim 会复用宿主内建
  （`Uint8Array` 等，作为 realm 内建重新导出），见 `src/realms/base.js` 头注释。
- **已知边界（非加固）**：以下宿主对象会原样暴露给沙箱 —— `console`、计时器
  （`setTimeout` 等，包装为 catch-warning）、`navigator.userAgent`（经 `coverSystemInfo`）、
  `Scratch.canRecordAudio` 等能力探测函数、以及 `allowDocument: true` 或 `unsandboxed: true` 时的
  `document` stub。恶意扩展可以通过这些宿主函数触达宿主进程。
- **异步安全网**：解析窗口内宿主 `unhandledRejection`/`uncaughtException` 若栈命中扩展源码
  （`url` 或 `scratch-sandbox-extension.js`）会被转为 warning 吞掉，避免解析失败击穿宿主进程；
  沙箱内计时器回调抛错同样只产生 warning。

---

## 批量解析结果

对 [TurboWarp/extensions](https://github.com/TurboWarp/extensions) 仓库 `extensions.json` 中
全部 104 个扩展执行批量解析（`tools/parse-all.mjs`）。

### 默认沙箱模式（`unsandboxed: false`）

| 状态 | 数量 | 说明 |
| --- | --- | --- |
| ok | 65 | 成功解析出 `descriptor.blocks`（若干带翻译字典） |
| "must run unsandboxed" 守卫 | 31 | 扩展自身要求 unsandboxed（沙箱默认不模拟） |
| 真实 DOM/设备依赖 | 2 | `SensingPlus`（需 canvas）、`mbw/xml`（需 `DOMParser`） |
| 异步初始化超时（10s） | 6 | 依赖 `Scratch.external.importModule/evalAndReturn` 加载外部库 |

### `unsandboxed: true` 模式

```sh
node tools/parse-all-uns.mjs
```

| 状态 | 数量 | 说明 |
| --- | --- | --- |
| ok | 98 | 守卫通过 + realm 本地 stub 覆盖 WebGL/Canvas/MutationObserver/Headers/DOMParser/localStorage 等 |
| FAIL | 6 | 全部为 `Scratch.external.importModule/evalAndReturn`（TensorFlow/box2d/LZString/NG SDK/pico vocalizer）——需要真实网络+CDN |

> 全部 104 项均成功执行且未出现宿主进程崩溃（异步安全网覆盖：超标会话只产生 warning）。

---

## 混淆对比测试

`test/obfuscation.test.js` + `tools/obfuscate.mjs`——自研无依赖 JS 混淆器（tokenizer 重写），
验证 `parseExtension` 不依赖源码格式/注释/字符串字面量写法/局部变量名。

**混淆变换**：

1. 注释删除（行注释 + 块注释，跟踪引号状态）
2. 字符串转义：单/双引号字符串内每个字符用 `\xNN`/`\uNNNN` 表示；引号互换
3. 标识符重命名：`var/let/const/function/class` 声明绑定 → `_obf_N`（同名统一映射）；
   属性访问 `.foo` 与对象字面量键 `{key:}` 不重命名
4. 空白压缩

**测试**：原始源码与混淆版分别 `parseExtension`，对比 `descriptor`（排除 `lockSha256`），要求完全一致。
覆盖 2 个代表性扩展：沙箱默认模式（`gamejolt`，69 blocks）+ `unsandboxed: true` 模式（`cursor`）。

---

## 许可

本包为 MIT License（见 `LICENSE`）。以下文件来自 TurboWarp/scratch-vm（上游 MPL-2.0）：

- `src/vendor/cast.js`（原 `src/util/cast.js`）
- `src/vendor/color.js`（原 `src/util/color.js`）

`src/normalize.js` 为参考上游实现的独立重写。上游仓库：<https://github.com/TurboWarp/scratch-vm>。

---

## 开发

```sh
npm test            # node --test test/*.test.js（58 项测试）
node src/cli.js test/fixtures/pen-style.js -o /tmp/pen.json
```

黄金基线（`test/fixtures/*.golden.json`）由 `parseExtension` 对 fixture 输出的快照
人工核对（对照 vm `_convertBlockForScratchBlocks` 规则）后固化，见各 fixture 头注释。

### 测试覆盖

| 测试文件 | 项数 | 覆盖 |
| --- | --- | --- |
| `test/parse.test.js` | 49 | golden 深比较（6 fixture）、逃逸/超时/CJS/legacy/null/requireScript/幂等/unsandboxed 守卫、i18n 占位符数量不匹配回退 |
| `test/realms.test.js` | 7 | 浏览器后端 realm 脚本在 node:vm 下运行（严格模式 `document` 注入、stub 告警、console 表面、符号链接逃逸） |
| `test/obfuscation.test.js` | 2 | 混淆对比（gamejolt 默认 + cursor unsandboxed） |

### 工具

| 文件 | 用途 |
| --- | --- |
| `tools/obfuscate.mjs` | JS 混淆器（CLI + 可 import） |
| `tools/parse-all.mjs` | 默认沙箱模式批量解析 |
| `tools/parse-all-uns.mjs` | unsandboxed 模式批量解析 |
