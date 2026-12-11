#!/usr/bin/env node
// ============================================================
// BasketballRPE-Web — scripts/build-web.js
//
// Compila la web para PUBLICAR (lo ejecuta la CI en el despliegue; el código del repositorio NO cambia):
//   · agrupa los ~45 scripts locales en 3 archivos y los minifica:
//       app-core.min.js  → los scripts de la CABECERA (store, security, firebase-sync, push-client)
//       app.min.js       → ARRANQUE: lo único que necesitan el login y las jugadoras (player-i18n, player-view, auth)
//       app-staff.min.js → STAFF/FISIO (chart.js … team-load.js): NO está en index.html; auth.js lo descarga tras el login
//                          (la dirección va en <meta name="staff-bundle">)
//   · minifica el CSS → styles.min.css
//   · reescribe index.html (mismas posiciones y mismo orden, menos etiquetas) y la lista de caché de sw.js
//   · pone `defer` a todos los scripts externos (Firebase, firebase-config, y los 2 paquetes) menos error-log.js:
//     se descargan en paralelo y se ejecutan en el MISMO orden al terminar de leer la página, sin bloquear el primer pintado
//   · deja una copia sin compilar de la página en index-src.html (salida de emergencia para depurar)
//
// POR QUÉ: la pantalla de acceso la dibuja auth.js, el ÚLTIMO script; hasta que no se descargaban los ~46 no se
// veía nada. Con 2 paquetes (−37 % de bytes en JS y −38 % en CSS) y muchas menos peticiones, arranca antes.
//
// SEGURIDAD: antes de dar la compilación por buena SE VERIFICA, y si algo no cuadra FALLA (la CI no publica):
//   · el orden de las etiquetas, que los grupos sean contiguos y que ningún paquete empiece por 'use strict'
//   · que firebase-config.js no dependa de nada de los scripts a los que se adelanta
//   · que existan todos los archivos que enlaza index.html y todos los de la lista de caché de sw.js
//     (si uno faltara, el service worker nuevo no se instalaría)
//   · que la versión compilada se comporte igual que la original: mismos nombres globales con el mismo tipo,
//     mismos métodos en RPETracker, mismas propiedades de window y los mismos errores (ninguno) al cargar
//   · que el CSS conserve las mismas clases, variables, animaciones y media queries
//
// USO:
//   node scripts/build-web.js                 → compila en dist/ (para probar en local; no toca nada más)
//   node scripts/build-web.js --out carpeta   → compila en otra carpeta
//   node scripts/build-web.js --in-place      → compila SOBRE la carpeta actual (lo usa la CI antes de publicar)
//   --version X                               → sufijo ?v=X de los archivos (por defecto, el CACHE_VERSION de sw.js)
// Requiere esbuild: «npm ci --prefix scripts/build» (solo hace falta para compilar, no para usar la app).
// ============================================================

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const vm = require('vm');

const KEEP_SEPARATE = ['error-log.js', 'firebase-config.js'];   // se quedan sueltos (el real de firebase-config.js lo inyecta la CI)
const NOT_COPIED = new Set(['.git', '.github', 'node_modules', 'dist', 'scripts', 'test']);
const BUILT_MARK = 'app.min.js';
const BOOT_BODY = ['player-i18n.js', 'player-view.js', 'auth.js'];   // lo único del final que necesitan el login y las jugadoras (el resto es de staff/fisio)
const STAFF_BUNDLE = 'app-staff.min.js';
const SYNC_SCRIPTS = ['error-log.js'];   // los únicos que NO llevan defer: error-log.js tiene que ejecutarse el primero para no perder ningún error

class BuildError extends Error {}
const fail = msg => { throw new BuildError(msg); };
const kb = n => (n / 1024).toFixed(1) + ' KB';
const gz = buf => zlib.gzipSync(buf, { level: 6 }).length;

function loadEsbuild() {
    for (const p of [path.join(__dirname, 'build', 'node_modules', 'esbuild'), 'esbuild']) {
        try { return require(p); } catch (e) { /* se prueba el siguiente */ }
    }
    return null;
}

// ── 1. Análisis de index.html ─────────────────────────────────────────────────────────────────
function scriptTags(html) {
    const re = /[ \t]*<script\b([^>]*)>([\s\S]*?)<\/script>[ \t]*\r?\n?/g;
    const out = [];
    for (const m of html.matchAll(re)) {
        const src = /\ssrc=["']([^"']+)["']/.exec(m[1]);
        out.push({ full: m[0], at: m.index, end: m.index + m[0].length, src: src ? src[1] : null, body: m[2] });
    }
    return out;
}
const isLocal = t => t.src && !/^(https?:)?\/\//.test(t.src);

function stripComments(js) { return js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/[^\n]*/g, '$1'); }
function topLevelNames(code) {
    return [...code.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
}

function planBundles(html, root) {
    const tags = scriptTags(html);
    const headEnd = html.indexOf('</head>');
    if (headEnd < 0) fail('index.html no tiene </head>');
    const local = tags.filter(isLocal);
    const config = local.find(t => t.src === 'firebase-config.js');
    const errorLog = local.find(t => t.src === 'error-log.js');
    if (!config) fail('index.html no carga firebase-config.js');
    if (!errorLog) fail('index.html no carga error-log.js');
    if (local[0] !== errorLog) fail('error-log.js debe ser el PRIMER script local (para no perder ningún error)');
    const headGroup = local.filter(t => t.at < headEnd && !KEEP_SEPARATE.includes(t.src));
    const bodyGroup = local.filter(t => t.at > headEnd && !KEEP_SEPARATE.includes(t.src));
    if (!headGroup.length || !bodyGroup.length) fail('no se encontraron scripts que agrupar (cabecera: ' + headGroup.length + ', final: ' + bodyGroup.length + ')');

    // Los grupos deben ser CONTIGUOS: entre su primera y su última etiqueta no puede haber nada más (salvo firebase-config.js en la cabecera)
    const inRange = (a, b, allowed) => tags.filter(t => t.at >= a && t.end <= b && !allowed.includes(t));
    const stray = inRange(headGroup[0].at, headGroup[headGroup.length - 1].end, [...headGroup, config]);
    if (stray.length) fail('hay otro script dentro del grupo de la cabecera (' + (stray[0].src || 'en línea') + '): no se reordena nada');
    const strayB = inRange(bodyGroup[0].at, bodyGroup[bodyGroup.length - 1].end, bodyGroup);
    if (strayB.length) fail('hay otro script dentro del grupo del final (' + (strayB[0].src || 'en línea') + '): no se reordena nada');

    // firebase-config.js pasa DELANTE del paquete de la cabecera: necesita el SDK de Firebase ya cargado y NO puede depender de esos scripts
    const sdk = tags.filter(t => t.src && /firebase-(app|database|auth)-compat/.test(t.src));
    if (!sdk.length) fail('no se encontró el SDK de Firebase en index.html');
    if (sdk.some(t => t.at > headGroup[0].at)) fail('el SDK de Firebase debe cargarse ANTES que los scripts de la cabecera');
    const cfgPath = path.join(root, 'firebase-config.js');
    if (!fs.existsSync(cfgPath)) fail('falta firebase-config.js (en la CI lo genera el paso «Inject Firebase config»)');
    const cfgCode = stripComments(fs.readFileSync(cfgPath, 'utf8'));
    for (const t of headGroup) {
        for (const name of topLevelNames(fs.readFileSync(path.join(root, t.src), 'utf8'))) {
            if (new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b').test(cfgCode)) {
                fail('firebase-config.js usa «' + name + '» de ' + t.src + ' y no puede adelantarse a ese script');
            }
        }
    }

    // El grupo del final se parte en ARRANQUE (login + jugadora) y STAFF (el resto, que se descarga tras el login).
    // El de arranque tiene que ser la COLA del grupo y en este orden: así auth.js sigue siendo lo último y nada se reordena entre ellos.
    const bootGroup = bodyGroup.slice(-BOOT_BODY.length);
    if (bootGroup.map(t => t.src).join() !== BOOT_BODY.join()) fail('el final de la página debe terminar en ' + BOOT_BODY.join(', ') + ' (en ese orden) y termina en ' + bootGroup.map(t => t.src).join(', '));
    const staffGroup = bodyGroup.slice(0, -BOOT_BODY.length);
    if (!staffGroup.length) fail('no quedan scripts de staff que separar');
    return { tags, headGroup, bodyGroup, bootGroup, staffGroup, config };
}

// ── 2. Compilación ───────────────────────────────────────────────────────────────────────────
// Se quita el 'use strict' de NIVEL DE ARCHIVO: dentro de un paquete haría estricto (o no serviría de nada) a todo lo demás
function stripFileDirective(code) {
    return code.replace(/^(\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*)(['"])use strict\2;?/, '$1');
}

function bundle(esbuild, root, tags, label) {
    const parts = tags.map(t => {
        const code = stripFileDirective(fs.readFileSync(path.join(root, t.src), 'utf8').replace(/^\uFEFF/, ''));
        let res;
        try { res = esbuild.transformSync(code, { minify: true, target: 'es2020', legalComments: 'none', sourcefile: t.src }); }
        catch (e) { fail('esbuild no pudo compilar ' + t.src + ': ' + String(e.message).split('\n').slice(0, 3).join(' ')); }
        (res.warnings || []).forEach(w => console.warn('  aviso en ' + t.src + ': ' + w.text));
        return res.code.trim().replace(/;$/, '');
    });
    const out = parts.join(';\n') + ';\n';
    if (/^\s*['"]use strict['"]/.test(out)) fail(label + ': el paquete empieza por \'use strict\' y forzaría el modo estricto a todo');
    return out;
}

function minifyCss(esbuild, css) {
    return esbuild.transformSync(css, { loader: 'css', minify: true, legalComments: 'none',
        target: ['chrome87', 'safari14', 'firefox84', 'edge87'] }).code;
}

// Añade `defer` a cada <script src=…> salvo los de SYNC_SCRIPTS. Respeta el resto de atributos y no duplica defer/async.
// Los scripts diferidos se ejecutan en orden de documento y antes de DOMContentLoaded, así que el orden de ejecución no cambia.
// OJO: los scripts EN LÍNEA no admiten defer y pasan a ejecutarse ANTES que los diferidos. Hoy solo definen funciones y objetos y
// registran manejadores de DOMContentLoaded (test/build-bundle.test.js comprueba que cargan sin necesitar nada de los paquetes).
function deferScripts(html) {
    return html.replace(/<script\b([^>]*\ssrc=["']([^"']+)["'][^>]*)>/g, (tag, attrs, src) => {
        if (SYNC_SCRIPTS.includes(src.split('?')[0]) || /\s(?:defer|async)(?=[\s=>]|$)/.test(attrs)) return tag;
        return '<script defer' + attrs + '>';
    });
}

function rewriteHtml(html, plan, version) {
    const { headGroup, bodyGroup, config } = plan;   // bodyGroup = arranque + staff: en el HTML solo queda el paquete de arranque
    const first = headGroup[0], firstBody = bodyGroup[0];
    const removed = [...headGroup.slice(1), config, ...bodyGroup.slice(1)];
    const edits = [
        { at: first.at, end: first.end, text: `    <script src="firebase-config.js"></script>\n    <script src="app-core.min.js?v=${version}"></script>\n` },
        { at: firstBody.at, end: firstBody.end, text: `    <script src="app.min.js?v=${version}"></script>\n` },
        ...removed.map(t => ({ at: t.at, end: t.end, text: '' })),
    ].sort((a, b) => b.at - a.at);
    let out = html;
    edits.forEach(e => { out = out.slice(0, e.at) + e.text + out.slice(e.end); });
    // Dirección del paquete de staff: auth.js la lee de aquí y lo descarga tras el login (staff/fisio)
    if (!out.includes('</head>')) fail('index.html no tiene </head>');
    out = out.replace('</head>', `    <meta name="staff-bundle" content="${STAFF_BUNDLE}?v=${version}">\n</head>`);
    let n = 0;
    out = out.replace(/(<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'])styles\.css(["'][^>]*>)/g, (m, a, b) => { n++; return `${a}styles.min.css?v=${version}${b}`; });
    if (n !== 1) fail('se esperaba exactamente 1 enlace a styles.css y hay ' + n);
    return deferScripts(out);
}

// sw.js: quita de la lista de caché lo que ahora va dentro de los paquetes y añade los nuevos archivos
function rewriteServiceWorker(sw, bundledNames, version) {
    const m = /const urlsToCache = \[([\s\S]*?)\n\];/.exec(sw);
    if (!m) fail('no se encontró «const urlsToCache = [ … ];» en sw.js (¿ha cambiado su formato?)');
    const lines = m[1].split('\n');
    const entry = l => { const e = /^\s*'([^']+)'/.exec(l); return e ? e[1] : null; };
    const drop = new Set([...bundledNames, 'styles.css']);
    const added = ["  'app-core.min.js?v=" + version + "',", "  'app.min.js?v=" + version + "',", "  '" + STAFF_BUNDLE + "?v=" + version + "',", "  'styles.min.css?v=" + version + "',"];
    const out = [];
    let inserted = false;
    lines.forEach(l => {
        const e = entry(l);
        if (e && drop.has(e)) { if (!inserted) { out.push(...added); inserted = true; } return; }
        out.push(l);
    });
    if (!inserted) out.push(...added);
    return sw.replace(m[0], 'const urlsToCache = [' + out.join('\n') + '\n];');
}

// ── 3. Verificación ──────────────────────────────────────────────────────────────────────────
function swEntries(sw) {
    const m = /const urlsToCache = \[([\s\S]*?)\n\];/.exec(sw);
    return m ? [...m[1].matchAll(/^\s*'([^']+)'/gm)].map(x => x[1]) : [];
}

function checkFilesExist(dir, html, sw) {
    const refs = [];
    scriptTags(html).filter(isLocal).forEach(t => refs.push(t.src));
    for (const m of html.matchAll(/<link\b[^>]*rel=["'](?:stylesheet|manifest)["'][^>]*href=["']([^"']+)["']/g)) if (!/^(https?:)?\/\//.test(m[1])) refs.push(m[1]);
    swEntries(sw).forEach(e => refs.push(e));
    const missing = [...new Set(refs)].filter(r => r !== './' && r !== '/' && !fs.existsSync(path.join(dir, r.split('?')[0])));
    if (missing.length) fail('faltan archivos referenciados: ' + missing.join(', '));
}

// Un «DOM permisivo»: cualquier propiedad o llamada devuelve otro objeto permisivo y nunca lanza (solo hace falta para CARGAR los scripts)
function permissive() {
    const f = function () {};
    const p = new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'length' ? 0 : p), apply: () => p, construct: () => p, set: () => true, has: () => true });
    return p;
}

function loadSurface(dir, htmlName, { skipStaff = false } = {}) {
    const html = fs.readFileSync(path.join(dir, htmlName), 'utf8');
    const store = {}, errors = [];
    const win = {
        addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), requestAnimationFrame() {}, devicePixelRatio: 1,
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
        firebase: { initializeApp() {}, apps: [], auth: () => ({ onAuthStateChanged() {}, currentUser: null }), database: () => ({ goOnline() {}, ref: () => permissive() }) },
        Chart: Object.assign(function () { return { destroy() {}, update() {} }; }, { register() {}, defaults: { font: {}, plugins: {} } }),
    };
    win.window = win;
    // Espía: los scripts de staff se cargan DESPUÉS de DOMContentLoaded y load; si registraran un manejador de esos eventos, no se ejecutaría nunca
    const lateListeners = { on: false, list: [] };
    const spy = ev => { if (lateListeners.on && (ev === 'DOMContentLoaded' || ev === 'load')) lateListeners.list.push(ev); };
    win.addEventListener = spy;
    const doc = new Proxy(permissive(), { get: (t, k) => (k === 'addEventListener' ? spy : k === 'readyState' ? (lateListeners.on ? 'complete' : 'loading') : t[k]), apply: () => doc });
    const ctx = vm.createContext({
        window: win, document: doc, navigator: { userAgent: 'build', serviceWorker: undefined, onLine: true }, location: { href: 'https://x/', search: '', hash: '', pathname: '/' },
        localStorage: win.localStorage, firebase: win.firebase, Chart: win.Chart, console: { log() {}, warn() {}, error() {}, info() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame() {},
        Date, Math, JSON, Promise, Set, Map, WeakMap, Object, Array, Number, String, RegExp, Error, parseInt, parseFloat, isNaN, Intl, URL,
        Blob: function () {}, File: function () {}, FileReader: function () {}, Image: function () {}, screen: {}, history: {}, fetch: async () => ({}),
    });
    const names = new Set();
    scriptTags(html).forEach(t => {
        try {
            if (t.src) {
                if (!isLocal(t)) return;
                const code = fs.readFileSync(path.join(dir, t.src.split('?')[0]), 'utf8');
                topLevelNames(code).forEach(n => names.add(n));
                new vm.Script(code, { filename: t.src }).runInContext(ctx);
            } else new vm.Script(t.body, { filename: 'inline' }).runInContext(ctx);
        } catch (e) { errors.push((t.src || 'en línea') + ': ' + String(e.message).split('\n')[0]); }
    });
    const staffMeta = /<meta name="staff-bundle" content="([^"]+)">/.exec(html);
    if (staffMeta && !skipStaff) {
        lateListeners.on = true;
        try {
            const code = fs.readFileSync(path.join(dir, staffMeta[1].split('?')[0]), 'utf8');
            code.split('\n').forEach(l => topLevelNames(l).forEach(n => names.add(n)));
            new vm.Script(code, { filename: staffMeta[1] }).runInContext(ctx);
        } catch (e) { errors.push(staffMeta[1] + ': ' + String(e.message).split('\n')[0]); }
        lateListeners.on = false;
    }
    return { ctx, win, errors, names, lateListeners: lateListeners.list, hasStaffMeta: !!staffMeta };
}

// Las reglas VACÍAS (`.clase { }`, marcadores sin declaraciones) no tienen efecto y el minificador las elimina con razón:
// se quitan antes de comparar, para vigilar solo lo que cambia el aspecto (y por si quedan @media vacíos tras quitarlas)
function withoutEmptyRules(css) {
    let s = css.replace(/\/\*[\s\S]*?\*\//g, ''), prev;
    do { prev = s; s = s.replace(/[^{}]*\{\s*\}/g, ''); } while (s !== prev);
    return s;
}

function cssFingerprint(css) {
    const s = withoutEmptyRules(css);
    const set = re => new Set([...s.matchAll(re)].map(m => m[1]));
    return {
        classes: set(/\.(-?[_a-zA-Z][\w-]*)/g),
        vars: new Set(s.match(/--[\w-]+/g) || []),
        keyframes: set(/@keyframes\s+([\w-]+)/g),
        media: new Set([...s.matchAll(/@media\s*([^{]+)\{/g)].map(m => m[1].replace(/\s+/g, '').toLowerCase())),
        fontFaces: (s.match(/@font-face/g) || []).length,
    };
}
const diffSets = (a, b) => [[...a].filter(x => !b.has(x)), [...b].filter(x => !a.has(x))];

function verifyEquivalence(dir) {
    const A = loadSurface(dir, 'index-src.html'), B = loadSurface(dir, 'index.html');
    if (B.errors.length > A.errors.length || B.errors.join('|') !== A.errors.join('|')) {
        fail('la versión compilada falla al cargar distinto que la original. Original: [' + A.errors.join('; ') + '] · Compilada: [' + B.errors.join('; ') + ']');
    }
    if (!B.hasStaffMeta) fail('index.html compilado sin <meta name="staff-bundle">: auth.js no sabría qué descargar tras el login');
    if (B.lateListeners.length) fail('el paquete de staff registra manejadores de ' + [...new Set(B.lateListeners)].join(' y ') + ' que nunca se ejecutarían (se carga después). Usa AppReady.dom / AppReady.load');
    const boot = loadSurface(dir, 'index.html', { skipStaff: true });
    if (boot.errors.length) fail('el paquete de arranque (login + jugadora) no carga SOLO, sin el de staff: ' + boot.errors.join('; '));
    const run = (x, c) => new vm.Script(c).runInContext(x.ctx);
    if (!A.names.size) fail('no se detectaron nombres globales que comparar');
    const typeDiff = [...A.names].filter(n => run(A, `typeof ${n}`) !== run(B, `typeof ${n}`));
    if (typeDiff.length) fail('nombres globales distintos tras compilar: ' + typeDiff.slice(0, 8).join(', '));
    for (const expr of ['Object.getOwnPropertyNames(RPETracker.prototype).sort().join(",")', 'Object.getOwnPropertyNames(RPETracker).sort().join(",")']) {
        const a = run(A, expr), b = run(B, expr);
        if (a !== b) {
            const sa = new Set(a.split(',')), sb = new Set(b.split(','));
            fail('RPETracker cambia al compilar. Faltan: [' + [...sa].filter(x => !sb.has(x)).slice(0, 6) + '] · Sobran: [' + [...sb].filter(x => !sa.has(x)).slice(0, 6) + ']');
        }
    }
    const [wa, wb] = diffSets(new Set(Object.keys(A.win)), new Set(Object.keys(B.win)));
    if (wa.length || wb.length) fail('window cambia al compilar. Faltan: [' + wa.slice(0, 6) + '] · Sobran: [' + wb.slice(0, 6) + ']');
    const methods = run(A, 'Object.getOwnPropertyNames(RPETracker.prototype).length');
    return { names: A.names.size, methods };
}

function verifyCss(dir) {
    const a = cssFingerprint(fs.readFileSync(path.join(dir, 'styles.css'), 'utf8'));
    const b = cssFingerprint(fs.readFileSync(path.join(dir, 'styles.min.css'), 'utf8'));
    for (const k of ['classes', 'vars', 'keyframes', 'media']) {
        const [falta, sobra] = diffSets(a[k], b[k]);
        if (falta.length || sobra.length) fail('el CSS compilado cambia en «' + k + '». Faltan: [' + falta.slice(0, 5) + '] · Sobran: [' + sobra.slice(0, 5) + ']');
    }
    if (a.fontFaces !== b.fontFaces) fail('el CSS compilado cambia el nº de @font-face (' + a.fontFaces + ' → ' + b.fontFaces + ')');
    return { classes: a.classes.size, vars: a.vars.size };
}

// ── 4. Orquestación ──────────────────────────────────────────────────────────────────────────
function copyProject(root, outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    for (const name of fs.readdirSync(root)) {
        if (NOT_COPIED.has(name)) continue;
        fs.cpSync(path.join(root, name), path.join(outDir, name), { recursive: true });
    }
}

function readVersion(sw) {
    const m = /const CACHE_VERSION = '([^']*)'/.exec(sw);
    return (m ? m[1] : 'dev').replace(/[^\w.-]/g, '');
}

function build({ root, outDir, inPlace = false, version, log = console.log }) {
    const esbuild = loadEsbuild();
    if (!esbuild) fail('falta esbuild. Instálalo con: npm ci --prefix scripts/build');
    const dir = inPlace ? root : outDir;
    if (!inPlace) copyProject(root, dir);
    const htmlPath = path.join(dir, 'index.html'), swPath = path.join(dir, 'sw.js');
    const html = fs.readFileSync(htmlPath, 'utf8');
    if (html.includes(BUILT_MARK)) fail('index.html ya está compilado (no se compila dos veces la misma carpeta)');
    const sw = fs.readFileSync(swPath, 'utf8');
    const v = (version || readVersion(sw)).replace(/[^\w.-]/g, '') || 'dev';

    const plan = planBundles(html, dir);
    const core = bundle(esbuild, dir, plan.headGroup, 'app-core.min.js');
    const app = bundle(esbuild, dir, plan.bootGroup, 'app.min.js');
    const staff = bundle(esbuild, dir, plan.staffGroup, STAFF_BUNDLE);
    const cssSrc = fs.readFileSync(path.join(dir, 'styles.css'), 'utf8');
    const css = minifyCss(esbuild, cssSrc);

    fs.writeFileSync(path.join(dir, 'index-src.html'), html);                  // copia SIN compilar (salida de emergencia)
    fs.writeFileSync(path.join(dir, 'app-core.min.js'), core);
    fs.writeFileSync(path.join(dir, 'app.min.js'), app);
    fs.writeFileSync(path.join(dir, STAFF_BUNDLE), staff);
    fs.writeFileSync(path.join(dir, 'styles.min.css'), css);
    fs.writeFileSync(htmlPath, rewriteHtml(html, plan, v));
    const bundled = [...plan.headGroup, ...plan.bodyGroup].map(t => t.src);
    fs.writeFileSync(swPath, rewriteServiceWorker(sw, bundled, v));

    // Verificación: si algo no cuadra, se lanza un error y NO se da por buena la compilación
    checkFilesExist(dir, fs.readFileSync(htmlPath, 'utf8'), fs.readFileSync(swPath, 'utf8'));
    const eq = verifyEquivalence(dir);
    const cs = verifyCss(dir);
    const srcJs = bundled.reduce((s, f) => s + gz(fs.readFileSync(path.join(dir, f))), 0);
    const newJs = gz(Buffer.from(core)) + gz(Buffer.from(app)) + gz(Buffer.from(staff));
    const bootJs = gz(Buffer.from(core)) + gz(Buffer.from(app));
    if (newJs >= srcJs) fail('el JS compilado no es más pequeño que el original (' + kb(newJs) + ' ≥ ' + kb(srcJs) + ')');
    const srcCss = gz(Buffer.from(cssSrc)), newCss = gz(Buffer.from(css));
    if (newCss >= srcCss) fail('el CSS compilado no es más pequeño que el original');

    const stats = {
        version: v, files: bundled.length, dir,
        jsBefore: srcJs, jsAfter: newJs, bootJs, staffJs: gz(Buffer.from(staff)), cssBefore: srcCss, cssAfter: newCss,
        names: eq.names, methods: eq.methods, classes: cs.classes,
    };
    log(`Compilación correcta (versión ${v}) en ${dir}`);
    log(`  JS : ${bundled.length} archivos → 3 paquetes · ${kb(srcJs)} → ${kb(newJs)} comprimido (${Math.round((1 - newJs / srcJs) * 100)} % menos)`);
    log(`  CSS: ${kb(srcCss)} → ${kb(newCss)} comprimido (${Math.round((1 - newCss / srcCss) * 100)} % menos)`);
    log(`  Arranque (login + jugadora): ${kb(bootJs)} comprimido · Staff (tras el login): ${kb(stats.staffJs)}`);
    log(`  Verificado: ${eq.names} nombres globales y ${eq.methods} métodos iguales · ${cs.classes} clases y ${cs.vars} variables CSS iguales`);
    return stats;
}

module.exports = { build, STAFF_BUNDLE, BOOT_BODY, loadSurface, planBundles, rewriteHtml, deferScripts, rewriteServiceWorker, stripFileDirective, copyProject, swEntries, cssFingerprint, withoutEmptyRules, verifyEquivalence, verifyCss, checkFilesExist, loadEsbuild, BuildError };

if (require.main === module) {
    const args = process.argv.slice(2);
    const val = f => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
    const root = path.resolve(__dirname, '..');
    const inPlace = args.includes('--in-place');
    try {
        build({ root, outDir: path.resolve(val('--out') || path.join(root, 'dist')), inPlace, version: val('--version') });
    } catch (e) {
        if (e instanceof BuildError) { console.error('\n❌ ERROR DE COMPILACIÓN: ' + e.message + '\n   La compilación se ha detenido: la CI NO publicará esta versión (la web publicada sigue como estaba).'); process.exit(1); }
        throw e;
    }
}
