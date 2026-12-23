// Las gráficas A:C deben dar las mismas cifras que el cálculo oficial (Inicio, alertas).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function RPETracker() {}
RPETracker.MATCH_LOAD_MULTIPLIER = 1.5;
vm.runInNewContext(read('ewma-calculator.js'), { RPETracker, Date });

const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const t = new RPETracker();
t.players = [];
// Carga idéntica los últimos 200 días: el ratio tiene que ser 1,00 en cualquier periodo
t.sessions = Array.from({ length: 201 }, (_, i) => ({ playerId: 'a', date: daysAgo(i), load: 400, type: 'training' }));

for (const days of [8, 15, 31, 91]) {
    const serie = t.acRatioSeries('a', days);
    assert.strictEqual(serie.length, days);
    assert.ok(serie.every(r => r === 1), `ratio inflado en ${days} días: ${serie[0]}`);
}

// El último punto es la cifra oficial de hoy, con el partido ponderado
t.sessions = [...t.sessions, { playerId: 'a', date: daysAgo(1), load: 600, type: 'match' }];
assert.strictEqual(t.acRatioSeries('a', 14)[13], parseFloat(t.calculateAcuteChronicRatio('a').ratio));
assert.ok(t.acRatioSeries('a', 14)[13] > 1);

// Sin datos suficientes: huecos, no ceros
t.sessions = [{ playerId: 'a', date: daysAgo(2), load: 400, type: 'training' }];
assert.ok(t.acRatioSeries('a', 14).every(r => r === null));
assert.ok(t.acRatioSeries('sin-sesiones', 14).every(r => r === null));

// Las gráficas no vuelven a calcular el ratio por su cuenta
const analytics = read('app-analytics.js');
assert.ok(!/lambda/i.test(analytics), 'app-analytics.js vuelve a calcular EWMA');
assert.ok(!/ac-season|_acSeason/.test(analytics + read('styles.css')), 'queda el selector de temporadas');

console.log('✓ ac-series');
