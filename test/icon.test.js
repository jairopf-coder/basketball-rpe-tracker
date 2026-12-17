// test/icon.test.js
// Icon.html (security.js): devuelve el <svg class="ti"> del sprite y rechaza nombres o clases peligrosos.
// Ejecutar con:  node test/icon.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SEC = fs.readFileSync(path.join(ROOT, 'security.js'), 'utf8');
const ctx = vm.createContext({ window: {} });
vm.runInContext(SEC.slice(SEC.indexOf('const Icon = {'), SEC.indexOf('window.Icon = Icon;')) + '\nglobalThis.Icon = Icon;', ctx);
const Icon = ctx.Icon;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nIcon.html');

test('genera el svg decorativo con el símbolo del sprite', () => {
    assert.strictEqual(Icon.html('trash'),
        '<svg class="ti" aria-hidden="true" focusable="false"><use href="#ti-trash"/></svg>');
});
test('acepta también el nombre con el prefijo ti- (sin duplicarlo)', () => {
    assert.strictEqual(Icon.html('ti-trash'), Icon.html('trash'));
});
test('añade clases extra válidas', () => {
    assert.ok(Icon.html('plus', 'ti--lg ti--accent').startsWith('<svg class="ti ti--lg ti--accent" '));
});
test('rechaza nombres inválidos devolviendo cadena vacía', () => {
    ['', 'Trash', 'a b', 'x"><script>', 'a/b', 'x#y', 'ñ', null, undefined, 5, {}].forEach(n =>
        assert.strictEqual(Icon.html(n), '', 'debería rechazar ' + JSON.stringify(n)));
});
test('rechaza clases extra inválidas', () => {
    ['"onload="x', 'a  b', ' a', 'a ', 'a"b', '<b>'].forEach(x =>
        assert.strictEqual(Icon.html('plus', x), '', 'debería rechazar ' + JSON.stringify(x)));
});
test('extra vacío o null equivale a no pasar extra', () => {
    assert.strictEqual(Icon.html('plus', ''), Icon.html('plus'));
    assert.strictEqual(Icon.html('plus', null), Icon.html('plus'));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
