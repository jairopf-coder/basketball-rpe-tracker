// test/modales-botones.test.js
// Fase 4b-2: modales de Inicio migrados a .btn-ui (principal naranja, Cancelar contorneado, destructivo rojo).
// Ejecutar con:  node test/modales-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}|[←→]/u;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const boton = (src, id) => {
    const m = src.match(new RegExp(`<button[^>]*id="${id}"[^>]*>[\\s\\S]*?</button>`));
    assert.ok(m, 'no existe #' + id);
    return m[0];
};
const iconos = b => [...b.matchAll(/<use href="#ti-([a-z0-9-]+)"/g)].map(m => m[1]);

console.log('\nModales de index.html');

const CANCELAR = ['cancelBtn', 'closeDetailBtn', 'cancelEditSessionBtn', 'cancelPlayerBtn', 'cancelEditPlayerBtn'];
CANCELAR.forEach(id => test(`#${id}: .btn-ui contorneado (ni relleno ni antiguo)`, () => {
    const b = boton(html, id);
    assert.ok(/class="btn-ui"/.test(b), b);
}));

test('acción principal en naranja: Siguiente y Guardar sesión', () => {
    ['nextStepBtn', 'saveSessionBtn'].forEach(id => assert.ok(/class="btn-ui btn-ui--primary"/.test(boton(html, id)), id));
});
test('Eliminar sesión es el único destructivo: rojo relleno con icono trash', () => {
    const b = boton(html, 'deleteSessionBtn');
    assert.ok(/class="btn-ui btn-ui--danger"/.test(b));
    assert.deepStrictEqual(iconos(b), ['trash']);
});
test('Editar sesión: solo icono, naranja y con aria-label', () => {
    const b = boton(html, 'editSessionBtn');
    assert.ok(/btn-ui--icon btn-ui--primary/.test(b) && /aria-label="Editar"/.test(b));
});
test('los 3 submit de formularios son principales (naranja) con icono', () => {
    const subs = html.match(/<button type="submit" class="btn-ui btn-ui--primary">[\s\S]*?<\/button>/g) || [];
    assert.strictEqual(subs.length, 3, 'editar sesión, añadir jugadora, editar jugadora');
    subs.forEach(b => assert.deepStrictEqual(iconos(b), ['device-floppy']));
});
test('ningún modal de Inicio conserva clases antiguas ni emojis en sus botones', () => {
    ['cancelBtn', 'nextStepBtn', 'saveSessionBtn', 'editSessionBtn', 'deleteSessionBtn', 'closeDetailBtn',
        'cancelEditSessionBtn', 'cancelPlayerBtn', 'cancelEditPlayerBtn'].forEach(id => {
        const b = boton(html, id);
        assert.ok(!/btn-(primary|secondary|danger)/.test(b) && !EMOJI.test(b), id);
    });
});
test('todos los iconos usados en esos botones existen en el sprite', () => {
    ['nextStepBtn', 'saveSessionBtn', 'editSessionBtn', 'deleteSessionBtn'].forEach(id =>
        iconos(boton(html, id)).forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n)));
    assert.ok(symbols.has('arrow-left'));
});

console.log('\nBotón «Guardar sesión» (estado ocupado)');

const SES = read('app-sessions.js');
function entorno(conBoton) {
    const label = { textContent: 'Guardar sesión' };
    const btn = { disabled: false, querySelector: sel => (sel === '.btn-label' ? label : null) };
    const ctx = vm.createContext({
        RPETracker: function () {},
        document: { getElementById: id => (conBoton && id === 'saveSessionBtn' ? btn : null) }
    });
    const ini = SES.indexOf('RPETracker.prototype._setSaveSessionBusy');
    const fin = SES.indexOf('RPETracker.prototype.saveTeamSession');
    vm.runInContext(SES.slice(ini, fin), ctx);
    return { t: new ctx.RPETracker(), btn, label };
}
test('ocupado: deshabilitado y «Guardando…»; al terminar vuelve a «Guardar sesión»', () => {
    const { t, btn, label } = entorno(true);
    t._setSaveSessionBusy(true);
    assert.deepStrictEqual([btn.disabled, label.textContent], [true, 'Guardando…']);
    t._setSaveSessionBusy(false);
    assert.deepStrictEqual([btn.disabled, label.textContent], [false, 'Guardar sesión']);
});
test('sin el botón en el DOM no lanza error', () => {
    assert.doesNotThrow(() => entorno(false).t._setSaveSessionBusy(true));
});
test('saveTeamSession ya no busca «#newSessionModal .btn-primary» (era el botón Siguiente)', () => {
    assert.ok(!SES.includes("#newSessionModal .btn-primary"));
    assert.strictEqual((SES.match(/this\._setSaveSessionBusy\(/g) || []).length, 3, 'inicio, RPE sin rellenar y finally');
});

console.log('\nModal Exportar CSV');

function modalCsv() {
    const APP = read('app.js');
    const ini = APP.indexOf('    exportData() {');
    const fin = APP.indexOf('    _doExportCSV() {');
    let out = '';
    const ctx = vm.createContext({
        toLocalISODate: d => d.toISOString().slice(0, 10),
        document: {
            getElementById: () => null,
            createElement: () => ({ set innerHTML(v) { out = v; }, querySelectorAll: () => [], addEventListener() {} }),
            body: { appendChild() {} }
        }
    });
    vm.runInContext(require('./icon-helper')(), ctx);
    const obj = vm.runInContext('({' + APP.slice(ini, fin) + '})', ctx);
    obj.exportData();
    return out;
}
const csv = modalCsv();
test('presets .btn-ui--sm, Cancelar contorneado y Descargar CSV naranja con texto', () => {
    assert.strictEqual((csv.match(/class="btn-ui btn-ui--sm csv-preset"/g) || []).length, 4);
    assert.ok(/<button type="button" class="btn-ui" onclick="document\.getElementById\('csvExportModal'\)\.remove\(\)">Cancelar/.test(csv));
    assert.ok(/class="btn-ui btn-ui--primary"[^>]*>(<svg[^>]*><use href="#ti-download"\/><\/svg>)Descargar CSV<\/button>/.test(csv));
    assert.ok(symbols.has('download'));
});
test('el modal CSV no usa clases antiguas en botones', () => {
    assert.ok(!/btn-(primary|secondary|danger)/.test(csv));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
