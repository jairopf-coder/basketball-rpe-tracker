// test/lesiones-estimacion.test.js — fecha estimada de recuperación
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const ctx = vm.createContext({ RPETracker: function () {}, AppReady: { dom() {} }, toLocalISODate: () => '2026-12-21', window: {}, document: {} });
vm.runInContext(read('injury-management.js'), ctx);
const WM = read('weekplan-medical.js');
const from = WM.indexOf('RPETracker.prototype._recoveryEstimate');
vm.runInContext(WM.slice(from, WM.indexOf('// ====', from)), ctx);
const t = new ctx.RPETracker();
t._injuryDays = () => 20;
const est = (expectedDate, status = 'active') => t._recoveryEstimate({ status, expectedDate });

assert.strictEqual(est('2026-12-31'), 'Queda 33% · 10 días');
assert.strictEqual(est('2026-12-22'), 'Queda 5% · 1 día');
assert.strictEqual(est('2027-01-10'), 'Queda 50% · 20 días', 'cambio de año');
assert.strictEqual(est('2026-12-21'), 'Prevista para hoy');
assert.strictEqual(est('2026-12-17'), 'Superada hace 4 días');
assert.strictEqual(est(null), '');
assert.strictEqual(est('2026-12-31', 'recovered'), '');
// La fecha se conserva al cargar desde Firebase
assert.strictEqual(vm.runInContext("new Injury({ expectedDate: '2026-12-31' }).expectedDate", ctx), '2026-12-31');

console.log('✓ lesiones-estimacion: OK');
