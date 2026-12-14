// test/calendar-agenda.test.js
// Agenda del calendario en móvil: los días se reparten en dos columnas (1-15 | 16-fin),
// cada día sale una sola vez y en orden, y se conservan "hoy" y el clic que abre el día.
// Ejecutar con:  node test/calendar-agenda.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
const ROOT = path.join(__dirname, '..');

// ── Sandbox de navegador: calendar.js solo añade métodos al prototipo ──────
const ctx = vm.createContext({ console, Date, Math, JSON, Array, Number, String, AppReady: { dom() {} } });
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'calendar.js'), 'utf8'), ctx);
const tracker = vm.runInContext('new RPETracker()', ctx);

const SLOT_LABEL = { morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche' };

// Mes con datos realistas: días vacíos, una sesión, dos sesiones, partido e individuales (🏥).
function buildDayData(year, month, todayDay) {
    const n = new Date(year, month + 1, 0).getDate();
    const data = [];
    for (let day = 1; day <= n; day++) {
        let slots = [];
        if (day % 7 !== 0 && day % 7 !== 6) slots = [{ timeOfDay: 'afternoon', type: 'training', entries: [{ rpe: 6 }, { rpe: 7 }] }];
        if (day === 9) slots = [
            { timeOfDay: 'morning', type: 'training', entries: [{ rpe: 5 }] },
            { timeOfDay: 'afternoon', type: 'match', entries: [{ rpe: 8 }] },
        ];
        const avgRatio = slots.length ? 1.1 : 0;
        data.push({ day, isToday: day === todayDay, slots, avgRatio, ratioColor: '#4caf50', individualCount: day === 3 ? 2 : 0 });
    }
    return data;
}

function render(year, month, todayDay) {
    return tracker._renderCalendarAgenda(year, month, buildDayData(year, month, todayDay), SLOT_LABEL);
}

// Devuelve los números de día de cada columna, en el orden en que salen.
function daysByColumn(html) {
    const cols = html.split('<div class="cal-agenda-col">').slice(1);
    return cols.map(c => [...c.matchAll(/cal-agenda-daynum">(\d+)</g)].map(m => Number(m[1])));
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

console.log('\nReparto en dos columnas');
[
    ['febrero de 28 días (2027)', 2027, 1, 28],
    ['febrero bisiesto de 29 días (2028)', 2028, 1, 29],
    ['noviembre de 30 días (2026)', 2026, 10, 30],
    ['diciembre de 31 días (2026)', 2026, 11, 31],
].forEach(([label, y, m, n]) => {
    test(`${label}: columna 1 = días 1-15 y columna 2 = 16-${n}, cada día una vez y en orden`, () => {
        const cols = daysByColumn(render(y, m, 0));
        assert.strictEqual(cols.length, 2, 'debe haber exactamente dos columnas');
        assert.deepStrictEqual(cols[0], range(1, 15));
        assert.deepStrictEqual(cols[1], range(16, n));
    });
});

console.log('\nContenido de cada día');
test('"hoy" aparece una sola vez y en el día correcto', () => {
    const html = render(2026, 11, 14);
    assert.strictEqual((html.match(/cal-agenda-row today/g) || []).length, 1);
    assert.ok(/cal-agenda-row today[^>]*>\s*<div class="cal-agenda-daycol">\s*<span class="cal-agenda-daynum">14</.test(html));
});
test('sin día de hoy en el mes no se marca ninguno', () => {
    assert.strictEqual((render(2026, 10, 0).match(/cal-agenda-row today/g) || []).length, 0);
});
test('cada fila conserva el clic que abre el día (año, mes, día)', () => {
    const html = render(2026, 11, 0);
    for (let d = 1; d <= 31; d++) {
        assert.ok(html.includes(`showDaySessions(2026,11,${d})`), `falta el clic del día ${d}`);
    }
});
test('día con dos sesiones, partido, insignia de ratio y 🏥 siguen apareciendo', () => {
    const html = render(2026, 11, 0);
    assert.ok(html.includes('2 sesiones'));
    assert.ok(html.includes('Mañana · RPE 5.0') && html.includes('Tarde · RPE 8.0'));
    assert.ok(html.includes('🏟️'));
    assert.ok(html.includes('ratio-badge'));
    assert.ok(html.includes('cal-individual'));
});
test('días sin sesiones muestran la raya de vacío', () => {
    assert.ok(render(2026, 11, 0).includes('cal-agenda-empty'));
});

console.log('\nCSS');
test('styles.css define las dos columnas y apila a una por debajo de 375 px', () => {
    const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    assert.ok(/\.cal-agenda-col\s*\{/.test(css), 'falta .cal-agenda-col');
    assert.ok(/\.calendar-agenda\s*\{[^}]*grid-template-columns:\s*1fr;/.test(css), 'por defecto debe ser una columna');
    assert.ok(/@media \(min-width: 375px\)\s*\{[^@]*grid-template-columns:\s*1fr 1fr/.test(css), 'desde 375px debe ser 1fr 1fr');
});

(async () => {
    for (const q of queue) {
        try { await q.fn(); console.log(`  ✅ ${q.name}`); passed++; }
        catch (e) { console.log(`  ❌ ${q.name}\n     ${e.message.split('\n')[0]}`); failed++; }
    }
    console.log(`\n${passed} OK, ${failed} fallos`);
    process.exit(failed ? 1 : 0);
})();
