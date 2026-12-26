// test/header-botones.test.js
// Fase 4a: botones de la cabecera y menú de la rueda (⚙) migrados a Tabler + .btn-ui, sin emojis.
// Ejecutar con:  node test/header-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const SEC = read('security.js');
const BACKUP = read('backup.js');
const headerHtml = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
const symbols = new Set([...html.matchAll(/<symbol id="(ti-[a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}/u;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

function boton(id) {
    const m = headerHtml.match(new RegExp(`<button id="${id}"[^>]*>[\\s\\S]*?</button>`));
    assert.ok(m, 'no existe #' + id);
    return m[0];
}

console.log('\nCabecera: botones');

['headerPreSessionBtn', 'addBtn', 'gearBtn'].forEach(id => {
    test(`#${id}: .btn-ui, icono Tabler del sprite y sin emoji`, () => {
        const b = boton(id);
        assert.ok(/class="btn-ui( btn-ui--icon)?"/.test(b), 'debe usar .btn-ui');
        const ref = b.match(/<use href="#(ti-[a-z0-9-]+)"/);
        assert.ok(ref && symbols.has(ref[1]), 'símbolo ausente del sprite: ' + (ref && ref[1]));
        assert.ok(!EMOJI.test(b) && !/[+▶⚙]/.test(b.replace(/<svg[\s\S]*?<\/svg>/, '').replace(/^<button[^>]*>/, '')),
            'sin emoji ni símbolo de texto');
    });
});

test('el engranaje es solo icono y lleva aria-label', () => {
    const b = boton('gearBtn');
    assert.ok(b.includes('btn-ui--icon') && b.includes('aria-label="Opciones"'));
});

test('ya no existen .header-action-btn ni .gear-btn (HTML ni CSS)', () => {
    assert.ok(!/header-action-btn|gear-btn/.test(html + css));
});

test('en móvil solo se ocultan los botones con texto; el engranaje se queda', () => {
    assert.ok(css.includes('.header-actions .btn-ui:not(.btn-ui--icon) { display: none; }'));
});

console.log('\nMenú de la rueda (showGearMenu)');

// Se ejecuta el showGearMenu real con un document falso para leer el HTML que pinta
function pintarMenu() {
    let html = '';
    const overlay = { style: {}, set innerHTML(v) { html = v; }, remove() {} };
    const ctx = vm.createContext({
        window: { ErrorLog: { count: () => 3 } }, AppAuth: { isStaff: () => true },
        document: {
            getElementById: () => null, createElement: () => overlay,
            addEventListener() {}, removeEventListener() {}, body: { appendChild() {} }
        },
        requestAnimationFrame() {}, RPETracker: function () {}
    });
    vm.runInContext(SEC.slice(SEC.indexOf('const Icon = {'), SEC.indexOf('window.Icon = Icon;')) + '\nglobalThis.Icon = Icon;', ctx);
    const ini = BACKUP.indexOf('RPETracker.prototype.showGearMenu');
    const fin = BACKUP.indexOf('\n};\n', ini) + 4;
    vm.runInContext(BACKUP.slice(ini, fin), ctx);
    ctx.RPETracker.prototype.showGearMenu();
    return html;
}

const menu = pintarMenu();

test('16 opciones y submenús, cada una con icono Tabler existente en el sprite', () => {
    const items = menu.match(/<span class="gear-icon">[\s\S]*?<\/span>/g) || [];
    assert.strictEqual(items.length, 16);
    items.forEach(i => {
        const ref = i.match(/<use href="#(ti-[a-z0-9-]+)"/);
        assert.ok(ref && symbols.has(ref[1]), 'icono ausente: ' + i);
    });
});
test('el menú no contiene emojis y conserva el contador de diagnóstico', () => {
    assert.ok(!EMOJI.test(menu), 'quedan emojis en el menú');
    assert.ok(menu.includes('Copiar diagnóstico (3)'));
});
test('borrar temporada, reset y salir siguen marcados gear-item--danger', () => {
    assert.strictEqual((menu.match(/gear-item gear-item--danger/g) || []).length, 3);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
