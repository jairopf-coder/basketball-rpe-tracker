// test/dead-code.test.js
// ============================================================
// Vigila que no se acumule código MUERTO: métodos de RPETracker.prototype que no llama nadie.
//
//   · Cuenta referencias en TODO el código de la app (JS e index.html, incluidos los onclick="…" escritos dentro de
//     plantillas de texto). No cuenta los tests: un método que solo usan los tests es código muerto en producción.
//   · Si añades un método que de verdad solo se llama a mano desde la consola del navegador, ponlo en PERMITIDOS
//     con el motivo.
//   · Se eliminaron el 2026-11-20 (sin ninguna referencia, ni como texto): showBackupMenu, renderPlayerButtons,
//     updateIndividualRPE, showAdvancedStatsPanel, showQuickActions, _renderInjuryTrendTab, getRatioClass,
//     _getClinicalNotesForPlayer, el asistente de wellness en bloque (openWellnessBulk y sus 8 funciones),
//     exportAllCharts y exportChartAsImage, y _acDangerCount. Este test impide que vuelvan sin darse cuenta.
//
// Ejecutar con:  node test/dead-code.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

const PERMITIDOS = {
    // nombre: 'motivo por el que solo se llama a mano'
};

const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'xlsx.mini.min.js');
const src = {};
files.forEach(f => { src[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); });
const all = Object.values(src).join('\n') + '\n' + fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const defs = {};
files.forEach(f => {
    for (const m of src[f].matchAll(/RPETracker\.prototype\.(\w+)\s*=/g)) (defs[m[1]] = defs[m[1]] || []).push(f);
});
const refs = name => (all.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length;

console.log('\nCódigo muerto');

test('hay una cantidad razonable de métodos analizados (si no, el análisis está roto)', () => {
    assert.ok(Object.keys(defs).length > 500, Object.keys(defs).length + ' métodos');
});

test('todo método de RPETracker.prototype tiene al menos una referencia además de su definición', () => {
    const muertos = Object.entries(defs)
        .filter(([name, fs_]) => refs(name) - fs_.length <= 0 && !(name in PERMITIDOS))
        .map(([name, fs_]) => `${name} (${fs_[0]})`);
    assert.deepStrictEqual(muertos, [], 'sin ninguna referencia: ' + muertos.join(', ') + '. Bórralos o, si se llaman a mano desde la consola, añádelos a PERMITIDOS con el motivo.');
});

test('ninguna entrada de PERMITIDOS está obsoleta (el método ya no existe o ya tiene referencias)', () => {
    Object.keys(PERMITIDOS).forEach(name => {
        assert.ok(defs[name], name + ' ya no existe: quítalo de PERMITIDOS');
        assert.ok(refs(name) - defs[name].length <= 0, name + ' ya se usa: quítalo de PERMITIDOS');
    });
});

test('los métodos eliminados el 2026-11-20 no han vuelto', () => {
    ['showBackupMenu', 'renderPlayerButtons', 'updateIndividualRPE', 'showAdvancedStatsPanel', 'showQuickActions', '_renderInjuryTrendTab',
     'getRatioClass', '_getClinicalNotesForPlayer', 'openWellnessBulk', '_renderBulkStep', '_wbSelectBtn', '_wbCurrentScore', '_wbUpdateSlider',
     '_wbRefreshBadge', '_wbSaveAndNav', '_wbNav', '_closeBulk', 'exportAllCharts', 'exportChartAsImage', '_acDangerCount']
        .forEach(n => assert.ok(!(n in defs), n + ' ha vuelto'));
});

test('no quedan estilos del asistente de wellness en bloque (.wb-*)', () => {
    assert.ok(!/\.wb-[\w-]+/.test(fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8')));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
