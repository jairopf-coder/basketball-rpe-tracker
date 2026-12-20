// test/inicio-botones.test.js
// Fase 4b-1: botones de Inicio migrados a Tabler + .btn-ui (sin emojis ni clases antiguas) y variantes nuevas de .btn-ui.
// Ejecutar con:  node test/inicio-botones.test.js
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
const ARCHIVOS = ['dashboard-renderer.js', 'dashboard-alerts.js', 'team-status.js'];

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nInicio: botones');

test('los archivos de Inicio no usan btn-primary/secondary/danger', () => {
    ARCHIVOS.forEach(f => {
        const r = analizar({ [f]: read(f) }).porArchivo[0];
        assert.ok(r, f + ' no tiene ningún botón nuevo');
        assert.deepStrictEqual([r.primary, r.secondary, r.danger], [0, 0, 0], f);
    });
});
test('dashboard-renderer.js y dashboard-alerts.js: ninguna línea de botón con emoji o flecha de texto', () => {
    ['dashboard-renderer.js', 'dashboard-alerts.js'].forEach(f =>
        assert.strictEqual(analizar({ [f]: read(f) }).totales.lineasEmoji, 0, f));
});
test('team-status.js: solo quedan los 2 botones del informe imprimible (ventana propia, sin sprite)', () => {
    assert.strictEqual(analizar({ f: read('team-status.js') }).totales.lineasExcepcion, 2);
});
test('cada Icon.html(...) de Inicio existe en el sprite', () => {
    const usados = new Set();
    ARCHIVOS.forEach(f => [...read(f).matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].forEach(m => usados.add(m[1])));
    assert.ok(usados.size >= 10, 'esperaba ≥10 iconos distintos, hay ' + usados.size);
    usados.forEach(n => assert.ok(symbols.has(n), 'falta en el sprite: ti-' + n));
});
test('los botones de solo icono llevan aria-label', () => {
    const src = read('dashboard-renderer.js');
    const iconos = src.match(/<button[^>]*btn-ui--icon[^>]*>/g) || [];
    assert.ok(iconos.length >= 4);
    iconos.forEach(b => assert.ok(/aria-label="[^"]+"/.test(b), b));
});
test('el flujo de alertas no deja flechas → dentro de botones', () => {
    assert.ok(!/→<\/button>|→\s*<\/button>/.test(read('dashboard-alerts.js')));
});

console.log('\nCSS');

test('clases retiradas: ya no aparecen en HTML, JS ni CSS', () => {
    const todo = [html, css, ...fs.readdirSync(ROOT).filter(f => /\.js$/.test(f) && f !== 'xlsx.mini.min.js').map(read)].join('\n');
    ['dqa-btn', 'dqa-icon', 'dqa-label', 'db-rw-btn', 'db-matchday-toggle', 'db-cal-nav-btn', 'db-sort-btn--icon']
        .forEach(c => assert.ok(!todo.includes(c), 'queda ' + c));
});
test('variantes de .btn-ui: --sm (32 px), --primary (naranja) y --danger (rojo), con su :hover', () => {
    assert.ok(/\.btn-ui--sm \{[^}]*min-height:\s*32px/.test(css));
    assert.ok(/\.btn-ui--sm\.btn-ui--icon \{[^}]*width:\s*32px/.test(css));
    assert.ok(/\.btn-ui--primary \{[^}]*background:\s*var\(--primary\)[^}]*color:\s*#fff/.test(css));
    assert.ok(/\.btn-ui--danger \{[^}]*background:\s*var\(--danger\)[^}]*color:\s*#fff/.test(css));
    assert.ok(/\.btn-ui--primary:hover \{[^}]*background:\s*var\(--primary\)/.test(css), 'el :hover no debe volver al fondo claro');
    assert.ok(/\.btn-ui--danger:hover \{[^}]*background:\s*var\(--danger\)/.test(css));
});
test('las variantes van después de .btn-ui:hover (mandan por orden)', () => {
    assert.ok(css.indexOf('.btn-ui--primary:hover') > css.indexOf('.btn-ui:hover {'));
});
test('llaves del CSS balanceadas', () => {
    assert.strictEqual(css.split('{').length, css.split('}').length);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
