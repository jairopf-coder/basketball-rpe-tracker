// test/dialogos-botones.test.js
// Fase 9a: diálogos globales (AppConfirm, AppAlert, AppPrompt) y gestor de plantillas migrados a Tabler + .btn-ui.
// Ejecutar con:  node test/dialogos-botones.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SEC = read('security.js');
const UI = read('ui-helpers.js');
const html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));

let passed = 0, failed = 0;
const pending = [];
function test(name, fn) { pending.push({ name, fn }); }

// ── DOM mínimo: registra los elementos con id que aparecen en el innerHTML de cada modal ──
function crearEntorno() {
    const registro = new Map();     // id → elemento falso
    const modales = [];
    function elemento(id, html) {
        const el = {
            id, disabled: false, style: {}, value: '', focused: false, handlers: {},
            addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); },
            focus() { this.focused = true; },
            remove() { quitar(this); },
            setAttribute() {}, classList: { add() {}, remove() {} },
            html
        };
        return el;
    }
    function indexar(modal) {
        const re = /<(\w+)[^>]*\sid="([^"]+)"[^>]*>/g;
        let m;
        while ((m = re.exec(modal.innerHTML))) {
            const tag = m[0];
            const el = elemento(m[2], tag);
            el.tag = tag;
            el.modal = modal;
            registro.set(m[2], el);
            modal._ids.push(m[2]);
        }
    }
    function quitar(el) {
        if (el._ids) el._ids.forEach(i => registro.delete(i));
        if (el.id) registro.delete(el.id);
        const k = modales.indexOf(el); if (k >= 0) modales.splice(k, 1);
    }
    const document = {
        body: { appendChild(modal) { modal._ids = []; modales.push(modal); registro.set(modal.id, modal); indexar(modal); } },
        createElement() { return { _ids: [], style: {}, setAttribute() {}, addEventListener(t, fn) { (this.handlers = this.handlers || {})[t] = fn; }, remove() { quitar(this); }, classList: { add() {}, remove() {} } }; },
        getElementById: id => registro.get(id) || null,
        addEventListener() {}, removeEventListener() {}
    };
    const ctx = vm.createContext({ window: {}, document, console, setTimeout: fn => 0, clearTimeout() {} });
    vm.runInContext(SEC + '\n;globalThis.__d = { AppConfirm, AppAlert, AppPrompt };', ctx);
    return { ...ctx.__d, document, registro, modales };
}

console.log('\nAppConfirm / AppAlert / AppPrompt');

test('AppConfirm normal: Cancelar .btn-ui y Aceptar .btn-ui--primary, con los ids de siempre', () => {
    const e = crearEntorno();
    e.AppConfirm.show({ title: 'T', message: 'M', confirmText: 'Guardar' });
    const ok = e.registro.get('appConfirmOk'), cancel = e.registro.get('appConfirmCancel');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(ok.tag), ok.tag);
    assert.ok(/class="btn-ui"/.test(cancel.tag), cancel.tag);
    assert.ok(!/btn-danger|btn-primary|btn-secondary/.test(ok.tag + cancel.tag));
});

test('AppConfirm danger: Aceptar .btn-ui--danger', () => {
    const e = crearEntorno();
    e.AppConfirm.show({ title: 'T', message: 'M', confirmText: 'Eliminar', danger: true });
    assert.ok(/class="btn-ui btn-ui--danger"/.test(e.registro.get('appConfirmOk').tag));
});

test('AppConfirm con requireText: Aceptar nace deshabilitado, se habilita al escribir el texto y no usa opacity inline', () => {
    const e = crearEntorno();
    e.AppConfirm.show({ title: 'T', message: 'M', confirmText: 'Borrar', danger: true, requireText: 'BORRAR TODO' });
    const ok = e.registro.get('appConfirmOk'), input = e.registro.get('appConfirmInput');
    assert.strictEqual(ok.disabled, true);
    input.value = 'borrar'; input.handlers.input[0]();
    assert.strictEqual(ok.disabled, true, 'texto incompleto');
    input.value = 'Borrar Todo'; input.handlers.input[0]();
    assert.strictEqual(ok.disabled, false, 'texto correcto (sin importar mayúsculas)');
    input.value = 'borrar'; input.handlers.input[0]();
    assert.strictEqual(ok.disabled, true, 'vuelve a bloquearse');
    assert.strictEqual(ok.style.opacity, undefined, 'la opacidad la pone .btn-ui:disabled');
});

test('AppConfirm resuelve true al aceptar y false al cancelar', async () => {
    const e = crearEntorno();
    const p1 = e.AppConfirm.show({ title: 'T', message: 'M' });
    e.registro.get('appConfirmOk').handlers.click[0]();
    assert.strictEqual(await p1, true);
    const p2 = e.AppConfirm.show({ title: 'T', message: 'M' });
    e.registro.get('appConfirmCancel').handlers.click[0]();
    assert.strictEqual(await p2, false);
});

test('AppConfirm con requireText: pulsar Aceptar sin texto correcto no resuelve', async () => {
    const e = crearEntorno();
    let resuelto = null;
    e.AppConfirm.show({ title: 'T', message: 'M', requireText: 'ANA' }).then(v => { resuelto = v; });
    e.registro.get('appConfirmOk').handlers.click[0]();
    await Promise.resolve();
    assert.strictEqual(resuelto, null);
});

test('AppAlert: Aceptar naranja con id appAlertOk', () => {
    const e = crearEntorno();
    e.AppAlert.show('Hola');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(e.registro.get('appAlertOk').tag));
});

test('AppPrompt: Cancelar contorneado y Aceptar naranja con sus ids', () => {
    const e = crearEntorno();
    e.AppPrompt.show('Nombre:', 'x');
    assert.ok(/class="btn-ui"/.test(e.registro.get('appPromptCancel').tag));
    assert.ok(/class="btn-ui btn-ui--primary"/.test(e.registro.get('appPromptOk').tag));
});

test('security.js ya no tiene clases de botón antiguas', () => {
    assert.ok(!/btn-primary|btn-secondary|btn-danger/.test(SEC));
});

console.log('\nGestor de plantillas');

test('ui-helpers.js: sin clases antiguas ni emojis en botones', () => {
    assert.ok(!/btn-primary|btn-secondary|btn-danger/.test(UI));
    const botones = UI.match(/<button[\s\S]*?<\/button>/g) || [];
    botones.filter(b => b.includes('btn-ui')).forEach(b => {
        assert.ok(!/\p{Extended_Pictographic}/u.test(b.replace(/\$\{[^}]*\}/g, '')), b);
    });
});

test('ui-helpers.js: Usar con check; eliminar rojo con trash y aria-label; crear naranja con plus', () => {
    assert.ok(/class="btn-ui btn-ui--sm">\s*\$\{Icon\.html\('check'\)\}Usar/.test(UI));
    assert.ok(/btn-ui btn-ui--sm btn-ui--icon btn-ui--danger"[^>]*aria-label="Eliminar plantilla">\s*\$\{Icon\.html\('trash'\)\}/.test(UI));
    assert.ok(/class="btn-ui btn-ui--primary"[^>]*>\s*\$\{Icon\.html\('plus'\)\}Crear nueva plantilla/.test(UI));
});

test('ui-helpers.js: «Usar plantilla» de la sesión usa innerHTML con icono (no textContent)', () => {
    assert.ok(/templateBtn\.className = 'btn-ui';/.test(UI));
    assert.ok(/templateBtn\.innerHTML = Icon\.html\('clipboard-list'\) \+ 'Usar plantilla';/.test(UI));
    assert.ok(!/templateBtn\.textContent/.test(UI));
});

test('los iconos usados existen en el sprite', () => {
    ['check', 'trash', 'plus', 'clipboard-list'].forEach(i => assert.ok(symbols.has(i), i));
    [...UI.matchAll(/Icon\.html\('([a-z0-9-]+)'/g)].forEach(m => assert.ok(symbols.has(m[1]), m[1]));
});

test('gestor de plantillas: el HTML real se genera con icono y con una plantilla de ejemplo', () => {
    const ctx = vm.createContext({
        console, AppReady: { dom() {} }, trapFocus: () => () => {},
        esc: s => String(s == null ? '' : s),
        document: { getElementById: () => null, body: { appendChild(m) { ctx.__modal = m; } },
            createElement: () => ({ setAttribute() {}, addEventListener() {}, remove() {} }) },
        RPETracker: function () {}
    });
    vm.runInContext(require('./icon-helper')(), ctx);
    vm.runInContext(UI, ctx, { filename: 'ui-helpers.js' });
    const t = new ctx.RPETracker();
    t.templates = [{ id: 't1', name: 'Táctico', rpe: 6, duration: 90, type: 'training', timeOfDay: 'morning' }];
    t.showTemplateManager();
    const h = ctx.__modal.innerHTML;
    assert.ok(h.includes('#ti-check') && h.includes('#ti-trash') && h.includes('#ti-plus'));
    assert.ok(h.includes('Táctico'));
    assert.ok(!/btn-secondary|btn-danger"|btn-primary/.test(h));
});

(async () => {
    for (const { name, fn } of pending) {
        try { await fn(); console.log(`  ✅ ${name}`); passed++; }
        catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
    }
    console.log(`\n${passed} pasan, ${failed} fallan`);
    process.exit(failed ? 1 : 0);
})();
