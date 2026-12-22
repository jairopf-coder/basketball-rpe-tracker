// test/injury-rehab.test.js
// Readaptación vive dentro de Lesiones → Gestión: carga de 7 días en la tarjeta de cada lesión activa.
// Ejecutar con:  node test/injury-rehab.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const day = off => { const d = new Date(); d.setDate(d.getDate() + off); return d.toISOString(); };

function load() {
    const ctx = vm.createContext({
        console,
        window: {},
        document: { getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} } },
        esc: s => String(s).replace(/</g, '&lt;'),
        formatDMY: d => String(d),
        PlayerTokens: { get: () => '#111111', avatar: () => '' },
        Icon: { html: () => '' },
    });
    vm.runInContext('function RPETracker() {}', ctx);
    vm.runInContext(read('weekplan-medical.js'), ctx);
    const app = vm.runInContext('new RPETracker()', ctx);
    app.players = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }];
    app.activePlayers = app.players;
    app.sessions = [{ playerId: 'b', date: day(-1), load: 1000 }];
    return app;
}
const injury = extra => Object.assign({ id: 'i1', playerId: 'a', status: 'active', rtpPhase: 3, startDate: day(-10) }, extra);
const render = (app, load7d, extra) => {
    app.sessions = [{ playerId: 'b', date: day(-1), load: 1000 }, { playerId: 'a', date: day(-1), load: load7d }];
    return app._renderRehabLoadCells(injury(extra));
};

const app = load();

let html = render(app, 300);
assert.ok(html.includes('30%') && html.includes('objetivo 20–40%'), 'porcentaje y objetivo de la fase');
assert.ok(!html.includes('⚠️'), 'dentro del objetivo no avisa');
assert.ok(!render(app, 50).includes('⚠️'), 'por debajo del objetivo no avisa');
assert.ok(!render(app, 400).includes('⚠️'), 'en el límite no avisa');
assert.ok(render(app, 410).includes('⚠️ 41%'), 'por encima del objetivo avisa');
assert.ok(render(app, 1000, { rtpPhase: 6 }).includes('objetivo 100%'), 'fase 6');
assert.ok(render(app, 100, { rtpPhase: '2' }).includes('objetivo 0–20%'), 'fase guardada como texto');
assert.ok(render(app, 100, { rtpPhase: undefined }).includes('objetivo 0–20%'), 'sin fase = fase 1');
assert.ok(render(app, 100, { notes: '<b>x' }).includes('&lt;b>x'), 'notas escapadas');

app.sessions = [];
assert.ok(app._renderRehabLoadCells(injury()).includes('>—<'), 'sin carga del equipo no hay porcentaje');
assert.strictEqual(app._renderRehabLoadCells(injury({ status: 'recovered' })), '', 'recuperadas sin bloque');
assert.strictEqual(app._renderRehabLoadCells(injury({ playerId: 'zz' })), '', 'jugadora inexistente');

// La tarjeta incluye el bloque en Gestión y la pestaña antigua ya no existe
app.injuries = [injury()];
assert.ok(app._renderInjGestion().includes('med-rehab-load'));
assert.ok(!/renderRehabLoad\b|rehabLoadView|view: 'rehab'/.test(read('app.js') + read('index.html') + read('weekplan-medical.js')));

console.log('✓ injury-rehab: OK');
