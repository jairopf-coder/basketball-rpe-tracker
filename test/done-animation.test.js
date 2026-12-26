// test/done-animation.test.js
// ============================================================
// Confirmación animada al enviar wellness / RPE (player-view.js + styles.css).
//
//   - Las pantallas "hecho" llevan la clase pv-anim SOLO justo al enviar; al reabrir la pantalla,
//     al cambiar de idioma o si ya se respondió hoy se pintan sin animar.
//   - _onSubmitRpe pinta la pantalla con animación; _render (repintado) no.
//   - El CSS define la animación con sus keyframes, sin fill-mode forwards/both (no deja transform).
//
// Ejecutar con:  node test/done-animation.test.js
// ============================================================

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}`); console.log(`     ${err.message}`); failed++; }
}

const ROOT = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(ROOT, 'player-view.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Código de una función por su cabecera, con llaves balanceadas (los template literals no llevan llaves sueltas aquí)
function fnSource(header) {
    const start = js.indexOf(header);
    assert.ok(start >= 0, 'no existe ' + header);
    let i = js.indexOf('{', start), depth = 0;
    for (; i < js.length; i++) {
        if (js[i] === '{') depth++;
        else if (js[i] === '}' && --depth === 0) return js.slice(start, i + 1);
    }
    throw new Error('llaves sin cerrar en ' + header);
}

// Ejecuta una función de pantalla "hecho" con un DOM mínimo y devuelve el HTML pintado
function render(header, call) {
    const screen = { innerHTML: '' };
    const ctx = vm.createContext({
        _screenEl: screen,
        _shell: html => html,
        _esc: s => s,
        _backButton: () => '',
        _isPending: () => false, _getUid: () => 'u1', _today: () => '2026-12-26',
        _wellnessState: { date: '2026-12-26' }, _rpeState: { date: '2026-12-26', sessionType: 'match' },
        PlayerI18n: { t: k => k },
    });
    vm.runInContext(`${fnSource(header)}\n${call};`, ctx);
    return screen.innerHTML;
}

const count = (html, cls) => (html.match(new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"`, 'g')) || []).length;
const animated = html => (html.match(/pv-anim/g) || []).length;

console.log('\nPantalla "hecho" del wellness');

test('al enviar (justSubmitted = true) el icono, el título y el subtítulo llevan pv-anim', () => {
    const html = render('function _renderWellnessDone(justSubmitted)', '_renderWellnessDone(true)');
    assert.strictEqual(animated(html), 3);
    assert.ok(/pv-done-icon pv-anim/.test(html) && /pv-done-title pv-anim/.test(html) && /pv-done-sub pv-anim/.test(html));
});

test('"ya enviado" (justSubmitted = false) se pinta sin animar', () => {
    const html = render('function _renderWellnessDone(justSubmitted)', '_renderWellnessDone(false)');
    assert.strictEqual(animated(html), 0);
    assert.strictEqual(count(html, 'pv-done-icon'), 1);
});

console.log('\nPantalla "hecho" del RPE');

test('al enviar (true) lleva pv-anim en icono, título y subtítulo', () => {
    const html = render('function _renderRpeDone(justSubmitted)', '_renderRpeDone(true)');
    assert.strictEqual(animated(html), 3);
});

test('un repintado sin argumento (cambio de idioma) no anima', () => {
    const html = render('function _renderRpeDone(justSubmitted)', '_renderRpeDone()');
    assert.strictEqual(animated(html), 0);
    assert.ok(html.includes('backToMenuBtn'), 'el botón de volver sigue ahí');
});

test('_onSubmitRpe anima y _render() repinta sin animar', () => {
    const submit = fnSource('async function _onSubmitRpe()');
    assert.ok(/_renderRpeDone\(true\)/.test(submit));
    const render_ = fnSource('function _render()');
    assert.ok(/_renderRpeDone\(\)/.test(render_));
    assert.ok(/_renderWellnessDone\(false\)/.test(render_));
});

test('_onSubmitWellness anima al enviar', () => {
    assert.ok(/_renderWellnessDone\(true\)/.test(fnSource('async function _onSubmitWellness()')));
});

console.log('\nCSS');

function ruleBody(selectorStart) {
    const i = css.indexOf(selectorStart);
    assert.ok(i >= 0, 'no existe ' + selectorStart);
    return css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
}

test('las tres animaciones existen y no usan forwards/both', () => {
    for (const sel of ['.pv-done-icon.pv-anim', '.pv-done-title.pv-anim']) {
        const b = ruleBody(sel);
        assert.ok(/animation\s*:/.test(b), sel + ' sin animation');
        assert.ok(!/forwards|both/.test(b), sel + ' no debe usar forwards/both');
    }
    assert.ok(/pv-done-sub\.pv-anim/.test(css));
});

test('los keyframes pvDonePop y pvDoneIn existen y terminan en transform: none', () => {
    for (const name of ['pvDonePop', 'pvDoneIn']) {
        const i = css.indexOf('@keyframes ' + name);
        assert.ok(i >= 0, 'falta @keyframes ' + name);
        const end = css.indexOf('}\n}', i);
        const body = css.slice(i, end);
        assert.ok(/to\s*\{[^}]*transform\s*:\s*none/.test(body), name + ' debe acabar en transform: none');
    }
});

test('el título y el subtítulo esperan (delay) con backwards para no verse antes de tiempo', () => {
    const b = ruleBody('.pv-done-sub.pv-anim');
    assert.ok(/backwards/.test(b) && /0\.15s/.test(b));
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
