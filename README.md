English | **[中文](README.zh-CN.md)**

# scratch-sandbox

Execute Scratch/TurboWarp extension JS source code in a sandbox, extracting block metadata
(blockInfo snapshots). Used by [scratch-toolchain](https://github.com/palette-community/scratch-toolchain)
for extension-height `.sb` text rendering, and by
[scratchblocks](https://github.com/palette-community/scratchblocks) to create Scratch block images
from text with support for extensions added. Zero runtime dependencies, Node >= 18 / modern browser, pure ESM.

**Dual backend**: automatically selects `node:vm` (Node) or sandboxed `<iframe>` (browser) —
the `parseExtension()` API is identical in both environments.

English | **[中文](README.zh-CN.md)**

## Table of Contents

- [Installation & Usage](#installation--usage)
- [Snapshot Schema](#snapshot-schema-formatversion-1)
- [Localization](#localization-texti18n--translations)
- [Alignment with TurboWarp scratch-vm](#alignment-with-turbowarp-scratch-vm)
- [requireScript Semantics](#requirescript-semantics)
- [Unsandboxed Mode](#unsandboxed-mode)
- [Security Statement](#security-statement)
- [Batch Parse Results](#batch-parse-results)
- [Obfuscation Comparison Tests](#obfuscation-comparison-tests)
- [License](#license)
- [Development](#development)

---

## Installation & Usage

```sh
npm install github:palette-community/scratch-sandbox
```

```js
import {parseExtension} from 'scratch-sandbox';

const result = await parseExtension(sourceString, {
    url: 'https://example.com/my-extension.js', // source URL (for requireScript resolution & snapshot)
    cacheDir: null,     // root for resolving relative requireScript paths (optional)
    fetch: null,        // custom fetch (optional; absolute URLs fail with "network disabled" without it)
    timeoutMs: 5000,    // total timeout (source execution → getInfo completion)
    allowDocument: false, // inject a minimal document stub (rarely needed)
    unsandboxed: false, // simulate TW unsandboxed flag + realm-local stubs (see below)
    locale: 'en'        // active locale for Scratch.translate(): controls block `text` language; textI18n always carries all captured languages
});
```

### ParseResult

| Field | Description |
| --- | --- |
| `ok` | Whether parsing succeeded (false → see `errors`) |
| `extensionId` | Extension id (VM rule: `^[a-z0-9]+$`, case-insensitive) |
| `sha256` | Source SHA-256 (hex) |
| `scratchVmVersion` | Aligned VM version identifier (default `'turbowarp'`) |
| `info` | Raw `getInfo()` return value (descriptor original) |
| `translations` | Captured translation catalogs `{locale: {id: text}}` (from `Scratch.translate.setup()`) |
| `descriptor` | [Snapshot object](#snapshot-schema-formatversion-1) (contains `formatVersion`, `lockSha256`, `blocks`, etc.) |
| `blockInfo` | The `blocks` array within the snapshot (i.e. `descriptor.blocks`) |
| `errors` | `[{phase, message, stack?}]`; `phase` ∈ `exec` \| `getInfo` \| `normalize` |
| `warnings` | Non-fatal notices (fallbacks, stubs, multiple registrations, etc.), string array |

`toSnapshot(result)` / `serializeSnapshot(result)` provide stable JSON output
(fixed key order `formatVersion, lockSha256, extensionId, sourceUrl, info, nameI18n, descriptionI18n, menus, translations, blocks`,
2-space indent + trailing newline).

### CLI

```sh
scratch-sandbox extension.js -o snapshot.json
scratch-sandbox https://example.com/music.js --cache-dir ./cache
```

---

## Snapshot Schema (formatVersion 1)

```jsonc
{
  "formatVersion": 1,
  "lockSha256": "<source sha256>",
  "extensionId": "pen",
  "sourceUrl": "https://example.com/pen-style.js",
  "info": { /* raw getInfo() */ },
  "nameI18n": { "zh-cn": "画笔扩展" },       // only present when a translation dictionary was captured
  "descriptionI18n": { "zh-cn": "一个画笔扩展" }, // mirrors nameI18n rules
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
      "text": "erase all",         // [X] converted to %1..%N; multiline text joined with '\n'
      "textI18n": { "zh-cn": "清除全部" }, // per-locale text; 'en' always present; omitted entirely when no translations
      "tooltip": "erase the stage", // only present when the block declares a tooltip; localized the same way as text
      "tooltipI18n": { "zh-cn": "清除舞台" }, // per-locale tooltip; mirrors textI18n rules
      "args": [
        {"name": "COLOR", "type": "color", "defaultValue": null}  // defaultValue always string (aligned with vm String(...))
      ],
      "isTerminal": false,          // always true for hat/event
      "prefix": "erase all",       // text before first %N (trailing whitespace trimmed)
      "mutation": null,            // isDynamic blocks: <mutation blockInfo="..."/>
      "blockIconURI": "data:...",   // block-level fallback to info.blockIconURI
      "disableMonitor": false,
      "hidden": false,              // hideFromPalette
      "filter": ["sprite"],         // only present when [Scratch.TargetType.SPRITE/STAGE] declared (TW assorted-apis)
      "color1": "#ff0000",          // block-level fallback to info.color1; null when unset
      "color2": "#00ff00",
      "color3": "#0000ff",
      "blockShape": "hexagonal",    // only when Scratch.BlockShape.HEXAGONAL/ROUND/SQUARE declared
      "branchCount": 1,             // conditional/loop only: vm default 1 (blockInfo.branchCount || 1)
      "branchIconURI": "media://repeat.svg", // declared on conditional/loop; loop falls back to default repeat.svg
      "allowDropAnywhere": true,    // only when declared
      "extensions": ["mixin"]       // only when scratch-blocks mixin list declared
    }
    // plus label/button entries (opcode: null, args: [], prefix: null; also carry color1/2/3)
  ]
}
```

**Argument types** (schema lowercase): `string | number | boolean | angle | color | matrix | note | image`

IMAGE args additionally carry `dataURI` (inline image data URI), `alt` (alternative text) and
`flipRTL` (`true` only); fields are omitted when undeclared. All other arg types expose only
`name/type/defaultValue`.

**Menu items**: static `[{text, value}]`; dynamic menus retain `items` as a function name string (`"getDynamicItems"`).

> `getInfo()` fields like `translations`, `targetTypes`, `hideFromPalette` are preserved as-is in `info`;
> block-level `filter` (`[Scratch.TargetType.SPRITE/STAGE]`) is normalized into `entry.filter` as an array;
> block `blockShape` values (`Scratch.BlockShape.*`, HEXAGONAL=1/ROUND=2/SQUARE=3) are normalized to the
> schema names `hexagonal`/`round`/`square`.

---

## Localization (textI18n / translations)

- Calling `Scratch.translate.setup({locale, messages})` (official TurboWarp `tw-l10n.js` format) **or**
  `Scratch.translate.setup({'zh-cn': {...}, 'en': {...}})` (full-dict format) inside an extension captures a
  `{locale: {id: text}}` dictionary. Both formats are supported; the `{locale, messages}` form merges into that
  locale's catalog without changing the active language.
- `Scratch.translate()` is locale-aware. `getLocale()` is no longer hardcoded to `'en'`; the active locale is
  driven by the `locale` option of `parseExtension` (default `'en'`). `Scratch.translate.language` is a
  get/set property reflecting the active locale.
- Blocks whose `text` is produced by `Scratch.translate({id, default})` (a resolved string) still get a correct
  `textI18n`: the sandbox records the resolved-text → `{id, default}` mapping and recovers it during normalization.
- **Every text field the extension can localize gets an `<field>I18n = {locale: text}` map** in the snapshot,
  following the same rules as block `text`: always includes `'en'` (matching the field's main value) plus every
  captured locale, and the whole map (and the field itself) is omitted entirely when no translation dictionary
  was captured. The covered fields are:
  - `info.name` → top-level `nameI18n`
  - `info.description` → top-level `descriptionI18n`
  - each block/label/button `text` → block entry `textI18n`
  - each block `tooltip` → block entry `tooltip` (+ `tooltipI18n` when localized)
  - each menu item `text` → menu item `textI18n`
- The main `text` (and `tooltip`, `name`, `description`) field reflects the **active locale** (the `locale`
  option): with `locale: 'zh-cn'` the value is Chinese, with the default `'en'` it is English. Each `*I18n` map
  always carries every captured language, so consumers can register per-language commands from `textI18n[lang]`
  (or look up `nameI18n[lang]` / `descriptionI18n[lang]` / `tooltipI18n[lang]`) regardless of the active locale.
- The `%1..%N` placeholder count must match the main text for each locale, otherwise that locale falls back
  to English (validated by `convertLinesToEntry`).
- Top-level `translations` is the merged dictionary: `captured ⊕ getInfo().translations` (per-locale merge,
  sandbox capture takes priority); only present when a non-empty dictionary was captured during parsing.

---

## Alignment with TurboWarp scratch-vm

Normalization follows TurboWarp/scratch-vm (commit `c4823421`, v2.1.46) as the authoritative implementation:

- `extension-manager.js`: `_prepareExtensionInfo` / `_prepareBlockInfo` / `_prepareMenuInfo` (menu short-form
  normalization, text fallback to opcode, 'Missing opcode for block')
- `engine/runtime.js`: `_convertBlockForScratchBlocks` / `_convertPlaceholders` (`[X]` → `%N` placeholders,
  default value String() coercion, prefix extraction)
- `util/cast.js`, `util/color.js` are vendored verbatim (`src/vendor/`, upstream MPL-2.0)

### Intentional Differences (Snapshot Design Decisions)

1. **Continuous placeholder numbering**: vm renumbers from `%1` per "output line" (starting from `%3` when a block
   icon is present); this snapshot numbers continuously `%1..%N` across the full text, ensuring `args[i] ↔ %(i+1)`.
2. **label/button entries preserved**; `'---'` separators and XML block markup are excluded (plain-text `.sb`
   cannot express them).
3. **Type output lowercase**: vm internal `'Boolean'` is output as `'boolean'`.
4. **Errors are strict** (spec §6.4): missing opcode, unknown menu, invalid id, `getInfo()` returning null,
   timeout, etc. → `ok:false`.
5. **Unknown `Scratch.extensions` member access in sandbox only warns** (returns undefined); property writes
   are treated as legacy registration (logged + ignored).

---

## requireScript Semantics (§6.3)

- `data:` URIs: synchronous execution (aligned with legacy TW API), with an execution warning logged.
- Absolute `http(s)` URLs: require the `fetch` option, otherwise throws "Network disabled (no fetch provided,
  cannot load absolute URL: …)".
- Relative paths / bare filenames: resolved under `cacheDir` (`..` traversal rejected); `.js` extension appended
  if missing; non-existent files report "not found in cache".
- Without `cacheDir`, relative paths report "Network disabled (relative path … requires cacheDir)".
- All requireScript calls return an already-resolved Promise (await-compatible); load logs include sha256.

---

## Unsandboxed Mode

Many TurboWarp extensions check `Scratch.extensions.unsandboxed` at registration time and only proceed if true.
The default sandbox sets `unsandboxed: false` (matching real sandboxed behavior), so these extensions refuse to register.

The `unsandboxed: true` option simulates this flag **inside the sandbox**, allowing guards to pass—
without introducing any real host APIs:

### How It Works

1. **Flag simulation**: Sets `Scratch.extensions.unsandboxed = true`, so
   `if (!Scratch.extensions.unsandboxed) throw` guards pass.
2. **Realm-local document stub**: `createElement` returns elements with `getContext`/`getBoundingClientRect`/
   `append` and other methods.
3. **Universal fallback `__sbAny`**: A Proxy where any property access / call / construct returns itself.
   Covers WebGL constant chains (`gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT`), Canvas 2D context methods,
   twgl, etc.
4. **Realm-added class shims**: `MutationObserver`, `Headers`, `DOMParser`, `Image`, `localStorage`,
   `SpeechRecognition`.
5. **renderer/runtime stub extensions**: `_allDrawables`/`createDrawable`/`getNativeSize`/
   `_layerGroups`/`_groupOrdering`/`frameLoop`/`runtimeOptions`/`setInterpolation`/
   `storage.DataFormat`/`fontManager`/`ext_scratch3_looks`/`ext_pen`/`ioDevices.mouse|video|userData`, etc.
6. **Skin base class alignment**: `renderer.exports.Skin` constructor saves `_renderer`/`_silhouette`/`_id`
   and provides `emitWasAltered()`.

**No real host APIs are introduced** (no network/fetch/WebSocket/audio-video devices/wasm); execution remains
within the node:vm sandbox.

### Results

Converts 25 of the 31 "must run unsandboxed" guard extensions to successful parsing (98/104 total ok).
The remaining 6 depend on `Scratch.external.importModule/evalAndReturn` for async external CDN library loading,
which cannot be faked.

---

## Architecture

```
src/
  index.js          # public API (parseExtension) — backend-agnostic
  normalize.js      # blockInfo normalization (pure JS, no backend dependency)
  realms/
    base.js         # shared: constants, SANDBOX_WEB_APIS script, shims, cross-platform SHA-256
    auto.js         # auto-select: node:vm (Node) or iframe (browser)
    node.js         # node:vm backend (isolated context, sync execution, vm timeout)
    iframe.js       # browser iframe backend (sandboxed <iframe>, sync eval, same API)
  vendor/
    cast.js         # vendored from TurboWarp/scratch-vm (MPL-2.0)
    color.js
```

**Backend selection** (automatic, transparent to callers):

| Environment | Backend | Isolation | Sync execution | Timeout |
| --- | --- | --- | --- | --- |
| Node | `node:vm` | `vm.createContext(Object.create(null))` | ✅ `vm.runInContext()` | ✅ `timeout` option |
| Browser | `<iframe sandbox="allow-scripts allow-same-origin">` | Independent global scope | ✅ `iframeWindow.eval()` | ⚠️ async only (sync `eval` cannot be interrupted) |

Both backends expose the same interface (`runSource`, `waitForRegistration`, `callGetInfo`,
`firstRegistered`, `cjsExports`, `translations`, `dispose`, etc.), so `index.js` is unchanged.

**Browser backend details**:
- `<iframe sandbox="allow-scripts allow-same-origin">` provides an independent global scope
  (separate prototype chain, built-ins, etc.)
- `allow-same-origin` enables direct `iframeWindow.eval()` (synchronous, like `vm.runInContext`)
- `SANDBOX_WEB_APIS` + `Scratch` API are built inside the iframe via `eval()` — no host objects leak
  (except `console`/timers, same as Node — see Security Statement)
- `Cast` is serialized as JSON and rebuilt inside the iframe (no host object reference)
- Known limitation: synchronous infinite loops in `getInfo()` cannot be interrupted (browser `eval`
  has no timeout mechanism). Async `getInfo()` (returning a Promise) is handled via `withDeadline`.

---

## Security Statement

- **node:vm is not a security boundary.** This package should only execute trusted extensions; `parseExtension`'s
  role is "controlled execution," not malicious code isolation.
- **Realm-local shims**: Context globals are created with `Object.create(null)`; shims like `TextEncoder`/
  `TextDecoder`/`btoa`/`atob`/`navigator`/`location`/`window`/`renderer`/`SpeechRecognition` are all defined
  **inside the realm script** (assembled with realm-local built-ins via vm.runInContext), so the sandbox's
  `constructor` chain can only reach realm-local built-ins, not host globals like `process`. Some pure-function
  shims reuse host built-ins (`Uint8Array`, etc., re-exported as realm built-ins); see `src/realms/base.js` header comment.
- **Known boundaries (not hardened)**: The following host objects are exposed as-is to the sandbox — `console`,
  timers (`setTimeout`, etc., wrapped with catch-warning), `navigator.userAgent` (via `coverSystemInfo`),
  `Scratch.canRecordAudio` and other capability-probing functions, and the `document` stub when
  `allowDocument: true` or `unsandboxed: true`. Malicious extensions can reach the host process through these.
- **Async safety net**: Host `unhandledRejection`/`uncaughtException` during the parsing window whose stack
  matches extension source (`url` or `scratch-sandbox-extension.js`) are swallowed as warnings, preventing
  parse failures from crashing the host process; timer callback errors in the sandbox also produce only warnings.

---

## Batch Parse Results

Batch-parsed all 104 extensions from the [TurboWarp/extensions](https://github.com/TurboWarp/extensions)
repository's `extensions.json` (`tools/parse-all.mjs`).

### Default Sandbox Mode (`unsandboxed: false`)

| Status | Count | Description |
| --- | --- | --- |
| ok | 65 | Successfully parsed `descriptor.blocks` (some with translation dictionaries) |
| "must run unsandboxed" guard | 31 | Extension itself requires unsandboxed (sandbox doesn't simulate by default) |
| Real DOM/device dependency | 2 | `SensingPlus` (needs canvas), `mbw/xml` (needs `DOMParser`) |
| Async init timeout (10s) | 6 | Depend on `Scratch.external.importModule/evalAndReturn` to load external libraries |

### `unsandboxed: true` Mode

```sh
node tools/parse-all-uns.mjs
```

| Status | Count | Description |
| --- | --- | --- |
| ok | 98 | Guards pass + realm-local stubs cover WebGL/Canvas/MutationObserver/Headers/DOMParser/localStorage, etc. |
| FAIL | 6 | All are `Scratch.external.importModule/evalAndReturn` (TensorFlow/box2d/LZString/NG SDK/pico vocalizer)—require real network+CDN |

> All 104 extensions executed without host process crashes (async safety net: over-budget sessions produce only warnings).

---

## Obfuscation Comparison Tests

`test/obfuscation.test.js` + `tools/obfuscate.mjs`—a self-built dependency-free JS obfuscator (tokenizer rewrite),
validating that `parseExtension` does not depend on source format / comments / string literal notation / local variable names.

**Obfuscation transforms**:

1. Comment removal (line + block comments, with quote-state tracking)
2. String escaping: each character in single/double-quoted strings represented as `\xNN`/`\uNNNN`; quotes swapped
3. Identifier renaming: `var/let/const/function/class` declared bindings → `_obf_N` (same-name unified mapping);
   property access `.foo` and object literal keys `{key:}` are not renamed
4. Whitespace compression

**Test**: Original source and obfuscated version are each `parseExtension`-ed, then `descriptor` is compared
(excluding `lockSha256`), requiring exact equality. Covers 2 representative extensions: default sandbox mode
(`gamejolt`, 69 blocks) + `unsandboxed: true` mode (`cursor`).

---

## License

This package is MIT License (see `LICENSE`). The following files are from TurboWarp/scratch-vm (upstream MPL-2.0):

- `src/vendor/cast.js` (originally `src/util/cast.js`)
- `src/vendor/color.js` (originally `src/util/color.js`)

`src/normalize.js` is an independent rewrite referencing the upstream implementation. Upstream repo:
<https://github.com/TurboWarp/scratch-vm>.

---

## Development

```sh
npm test            # node --test test/*.test.js (58 tests)
node src/cli.js test/fixtures/pen-style.js -o /tmp/pen.json
```

Golden baselines (`test/fixtures/*.golden.json`) are snapshots of `parseExtension` output, manually verified
against vm `_convertBlockForScratchBlocks` rules. See each fixture's header comment.

### Test Coverage

| Test File | Count | Coverage |
| --- | --- | --- |
| `test/parse.test.js` | 49 | Golden deep-compare (6 fixtures), escape/timeout/CJS/legacy/null/requireScript/idempotency/unsandboxed guard, i18n placeholder-count mismatch fallback |
| `test/realms.test.js` | 7 | Browser-backend realm script under node:vm (strict-mode `document` injection, stub warnings, console surface, symlink escape) |
| `test/obfuscation.test.js` | 2 | Obfuscation comparison (gamejolt default + cursor unsandboxed) |

### Tools

| File | Purpose |
| --- | --- |
| `tools/obfuscate.mjs` | JS obfuscator (CLI + importable) |
| `tools/parse-all.mjs` | Batch parse in default sandbox mode |
| `tools/parse-all-uns.mjs` | Batch parse in unsandboxed mode |
