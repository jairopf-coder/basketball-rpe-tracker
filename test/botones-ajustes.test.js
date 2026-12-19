// test/botones-ajustes.test.js
// Fase 9c: ajustes (auth.js, backup.js, export-fisio.js) migrados a .btn-ui.
// Ejecutar con:  node test/botones-ajustes.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const auth = read('auth.js'), backup = read('backup.js'), fisio = read('export-fisio.js'), html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}/u;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const boton = (src, marca) => {
    // los botones de cierre (✕ / ×) se migran en la fase 10
    const m = (src.match(/<button[^>]*>[\s\S]*?<\/button>/g) || []).find(b => b.includes(marca) && !/btn-close|wb-close|modal-close/.test(b));
    assert.ok(m, 'no encuentro el botón ' + marca);
    return m;
};

// Entorno mínimo para ejecutar los métodos _set…Busy reales sobre un botón simulado
function fakeButton() {
    const label = { textContent: 'ORIGINAL' };
    return { disabled: false, label, querySelector: sel => (sel === '.btn-label' ? label : null) };
}
function sandboxWith(btnId, btn) {
    const sb = { console, document: { getElementById: id => (id === btnId ? btn : null) } };
    sb.window = sb;
    return vm.createContext(sb);
}
function extract(src, re) { const m = re.exec(src); assert.ok(m, 'no encuentro ' + re); return m[0]; }

console.log('\nauth.js');
test('sin .btn-primary / .btn-secondary / .btn-danger', () => {
    assert.ok(!/(?<![\w-])btn-(primary|secondary|danger)\b/.test(auth));
});
test('Crear cuenta y Guardar contraseña: naranja con .btn-label', () => {
    ['id="um-create-btn"', 'id="cp-submit-btn"'].forEach(m => {
        const b = boton(auth, m);
        assert.ok(/class="btn-ui btn-ui--primary"/.test(b) && b.includes('class="btn-label"') && !EMOJI.test(b), m);
    });
});
test('Cancelar / Cerrar contorneados y Guardar del modal de edición naranja', () => {
    assert.ok(/class="btn-ui btn-ui--primary"/.test(boton(auth, "saveEditUser('${uid}')")));
    assert.ok(/class="btn-ui"/.test(boton(auth, "getElementById('um-edit-modal').remove()")));
    assert.ok(/class="btn-ui"/.test(boton(auth, "getElementById('changePwdModal').remove()")));
    assert.ok(/class="btn-ui"/.test(boton(auth, "getElementById('userMgmtModal').remove()")));
});
test('Copiar todas: .btn-ui pequeño con icono clipboard', () => {
    const b = boton(auth, '_copySessionAccounts');
    assert.ok(/class="btn-ui btn-ui--sm"/.test(b) && b.includes("Icon.html('clipboard')") && !EMOJI.test(b));
});
test('botones de la lista de usuarios: icono Tabler + aria-label, sin emoji', () => {
    [['um-edit-btn', 'pencil'], ['um-reset-btn', 'lock'], ['um-delete-btn', 'trash']].forEach(([cls, ico]) => {
        const b = boton(auth, `class="${cls}"`);
        assert.ok(b.includes(`Icon.html('${ico}')`) && /aria-label="[^"]+"/.test(b) && !EMOJI.test(b), cls);
    });
});
test('createUser y _submitPasswordChange ya no usan textContent sobre el botón', () => {
    assert.ok(!/btn\.textContent/.test(extract(auth, /async createUser\(\)[\s\S]*?\n    \},\n/)));
    assert.ok(!/btn\.textContent/.test(extract(auth, /async _submitPasswordChange\(\)[\s\S]*?\n    \},\n/)));
});
test('_setUserCreateBusy: cambia solo la etiqueta y disabled, y restaura el texto', () => {
    const btn = fakeButton(), ctx = sandboxWith('um-create-btn', btn);
    vm.runInContext('globalThis.f = ' + extract(auth, /_setUserCreateBusy\(busy\) \{[\s\S]*?\n    \}/).replace('_setUserCreateBusy(busy)', 'function(busy)'), ctx);
    ctx.f(true);  assert.ok(btn.disabled && btn.label.textContent === 'Creando…');
    ctx.f(false); assert.ok(!btn.disabled && btn.label.textContent === 'Crear cuenta');
});
test('_setPasswordChangeBusy: Guardando… / Guardar', () => {
    const btn = fakeButton(), ctx = sandboxWith('cp-submit-btn', btn);
    vm.runInContext('globalThis.f = ' + extract(auth, /_setPasswordChangeBusy\(busy\) \{[\s\S]*?\n    \}/).replace('_setPasswordChangeBusy(busy)', 'function(busy)'), ctx);
    ctx.f(true);  assert.ok(btn.disabled && btn.label.textContent === 'Guardando…');
    ctx.f(false); assert.ok(!btn.disabled && btn.label.textContent === 'Guardar');
});
test('los _set…Busy no fallan si el botón ya no está en el DOM', () => {
    const ctx = sandboxWith('x', null);
    vm.runInContext('globalThis.f = ' + extract(auth, /_setUserCreateBusy\(busy\) \{[\s\S]*?\n    \}/).replace('_setUserCreateBusy(busy)', 'function(busy)'), ctx);
    ctx.f(true); ctx.f(false);
});

console.log('\nbackup.js');
test('sin .btn-primary / .btn-secondary / .btn-danger', () => {
    assert.ok(!/(?<![\w-])btn-(primary|secondary|danger)\b/.test(backup));
});
test('Exportar y borrar y Borrar todo: rojo con icono Tabler y sin emoji', () => {
    const e = boton(backup, '_confirmSeasonClear');
    assert.ok(/class="btn-ui btn-ui--danger"/.test(e) && e.includes("Icon.html('archive')") && !EMOJI.test(e));
    const r = boton(backup, 'id="fullResetConfirmBtn"');
    assert.ok(/class="btn-ui btn-ui--danger"/.test(r) && r.includes("Icon.html('trash')") && r.includes('class="btn-label"') && !EMOJI.test(r));
});
test('Cancelar y Cerrar contorneados', () => {
    ['clearConfirmOverlay', 'fullResetOverlay', 'seasonViewerOverlay'].forEach(id =>
        assert.ok(/class="btn-ui"/.test(boton(backup, `getElementById('${id}').remove()`)), id));
});
test('_setFullResetBusy: Borrando… / texto original, y _confirmFullReset ya no toca textContent del botón', () => {
    const btn = fakeButton(), ctx = sandboxWith('fullResetConfirmBtn', btn);
    vm.runInContext('globalThis.f = ' + extract(backup, /_setFullResetBusy = function\(busy\) \{[\s\S]*?\n\};/).replace('_setFullResetBusy = function', 'function'), ctx);
    ctx.f(true);  assert.ok(btn.disabled && btn.label.textContent === 'Borrando…');
    ctx.f(false); assert.ok(!btn.disabled && btn.label.textContent === 'Borrar todo y empezar de 0');
    assert.ok(!/btn\.textContent/.test(extract(backup, /_confirmFullReset = async function\(\)[\s\S]*?\n\};/)));
});

console.log('\nexport-fisio.js');
test('Copiar mensaje contorneado y Descargar .xlsx naranja, con iconos y sin emoji', () => {
    const c = boton(fisio, 'id="exportFisioCopyBtn"'), d = boton(fisio, 'id="exportFisioDownloadBtn"');
    assert.ok(/class="btn-ui"/.test(c) && c.includes("Icon.html('clipboard')") && !EMOJI.test(c) && /\bdisabled\b/.test(c));
    assert.ok(/class="btn-ui btn-ui--primary"/.test(d) && d.includes("Icon.html('download')") && !EMOJI.test(d) && /\bdisabled\b/.test(d));
    assert.ok(!/(?<![\w-])btn-(primary|secondary|danger)\b/.test(fisio));
});

console.log('\nSprite');
test('existen los símbolos usados', () => {
    ['clipboard', 'download', 'archive', 'trash', 'pencil', 'lock'].forEach(s => assert.ok(symbols.has(s), 'falta ti-' + s));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
