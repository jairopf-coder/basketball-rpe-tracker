// test/gps-loads.test.js — Cargas objetivas del GPS.  node test/gps-loads.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({ RPETracker: function () {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'gps-loads.js'), 'utf8'), ctx);

const gps = k => ({ distanceM: 4000 * k, highMetabolicDistanceM: 1000 * k, highAccelerations: 10 * k,
    maxAccelerations: 2 * k, highDecelerations: 8 * k, directionChanges: 20 * k, jumps: 30 * k });
function tracker(factors) {
    const T = new ctx.RPETracker();
    T.sessions = factors.map((_, i) => ({ id: 's' + i, playerId: 'p', date: `2026-10-${String(i + 1).padStart(2, '0')}` }));
    T.gpsData = Object.fromEntries(factors.map((k, i) => ['s' + i, { p: gps(k) }]));
    return T;
}

const full = tracker([1, 1, 1, 1, 1, 1.5]).calculateGpsLoads('p', 's5');
assert.deepStrictEqual([full.metab.value, full.neuro.value, full.total.value, full.total.preliminary], [150, 150, 300, false]);
assert.strictEqual(tracker([1, 1]).calculateGpsLoads('p', 's1').total.preliminary, true);
assert.strictEqual(tracker([1]).calculateGpsLoads('p', 's0').total, null, 'sin sesiones anteriores');
const noNeuro = tracker([1, 1]);
noNeuro.gpsData.s1.p = { distanceM: 4000 };
const r = noNeuro.calculateGpsLoads('p', 's1');
assert.ok(r.metab.value === 100 && r.neuro === null && r.total === null, 'falta una carga');
assert.strictEqual(tracker([1]).calculateGpsLoads('p', 'x').total, null);
console.log('  ✅ cargas GPS: 100 = habitual, preliminar y datos ausentes');

// El filtro Solo entrenos / Solo partidos también acota la media.
const mixed = tracker([1, 2, 1]);
mixed.sessions[1].type = 'match';
assert.strictEqual(mixed.calculateGpsLoads('p', 's2').metab.value, 67, 'todo junto');
mixed._applyGpsTypeFilter = list => list.filter(s => s.type !== 'match');
assert.strictEqual(mixed.calculateGpsLoads('p', 's2').metab.value, 100, 'solo entrenos');
console.log('  ✅ la media respeta el filtro por tipo');
