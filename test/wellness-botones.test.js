// test/wellness-botones.test.js
// Fase 6a (Salud → Wellness): botones de la vista, el historial y los dos modales migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/wellness-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const W = read('wellness.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const boton = fragmento => {
    const m = W.match(new RegExp('<button[^>]*' + fragmento + '[\\s\\S]*?</button>'));
    assert.ok(m, 'no encuentro el botón con ' + fragmento);
    return m[0];
};

console.log('\nWellness: botones');

test('cabecera: «Wellness rápido» contorneado con bolt y «Registrar bienestar» naranja con plus', () => {
    const rapido = boton('openWellnessQuick\\(\\)');
    assert.ok(/class="btn-ui"/.test(rapido) && rapido.includes("Icon.html('bolt')") && rapido.includes('Wellness rápido'));
    const reg = boton('openWellnessForm\\(\\)');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(reg) && reg.includes("Icon.html('plus')") && reg.includes('Registrar bienestar'));
});
test('«Limpiar todo» es el único destructivo: rojo relleno, compacto, con icono trash y aviso en title', () => {
    const b = boton('_clearWellness\\(\\)');
    assert.ok(/class="btn-ui btn-ui--sm btn-ui--danger"/.test(b) && b.includes("Icon.html('trash')"));
    assert.ok(/title="Elimina TODOS los registros/.test(b));
});
test('historial: quitar fechas (icono + aria-label), ver todo y mostrar más son .btn-ui', () => {
    const q = boton('_wHistClearDates\\(\\)');
    assert.ok(/btn-ui btn-ui--icon/.test(q) && /aria-label="Quitar fechas"/.test(q) && q.includes("Icon.html('refresh')"));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\?\._wHistPreset\('all'\)"/.test(W));
    assert.ok(/class="btn-ui wh-more"/.test(W));
});
test('fila del historial: conserva .btn-icon-sm con icono trash y aria-label (no se agranda la tabla)', () => {
    const b = boton('_deleteWellness\\(');
    assert.ok(/class="btn-icon-sm"/.test(b) && /aria-label="Eliminar registro"/.test(b) && b.includes("Icon.html('trash')"));
});
test('modal de registro y modal rápido: Cancelar contorneado y Guardar naranja con device-floppy', () => {
    const c1 = boton('closeWellnessModal\\(\\)">Cancelar');
    assert.ok(/class="btn-ui" style="flex:1"/.test(c1));
    const g1 = boton('saveWellnessEntry\\(\\)');
    assert.ok(/class="btn-ui btn-ui--primary" style="flex:1"/.test(g1) && g1.includes("Icon.html('device-floppy')"));
    assert.ok(/class="btn-ui" onclick="document\.getElementById\('wellnessQuickOverlay'\)\?\.remove\(\)">Cancelar/.test(W));
    const g2 = boton('saveWellnessQuick\\(\\)');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(g2) && g2.includes("Icon.html('device-floppy')") && g2.includes('Guardar todo el equipo'));
});

console.log('\nLimpieza');

test('sin clases antiguas, sin emojis ni ✕ en botones (los dos cierres ya usan el icono x, fase 10b)', () => {
    const r = analizar({ W }).totales;
    assert.strictEqual(r.primary + r.secondary + r.danger, 0);
    assert.strictEqual(r.lineasEmoji, 0);
    assert.ok(!W.includes('✕'));
    assert.ok(/class="close-btn"[^>]*closeWellnessModal[^>]*>\$\{Icon\.html\('x'\)\}/.test(W) && /class="wb-close"[^>]*>\$\{Icon\.html\('x'\)\}/.test(W));
});
test('.btn-danger-sm ya no existe y .wh-more no fuerza display:block', () => {
    assert.ok(!W.includes('btn-danger-sm'));
    assert.ok(W.includes('.wh-more{margin:.75rem auto 0}') && !/\.wh-more\{display/.test(W));
});
test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set([...W.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
    ['bolt', 'plus', 'trash', 'refresh', 'device-floppy'].forEach(n => assert.ok(usados.has(n), 'no se usa ' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
