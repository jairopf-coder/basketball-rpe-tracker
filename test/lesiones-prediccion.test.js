// test/lesiones-prediccion.test.js
// El riesgo de lesión vive en Lesiones → Gestión y la media del equipo excluye lesionadas.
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

// Gestión: solo activas y, debajo, el riesgo
let html = app._renderInjGestion();
assert.strictEqual((html.match(/med-injury-card/g) || []).length > 0, true);
assert.ok(!/recuperada|historial|Alta 2026-10-20/i.test(html), 'sin recuperadas ni botón de historial');
assert.ok(html.includes('id="injuryPredictionView"'));

let painted = 0, out = '';
const risk = { set innerHTML(v) { out = v; } };
ctx.document.getElementById = id => (id === 'injuryView' ? { set innerHTML(v) {} } : null);
const real = () => vm.runInContext(read('injury-prediction.js'), ctx);
app.renderInjuryPredictionDashboard = () => { painted++; };
app._injHubTab('disponibilidad');
assert.strictEqual(painted, 0);
app._injHubTab('gestion');
assert.strictEqual(painted, 1);

// Lista de riesgo: TODAS las jugadoras, de más a menos riesgo
delete app.renderInjuryPredictionDashboard;
real();
const P = (riskLevel, probability, confidence = 'medium') => ({ riskLevel, probability, confidence,
    sessionCount: 9, colorHex: '#000', message: 'mensaje', factors: [], recommendations: ['Subir carga'] });
const preds = { a: P('low', 30), b: P('high', 80, 'low'), c: P('minimal', 10), d: P('unknown', 0, 'none') };
app.predictInjuryRisk = id => preds[id];
app._fullHistoryLoaded = true;
ctx.document.getElementById = id => (id === 'injuryPredictionView' ? risk : null);
app.renderInjuryPredictionDashboard();
const rows = out.match(/<details class="risk-row"[\s\S]*?<\/details>/g);
assert.strictEqual(rows.length, 4);
assert.deepStrictEqual(rows.map(r => r.match(/pred-level-badge--(\w+)/)[1]), ['high', 'low', 'minimal', 'unknown']);
assert.ok(rows[0].includes('&lt;Bea>') && !rows[0].includes('<Bea>'), 'nombre escapado');
assert.ok(rows[0].includes('pocos datos') && rows[0].includes('Subir carga'));
assert.ok(rows[1].includes('Lesionada') && !rows[1].includes('Subir carga'), 'a la lesionada no se le recomienda carga');
assert.ok(rows[0].includes('Alto · 80%'), 'nivel y porcentaje juntos');
assert.ok(rows[3].includes('Sin datos') && !rows[3].includes('0%'));
assert.ok(!/<details class="risk-row" open/.test(out), 'plegadas por defecto');
app._predState.expanded.add('b');
app.renderInjuryPredictionDashboard();
assert.ok(/<details class="risk-row" open/.test(out), 'recuerda la abierta al repintar');
app.activePlayers = [];
app.renderInjuryPredictionDashboard();
assert.ok(out.includes('No hay jugadoras'));

// El apartado suelto ya no existe
assert.ok(!/view: 'prediction'|case 'prediction'/.test(read('app.js') + read('weekplan-medical.js')));
assert.ok(!read('index.html').includes('predictionView'));
assert.ok(!/_predSelectAll|_predToggleSelect|pred-mini/.test(read('injury-prediction.js') + read('styles.css')));

console.log('✓ lesiones-prediccion: OK');
