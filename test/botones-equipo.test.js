// test/botones-equipo.test.js
// Fase 9b: modales de Equipo (importar, revisar nombres, baja) y de ausencia migrados a .btn-ui.
// Ejecutar con:  node test/botones-equipo.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const players = read('app-players.js');
const sessions = read('app-sessions.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}/u;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
// Botón que contiene `marca` (id o texto) dentro de un archivo
const boton = (src, marca) => {
    const re = /<button[^>]*>[\s\S]*?<\/button>/g;
    const m = (src.match(re) || []).find(b => b.includes(marca));
    assert.ok(m, 'no encuentro el botón ' + marca);
    return m;
};

console.log('\nModales de Equipo (app-players.js)');
test('ya no queda ningún .btn-primary / .btn-secondary / .btn-danger', () => {
    assert.ok(!/btn-(primary|secondary|danger)\b/.test(players));
});
test('Cancelar de importar, revisar nombres y baja: .btn-ui contorneado', () => {
    ["bulkImportOverlay", "reviewNamesOverlay", "playerBajaOverlay"].forEach(id => {
        const b = boton(players, `getElementById('${id}').remove()`);
        assert.ok(/class="btn-ui"/.test(b), id);
    });
});
test('acciones principales en naranja: Importar, Guardar nombres y Dar de baja', () => {
    ['bulkImportConfirmBtn', '_confirmReviewPlayerNames', '_confirmPlayerBaja'].forEach(m =>
        assert.ok(/class="btn-ui btn-ui--primary"/.test(boton(players, m)), m));
});
test('«Revisar nombres» del aviso: .btn-ui pequeño', () => {
    assert.ok(/class="btn-ui btn-ui--sm"/.test(boton(players, 'showReviewPlayerNamesModal')));
});
test('los botones migrados llevan type="button" y no llevan emoji', () => {
    ['bulkImportConfirmBtn', '_confirmReviewPlayerNames', '_confirmPlayerBaja', 'showReviewPlayerNamesModal'].forEach(m => {
        const b = boton(players, m);
        assert.ok(/type="button"/.test(b) && !EMOJI.test(b), m);
    });
});

console.log('\nAusencia (app-sessions.js)');
test('ya no queda ningún .btn-primary / .btn-secondary / .btn-danger', () => {
    assert.ok(!/btn-(primary|secondary|danger)\b/.test(sessions));
});
test('Quitar ausencia y Cancelar: contorneados; Guardar: naranja con icono device-floppy', () => {
    assert.ok(/class="btn-ui"/.test(boton(sessions, 'id="absentClear"')));
    assert.ok(/class="btn-ui"/.test(boton(sessions, 'id="absentCancel"')));
    const g = boton(sessions, 'id="absentSave"');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(g) && g.includes("Icon.html('device-floppy')") && !EMOJI.test(g), g);
});
test('el control de ausencia usa pencil / ban en vez de ✏️ / 🚫', () => {
    const i = sessions.indexOf('player-btn-absent');
    const trozo = sessions.slice(i, sessions.indexOf('</span>', i));
    assert.ok(trozo.includes("Icon.html('pencil')") && trozo.includes("Icon.html('ban')") && !EMOJI.test(trozo), trozo);
});

console.log('\nSprite');
test('existen los símbolos ban, pencil y device-floppy', () => {
    ['ban', 'pencil', 'device-floppy'].forEach(s => assert.ok(symbols.has(s), 'falta ti-' + s));
});
test('ti-ban solo lleva trazos (path), sin colores fijos', () => {
    const s = html.match(/<symbol id="ti-ban"[\s\S]*?<\/symbol>/)[0];
    assert.ok(/<path d="[^"]+"\/>/.test(s) && !/fill=|stroke=|style=|<g[ >]/.test(s), s);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
