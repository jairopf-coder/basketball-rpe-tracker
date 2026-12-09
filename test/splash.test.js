// test/splash.test.js
// ============================================================
// Pantalla de carga (index.html + auth.js).
//
//   - #splash es el PRIMER hijo de <body> y tiene nombre accesible; el icono va oculto a los lectores.
//   - Su CSS es inline (<style id="splash-css">, antes de styles.css), no usa variables ni recursos externos y
//     sus colores coinciden con los del tema (--bg-app claro/oscuro y el naranja del header).
//   - Reglas de animación del proyecto: sin fill-mode, sin transform permanente (el estado base es el FINAL y las
//     animaciones solo definen de dónde parten, así que con movimiento reducido el icono se ve quieto).
//   - Queda por encima de todo (z-index mayor que cualquier otro del CSS).
//   - auth.js la retira con _hideSplash() al EMPEZAR a mostrar cada pantalla destino (login, app, jugadora).
//   - _hideSplash se comporta bien: fundido, retirada por transitionend o por temporizador, repetible y sin fallar
//     si no existe.
//
// Ejecutar con:  node test/splash.test.js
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
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const auth = fs.readFileSync(path.join(ROOT, 'auth.js'), 'utf8');

const styleMatch = /<style id="splash-css">([\s\S]*?)<\/style>/.exec(html);
const splashCss = styleMatch ? styleMatch[1].replace(/<!--[\s\S]*?-->/g, '') : '';
const rule = sel => {
    const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}');
    const m = re.exec(splashCss);
    return m ? m[1] : null;
};

console.log('\nMarcado (index.html)');

test('#splash es el primer elemento dentro de <body>', () => {
    const afterBody = html.slice(html.indexOf('<body>') + 6).replace(/<!--[\s\S]*?-->/g, '').trimStart();
    assert.ok(afterBody.startsWith('<div id="splash"'), 'lo primero del body no es #splash');
    assert.strictEqual((html.match(/id="splash"/g) || []).length, 1);
});

test('tiene nombre accesible y el icono está oculto a los lectores de pantalla', () => {
    const m = /<div id="splash"([^>]*)>([\s\S]*?)<\/div>/.exec(html);
    assert.ok(/role="progressbar"/.test(m[1]) && /aria-label="[^"]+"/.test(m[1]));
    assert.ok(/<svg[^>]*aria-hidden="true"/.test(m[2]));
});

test('no añade ningún <script> en línea (HTML y CSS puros)', () => {
    const block = html.slice(html.indexOf('<div id="splash"'), html.indexOf('<div id="app"'));
    assert.ok(!/<script/i.test(block));
});

console.log('\nCSS inline');

test('el <style id="splash-css"> va en el <head>, antes de styles.css', () => {
    const at = html.indexOf('<style id="splash-css">');
    assert.ok(at > 0 && at < html.indexOf('</head>'));
    assert.ok(at < html.indexOf('<link rel="stylesheet" href="styles.css">'));
});

test('es independiente: sin var(), @import ni url()', () => {
    assert.ok(splashCss.trim().length > 0);
    assert.ok(!/var\(|@import|url\(/.test(splashCss));
});

test('el fondo coincide con --bg-app en claro y en oscuro', () => {
    const light = /--bg-app:\s*(#[0-9a-f]{6})/i.exec(css)[1].toLowerCase();
    const dark = /\[data-theme="dark"\]\s*\{[^}]*?--bg-app:\s*(#[0-9a-f]{6})/i.exec(css)[1].toLowerCase();
    assert.ok(new RegExp('background:\\s*' + light, 'i').test(rule('#splash')), 'fondo claro distinto de --bg-app');
    assert.ok(new RegExp('background:\\s*' + dark, 'i').test(rule('[data-theme="dark"] #splash')), 'fondo oscuro distinto de --bg-app');
});

test('el naranja coincide con el del header (claro: .header-name-accent; oscuro: --primary)', () => {
    const light = /header h1 \.header-name-accent\s*\{\s*color:\s*(#[0-9a-f]{6})/i.exec(css)[1].toLowerCase();
    const dark = /--primary:\s*(#[0-9a-f]{6})/i.exec(css)[1].toLowerCase();
    assert.ok(new RegExp('color:\\s*' + light, 'i').test(rule('#splash svg')));
    assert.ok(new RegExp('color:\\s*' + dark, 'i').test(rule('[data-theme="dark"] #splash svg')));
});

test('z-index por encima de cualquier otro del CSS', () => {
    const own = Number(/z-index:\s*(\d+)/.exec(rule('#splash'))[1]);
    const others = [...css.matchAll(/z-index:\s*(\d+)/g)].map(m => Number(m[1]));
    assert.ok(own > Math.max(...others), `z-index ${own} no supera ${Math.max(...others)}`);
});

console.log('\nReglas de animación del proyecto');

test('sin fill-mode (ni forwards, ni both, ni backwards)', () => {
    assert.ok(!/forwards|both|backwards|fill-mode/.test(splashCss));
});

test('estado base final: el contenedor y el icono no llevan transform; el color base es el naranja', () => {
    assert.ok(!/transform/.test(rule('#splash')), '#splash no puede llevar transform (rompería position:fixed en hijos)');
    assert.ok(!/transform/.test(rule('#splash svg')), 'el icono parte sin transform: solo la animación lo escala');
    assert.ok(/color:\s*#d14500/i.test(rule('#splash svg')));
});

test('splashColor solo define el origen (from) y splashPulse vuelve a escala 1', () => {
    const c = /@keyframes splashColor\s*\{([\s\S]*?\})\s*\}/.exec(splashCss);
    assert.ok(c && /from\s*\{[^}]*color/.test(c[1]) && !/\bto\b|100%/.test(c[1]));
    const p = /@keyframes splashPulse\s*\{([\s\S]*?\})\s*\}/.exec(splashCss);
    assert.ok(p && /0%,\s*100%\s*\{\s*transform:\s*scale\(1\)/.test(p[1]));
});

test('el bloque global de movimiento reducido la cubre (duración mínima, 1 iteración, con !important)', () => {
    const raw = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    const blk = raw.slice(raw.indexOf('/* Movimiento reducido: quien lo pide'));
    assert.ok(/animation-duration:\s*0\.01ms\s*!important/.test(blk));
    assert.ok(/animation-iteration-count:\s*1\s*!important/.test(blk));
    assert.ok(/transition-duration:\s*0\.01ms\s*!important/.test(blk));
});

console.log('\nauth.js');

function methodSource(name) {
    const at = auth.indexOf('    ' + name + '(');
    assert.ok(at >= 0, 'no existe ' + name);
    const open = auth.indexOf('{', auth.indexOf(')', at));
    let depth = 0, i = open;
    for (; i < auth.length; i++) {
        if (auth[i] === '{') depth++;
        else if (auth[i] === '}' && --depth === 0) break;
    }
    return auth.slice(at, i + 1);
}

test('se llama al empezar a mostrar login, app (staff/fisio) y jugadora', () => {
    assert.ok(/showLoginScreen\(errorMsg\)\s*\{\s*this\._hideSplash\(\);/.test(auth), 'login');
    assert.ok(/role === 'staff' \|\| role === 'fisio'\) \{\s*this\._hideSplash\(\);/.test(auth), 'staff/fisio');
    assert.ok(/role === 'player'\) \{\s*this\._hideSplash\(\);/.test(auth), 'jugadora');
    assert.strictEqual((auth.match(/this\._hideSplash\(\)/g) || []).length, 3);
});

// ---- Simulación de _hideSplash con un DOM mínimo ----
function sandbox(existing = true) {
    const timers = [];
    const listeners = {};
    const classes = new Set();
    const el = {
        classList: { add: c => classes.add(c), contains: c => classes.has(c) },
        addEventListener: (ev, fn) => { listeners[ev] = (listeners[ev] || []).concat(fn); },
        removed: 0,
        remove() { this.removed++; },
    };
    const doc = { getElementById: id => (id === 'splash' && existing ? el : null) };
    const build = new Function('document', 'setTimeout', 'return {' + methodSource('_hideSplash') + '}');
    const obj = build(doc, (fn, ms) => timers.push({ fn, ms }));
    return { obj, el, classes, listeners, timers };
}

test('_hideSplash: añade .splash-out y se retira con transitionend', () => {
    const s = sandbox();
    s.obj._hideSplash();
    assert.ok(s.classes.has('splash-out'));
    assert.strictEqual(s.el.removed, 0, 'no debe quitarse al instante: tiene que desvanecerse');
    s.listeners.transitionend.forEach(fn => fn());
    assert.strictEqual(s.el.removed, 1);
});

test('_hideSplash: si transitionend no llega, un temporizador (≤ 600 ms) la retira', () => {
    const s = sandbox();
    s.obj._hideSplash();
    assert.strictEqual(s.timers.length, 1);
    assert.ok(s.timers[0].ms >= 250 && s.timers[0].ms <= 600, 'temporizador de ' + s.timers[0].ms + ' ms');
    s.timers[0].fn();
    assert.strictEqual(s.el.removed, 1);
});

test('_hideSplash: llamarla varias veces no repite nada', () => {
    const s = sandbox();
    s.obj._hideSplash(); s.obj._hideSplash(); s.obj._hideSplash();
    assert.strictEqual(s.timers.length, 1);
    assert.strictEqual((s.listeners.transitionend || []).length, 1);
});

test('_hideSplash: si #splash ya no existe, no falla ni hace nada', () => {
    const s = sandbox(false);
    assert.doesNotThrow(() => s.obj._hideSplash());
    assert.strictEqual(s.timers.length, 0);
});

test('el CSS de index.html tiene las llaves balanceadas', () => {
    assert.strictEqual((splashCss.match(/\{/g) || []).length, (splashCss.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
