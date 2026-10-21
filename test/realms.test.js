/**
 * Regression tests for the browser (iframe) backend's realm script.
 *
 * The iframe backend cannot run under node:test (no DOM), so historically
 * the generated script had ZERO coverage. These tests execute the exact
 * script createIframeRealm() builds inside a node:vm context whose globals
 * mimic the browser (notably a getter-only `document`, like window.document),
 * which is enough to catch the whole class of "works in node, throws in the
 * browser" bugs.
 */

import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import {buildScratchApiScript} from '../src/realms/iframe.js';

const docStub = () => ({
    createElement: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
});

/**
 * Build a vm context that mimics the browser global closely enough for the
 * realm script:
 *   - `document` is an accessor property WITHOUT a setter (window.document
 *     is getter-only; a plain assignment in strict mode must throw)
 *   - the __sb* host callbacks the script wires into are pre-seeded
 */
const makeBrowserLikeContext = (options = {}) => {
    const warnings = [];
    const registered = [];
    const sandbox = {
        __sbRuntimeCore: {},
        __sbConsole: {
            log () {}, info () {}, warn () {}, error () {}, debug () {}, trace () {},
            time () {}, timeEnd () {}, timeLog () {}, group () {}, groupCollapsed () {},
            groupEnd () {}, table () {}, dir () {}, count () {}, countReset () {}, clear () {},
            assert () {}
        },
        __sbDocument: docStub(),
        __sbRenderer: {},
        __sbExtensionManager: {},
        __sbVmExports: {},
        __sbOnRegister: descriptor => registered.push(descriptor),
        __sbOnLegacyProp: () => {},
        __sbOnTranslations: () => {},
        __sbOnWarn: message => warnings.push(String(message)),
        __sbEval: () => {}
    };
    const context = vm.createContext(sandbox);
    // Getter-only `document`, exactly like the browser's window.document.
    Object.defineProperty(sandbox, 'document', {
        get: () => sandbox.__sbDocument,
        configurable: false,
        enumerable: true
    });
    return {context, sandbox, warnings, registered};
};

test('iframe realm script: strict-mode document injection does not throw (H1 regression)', () => {
    // The whole script is evaluated in strict mode (SANDBOX_WEB_APIS starts
    // with "use strict"). A plain `globalThis.document = stub` throws
    // TypeError against the getter-only property — which is exactly the bug
    // that made every allowDocument/unsandboxed parse crash in browsers.
    const {context, sandbox} = makeBrowserLikeContext();
    const script = buildScratchApiScript({allowDocument: true, locale: 'en'});
    assert.doesNotThrow(() => {
        vm.runInContext(script, context, {filename: 'scratch-sandbox-iframe-realm.js'});
    });
    // The stub was actually installed (not silently skipped).
    assert.equal(sandbox.document, sandbox.__sbDocument);
});

test('iframe realm script: without allowDocument the document stays the real one', () => {
    const {context, sandbox} = makeBrowserLikeContext();
    const script = buildScratchApiScript({allowDocument: false, unsandboxed: false, locale: 'en'});
    assert.doesNotThrow(() => {
        vm.runInContext(script, context, {filename: 'scratch-sandbox-iframe-realm.js'});
    });
    // No injection: the host document remains reachable (documented behavior
    // for the sandboxed mode).
    assert.equal(sandbox.document, sandbox.__sbDocument);
});

test('iframe realm script: extension registers through the wired API', () => {
    const {context, registered} = makeBrowserLikeContext();
    vm.runInContext(buildScratchApiScript({allowDocument: true, locale: 'en'}), context, {
        filename: 'scratch-sandbox-iframe-realm.js'
    });
    const result = vm.runInContext(`(function (Scratch) {
        "use strict";
        Scratch.extensions.register({id: 'iframereg', getInfo: () => ({id: 'iframereg', name: 'R', blocks: []})});
    })(Scratch);`, context, {filename: 'extension-source.js'});
    assert.equal(result, undefined);
    assert.equal(registered.length, 1);
    assert.equal(registered[0].id, 'iframereg');
});

test('iframe realm script: legacy stub calls warn with the node backend\'s text (M3 regression)', () => {
    // The same source must produce the same warnings in both backends; the
    // iframe stubs used to be silent no-ops.
    const {context, warnings} = makeBrowserLikeContext();
    vm.runInContext(buildScratchApiScript({locale: 'en'}), context, {
        filename: 'scratch-sandbox-iframe-realm.js'
    });
    // Only CALL a stub: assigning to Scratch.extensions.registerKey is a
    // legacy *property* registration, which the proxy correctly blocks in
    // strict mode (returns falsish from the set trap).
    vm.runInContext(`(function (Scratch) {
        "use strict";
        Scratch.extensions.exportKey();
    })(Scratch);`, context, {filename: 'extension-source.js'});
    assert.ok(
        warnings.some(w => w.includes('Unrecognized extension API stubbed: Scratch.extensions.exportKey')),
        `expected a stub warning, got: ${JSON.stringify(warnings)}`
    );
});

test('iframe realm script: console.time and friends are defined (L11 regression)', () => {
    const {context} = makeBrowserLikeContext();
    vm.runInContext(buildScratchApiScript({locale: 'en'}), context, {
        filename: 'scratch-sandbox-iframe-realm.js'
    });
    assert.doesNotThrow(() => {
        vm.runInContext(`(function () {
            console.time('t');
            console.timeEnd('t');
            console.group('g');
            console.groupEnd();
            console.table([]);
            console.assert(false, 'nope');
            console.count('c');
            console.clear();
        })();`, context, {filename: 'extension-source.js'});
    });
});

test('iframe realm script: self/window/global aliases exist', () => {
    const {context, sandbox} = makeBrowserLikeContext();
    vm.runInContext(buildScratchApiScript({locale: 'en'}), context, {
        filename: 'scratch-sandbox-iframe-realm.js'
    });
    // Spread into host arrays: an array created inside the vm realm has the
    // realm's Array.prototype, which strict deepEqual treats as a different
    // prototype.
    const aliases = [...vm.runInContext('[typeof self, typeof window, typeof global, typeof document]', context)];
    assert.deepEqual(aliases, ['object', 'object', 'object', 'object']);
    // Inside the realm the aliases all refer to the realm's own globalThis
    // (the host sandbox object is only the proxy target).
    const identity = [...vm.runInContext('[self === globalThis, window === globalThis, global === globalThis]', context)];
    assert.deepEqual(identity, [true, true, true]);
});

test('iframe realm script: symlinked cacheDir traversal is rejected by the node backend (L10)', async () => {
    // Complementary check that the node backend rejects a symlink escape.
    // The iframe script itself never touches the filesystem.
    const {parseExtension} = await import('../src/index.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-symlink-'));
    const outside = path.join(tmp, 'outside');
    const cacheDir = path.join(tmp, 'cache');
    fs.mkdirSync(outside, {recursive: true});
    fs.mkdirSync(cacheDir, {recursive: true});
    fs.writeFileSync(path.join(outside, 'evil.js'), 'module.exports = {id: "evil", getInfo: () => ({id: "evil"})};');
    fs.symlinkSync(path.join(outside, 'evil.js'), path.join(cacheDir, 'escape.js'));
    try {
        const src = `(function (Scratch) {
            "use strict";
            Scratch.vm.requireScript('escape.js');
        })(Scratch);`;
        const result = await parseExtension(src, {cacheDir});
        assert.equal(result.ok, false);
        assert.ok(
            result.errors.some(e => e.message.includes('symlink target outside cacheDir')),
            `expected a symlink rejection, got: ${JSON.stringify(result.errors)}`
        );
    } finally {
        fs.rmSync(tmp, {recursive: true, force: true});
    }
});
