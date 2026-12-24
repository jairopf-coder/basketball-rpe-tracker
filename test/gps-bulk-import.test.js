// test/gps-bulk-import.test.js — Importación de varios CSV de Oli.
// Ejecutar con:  node test/gps-bulk-import.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({ RPETracker: function () {}, window: {}, console });
['gps-tracking.js', 'gps-bulk-import.js'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx));
const J = v => JSON.parse(JSON.stringify(v));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

const HEADER = '"Nombre del Jugador","Fecha","Tipo de Sesión","Distancia de Potencia Metabólica Alta (m)","RPE","s-RPE"';
const csv = (date, type, names) => [HEADER, ...names.map(n => `"${n}","${date}","${type}","1314.9","0","0"`)].join('\n');
const ses = (id, playerId, date, type = 'training', timeOfDay = 'evening') =>
    ({ id, playerId, date: date + 'T18:00:00', type, timeOfDay });

function tracker(sessions) {
    const T = new ctx.RPETracker();
    T.players = [{ id: 'p1', name: 'Ana', lastName: 'Ruiz' }, { id: 'p2', name: 'Berta', lastName: 'Sanz' }];
    T.playerFullName = p => `${p.name} ${p.lastName}`;
    T.sessions = sessions;
    T.gpsData = {};
    T.saves = 0;
    T.saveGpsData = () => { T.saves++; };
    return T;
}
const read = (T, date, type, names, file = date + '.csv') => T._gpsBulkReadFile(file, csv(date, type, names));
const base = [ses('a1', 'p1', '2026-12-19', 'match'), ses('a2', 'p2', '2026-12-19', 'match'), ses('b1', 'p1', '2026-12-21')];

console.log('\nImportación múltiple GPS');

test('lee fecha, tipo y distancia metabólica alta; no importa el RPE de Oli', () => {
    const f = read(tracker([]), '2026-12-19', 'GAME', ['Ana Ruiz']);
    assert.strictEqual(f.date, '2026-12-19');
    assert.strictEqual(f.oliType, 'GAME');
    assert.strictEqual(f.records[0].highMetabolicDistanceM, 1314.9);
    assert.ok(!('oliRpe' in f.records[0]) && !('oliSrpe' in f.records[0]));
});
test('archivo vacío o con varias fechas: error', () => {
    const T = tracker([]);
    assert.ok(T._gpsBulkReadFile('x.csv', 'a,b\n1,2').error);
    const mixed = csv('2026-12-19', 'GAME', ['Ana Ruiz']) + '\n"Berta Sanz","2026-12-20","GAME","1","0","0"';
    assert.ok(T._gpsBulkReadFile('y.csv', mixed).error);
});
test('propone sesión si solo hay una; con dos turnos o sin sesión no elige', () => {
    const T = tracker(base);
    const propose = (date, type) => T._gpsBulkPropose({ date, oliType: type }, T._gpsSessionGroups()).proposedId;
    assert.strictEqual(propose('2026-12-19', 'GAME'), 'a1');
    assert.strictEqual(propose('2026-12-19', 'TRAINING'), '');
    assert.strictEqual(propose('2026-12-25', 'TRAINING'), '');
    T.sessions = [...base, ses('c1', 'p1', '2026-12-21', 'training', 'morning')];
    assert.strictEqual(propose('2026-12-21', 'TRAINING'), '');
});
test('cada nombre aparece una sola vez entre todos los archivos', () => {
    const T = tracker(base);
    const names = T._gpsBulkNames([
        read(T, '2026-12-19', 'GAME', ['Ana Ruiz', 'Desconocida']),
        read(T, '2026-12-21', 'TRAINING', ['ANA RUIZ', 'Desconocida'])
    ]);
    assert.deepStrictEqual(J(names.map(n => n.playerId)), ['p1', '']);
});
test('guarda en la sesión de cada jugadora, sustituye y resume', () => {
    const T = tracker(base);
    T.gpsData = { a1: { p1: { distanceM: 1 } } };
    assert.strictEqual(T._gpsBulkExisting('a1'), 1);
    const files = [read(T, '2026-12-19', 'GAME', ['Ana Ruiz', 'Berta Sanz', 'Otra']),
        read(T, '2026-12-21', 'TRAINING', ['Ana Ruiz', 'Berta Sanz'])];
    const { results } = T._gpsBulkApply(files, ['a1', 'b1'], { 'ana ruiz': 'p1', 'berta sanz': 'p2', otra: '' });
    assert.deepStrictEqual(J(results.map(r => [r.saved, r.replaced])), [[2, 1], [1, 0]]);
    assert.deepStrictEqual(J(results[0].ignored), ['Otra']);
    assert.deepStrictEqual(J(results[1].noSession), ['Berta Sanz']);
    assert.strictEqual(T.gpsData.a1.p1.highMetabolicDistanceM, 1314.9);
    assert.ok(T.gpsData.a2.p2 && T.gpsData.b1.p1);
    assert.strictEqual(T.saves, 1);
});
test('conflictos: no guarda nada', () => {
    const T = tracker(base);
    const f = read(T, '2026-12-19', 'GAME', ['Ana Ruiz', 'Berta Sanz']);
    const map = { 'ana ruiz': 'p1', 'berta sanz': 'p2' };
    assert.ok(T._gpsBulkApply([f, f], ['a1', 'a1'], map).error);
    assert.ok(T._gpsBulkApply([f], ['a1'], { 'ana ruiz': 'p1', 'berta sanz': 'p1' }).error);
    assert.ok(T._gpsBulkApply([f], [''], map).error);
    assert.deepStrictEqual(J(T.gpsData), {});
    assert.strictEqual(T.saves, 0);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
