// Días anteriores y hora del partido (player-view.js, security.js, app-sessions.js). Uso: node test/player-days.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const data = {};
const sent = [];
const el = () => ({ style: {}, innerHTML: '', remove() {}, firstElementChild: null });
let screen;
const ctx = vm.createContext({
    console, setTimeout, clearTimeout, Icon: { html: () => '' },
    window: { firebaseDB: { ref: p => ({
        once: async () => ({ val: () => null, exists: () => false }), on() {},
        set: async v => { sent.push([p, v]); },
    }) } },
    localStorage: { getItem: k => data[k] || null, setItem: (k, v) => { data[k] = String(v); }, removeItem: k => { delete data[k]; } },
    document: { getElementById: id => (id === 'app' ? el() : null), createElement: () => (screen = el()), body: { appendChild() {} }, querySelectorAll: () => [] },
    AppAuth: { _currentUser: { uid: 'u1' } },
    PlayerI18n: { t: k => (k === 'dateLocale' ? 'es-ES' : k), getLang: () => 'es', toggleHTML: () => '', rpeLabels: () => Array(11).fill('x'), wellnessMeta: () => Object.fromEntries(['sleep','fatigue','mood','pain'].map(k => [k, { label: k, subs: [] }])) },
    toLocalISODate: d => (d || new Date()).toISOString().slice(0, 10),
});
vm.runInContext(read('player-view.js') + '\nthis.V = PlayerView;\n' + read('security.js').match(/const SafeData = \{[\s\S]*?\n\};/)[0] + '\nthis.S = SafeData;', ctx);
const V = ctx.V;
const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

(async () => {
    V.show();
    // Partido: sin elegir mañana o tarde no se envía
    V._goRpeType();
    V._onRpeDate(day(2));
    V._selectRpeType('match');
    V._onRpeValue(7);
    await V._onSubmitRpe();
    assert.strictEqual(sent.length, 0);
    V._onMatchTime('afternoon');
    await V._onSubmitRpe();
    assert.strictEqual(sent[0][0], `playerRpeReports/u1/${day(2)}/match`);
    assert.strictEqual(sent[0][1].timeOfDay, 'afternoon');
    assert.strictEqual(ctx.S.rpeEntry(sent[0][1], 'u1', day(2), 'match').timeOfDay, 'afternoon');

    // Una fecha fuera del margen vuelve a hoy
    V._goWellness();
    V._onDate(day(30));
    assert.ok(screen.innerHTML.includes(`value="${day(0)}"`));

    // Con hoy ya enviado, se puede responder otro día, sin sobrescribir el de hoy
    data.pv_wellness = JSON.stringify({ u1: { [day(0)]: {} } });
    V._goWellness();
    assert.ok(screen.innerHTML.includes('pvSentDay') && !screen.innerHTML.includes('pv-submit-btn'));
    V._onDate(day(1));
    assert.ok(screen.innerHTML.includes('pv-submit-btn'));
    console.log('✓ player-days.test.js');
})().catch(e => { console.error(e); process.exit(1); });
