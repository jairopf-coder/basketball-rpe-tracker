// test/view-motion.test.js
// ============================================================
// Animación de cambio de pestaña y movimiento reducido (styles.css).
//
//   - Ninguna regla de .view / .view.active deja un transform, opacity o transition permanentes:
//     un transform persistente en un ancestro rompe position:fixed en sus hijos (bug del modal
//     en iPhone, v120).
//   - La animación de entrada (.view.fade-in) no usa fill-mode forwards/both y su keyframe final
//     termina en transform: none.
//   - Existe un bloque global de prefers-reduced-motion que anula animaciones y transiciones.
//   - switchView sigue disparando .fade-in.
//
// Ejecutar con:  node test/view-motion.test.js
// ============================================================

'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');

let passed = 0;
let failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}`); console.log(`     ${err.message}`); failed++; }
}

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const cssSinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');

// Cuerpos de todas las reglas cuyo selector es EXACTAMENTE `selector` (fuera de @media, que aquí no aplica)
function ruleBodies(selector) {
    const out = [];
    const re = /(?:^|(?<=\}))\s*([^{}@]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(cssSinComentarios)) !== null) {
        const sels = m[1].split(',').map(s => s.trim());
        if (sels.includes(selector)) out.push(m[2]);
    }
    return out;
}

// Cuerpo de un bloque (@media, @keyframes...) buscado por su cabecera, con llaves balanceadas
function atBlock(header, fromIndex = 0, text = cssSinComentarios) {
    const start = text.indexOf(header, fromIndex);
    assert.ok(start >= 0, 'no existe: ' + header);
    let i = text.indexOf('{', start), depth = 0;
    const from = i + 1;
    for (; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return text.slice(from, i);
    }
    throw new Error('llaves sin cerrar en ' + header);
}

console.log('\nAnimación de vistas');

test('el CSS tiene las llaves balanceadas', () => {
    const open = (css.match(/\{/g) || []).length;
    const close = (css.match(/\}/g) || []).length;
    assert.strictEqual(open, close);
});

test('.view y .view.active no dejan transform, opacity ni transition', () => {
    for (const sel of ['.view', '.view.active']) {
        const bodies = ruleBodies(sel);
        assert.ok(bodies.length >= 1, 'no hay regla para ' + sel);
        for (const b of bodies) {
            assert.ok(!/transform\s*:/.test(b), sel + ' no debe tener transform: ' + b.trim());
            assert.ok(!/opacity\s*:/.test(b), sel + ' no debe tener opacity: ' + b.trim());
            assert.ok(!/transition\s*:/.test(b), sel + ' no debe tener transition: ' + b.trim());
        }
    }
});

test('.view sigue oculta y .view.active visible', () => {
    assert.ok(ruleBodies('.view').some(b => /display\s*:\s*none/.test(b)));
    assert.ok(ruleBodies('.view.active').some(b => /display\s*:\s*block/.test(b)));
});

test('.view.fade-in anima viewFadeIn sin fill-mode forwards/both', () => {
    const bodies = ruleBodies('.view.fade-in');
    assert.strictEqual(bodies.length, 1);
    assert.ok(/animation\s*:\s*viewFadeIn\s/.test(bodies[0]));
    assert.ok(!/forwards|both/.test(bodies[0]), 'con forwards la vista conservaría el transform');
});

test('viewFadeIn termina en transform: none', () => {
    const kf = atBlock('@keyframes viewFadeIn');
    const to = kf.slice(kf.indexOf('to'));
    assert.ok(/transform\s*:\s*none/.test(to), 'el keyframe final debe ser transform: none');
});

test('switchView dispara .fade-in en la vista activa', () => {
    const body = appJs.slice(appJs.indexOf('switchView(viewName) {'));
    assert.ok(/classList\.add\('fade-in'\)/.test(body.slice(0, 3000)));
});

console.log('\nMovimiento reducido');

test('hay un bloque global prefers-reduced-motion que anula animaciones y transiciones', () => {
    const blocks = [];
    let from = 0, idx;
    while ((idx = cssSinComentarios.indexOf('@media (prefers-reduced-motion: reduce)', from)) >= 0) {
        blocks.push(atBlock('@media (prefers-reduced-motion: reduce)', idx));
        from = idx + 10;
    }
    const global = blocks.find(b => /\*/.test(b.split('{')[0]));
    assert.ok(global, 'falta el bloque con selector universal');
    assert.ok(/animation-duration\s*:\s*0\.01ms\s*!important/.test(global));
    assert.ok(/transition-duration\s*:\s*0\.01ms\s*!important/.test(global));
    assert.ok(/animation-iteration-count\s*:\s*1\s*!important/.test(global));
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
