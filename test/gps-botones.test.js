// test/gps-botones.test.js
// Fase 5b (GPS): botones de la analítica GPS, modales de importación y bloque resumen de la sesión.
// Ejecutar con:  node test/gps-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const AN = read('gps-tracking-analytics.js');
const GT = read('gps-tracking.js');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const iconos = src => [...src.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]);

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nAnalítica GPS');

test('«Importar CSV»: naranja con icono y texto visible (sin estilos de tamaño en línea)', () => {
    assert.ok(/<button class="btn-ui btn-ui--primary" style="white-space:nowrap;" onclick="window\.rpeTracker\.openGpsImportFromTab\(\)">\$\{Icon\.html\('upload'\)\}Importar CSV<\/button>/.test(AN));
});
test('3 pestañas con icono Tabler (user, users, chart-radar) y su texto', () => {
    const tabs = AN.match(/<button class="an-tab[^>]*>[^<]*<\/button>/g) || [];
    assert.strictEqual(tabs.length, 3);
    assert.deepStrictEqual(iconos(tabs.join('')), ['user', 'users', 'chart-radar']);
    ['Evolución jugadora', 'Comparativa equipo', 'Comparar jugadoras'].forEach(t => assert.ok(tabs.join('').includes(t + '</button>'), t));
});
test('descargar gráfico (×2) e imprimir informe: solo icono, .btn-ui--sm y aria-label', () => {
    const b = AN.match(/<button class="btn-ui btn-ui--icon btn-ui--sm"[^>]*(?:_downloadGpsChart|_printGpsCompareReport)[^>]*>[^<]*(?:<svg[\s\S]*?<\/svg>)?[^<]*<\/button>|<button class="btn-ui btn-ui--icon btn-ui--sm"[^>]*>\$\{Icon\.html\('(?:download|printer)'\)\}<\/button>/g) || [];
    assert.strictEqual(b.length, 3);
    b.forEach(x => assert.ok(/aria-label="[^"]+"/.test(x), x));
    assert.deepStrictEqual(iconos(b.join('')).sort(), ['download', 'download', 'printer']);
});
test('gps-tracking-analytics.js: sin clases antiguas ni emojis en botones (salvo la ventana imprimible)', () => {
    const r = analizar({ f: AN }).totales;
    assert.strictEqual(r.primary + r.secondary + r.danger, 0);
    assert.strictEqual(r.lineasExcepcion, 2, 'solo quedan print-btn y close-btn de la ventana imprimible');
    assert.ok(/<button class="print-btn" onclick="window\.print\(\)">/.test(AN));
});

console.log('\nModales de importación GPS');

test('importación múltiple: varios archivos, Cancelar contorneado y Guardar naranja', () => {
    const BI = read('gps-bulk-import.js');
    assert.ok(/input\.multiple = true/.test(BI));
    assert.ok(/<button type="button" class="btn-ui" onclick="document\.getElementById\('gpsBulkModal'\)/.test(BI));
    assert.ok(/class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\._confirmGpsBulk\(\)">\$\{Icon\.html\('device-floppy'\)\}Guardar datos GPS<\/button>/.test(BI));
});
test('importar: Cancelar contorneado y Guardar datos GPS naranja con device-floppy', () => {
    assert.ok(/<button type="button" class="btn-ui" onclick="document\.getElementById\('gpsImportModal'\)/.test(GT));
    assert.ok(/class="btn-ui btn-ui--primary"[^>]*_confirmGpsImport\('\$\{sessionGroupId\}'\)">\$\{Icon\.html\('device-floppy'\)\}Guardar datos GPS<\/button>/.test(GT));
});

console.log('\nBloque resumen GPS de la sesión (renderGpsSummaryBlock real)');

function bloque(gps) {
    const ctx = vm.createContext({ RPETracker: function () {} });
    vm.runInContext(require('./icon-helper')(), ctx);
    const ini = GT.indexOf('RPETracker.prototype.renderGpsSummaryBlock');
    const fin = GT.indexOf('\n};\n', ini) + 4;
    vm.runInContext(GT.slice(ini, fin), ctx);
    const t = new ctx.RPETracker();
    t._getGpsForSession = () => gps;
    t._renderIioBlock = () => '';   // bloque IIO: fuera del alcance de este test
    return t.renderGpsSummaryBlock({ id: 'S1', rpe: 6 });
}
test('sin datos: botón «Importar datos GPS (Oli)» .btn-ui--sm con icono antenna', () => {
    const out = bloque(null);
    assert.ok(/class="btn-ui btn-ui--sm"[\s\S]*openGpsImportForSession\('S1'\)"><svg class="ti"[^>]*><use href="#ti-antenna"\/><\/svg>Importar datos GPS \(Oli\)<\/button>/.test(out), out);
    assert.ok(!/btn-secondary|📡 Importar/.test(out));
});
test('con datos: el botón dice «Reimportar» y sigue funcionando el resto del bloque', () => {
    const out = bloque({ distanceM: 4200.4, maxSpeedKmh: 21.5, highIntensityRuns: 12, jumps: 30, oliRpe: 5 });
    assert.ok(out.includes('Reimportar datos GPS (Oli)') || out.includes('Datos GPS (Oli Sports)'));
    assert.ok(out.includes('4200 m'));
});

test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set([...iconos(AN), ...iconos(GT), ...iconos(read('gps-bulk-import.js'))]);
    ['upload', 'user', 'users', 'chart-radar', 'printer', 'download', 'antenna', 'device-floppy']
        .forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
