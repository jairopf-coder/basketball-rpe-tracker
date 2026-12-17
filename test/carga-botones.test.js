// test/carga-botones.test.js
// Fase 5a (Carga): pestañas de analítica, microciclo, detalle de sesión, filtro del Historial y mapa de calor.
// Ejecutar con:  node test/carga-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const iconos = src => [...src.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]);

console.log('\nCarga: pestañas y botones');

test('app-analytics.js: 4 pestañas con icono Tabler y su texto, sin emoji', () => {
    const src = read('app-analytics.js');
    const tabs = src.match(/<button class="an-tab[^>]*>[^<]*<\/button>/g) || [];
    assert.strictEqual(tabs.length, 4);
    assert.deepStrictEqual(iconos(tabs.join('')), ['chart-line', 'clipboard-check', 'chart-bar', 'calendar-stats']);
    ['Ratio A:C', 'RPE Plan vs Real', 'Comparativa', 'Evolución y Temporada'].forEach(t => assert.ok(tabs.join('').includes(t + '</button>'), t));
    assert.strictEqual(analizar({ f: src }).totales.lineasEmoji, 0);
});
test('microciclo.js, app-sessions.js (nav del detalle) y team-load.js: sin clases antiguas ni símbolos de texto en sus botones', () => {
    ['microciclo.js', 'team-load.js'].forEach(f => {
        const r = analizar({ [f]: read(f) });
        assert.strictEqual(r.totales.lineasEmoji, 0, f);
        assert.strictEqual(r.totales.primary + r.totales.secondary + r.totales.danger, 0, f);
    });
    const nav = read('app-sessions.js').match(/id="detail(Prev|Next)Btn"[\s\S]*?<\/button>/g);
    assert.strictEqual(nav.length, 2);
    nav.forEach(b => assert.ok(!/[◀▶]/.test(b) && /<svg|Icon\.html/.test(b)));
});
test('botones de solo icono con aria-label: mapa de calor, nav del detalle, microciclo e Historial', () => {
    const tl = read('team-load.js').match(/<button[^>]*id="tl(Prev|Next)Week"[^>]*>/g);
    assert.strictEqual(tl.length, 2);
    tl.forEach(b => assert.ok(/btn-ui btn-ui--icon btn-ui--sm/.test(b) && /aria-label="Semana (anterior|siguiente)"/.test(b)));
    assert.ok(/<button id="clearFilters" class="btn-ui btn-ui--icon"[^>]*aria-label="Limpiar filtros"/.test(html));
    read('app-sessions.js').match(/<button[^>]*sd-nav-btn[\s\S]*?<\/button>/g).forEach(b => assert.ok(/aria-label="Jugadora (anterior|siguiente)"/.test(b)));
    assert.ok(/btn-ui--icon btn-ui--sm" onclick="window\.rpeTracker\?\.generateTeamWeeklyReport\(\)"[^>]*aria-label="Informe de equipo"/.test(read('microciclo.js')));
});
test('los botones de semana deshabilitados siguen respetando atMin/atMax', () => {
    const src = read('team-load.js');
    assert.ok(/id="tlPrevWeek"[^>]*\$\{atMin \? 'disabled' : ''\}/.test(src));
    assert.ok(/id="tlNextWeek"[^>]*\$\{atMax \? 'disabled' : ''\}/.test(src));
});
test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set(['app-analytics.js', 'microciclo.js', 'app-sessions.js', 'team-load.js'].flatMap(f => iconos(read(f))));
    ['clipboard-check', 'calendar-stats', 'refresh', 'chart-line', 'chart-bar', 'arrow-back-up', 'report-analytics', 'chevron-left', 'chevron-right']
        .forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log('\nCSS');

test('.tl-nav-btn eliminado; .an-tab alinea icono y texto; .sd-nav-btn solo conserva el flex', () => {
    assert.ok(!css.includes('tl-nav-btn'));
    assert.ok(/\.an-tab \{\s*display: inline-flex;\s*align-items: center;\s*gap: 0\.4rem;/.test(css));
    assert.ok(/\.sd-nav-btn \{\s*flex: 0 0 auto;\s*\}/.test(css));
});
test('llaves del CSS balanceadas', () => {
    assert.strictEqual(css.split('{').length, css.split('}').length);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
