// test/render-schedule.test.js
// ============================================================
// Repintado AGRUPADO (_scheduleRender en dashboard-renderer.js).
//
// Los listeners de Firebase (sesiones, jugadoras, partidos, lesiones, disponibilidad, plan semanal, wellness…)
// llegan en ráfagas, sobre todo al abrir la app, y cada uno repintaba Inicio por su cuenta. Ahora se juntan en UN
// repintado: espera 120 ms desde la última petición y nunca más de 500 ms desde la primera.
// Lo que hace la propia usuaria (guardar una sesión, cambiar de pestaña) sigue repintando al instante.
//
// Ejecutar con:  node test/render-schedule.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
function section(title) { queue.push({ section: title }); }

// El código REAL del planificador, con un reloj y unos temporizadores manuales
const SRC = read('dashboard-renderer.js');
const a = SRC.indexOf('const RENDER_DEBOUNCE_MS');
const fl = SRC.indexOf('RPETracker.prototype._flushRender');
const BLOCK = SRC.slice(a, SRC.indexOf('\n};', fl) + 3);

function env({ view = 'dashboard', withSessions = true, withBadges = true, dashboardThrows = false } = {}) {
    let clock = 1000, nextId = 1;
    const timers = new Map(), uncaught = [];
    const ctx = vm.createContext({
        Date: { now: () => clock }, console,
        setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: clock + ms }); return id; },
        clearTimeout: id => timers.delete(id),
    });
    vm.runInContext('function RPETracker() {}\n' + BLOCK + '\nglobalThis.T = new RPETracker();', ctx);
    const T = ctx.T;
    T.currentView = view;
    const log = { dashboard: [], sessions: [], badges: [] };
    T.renderDashboard = () => { log.dashboard.push(clock); if (dashboardThrows) throw new Error('boom'); };
    if (withSessions) T.renderSessions = () => log.sessions.push(clock);
    if (withBadges) T._refreshAlertBadges = () => log.badges.push(clock);
    // avanza el reloj disparando los temporizadores en orden (una excepción en un temporizador es «no capturada»)
    const advance = ms => {
        const end = clock + ms;
        for (;;) {
            const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
            if (!due) break;
            clock = due[1].at; timers.delete(due[0]);
            try { due[1].fn(); } catch (e) { uncaught.push(e); }
        }
        clock = end;
    };
    return { T, log, advance, timers, uncaught, now: () => clock };
}

// ============================================================
section('Agrupar ráfagas');

test('10 peticiones seguidas = UN repintado, 120 ms después de la última', () => {
    const e = env();
    for (let i = 0; i < 10; i++) { e.T._scheduleRender('dashboard'); e.advance(10); }
    assert.strictEqual(e.log.dashboard.length, 0, 'todavía esperando');
    e.advance(200);
    assert.strictEqual(e.log.dashboard.length, 1);
    assert.strictEqual(e.log.dashboard[0] - 1000, 90 + 120, 'última petición a los 90 ms + 120 ms de espera');
});

test('una sola petición repinta a los 120 ms (no al instante)', () => {
    const e = env(); e.T._scheduleRender('dashboard');
    e.advance(119); assert.strictEqual(e.log.dashboard.length, 0);
    e.advance(2); assert.strictEqual(e.log.dashboard.length, 1);
});

test('un flujo continuo NO deja la pantalla sin actualizar: como mucho 500 ms desde la primera petición', () => {
    const e = env();
    for (let t = 0; t <= 2000; t += 100) { e.T._scheduleRender('dashboard'); e.advance(100); }
    e.advance(300);
    const fires = e.log.dashboard;
    assert.ok(fires.length >= 4 && fires.length <= 6, 'unos 4-5 repintados en 2 s, no 21: ' + fires.length);
    for (let i = 1; i < fires.length; i++) assert.ok(fires[i] - fires[i - 1] <= 520, 'hueco máximo ~500 ms: ' + (fires[i] - fires[i - 1]));
    assert.ok(fires[0] - 1000 <= 520, 'el primero llega antes de 500 ms');
});

test('tras repintar, la siguiente ráfaga vuelve a funcionar (y es otra ventana de 500 ms)', () => {
    const e = env();
    e.T._scheduleRender('dashboard'); e.advance(300);
    e.T._scheduleRender('dashboard'); e.T._scheduleRender('dashboard'); e.advance(300);
    assert.strictEqual(e.log.dashboard.length, 2);
});

test('nunca hay más de un temporizador pendiente por tipo (se cancela el anterior)', () => {
    const e = env();
    for (let i = 0; i < 50; i++) e.T._scheduleRender('dashboard');
    assert.strictEqual(e.timers.size, 1);
    e.T._scheduleRender('sessions'); assert.strictEqual(e.timers.size, 2);
});

// ============================================================
section('Tipos independientes y vista actual');

test('«sessions» y «dashboard» son independientes: cada uno repinta una vez', () => {
    const e = env();
    e.T._scheduleRender('sessions'); e.T._scheduleRender('dashboard'); e.T._scheduleRender('sessions'); e.T._scheduleRender('dashboard');
    e.advance(200);
    assert.strictEqual(e.log.sessions.length, 1); assert.strictEqual(e.log.dashboard.length, 1);
});

test('si Inicio NO es la vista actual, no se repinta; en su lugar se refrescan la insignia y el icono de alertas', () => {
    const e = env({ view: 'wellness' });
    e.T._scheduleRender('dashboard'); e.T._scheduleRender('dashboard'); e.advance(200);
    assert.strictEqual(e.log.dashboard.length, 0); assert.strictEqual(e.log.badges.length, 1);
});

test('la vista se mira al DISPARAR, no al pedir: si te cambias a Inicio durante la espera, se repinta', () => {
    const e = env({ view: 'wellness' });
    e.T._scheduleRender('dashboard'); e.T.currentView = 'dashboard'; e.advance(200);
    assert.strictEqual(e.log.dashboard.length, 1); assert.strictEqual(e.log.badges.length, 0);
});

test('tipo desconocido no hace nada ni rompe', () => {
    const e = env(); e.T._scheduleRender('otra-cosa'); e.advance(200);
    assert.deepStrictEqual([e.log.dashboard.length, e.log.sessions.length, e.log.badges.length, e.uncaught.length], [0, 0, 0, 0]);
});

// ============================================================
section('Robustez');

test('si falta renderSessions o el módulo de alertas (módulos sueltos), no lanza', () => {
    const e = env({ withSessions: false, withBadges: false, view: 'wellness' });
    e.T._scheduleRender('sessions'); e.T._scheduleRender('dashboard'); e.advance(200);
    assert.strictEqual(e.uncaught.length, 0);
});

test('si un repintado lanza un error, la cola NO se queda bloqueada: la siguiente petición funciona (y el error sale como «no capturado», que error-log.js anota)', () => {
    const e = env({ dashboardThrows: true });
    e.T._scheduleRender('dashboard'); e.advance(200);
    assert.strictEqual(e.uncaught.length, 1); assert.strictEqual(e.uncaught[0].message, 'boom');
    e.T._scheduleRender('dashboard'); e.advance(200);
    assert.strictEqual(e.log.dashboard.length, 2, 'volvió a intentarlo');
});

test('el planificador no guarda referencias entre ráfagas (la cola queda vacía al terminar)', () => {
    const e = env(); e.T._scheduleRender('dashboard'); e.T._scheduleRender('sessions'); e.advance(600);
    assert.deepStrictEqual(Object.keys(e.T._renderQueue), []);
});

// ============================================================
section('Simulacro del arranque');

test('10 listeners de Firebase llegan en 400 ms: ANTES 10 repintados de Inicio, AHORA 1 (y 1 de sesiones)', () => {
    const e = env();
    // sesiones, jugadoras, partidos, lesiones, disponibilidad, plan semanal, wellness (personal), wellness (jugadoras), push, RPE de jugadoras
    const llegadas = [
        ['sessions', 'dashboard'], ['sessions', 'dashboard'], ['dashboard'], ['dashboard'], ['dashboard'],
        ['dashboard'], ['dashboard'], ['dashboard'], ['dashboard'], ['dashboard'],
    ];
    llegadas.forEach(kinds => { kinds.forEach(k => e.T._scheduleRender(k)); e.advance(40); });
    e.advance(300);
    const antes = llegadas.filter(k => k.includes('dashboard')).length;
    assert.strictEqual(antes, 10);
    assert.strictEqual(e.log.dashboard.length, 1, 'AHORA: ' + e.log.dashboard.length);
    assert.strictEqual(e.log.sessions.length, 1);
});

// ============================================================
section('Cableado: qué se agrupa y qué sigue siendo instantáneo');

const count = (src, re) => (src.match(re) || []).length;

test('los listeners de DATOS usan _scheduleRender (sesiones, jugadoras, partidos, lesiones, disponibilidad, plan, wellness, push, RPE de jugadoras)', () => {
    const app = read('app.js');
    assert.strictEqual(count(app, /this\._scheduleRender\('sessions'\)/g), 2, 'app.js: sesiones y jugadoras');
    assert.strictEqual(count(app, /this\._scheduleRender\('dashboard'\)/g), 3, 'app.js: sesiones, jugadoras y partidos');
    assert.strictEqual(count(read('injury-management.js'), /this\._scheduleRender\('dashboard'\)/g), 2, 'lesiones y disponibilidad');
    assert.strictEqual(count(read('weekplan-medical.js'), /this\._scheduleRender\('dashboard'\)/g), 1, 'plan semanal');
    assert.strictEqual(count(read('wellness.js'), /this\._scheduleRender\('dashboard'\)/g), 2, 'wellness del personal y de jugadoras');
    assert.strictEqual(count(SRC, /this\._scheduleRender\('dashboard'\);\s*\n\s*\}, err =>/g), 1, 'estado de las notificaciones push');
    assert.ok(/if \(typeof this\._scheduleRender === 'function'\) this\._scheduleRender\('dashboard'\);/.test(read('app-sessions.js')), 'RPE de jugadoras (con respaldo)');
});

test('los listeners ya NO llaman a renderDashboard() directamente', () => {
    ['app.js', 'injury-management.js', 'weekplan-medical.js'].forEach(f => {
        const s = read(f);
        const bad = s.split('\n').filter(l => /this\.renderDashboard\(\)/.test(l) && !/prototype/.test(l) && !/switchView|function/.test(l));
        // En app.js quedan las llamadas inmediatas de cambiar de pestaña (switchView) y de acciones de la usuaria
        if (f !== 'app.js') assert.deepStrictEqual(bad, [], f);
    });
    const listeners = read('app.js');
    const iS = listeners.indexOf("onSessionsChange(");
    assert.ok(iS > 0 && !/this\.renderDashboard\(\)/.test(listeners.slice(iS, iS + 1600)), 'onSessionsChange');
});

test('lo que hace la propia usuaria SIGUE repintando al instante (guardar sesión, cambiar de pestaña, guardar wellness a mano)', () => {
    const sess = read('app-sessions.js');
    assert.ok(/this\.closeModal\('newSessionModal'\);/.test(sess) && /if \(this\.currentView === 'dashboard'\) this\.renderDashboard\(\);\s*\n\s*this\.closeModal\('newSessionModal'\)/.test(sess), 'guardar sesión');
    const app = read('app.js');
    assert.ok(/viewName === 'dashboard'[^\n]*\n?[^\n]*this\.renderDashboard\(\)|case 'dashboard':[^\n]*\n\s*this\.renderDashboard\(\)/.test(app) || /this\.renderDashboard\(\)/.test(app.slice(app.indexOf('switchView('), app.indexOf('switchView(') + 4000)), 'cambiar de pestaña');
    const w = read('wellness.js'); const q = w.indexOf('RPETracker.prototype.saveWellnessQuick');
    assert.ok(/this\.renderWellnessDashboard\(\);/.test(w.slice(q, q + 3200)), 'guardar wellness a mano repinta su pantalla al instante');
});

(async () => {
    for (const q of queue) {
        if (q.section) { console.log('\n' + q.section); continue; }
        try { await q.fn(); console.log(`  ✅ ${q.name}`); passed++; }
        catch (err) { console.log(`  ❌ ${q.name}\n     ${String(err.message).split('\n')[0]}`); failed++; }
    }
    console.log(`\n${passed} OK, ${failed} fallos`);
    process.exit(failed ? 1 : 0);
})();
