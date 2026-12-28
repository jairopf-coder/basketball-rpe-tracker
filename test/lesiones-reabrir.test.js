// test/lesiones-reabrir.test.js — alta, recaída y alta por error
'use strict';
process.env.TZ = 'Europe/Madrid';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

let now = '2026-12-01';
class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [now + 'T12:00:00Z'])); }
}
const ctx = vm.createContext({
    Date: FakeDate,
    RPETracker: function () {},
    AppReady: { dom() {} },
    toLocalISODate: d => d.toISOString().slice(0, 10),
    AppConfirm: { show: () => ({ then: fn => fn(true) }) },
    window: {}, document: { getElementById: () => null, head: { appendChild() {} }, createElement: () => ({}) }
});
vm.runInContext(read('injury-management.js') + read('injury-management-2.js'), ctx);
const card = read('weekplan-medical.js');
const from = card.indexOf('RPETracker.prototype._injuryDays');
vm.runInContext(card.slice(from, card.indexOf('// ====', from)), ctx);

function setup() {
    const t = new ctx.RPETracker();
    Object.assign(t, { players: [{ id: 'a' }], availability: {}, saveInjuries() {}, showToast() {} });
    t.injuries = [vm.runInContext("new Injury({ id: 'i', playerId: 'a', startDate: '2026-12-01' })", ctx)];
    now = '2026-12-11'; t.markAsRecovered('i');
    return t;
}
const state = (t, d) => t.getPlayerParticipation('a', d);

// Recaída: entrenó del 11 al 14
let t = setup();
let inj = t.injuries[0];
assert.strictEqual(inj.endDate, '2026-12-11');
assert.strictEqual(inj.getDaysInjured(), 10);
now = '2026-12-15'; t.reopenInjury('i', false);
assert.strictEqual(inj.status, 'active');
assert.strictEqual(inj.endDate, null);
assert.deepStrictEqual(['2026-12-05', '2026-12-11', '2026-12-14', '2026-12-15'].map(d => state(t, d)), ['out', 'full', 'full', 'out']);
now = '2026-12-20'; assert.strictEqual(inj.getDaysInjured(), 16, '10 + 6 (hoy incluido como antes), sin los 4 con alta');

// Segunda alta y segunda recaída: se descuentan los dos tramos
t.markAsRecovered('i');
now = '2026-12-23'; t.reopenInjury('i', false);
now = '2026-12-25'; assert.strictEqual(inj.getDaysInjured(), 18);

// Alta por error: como si no hubiera existido
t = setup(); inj = t.injuries[0];
now = '2026-12-15'; t.reopenInjury('i', true);
assert.strictEqual(inj.history.length, 0);
assert.strictEqual(state(t, '2026-12-12'), 'out');
assert.strictEqual(inj.getDaysInjured(), 15);

// Recaída el mismo día y alta antigua sin historial
t = setup(); t.reopenInjury('i', false);
assert.strictEqual(state(t, '2026-12-11'), 'out');
t = setup(); inj = t.injuries[0]; inj.history = [];
now = '2026-12-13'; t.reopenInjury('i', false);
assert.strictEqual(state(t, '2026-12-12'), 'full');

// Repetir la acción sobre una lesión activa no hace nada
const before = inj.history.length;
t.reopenInjury('i', false);
assert.strictEqual(inj.history.length, before);

for (const [date, kept] of [['2026-12-12', null], ['2026-12-30', '2026-12-30']]) {
    now = '2026-12-01'; t = setup(); inj = t.injuries[0]; inj.expectedDate = date;
    now = '2026-12-15'; t.reopenInjury('i', false);
    assert.strictEqual(inj.expectedDate, kept);
}

console.log('✓ lesiones-reabrir: OK');
