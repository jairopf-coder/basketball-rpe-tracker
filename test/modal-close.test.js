// test/modal-close.test.js
// ============================================================
// Cierre animado de modales (styles.css, solo CSS).
//
//   - La regla de salida se aplica a .modal sin .active y SIN style inline: #wellnessModal se abre con
//     style.display = 'flex' (sin .active) y quedaría invisible si la regla le afectara.
//   - Usa transition con display + allow-discrete (cierre instantáneo donde no se soporte).
//   - El contenido sale con transform; en móvil (≤768 px, bottom sheet) baja al 100 %.
//   - La apertura no cambia: .modal sigue en display:none y .modal.active en display:flex.
//   - Ningún JS depende de que el modal siga "abierto" tras quitar .active: el cierre solo cambia
//     la clase, y la clase se quita al instante.
//   - Entrada del fondo: @keyframes modalBackdropIn anima SOLO background-color (no opacity: no vuelve a
//     desvanecer el contenido), sin transform ni fill-mode, en .modal.active y en #wellnessModal (style inline).
//
// Ejecutar con:  node test/modal-close.test.js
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

const ROOT = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const wellness = fs.readFileSync(path.join(ROOT, 'wellness.js'), 'utf8');

const OUT = '.modal:not(.active):not([style])';

// Cuerpo de la primera regla plana cuyo selector es exactamente `selector` (fuera de @media)
function body(selector, text = css) {
    const re = /(?:^|(?<=\}))\s*([^{}@]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        if (m[1].split(',').map(x => x.trim()).includes(selector)) return m[2];
    }
    return null;
}

console.log('\nSalida');

test('la regla de salida excluye modales con style inline y .active', () => {
    const b = body(OUT);
    assert.ok(b, 'falta la regla ' + OUT);
    assert.ok(/opacity\s*:\s*0\b/.test(b));
    assert.ok(/pointer-events\s*:\s*none/.test(b));
});

test('la transición incluye opacity y display con allow-discrete', () => {
    const b = body(OUT);
    assert.ok(/transition\s*:[^;]*opacity\s+0\.18s[^;]*display\s+0\.18s\s+allow-discrete/.test(b));
});

test('el contenido sale con transform y transición propia', () => {
    const b = body(OUT + ' .modal-content');
    assert.ok(b, 'falta la regla del contenido');
    assert.ok(/transform\s*:\s*translateY\(16px\)/.test(b));
    assert.ok(/transition\s*:\s*transform\s+0\.18s/.test(b));
});

test('en móvil (max-width: 768px) el bottom sheet baja al 100 %', () => {
    const at = css.search(/@media \(max-width: 768px\) \{\s*\.modal:not\(\.active\):not\(\[style\]\) \.modal-content/);
    assert.ok(at >= 0, 'falta el @media móvil de la salida');
    const inner = css.slice(css.indexOf('{', at) + 1);
    assert.ok(/translateY\(100%\)/.test(inner.slice(0, inner.indexOf('}'))));
});

console.log('\nApertura sin cambios');

test('.modal sigue oculto por defecto y .modal.active visible', () => {
    assert.ok(/display\s*:\s*none/.test(body('.modal')));
    assert.ok(/display\s*:\s*flex/.test(body('.modal.active')));
});

test('ningún JS abre un modal con otra clase que no sea .active (si no, la regla de salida lo ocultaría)', () => {
    const offenders = [];
    for (const f of fs.readdirSync(ROOT).filter(n => n.endsWith('.js'))) {
        fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
            if (/modal/i.test(line) && /classList\.(add|toggle)\('(open|show|visible|is-open|shown)'\)/.test(line)) {
                offenders.push(`${f}:${i + 1}`);
            }
        });
    }
    assert.deepStrictEqual(offenders, []);
});

console.log('\nExcepción: #wellnessModal');

test('#wellnessModal sigue abriéndose con style inline (por eso la regla excluye [style])', () => {
    assert.ok(/id="wellnessModal" class="modal modal--top" style="display:none"/.test(wellness));
    assert.ok(/modal\.style\.display\s*=\s*'flex'/.test(wellness));
    assert.ok(!/wellnessModal[^;]*classList\.(add|remove)\('active'\)/.test(wellness));
});

console.log('\nEntrada del fondo');

const BACKDROP_SEL = '#wellnessModal[style*="flex"]';

test('@keyframes modalBackdropIn anima solo background-color, sin opacity ni transform', () => {
    const m = /@keyframes\s+modalBackdropIn\s*\{([\s\S]*?\})\s*\}/.exec(css);
    assert.ok(m, 'falta @keyframes modalBackdropIn');
    assert.ok(/background-color\s*:/.test(m[1]), 'debe animar background-color');
    assert.ok(!/opacity|transform|filter/.test(m[1]), 'no debe tocar opacity, transform ni filter');
});

test('.modal.active y #wellnessModal usan modalBackdropIn, sin fill-mode', () => {
    const b = body(BACKDROP_SEL);
    assert.ok(b, 'falta la regla con ' + BACKDROP_SEL);
    assert.ok(/animation\s*:\s*modalBackdropIn\s+0?\.\d+s\b/.test(b));
    assert.ok(!/forwards|both|backwards|fill-mode/.test(b), 'sin fill-mode: al acabar vuelve al estado normal');
    const sels = css.match(/([^{}@]+)\{[^{}]*modalBackdropIn[^{}]*\}/)[1].split(',').map(x => x.trim());
    assert.deepStrictEqual(sels, ['.modal.active', BACKDROP_SEL]);
});

test('la regla de entrada nunca oculta ni transforma el modal', () => {
    assert.ok(!/display|opacity|visibility|transform|pointer-events/.test(body(BACKDROP_SEL)));
});

test('el selector de #wellnessModal casa con lo que escribe wellness.js (style.display = \'flex\')', () => {
    assert.ok(/style\*="flex"/.test(BACKDROP_SEL) && /modal\.style\.display\s*=\s*'flex'/.test(wellness));
});

test('va antes del bloque de movimiento reducido y de HEADER (que sigue siendo lo último)', () => {
    const raw = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const at = raw.indexOf('@keyframes modalBackdropIn');
    assert.ok(at > 0);
    assert.ok(at < raw.indexOf('/* Movimiento reducido: quien lo pide'), 'debe ir antes del bloque global de movimiento reducido');
    assert.ok(at < raw.indexOf('HEADER — «Tipográfico con latido»'));
});

test('el CSS tiene las llaves balanceadas', () => {
    assert.strictEqual((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
