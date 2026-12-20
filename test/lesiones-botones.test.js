// test/lesiones-botones.test.js
// Fase 6b (Salud → Lesiones y anamnesis): botones migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/lesiones-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const IM = read('injury-management.js');
const IM2 = read('injury-management-2.js');
const AN = read('anamnesis.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const iconos = src => [...src.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]);

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nLesiones');

test('modales Registrar y Editar lesión: Cancelar contorneado, Guardar naranja con device-floppy', () => {
    assert.strictEqual((IM.match(/type="button" onclick="this\.closest\('\.modal'\)\.remove\(\)" class="btn-ui">Cancelar/g) || []).length, 2);
    assert.ok(/<button type="submit" class="btn-ui btn-ui--primary">\$\{Icon\.html\('device-floppy'\)\}Guardar lesión<\/button>/.test(IM));
    assert.ok(/<button type="submit" class="btn-ui btn-ui--primary">\$\{Icon\.html\('device-floppy'\)\}Guardar cambios<\/button>/.test(IM));
});
test('hub: «Registrar» naranja con plus', () => {
    assert.ok(/openAddInjuryModal\(\)" class="btn-ui btn-ui--primary">\$\{Icon\.html\('plus'\)\}Registrar<\/button>/.test(IM));
});
test('tarjeta activa: Actualizar fase (naranja), Programa, Notas y Alta (verde) con icono, conservando su reparto flex', () => {
    assert.ok(/updateRTPPhase\('\$\{injury\.id\}'\)" class="btn-ui btn-ui--primary" style="flex:1">\$\{Icon\.html\('refresh'\)\}Actualizar fase/.test(IM));
    assert.ok(/showRTPProgram\('\$\{injury\.id\}'\)" class="btn-ui" style="flex:1">\$\{Icon\.html\('clipboard-list'\)\}Programa/.test(IM));
    assert.ok(/class="btn-ui" style="flex:0 0 auto">\$\{Icon\.html\('notebook'\)\}Notas<\/button>/.test(IM));
    assert.ok(/markAsRecovered\('\$\{injury\.id\}'\)" class="btn-ui" style="color:#4caf50;border-color:#4caf50">\$\{Icon\.html\('check'\)\}Alta/.test(IM));
});
test('«Notas clínicas» de la tarjeta de lesión inactiva: .btn-ui--sm con notebook', () => {
    assert.ok(/class="btn-ui btn-ui--sm" style="flex:1">\$\{Icon\.html\('notebook'\)\}Notas clínicas/.test(IM));
});
test('actualizar fase: Guardar naranja conserva el id saveRTPBtn', () => {
    assert.ok(/id="saveRTPBtn"[\s\S]*?class="btn-ui btn-ui--primary">\$\{Icon\.html\('device-floppy'\)\}Guardar actualización<\/button>/.test(IM2));
});

console.log('\nNotas clínicas');

test('botones pequeños de la lista conservan su clase y cambian el emoji por Tabler (con aria-label)', () => {
    assert.ok(/class="cn-note-del"[^>]*title="Eliminar" aria-label="Eliminar">\$\{Icon\.html\('trash'\)\}<\/button>/.test(IM2));
    assert.ok(/class="cn-note-edit-btn"[^>]*aria-label="Editar">\$\{Icon\.html\('pencil'\)\}<\/button>/.test(IM2));
});
test('formulario: «Guardar nota» naranja a ancho completo; edición inline: Guardar naranja y Cancelar, ambos compactos', () => {
    assert.ok(/btn-ui btn-ui--primary" onclick="window\.rpeTracker\?\._saveClinicalNoteFromForm\(\)" style="width:100%">\$\{Icon\.html\('device-floppy'\)\}Guardar nota/.test(IM2));
    assert.ok(/btn-ui btn-ui--sm btn-ui--primary" style="flex:1" onclick="window\.rpeTracker\?\._saveEditedNote\('\$\{noteId\}',this\)"/.test(IM2));
    assert.ok(/btn-ui btn-ui--sm" style="flex:1" onclick="window\.rpeTracker\?\._cancelEditNote\('\$\{noteId\}'\)">Cancelar<\/button>/.test(IM2));
});
test('_saveEditedNote sigue encontrando su textarea: los botones siguen dentro de un <div> justo tras el textarea', () => {
    const i = IM2.indexOf('_saveEditedNote(\'${noteId}\',this)');
    const antes = IM2.slice(Math.max(0, i - 900), i);
    assert.ok(/<textarea[\s\S]*<\/textarea>\s*<div[^>]*>\s*<button[^>]*$/.test(antes), 'estructura textarea → div → botones alterada');
});

console.log('\nAnamnesis');

test('modal: Cerrar contorneado, Guardar anamnesis y Guardar marca naranjas; se conservan los ids', () => {
    assert.ok(/id="anamnesisModalCancel" class="btn-ui">Cerrar/.test(AN));
    assert.ok(/id="anamnesisModalSave" class="btn-ui btn-ui--primary">\$\{Icon\.html\('device-floppy'\)\}Guardar anamnesis/.test(AN));
    assert.ok(/id="bmf-save" class="btn-ui btn-ui--primary" style="width:100%;margin-top:0\.5rem">\$\{Icon\.html\('device-floppy'\)\}Guardar marca/.test(AN));
    assert.ok(!/class="btn btn-/.test(AN), 'ya no queda la clase muerta .btn');
});
test('_showSavedFeedback (código real): muestra icono + «Guardado» en verde y luego restaura el botón entero', () => {
    const ini = AN.indexOf('_showSavedFeedback() {');
    const fin = AN.indexOf('\n  },', ini) + 5;
    const btn = { innerHTML: '<svg>orig</svg>Guardar anamnesis', style: { background: '', borderColor: '' } };
    let diferido;
    const ctx = vm.createContext({
        document: { getElementById: id => (id === 'anamnesisModalSave' ? btn : null) },
        setTimeout: fn => { diferido = fn; }
    });
    vm.runInContext(require('./icon-helper')(), ctx);
    const obj = vm.runInContext('({' + AN.slice(ini, fin).replace(/\},\s*$/, '}') + '})', ctx);
    obj._showSavedFeedback();
    assert.ok(btn.innerHTML.includes('#ti-check') && btn.innerHTML.endsWith('Guardado'));
    assert.deepStrictEqual([btn.style.background, btn.style.borderColor], ['#4caf50', '#4caf50']);
    diferido();
    assert.strictEqual(btn.innerHTML, '<svg>orig</svg>Guardar anamnesis');
    assert.deepStrictEqual([btn.style.background, btn.style.borderColor], ['', '']);
});

console.log('\nLimpieza');

test('sin clases antiguas; en anamnesis.js solo quedan los 2 ✕ de quitar/cerrar del selector de músculos (fase 10c)', () => {
    [['injury-management.js', IM, 0], ['injury-management-2.js', IM2, 0], ['anamnesis.js', AN, 2]].forEach(([f, src, ex]) => {
        const r = analizar({ [f]: src }).totales;
        assert.strictEqual(r.primary + r.secondary + r.danger, 0, f);
        assert.strictEqual(r.lineasEmoji, ex, f);
    });
});
test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set([...iconos(IM), ...iconos(IM2), ...iconos(AN)]);
    ['notebook', 'clipboard-list', 'check', 'refresh', 'pencil', 'trash', 'plus', 'device-floppy'].forEach(n => assert.ok(usados.has(n), 'no se usa ' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
