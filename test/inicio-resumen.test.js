// test/inicio-resumen.test.js
// ============================================================
// Inicio: recuentos «Esta semana» / «Temporada» y botón de nueva sesión en la cabecera.
// Ejecutar con:  node test/inicio-resumen.test.js
// ============================================================

'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

const ctx = vm.createContext({ console, document: { getElementById: () => ({}), head: { appendChild() {} } } });
ctx.window = ctx;
vm.runInContext(`function RPETracker() {}
function toLocalISODate(d){const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}`, ctx);
const sessionsSrc = read('app-sessions.js');
const ini = sessionsSrc.indexOf('RPETracker.prototype.countUniqueSessions');
vm.runInContext(sessionsSrc.slice(ini, sessionsSrc.indexOf('RPETracker.prototype.getUniqueSessions')), ctx);
vm.runInContext(read('dashboard-renderer.js'), ctx);

const s = (date, type = 'training', timeOfDay = 'afternoon', playerId = 'p1') => ({ date, type, timeOfDay, playerId });
const counts = (list, today) => JSON.parse(JSON.stringify(
    vm.runInContext('new RPETracker()', ctx)._dashSessionCounts(list, today)));

console.log('\nInicio — recuentos');

test('la semana va de lunes a domingo (hoy domingo)', () => {
    const r = counts([
        s('2026-12-20', 'match'),                       // domingo anterior: fuera
        s('2026-12-21', 'training', 'morning'),
        s('2026-12-22', 'match'),
        s('2026-12-26'), s('2026-12-27', 'training', 'morning'),
        s('2026-12-28'),                                // lunes siguiente: fuera
    ], '2026-12-27');
    assert.deepStrictEqual(r.week, { training: 3, match: 1 });
});

test('varias jugadoras en la misma sesión cuentan como una; otros tipos no cuentan', () => {
    const r = counts([
        s('2026-12-21', 'training', 'morning', 'p1'), s('2026-12-21', 'training', 'morning', 'p2'),
        s('2026-12-21', 'gym'), s('2026-12-22', 'shooting'), s('2026-12-23', 'recovery'),
    ], '2026-12-27');
    assert.deepStrictEqual(r.week, { training: 1, match: 0 });
    assert.deepStrictEqual(r.season, { training: 1, match: 0 });
});

test('las medias ignoran la semana en curso y las semanas sin actividad', () => {
    const r = counts([
        s('2026-12-01'), s('2026-12-03'), s('2026-12-05', 'match'),   // semana 30/11
        s('2026-12-15'),                                              // semana 14/12 (la del 7/12, vacía)
        s('2026-12-28'),                                              // semana en curso
    ], '2026-12-28');
    assert.deepStrictEqual(r.weekly, { training: '1,5', match: '0,5' });
    assert.deepStrictEqual(r.season, { training: 4, match: 1 });
});

test('cambio de año: el domingo 3/1/2027 pertenece a la semana del 28/12', () => {
    const r = counts([s('2026-12-28'), s('2027-01-03', 'match')], '2027-01-03');
    assert.deepStrictEqual(r.week, { training: 1, match: 1 });
});

test('sin semanas terminadas la media es «—»', () => {
    assert.deepStrictEqual(counts([], '2026-12-28').weekly, { training: '—', match: '—' });
    assert.deepStrictEqual(counts([s('2026-12-28')], '2026-12-28').weekly, { training: '—', match: '—' });
});

console.log('\nInicio — botón de la cabecera');

test('es solo icono, con nombre accesible, y la fila antigua ya no existe', () => {
    const btn = read('index.html').match(/<button[^>]*id="headerNewSessionBtn"[\s\S]*?<\/button>/)[0];
    assert.ok(/aria-label="Nueva sesión"/.test(btn) && btn.includes('#ti-ball-basketball'));
    assert.ok(/openNewSessionModal\(\)/.test(btn));
    assert.ok(!read('dashboard-renderer.js').includes('dashboard-quick-actions'));
    assert.ok(!read('styles.css').includes('dashboard-quick-actions'));
});

test('solo se ve en móvil y con Inicio activo', () => {
    const css = read('styles.css');
    assert.ok(css.includes('#headerNewSessionBtn { display: none; }'));
    assert.ok(/@media \(max-width: 768px\) \{\s*#app:has\(#dashboardView\.active\) #headerNewSessionBtn/.test(css));
});

console.log('\nInicio — wellness y orden en móvil');

vm.runInContext(require('./icon-helper')(), ctx);
function widgets(wellnessData) {
    const col = { innerHTML: '' };
    ctx.document.getElementById = () => col;
    const t = vm.runInContext('new RPETracker()', ctx);
    Object.assign(t, { wellnessData, activePlayers: [{ id: 'p1' }, { id: 'p2' }],
        _pendingToday: () => ({ wellness: [], rpe: [] }), _pushFeatureOn: () => false });
    t._renderRightWidgets();
    return col.innerHTML;
}
const values = html => [...html.matchAll(/db-rw-bar-num"[^>]*>([^<]*)</g)].map(m => m[1]);

test('sin respuestas: se ve el bloque con 0/2 y «—» en las cuatro filas', () => {
    const html = widgets([]);
    assert.ok(/Wellness hoy\s*<span class="db-rw-coverage">0\/2</.test(html));
    assert.deepStrictEqual(values(html), ['—', '—', '—', '—']);
});

test('con una respuesta: media de quien ha contestado', () => {
    const date = vm.runInContext('toLocalISODate(new Date())', ctx);
    const html = widgets([{ playerId: 'p1', date, sleep: 4, fatigue: 3, mood: 5, soreness: 2 }]);
    assert.ok(html.includes('>1/2<'));
    assert.deepStrictEqual(values(html), ['4.0', '3.0', '5.0', '2.0']);
});

test('en móvil Ratio A:C va primero', () => {
    assert.ok(/\.db-right\s+\{ order: -1; \}/.test(read('styles.css')));
});

console.log('\nInicio — faltan hoy');
vm.runInContext(`function esc(v){return String(v).replace(/</g,'&lt;')}`, ctx);

test('avisos activados en verde, sin campana ni emojis, y botones solo con icono', () => {
    const col = { innerHTML: '' };
    ctx.document.getElementById = () => col;
    const t = vm.runInContext('new RPETracker()', ctx);
    const ana = { id: 'p1', name: 'Ana' }, eva = { id: 'p2', name: '<Eva>' };
    Object.assign(t, { wellnessData: [], activePlayers: [ana, eva],
        _pendingToday: () => ({ wellness: [ana, eva], rpe: [eva] }),
        _shortPlayerName: p => p.name, _hasPushActive: p => p.id === 'p1' });
    t._renderRightWidgets();
    const html = col.innerHTML.slice(col.innerHTML.indexOf('Faltan hoy'));
    assert.ok(html.includes('<span class="db-rw-push">Ana<span class="sr-only"> (con avisos)</span></span>, &lt;Eva>'));
    assert.ok(!/[🔔😴💪]/u.test(html));
    ['Copiar aviso', 'WhatsApp'].forEach(name => assert.ok(
        new RegExp(`aria-label="${name}" title="${name}"><svg[\\s\\S]*?</svg></button>`).test(html), name));
});

console.log('\nInicio — gráfica de carga');

test('ocupa el ancho, reparte 7 días y cierra la gráfica anterior', () => {
    const charts = [];
    ctx.document.documentElement = { getAttribute: () => null };
    ctx.document.getElementById = () => ({ getContext: () => ({}) });
    ctx.Chart = function (_, config) { this.config = config; this.destroyed = false; this.destroy = () => { this.destroyed = true; }; charts.push(this); };
    const t = vm.runInContext('new RPETracker()', ctx);
    const today = vm.runInContext('toLocalISODate(new Date())', ctx);
    t._drawTeamLoadChart([{ date: today + 'T12:00', load: 300 }]);
    t._drawTeamLoadChart([]);
    const { data, options } = charts[0].config;
    assert.strictEqual(data.labels.length, 7);
    assert.strictEqual(data.labels[6], 'Hoy');
    assert.deepStrictEqual(Array.from(data.datasets[0].data), [0, 0, 0, 0, 0, 0, 300]);
    assert.ok(options.responsive === true && options.maintainAspectRatio === false);
    assert.deepStrictEqual(charts.map(c => c.destroyed), [true, false]);
    assert.ok(!/\.db-team-sparkline \{[^}]*max-width/.test(read('styles.css')));
});

process.exit(failed ? 1 : 0);
