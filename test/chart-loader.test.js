// ============================================================
//  test/chart-loader.test.js
//  Comprueba AppAuth._loadChart(): Chart.js se pide a demanda (solo staff/fisio).
//  Uso:  node test/chart-loader.test.js
// ============================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function entorno() {
    const etiquetas = [];
    const document = {
        addEventListener() {},
        getElementById: () => null,
        createElement: () => {
            const el = { removed: false, remove() { this.removed = true; } };
            return el;
        },
        head: { appendChild: el => etiquetas.push(el) }
    };
    const sandbox = {
        console, setTimeout, clearTimeout, document, firebase: {},
        sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        addEventListener() {}
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8') + '\n;this.AppAuth = AppAuth;', sandbox);
    return { AppAuth: sandbox.AppAuth, etiquetas, win: sandbox };
}

let n = 0, fallos = 0;
async function test(nombre, fn) {
    n++;
    try { await fn(); console.log('  ✅ ' + nombre); }
    catch (e) { fallos++; console.error('  ✗ ' + nombre + '\n    ' + e.message); }
}

(async () => {
    await test('si window.Chart ya existe no inyecta ninguna etiqueta', async () => {
        const { AppAuth, etiquetas, win } = entorno();
        win.Chart = function () {};
        await AppAuth._loadChart();
        assert.strictEqual(etiquetas.length, 0);
    });

    await test('inyecta UNA etiqueta con la URL de Chart.js 4.4.1 y resuelve al cargarse; dos llamadas comparten la promesa', async () => {
        const { AppAuth, etiquetas } = entorno();
        const p1 = AppAuth._loadChart();
        const p2 = AppAuth._loadChart();
        assert.strictEqual(etiquetas.length, 1, 'una sola etiqueta');
        assert.strictEqual(p1, p2, 'misma promesa');
        assert.ok(/^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/Chart\.js\/4\.4\.1\/chart\.umd\.min\.js$/.test(etiquetas[0].src), etiquetas[0].src);
        etiquetas[0].onload();
        await p1;
    });

    await test('si la descarga falla rechaza, retira la etiqueta y permite reintentar con otra', async () => {
        const { AppAuth, etiquetas } = entorno();
        const p = AppAuth._loadChart();
        etiquetas[0].onerror();
        await assert.rejects(p, /Chart\.js/);
        assert.ok(etiquetas[0].removed, 'etiqueta fallida retirada');
        const p2 = AppAuth._loadChart();
        assert.strictEqual(etiquetas.length, 2, 'reintento = etiqueta nueva');
        etiquetas[1].onload();
        await p2;
    });

    await test('auth.js espera a Chart.js solo para staff/fisio y ANTES de crear RPETracker', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
        const espera = src.indexOf("await this._loadChart()");
        const crea = src.indexOf('new RPETracker()');
        assert.ok(espera > 0 && crea > espera, 'el await va antes de new RPETracker()');
        const guarda = src.slice(src.lastIndexOf('if (', espera), espera);
        assert.ok(/role === 'staff' \|\| role === 'fisio'/.test(guarda), 'condicionado a staff/fisio: ' + guarda.trim());
    });

    console.log('\n' + (n - fallos) + ' OK, ' + fallos + ' fallos');
    process.exit(fallos ? 1 : 0);
})();
