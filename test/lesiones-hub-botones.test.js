// test/lesiones-hub-botones.test.js
// Fase 7b: hub de Lesiones, Disponibilidad y Readaptación (weekplan-medical.js) migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/lesiones-hub-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { analizar } = require('../scripts/inventario-ui.js');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WP = read('weekplan-medical.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nHub de Lesiones (renderInjuryHub real)');

function pintarHub(tab) {
    let out = '';
    const container = { set innerHTML(v) { out = v; } };
    const ctx = vm.createContext({
        document: { getElementById: id => (id === 'injuryView' ? container : null) },
        requestAnimationFrame() {},
        RPETracker: function () {}
    });
    vm.runInContext(require('./icon-helper')(), ctx);
    const ini = WP.indexOf('RPETracker.prototype.renderInjuryHub = function');
    const fin = WP.indexOf('RPETracker.prototype._injHubTab', ini);
    vm.runInContext(WP.slice(ini, fin), ctx);
    const t = new ctx.RPETracker();
    t.injuries = [{ status: 'active' }, { status: 'recovered' }];
    t._injuryHubTab = tab;
    t._renderInjHubTab = () => '<!--tab-->';
    t.renderInjuryHub();
    return out;
}
const hub = pintarHub('gestion');

test('«Nueva lesión»: naranja con plus', () => {
    assert.ok(/<button type="button" class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\?\.showNewInjuryForm\(\)"><svg class="ti"[^>]*><use href="#ti-plus"\/><\/svg>Nueva lesión<\/button>/.test(hub), hub);
});
test('4 pestañas .an-tab con icono Tabler y su texto; solo la activa lleva «active»', () => {
    const tabs = hub.match(/<button class="an-tab[^>]*>[\s\S]*?<\/button>/g) || [];
    assert.strictEqual(tabs.length, 4);
    assert.deepStrictEqual(tabs.map(t => (t.match(/#ti-([a-z-]+)/) || [])[1]), ['first-aid-kit', 'user', 'users', 'calendar']);
    ['Gestión', 'Individual', 'Equipo', 'Disponibilidad'].forEach((n, i) => assert.ok(tabs[i].includes('</svg>' + n + '</button>'), n));
    assert.deepStrictEqual(tabs.map(t => /class="an-tab active"/.test(t)), [true, false, false, false]);
    const eq = pintarHub('equipo').match(/<button class="an-tab[^>]*>[\s\S]*?<\/button>/g);
    assert.deepStrictEqual(eq.map(t => /class="an-tab active"/.test(t)), [false, false, true, false]);
});
test('el hub no deja emojis en botones (el título «🏥 Lesiones» es un encabezado, no un botón)', () => {
    const botones = hub.match(/<button[\s\S]*?<\/button>/g).join('');
    assert.ok(!/\p{Extended_Pictographic}|[➕→]/u.test(botones));
});

console.log('\nReadaptación y Disponibilidad');

test('«Nueva lesión» y «Registrar primera lesión» naranjas con plus', () => {
    assert.strictEqual((WP.match(/class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\?\.switchView\('injury'\)">\$\{Icon\.html\('plus'\)\}(Nueva lesión|Registrar primera lesión)<\/button>/g) || []).length, 2);
});
test('tarjeta de lesión: Actualizar RTP, Dar de alta y Notas clínicas compactos con icono; lápiz solo icono con aria-label', () => {
    assert.ok(/class="btn-ui btn-ui--sm" onclick="window\.rpeTracker\?\.updateRTPPhase\('\$\{inj\.id\}'\)">\$\{Icon\.html\('refresh'\)\}Actualizar RTP/.test(WP));
    assert.ok(/class="btn-ui btn-ui--sm" onclick="window\.rpeTracker\?\.markAsRecovered\('\$\{inj\.id\}'\)">\$\{Icon\.html\('check'\)\}Dar de alta/.test(WP));
    assert.ok(/class="btn-ui btn-ui--sm" onclick="window\.rpeTracker\?\.openClinicalNotesPanel\('\$\{inj\.playerId\}'\)">\$\{Icon\.html\('notebook'\)\}Notas clínicas/.test(WP));
    assert.ok(/class="btn-ui btn-ui--icon btn-ui--sm" onclick="window\.rpeTracker\?\.editInjuryModal\('\$\{inj\.id\}'\)" title="Editar" aria-label="Editar">\$\{Icon\.html\('pencil'\)\}/.test(WP));
});
test('«Ver gestión de lesiones» naranja, «Ver RTP» compacto y «Ver historial completo» con arrow-right', () => {
    assert.ok(/class="btn-ui btn-ui--primary" onclick="window\.rpeTracker\?\.switchView\('injury'\)">Ver gestión de lesiones<\/button>/.test(WP));
    assert.ok(/class="btn-ui btn-ui--sm" onclick="window\.rpeTracker\?\.switchView\('injury'\)">Ver RTP<\/button>/.test(WP));
    assert.ok(/_injHubTab\('individual'\)">Ver historial completo\$\{Icon\.html\('arrow-right'\)\}<\/button>/.test(WP));
});

console.log('\nLimpieza');

test('weekplan-medical.js completo: sin clases antiguas ni símbolos de texto en botones', () => {
    const r = analizar({ WP }).totales;
    assert.strictEqual(r.primary + r.secondary + r.danger + r.lineasEmoji, 0);
});
test('los chips .wp-filter-btn no se han tocado (son filtros de selección)', () => {
    assert.strictEqual((WP.match(/<button class="wp-filter-btn/g) || []).length >= 6, true);
});
test('todos los iconos usados existen en el sprite', () => {
    const usados = new Set([...WP.matchAll(/Icon\.html\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
    ['plus', 'refresh', 'check', 'notebook', 'pencil', 'first-aid-kit', 'user', 'users', 'calendar', 'arrow-right', 'chevron-left', 'chevron-right', 'device-floppy']
        .forEach(n => assert.ok(usados.has(n), 'no se usa ' + n));
    usados.forEach(n => assert.ok(symbols.has(n), 'falta ti-' + n));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
