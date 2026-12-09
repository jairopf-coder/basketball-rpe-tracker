// test/hover-touch.test.js
// ============================================================
// :hover que mueven o escalan solo con ratón (styles.css y CSS inyectado desde JS).
//
//   En iPhone/iPad un :hover se queda "pegado" tras pulsar. Los que mueven o escalan elementos
//   (transform / scale / translate / rotate) deben ir dentro de @media (hover: hover).
//   Los :hover que solo cambian color, fondo o borde no se tocan.
//
//   - Ninguna regla :hover con transform queda fuera de @media (hover: hover) en styles.css.
//   - Lo mismo para el CSS escrito dentro de los .js (p. ej. wellness.js) y en index.html.
//   - El bloque de feedback al pulsar (:active) sigue DESPUÉS de esos :hover (si no, dejaría de ganarles).
//   - El CSS tiene las llaves balanceadas.
//
// Ejecutar con:  node test/hover-touch.test.js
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
const raw = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
// Comentarios sustituidos por espacios: las posiciones no cambian
const css = raw.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));

const MOVES = /transform|scale|translate|rotate/;
const HOVER_MEDIA = /^@media\s*\(\s*hover\s*:\s*hover\s*\)$/;

// Reglas con su contexto de @-reglas: { selector, body, ctx: ['@media ...'], at }
function parseRules(text) {
    const out = [], stack = [];
    let selStart = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '{') { stack.push({ sel: text.slice(selStart, i).trim().replace(/\s+/g, ' '), open: i }); selStart = i + 1; }
        else if (c === '}') {
            const top = stack.pop();
            if (top && !top.sel.startsWith('@')) {
                out.push({ selector: top.sel, body: text.slice(top.open + 1, i), ctx: stack.map(s => s.sel), at: top.open });
            }
            selStart = i + 1;
        } else if (c === ';' && !stack.length) selStart = i + 1;
    }
    return out;
}

const rules = parseRules(css);
const hoverMoving = rules.filter(r => r.selector.includes(':hover') && MOVES.test(r.body));

console.log('\nstyles.css');

test('hay :hover con transform que comprobar (el análisis no está vacío)', () => {
    assert.ok(hoverMoving.length >= 17, `solo se encontraron ${hoverMoving.length}`);
});

test('ningún :hover con transform queda fuera de @media (hover: hover)', () => {
    const bad = hoverMoving.filter(r => !r.ctx.some(c => HOVER_MEDIA.test(c))).map(r => r.selector);
    assert.deepStrictEqual(bad, []);
});

test('el @media (hover: hover) solo envuelve reglas :hover', () => {
    const bad = rules.filter(r => r.ctx.some(c => HOVER_MEDIA.test(c)) && !r.selector.includes(':hover')).map(r => r.selector);
    assert.deepStrictEqual(bad, []);
});

test('el feedback al pulsar (:active) sigue después de todos esos :hover', () => {
    const lastHover = Math.max(...hoverMoving.map(r => r.at));
    const active = rules.find(r => r.selector.includes('.btn-primary:active:not(:disabled)'));
    assert.ok(active, 'no se encontró la regla .btn-primary:active');
    assert.ok(active.at > lastHover, 'el bloque :active quedó antes de algún :hover con transform');
});

console.log('\nCSS dentro de .js e index.html');

test('ningún :hover con transform escrito en un .js o en index.html queda fuera de (hover: hover)', () => {
    const files = fs.readdirSync(ROOT).filter(n => n.endsWith('.js') || n === 'index.html');
    const bad = [];
    for (const f of files) {
        fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
            if (/:hover[^{]*\{[^}]*(transform|scale\(|translate)/.test(line) && !/@media\s*\(\s*hover\s*:\s*hover\s*\)/.test(line)) {
                bad.push(`${f}:${i + 1}`);
            }
        });
    }
    assert.deepStrictEqual(bad, []);
});

test('el chip de wellness.js conserva su hover envuelto', () => {
    const w = fs.readFileSync(path.join(ROOT, 'wellness.js'), 'utf8');
    assert.ok(/@media\s*\(hover:\s*hover\)\s*\{\s*\.wellness-range-chip:hover\s*\{[^}]*scale\(1\.04\)/.test(w));
});

test('el CSS tiene las llaves balanceadas', () => {
    assert.strictEqual((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
