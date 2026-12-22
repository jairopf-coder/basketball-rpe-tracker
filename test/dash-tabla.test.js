// Tabla de Inicio: RPE 7d, filtro por grupo y marcas individuales de la barra A:C.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({
    esc: String, PlayerTokens: { avatar: () => '' }, window: {},
    document: { createElement: () => ({}), head: { appendChild() {} }, getElementById: () => null },
});
vm.runInContext(`function RPETracker() {}
function toLocalISODate(d) { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }`, ctx);
['ewma-calculator.js', 'dashboard-comparison.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx));

const t = vm.runInContext('new RPETracker()', ctx);
const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return vm.runInContext('toLocalISODate', ctx)(d); };
t.sessions = [{ playerId: 'a', date: day(0), rpe: 6 }, { playerId: 'a', date: day(6), rpe: 8 }, { playerId: 'a', date: day(7), rpe: 1 }];
t.calculateReadiness = () => null;
t.getPlayerThresholds = () => ({ low: 0.6, opt: 1.2, high: 1.6 });
t.renderDashboard = () => {};

assert.strictEqual(t._dashRpe7d('a'), 7, 'solo los últimos 7 días');
assert.strictEqual(t._dashRpe7d('b'), null, 'sin sesiones');

const entry = (id, group, extra) => Object.assign({ player: { id, name: id }, group, out: group === 'out', r: 1,
    ratio: { ratio: '1.00', confidence: 'high' }, st: { color: 'g', cls: 'wh-good' } }, extra);
const entries = [entry('a', 'ok'), entry('b', 'out')];

let html = t._renderPlayersTable(entries);
assert.ok(html.includes('left:30%') && html.includes('left:60%'), 'marcas según umbrales');
assert.strictEqual((html.match(/class="db-ac"/g) || []).length, 1, 'la que está fuera no tiene barra');

t.filterDashBy('out');
html = t._renderPlayersTable(entries);
assert.ok(html.includes('db-player-name">b') && !html.includes('db-player-name">a'), 'filtra por grupo');
t.filterDashBy('caution');
assert.ok(t._renderPlayersTable(entries).includes('Ninguna jugadora'), 'grupo vacío');
t.filterDashBy('caution');
assert.ok(t._renderPlayersTable(entries).includes('db-player-name">a'), 'segundo toque quita el filtro');

console.log('✓ dash-tabla');
