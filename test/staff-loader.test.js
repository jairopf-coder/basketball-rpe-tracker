// ============================================================
//  test/staff-loader.test.js
//  Paquete de staff a demanda: AppAuth._loadStaffBundle() y AppReady (store.js).
//  Uso:  node test/staff-loader.test.js
// ============================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function entornoAuth(meta) {
    const etiquetas = [];
    const document = {
        addEventListener() {}, getElementById: () => null,
        querySelector: sel => (sel === 'meta[name="staff-bundle"]' && meta ? { getAttribute: () => meta } : null),
        createElement: () => ({ removed: false, remove() { this.removed = true; } }),
        head: { appendChild: el => etiquetas.push(el) }
    };
    const sb = { console, setTimeout, clearTimeout, document, firebase: {}, sessionStorage: { getItem() { return null; } }, addEventListener() {} };
    sb.window = sb;
    vm.createContext(sb);
    vm.runInContext(read('auth.js') + '\n;this.AppAuth = AppAuth;', sb);
    return { AppAuth: sb.AppAuth, etiquetas, sb };
}

function entornoReady(readyState) {
    const eventos = [];
    const document = { readyState, addEventListener: ev => eventos.push('doc:' + ev) };
    const sb = { document, addEventListener: ev => eventos.push('win:' + ev) };
    sb.window = sb;
    vm.createContext(sb);
    vm.runInContext(read('store.js') + '\n;this.AppReady = AppReady;', sb);
    return { AppReady: sb.AppReady, eventos };
}

let n = 0, fallos = 0;
async function test(nombre, fn) {
    n++;
    try { await fn(); console.log('  ✅ ' + nombre); }
    catch (e) { fallos++; console.error('  ✗ ' + nombre + '\n    ' + e.message); }
}

(async () => {
    await test('si RPETracker ya existe (página sin compilar) no inyecta nada', async () => {
        const { AppAuth, etiquetas, sb } = entornoAuth(null);
        vm.runInContext('class RPETracker {}', sb);
        await AppAuth._loadStaffBundle();
        assert.strictEqual(etiquetas.length, 0);
    });

    await test('sin meta y sin RPETracker rechaza (no se queda esperando)', async () => {
        const { AppAuth } = entornoAuth(null);
        await assert.rejects(AppAuth._loadStaffBundle(), /paquete de staff/);
    });

    await test('inyecta UNA etiqueta con la URL de la meta; dos llamadas comparten promesa', async () => {
        const { AppAuth, etiquetas } = entornoAuth('app-staff.min.js?v=v9');
        const p1 = AppAuth._loadStaffBundle(), p2 = AppAuth._loadStaffBundle();
        assert.strictEqual(etiquetas.length, 1);
        assert.strictEqual(p1, p2);
        assert.strictEqual(etiquetas[0].src, 'app-staff.min.js?v=v9');
        etiquetas[0].onload();
        await p1;
    });

    await test('si falla la descarga rechaza, retira la etiqueta y permite reintentar', async () => {
        const { AppAuth, etiquetas } = entornoAuth('app-staff.min.js?v=v9');
        const p = AppAuth._loadStaffBundle();
        etiquetas[0].onerror();
        await assert.rejects(p, /paquete de staff/);
        assert.ok(etiquetas[0].removed);
        const p2 = AppAuth._loadStaffBundle();
        assert.strictEqual(etiquetas.length, 2);
        etiquetas[1].onload();
        await p2;
    });

    await test('auth.js: el paquete se pide solo a staff/fisio, ANTES de crear RPETracker; las jugadoras no lo piden; BottomNav.init una sola vez', () => {
        const src = read('auth.js');
        const pide = src.indexOf('this._loadStaffBundle()', src.indexOf('onAuthStateChanged'));
        const crea = src.indexOf('new RPETracker()');
        assert.ok(pide > 0 && crea > pide);
        assert.ok(/role === 'staff' \|\| role === 'fisio'/.test(src.slice(src.lastIndexOf('if (', pide), pide)));
        const rama = src.slice(src.indexOf("else if (role === 'player')"), src.indexOf("await window.firebaseAuth.signOut();", src.indexOf("else if (role === 'player')")));
        assert.ok(!/_loadStaffBundle|RPETracker/.test(rama), 'la rama de jugadora no usa código de staff');
        const init = src.indexOf('BottomNav.init()');
        assert.ok(init > 0 && init < crea && src.indexOf('_navInit') > 0);
        assert.ok(!/DOMContentLoaded[^\n]*BottomNav\.init/.test(read('index.html')), 'index.html ya no lo llama');
    });

    await test('AppReady.dom / load: inmediato si la página ya está lista; con la página cargando, espera al evento', () => {
        let e = entornoReady('complete'), llamadas = 0;
        e.AppReady.dom(() => llamadas++); e.AppReady.load(() => llamadas++);
        assert.strictEqual(llamadas, 2); assert.deepStrictEqual(e.eventos, []);
        e = entornoReady('loading'); llamadas = 0;
        e.AppReady.dom(() => llamadas++); e.AppReady.load(() => llamadas++);
        assert.strictEqual(llamadas, 0); assert.deepStrictEqual(e.eventos, ['doc:DOMContentLoaded', 'win:load']);
        e = entornoReady('interactive'); llamadas = 0;
        e.AppReady.load(() => llamadas++);
        assert.deepStrictEqual(e.eventos, ['win:load'], 'interactive aún no es load');
        e.AppReady.dom(() => llamadas++);
        assert.strictEqual(llamadas, 1);
    });

    await test('los scripts de staff no registran DOMContentLoaded/load a mano (solo con AppReady)', () => {
        const html = read('index.html');
        const bodyTags = [...html.slice(html.indexOf('</div>\n\n    <script src="chart.js">')).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
        const staff = bodyTags.filter(f => !['player-i18n.js', 'player-view.js', 'auth.js'].includes(f));
        assert.ok(staff.length > 30);
        staff.forEach(f => assert.ok(!/addEventListener\(\s*['"](DOMContentLoaded|load)['"]/.test(read(f)), f + ' registra un evento que en la web compilada nunca llegaría'));
    });

    console.log('\n' + (n - fallos) + ' OK, ' + fallos + ' fallos');
    process.exit(fallos ? 1 : 0);
})();
