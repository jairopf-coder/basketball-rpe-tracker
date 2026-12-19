// test/tests-botones.test.js
// Fase 8b (Fuerza → Tests): botones migrados a Tabler + .btn-ui, «Volver» sin .str-back-btn
// y etiqueta de «Guardar (n)» del asistente sin destruir el icono.
// Ejecutar con:  node test/tests-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const strength = read('strength.js');
const TS = strength.slice(strength.indexOf('RPETracker.prototype.renderTestsView')); // Tests de fuerza dentro de strength.js
const TT = read('tests-team.js');
const TW = read('tests-wizard.js');
const css = read('styles.css');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const FILES = { 'strength.js (Tests)': TS, 'tests-team.js': TT, 'tests-wizard.js': TW };

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const count = (s, re) => (s.match(re) || []).length;

console.log('\nTests de fuerza: botones');

test('ningún btn-primary / btn-secondary / str-back-btn en los tres archivos', () => {
    Object.entries(FILES).forEach(([n, src]) => {
        assert.strictEqual(count(src, /btn-primary|btn-secondary|str-back-btn/g), 0, n);
    });
});

test('los botones .btn-ui no llevan emojis ni flechas de texto', () => {
    Object.entries(FILES).forEach(([n, src]) => {
        const botones = src.match(/<button[^>]*class="btn-ui[^"]*"[^>]*>[\s\S]*?<\/button>/g) || [];
        assert.ok(botones.length > 0, n);
        botones.forEach(b => {
            const texto = b.replace(/\$\{[^}]*\}/g, '');
            assert.ok(!/\p{Extended_Pictographic}|[←→✕]/u.test(texto), `${n}: ${b}`);
        });
    });
});

test('todos los iconos usados existen en el sprite de index.html', () => {
    Object.entries(FILES).forEach(([n, src]) => {
        const nombres = [...src.matchAll(/Icon\.html\('([a-z0-9-]+)'/g)].map(m => m[1]);
        assert.ok(nombres.length > 0, n);
        nombres.forEach(i => assert.ok(symbols.has(i), `${n}: falta ti-${i}`));
    });
    ['file-text', 'settings', 'plus', 'arrow-left', 'arrow-right', 'device-floppy', 'chart-line',
        'pencil', 'trash', 'refresh', 'notebook'].forEach(i => assert.ok(symbols.has(i), i));
});

test('cabecera Informe / Excel · frecuencias · nuevo test igual en las dos pestañas', () => {
    [TS, TT].forEach(src => {
        assert.strictEqual(count(src, /class="btn-ui"[^>]*showTestsReportMenu\(\)"[^>]*>\$\{Icon\.html\('file-text'\)\}Informe \/ Excel/g), 1);
        assert.strictEqual(count(src, /class="btn-ui btn-ui--icon"[^>]*_openTestFreqSettings\(\)"[^>]*aria-label="Frecuencias de repetición">\$\{Icon\.html\('settings'\)\}/g), 1);
    });
    const nuevo = /class="btn-ui btn-ui--icon btn-ui--primary"[^>]*_openTestWizard\([^"]*\)"[^>]*aria-label="Nuevo test">\$\{Icon\.html\('plus'\)\}/g;
    assert.strictEqual(count(TS, nuevo), 2, 'cabecera de la lista + ficha de jugadora');
    assert.strictEqual(count(TT, nuevo), 1, 'cabecera de «Por test»');
});

test('ficha de jugadora: Volver .btn-ui--sm con arrow-left y «+» naranja con aria-label', () => {
    assert.strictEqual(count(TS, /class="btn-ui btn-ui--sm"[^>]*_testSub='list'[^>]*>\$\{Icon\.html\('arrow-left'\)\}Volver/g), 1);
    assert.strictEqual(count(TS, /btn-ui--primary"[^>]*_openTestWizard\('\$\{player\.id\}'\)"[^>]*aria-label="Nuevo test"/g), 1);
});

test('historial: editar y eliminar conservan str-del-btn y usan pencil/trash con aria-label', () => {
    assert.strictEqual(count(TS, /class="str-del-btn"[^>]*aria-label="Editar test">\$\{Icon\.html\('pencil'\)\}/g), 1);
    assert.strictEqual(count(TS, /class="str-del-btn"[^>]*aria-label="Eliminar test">\$\{Icon\.html\('trash'\)\}/g), 1);
});

test('modal de test: Cancelar contorneado y Guardar naranja con device-floppy', () => {
    assert.ok(/class="btn-ui" onclick="document\.getElementById\('testModal'\)\.classList\.remove\('active'\)">Cancelar/.test(TS));
    assert.ok(/class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\._saveTestSession\([^"]*\)">\$\{Icon\.html\('device-floppy'\)\}\$\{isEdit/.test(TS));
});

test('frecuencias: Valores propuestos y Cancelar contorneados, Guardar naranja', () => {
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._resetTestFreqInputs\(\)">Valores propuestos/.test(TT));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._closeTestModal\('testFreqModal'\)">Cancelar/.test(TT));
    assert.ok(/class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\._submitTestFreqSettings\(\)">\$\{Icon\.html\('device-floppy'\)\}Guardar/.test(TT));
});

test('modal de avisos: Ajustar frecuencias con settings, Cerrar contorneado (sin acción principal)', () => {
    assert.ok(/class="btn-ui"[^>]*_openTestFreqSettings\(\)">\$\{Icon\.html\('settings'\)\}Ajustar frecuencias/.test(TT));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._closeTestModal\('testAlertsModal'\)">Cerrar/.test(TT));
});

test('acciones del aviso: Ver evolución (chart-line) y Registrar/Repetir naranja con icono propio', () => {
    assert.ok(/class="btn-ui" data-pid[\s\S]*?_testAlertGo\('view'[^>]*>\$\{Icon\.html\('chart-line'\)\}Ver evolución/.test(TT));
    assert.ok(/class="btn-ui btn-ui--primary" data-pid[\s\S]*?_testAlertGo\('register'[^>]*>\$\{Icon\.html\(registerIcon\)\}\$\{registerLabel\}/.test(TT));
    assert.ok(TT.includes("actions(a.testId, 'refresh', 'Repetir este test')"));
    assert.ok(TT.includes("actions(a.testId, 'plus', `Registrar ${esc(d.name)}`)"));
});

test('asistente: pie del paso 1 (Continuar con arrow-right y disabled) y borrador', () => {
    assert.ok(/class="btn-ui btn-ui--primary" \$\{ready \? '' : 'disabled'\}[^>]*_twContinue\(\)">\s*Continuar\$\{ready \? ` \(\$\{tw\.playerIds\.size\}\)` : ''\}\$\{Icon\.html\('arrow-right'\)\}/.test(TW));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._twClose\(\)">Cancelar/.test(TW));
    assert.ok(/btn-ui btn-ui--sm btn-ui--primary" onclick="window\.rpeTracker\._twResumeDraft\(\)">Continuar/.test(TW));
    assert.ok(/class="btn-ui btn-ui--sm" onclick="window\.rpeTracker\._twDiscardDraft\(\)">Descartar/.test(TW));
});

test('asistente: pie del paso 2 (Atrás y Guardar con id + btn-label) y paso 3', () => {
    assert.ok(/_twBack\(\)">\$\{Icon\.html\('arrow-left'\)\}Atrás/.test(TW));
    assert.ok(/class="btn-ui btn-ui--primary" id="twSaveBtn"[^>]*>\$\{Icon\.html\('device-floppy'\)\}<span class="btn-label">Guardar<\/span><\/button>/.test(TW));
    assert.ok(/class="btn-ui" onclick="window\.rpeTracker\._twClose\(\)">Cerrar/.test(TW));
    assert.ok(/_twShowTeamView\(\)">\$\{Icon\.html\('chart-line'\)\}Ver evolución del equipo/.test(TW));
    assert.ok(/btn-ui--primary" onclick="window\.rpeTracker\._twAnother\(\)">\$\{Icon\.html\('plus'\)\}Registrar otro test/.test(TW));
});

test('botón de nota de cada jugadora: icono notebook y aria-label (clase tw-note-btn intacta)', () => {
    assert.ok(/class="tw-note-btn[^"]*"[^>]*aria-label="Nota de esta jugadora"[\s\S]*?_twToggleNote\([\s\S]*?\)">\$\{Icon\.html\('notebook'\)\}<\/button>/.test(TW));
});

console.log('\nEtiqueta «Guardar (n)» del asistente');

function entorno(nItems, conBoton = true) {
    const label = { textContent: 'Guardar' };
    let textContentAsignado = false;
    const btn = {
        querySelector: sel => (sel === '.btn-label' ? label : null),
        set textContent(_v) { textContentAsignado = true; },
        get textContent() { return label.textContent; }
    };
    const ctx = vm.createContext({ RPETracker: function () {}, document: { getElementById: id => (conBoton && id === 'twSaveBtn' ? btn : null) } });
    const ini = TW.indexOf('RPETracker.prototype._twUpdateSaveBtn');
    const fin = TW.indexOf('/**', ini);
    vm.runInContext(TW.slice(ini, fin), ctx);
    const t = new ctx.RPETracker();
    t._twItems = () => Array.from({ length: nItems }, (_, i) => ({ playerId: 'p' + i }));
    return { t, label, usadoTextContent: () => textContentAsignado };
}

test('sin resultados: «Guardar»; con 1 y con 14: «Guardar (n)»', () => {
    [[0, 'Guardar'], [1, 'Guardar (1)'], [14, 'Guardar (14)']].forEach(([n, esperado]) => {
        const e = entorno(n);
        e.t._twUpdateSaveBtn();
        assert.strictEqual(e.label.textContent, esperado);
    });
});

test('nunca asigna textContent al botón (se perdería el icono)', () => {
    const e = entorno(5);
    e.t._twUpdateSaveBtn();
    assert.strictEqual(e.usadoTextContent(), false);
    assert.ok(!/btn\.textContent\s*=/.test(TW), 'no queda btn.textContent = en tests-wizard.js');
});

test('si el botón no está en pantalla (otro paso) no falla', () => {
    const e = entorno(3, false);
    assert.doesNotThrow(() => e.t._twUpdateSaveBtn());
});

console.log('\nCSS');

test('.str-back-btn y la regla .tw-footer .btn-primary[disabled] ya no existen', () => {
    assert.ok(!css.includes('str-back-btn'));
    assert.ok(!/\.tw-footer \.btn-primary/.test(css));
});

test('el estado deshabilitado lo cubre .btn-ui:disabled', () => {
    assert.ok(/\.btn-ui:disabled\s*\{[^}]*opacity:\s*0\.5[^}]*not-allowed/.test(css));
});

test('llaves del CSS balanceadas', () => {
    let d = 0;
    for (const c of css) { if (c === '{') d++; else if (c === '}') d--; assert.ok(d >= 0); }
    assert.strictEqual(d, 0);
});

console.log(`\n${passed} pasan, ${failed} fallan`);
process.exit(failed ? 1 : 0);
