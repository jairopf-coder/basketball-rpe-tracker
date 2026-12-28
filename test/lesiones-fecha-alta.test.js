// test/lesiones-fecha-alta.test.js — corregir la fecha de alta
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({ RPETracker: function () {}, AppReady: { dom() {} }, toLocalISODate: () => '2026-12-20', window: {}, document: {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'injury-management.js'), 'utf8'), ctx);
const t = new ctx.RPETracker();
Object.assign(t, { players: [{ id: 'a' }], availability: {} });
const make = extra => {
    ctx.data = Object.assign({ playerId: 'a', startDate: '2026-12-01', status: 'recovered', endDate: '2026-12-20', history: [{ date: '2026-12-20', phase: 6 }] }, extra);
    const inj = vm.runInContext('new Injury(data)', ctx);
    t.injuries = [inj];
    return inj;
};
const state = d => t.getPlayerParticipation('a', d);

// Alta atrasada: cambian la fecha y la participación
let inj = make();
t._setDischargeDate(inj, '2026-12-15');
assert.strictEqual(inj.endDate, '2026-12-15');
assert.strictEqual(inj.history.length, 1);
assert.deepStrictEqual(['2026-12-14', '2026-12-15', '2026-12-18'].map(state), ['out', 'full', 'full']);

// Fechas no válidas: futura, antes de la lesión o vacía
['2026-12-21', '2026-11-30', ''].forEach(d => { t._setDischargeDate(inj, d); assert.strictEqual(inj.endDate, '2026-12-15', d); });

// Sin entrada de alta en el historial (lesiones antiguas)
inj = make({ history: [] });
t._setDischargeDate(inj, '2026-12-10');
assert.strictEqual(state('2026-12-09'), 'out');
assert.strictEqual(state('2026-12-10'), 'full');

// Con recaída: no antes de ella; el mismo día sí, y queda de alta
inj = make({ history: [{ date: '2026-12-05', phase: 6 }, { date: '2026-12-10', phase: 1, reopenedAfter: '2026-12-05' }, { date: '2026-12-20', phase: 6 }] });
t._setDischargeDate(inj, '2026-12-09');
assert.strictEqual(inj.endDate, '2026-12-20');
t._setDischargeDate(inj, '2026-12-10');
assert.deepStrictEqual(['2026-12-04', '2026-12-07', '2026-12-10'].map(state), ['out', 'full', 'full']);

// Una lesión activa no se toca
inj = make({ status: 'active', endDate: null, history: [] });
t._setDischargeDate(inj, '2026-12-10');
assert.strictEqual(inj.endDate, null);

console.log('✓ lesiones-fecha-alta: OK');
