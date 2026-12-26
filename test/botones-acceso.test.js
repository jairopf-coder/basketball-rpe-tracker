// test/botones-acceso.test.js
// Fase 9e: pantalla de acceso (login), cuestionario de la jugadora (wl-*) y vista de jugadora (player-view.js)
// migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/botones-acceso.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const auth = read('auth.js'), pv = read('player-view.js'), i18n = read('player-i18n.js'), css = read('styles.css'), html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}|[←→✕×]/u;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
const boton = (src, marca) => {
    const m = (src.match(/<button[^>]*>[\s\S]*?<\/button>/g) || []).find(b => b.includes(marca));
    assert.ok(m, 'no encuentro el botón ' + marca);
    return m;
};
const extract = (src, re) => { const m = re.exec(src); assert.ok(m, 'no encuentro ' + re); return m[0]; };

// DOM mínimo: elementos con atributos, innerHTML y .btn-label
function el(extra) {
    const attrs = {}, label = { textContent: 'ORIGINAL' };
    return Object.assign({ disabled: false, innerHTML: '', type: 'password', label, attrs,
        setAttribute(k, v) { attrs[k] = v; }, querySelector: s => (s === '.btn-label' ? label : null) }, extra);
}
function sandbox(elems) {
    const sb = { console, document: { getElementById: id => elems[id] || null },
        PlayerI18n: { t: k => ({ loginBtn: 'Entrar', loginBusy: 'Entrando…' }[k] || k) } };
    sb.window = sb;
    const ctx = vm.createContext(sb);
    vm.runInContext(require('./icon-helper')(), ctx);
    return ctx;
}

console.log('\nLogin (auth.js)');
test('Entrar: .btn-ui--primary con .btn-label, sin la clase antigua login-btn', () => {
    const b = boton(auth, 'id="login-btn"');
    assert.ok(/class="btn-ui btn-ui--primary btn-ui--lg"/.test(b) && b.includes('class="btn-label"') && !/class="login-btn"/.test(b));
});
test('el ojo lleva icono Tabler, aria-pressed y aria-label traducible, sin emoji', () => {
    const b = boton(auth, 'id="login-eye"');
    assert.ok(b.includes("Icon.html('eye')") && b.includes('aria-pressed="false"') && b.includes("t('loginShowPwd')") && !EMOJI.test(b));
});
test('_togglePassword alterna type, icono eye/eye-off y aria-pressed', () => {
    const input = el({ type: 'password' }), eye = el();
    const ctx = sandbox({ 'login-password': input, 'login-eye': eye });
    vm.runInContext('const AppAuth = {' + extract(auth, /_togglePassword\(\) \{[\s\S]*?\n    \},/).replace(/,$/, '') + '};', ctx);
    vm.runInContext('AppAuth._togglePassword()', ctx);
    assert.strictEqual(input.type, 'text');
    assert.ok(eye.innerHTML.includes('#ti-eye-off') && eye.attrs['aria-pressed'] === 'true');
    vm.runInContext('AppAuth._togglePassword()', ctx);
    assert.strictEqual(input.type, 'password');
    assert.ok(eye.innerHTML.includes('#ti-eye"') && eye.attrs['aria-pressed'] === 'false');
});
test('_setLoginBusy cambia solo el .btn-label y usa los textos del idioma', () => {
    const btn = el();
    const ctx = sandbox({ 'login-btn': btn });
    vm.runInContext('const AppAuth = {' + extract(auth, /_setLoginBusy\(busy\) \{[\s\S]*?\n    \},/).replace(/,$/, '') + '};', ctx);
    vm.runInContext('AppAuth._setLoginBusy(true)', ctx);
    assert.ok(btn.disabled && btn.label.textContent === 'Entrando…');
    vm.runInContext('AppAuth._setLoginBusy(false)', ctx);
    assert.ok(!btn.disabled && btn.label.textContent === 'Entrar');
});
test('handleLogin ya no escribe btn.textContent (destruiría el span)', () => {
    const fn = extract(auth, /async handleLogin\(\) \{[\s\S]*?\n    \},/);
    assert.ok(!/btn\.textContent/.test(fn) && (fn.match(/_setLoginBusy\(/g) || []).length === 2);
});

console.log('\nCuestionario de la jugadora (auth.js, wl-*)');
test('Enviar respuestas: primario con .btn-label', () => {
    const b = boton(auth, 'id="wl-submit-btn"');
    assert.ok(/class="btn-ui btn-ui--primary btn-ui--lg"/.test(b) && b.includes('class="btn-label"') && b.includes('disabled'));
});
test('Responder de nuevo y Cambiar mi contraseña: contorneados; contraseña con icono key y sin emoji', () => {
    assert.ok(/class="btn-ui"/.test(boton(auth, 'AppAuth.resetWellness()')));
    const b = boton(auth, 'showChangePasswordModal()');
    assert.ok(/class="btn-ui"/.test(b) && b.includes("Icon.html('key')") && !EMOJI.test(b));
});
test('Salir conserva wl-logout y cambia el emoji por el icono logout', () => {
    const b = boton(auth, 'AppAuth.logout()');
    assert.ok(/class="wl-logout"/.test(b) && b.includes("Icon.html('logout')") && !EMOJI.test(b));
});
test('_setWellnessBusy y resetWellness: texto de vuelta a "Enviar respuestas" y desactivado', () => {
    const btn = el();
    const ctx = sandbox({ 'wl-submit-btn': btn });
    vm.runInContext('const AppAuth = {' + extract(auth, /_setWellnessBusy\(busy\) \{[\s\S]*?\n    \},/).replace(/,$/, '') + '};', ctx);
    vm.runInContext('AppAuth._setWellnessBusy(true)', ctx);
    assert.ok(btn.disabled && btn.label.textContent === 'Enviando…');
    vm.runInContext('AppAuth._setWellnessBusy(false)', ctx);
    assert.ok(!btn.disabled && btn.label.textContent === 'Enviar respuestas');
    const reset = extract(auth, /resetWellness\(\) \{[\s\S]*?\n    \},/);
    assert.ok(reset.includes('_setWellnessBusy(false)') && /submit\.disabled = true/.test(reset));
});
test('submitWellness ya no escribe btn.textContent', () => {
    assert.ok(!/btn\.textContent/.test(extract(auth, /async submitWellness\(\) \{[\s\S]*?\n    \},/)));
});

console.log('\nVista de jugadora (player-view.js)');
test('Registrar y Registrar RPE: primarios con .btn-label, sin la clase pv-submit', () => {
    ['id="pv-submit-btn"', 'id="pv-rpe-submit-btn"'].forEach(m => {
        const b = boton(pv, m);
        assert.ok(/class="btn-ui btn-ui--primary btn-ui--lg"/.test(b) && b.includes('class="btn-label"') && !/class="[^"]*\bpv-submit\b/.test(b), m);
    });
});
test('Activar avisos: primario; Desactivar avisos conserva pv-push-link', () => {
    assert.ok(/class="btn-ui btn-ui--primary"/.test(boton(pv, '_onEnablePush()')));
    assert.ok(/class="pv-push-link"/.test(boton(pv, '_onDisablePush()')));
});
test('_setSubmitBusy usa .btn-label y los textos pvSaving / idleKey; ningún btn.textContent', () => {
    assert.ok(!/btn\.textContent/.test(pv));
    const btn = el();
    const ctx = sandbox({});
    ctx.PlayerI18n = { t: k => ({ pvSaving: 'Guardando…', pvSubmit: 'Registrar', rpeSubmit: 'Registrar RPE' }[k]) };
    vm.runInContext(extract(pv, /function _setSubmitBusy\(btn, busy, idleKey\) \{[\s\S]*?\n    \}/), ctx);
    ctx.b = btn;
    vm.runInContext("_setSubmitBusy(b, true, 'rpeSubmit')", ctx);
    assert.ok(btn.disabled && btn.label.textContent === 'Guardando…');
    vm.runInContext("_setSubmitBusy(b, false, 'rpeSubmit')", ctx);
    assert.ok(!btn.disabled && btn.label.textContent === 'Registrar RPE');
    vm.runInContext('_setSubmitBusy(null, true, "x")', ctx);   // sin botón no falla
});
test('Volver: un único helper con icono arrow-left; los cuatro usos pasan por él', () => {
    assert.ok(/function _backButton\(action\)/.test(pv) && pv.includes("Icon.html('arrow-left')"));
    assert.strictEqual((pv.match(/_backButton\('PlayerView\./g) || []).length, 4);
    assert.ok(!/<button class="pv-back-btn"/.test(pv.replace(/function _backButton[\s\S]*?\n    \}/, '')));
});
test('Salir de la jugadora y volver al panel de staff: icono Tabler, sin emoji ni flecha en el texto', () => {
    const a = boton(pv, 'PlayerView._onLogout()'), b = boton(pv, 'PlayerView.exitPreview()');
    assert.ok(a.includes("Icon.html('logout')") && b.includes("Icon.html('arrow-left')"));
    assert.ok(!EMOJI.test(a) && !EMOJI.test(b));
});
test('vista previa: banner con icono eye y sin 👁️ en pv-view', () => {
    assert.ok(pv.includes("pv-preview-banner\">${Icon.html('eye')}") && !/👁/.test(pv));
});
test('los tiles y emojis decorativos de la jugadora se quedan (🧘 🏃 ✅)', () => {
    ['🧘', '🏃', '✅'].forEach(e => assert.ok(pv.includes(e), e));
    ['pv-menu-btn', 'pv-type-btn', 'pv-scale-btn', 'pv-rpe-btn', 'pv-period-btn'].forEach(c => assert.ok(pv.includes(c), c));
});

console.log('\nTextos (player-i18n.js)');
test('pvLogout y backBtn sin emoji/flecha en los dos idiomas; loginBusy y loginShowPwd en ambos', () => {
    const lang = i18n.split(/\n\s*en:\s*\{/);
    assert.strictEqual(lang.length, 2, 'no separo es / en');
    lang.forEach((bloque, i) => {
        const idioma = i === 0 ? 'es' : 'en';
        ['pvLogout', 'backBtn'].forEach(k => {
            const m = bloque.match(new RegExp(k + ": '([^']*)'")); assert.ok(m, `${idioma}.${k}`);
            assert.ok(!EMOJI.test(m[1]), `${idioma}.${k} = ${m[1]}`);
        });
        ['loginBusy', 'loginShowPwd'].forEach(k => assert.ok(new RegExp(k + ": '").test(bloque), `${idioma}.${k}`));
    });
});

console.log('\nIconos y CSS');
test('todos los Icon.html(...) de auth.js y player-view.js existen en el sprite (incluido eye-off)', () => {
    assert.ok(symbols.has('eye-off'));
    [auth, pv].forEach(src => [...src.matchAll(/Icon\.html\('([a-z0-9-]+)'/g)].forEach(m => assert.ok(symbols.has(m[1].replace(/^ti-/, '')), m[1])));
});
test('el símbolo eye-off es el oficial de Tabler (3 trazos)', () => {
    const m = html.match(/<symbol id="ti-eye-off"[\s\S]*?<\/symbol>/);
    assert.ok(m && (m[0].match(/<path/g) || []).length === 3 && m[0].includes('M3 3l18 18'));
});
test('sin clases antiguas en JS ni CSS: login-btn, wl-submit, wl-btn-secondary, pv-submit, pv-push-btn', () => {
    ['login-btn"', 'wl-submit"', 'wl-btn-secondary', 'pv-submit"', 'pv-push-btn'].forEach(c => {
        assert.ok(!auth.includes(`class="${c}`) && !pv.includes(`class="${c}`), c + ' en JS');
    });
    [/\.login-btn\b/, /\.wl-submit\b/, /\.wl-btn-secondary\b/, /\.pv-submit\b/, /\.pv-push-btn\b/].forEach(re => assert.ok(!re.test(css), String(re) + ' en CSS'));
});
test('fase 11: los 4 envíos de la jugadora llevan btn-ui--lg y solo ellos', () => {
    [[auth, 'id="login-btn"'], [auth, 'id="wl-submit-btn"'], [pv, 'id="pv-submit-btn"'], [pv, 'id="pv-rpe-submit-btn"']].forEach(([src, id]) => {
        const i = src.indexOf(id);
        assert.ok(i > 0, id);
        const tag = src.slice(src.lastIndexOf('<button', i), src.indexOf('>', i));
        assert.ok(/btn-ui--primary btn-ui--lg/.test(tag), id + ' sin btn-ui--lg');
    });
    const usos = fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f) && f !== 'xlsx.mini.min.js' && !/^firebase-config/.test(f))
        .reduce((n, f) => n + (read(f).match(/btn-ui--lg/g) || []).length, 0);
    assert.strictEqual(usos, 4, 'btn-ui--lg debe usarse solo en los 4 envíos de la jugadora');
});
test('fase 11: .btn-ui--lg está definida después de la base .btn-ui y mide al menos 44 px', () => {
    const limpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const base = limpio.lastIndexOf('.btn-ui {');
    const lg = limpio.indexOf('.btn-ui--lg {');
    assert.ok(lg > base, 'la variante debe ir después de la base para ganarle por orden');
    const alto = /\.btn-ui--lg\s*\{[^}]*min-height:\s*(\d+)px/.exec(limpio);
    assert.ok(alto && Number(alto[1]) >= 44, 'min-height < 44 px');
});
test('styles.css: llaves balanceadas (sin comentarios)', () => {
    const limpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.strictEqual((limpio.match(/\{/g) || []).length, (limpio.match(/\}/g) || []).length);
});

console.log(`\n${passed} correctos, ${failed} fallidos`);
process.exit(failed ? 1 : 0);
