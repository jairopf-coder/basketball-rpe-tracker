// Ventana de carga inicial de sesiones: siempre desde el 1 de agosto de la temporada en curso.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'store.js'), 'utf8');
const match = src.match(/function getCurrentSeasonWindowStart[\s\S]*?\r?\n}/);
assert.ok(match, 'no se encuentra getCurrentSeasonWindowStart en store.js');
const start = vm.runInNewContext(`(${match[0]})`);

const cases = [
    [new Date(2026, 7, 1), '2026-08-01'],
    [new Date(2026, 11, 31), '2026-08-01'],
    [new Date(2027, 0, 1), '2026-08-01'],
    [new Date(2027, 6, 31), '2026-08-01'],
    [new Date(2027, 7, 1), '2027-08-01'],
];
cases.forEach(([now, expected]) => assert.strictEqual(start(now), expected, now.toDateString()));

console.log('✅ season-window: OK');
