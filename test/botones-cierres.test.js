// test/botones-cierres.test.js
// Fase 10: cierres (✕ y ×) migrados al icono Tabler "x", cada uno con su clase y con aria-label.
// 10a = .btn-close. Las siguientes subfases (10b, 10c) añaden sus familias a FAMILIAS.
// Ejecutar con:  node test/botones-cierres.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const archivos = fs.readdirSync(ROOT).filter(n => n.endsWith('.js') || n === 'index.html');
const css = read('styles.css'), html = read('index.html');
const GLIFO = /&times;|×|✕|✖/;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

// Todos los <button ...>...</button> de la app cuya etiqueta de apertura lleva la clase dada
function botonesConClase(clase) {
    const re = new RegExp(`<button[^>]*class="[^"]*\\b${clase}\\b[^"]*"[^>]*>[\\s\\S]*?</button>`, 'g');
    const out = [];
    for (const f of archivos) (read(f).match(re) || []).forEach(b => out.push({ f, b }));
    return out;
}

// Cada familia: clase y mínimo de botones esperados (red de seguridad contra perder alguno)
const FAMILIAS = [
    { clase: 'btn-close', min: 20 },
];

console.log('\nCierres con icono Tabler');
FAMILIAS.forEach(({ clase, min }) => {
    const lista = botonesConClase(clase);
    test(`.${clase}: hay al menos ${min} botones (hay ${lista.length})`, () => assert.ok(lista.length >= min));
    test(`.${clase}: ninguno lleva glifo (× ✕ &times;) como texto`, () => {
        const mal = lista.filter(({ b }) => GLIFO.test(b)).map(({ f }) => f);
        assert.deepStrictEqual(mal, []);
    });
    test(`.${clase}: todos pintan el icono x (Icon.html('x') o #ti-x)`, () => {
        const mal = lista.filter(({ b }) => !(b.includes("Icon.html('x')") || b.includes('#ti-x'))).map(({ f }) => f);
        assert.deepStrictEqual(mal, []);
    });
    test(`.${clase}: todos tienen nombre accesible (aria-label)`, () => {
        const mal = lista.filter(({ b }) => !/aria-label="[^"]+"/.test(b.match(/<button[^>]*>/)[0])).map(({ f }) => f);
        assert.deepStrictEqual(mal, []);
    });
});

console.log('\nSprite y CSS');
test('el símbolo ti-x existe con los dos trazos oficiales de Tabler', () => {
    const m = html.match(/<symbol id="ti-x"[\s\S]*?<\/symbol>/);
    assert.ok(m && m[0].includes('M18 6l-12 12') && m[0].includes('M6 6l12 12') && (m[0].match(/<path/g) || []).length === 2);
});
test('Icon.html("x") apunta a #ti-x con aria-hidden (icono decorativo)', () => {
    const ctx = vm.createContext({ window: {} });
    vm.runInContext(require('./icon-helper')(), ctx);
    const out = vm.runInContext("Icon.html('x')", ctx);
    assert.ok(out.includes('#ti-x') && out.includes('aria-hidden="true"'));
});
test('.btn-close centra el icono y el icono no recibe el clic (pointer-events: none)', () => {
    assert.ok(/\.btn-close\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*justify-content:\s*center/.test(css));
    assert.ok(/\.btn-close \.ti\s*\{[^}]*pointer-events:\s*none/.test(css));
});
test('la cabecera de pre-sesión ajusta el tamaño del icono', () => {
    assert.ok(/\.presession-header \.btn-close \.ti\s*\{[^}]*font-size/.test(css));
});
test('styles.css: llaves balanceadas (sin comentarios)', () => {
    const limpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.strictEqual((limpio.match(/\{/g) || []).length, (limpio.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
