// test/app-version.test.js — aviso de versión nueva (app-version.js)
// Ejecutar con:  node test/app-version.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'app-version.js'), 'utf8');

function load({ running = 'v143-b10', published = 'v143-b11', online = true, ok = true, offline = false, tried = null, touch = true } = {}) {
    const el = () => ({ children: [], setAttribute() {}, listeners: {}, addEventListener(n, f) { this.listeners[n] = f; }, append(...c) { this.children.push(...c); } });
    const body = [], calls = [], store = { appUpdateTried: tried };
    const ctx = {
        document: {
            addEventListener() {},
            querySelector: () => running ? { getAttribute: () => 'app.min.js?v=' + running } : null,
            getElementById: id => body.find(b => b.id === id) || null,
            createElement: el,
            body: { prepend: b => body.unshift(b) },
        },
        navigator: { onLine: online },
        window: { matchMedia: () => ({ matches: touch }) },
        sessionStorage: { getItem: k => store[k], setItem: (k, v) => { store[k] = v; } },
        location: { href: 'https://x/', reload: () => calls.push('reload') },
        PlayerI18n: { t: k => k },
        fetch: async url => {
            calls.push(url);
            if (offline) throw new Error('offline');
            return { ok, text: async () => `const CACHE_VERSION = '${published}';` };
        },
    };
    vm.createContext(ctx);
    vm.runInContext(CODE + ';this.AppVersion = AppVersion;', ctx);
    return { ctx, body, calls, store };
}
const texts = bar => bar.children.map(c => c.textContent);

(async () => {
    const { AppVersion } = load().ctx;
    assert.ok(AppVersion.isNewer('v143-b11', 'v143-b10'));
    assert.ok(AppVersion.isNewer('v144-b1', 'v143-b90'));
    assert.ok(AppVersion.isNewer('v143-b100', 'v143-b99'), 'compara números, no texto');
    assert.ok(!AppVersion.isNewer('v143-b10', 'v143-b10'));
    assert.ok(!AppVersion.isNewer('v143-b9', 'v143-b10'), 'caché atrasada: sin aviso');
    assert.ok(!AppVersion.isNewer('', 'v143-b10') && !AppVersion.isNewer('v143-b11', 'dev'));

    let t = load();
    await t.ctx.AppVersion.check();
    await t.ctx.AppVersion.check();
    assert.strictEqual(t.body.length, 1, 'un solo aviso');
    assert.deepStrictEqual(texts(t.body[0]), ['updTitle', 'updButton']);

    for (const opts of [{ published: 'v143-b10' }, { online: false }, { ok: false }, { offline: true }, { running: '' }]) {
        t = load(opts);
        await t.ctx.AppVersion.check();
        assert.strictEqual(t.body.length, 0, 'sin aviso: ' + JSON.stringify(opts));
    }

    t = load();
    await t.ctx.AppVersion.check();
    const button = t.body[0].children[1];
    button.listeners.click();
    await new Promise(r => setImmediate(r));
    assert.ok(button.disabled);
    assert.strictEqual(t.store.appUpdateTried, 'v143-b11');
    assert.deepStrictEqual(t.calls.slice(-2), ['https://x/', 'reload']);

    for (const [touch, key] of [[true, 'updHelpTouch'], [false, 'updHelpDesktop']]) {
        t = load({ tried: 'v143-b11', touch });
        await t.ctx.AppVersion.check();
        assert.strictEqual(texts(t.body[0])[2], key);
    }
    console.log('app-version: OK');
})().catch(e => { console.error(e); process.exit(1); });
