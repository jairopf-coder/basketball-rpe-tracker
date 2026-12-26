// test/screen-transition.test.js
// ============================================================
// Transición entre pantallas de la vista de jugadora (player-view.js + styles.css).
//
//   - Navegar (_goMenu, _goWellness, _goRpeType, _selectRpeType) deja la clase pv-screen-in
//     en el contenedor de la pantalla recién pintada.
//   - Repintar (_render, cambio de idioma, refresco por datos) NO la añade: el contenedor es
//     nuevo y sin clase, así no hay parpadeo cada vez que llegan datos de Firebase.
//   - El CSS reutiliza el keyframe viewFadeIn, sin fill-mode forwards/both.
//
// Ejecutar con:  node test/screen-transition.test.js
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

// Código de una función por su cabecera, con llaves balanceadas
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

// Sandbox con un _render() de mentira que, como el real (innerHTML), crea un contenedor NUEVO sin clases.
function sandbox() {
    const mkContainer = () => { const set = new Set(); return { classList: { add: c => set.add(c), has: c => set.has(c) } }; };
    const state = { renders: 0 };
    const screen = { firstElementChild: mkContainer() };
    const ctx = vm.createContext({
        _screenEl: screen, _view: 'menu', _rpeState: {}, _today: () => '2026-12-08',
        _emptyRpe: () => ({ value: 0 }), _emptyWellness: () => ({}),
        PlayerI18n: { setLang() {} },
        _render() { state.renders++; screen.firstElementChild = mkContainer(); },
    });
    const code = ['function _animateScreen()', 'function _goMenu()', 'function _goWellness()', 'function _goRpeType()',
        'function _selectRpeType(type)', 'function _onLangChange(lang)'].map(fnSource).join('\n');
    vm.runInContext(code, ctx);
    return { ctx, screen, state };
}
const animated = s => s.screen.firstElementChild.classList.has('pv-screen-in');

console.log('\nNavegar anima');

for (const [name, call] of [['_goMenu', '_goMenu()'], ['_goWellness', '_goWellness()'], ['_goRpeType', '_goRpeType()'],
    ['_selectRpeType', "_selectRpeType('training')"]]) {
    test(`${name} repinta y marca el contenedor nuevo con pv-screen-in`, () => {
        const s = sandbox();
        vm.runInContext(call, s.ctx);
        assert.strictEqual(s.state.renders, 1);
        assert.ok(animated(s));
    });
}

test('_selectRpeType conserva su lógica (tipo, valor a 0 y vista rpeValue)', () => {
    const s = sandbox();
    vm.runInContext("_rpeState.value = 7; _selectRpeType('match')", s.ctx);
    assert.strictEqual(vm.runInContext('_rpeState.sessionType', s.ctx), 'match');
    assert.strictEqual(vm.runInContext('_rpeState.value', s.ctx), 0);
    assert.strictEqual(vm.runInContext('_view', s.ctx), 'rpeValue');
});

console.log('\nRepintar no anima');

test('_render() directo (datos de Firebase, notificaciones) no deja pv-screen-in', () => {
    const s = sandbox();
    vm.runInContext('_goWellness()', s.ctx);
    vm.runInContext('_render()', s.ctx);
    assert.ok(!animated(s));
});

test('_onLangChange repinta sin animar', () => {
    const s = sandbox();
    vm.runInContext("_onLangChange('en')", s.ctx);
    assert.strictEqual(s.state.renders, 1);
    assert.ok(!animated(s));
});

test('sin pantalla montada, navegar no rompe', () => {
    const s = sandbox();
    vm.runInContext('_screenEl = null; _animateScreen()', s.ctx);
});

test('en player-view.js solo las funciones de navegación llaman a _animateScreen', () => {
    const calls = (js.match(/_animateScreen\(\)/g) || []).length;
    // 1 definición + 4 llamadas (_goMenu, _goWellness, _goRpeType, _selectRpeType)
    assert.strictEqual(calls, 5);
    assert.ok(!/_animateScreen\(\)/.test(fnSource('function _render()')));
    assert.ok(!/_animateScreen\(\)/.test(fnSource('function _onLangChange(lang)')));
});

console.log('\nCSS');

test('.pv-screen-in reutiliza viewFadeIn sin forwards/both y ese keyframe existe', () => {
    const m = css.match(/\.pv-screen-in\s*\{([^}]*)\}/);
    assert.ok(m, 'falta .pv-screen-in');
    assert.ok(/animation\s*:\s*viewFadeIn\s/.test(m[1]));
    assert.ok(!/forwards|both/.test(m[1]));
    assert.ok(/@keyframes viewFadeIn\s*\{/.test(css));
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
