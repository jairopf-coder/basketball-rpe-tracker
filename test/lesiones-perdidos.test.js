// test/lesiones-perdidos.test.js — entrenos y partidos perdidos por lesión
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const ctx = vm.createContext({
    RPETracker: function () {},
    AppReady: { dom() {} },
    toLocalISODate: () => '2026-12-20',
    window: {}, document: {}
});
vm.runInContext(read('injury-management.js'), ctx);
const WM = read('weekplan-medical.js');
const from = WM.indexOf('RPETracker.prototype._calcMissedByType');
vm.runInContext(WM.slice(from, WM.indexOf('// ── Inline correlation', from)), ctx);

const day = d => `2026-12-${String(d).padStart(2, '0')}`;
const S = (playerId, d, type = 'training', timeOfDay = 'tarde') => ({ playerId, type, timeOfDay, date: day(d) + 'T18:00' });
const t = new ctx.RPETracker();
const inj = extra => Object.assign({ playerId: 'a', startDate: day(1), status: 'active', history: [] }, extra);
Object.assign(t, { players: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], availability: {}, injuries: [inj()] });
const missed = (injury, type = 'training') => { t.injuries = [injury]; return t._calcMissedByType(injury, type); };

// 10 entrenos con dos compañeras cada uno: son 10, no 20 ni 7
t.sessions = [];
for (let d = 2; d <= 11; d++) t.sessions.push(S('b', d), S('c', d));
assert.strictEqual(missed(inj()), 10);

// Entrenar un día descuenta solo ese día
t.sessions.push(S('a', 5));
assert.strictEqual(missed(inj()), 9);

// Doble turno cuenta dos; partidos aparte; gimnasio no cuenta
t.sessions.push(S('b', 2, 'training', 'mañana'), S('b', 6, 'match'), S('c', 6, 'match'), S('b', 7, 'gym'));
assert.strictEqual(missed(inj()), 10);
assert.strictEqual(missed(inj(), 'match'), 1);

// Con alta: desde el día del alta no cuenta
const closed = inj({ status: 'recovered', endDate: day(8), history: [{ date: day(8), phase: 6 }] });
assert.strictEqual(missed(closed), 6);   // días 2-7 menos el 5, más el turno de mañana
assert.strictEqual(missed(closed, 'match'), 1);

// Recaída: alta el 4, vuelve a la baja el 9 (quedan 2, 3, 9, 10, 11 y la mañana del 2)
const relapse = inj({ history: [{ date: day(4), phase: 6 }, { date: day(9), phase: 1, reopenedAfter: day(4) }] });
assert.strictEqual(missed(relapse), 6);
assert.strictEqual(missed(relapse, 'match'), 0);

assert.strictEqual(missed(inj({ startDate: '' })), 0);
console.log('✓ lesiones-perdidos: OK');
