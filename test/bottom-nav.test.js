// test/bottom-nav.test.js
// Navegación inferior del iPhone: barra Inicio · Carga · Salud · Más + un cajón por botón.
//   A) Lógica     — el NavMenu REAL (app.js) y el BottomNav REAL (index.html) sobre un DOM mínimo
//   B) Estructura — app.js, index.html y styles.css (geometría de la barra, cajón, solo móvil)
// Ejecutar con:  node test/bottom-nav.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }
// Los objetos creados DENTRO del sandbox (vm) pertenecen a otro "realm": se normalizan antes de compararlos
const J = x => JSON.parse(JSON.stringify(x));

const html = read('index.html');
const appJs = read('app.js');
const css = read('styles.css');

// ── Código real extraído de los archivos ─────────────────────────────
const bnStart = html.lastIndexOf('<script>', html.indexOf('const BN_TAB_GROUPS')) + '<script>'.length;
const BN_CODE = html.slice(bnStart, html.indexOf('</script>', bnStart));
const navStart = appJs.indexOf('const NavMenu = {');
const NAV_CODE = appJs.slice(navStart, appJs.indexOf('\n};', navStart) + 3);

// ── DOM mínimo: solo lo que usa BottomNav ────────────────────────────
function makeEl(init = {}) {
    const cls = new Set(init.cls || []);
    return {
        dataset: init.dataset || {}, attrs: Object.assign({}, init.attrs), style: {}, innerHTML: '', textContent: '',
        hidden: !!init.hidden, focused: 0,
        classList: {
            add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
            toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; },
        },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        removeAttribute(k) { delete this.attrs[k]; },
        addEventListener() {},
        focus() { this.focused++; },
    };
}

function loadBottomNav() {
    const els = {
        bnMoreMenu: makeEl({ attrs: { 'aria-hidden': 'true' } }), bnMoreOverlay: makeEl(), bottomNav: makeEl(),
        bnMoreBody: makeEl(), bnMoreTitle: makeEl(), dashboardFab: makeEl(),
        bnIndicator: makeEl(),
        bnMoreBtn: makeEl({ dataset: { bnGroup: 'more' }, attrs: { 'aria-expanded': 'false' } }),
    };
    const btns = [
        makeEl({ dataset: { bnGroup: 'dashboard' }, cls: ['active'], attrs: { 'aria-current': 'page' } }),
        makeEl({ dataset: { bnGroup: 'carga' } }),
        makeEl({ dataset: { bnGroup: 'salud' } }),
        els.bnMoreBtn,
    ];
    // Símbolos del sprite Tabler de index.html: _iconHtml solo dibuja el SVG si el símbolo existe
    for (const m of html.matchAll(/<symbol id="(ti-[a-z0-9-]+)"/g)) els[m[1]] = makeEl();
    const body = makeEl(), listeners = {};
    const page = { height: 3000, modal: false };   // alto del documento y si hay un modal abierto
    const document = {
        getElementById: id => els[id] || null,
        querySelectorAll: sel => (sel.startsWith('.bottom-nav-btn') ? btns.filter(b => sel === '.bottom-nav-btn' || b.dataset.bnGroup !== 'dashboard') : []),
        querySelector: sel => (sel === '.modal.active' && page.modal ? {} : null),
        addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
        documentElement: { style: { setProperty() {} }, get scrollHeight() { return page.height; } },
        body,
    };
    const visited = [];
    // Igual que app.js: switchView() termina avisando a BottomNav.syncToView()
    const winListeners = {}, rafQueue = [];
    const window = {
        rpeTracker: { switchView: v => { visited.push(v); ctx.__BN.syncToView(v); } },
        scrollY: 0, innerHeight: 800,
        addEventListener: (type, fn, opts) => { (winListeners[type] = winListeners[type] || []).push({ fn, opts }); },
        requestAnimationFrame: fn => { rafQueue.push(fn); },
    };
    const ctx = vm.createContext({ document, window, console });
    vm.runInContext(
        NAV_CODE + '\n' + BN_CODE + '\nglobalThis.__BN = BottomNav; globalThis.__NM = NavMenu; globalThis.__TABS = BN_TAB_GROUPS;', ctx);
    const BN = ctx.__BN, NM = ctx.__NM;
    const activeGroups = () => btns.filter(b => b.classList.contains('active')).map(b => b.dataset.bnGroup);
    const ariaCurrent = () => btns.filter(b => b.attrs['aria-current'] === 'page').map(b => b.dataset.bnGroup);
    const tap = group => BN.select(btns.find(b => b.dataset.bnGroup === group));
    // Dispara los listeners que BottomNav.init() registró en document (keydown)
    const fire = (type, ev) => (listeners[type] || []).forEach(f => f(ev));
    // Scroll: fija window.scrollY, dispara los listeners de 'scroll' y deja pasar un fotograma (rAF)
    const scroll = y => {
        window.scrollY = y;
        (winListeners.scroll || []).forEach(l => l.fn());
        while (rafQueue.length) rafQueue.shift()();
    };
    return { BN, NM, els, body, btns, visited, activeGroups, ariaCurrent, tap, fire, listeners, winListeners, rafQueue, window, page, scroll, tabs: J(ctx.__TABS) };
}

const allViews = NM => Object.values(NM.groups).flatMap(g => g.direct ? [g.direct] : g.items.map(i => i.view));

// ════════════════════════════════════════════════════════════════════
// A) Lógica
// ════════════════════════════════════════════════════════════════════
console.log('\nA) Lógica (NavMenu de app.js + BottomNav de index.html)');

test('las pestañas de la barra son Inicio + Carga + Salud (y "Más")', () => {
    const e = loadBottomNav();
    assert.deepStrictEqual(e.tabs, ['carga', 'salud']);
    assert.deepStrictEqual(e.btns.map(b => b.dataset.bnGroup), ['dashboard', 'carga', 'salud', 'more']);
});

test('TODAS las pantallas de NavMenu son alcanzables: pestaña/subsecciones o cajón "Más"', () => {
    const e = loadBottomNav(); e.BN.toggleDrawer('more');
    const drawer = e.els.bnMoreBody.innerHTML;
    for (const view of allViews(e.NM)) {
        const tab = e.BN.tabOf(view);
        assert.ok(['dashboard', 'carga', 'salud', 'more'].includes(tab), `${view}: sin pestaña (${tab})`);
        if (tab === 'more') assert.ok(drawer.includes(`BottomNav.selectItem('${view}')`), `${view} no está en el cajón Más`);
    }
});

test('las pantallas de Carga y Salud NO se repiten en el cajón', () => {
    const e = loadBottomNav(); e.BN.toggleDrawer('more');
    for (const g of ['carga', 'salud']) for (const i of e.NM.groups[g].items) {
        assert.ok(!e.els.bnMoreBody.innerHTML.includes(`'${i.view}'`), `${i.view} duplicada en Más`);
    }
});

test('"Más" junta Equipo y Rendimiento en una sola cuadrícula, sin títulos', () => {
    const e = loadBottomNav(); e.BN.toggleDrawer('more');
    const h = e.els.bnMoreBody.innerHTML;
    assert.strictEqual((h.match(/class="bn-more-grid"/g) || []).length, 1);
    assert.strictEqual((h.match(/class="bn-more-item"/g) || []).length, 3);
    assert.ok(!h.includes('bn-more-title') && h.includes('#ti-barbell') && !/🏋️/.test(h));
});

test('un grupo nuevo en NavMenu.groups aparece solo en "Más" (ya no hay lista a mano)', () => {
    const e = loadBottomNav();
    e.NM.groups.nuevo = { label: '🧪 Laboratorio', items: [{ view: 'probando', label: '🔬 Probando' }], default: 'probando' };
    e.BN.toggleDrawer('more');
    assert.ok(e.els.bnMoreBody.innerHTML.includes("BottomNav.selectItem('probando')"));
    assert.strictEqual(e.BN.tabOf('probando'), 'more');
});

test('para CADA pantalla se resalta exactamente UN botón, y el correcto', () => {
    const e = loadBottomNav();
    for (const view of allViews(e.NM)) {
        e.BN.syncToView(view);
        const expected = e.BN.tabOf(view);
        assert.deepStrictEqual(J(e.activeGroups()), [expected], `${view}: debería resaltar ${expected}`);
        assert.deepStrictEqual(J(e.ariaCurrent()), [expected], `${view}: aria-current`);
    }
});

test('Equipo y Rendimiento resaltan "Más"; Carga y Salud resaltan su propia pestaña', () => {
    const e = loadBottomNav();
    const expect = { players: 'more', gym: 'more', tests: 'more',
                     teamload: 'carga', calendar: 'carga', wellness: 'salud', injury: 'salud', dashboard: 'dashboard' };
    for (const [view, tab] of Object.entries(expect)) { e.BN.syncToView(view); assert.deepStrictEqual(J(e.activeGroups()), [tab], view); }
});

test('una pantalla suelta que no está en el menú ("medical") no cambia el resaltado', () => {
    const e = loadBottomNav();
    e.BN.syncToView('wellness'); e.BN.syncToView('medical');
    assert.deepStrictEqual(J(e.activeGroups()), ['salud']);
});

test('pestañas: la primera vez van a la pantalla por defecto (Carga→Carga equipo, Salud→Wellness, Inicio→dashboard)', () => {
    const e = loadBottomNav();
    e.tap('carga'); e.tap('salud'); e.tap('dashboard');
    assert.deepStrictEqual(J(e.visited), ['teamload', 'wellness', 'dashboard']);
});

test('cada pestaña recuerda la última pantalla de SU grupo', () => {
    const e = loadBottomNav();
    e.tap('salud'); e.BN._go('injury');      // en Salud, elige Lesiones desde la fila de subsecciones
    e.tap('carga'); e.BN._go('sessions');    // en Carga, elige Historial
    e.visited.length = 0;
    e.tap('salud'); e.tap('carga');
    assert.deepStrictEqual(J(e.visited), ['injury', 'sessions']);
});

test('la memoria también sirve si se navega sin la barra (widget, notificación…)', () => {
    const e = loadBottomNav();
    e.BN.syncToView('injury'); e.BN.syncToView('dashboard'); e.visited.length = 0;
    e.tap('salud');
    assert.deepStrictEqual(J(e.visited), ['injury']);
});

test('cajón: abrir y cerrar actualiza menú, fondo, barra y aria del botón', () => {
    const e = loadBottomNav();
    e.BN.toggleDrawer('more');
    for (const k of ['bnMoreMenu', 'bnMoreOverlay', 'bottomNav']) assert.ok(e.els[k].classList.contains('bn-more-open'), `${k} abierto`);
    assert.strictEqual(e.els.bnMoreBtn.attrs['aria-expanded'], 'true');
    assert.strictEqual(e.els.bnMoreMenu.attrs['aria-hidden'], 'false');
    e.BN.toggleDrawer('more');
    for (const k of ['bnMoreMenu', 'bnMoreOverlay', 'bottomNav']) assert.ok(!e.els[k].classList.contains('bn-more-open'), `${k} cerrado`);
    assert.strictEqual(e.els.bnMoreBtn.attrs['aria-expanded'], 'false');
    assert.strictEqual(e.els.bnMoreMenu.attrs['aria-hidden'], 'true');
});

test('abrir "Más" NO deja dos botones activos a la vez', () => {
    const e = loadBottomNav();
    e.BN.toggleDrawer('more');
    assert.deepStrictEqual(J(e.activeGroups()), ['dashboard'], 'la clase .active sigue en una sola pestaña (el CSS atenúa la otra)');
});

test('con el cajón abierto, tocar una pestaña lo cierra y navega a la vez', () => {
    const e = loadBottomNav();
    e.BN.toggleDrawer('more'); e.tap('salud');
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open'));
    assert.deepStrictEqual(J(e.visited), ['wellness']);
    assert.deepStrictEqual(J(e.activeGroups()), ['salud']);
});

test('elegir una pantalla de "Más" navega, cierra el cajón y deja resaltado "Más"', () => {
    const e = loadBottomNav();
    e.BN.toggleDrawer('more'); e.BN.selectItem('gym');
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open'));
    assert.deepStrictEqual(J(e.visited), ['gym']);
    assert.deepStrictEqual(J(e.activeGroups()), ['more']);
});

test('pulsar "Más" dos veces seguidas lo deja cerrado (sin estados intermedios)', () => {
    const e = loadBottomNav();
    e.BN.toggleDrawer('more'); e.BN.toggleDrawer('more');
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open') && !e.els.bnMoreOverlay.classList.contains('bn-more-open'));
});

test('init(): deja "Inicio" activo y ningún cajón abierto', () => {
    const e = loadBottomNav(); e.BN.init();
    assert.strictEqual(e.BN._drawer, null);
    assert.deepStrictEqual(J(e.activeGroups()), ['dashboard']);
});

// ── Píldora de subsecciones ──────────────────────────────────────────
// Grupos con píldora y lista: los de 2 o más apartados (uno solo no da nada que elegir)
const groupsWithItems = NM => Object.entries(NM.groups).filter(([, g]) => g.items && g.items.length > 1);
const itemsIn = (e, html) => (html.match(/class="bn-panel-item/g) || []).length;


test('init(): los listeners de cierre se registran UNA sola vez aunque se llame dos veces', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.init();
    assert.strictEqual((e.listeners.pointerdown || []).length, 0, 'tocar fuera lo resuelve el fondo, no un listener global');
    assert.strictEqual((e.listeners.keydown || []).length, 1);
});

// ── Iconos Tabler ────────────────────────────────────────────────────
test('iconos: el cajón «Más» dibuja el SVG Tabler de CADA apartado de los grupos que no están en la barra', () => {
    const e = loadBottomNav(); e.BN.toggleDrawer('more');
    const h = e.els.bnMoreBody.innerHTML;
    for (const key of e.BN.moreGroups()) for (const item of e.NM.groups[key].items) {
        assert.ok(h.includes(`<use href="#ti-${item.icon}"/>`), `${key}/${item.view} sin icono Tabler en el cajón`);
    }
    assert.strictEqual((h.match(/bn-more-icon"[^>]*><svg/g) || []).length, e.BN.moreGroups().reduce((n, k) => n + e.NM.groups[k].items.length, 0));
});

test('iconos: el cajón «Más» usa el emoji si falta el símbolo', () => {
    const e = loadBottomNav(); delete e.els['ti-barbell']; e.BN.toggleDrawer('more');
    assert.ok(/bn-more-icon" aria-hidden="true">🏋️</.test(e.els.bnMoreBody.innerHTML));
});

test('iconos: si falta el campo icon o el símbolo del sprite, se usa el emoji del label', () => {
    const e = loadBottomNav();
    delete e.els['ti-first-aid-kit'];
    e.BN.toggleDrawer('salud');
    assert.ok(e.els.bnMoreBody.innerHTML.includes('>🏥<'));
});

test('Carga y Salud: abren su cajón sin navegar, con título y apartado actual marcado', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.syncToView('injury');
    e.BN.toggleDrawer('carga');
    assert.strictEqual(e.visited.length, 0);
    assert.strictEqual(e.els.bnMoreTitle.textContent, 'Carga');
    assert.strictEqual((e.els.bnMoreBody.innerHTML.match(/selectItem\(/g) || []).length, e.NM.groups.carga.items.length);
    e.BN.toggleDrawer('salud');   // cambia de cajón sin cerrar
    assert.strictEqual(e.els.bnMoreTitle.textContent, 'Salud');
    assert.ok(/aria-current="page" onclick="BottomNav\.selectItem\('injury'\)/.test(e.els.bnMoreBody.innerHTML));
    assert.deepStrictEqual(e.btns.slice(1).map(b => b.attrs['aria-expanded']), ['false', 'true', 'false']);
    e.BN.toggleDrawer('salud');
    assert.strictEqual(e.BN._drawer, null);
});

test('cajón: Escape lo cierra y devuelve el foco a su botón', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.toggleDrawer('carga');
    e.fire('keydown', { key: 'Escape' });
    assert.strictEqual(e.BN._drawer, null);
    assert.strictEqual(e.btns[1].focused, 1);
});

test('cajón: el contador visible de la barra se repite junto a su apartado', () => {
    const e = loadBottomNav();
    e.els.bnAlertBadge = makeEl(); e.els.bnAlertBadge.textContent = '3';
    e.els.bnInjuryBadge = makeEl(); e.els.bnInjuryBadge.style.display = 'none';
    e.BN.toggleDrawer('carga');
    assert.ok(e.els.bnMoreBody.innerHTML.includes('<span class="bn-item-badge">3</span>'));
    e.BN.toggleDrawer('salud');
    assert.ok(!e.els.bnMoreBody.innerHTML.includes('bn-item-badge'));
});

test('iconos: el HTML de las etiquetas lleva el emoji de siempre (PC y fallback) y todo item tiene icon', () => {
    const e = loadBottomNav();
    for (const [key, g] of groupsWithItems(e.NM)) for (const item of g.items) {
        assert.ok(item.icon && /^[a-z0-9-]+$/.test(item.icon), `${key}/${item.view} sin icon válido`);
        assert.ok(/^\S+ \S/.test(item.label), `${item.view}: el label conserva "<emoji> <texto>"`);
    }
});

// ── Indicador deslizante de la barra ─────────────────────────────────
const indX = e => e.els.bnIndicator.style.transform;

test('indicador: init lo coloca bajo Inicio, a ancho de pestaña y SIN transición (no se desliza al abrir la app)', () => {
    const e = loadBottomNav(); e.BN.init();
    assert.strictEqual(indX(e), 'translateX(0%)');
    assert.strictEqual(e.els.bnIndicator.style.width, '25%');
    assert.ok(!e.els.bnIndicator.classList.contains('bn-ind-ready') && !e.els.bottomNav.classList.contains('bn-ready'));
});

test('indicador: sigue a la pestaña resaltada (Carga 100%, Salud 200%) y desde la 2ª colocación activa deslizamiento y rebote', () => {
    const e = loadBottomNav(); e.BN.init();
    e.tap('carga'); assert.strictEqual(indX(e), 'translateX(100%)');
    assert.ok(e.els.bnIndicator.classList.contains('bn-ind-ready') && e.els.bottomNav.classList.contains('bn-ready'));
    e.tap('salud'); assert.strictEqual(indX(e), 'translateX(200%)');
    e.tap('dashboard'); assert.strictEqual(indX(e), 'translateX(0%)');
});

test('indicador: una pantalla de Equipo/Rendimiento lo lleva a «Más» (300%) y una navegación sin la barra también lo mueve', () => {
    const e = loadBottomNav(); e.BN.init();
    e.BN.syncToView('players'); assert.strictEqual(indX(e), 'translateX(300%)');
    e.BN.syncToView('wellness'); assert.strictEqual(indX(e), 'translateX(200%)');
});

test('indicador: con el cajón «Más» abierto va a «Más» y al cerrarlo vuelve a la pestaña activa', () => {
    const e = loadBottomNav(); e.BN.init(); e.tap('carga');
    e.BN.toggleDrawer('more'); assert.strictEqual(indX(e), 'translateX(300%)');
    e.BN.closeDrawer(); assert.strictEqual(indX(e), 'translateX(100%)');
});

test('indicador: una pantalla suelta fuera del menú (\"medical\") lo deja donde estaba', () => {
    const e = loadBottomNav(); e.BN.init(); e.tap('salud');
    e.BN.syncToView('medical'); assert.strictEqual(indX(e), 'translateX(200%)');
});

test('indicador: si la barra no está en el DOM, BottomNav no falla', () => {
    const e = loadBottomNav(); delete e.els.bnIndicator;
    assert.doesNotThrow(() => { e.BN.init(); e.tap('carga'); });
});

// ── Fase 3: esconder la píldora al bajar y mostrarla al subir ────────
const scrolling = () => { const e = loadBottomNav(); e.BN.init(); e.BN.syncToView('teamload'); return e; };

// ════════════════════════════════════════════════════════════════════
// B) Estructura
// ════════════════════════════════════════════════════════════════════
console.log('\nB) Estructura (app.js, index.html, styles.css)');

// CSS sin comentarios + utilidad para saber dentro de qué @media está una regla
const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
function enclosingAtRules(idx) {
    const stack = []; let buf = '';
    for (let i = 0; i < idx; i++) {
        const c = clean[i];
        if (c === '{') { stack.push(buf.trim()); buf = ''; }
        else if (c === '}') { stack.pop(); buf = ''; }
        else if (c === ';') buf = '';
        else buf += c;
    }
    return stack.filter(h => h.startsWith('@'));
}
function rule(selector) {   // une los cuerpos de TODAS las reglas CSS con exactamente este selector
    const re = new RegExp('(?:^|[}{;])\\s*' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g');
    let m, body = ''; while ((m = re.exec(clean))) body += m[1] + ';';
    assert.ok(body, `no encuentro la regla ${selector}`);
    return { body };
}
const px = (body, prop) => { const m = new RegExp('(?:^|[;\\s])' + prop + ':\\s*([\\d.]+)(px|rem)').exec(body); assert.ok(m, `falta ${prop}`); return parseFloat(m[1]) * (m[2] === 'rem' ? 16 : 1); };

test('app.js: switchView avisa a la barra inferior justo después de NavMenu.syncToView', () => {
    assert.ok(/NavMenu\.syncToView\(viewName\);\s*\n\s*if \(typeof BottomNav !== 'undefined'\) BottomNav\.syncToView\(viewName\);/.test(appJs));
});

test('app.js: la fila de subsecciones centra el chip activo tras redibujarse', () => {
    const fn = appJs.slice(appJs.indexOf('renderSubBar(groupKey) {'), appJs.indexOf('hideSubBar() {'));
    assert.ok(/nav-sub-btn\.active/.test(fn) && /scrollLeft/.test(fn));
});

test('index.html: las insignias siguen con el mismo id (app.js las actualiza): alertas en Carga, lesiones en Salud', () => {
    const btn = g => (html.match(new RegExp('<button[^>]*data-bn-group="' + g + '"[\\s\\S]*?</button>')) || [''])[0];
    assert.ok(btn('carga').includes('id="bnAlertBadge"'));
    assert.ok(btn('salud').includes('id="bnInjuryBadge"'));
    assert.ok(appJs.includes("getElementById('bnAlertBadge')") && appJs.includes("getElementById('bnInjuryBadge')"));
});

test('index.html: ya no hay lista de pantallas a mano en el cajón ni espera a "transitionend"', () => {
    const htmlSinScript = html.replace(BN_CODE, '');   // la plantilla del script SÍ lleva class="bn-more-item": es la que genera el cajón
    assert.ok(!htmlSinScript.includes('class="bn-more-item"'), 'items escritos a mano');
    assert.ok(!htmlSinScript.includes('selectItem('), 'llamadas a selectItem escritas a mano');
    assert.ok(!/transitionend/.test(BN_CODE));
    assert.ok(!/window\.NavMenu/.test(BN_CODE), 'NavMenu es un const: window.NavMenu no existe');
});

test('index.html: el cajón nace cerrado y accesible; el botón "Más" declara aria-expanded', () => {
    assert.ok(/id="bnMoreMenu"[^>]*role="dialog"[^>]*aria-hidden="true"/.test(html));
    assert.ok(/id="bnMoreBtn"[^>]*aria-expanded="false"/.test(html));
    assert.ok(!/id="bnMoreMenu"[^>]*style="display:none"/.test(html), 'ya no depende de style inline');
});

test('CSS: la zona de botones mide ≥44px y la zona segura es un relleno interior aparte (--bn-total = botones + zona segura)', () => {
    const root = /--bn-h:\s*(\d+)px/.exec(clean); assert.ok(root);
    assert.ok(+root[1] >= 44, `--bn-h=${root[1]}px < 44px (mínimo recomendado para pulsar en iOS)`);
    assert.ok(/--bn-total:\s*calc\(var\(--bn-h\)\s*\+\s*env\(safe-area-inset-bottom/.test(clean));
    assert.ok(!/--bn-bottom/.test(clean), 'ya no hay separación inferior: la barra va pegada al borde');
    const bar = rule('.bottom-nav').body;
    assert.ok(/height:\s*var\(--bn-total\)/.test(bar) && /padding-bottom:\s*env\(safe-area-inset-bottom/.test(bar));
});

test('CSS: la barra va acoplada — todo el ancho, pegada al borde inferior, esquinas superiores redondeadas, sin huecos ni zócalo', () => {
    const bar = rule('.bottom-nav').body;
    assert.ok(/bottom:\s*0\s*;/.test(bar) && /left:\s*0\s*;/.test(bar) && /right:\s*0\s*;/.test(bar), 'pegada a los tres bordes');
    const r = /border-radius:\s*(\d+)px (\d+)px 0 0/.exec(bar);
    assert.ok(r && +r[1] >= 16 && r[1] === r[2], 'esquinas superiores redondeadas y abajo rectas');
    assert.ok(/border-top:\s*1px solid var\(--border\)/.test(bar) && /box-shadow:/.test(bar) && /z-index:\s*200/.test(bar));
    assert.ok(!/backdrop-filter|overflow/.test(bar), 'sin backdrop-filter ni overflow (WebKit)');
    assert.ok(!/bn-dock/.test(css + html), 'ya no existe el zócalo');
});

test('CSS: con el cajón «Más» abierto la barra sube sobre su fondo oscuro (1060 > 1050) y bajo el cajón (1100)', () => {
    const z = +/z-index:\s*(\d+)/.exec(rule('.bottom-nav.bn-more-open').body)[1];
    const ov = +/z-index:\s*(\d+)/.exec(rule('.bn-more-overlay').body)[1], menu = +/z-index:\s*(\d+)/.exec(rule('.bn-more-menu').body)[1];
    assert.ok(z > ov && z < menu, `${ov} < ${z} < ${menu}`);
});

test('CSS: icono + gap + etiqueta CABEN dentro del botón (antes sobresalían de la barra)', () => {
    const h = +/--bn-h:\s*(\d+)px/.exec(clean)[1];
    const icon = px(rule('.bottom-nav-btn .bn-icon').body, 'height');
    const btn = rule('.bottom-nav-btn').body;
    const gap = px(btn, 'gap'), labelLine = px(btn, 'font-size') * 1.1;
    const content = icon + gap + labelLine, available = h - 1;   // 1px = borde superior de la barra
    assert.ok(content + 8 <= available, `contenido ${content.toFixed(1)}px no cabe con margen en ${available}px`);
});

test('CSS: el fondo oscuro del cajón cubre toda la pantalla y el cajón es una tarjeta flotante apoyada sobre la barra', () => {
    const ov = rule('.bn-more-overlay').body, menu = rule('.bn-more-menu').body;
    assert.ok(/bottom:\s*0\s*;/.test(ov) && /top:\s*0\s*;/.test(ov), 'el fondo llega al borde inferior (la barra va por encima)');
    assert.ok(/bottom:\s*calc\(var\(--bn-total, 60px\)\s*\+\s*8px\)/.test(menu), 'el cajón queda 8px sobre el borde superior de la barra');
    assert.ok(/left:\s*12px/.test(menu) && /right:\s*12px/.test(menu) && px(menu, 'border-radius') >= 16);
});

test('CSS: cajón y fondo CERRADOS no recogen toques (visibility + pointer-events, sin esperar a ninguna animación)', () => {
    for (const sel of ['.bn-more-overlay', '.bn-more-menu']) {
        const b = rule(sel).body;
        assert.ok(/visibility:\s*hidden/.test(b) && /pointer-events:\s*none/.test(b), `${sel} cerrado debe ser inerte`);
        const open = rule(sel + '.bn-more-open').body;
        assert.ok(/visibility:\s*visible/.test(open) && /pointer-events:\s*auto/.test(open), `${sel} abierto`);
    }
    assert.ok(/touch-action:\s*none/.test(rule('.bn-more-overlay').body));
});

test('CSS: con el cajón abierto solo "Más" aparece resaltado', () => {
    assert.ok(/\.bottom-nav\.bn-more-open \.bottom-nav-btn\.active:not\(\[aria-expanded="true"\]\)\s*\{[^}]*color:\s*var\(--text-muted\)/.test(clean));
});

test('CSS: en móvil se oculta toda .nav-groups (también #navSubBar, que lleva display:flex en línea) y la regla global de PC sigue', () => {
    assert.ok(/\.nav-groups\s*\{\s*display:\s*none;\s*\}/.test(clean));
    assert.ok(/\.nav-groups \{ top: var\(--header-h, 98px\); \}/.test(clean), 'PC: la barra de grupos sigue pegada bajo la cabecera');
});

test('CSS/HTML: ya no queda nada de la fila fija de la fase A (--sub-h, .nav-groups fija, observador de #navSubBar)', () => {
    assert.ok(!/--sub-h/.test(css) && !/--sub-h/.test(html), 'queda --sub-h');
    assert.ok(!/\.nav-groups\s*\{[^}]*position:\s*fixed/.test(clean), '.nav-groups sigue fija');
    assert.ok(!/@media[^{]*max-width:\s*640px[^{]*\{\s*\.nav-groups\s*\{[^}]*bottom:/.test(clean));
    assert.ok(!/getElementById\('navSubBar'\)/.test(BN_CODE), 'BottomNav ya no toca #navSubBar');
});

test('index.html: BottomNav.init conserva el observador de --header-h (lo usa la regla global .nav-groups de PC)', () => {
    const init = BN_CODE.slice(BN_CODE.indexOf('init() {'));
    assert.ok(/setProperty\('--header-h'/.test(init) && /new ResizeObserver\(setHeaderH\)\.observe\(header\)/.test(init));
});

test('iconos: el sprite está incrustado, no se dibuja y va tras #splash y antes de #app (sin red, sin CDN)', () => {
    const m = /<svg width="0" height="0"[^>]*>(?:(?!<\/svg>)[\s\S])*<defs>([\s\S]*?)<\/defs><\/svg>/.exec(html);
    assert.ok(m, 'falta el sprite');
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    assert.ok(/position:\s*absolute/.test(tag) && /aria-hidden="true"/.test(tag), 'el sprite no se pinta ni se anuncia');
    assert.ok(html.indexOf('id="splash"') < html.indexOf(m[0]) && html.indexOf(m[0]) < html.indexOf('<div id="app"'));
    assert.ok(!/https?:|<script|<image|<foreignObject|xlink:href/i.test(m[0].replace(/<!--[\s\S]*?-->/g, '')), 'el sprite no referencia nada externo');
    assert.ok(!/<link[^>]*(tabler|cdn)|cdn\.jsdelivr|unpkg|tabler-icons\.min\.css/i.test(html), 'sin CDN de Tabler');
});

test('iconos: cada icon de NavMenu.groups tiene su <symbol> y no sobra ningún símbolo (el sprite también sirve a otras pantallas)', () => {
    const symbols = [...html.matchAll(/<symbol id="ti-([a-z0-9-]+)" viewBox="0 0 24 24">/g)].map(x => x[1]);
    assert.strictEqual(new Set(symbols).size, symbols.length, 'símbolos repetidos');
    const NM = loadBottomNav().NM;
    const used = new Set(['dots']);   // "Más" no es un grupo de NavMenu
    for (const g of Object.values(NM.groups)) { if (g.icon) used.add(g.icon); (g.items || []).forEach(i => used.add(i.icon)); }
    for (const u of used) assert.ok(symbols.includes(u), `falta el símbolo ti-${u}`);
    // Fuera del menú, un símbolo cuenta como usado si algún HTML o JS de la app lo nombra (p. ej. ti-plus en la cabecera de Equipo)
    const sinSprite = html.replace(/<symbol id="ti-[\s\S]*?<\/symbol>/g, '');
    const codigo = fs.readdirSync(ROOT).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') + sinSprite;
    for (const s of symbols) {
        // nombrado como ti-NOMBRE (HTML, sprite) o como Icon.html('NOMBRE') (JS, helper de security.js)
        const enApp = new RegExp(`ti-${s}(?![a-z0-9-])|Icon\\.html\\('${s}'`).test(codigo);
        assert.ok(used.has(s) || enApp, `símbolo sin usar: ti-${s}`);
    }
});

test('iconos: cada símbolo trae solo trazos (path) del paquete Tabler, sin colores fijos', () => {
    const body = html.match(/<symbol id="ti-[\s\S]*?<\/symbol>/g);
    assert.ok(body && body.length >= 19);
    for (const s of body) {
        assert.ok(/<path d="[^"]+"\/>/.test(s) && !/fill=|stroke=|style=|<g[ >]/.test(s), s.slice(0, 40));
    }
});

test('iconos: la barra inferior usa los iconos de NavMenu.groups (Inicio, Carga, Salud) y puntos para Más, sin emoji', () => {
    const NM = loadBottomNav().NM;
    const bar = html.slice(html.indexOf('<nav class="bottom-nav"'), html.indexOf('</nav>', html.indexOf('<nav class="bottom-nav"')));
    for (const key of ['dashboard', 'carga', 'salud']) {
        const btn = new RegExp(`data-bn-group="${key}"[\\s\\S]*?</button>`).exec(bar)[0];
        assert.ok(btn.includes(`<use href="#ti-${NM.groups[key].icon}"/>`), `${key}: icono de la barra distinto del de NavMenu`);
    }
    assert.ok(/id="bnMoreBtn"[\s\S]*?<use href="#ti-dots"\/>/.test(bar));
    const icons = [...bar.matchAll(/<span class="bn-icon"[^>]*>([\s\S]*?)<\/span>/g)].map(x => x[1]);
    assert.strictEqual(icons.length, 4);
    for (const i of icons) assert.ok(/^<svg class="ti"><use href="#ti-[a-z-]+"\/><\/svg>$/.test(i) && !/[^\x00-\x7F]/.test(i), i);
});

test('CSS: .ti dibuja con el color del texto (activo = naranja), sin relleno, y mide 1em', () => {
    const b = rule('.ti').body;
    assert.ok(/stroke:\s*currentColor/.test(b) && /fill:\s*none/.test(b) && /width:\s*1em/.test(b) && /height:\s*1em/.test(b));
    assert.ok(/stroke-linecap:\s*round/.test(b) && /stroke-linejoin:\s*round/.test(b));
});

test('atribución: README y licencia MIT de Tabler (© Paweł Kuna) y comentario junto al sprite', () => {
    assert.ok(/Tabler Icons/.test(read('README.md')) && /MIT/.test(read('README.md')) && /Paweł Kuna/.test(read('README.md')));
    const lic = read('licencias/tabler-icons-LICENSE.txt');
    assert.ok(/MIT License/.test(lic) && /Paweł Kuna/.test(lic) && /Permission is hereby granted/.test(lic));
    assert.ok(/Tabler Icons[^]*MIT[^]*Paweł Kuna/.test(html.slice(html.indexOf('id="splash"'), html.indexOf('<div id="app"'))));
});

test('index.html: el indicador es el primer hijo de la barra, decorativo (aria-hidden) y no ocupa sitio entre los botones', () => {
    const nav = html.slice(html.indexOf('<nav class="bottom-nav"'));
    assert.ok(/^<nav class="bottom-nav" id="bottomNav"[^>]*>\s*<span class="bn-indicator" id="bnIndicator" aria-hidden="true"><\/span>/.test(nav));
    assert.strictEqual((nav.slice(0, nav.indexOf('</nav>')).match(/<button class="bottom-nav-btn/g) || []).length, 4);
});

test('CSS: el indicador es un único elemento absoluto que solo anima transform; la línea estática por pestaña ya no existe', () => {
    const b = rule('.bn-indicator').body;
    assert.ok(/position:\s*absolute/.test(b) && /top:\s*0/.test(b) && /pointer-events:\s*none/.test(b));
    assert.ok(/\.bottom-nav-btn \{[^}]*position:\s*relative/.test(clean), 'los botones (relative, después en el DOM) quedan sobre la pastilla');
    const tr = /transition:\s*([^;]+);/.exec(rule('.bn-indicator.bn-ind-ready').body);
    assert.ok(tr && /^transform\s/.test(tr[1].trim()) && !/,/.test(tr[1].replace(/\([^)]*\)/g, '')), 'solo transform');
    assert.ok(!/transition/.test(b), 'sin transición hasta que BottomNav la activa');
    assert.ok(!/\.bottom-nav-btn(\.active|\[aria-expanded="true"\])::before/.test(clean), 'queda la línea estática antigua');
    const pill = /\.bn-indicator::after\s*\{([^}]*)\}/.exec(clean);
    assert.ok(pill && /border-radius:\s*24px/.test(pill[1]) && /background:\s*color-mix\(in srgb, var\(--primary\)/.test(pill[1]) && /background:\s*rgba\(245, 90, 0/.test(pill[1]), 'pastilla con el naranja del tema y reserva rgba');
    assert.ok(/top:\s*4px/.test(pill[1]) && /bottom:\s*4px/.test(pill[1]) && /left:\s*4px/.test(pill[1]) && /right:\s*4px/.test(pill[1]), 'la pastilla deja 4px de margen en su casilla');
    assert.ok(/bottom:\s*env\(safe-area-inset-bottom/.test(b) && !/height:/.test(b), 'el indicador ocupa la zona de botones, sin el relleno de la zona segura');
});

test('CSS: el rebote del icono usa solo transform y solo tras la primera colocación (.bn-ready)', () => {
    const kf = /@keyframes bn-pop\s*\{([\s\S]*?)\n    \}/.exec(clean);
    assert.ok(kf && /transform:\s*scale\(1\.2\)/.test(kf[1]) && !/opacity|width|height|top|left/.test(kf[1]));
    assert.ok(/\.bottom-nav\.bn-ready \.bottom-nav-btn\.active \.bn-icon[^{]*\{\s*animation:\s*bn-pop/.test(clean));
});

test('CSS: prefers-reduced-motion quita el deslizamiento del indicador y el rebote', () => {
    const idx = clean.indexOf('.bn-indicator.bn-ind-ready { transition: none; }');
    assert.ok(idx >= 0);
    const at = enclosingAtRules(idx);
    assert.ok(at.some(h => /prefers-reduced-motion:\s*reduce/.test(h)) && at.some(h => /max-width:\s*640px/.test(h)));
    assert.ok(/animation:\s*none/.test(clean.slice(idx, clean.indexOf('}\n    }', idx) + 1)));
});

test('CSS: llaves equilibradas', () => {
    assert.strictEqual(clean.split('{').length, clean.split('}').length);
});

test('sw.js: CACHE_VERSION subida (los móviles descargan el nuevo index.html y styles.css)', () => {
    const v = +/CACHE_VERSION = 'v(\d+)'/.exec(read('sw.js'))[1];
    assert.ok(v >= 132, `v${v}`);
});

(async () => {
    for (const q of queue) {
        try { await q.fn(); console.log(`  ✅ ${q.name}`); passed++; }
        catch (e) { console.log(`  ❌ ${q.name}\n     ${String(e.message).split('\n')[0]}`); failed++; }
    }
    console.log(`\n${passed} OK, ${failed} fallos`);
    process.exit(failed ? 1 : 0);
})();
