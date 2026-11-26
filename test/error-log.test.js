// test/error-log.test.js
// ============================================================
// Registro LOCAL de errores (error-log.js) y «Copiar diagnóstico» (backup.js).
//
//   - Captura errores de JavaScript, promesas rechazadas y recursos que no cargan.
//   - Máximo 30 entradas, 6 nuevas por minuto, y un error idéntico y seguido solo suma «×n».
//   - Se guarda en el dispositivo (localStorage); nunca envía nada.
//   - El propio registro NUNCA lanza un error (aunque localStorage falle o los eventos sean raros).
//   - El diagnóstico no incluye nombres de jugadoras ni datos de wellness/RPE.
//
// Ejecutar con:  node test/error-log.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0, failed = 0;
// Los tests se ponen en cola y se ejecutan en orden al final (algunos esperan promesas)
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
function section(title) { queue.push({ section: title }); }
const J = o => JSON.parse(JSON.stringify(o));

// Entorno de navegador de mentira: eventos capturables, localStorage, reloj y datos del dispositivo
function makeEnv({ store = {}, setItemThrows = false, getItemThrows = false } = {}) {
    const handlers = {};
    const win = {
        devicePixelRatio: 2,
        addEventListener(type, fn, capture) { (handlers[type] = handlers[type] || []).push({ fn, capture: !!capture }); },
        matchMedia: () => ({ matches: false }),
    };
    win.window = win;
    const ctx = vm.createContext({
        window: win, Date, JSON, Math, Array, Object, String, Number, Set, Map, console,
        navigator: { userAgent: 'TestAgent/1.0', onLine: true },
        screen: { width: 390, height: 844 },
        localStorage: {
            getItem: k => { if (getItemThrows) throw new Error('bloqueado'); return k in store ? store[k] : null; },
            setItem: (k, v) => { if (setItemThrows) throw new Error('lleno'); store[k] = String(v); },
        },
    });
    ctx.__NOW = new Date(2026, 10, 20, 12, 0, 0).getTime();
    vm.runInContext(`class FD extends Date { constructor(...a){ if(!a.length) super(globalThis.__NOW); else super(...a);} static now(){ return globalThis.__NOW; } }; Date = FD;`, ctx);
    vm.runInContext(read('error-log.js'), ctx, { filename: 'error-log.js' });
    const emit = (type, ev) => (handlers[type] || []).forEach(h => h.fn(ev));
    const jsError = (msg, extra) => emit('error', Object.assign({ message: msg, filename: 'app.js', lineno: 10, colno: 4, error: { message: msg, stack: 'Error: ' + msg + '\n    at a (app.js:10:4)\n    at b (app.js:20:1)\n    at c (app.js:30:2)\n    at d (app.js:40:3)' } }, extra));
    const tick = ms => { ctx.__NOW += ms; };
    return { ctx, win, store, handlers, emit, jsError, tick, log: win.ErrorLog };
}

// ============================================================
section('Captura');

test('se engancha a «error» (en fase de captura, para ver también los recursos que no cargan) y a «unhandledrejection»', () => {
    const { handlers } = makeEnv();
    assert.strictEqual(handlers.error.length, 1); assert.strictEqual(handlers.error[0].capture, true);
    assert.strictEqual(handlers.unhandledrejection.length, 1);
});

test('un error de JavaScript guarda mensaje, dónde ocurrió (archivo:línea:columna), traza y la vista en la que estabas', () => {
    const e = makeEnv(); e.win.rpeTracker = { currentView: 'dashboard' };
    e.jsError('x is not defined');
    const [x] = J(e.log.entries());
    assert.strictEqual(x.kind, 'error'); assert.strictEqual(x.msg, 'x is not defined'); assert.strictEqual(x.where, 'app.js:10:4');
    assert.strictEqual(x.view, 'dashboard'); assert.strictEqual(x.n, 1); assert.ok(x.stack.includes('at a (app.js:10:4)')); assert.ok(x.t > 0);
});

test('un <script> o <link> que no se carga se anota como «recurso» (y no como error de código)', () => {
    const e = makeEnv();
    e.emit('error', { target: { src: 'https://cdn.example/chart.js', tagName: 'SCRIPT' } });
    e.emit('error', { target: { href: 'styles.css', tagName: 'LINK' } });
    const xs = J(e.log.entries());
    assert.deepStrictEqual(xs.map(x => x.kind), ['recurso', 'recurso']);
    assert.strictEqual(xs[0].msg, 'No se pudo cargar https://cdn.example/chart.js'); assert.strictEqual(xs[0].where, 'SCRIPT');
});

test('promesas rechazadas: con Error, con texto, con objeto sin mensaje y sin motivo', () => {
    const e = makeEnv();
    e.emit('unhandledrejection', { reason: { message: 'red caída', stack: 'S1' } });
    e.emit('unhandledrejection', { reason: 'solo texto' });
    e.emit('unhandledrejection', { reason: { code: 7 } });
    e.emit('unhandledrejection', {});
    const xs = J(e.log.entries());
    assert.deepStrictEqual(xs.map(x => x.msg), ['red caída', 'solo texto', '[object Object]', '']);
    assert.ok(xs.every(x => x.kind === 'promesa'));
});

test('ErrorLog.log() anota errores que ya se capturan con try/catch («capturado»)', () => {
    const e = makeEnv();
    e.log.log(new Error('no se pudo guardar'), 'guardarSesion'); e.log.log('texto suelto');
    const xs = J(e.log.entries());
    assert.strictEqual(xs[0].kind, 'capturado'); assert.strictEqual(xs[0].msg, 'no se pudo guardar'); assert.strictEqual(xs[0].where, 'guardarSesion');
    assert.strictEqual(xs[1].msg, 'texto suelto');
});

// ============================================================
section('Límites: un fallo en bucle no llena el registro');

test('un error idéntico y seguido suma «×n» en vez de crear entradas nuevas', () => {
    const e = makeEnv();
    for (let i = 0; i < 50; i++) e.jsError('bucle');
    const xs = J(e.log.entries());
    assert.strictEqual(xs.length, 1); assert.strictEqual(xs[0].n, 50);
});

test('máximo 6 errores NUEVOS por minuto; pasado el minuto vuelve a admitir', () => {
    const e = makeEnv();
    for (let i = 0; i < 10; i++) e.jsError('distinto ' + i);
    assert.strictEqual(e.log.count(), 6);
    e.tick(61000); e.jsError('después del minuto');
    assert.strictEqual(e.log.count(), 7);
});

test('se guardan como mucho 30: los más antiguos se descartan', () => {
    const e = makeEnv();
    for (let i = 0; i < 100; i++) { e.jsError('error ' + i); e.tick(10000); }
    const xs = J(e.log.entries());
    assert.strictEqual(xs.length, 30); assert.strictEqual(xs[0].msg, 'error 70'); assert.strictEqual(xs[29].msg, 'error 99');
    assert.strictEqual(JSON.parse(e.store.rpeErrorLog).length, 30);
});

test('mensajes y trazas larguísimos se recortan (300 y 600 caracteres)', () => {
    const e = makeEnv();
    e.emit('error', { message: 'm'.repeat(5000), error: { message: 'm', stack: 's'.repeat(5000) } });
    const [x] = J(e.log.entries());
    assert.ok(x.msg.length <= 301 && x.msg.endsWith('…')); assert.ok(x.stack.length <= 601 && x.stack.endsWith('…'));
});

// ============================================================
section('Persistencia y robustez');

test('se guarda en localStorage y otra carga de la app lo recupera', () => {
    const e1 = makeEnv(); e1.jsError('uno'); e1.tick(1000); e1.jsError('dos');
    const e2 = makeEnv({ store: e1.store });
    assert.deepStrictEqual(J(e2.log.entries()).map(x => x.msg), ['uno', 'dos']);
});

test('un registro guardado corrupto o con otro formato no rompe la carga', () => {
    ['{no es json', '"texto"', '42', 'null', '{"a":1}'].forEach(raw => {
        const e = makeEnv({ store: { rpeErrorLog: raw } });
        assert.strictEqual(e.log.count(), 0, raw);
        e.jsError('sigue funcionando'); assert.strictEqual(e.log.count(), 1);
    });
});

test('si localStorage está lleno o bloqueado, el registro sigue en memoria y NUNCA lanza', () => {
    const lleno = makeEnv({ setItemThrows: true });
    assert.doesNotThrow(() => lleno.jsError('a')); assert.strictEqual(lleno.log.count(), 1);
    const bloqueado = makeEnv({ getItemThrows: true });
    assert.doesNotThrow(() => bloqueado.jsError('b')); assert.strictEqual(bloqueado.log.count(), 1);
});

test('eventos raros (null, vacíos, sin error) no hacen lanzar a los manejadores', () => {
    const e = makeEnv();
    [null, undefined, {}, { target: {} }, { error: null }, { message: null }].forEach(ev => assert.doesNotThrow(() => e.emit('error', ev)));
    [null, undefined, {}, { reason: null }].forEach(ev => assert.doesNotThrow(() => e.emit('unhandledrejection', ev)));
});

test('si window.rpeTracker lanza al leer la vista, el registro igualmente anota el error', () => {
    const e = makeEnv(); Object.defineProperty(e.win, 'rpeTracker', { get() { throw new Error('roto'); } });
    assert.doesNotThrow(() => e.jsError('x')); assert.strictEqual(e.log.count(), 1); assert.strictEqual(J(e.log.entries())[0].view, '');
});

test('clear() vacía el registro y lo persiste', () => {
    const e = makeEnv(); e.jsError('a'); e.log.clear();
    assert.strictEqual(e.log.count(), 0); assert.strictEqual(e.store.rpeErrorLog, '[]');
});

// ============================================================
section('Texto del diagnóstico');

test('sin errores: lo dice, e incluye navegador, pantalla, conexión e instalación como app', () => {
    const e = makeEnv();
    const r = e.log.report();
    ['Diagnóstico BasketballRPE · 2026-11-20 12:00:00', 'Navegador: TestAgent/1.0', 'Pantalla: 390x844 · píxeles 2 · instalada como app: no', 'Conexión: en línea', 'Sin errores registrados en este dispositivo.']
        .forEach(x => assert.ok(r.includes(x), 'falta «' + x + '»'));
});

test('con errores: orden cronológico, «×n», vista, dónde y solo 3 líneas de traza; y líneas extra (versión de la caché)', () => {
    const e = makeEnv(); e.win.rpeTracker = { currentView: 'wellness', players: [1, 2, 3], sessions: new Array(7) };
    e.jsError('primero'); e.tick(1000); for (let i = 0; i < 3; i++) e.jsError('segundo');
    const r = e.log.report(['Versión instalada (caché): rpe-basketball-v143-b9']);
    assert.ok(r.includes('Errores registrados (2, del más antiguo al más reciente):'));
    assert.ok(r.indexOf('primero') < r.indexOf('segundo'));
    assert.ok(/2\. \[2026-11-20 12:00:01\] error ×3 · vista wellness/.test(r), r);
    assert.ok(r.includes('en app.js:10:4') && r.includes('Versión instalada (caché): rpe-basketball-v143-b9'));
    assert.ok(r.includes('Vista: wellness · jugadoras: 3 · sesiones cargadas: 7'));
    assert.ok(!r.includes('at d (app.js:40:3)'), 'solo las 3 primeras líneas de la traza');
});

test('PRIVACIDAD: el diagnóstico solo cuenta jugadoras, no lleva nombres ni datos de sus listas', () => {
    const e = makeEnv(); e.win.rpeTracker = { currentView: 'dashboard', players: [{ name: 'Nombre Secreto', email: 'x@y.z' }], sessions: [{ playerId: 'p1', rpe: 9 }], wellnessData: [{ note: 'dato privado' }] };
    e.jsError('algo');
    const r = e.log.report();
    ['Nombre Secreto', 'x@y.z', 'dato privado', 'p1'].forEach(x => assert.ok(!r.includes(x), 'no debe aparecer: ' + x));
});

test('app instalada (standalone) y sin conexión se reflejan', () => {
    const e = makeEnv(); e.ctx.navigator.onLine = false; e.win.matchMedia = () => ({ matches: true });
    const r = e.log.report();
    assert.ok(r.includes('instalada como app: sí') && r.includes('Conexión: sin conexión'));
});

// ============================================================
section('«Copiar diagnóstico» (backup.js, código real)');

function copyEnv({ clipboard = 'ok', exec = true, errorLog = true, cacheNames = ['rpe-basketball-v143-b9', 'otra'] } = {}) {
    const src = read('backup.js');
    const a = src.indexOf('RPETracker.prototype.copyDiagnostics = async function() {');
    const fn = src.slice(a, src.indexOf('\n};', a) + 3);
    const toasts = [], copied = [], created = [];
    const win = { ErrorLog: errorLog ? { report: extra => 'REPORTE|' + (extra || []).join('|'), count: () => 3 } : undefined,
        caches: cacheNames ? { keys: async () => cacheNames } : undefined };
    const ctx = vm.createContext({
        window: win, console,
        navigator: clipboard === 'none' ? {} : { clipboard: { writeText: async t => { if (clipboard === 'fail') throw new Error('denegado'); copied.push(t); } } },
        document: { body: { appendChild(e) { created.push(e); } },
            createElement: () => ({ style: {}, setAttribute() {}, select() {}, remove() {}, set value(v) { this._v = v; } }),
            execCommand: cmd => { if (cmd === 'copy') { copied.push('(execCommand)'); return exec; } return false; } },
    });
    ctx.document.execCommand = ctx.document.execCommand.bind(ctx.document);
    vm.runInContext('function RPETracker() {}\n' + fn + '\nglobalThis.T = new RPETracker();', ctx);
    ctx.T.showToast = (m, ty) => toasts.push([m, ty]);
    return { T: ctx.T, toasts, copied, created };
}

test('con portapapeles: copia el texto (con la línea de la caché instalada) y avisa con el nº de errores', async () => {
    const e = copyEnv(); await e.T.copyDiagnostics();
    assert.deepStrictEqual(e.copied, ['REPORTE|Versión instalada (caché): rpe-basketball-v143-b9']);
    assert.strictEqual(e.toasts[0][1], 'success'); assert.ok(e.toasts[0][0].includes('3 errores registrados'));
});
test('si el portapapeles falla, prueba con la alternativa (textarea + copiar) y si va bien, avisa', async () => {
    const e = copyEnv({ clipboard: 'fail' }); await e.T.copyDiagnostics();
    assert.deepStrictEqual(e.copied, ['(execCommand)']); assert.strictEqual(e.toasts[0][1], 'success');
    assert.strictEqual(e.created.length, 1, 'el textarea temporal se añadió');
});
test('si no hay forma de copiar, avisa con un mensaje de error (sin lanzar)', async () => {
    const e = copyEnv({ clipboard: 'none', exec: false }); await e.T.copyDiagnostics();
    assert.strictEqual(e.toasts[0][1], 'warning'); assert.ok(e.toasts[0][0].includes('No se pudo copiar'));
});
test('sin acceso a la caché del service worker, sigue sin esa línea', async () => {
    const e = copyEnv({ cacheNames: null }); await e.T.copyDiagnostics();
    assert.deepStrictEqual(e.copied, ['REPORTE|']);
});
test('si el registro de errores no está cargado, lo avisa en vez de romper', async () => {
    const e = copyEnv({ errorLog: false }); await e.T.copyDiagnostics();
    assert.strictEqual(e.toasts[0][1], 'warning'); assert.deepStrictEqual(e.copied, []);
});

// ============================================================
section('Cableado');

test('error-log.js se carga el PRIMERO (antes de Firebase y del resto), está en el service worker y en el menú de Opciones', () => {
    const html = read('index.html');
    const iLog = html.indexOf('<script src="error-log.js"></script>');
    assert.ok(iLog > 0);
    const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]);
    assert.strictEqual(scripts[0], 'error-log.js', 'primer script con src');
    assert.ok(iLog < html.indexOf('firebase-app-compat.js'));
    assert.ok(/'error-log\.js',\s*\n\s*'security\.js'/.test(read('sw.js')));
    const b = read('backup.js');
    assert.ok(b.includes('onclick="window.rpeTracker?.copyDiagnostics();document.getElementById(\'gearMenuOverlay\').remove()"'));
    assert.ok(b.includes('Copiar diagnóstico${window.ErrorLog && window.ErrorLog.count()'), 'la etiqueta muestra el nº de errores si hay');
});

test('error-log.js no envía nada fuera: sin fetch, XMLHttpRequest, sendBeacon ni Firebase', () => {
    const s = read('error-log.js').replace(/\/\/[^\n]*/g, '');
    ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'firebase', 'WebSocket', 'new Image'].forEach(x => assert.ok(!s.includes(x), 'no debe usar ' + x));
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
