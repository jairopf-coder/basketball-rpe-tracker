// test/lesiones-prediccion.test.js
// Predicción vive en Lesiones, las recuperadas salen plegadas y la media del equipo excluye lesionadas.
// Ejecutar con:  node test/lesiones-prediccion.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const day = off => { const d = new Date(); d.setDate(d.getDate() + off); return d.toISOString(); };

const ctx = vm.createContext({
    console,
    window: {},
    document: { getElementById: () => null, createElement: () => ({ style: {} }), head: { appendChild() {} } },
    esc: s => String(s).replace(/</g, '&lt;'),
    formatDMY: d => String(d),
    PlayerTokens: { avatar: () => '' },
    Icon: { html: () => '' },
    requestAnimationFrame() {},
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('weekplan-medical.js'), ctx);
const app = vm.runInContext('new RPETracker()', ctx);
app._calcMissedByType = () => 0;   // el recuento se prueba en lesiones-perdidos.test.js

app.players = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id === 'b' ? '<Bea>' : id.toUpperCase() }));
app.activePlayers = app.players;
const old = { id: 'r1', playerId: 'b', status: 'recovered', startDate: '2026-10-01', endDate: '2026-10-20' };
app.injuries = [{ id: 'i1', playerId: 'a', status: 'active', startDate: day(-5) },
                { id: 'i2', playerId: 'c', status: 'active', startDate: day(-5) }, old];

// Media del equipo: fuera la propia jugadora y la otra lesionada (c)
app.sessions = [['a', 100], ['b', 600], ['c', 50], ['d', 400]].map(([playerId, load]) => ({ playerId, load, date: day(-1) }));
let data = app._getRehabLoadData(app.injuries[0], app.players[0]);
assert.strictEqual(data.teamLoad7d, 500);
assert.strictEqual(data.pct, 20);
app.activePlayers = app.players.filter(p => p.id === 'a' || p.id === 'c');
data = app._getRehabLoadData(app.injuries[0], app.players[0]);
assert.strictEqual(data.teamLoad7d, 0, 'sin compañeras sanas no hay media');
app.activePlayers = app.players;

// Recuperadas plegadas; las activas siguen como tarjeta completa
let html = app._renderInjGestion();
assert.strictEqual((html.match(/<details class="ijh-recovered" /g) || []).length, 1);
assert.ok(!/<details class="ijh-recovered" open/.test(html), 'por defecto cerrada');
assert.ok(html.includes('&lt;Bea>') && !html.includes('<Bea>'), 'nombre escapado');
assert.ok(html.includes('Alta 2026-10-20'));
assert.ok(html.indexOf('med-injury-card') < html.indexOf('<details'), 'las activas quedan fuera del desplegable');
app._injOpenRecovered.add('r1');
assert.ok(/<details class="ijh-recovered" open/.test(app._renderInjGestion()), 'recuerda la abierta al repintar');
assert.strictEqual(app._renderRecoveredItem({ id: 'x', playerId: 'zz' }), '');

// Pestaña Predicción
let painted = 0, out = '';
ctx.document.getElementById = id => (id === 'injuryView' ? { set innerHTML(v) { out = v; } } : null);
app.renderInjuryPredictionDashboard = () => { painted++; };
app._injHubTab('gestion');
assert.strictEqual(painted, 0);
app._injHubTab('prediction');
assert.ok(out.includes('id="injuryPredictionView"'));
assert.strictEqual(painted, 1);

// El apartado suelto ya no existe
assert.ok(!/view: 'prediction'|case 'prediction'/.test(read('app.js')));
assert.ok(!read('index.html').includes('predictionView'));
assert.ok(!/_predSelectAll|_predToggleSelect|pred-mini/.test(read('injury-prediction.js') + read('styles.css')));

console.log('✓ lesiones-prediccion: OK');
