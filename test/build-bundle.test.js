// test/build-bundle.test.js
// ============================================================
// Compilación para publicar (scripts/build-web.js): agrupa los scripts en 2 paquetes, minifica scripts y CSS y
// VERIFICA por sí misma que la versión compilada es equivalente a la original. Si algo no cuadra, la compilación
// falla y la CI no publica nada.
//
// Necesita esbuild (npm ci --prefix scripts/build). Si no está instalado, el test se OMITE con un aviso: la app no
// lo usa, solo la compilación del despliegue.
//
// Ejecutar con:  node test/build-bundle.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const B = require(path.join(ROOT, 'scripts', 'build-web.js'));

if (!B.loadEsbuild()) {
    console.log('\n  ⏭️  OMITIDO: falta esbuild (la compilación solo se usa al desplegar).');
    console.log('     Para ejecutar este test: npm ci --prefix scripts/build\n');
    console.log('0 OK, 0 fallos (omitido)');
    process.exit(0);
}

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${String(err.message).split('\n')[0]}`); failed++; }
}
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-build-'));
const throwsBuild = (fn, re) => assert.throws(fn, e => e instanceof B.BuildError && re.test(e.message), 'debía fallar con ' + re);

// Copia del proyecto para poder estropearla sin tocar el real (y un firebase-config.js de relleno si no existe)
function tmpProject(name, tweak) {
    const dir = path.join(TMP, name);
    B.copyProject(ROOT, dir);
    if (!fs.existsSync(path.join(dir, 'firebase-config.js'))) fs.writeFileSync(path.join(dir, 'firebase-config.js'), '// relleno\n');
    if (tweak) tweak(dir);
    return dir;
}

// Una compilación completa que comparten casi todos los tests
const OUT = path.join(TMP, 'out');
const LOGS = [];
const stats = B.build({ root: ROOT, outDir: OUT, version: 't1', log: m => LOGS.push(m) });
const html = read(OUT, 'index.html');
const sw = read(OUT, 'sw.js');
const srcHtml = read(ROOT, 'index.html');

const localScripts = h => [...h.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));

// ============================================================
console.log('\nResultado de la compilación');

test('se generan los paquetes, el CSS minificado y la copia sin compilar', () => {
    ['app-core.min.js', 'app.min.js', 'app-staff.min.js', 'styles.min.css', 'index-src.html'].forEach(f => assert.ok(fs.existsSync(path.join(OUT, f)), f));
});

test('index-src.html es EXACTAMENTE la página original (salida de emergencia sin compilar)', () => {
    assert.strictEqual(read(OUT, 'index-src.html'), srcHtml);
});

test('index.html: solo quedan 4 scripts locales, en este orden: error-log, firebase-config, paquete de la cabecera, paquete del final', () => {
    assert.deepStrictEqual(localScripts(html), ['error-log.js', 'firebase-config.js', 'app-core.min.js?v=t1', 'app.min.js?v=t1']);
});

test('el SDK de Firebase va ANTES de la configuración y de los paquetes; Chart.js ya NO se carga en el arranque (lo pide auth.js a staff/fisio)', () => {
    const i = s => html.indexOf(s);
    assert.ok(i('firebase-auth-compat.js') > 0 && i('firebase-auth-compat.js') < i('firebase-config.js'));
    assert.ok(i('firebase-config.js') < i('app-core.min.js'));
    assert.ok(i('chart.umd.min.js') < 0 && i('cdnjs.cloudflare.com') < 0, 'index.html no debe cargar Chart.js');
    assert.ok(i('error-log.js') < i('firebase-app-compat.js'));
});

// ── defer: los scripts externos no bloquean el primer pintado ────────────────────────────────
test('todo script externo lleva defer salvo error-log.js; los scripts en línea no (no lo admiten)', () => {
    const tags = [...html.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
    const ext = tags.filter(a => /\ssrc=/.test(a));
    const sinDefer = ext.filter(a => !/\sdefer(?=[\s=>]|$)/.test(a));
    assert.strictEqual(sinDefer.length, 1, 'solo error-log.js puede quedar síncrono, y hay: ' + sinDefer.join(' | '));
    assert.ok(/error-log\.js/.test(sinDefer[0]));
    assert.strictEqual(ext.length, 7, 'error-log + 3 Firebase + config + 2 paquetes');
    tags.filter(a => !/\ssrc=/.test(a)).forEach(a => assert.ok(!/defer/.test(a), 'un script en línea no puede llevar defer'));
});

test('los diferidos conservan su orden de ejecución: Firebase → config → paquete de la cabecera → paquete del final', () => {
    const order = [...html.matchAll(/<script defer[^>]*\ssrc="([^"]+)"/g)].map(m => m[1].replace(/^.*\//, '').replace(/\?.*$/, ''));
    assert.deepStrictEqual(order, ['firebase-app-compat.js', 'firebase-database-compat.js', 'firebase-auth-compat.js',
        'firebase-config.js', 'app-core.min.js', 'app.min.js']);
});

test('la página sin compilar (index-src.html) no cambia: sigue sin defer', () => {
    assert.ok(!/<script[^>]*\sdefer/.test(read(OUT, 'index-src.html')));
});

test('deferScripts: añade defer solo a los externos, respeta los demás atributos, no duplica y deja error-log.js síncrono', () => {
    const src = '<script src="error-log.js"></script>\n<script src="a.js?v=1" crossorigin="anonymous"></script>\n<script>var x = 1;</script>\n'
        + '<script async src="b.js"></script>\n<script defer src="c.js"></script>';
    const out = B.deferScripts(src);
    assert.strictEqual(out, '<script src="error-log.js"></script>\n<script defer src="a.js?v=1" crossorigin="anonymous"></script>\n<script>var x = 1;</script>\n'
        + '<script async src="b.js"></script>\n<script defer src="c.js"></script>');
    assert.strictEqual(B.deferScripts(out), out, 'aplicarla dos veces no cambia nada');
});

test('los scripts en línea del final cargan SIN los paquetes (con defer se ejecutan antes que ellos) y solo registran manejadores', () => {
    const inline = [...html.slice(html.indexOf('</head>')).matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    assert.ok(inline.length >= 3);
    const listeners = [];
    const doc = { addEventListener: (ev, fn) => listeners.push(ev), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        documentElement: { style: { setProperty() {} } } };
    const win = { document: doc, addEventListener: (ev) => listeners.push(ev), matchMedia: () => ({ matches: false }) };
    const ctx = vm.createContext({ document: doc, window: win, matchMedia: win.matchMedia });   // sin NavMenu, RPETracker, AppAuth…
    inline.forEach((code, i) => assert.doesNotThrow(() => vm.runInContext(code, ctx), 'el script en línea nº ' + (i + 1) + ' necesita algo de los paquetes al cargar'));
    assert.ok(listeners.includes('DOMContentLoaded'));
});

test('los scripts en línea de la página siguen DESPUÉS del paquete del final (mismo orden que antes)', () => {
    const after = html.slice(html.indexOf('app.min.js'));
    assert.ok((after.match(/<script>/g) || []).length >= 3, 'BottomNav y los demás en línea siguen al final');
    const before = html.slice(0, html.indexOf('app.min.js'));
    assert.ok(!/const BottomNav\b/.test(before));
});

test('el CSS apunta a la versión minificada con su versión, y no queda ninguna referencia a los scripts agrupados', () => {
    assert.ok(/href="styles\.min\.css\?v=t1"/.test(html) && !/href="styles\.css"/.test(html));
    const bundled = localScripts(srcHtml).filter(s => !['error-log.js', 'firebase-config.js'].includes(s));
    assert.strictEqual(bundled.length, stats.files);
    bundled.forEach(f => assert.ok(!html.includes(`src="${f}"`), f + ' sigue enlazado'));
});

test('ningún paquete empieza por \'use strict\' (forzaría el modo estricto a todo lo demás)', () => {
    ['app-core.min.js', 'app.min.js', 'app-staff.min.js'].forEach(f => assert.ok(!/^\s*['"]use strict['"]/.test(read(OUT, f)), f));
});

test('los scripts conservan su ORDEN dentro de cada paquete (store → security → firebase-sync → push-client; …; auth al final)', () => {
    const core = read(OUT, 'app-core.min.js'), app = read(OUT, 'app.min.js'), staff = read(OUT, 'app-staff.min.js');
    assert.ok(core.indexOf('ACCache') < core.indexOf('FirebaseSync') , 'security.js antes que firebase-sync.js');
    assert.ok(app.indexOf('PlayerI18n') < app.indexOf('PlayerView') && app.indexOf('PlayerView') < app.indexOf('const AppAuth'), 'player-i18n → player-view → auth');
    assert.ok(staff.indexOf('class RPETracker') < staff.indexOf('NavMenu') + 1 || staff.indexOf('NavMenu') > 0, 'app.js va en el paquete de staff');
});

// ── arranque (login + jugadora) separado de staff ────────────────────────────────────────────
test('el paquete de ARRANQUE solo lleva player-i18n, player-view y auth; el de STAFF lleva RPETracker y no lleva auth ni la vista de jugadora', () => {
    const app = read(OUT, 'app.min.js'), staff = read(OUT, 'app-staff.min.js');
    assert.ok(/const AppAuth=/.test(app) && /PlayerView/.test(app) && /PlayerI18n/.test(app));
    assert.ok(!/class RPETracker/.test(app) && !/const NavMenu=/.test(app), 'el arranque no debe llevar código de staff');
    assert.ok(/class RPETracker/.test(staff) && /const NavMenu=/.test(staff));
    assert.ok(!/const AppAuth=/.test(staff) && !/const PlayerView=/.test(staff), 'staff no repite el arranque');
});

test('index.html declara el paquete de staff en una meta (con versión) y NO lo carga con <script>', () => {
    assert.ok(/<meta name="staff-bundle" content="app-staff\.min\.js\?v=t1">/.test(html));
    assert.ok(!localScripts(html).some(s => /app-staff/.test(s)), 'no debe ser un <script> de la página');
    assert.ok(!/staff-bundle/.test(srcHtml), 'la página de origen no lleva la meta (en ella los scripts ya están cargados)');
});

test('menos peso: el arranque (login + jugadora) pesa menos de la quinta parte del JS total', () => {
    assert.ok(stats.bootJs < stats.jsAfter * 0.2, `${stats.bootJs} de ${stats.jsAfter}`);
});

test('menos peso: el JS comprimido baja más de un 30 % y el CSS más de un 30 %', () => {
    assert.ok(stats.jsAfter < stats.jsBefore * 0.7, `${stats.jsBefore} → ${stats.jsAfter}`);
    assert.ok(stats.cssAfter < stats.cssBefore * 0.7, `${stats.cssBefore} → ${stats.cssAfter}`);
});

test('se verificó la equivalencia: muchos nombres globales y métodos, y clases y variables CSS', () => {
    assert.ok(stats.names > 100 && stats.methods > 500 && stats.classes > 1000, JSON.stringify({ n: stats.names, m: stats.methods, c: stats.classes }));
    assert.ok(LOGS.some(l => /Verificado/.test(l)));
});

// ============================================================
console.log('\nService worker');

test('la lista de caché ya no incluye los scripts agrupados ni styles.css, y sí los archivos nuevos (con la versión)', () => {
    const e = B.swEntries(sw);
    ['app-core.min.js?v=t1', 'app.min.js?v=t1', 'app-staff.min.js?v=t1', 'styles.min.css?v=t1', 'error-log.js', 'firebase-config.js', 'index.html', 'manifest.json'].forEach(x => assert.ok(e.includes(x), 'falta ' + x));
    ['security.js', 'app.js', 'styles.css', 'auth.js', 'wellness.js'].forEach(x => assert.ok(!e.includes(x), 'sobra ' + x));
});

test('TODO lo que precachea existe (si faltara un archivo, el service worker nuevo no se instalaría)', () => {
    assert.doesNotThrow(() => B.checkFilesExist(OUT, html, sw));
});

test('lo que NO es la lista de caché del service worker queda idéntico', () => {
    const strip = s => s.replace(/const urlsToCache = \[[\s\S]*?\n\];/, '');
    assert.strictEqual(strip(sw), strip(read(ROOT, 'sw.js')));
});

test('rewriteServiceWorker: inserta los nuevos UNA vez en el sitio del primero que quita, conserva el resto y avisa si cambia el formato', () => {
    const mini = "const CACHE_VERSION = 'v1';\nconst urlsToCache = [\n  'index.html',\n  'a.js',\n  'x.png',\n  'b.js',\n  'styles.css',\n];\nself.x = 1;";
    const out = B.rewriteServiceWorker(mini, ['a.js', 'b.js'], 'z9');
    assert.deepStrictEqual(B.swEntries(out), ['index.html', 'app-core.min.js?v=z9', 'app.min.js?v=z9', 'app-staff.min.js?v=z9', 'styles.min.css?v=z9', 'x.png']);
    assert.ok(out.endsWith('self.x = 1;') && out.startsWith("const CACHE_VERSION = 'v1';"));
    throwsBuild(() => B.rewriteServiceWorker('const otra = [];', [], 'z'), /urlsToCache/);
});

// ============================================================
console.log('\nLa compilación SE DETIENE si algo no cuadra (la CI no publicaría)');

test('un script en línea metido DENTRO del grupo del final: no se reordena nada y falla', () => {
    const dir = tmpProject('dentro', d => {
        const h = read(d, 'index.html');
        fs.writeFileSync(path.join(d, 'index.html'), h.replace('<script src="calendar.js"></script>', '<script>window.x=1</script>\n    <script src="calendar.js"></script>'));
    });
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o1'), log() {} }), /dentro del grupo/);
});

test('firebase-config.js que usa algo de store.js o security.js no puede adelantarse: falla', () => {
    const dir = tmpProject('cfg', d => fs.appendFileSync(path.join(d, 'firebase-config.js'), '\nconst chivato = ACCache;\n'));
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o2'), log() {} }), /no puede adelantarse/);
});

test('si error-log.js deja de ser el primero, falla', () => {
    const dir = tmpProject('primero', d => {
        const h = read(d, 'index.html');
        fs.writeFileSync(path.join(d, 'index.html'), h.replace('    <script src="error-log.js"></script>\n', '').replace('<script src="firebase-config.js"></script>', '<script src="firebase-config.js"></script>\n    <script src="error-log.js"></script>'));
    });
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o3'), log() {} }), /PRIMER script/);
});

test('si el SDK de Firebase se carga después de los scripts de la cabecera, falla', () => {
    const dir = tmpProject('sdk', d => {
        const h = read(d, 'index.html');
        const tag = '<script src="https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js"></script>';
        assert.ok(h.includes(tag));
        fs.writeFileSync(path.join(d, 'index.html'), h.replace(tag, '').replace('<script src="push-client.js"></script>', '<script src="push-client.js"></script>\n    ' + tag));
    });
    assert.throws(() => B.build({ root: dir, outDir: path.join(TMP, 'o4'), log() {} }), e => e instanceof B.BuildError, 'debía fallar');
});

test('un script con un error de sintaxis hace fallar la compilación entera (en vez de publicar un paquete roto)', () => {
    const dir = tmpProject('sintaxis', d => fs.appendFileSync(path.join(d, 'store.js'), '\nfunction roto( {\n'));
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o5'), log() {} }), /esbuild no pudo compilar store\.js/);
});

test('no se compila dos veces la misma carpeta', () => {
    throwsBuild(() => B.build({ root: OUT, outDir: OUT, inPlace: true, log() {} }), /ya está compilado/);
});

test('sin esbuild instalado el mensaje dice qué hacer (se comprueba la ruta de error, no se desinstala nada)', () => {
    assert.ok(/npm ci --prefix scripts\/build/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'build-web.js'), 'utf8')));
});

// ============================================================
console.log('\nLa verificación detecta cambios reales (se estropea lo compilado a propósito)');

function brokenCopy(name, mutate) {
    const dir = path.join(TMP, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(OUT, dir, { recursive: true });
    mutate(dir);
    return dir;
}

test('si en el paquete falta un método de RPETracker.prototype, la verificación falla', () => {
    const dir = brokenCopy('v1', d => {
        const f = path.join(d, 'app-staff.min.js'); const s = read(f);
        assert.ok(s.includes('RPETracker.prototype.renderDashboard='));
        fs.writeFileSync(f, s.replace('RPETracker.prototype.renderDashboard=', 'RPETracker.prototype.renderDashboardX='));
    });
    throwsBuild(() => B.verifyEquivalence(dir), /RPETracker cambia/);
});

test('si un nombre global cambia de tipo (p. ej. una constante que pasa a no existir), falla', () => {
    const dir = brokenCopy('v2', d => {
        const f = path.join(d, 'app-staff.min.js'); const s = read(f);
        assert.ok(/const NavMenu=/.test(s));
        fs.writeFileSync(f, s.replace('const NavMenu=', 'const NavMenuX='));
    });
    throwsBuild(() => B.verifyEquivalence(dir), /nombres globales distintos|falla al cargar distinto/);
});

test('si el paquete lanza un error al cargar y el original no, falla', () => {
    const dir = brokenCopy('v3', d => fs.appendFileSync(path.join(d, 'app.min.js'), '\nnull.noExiste;\n'));
    throwsBuild(() => B.verifyEquivalence(dir), /falla al cargar distinto/);
});

test('si el paquete de staff registra un manejador de DOMContentLoaded o load (no se ejecutaría nunca), falla', () => {
    ['document.addEventListener("DOMContentLoaded",()=>{});', 'window.addEventListener("load",()=>{});'].forEach((code, i) => {
        const dir = brokenCopy('late' + i, d => fs.appendFileSync(path.join(d, 'app-staff.min.js'), '\n' + code + '\n'));
        throwsBuild(() => B.verifyEquivalence(dir), /nunca se ejecutar/);
    });
});

test('si el paquete de arranque necesita algo de staff al cargar, falla (login y jugadoras se romperían)', () => {
    const dir = tmpProject('arranque', d => fs.appendFileSync(path.join(d, 'player-view.js'), '\nconst _usaStaff = NavMenu.groups;\n'));
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o7'), log() {} }), /falla al cargar distinto|SOLO/);
});

test('si el final de la página ya no termina en player-i18n, player-view, auth, falla', () => {
    const dir = tmpProject('cola', d => {
        const h = read(d, 'index.html');
        fs.writeFileSync(path.join(d, 'index.html'), h.replace('<script src="team-load.js"></script>\n', '').replace('<script src="auth.js"></script>', '<script src="auth.js"></script>\n    <script src="team-load.js"></script>'));
    });
    throwsBuild(() => B.build({ root: dir, outDir: path.join(TMP, 'o8'), log() {} }), /debe terminar en/);
});

test('si falta la meta del paquete de staff en la página compilada, falla', () => {
    const dir = brokenCopy('nometa', d => fs.writeFileSync(path.join(d, 'index.html'), read(d, 'index.html').replace(/<meta name="staff-bundle"[^>]*>\n?/, '')));
    throwsBuild(() => B.verifyEquivalence(dir), /staff-bundle/);
});

test('si el CSS compilado pierde una clase que tiene reglas, falla; las clases que solo tienen reglas VACÍAS no cuentan', () => {
    const dir = brokenCopy('v4', d => {
        const f = path.join(d, 'styles.min.css'); const s = read(f);
        assert.ok(s.includes('.db-kpi-bar'));
        fs.writeFileSync(f, s.split('.db-kpi-bar').join('.db-kpi-barra'));
    });
    throwsBuild(() => B.verifyCss(dir), /el CSS compilado cambia en «classes»/);
    assert.strictEqual(B.withoutEmptyRules('.a{ } .b{color:red} @media (x){ .c{ } } /* .d{} */').trim(), '.b{color:red}');
    assert.doesNotThrow(() => B.verifyCss(OUT), 'la compilación real pasa (hay clases con reglas vacías en el CSS original)');
});

test('si el CSS compilado pierde una variable o una animación, falla', () => {
    const dirV = brokenCopy('v5', d => { const f = path.join(d, 'styles.min.css'); fs.writeFileSync(f, read(f).split('--bg-app').join('--fondo-app')); });
    throwsBuild(() => B.verifyCss(dirV), /vars/);
});

test('si la lista del service worker apunta a un archivo que no existe, falla', () => {
    const dir = brokenCopy('v6', d => {
        const f = path.join(d, 'sw.js'); const s = read(f);
        fs.writeFileSync(f, s.replace(/const urlsToCache = \[/, "const urlsToCache = [\n  'no-existe.js',"));
    });
    throwsBuild(() => B.checkFilesExist(dir, read(dir, 'index.html'), read(dir, 'sw.js')), /faltan archivos referenciados: no-existe\.js/);
});

// ============================================================
console.log('\nOtras piezas');

test('stripFileDirective quita el \'use strict\' de NIVEL DE ARCHIVO (también tras comentarios) y no toca los de dentro de funciones', () => {
    assert.strictEqual(B.stripFileDirective("'use strict';\nconst a=1;"), '\nconst a=1;');
    assert.strictEqual(B.stripFileDirective('// cabecera\n/* otro */\n"use strict"\nlet b;').includes('use strict'), false);
    const inner = 'function f() {\n  \'use strict\';\n  return 1;\n}';
    assert.strictEqual(B.stripFileDirective(inner), inner);
    assert.strictEqual(B.stripFileDirective('const x = "use strict";'), 'const x = "use strict";');
});

test('con el firebase-config.js de relleno (el de la CI de tests, solo un comentario) la compilación también funciona', () => {
    const dir = tmpProject('relleno', d => fs.writeFileSync(path.join(d, 'firebase-config.js'), '// Placeholder para los tests\n'));
    const s = B.build({ root: dir, outDir: path.join(TMP, 'o6'), log() {} });
    assert.ok(s.jsAfter < s.jsBefore);
});

test('la página de origen tiene los 4 preconnect y la meta descripción', () => {
    assert.strictEqual((srcHtml.match(/rel="preconnect"/g) || []).length, 4);
    ['firebasedatabase.app', 'firebaseapp.com', 'www.googleapis.com', 'apis.google.com'].forEach(d => assert.ok(srcHtml.includes(`href="https://`) && srcHtml.includes(d), d));
    assert.ok(/<meta name="description" content="[^"]{20,}">/.test(srcHtml));
});

test('el workflow compila antes de publicar, con salida de emergencia, y no mezcla saltos de línea', () => {
    const raw = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');
    // Con «* text=auto» en .gitattributes, en GitHub llega con LF y en algunos equipos con CRLF: vale cualquiera, pero sin mezclar
    const crlf = raw.split('\r\n').length - 1, lfSueltos = (raw.split('\n').length - 1) - crlf;
    assert.ok(crlf === 0 || lfSueltos === 0, `mezcla de saltos: ${crlf} CRLF y ${lfSueltos} LF sueltos`);
    const y = raw.replace(/\r/g, '');
    assert.ok(y.indexOf('node scripts/build-web.js --in-place') > y.indexOf('Stamp service worker version'), 'compila DESPUÉS de sellar la versión');
    assert.ok(y.indexOf('node scripts/build-web.js --in-place') < y.indexOf('actions-gh-pages'), 'compila ANTES de publicar');
    assert.ok(y.includes('sin_compilar') && y.includes('inputs.sin_compilar'), 'salida de emergencia');
    assert.ok(y.includes('npm ci --prefix scripts/build'));
});

test('dist/ está en .gitignore y esbuild está fijado a una versión exacta', () => {
    assert.ok(/^dist\/$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').replace(/\r/g, '')));
    const pkg = JSON.parse(read(ROOT, 'scripts', 'build', 'package.json'));
    assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.devDependencies.esbuild), 'versión exacta: ' + pkg.devDependencies.esbuild);
});

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
