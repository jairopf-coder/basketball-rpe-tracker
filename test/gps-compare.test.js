// test/gps-compare.test.js — Cargas en GPS → Comparar jugadoras.  node test/gps-compare.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = vm.createContext({
    RPETracker: function () {}, Date, Math, console,
    esc: s => String(s), Icon: { html: () => '' },
    window: {}, document: {}
});
['gps-loads.js', 'gps-tracking-analytics.js'].forEach(file =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ctx));

const gps = k => ({ distanceM: 4000 * k, highMetabolicDistanceM: 1000 * k, highAccelerations: 10 * k,
    maxAccelerations: 2 * k, highDecelerations: 8 * k, directionChanges: 20 * k, jumps: 30 * k });
const day = n => new Date(Date.now() - (10 - n) * 86400000).toISOString().slice(0, 10);

function tracker(factorsByPlayer) {
    const T = new ctx.RPETracker();
    T.sessions = [];
    T.gpsData = {};
    Object.entries(factorsByPlayer).forEach(([pid, factors]) => factors.forEach((k, i) => {
        const id = `${pid}${i}`;
        T.sessions.push({ id, playerId: pid, date: day(i), type: 'training' });
        T.gpsData[id] = { [pid]: gps(k) };
    }));
    T.activePlayers = Object.keys(factorsByPlayer).map(id => ({ id }));
    T._applyGpsTypeFilter = list => list;
    T._getTeamSessionOptions = () => [{ id: 'sel', date: day(5), type: 'training', label: 'Sesión' }];
    T._gpsBarsModeCtx = 'session';
    T._gpsBarsSessionId = 'sel';
    T._gpsBarsRange = '30';
    return T;
}

const T = tracker({ a: [1, 1, 1, 1, 1, 1.5], b: [1, 1, 1, 1, 1, 0.5], c: [1] });

// Una sesión: el valor de la sesión elegida
assert.strictEqual(T._getGpsCompareLoads('a').total.value, 300);
assert.strictEqual(T._getGpsCompareLoads('b').metab.value, 50);
// Media del equipo: media de quienes tienen dato (c no tiene esa sesión)
assert.strictEqual(T._getGpsCompareLoads(null).total.value, 200);
// Sin sesiones anteriores no hay carga
assert.strictEqual(T._getGpsCompareLoads('c').total, null);
console.log('  ✅ sesión elegida y media del equipo');

// Rango: media (no suma), preliminar si alguna sesión tiene menos de 5 anteriores
T._gpsBarsModeCtx = 'range';
const range = T._getGpsCompareLoads('a').metab;
assert.strictEqual(Math.round(range.value), 110);
assert.strictEqual(range.preliminary, true);
console.log('  ✅ en rango de fechas es la media y marca preliminar');

// Las tarjetas y la nota
T._gpsBarsModeCtx = 'session';
const rows = T._getGpsCompareRows([{ id: 'a' }, { id: 'b' }]);
assert.deepStrictEqual(Array.from(rows.slice(0, 3), r => r.cardDef.label), ['C.GPS', 'C.Metabólica', 'C.Neuromuscular']);
assert.deepStrictEqual(Array.from(rows[0].cells, c => c.value), [300, 100]);
assert.strictEqual(rows.find(r => r.cardDef.key === 'distanceM').cells[0].value, 6000, 'el resto no cambia');
assert.ok(!T._getGpsCompareLoadNote(rows).includes('*'), 'sin preliminares no hay *');
const html = T._renderGpsCompareCards([{ id: 'c', color: '#000' }]);
assert.ok(html.includes('C.Neuromuscular') && html.includes('Habitual de cada jugadora'));
console.log('  ✅ tarjetas de carga y nota');

// Orden guardado: primero el guardado; las nuevas detrás; claves raras fuera
vm.runInContext('globalThis.order = gpsOrderCards; globalThis.move = gpsMoveCard', ctx);
const cards = ['a', 'b', 'c', 'd'].map(key => ({ key }));
const keys = list => Array.from(list, c => c.key).join('');
assert.strictEqual(keys(ctx.order(cards, [])), 'abcd');
assert.strictEqual(keys(ctx.order(cards, ['c', 'x', 'a'])), 'cabd');

// Mover sin sacar del DOM la tarjeta arrastrada
function grid(text) {
    const parent = { children: [] };
    parent.insertBefore = (node, ref) => {
        assert.notStrictEqual(node, parent.dragged, 'la arrastrada no se mueve');
        parent.children.splice(parent.children.indexOf(node), 1);
        const i = ref ? parent.children.indexOf(ref) : parent.children.length;
        parent.children.splice(i, 0, node);
    };
    parent.children = [...text].map(key => ({
        key, parentNode: parent,
        get nextSibling() { return parent.children[parent.children.indexOf(this) + 1] || null; }
    }));
    return parent;
}
[['b', 'e', 'acdeb'], ['d', 'a', 'dabce'], ['a', 'b', 'bacde'], ['e', 'd', 'abced']].forEach(([from, to, expected]) => {
    const g = grid('abcde');
    g.dragged = g.children.find(c => c.key === from);
    ctx.move(g.dragged, g.children.find(c => c.key === to));
    assert.strictEqual(keys(g.children), expected, `${from} → ${to}`);
});

// El orden guardado llega a las tarjetas (y por tanto al informe)
ctx.localStorage = { getItem: () => JSON.stringify(['jumps', 'total']) };
assert.deepStrictEqual(Array.from(T._getGpsCompareRows([{ id: 'a' }]).slice(0, 3), r => r.cardDef.key), ['jumps', 'total', 'metab']);
console.log('  ✅ orden guardado y movimiento de tarjetas');
