// test/calendario-botones.test.js
// Fase 7a: calendario (navegación de mes, bloques de temporada) y cabecera de Planificación semanal migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/calendario-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CAL = read('calendar.js');
const WP = read('weekplan-medical.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const boton = (src, clave) => {
    const m = src.match(new RegExp('<button[^>]*' + clave + '[^>]*>[\\s\\S]*?</button>'));
    assert.ok(m, 'no encuentro el botón con ' + clave);
    return m[0];
};

console.log('\nCalendario');

test('mes anterior y siguiente: .btn-ui--icon con chevrones y aria-label', () => {
    const a = boton(CAL, 'previousMonth\\(\\)'), s = boton(CAL, 'nextMonth\\(\\)');
    assert.ok(/class="btn-ui btn-ui--icon"/.test(a) && a.includes("Icon.html('chevron-left')") && /aria-label="Mes anterior"/.test(a));
    assert.ok(/class="btn-ui btn-ui--icon"/.test(s) && s.includes("Icon.html('chevron-right')") && /aria-label="Mes siguiente"/.test(s));
});
test('bloques de temporada: editar y eliminar conservan .btn-icon-sm con Tabler y aria-label', () => {
    const e = boton(CAL, 'openSeasonBlockModal\\(\'\\$\\{b\\.id\\}\'\\)'), d = boton(CAL, 'deleteSeasonBlock');
    assert.ok(/class="btn-icon-sm"/.test(e) && e.includes("Icon.html('pencil')") && /aria-label="Editar bloque"/.test(e));
    assert.ok(/class="btn-icon-sm"/.test(d) && d.includes("Icon.html('trash')") && /aria-label="Eliminar bloque"/.test(d));
});
test('«Nuevo bloque»: icono naranja compacto con plus', () => {
    const b = boton(CAL, 'title="Nuevo bloque"');
    assert.ok(/class="btn-ui btn-ui--icon btn-ui--sm btn-ui--primary"/.test(b) && b.includes("Icon.html('plus')"));
});
test('modal del bloque: Cancelar contorneado y Guardar naranja con id sbSaveBtn y device-floppy', () => {
    assert.ok(/<button type="button" class="btn-ui" onclick="document\.getElementById\('\$\{MODAL_ID\}'\)\?\.remove\(\)">Cancelar<\/button>/.test(CAL));
    const g = boton(CAL, 'id="sbSaveBtn"');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(g) && g.includes("Icon.html('device-floppy')"));
    assert.ok(CAL.includes("modal.querySelector('#sbSaveBtn').addEventListener('click'"), 'el listener sigue ligado al id');
});
test('calendar.js: sin clases antiguas ni símbolos de texto en botones', () => {
    const r = analizar({ CAL }).totales;
    assert.strictEqual(r.primary + r.secondary + r.danger + r.lineasEmoji, 0);
});

console.log('\nPlanificación semanal (cabecera)');

test('semana anterior/siguiente: icono con chevrones, aria-label y ids intactos', () => {
    const p = boton(WP, 'id="wpPrev"'), n = boton(WP, 'id="wpNext"');
    assert.ok(/class="btn-ui btn-ui--icon btn-ui--sm"/.test(p) && p.includes("Icon.html('chevron-left')") && /aria-label="Semana anterior"/.test(p));
    assert.ok(/class="btn-ui btn-ui--icon btn-ui--sm"/.test(n) && n.includes("Icon.html('chevron-right')") && /aria-label="Semana siguiente"/.test(n));
});
test('«Hoy» compacto y «Guardar» naranja solo icono (device-floppy) con aria-label', () => {
    assert.ok(/<button type="button" class="btn-ui btn-ui--sm" id="wpToday">Hoy<\/button>/.test(WP));
    const g = boton(WP, 'id="wpSave"');
    assert.ok(/class="btn-ui btn-ui--icon btn-ui--sm btn-ui--primary"/.test(g) && g.includes("Icon.html('device-floppy')") && /aria-label="Guardar"/.test(g));
});
test('los listeners de la cabecera siguen ligados a los mismos ids', () => {
    ['wpPrev', 'wpToday', 'wpNext', 'wpSave'].forEach(id =>
        assert.ok(WP.includes(`document.getElementById('${id}')?.addEventListener('click'`), id));
});

console.log('\nSprite');

test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set([...CAL.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g), ...WP.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
    ['chevron-left', 'chevron-right', 'pencil', 'trash', 'plus', 'device-floppy'].forEach(n => assert.ok(usados.has(n), 'no se usa ' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
