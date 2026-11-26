// test/ac-cache.test.js
// ============================================================
// Caché del ratio A:C (ACCache en security.js + calculateAcuteChronicRatio en ewma-calculator.js).
//
// FALLO QUE SE CORRIGE: la clave era «jugadora + nº de sesiones». Si otro dispositivo editaba una sesión
// (p. ej. cambiaba un RPE) sin cambiar cuántas sesiones había, la caché devolvía el ratio VIEJO hasta el
// siguiente guardado local. Ahora la caché es de UNA lista de sesiones concreta (WeakMap): al llegar datos nuevos
// la lista es otra y el ratio se recalcula.
//
// Ejecutar con:  node test/ac-cache.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

const el = () => ({ style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } });
const ctx = vm.createContext({
    console, Math, JSON, Set, Map, Object, Array, Number, String, Promise, parseInt, parseFloat, isNaN, WeakMap,
    localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: () => null, createElement: el, head: { appendChild() {} }, body: { appendChild() {} }, querySelectorAll: () => [], addEventListener() {}, documentElement: el() },
    window: { addEventListener() {}, matchMedia: () => ({ matches: false }) }, navigator: {},
});
ctx.window.window = ctx.window;
const DAY = 86400000;
ctx.__NOW = new Date(2026, 10, 20, 12).getTime();
vm.runInContext(`
    class FD extends Date { constructor(...a) { if (!a.length) super(globalThis.__NOW); else super(...a); } static now() { return globalThis.__NOW; } }
    Date = FD;
    function RPETracker() {}
    function toLocalISODate(d){const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
`, ctx);
vm.runInContext(read('security.js'), ctx, { filename: 'security.js' });
vm.runInContext(read('ewma-calculator.js'), ctx, { filename: 'ewma-calculator.js' });
const ACCache = ctx.window.ACCache;

const iso = t => new Date(t).toISOString().slice(0, 10);
// sesiones de entrenamiento de lunes a viernes durante `days` días, para las jugadoras indicadas
function mkSessions(ids, days, rpeOf) {
    const out = []; let n = 0;
    for (let d = 0; d < days; d++) {
        const dow = new Date(ctx.__NOW - d * DAY).getDay();
        if (dow === 0 || dow === 6) continue;
        ids.forEach(id => out.push({ id: 's' + (n++), playerId: id, date: iso(ctx.__NOW - d * DAY) + 'T10:00:00', rpe: rpeOf ? rpeOf(id, d) : 5, duration: 90, type: 'training', sessionType: 'training' }));
    }
    return out;
}
function tracker(sessions) {
    const t = vm.runInContext('new RPETracker()', ctx);
    t.sessions = sessions;
    t.computes = 0;
    const real = t._computeAcuteChronicRatio;
    t._computeAcuteChronicRatio = function(...a) { t.computes++; return real.apply(this, a); };
    return t;
}

// ============================================================
console.log('\nQué se guarda y cuándo se reutiliza');

test('misma lista, mismas llamadas: se calcula UNA vez y se devuelve el mismo objeto', () => {
    const t = tracker(mkSessions(['a'], 60));
    const r1 = t.calculateAcuteChronicRatio('a'), r2 = t.calculateAcuteChronicRatio('a'), r3 = t.calculateAcuteChronicRatio('a');
    assert.strictEqual(r1, r2); assert.strictEqual(r2, r3); assert.strictEqual(t.computes, 1);
    assert.ok(r1.ratio !== 'N/A', 'con 60 días de datos hay ratio');
});

test('jugadoras distintas no se pisan', () => {
    const t = tracker(mkSessions(['a', 'b'], 60, (id) => (id === 'a' ? 3 : 9)));
    const a = t.calculateAcuteChronicRatio('a'), b = t.calculateAcuteChronicRatio('b');
    assert.notStrictEqual(a, b); assert.strictEqual(t.computes, 2);
    assert.strictEqual(t.calculateAcuteChronicRatio('a'), a); assert.strictEqual(t.computes, 2);
});

test('«sin sesiones» y «datos insuficientes» TAMBIÉN se guardan (antes se recalculaban en cada llamada)', () => {
    const t = tracker(mkSessions(['a'], 60));                       // 'z' no tiene sesiones
    t.sessions = t.sessions.concat(mkSessions(['b'], 2));           // 'b' tiene muy pocas
    for (let i = 0; i < 5; i++) { t.calculateAcuteChronicRatio('z'); t.calculateAcuteChronicRatio('b'); }
    assert.strictEqual(t.computes, 2, 'una vez cada una, no diez');
    assert.strictEqual(t.calculateAcuteChronicRatio('z').ratio, 'N/A');
});

// ============================================================
console.log('\nEl fallo: datos que cambian sin que cambie el nº de sesiones');

test('FALLO CORREGIDO: otro dispositivo sube el RPE de la última semana (misma cantidad de sesiones) y el ratio se recalcula', () => {
    const t = tracker(mkSessions(['a'], 60));
    const antes = t.calculateAcuteChronicRatio('a');
    // Llega de Firebase: lista NUEVA con el mismo número de sesiones, pero la última semana con RPE 10
    // (si subieran TODAS por igual el ratio no cambiaría: es un cociente agudo/crónico)
    const corte = iso(ctx.__NOW - 7 * DAY);
    t.sessions = t.sessions.map(s => (s.date.slice(0, 10) >= corte ? Object.assign({}, s, { rpe: 10 }) : s));
    const despues = t.calculateAcuteChronicRatio('a');
    assert.notStrictEqual(despues, antes, 'no debe devolver el objeto viejo');
    assert.strictEqual(t.computes, 2);
    assert.notStrictEqual(String(despues.ratio), String(antes.ratio), 'el valor cambia con otro RPE: ' + antes.ratio + ' → ' + despues.ratio);
});

test('una sesión borrada y otra añadida (misma cantidad) tampoco deja el dato viejo', () => {
    const base = mkSessions(['a'], 60);
    const t = tracker(base);
    const antes = t.calculateAcuteChronicRatio('a');
    const nueva = base.slice(1).concat([{ id: 'x1', playerId: 'a', date: iso(ctx.__NOW) + 'T18:00:00', rpe: 10, duration: 120, type: 'match', sessionType: 'match' }]);
    assert.strictEqual(nueva.length, base.length);
    t.sessions = nueva;
    assert.notStrictEqual(t.calculateAcuteChronicRatio('a'), antes); assert.strictEqual(t.computes, 2);
});

test('la misma lista con una sesión añadida en el sitio (push) cambia de longitud y se recalcula', () => {
    const t = tracker(mkSessions(['a'], 60));
    const antes = t.calculateAcuteChronicRatio('a');
    t.sessions.push({ id: 'p1', playerId: 'a', date: iso(ctx.__NOW) + 'T19:00:00', rpe: 9, duration: 100, type: 'training', sessionType: 'training' });
    assert.notStrictEqual(t.calculateAcuteChronicRatio('a'), antes);
});

test('invalidate() fuerza el recálculo (ediciones en el sitio de una sesión que ya estaba)', () => {
    const t = tracker(mkSessions(['a'], 60));
    const antes = t.calculateAcuteChronicRatio('a');
    t.sessions[t.sessions.length - 1].rpe = 10;                     // se edita un objeto de la lista: misma lista, misma longitud
    assert.strictEqual(t.calculateAcuteChronicRatio('a'), antes, 'sin invalidate sigue el resultado guardado (como saveSessions lo evita)');
    ACCache.invalidate();
    assert.notStrictEqual(t.calculateAcuteChronicRatio('a'), antes);
});

test('dos tracker con listas distintas, misma jugadora y misma longitud, NO se pisan (la clave vieja sí los mezclaba)', () => {
    const t1 = tracker(mkSessions(['a'], 60, () => 3));
    const t2 = tracker(mkSessions(['a'], 60, () => 9));
    assert.strictEqual(t1.sessions.length, t2.sessions.length);
    const r1 = t1.calculateAcuteChronicRatio('a'), r2 = t2.calculateAcuteChronicRatio('a');
    assert.notStrictEqual(r1, r2);
    assert.strictEqual(t1.calculateAcuteChronicRatio('a'), r1); assert.strictEqual(t2.calculateAcuteChronicRatio('a'), r2);
});

// ============================================================
console.log('\nParámetros y tiempo');

test('minSessions distinto no mezcla resultados (con 5 sesiones: minSessions=3 da ratio, el de por defecto da «insuficiente»)', () => {
    const t = tracker(mkSessions(['a'], 7));                        // ~5 sesiones
    const flojo = t.calculateAcuteChronicRatio('a', 3);
    const normal = t.calculateAcuteChronicRatio('a');
    assert.notStrictEqual(flojo, normal);
    assert.strictEqual(t.calculateAcuteChronicRatio('a', 3), flojo); assert.strictEqual(t.calculateAcuteChronicRatio('a'), normal);
});

test('asOfDate: cada fecha es una entrada distinta y no se mezcla con el modo «ahora»', () => {
    const t = tracker(mkSessions(['a'], 90));
    const hoy = t.calculateAcuteChronicRatio('a');
    const hace30 = t.calculateAcuteChronicRatio('a', 7, new Date(ctx.__NOW - 30 * DAY));
    const hace40 = t.calculateAcuteChronicRatio('a', 7, new Date(ctx.__NOW - 40 * DAY));
    assert.strictEqual(t.computes, 3);
    assert.strictEqual(t.calculateAcuteChronicRatio('a', 7, new Date(ctx.__NOW - 30 * DAY)), hace30);
    assert.strictEqual(t.calculateAcuteChronicRatio('a'), hoy); assert.notStrictEqual(hace30, hace40);
});

test('el modo «ahora» se renueva al cambiar el DÍA (las ventanas de 7 y 28 días se mueven) sin tocar los datos', () => {
    const t = tracker(mkSessions(['a'], 90));
    const hoy = t.calculateAcuteChronicRatio('a');
    assert.strictEqual(t.calculateAcuteChronicRatio('a'), hoy);
    ctx.__NOW += DAY;                                                // pasa la medianoche con la app abierta
    const manana = t.calculateAcuteChronicRatio('a');
    assert.notStrictEqual(manana, hoy); assert.strictEqual(t.computes, 2);
    ctx.__NOW -= DAY;
});

// ============================================================
console.log('\nRobustez y consistencia');

test('el resultado con caché es idéntico al cálculo sin caché para todas las jugadoras', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const t = tracker(mkSessions(ids, 100, (id, d) => 3 + ((id.charCodeAt(0) + d) % 6)));
    ids.forEach(id => {
        const cached = t.calculateAcuteChronicRatio(id);
        const raw = t._computeAcuteChronicRatio(id, 7, null);
        assert.strictEqual(JSON.stringify(cached), JSON.stringify(raw), id);
    });
});

test('ACCache aguanta listas raras (null, undefined, números) sin lanzar', () => {
    [null, undefined, 5, 'x'].forEach(x => {
        assert.strictEqual(ACCache.get('a', x), null);
        assert.doesNotThrow(() => ACCache.set('a', x, { ratio: 1 }));
    });
});

test('la caché es de la LISTA (WeakMap): las listas antiguas se pueden liberar y no queda un Map global que crezca', () => {
    assert.ok(ACCache._byList instanceof ctx.WeakMap || Object.prototype.toString.call(ACCache._byList) === '[object WeakMap]');
    assert.strictEqual(ACCache._cache, undefined, 'ya no hay un Map global');
    const src = read('security.js');
    assert.ok(/_byList: new WeakMap\(\)/.test(src));
});

test('los llamadores externos siguen usando la misma API (calculateAcuteChronicRatio con 1 a 3 argumentos)', () => {
    assert.strictEqual(vm.runInContext('RPETracker.prototype.calculateAcuteChronicRatio.length', ctx), 1, 'minSessions y asOfDate tienen valor por defecto');
    const t = tracker(mkSessions(['a'], 60));
    assert.doesNotThrow(() => { t.calculateAcuteChronicRatio('a'); t.calculateAcuteChronicRatio('a', 7); t.calculateAcuteChronicRatio('a', 7, new Date(ctx.__NOW)); });
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
