// test/gimnasio-botones.test.js
// Fase 8a (Fuerza → Gimnasio): botones migrados a Tabler + .btn-ui y arreglo del botón «Guardar plan».
// Ejecutar con:  node test/gimnasio-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const S = read('strength.js');
const css = read('styles.css');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
// strength.js hasta el comienzo de la parte de Tests de fuerza (8b)
const GYM = S.slice(0, S.indexOf('RPETracker.prototype.renderTestsView'));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nGimnasio: botones');

test('cabecera: Comparativa, Plantillas y Biblioteca contorneados con icono; Nueva Sesión naranja con plus', () => {
    assert.ok(/class="btn-ui"[^>]*_gymSub='team'[^>]*>\$\{Icon\.html\('chart-bar'\)\}Comparativa/.test(GYM));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._openGymTemplates\(\)">\$\{Icon\.html\('clipboard-list'\)\}Plantillas/.test(GYM));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._openExerciseLibrary\(\)">\$\{Icon\.html\('books'\)\}Biblioteca/.test(GYM));
    assert.strictEqual((GYM.match(/btn-ui btn-ui--primary"[^>]*_openNewGymSession\([^)]*\)">\$\{Icon\.html\('plus'\)\}Nueva [sS]esión/g) || []).length, 2);
});
test('«Registrar ejecución» (tarjeta y detalle): naranja con clipboard-check; la de tarjeta sigue siendo .gym-exec-btn compacta', () => {
    assert.ok(/btn-ui btn-ui--sm btn-ui--primary gym-exec-btn/.test(GYM));
    assert.strictEqual((GYM.match(/\$\{Icon\.html\('clipboard-check'\)\}Registrar ejecución/g) || []).length, 2);
    assert.ok(/\.gym-exec-btn \{ white-space: nowrap; \}/.test(css) && !/gym-exec-btn[^}]*!important/.test(css));
});
test('modal de ejecución: anterior/siguiente con chevrones y aria-label, Guardar todo naranja', () => {
    assert.ok(/btn-ui btn-ui--icon" onclick="window\.rpeTracker\._execSaveCurrentAndGo\(\$\{idx-1\}\)"[^>]*aria-label="Sesión anterior">\$\{Icon\.html\('chevron-left'\)\}/.test(GYM));
    assert.ok(/btn-ui btn-ui--icon btn-ui--primary" onclick="window\.rpeTracker\._execSaveCurrentAndGo\(\$\{idx\+1\}\)"[^>]*aria-label="Siguiente sesión">\$\{Icon\.html\('chevron-right'\)\}/.test(GYM));
    assert.ok(/btn-ui btn-ui--primary" onclick="window\.rpeTracker\._execSaveAll\(\)">\$\{Icon\.html\('device-floppy'\)\}Guardar todo/.test(GYM));
});
test('modal del plan: Cancelar y Volver contorneados, Siguiente y Guardar plan naranjas', () => {
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._goToStep1\(\)">\$\{Icon\.html\('arrow-left'\)\}Volver/.test(GYM));
    assert.ok(/_goToStep2\(\)">Siguiente\$\{Icon\.html\('arrow-right'\)\}<\/button>/.test(GYM));
    assert.ok(/id="gymSaveBtn" class="btn-ui btn-ui--primary"[^>]*>\$\{Icon\.html\('device-floppy'\)\}<span class="btn-label">Guardar plan<\/span>/.test(GYM));
});
test('plantillas y biblioteca: Guardar y Añadir naranjas; lib-btn conservan su clase con Tabler y aria-label', () => {
    assert.ok(/_saveCurrentAsTemplate\(\)">\$\{Icon\.html\('device-floppy'\)\}Guardar/.test(GYM));
    assert.ok(/_addExercise\(\)" style="margin-bottom:1px">\$\{Icon\.html\('plus'\)\}Añadir/.test(GYM));
    const lib = GYM.match(/<button type="button" class="lib-btn[^>]*>[\s\S]*?<\/button>/g) || [];
    assert.strictEqual(lib.length, 4);
    lib.forEach(b => assert.ok(/aria-label="[^"]+"/.test(b) && /<\/?|Icon\.html/.test(b) && !/\p{Extended_Pictographic}/u.test(b), b));
});
test('los 3 «Volver» de Gimnasio son .btn-ui--sm con arrow-left (el de Tests se migró en 8b)', () => {
    assert.strictEqual((GYM.match(/class="btn-ui btn-ui--sm"[^>]*>\$\{Icon\.html\('arrow-left'\)\}Volver/g) || []).length, 3);
    assert.ok(!S.includes('str-back-btn') && !css.includes('str-back-btn'), 'str-back-btn retirado (8b)');
});

console.log('\nEstado del botón «Guardar plan»');

function entorno(conBoton) {
    const label = { textContent: 'Guardar plan' };
    const btn = { disabled: false, querySelector: sel => (sel === '.btn-label' ? label : null) };
    const ctx = vm.createContext({ RPETracker: function () {}, document: { getElementById: id => (conBoton && id === 'gymSaveBtn' ? btn : null) } });
    vm.runInContext(require('./icon-helper')(), ctx);
    const ini = S.indexOf('RPETracker.prototype._setGymSaveBusy');
    const fin = S.indexOf('RPETracker.prototype._saveGymSession', ini);
    vm.runInContext(S.slice(ini, fin), ctx);
    return { t: new ctx.RPETracker(), btn, label };
}
test('ocupado: deshabilitado y «Guardando…»; al terminar vuelve a «Guardar plan»', () => {
    const { t, btn, label } = entorno(true);
    t._setGymSaveBusy(true);
    assert.deepStrictEqual([btn.disabled, label.textContent], [true, 'Guardando…']);
    t._setGymSaveBusy(false);
    assert.deepStrictEqual([btn.disabled, label.textContent], [false, 'Guardar plan']);
});
test('sin el botón en el DOM no lanza error, y ya no se busca «#gymSessionModal .btn-primary»', () => {
    assert.doesNotThrow(() => entorno(false).t._setGymSaveBusy(true));
    assert.ok(!S.includes('#gymSessionModal .btn-primary'));
});

console.log('\nExpansor de series');

test('_expandBtnHtml (código real): chevron + texto según el estado', () => {
    const ctx = vm.createContext({ RPETracker: function () {} });
    vm.runInContext(require('./icon-helper')(), ctx);
    vm.runInContext(/RPETracker\.prototype\._expandBtnHtml = function[\s\S]*?\n\};/.exec(S)[0], ctx);
    const t = new ctx.RPETracker();
    assert.ok(t._expandBtnHtml(true).includes('#ti-chevron-up') && t._expandBtnHtml(true).endsWith('Ocultar'));
    assert.ok(t._expandBtnHtml(false).includes('#ti-chevron-down') && t._expandBtnHtml(false).endsWith('Ver series'));
    assert.ok(!/[▲▼]/.test(GYM.match(/gym-expand-btn[^\n]*\n?[^\n]*/g).join('')));
});

console.log('\nSprite y limpieza');

test('todos los iconos del gimnasio existen en el sprite y no quedan clases antiguas', () => {
    new Set([...GYM.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1])).forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
    assert.ok(!/btn-(primary|secondary|danger)/.test(GYM.replace(/btn-ui--primary/g, '')));
    assert.ok(/\.str-header-actions \{ display: flex; flex-wrap: wrap;/.test(css));
    assert.strictEqual(css.split('{').length, css.split('}').length);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
