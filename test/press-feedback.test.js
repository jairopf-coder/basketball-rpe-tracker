// test/press-feedback.test.js
// ============================================================
// Feedback al pulsar botones y chips (styles.css).
//
//   - Cada botón/chip tiene una regla :active con scale() que no desaparece por culpa de un :hover posterior.
//   - Los botones lo excluyen cuando están deshabilitados (:not(:disabled)).
//   - La transición del estado :active es corta (0,1 s): pulsar se nota inmediato, no a 0,3 s.
//   - Ninguna regla posterior pisa el transform de :active.
//
// Ejecutar con:  node test/press-feedback.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}`); console.log(`     ${err.message}`); failed++; }
}

const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Reglas planas (sin @media): { selectors: [...], body, index } en orden de aparición
function rules() {
    const out = [];
    const re = /(?:^|(?<=\}))\s*([^{}@]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(css)) !== null) {
        out.push({ selectors: m[1].split(',').map(s => s.trim()), body: m[2], index: m.index });
    }
    return out;
}
const all = rules();
const withSelector = sel => all.filter(r => r.selectors.includes(sel));

const BUTTONS = ['.btn-filters-toggle', '.btn-icon', '.btn-close'];

console.log('\nBotones');

for (const b of BUTTONS) {
    test(`${b}: regla :active con scale() y transición corta, excluyendo :disabled`, () => {
        const sel = `${b}:active:not(:disabled)`;
        const found = withSelector(sel);
        assert.strictEqual(found.length, 1, 'debe haber una regla ' + sel);
        assert.ok(/transform\s*:\s*scale\(0\.\d+\)/.test(found[0].body), 'falta transform: scale(<1)');
        assert.ok(/transition-duration\s*:\s*0\.1s/.test(found[0].body), 'falta transition-duration: 0.1s');
    });
}

console.log('\nChips de jugadoras');

test('.player-filter-chip:active reduce la escala y va después de su :hover (scale 1.05)', () => {
    const act = withSelector('.player-filter-chip:active');
    // El :hover va dentro de @media (hover: hover), así que no es una regla "plana": se localiza por posición en el texto
    const hov = [...css.matchAll(/\.player-filter-chip:hover\s*\{/g)].map(m => ({ index: m.index }));
    assert.strictEqual(act.length, 1);
    assert.ok(/transform\s*:\s*scale\(0\.\d+\)/.test(act[0].body));
    assert.ok(hov.length >= 1 && act[0].index > hov[hov.length - 1].index,
        ':active debe ir DESPUÉS de :hover (misma especificidad: gana el último)');
});

console.log('\nNo se pisan');

test('ninguna regla posterior cambia el transform de las reglas :active', () => {
    const lastActive = Math.max(...BUTTONS.map(b => withSelector(`${b}:active:not(:disabled)`)[0].index),
        withSelector('.player-filter-chip:active')[0].index);
    const later = all.filter(r => r.index > lastActive && /transform\s*:/.test(r.body)
        && r.selectors.some(s => /\.(btn-filters-toggle|btn-icon|btn-close|player-filter-chip)\b(?![-\w])/.test(s)));
    assert.deepStrictEqual(later.map(r => r.selectors.join(',')), []);
});

test('styles.css ya no define .btn-primary, .btn-secondary ni .btn-danger (migrados a .btn-ui)', () => {
    assert.ok(!/\.btn-(primary|secondary|danger)\b/.test(css));
});

test('el CSS tiene las llaves balanceadas', () => {
    assert.strictEqual((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
