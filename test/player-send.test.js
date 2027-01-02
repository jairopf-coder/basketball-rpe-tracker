// Envíos de la jugadora sin cobertura o rechazados (player-view.js, código real). Uso: node test/player-send.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'player-view.js'), 'utf8');

function setup() {
    const net = { mode: 'ok', sent: [], connected: null };
    const data = {};
    const el = () => ({ style: {}, innerHTML: '', remove() {}, firstElementChild: null });
    let screen;
    const db = { ref: p => ({
        once: async () => ({ val: () => (p.endsWith('playerId') ? 'p1' : net.saved ? net.saved(p) : null), exists: () => false }),
        on: (_, cb) => { net.connected = cb; },
        set: v => net.mode === 'offline' ? new Promise(() => {})
            : net.mode === 'denied' ? Promise.reject(Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }))
            : (net.sent.push([p, v]), Promise.resolve()),
    }) };
    const ctx = vm.createContext({
        console, clearTimeout, Icon: { html: () => '' }, setTimeout: fn => setTimeout(fn, 5),
        window: { firebaseDB: db },
        localStorage: { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } },
        document: { getElementById: id => (id === 'app' ? el() : null), createElement: () => (screen = el()), body: { appendChild() {} }, querySelectorAll: () => [] },
        AppAuth: { _currentUser: { uid: 'u1' } },
        PlayerI18n: { t: k => (k === 'dateLocale' ? 'es-ES' : k), getLang: () => 'es', toggleHTML: () => '', rpeLabels: () => [] },
        toLocalISODate: () => '2026-12-26',
    });
    vm.runInContext(src + '\nthis.V = PlayerView;', ctx);
    ctx.V.show();
    const send = async () => {
        ['sleep', 'fatigue', 'mood', 'pain'].forEach(k => ctx.V._onWellness(k, 4));
        await ctx.V._onSubmitWellness();
    };
    const queue = () => JSON.parse(data.pv_offline_q || '[]');
    return { net, data, send, queue, V: ctx.V, html: () => screen.innerHTML };
}
const wait = () => new Promise(r => setTimeout(r, 40));

(async () => {
    let t = setup();
    await t.send();
    assert.strictEqual(t.queue().length, 0);
    assert.ok(t.html().includes('pvDoneTitle'));
    assert.strictEqual(t.net.sent[0][1].playerId, 'p1');

    // Sin cobertura: no se queda colgado, queda en el móvil y sale al reconectar
    t = setup();
    t.net.mode = 'offline';
    await t.send();
    assert.strictEqual(t.queue().length, 1);
    assert.ok(t.html().includes('pvPendingTitle'));
    t.net.mode = 'ok';
    t.net.connected({ val: () => true });
    await wait();
    assert.strictEqual(t.queue().length, 0);
    assert.ok(!t.html().includes('pvPendingTitle'));

    // Rechazado: no se muestra como enviado ni como respondido
    t = setup();
    t.net.mode = 'denied';
    await t.send();
    assert.strictEqual(t.queue().length, 0);
    assert.ok(!t.html().includes('pvDoneTitle'));
    assert.ok(!t.data.pv_wellness);

    // Pendiente que luego se rechaza: se puede repetir y se avisa. Lo de otra cuenta no se toca
    t = setup();
    t.net.mode = 'offline';
    await t.send();
    t.data.pv_offline_q = JSON.stringify([...t.queue(), { path: 'wellnessPlayer/u2/2026-12-26', data: {} }]);
    t.net.mode = 'denied';
    t.V._goMenu();
    await t.V._drainQueue();
    assert.deepStrictEqual(t.queue().map(i => i.path), ['wellnessPlayer/u2/2026-12-26']);
    assert.ok(t.html().includes('pvRejected'));
    assert.strictEqual(JSON.parse(t.data.pv_wellness).u1['2026-12-26'], undefined);
    // Reintento de algo que ya llegó (las reglas no dejan reescribir): cuenta como enviado
    t = setup();
    t.net.mode = 'offline';
    await t.send();
    const item = t.queue()[0];
    t.net.saved = p => (p === item.path ? item.data : null);
    t.net.mode = 'denied';
    await t.V._drainQueue();
    assert.strictEqual(t.queue().length, 0);
    assert.ok(!t.html().includes('pvRejected'));
    assert.ok(t.data.pv_wellness.includes('u1'));
    console.log('✓ player-send.test.js');
})().catch(e => { console.error(e); process.exit(1); });
