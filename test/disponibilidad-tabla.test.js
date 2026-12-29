// test/disponibilidad-tabla.test.js
// Disponibilidad marca solo las excepciones y las lesionadas no se pueden tocar.
// Ejecutar con:  node test/disponibilidad-tabla.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({
    console,
    AppReady: { dom() {} },
    esc: s => String(s).replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    toLocalISODate: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    isAbsentMark: m => typeof m === 'string' && m.startsWith('absent'),
    Icon: { html: name => `<i data-icon="${name}"></i>` },
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('injury-management-2.js'), ctx);
const app = vm.runInContext('new RPETracker()', ctx);
app.getAbsenceOn = () => ({ label: 'Club' });
app.injuries = [{ playerId: 'les', status: 'active' }, { playerId: 'ana', status: 'recovered' }];
app.availability = { ana: { '2026-12-30': 'limited', '2026-12-31': 'unavailable', '2027-01-01': 'absent:club' } };

const days = [29, 30, 31, 32].map(d => new Date(2026, 11, d));
const count = (html, text) => html.split(text).length - 1;

let row = app.renderAvailabilityRow({ id: 'ana', name: 'Ana' }, days);
assert.strictEqual(count(row, '<button'), 4);
assert.strictEqual(count(row, 'data-icon'), 3, 'el día disponible no lleva icono');
assert.ok(row.includes('>·</button>'));
['av--limited', 'av--unavailable', 'av--absent', 'Ausente · Club'].forEach(t => assert.ok(row.includes(t), t));

row = app.renderAvailabilityRow({ id: 'les', name: 'Lea' }, days);
assert.strictEqual(count(row, '<button'), 0, 'lesionada: sin botones');
assert.strictEqual(count(row, 'av--injured'), 4);

app.activePlayers = [{ id: 'ana', name: 'Ana' }];
const table = app.renderAvailabilityTable();
assert.ok(!/RTP|✅|⚠️/.test(table), 'sin RTP ni emojis');
assert.strictEqual(count(table, '<li>'), 4);

const sprite = read('index.html');
['alert-triangle', 'x', 'first-aid-kit', 'ban'].forEach(n => assert.ok(sprite.includes(`id="ti-${n}"`), n));
console.log('✓ disponibilidad-tabla: OK');
