// test/bottom-nav.test.js
// Navegación inferior del iPhone: barra Inicio · Carga · Salud · Más + píldora de subsecciones.
//   A) Lógica     — el NavMenu REAL (app.js) y el BottomNav REAL (index.html) sobre un DOM mínimo
//   B) Estructura — app.js, index.html y styles.css (geometría de la barra, cajón, píldora, solo móvil)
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
        bnMoreBody: makeEl(), dashboardFab: makeEl(),
        bnPill: makeEl({ hidden: true, attrs: { 'aria-expanded': 'false' } }), bnPanel: makeEl(), bnPanelList: makeEl(), bnPanelOverlay: makeEl(),
        bnPillIcon: makeEl(), bnPillLabel: makeEl(), bnIndicator: makeEl(),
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
    // La lista se abre/cierra con la clase bn-open: `hidden` es solo una lectura cómoda para los tests
    Object.defineProperty(els.bnPanel, 'hidden', { get() { return !this.classList.contains('bn-open'); } });
    const body = makeEl(), listeners = {};
    const page = { height: 3000, modal: false };   // alto del documento y si hay un modal abierto
    const document = {
        getElementById: id => els[id] || null,
        querySelectorAll: sel => (sel === '.bottom-nav-btn' ? btns : []),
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
    const away = () => els.bnPill.classList.contains('bn-pill--away');
    return { BN, NM, els, body, btns, visited, activeGroups, ariaCurrent, tap, fire, listeners, winListeners, rafQueue, window, page, scroll, away, tabs: J(ctx.__TABS) };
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
    const e = loadBottomNav(); e.BN.renderMore();
    const drawer = e.els.bnMoreBody.innerHTML;
    for (const view of allViews(e.NM)) {
        const tab = e.BN.tabOf(view);
        assert.ok(['dashboard', 'carga', 'salud', 'more'].includes(tab), `${view}: sin pestaña (${tab})`);
        if (tab === 'more') assert.ok(drawer.includes(`BottomNav.selectMore('${view}')`), `${view} no está en el cajón Más`);
    }
});

test('las pantallas de Carga y Salud NO se repiten en el cajón', () => {
    const e = loadBottomNav(); e.BN.renderMore();
    for (const g of ['carga', 'salud']) for (const i of e.NM.groups[g].items) {
        assert.ok(!e.els.bnMoreBody.innerHTML.includes(`'${i.view}'`), `${i.view} duplicada en Más`);
    }
});

test('"Más" pasa de 14 a solo Equipo y Rendimiento, cada uno con su título', () => {
    const e = loadBottomNav(); e.BN.renderMore();
    assert.deepStrictEqual(J(e.BN.moreGroups()), ['equipo', 'rendimiento']);
    const h = e.els.bnMoreBody.innerHTML;
    assert.ok(/bn-more-title">Equipo</.test(h) && /bn-more-title">Rendimiento</.test(h));
    assert.strictEqual((h.match(/class="bn-more-item"/g) || []).length, 5);
    assert.ok(/bn-more-icon" aria-hidden="true"><svg class="ti"[^>]*><use href="#ti-barbell"\/><\/svg><\/span>/.test(h) && />Gimnasio</.test(h), 'icono Tabler y texto separados del label');
    assert.ok(!/🏋️/.test(h), 'el emoji no se duplica');
});

test('un grupo nuevo en NavMenu.groups aparece solo en "Más" (ya no hay lista a mano)', () => {
    const e = loadBottomNav();
    e.NM.groups.nuevo = { label: '🧪 Laboratorio', items: [{ view: 'probando', label: '🔬 Probando' }], default: 'probando' };
    e.BN.renderMore();
    assert.ok(e.els.bnMoreBody.innerHTML.includes("BottomNav.selectMore('probando')"));
    assert.ok(/bn-more-title">Laboratorio</.test(e.els.bnMoreBody.innerHTML));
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
    const expect = { players: 'more', teamstatus: 'more', objectives: 'more', gym: 'more', tests: 'more',
                     teamload: 'carga', calendar: 'carga', wellness: 'salud', rehab: 'salud', dashboard: 'dashboard' };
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
    e.BN.syncToView('rehab'); e.BN.syncToView('dashboard'); e.visited.length = 0;
    e.tap('salud');
    assert.deepStrictEqual(J(e.visited), ['rehab']);
});

test('cajón: abrir y cerrar actualiza menú, fondo, barra y aria del botón', () => {
    const e = loadBottomNav();
    e.BN.toggleMore();
    for (const k of ['bnMoreMenu', 'bnMoreOverlay', 'bottomNav']) assert.ok(e.els[k].classList.contains('bn-more-open'), `${k} abierto`);
    assert.strictEqual(e.els.bnMoreBtn.attrs['aria-expanded'], 'true');
    assert.strictEqual(e.els.bnMoreMenu.attrs['aria-hidden'], 'false');
    e.BN.toggleMore();
    for (const k of ['bnMoreMenu', 'bnMoreOverlay', 'bottomNav']) assert.ok(!e.els[k].classList.contains('bn-more-open'), `${k} cerrado`);
    assert.strictEqual(e.els.bnMoreBtn.attrs['aria-expanded'], 'false');
    assert.strictEqual(e.els.bnMoreMenu.attrs['aria-hidden'], 'true');
});

test('abrir "Más" NO deja dos botones activos a la vez', () => {
    const e = loadBottomNav();
    e.BN.toggleMore();
    assert.deepStrictEqual(J(e.activeGroups()), ['dashboard'], 'la clase .active sigue en una sola pestaña (el CSS atenúa la otra)');
});

test('con el cajón abierto, tocar una pestaña lo cierra y navega a la vez', () => {
    const e = loadBottomNav();
    e.BN.toggleMore(); e.tap('salud');
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open'));
    assert.deepStrictEqual(J(e.visited), ['wellness']);
    assert.deepStrictEqual(J(e.activeGroups()), ['salud']);
});

test('elegir una pantalla de "Más" navega, cierra el cajón y deja resaltado "Más"', () => {
    const e = loadBottomNav();
    e.BN.toggleMore(); e.BN.selectMore('gym');
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open'));
    assert.deepStrictEqual(J(e.visited), ['gym']);
    assert.deepStrictEqual(J(e.activeGroups()), ['more']);
});

test('pulsar "Más" dos veces seguidas lo deja cerrado (sin estados intermedios)', () => {
    const e = loadBottomNav();
    e.BN.toggleMore(); e.BN.toggleMore();
    assert.ok(!e.els.bnMoreMenu.classList.contains('bn-more-open') && !e.els.bnMoreOverlay.classList.contains('bn-more-open'));
});

test('init(): dibuja el cajón y deja "Inicio" activo', () => {
    const e = loadBottomNav(); e.BN.init();
    assert.ok(e.els.bnMoreBody.innerHTML.includes('selectMore('));
    assert.deepStrictEqual(J(e.activeGroups()), ['dashboard']);
});

// ── Píldora de subsecciones ──────────────────────────────────────────
const groupsWithItems = NM => Object.entries(NM.groups).filter(([, g]) => g.items);
const itemsIn = (e, html) => (html.match(/class="bn-panel-item/g) || []).length;

test('píldora: oculta en Inicio y sin relleno has-pill (init y al volver a Inicio)', () => {
    const e = loadBottomNav(); e.BN.init();
    assert.strictEqual(e.els.bnPill.hidden, true);
    assert.ok(!e.body.classList.contains('has-pill'));
    e.BN.syncToView('wellness'); e.BN.syncToView('dashboard');
    assert.strictEqual(e.els.bnPill.hidden, true);
    assert.ok(!e.body.classList.contains('has-pill'));
});

test('píldora: aparece en CADA pantalla de un grupo con items (Carga, Salud, Equipo, Rendimiento) con su relleno', () => {
    const e = loadBottomNav();
    for (const [key, g] of groupsWithItems(e.NM)) for (const item of g.items) {
        e.BN.syncToView(item.view);
        assert.strictEqual(e.els.bnPill.hidden, false, `${key}/${item.view}: píldora oculta`);
        assert.ok(e.body.classList.contains('has-pill'), `${key}/${item.view}: falta has-pill`);
        assert.strictEqual(e.BN._pillGroup, key);
    }
});

test('píldora: muestra icono y nombre del apartado activo (label "<emoji> <texto>" separado por el primer espacio)', () => {
    const e = loadBottomNav();
    e.BN.syncToView('objectives');
    assert.ok(e.els.bnPillIcon.innerHTML.includes('<use href="#ti-target"/>'), 'icono Tabler en la píldora');
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Próximos objetivos');
    e.BN.syncToView('gpsanalytics');
    assert.strictEqual(e.els.bnPillLabel.textContent, 'GPS');
});

test('lista: se genera desde NavMenu.groups, un botón por apartado, y marca SOLO el activo con aria-current', () => {
    const e = loadBottomNav();
    for (const [key, g] of groupsWithItems(e.NM)) for (const item of g.items) {
        e.BN.syncToView(item.view);
        const h = e.els.bnPanelList.innerHTML;
        assert.strictEqual(itemsIn(e, h), g.items.length, `${key}: nº de apartados`);
        for (const i of g.items) assert.ok(h.includes(`BottomNav.selectPanel('${i.view}')`), `${i.view} falta en la lista de ${key}`);
        assert.strictEqual((h.match(/aria-current="page"/g) || []).length, 1, `${key}/${item.view}: un solo aria-current`);
        assert.ok(new RegExp(`aria-current="page" onclick="BottomNav\\.selectPanel\\('${item.view}'\\)`).test(h), `${item.view} debe ser el activo`);
    }
    e.BN.syncToView('wellness');
    assert.strictEqual(e.els.bnPanel.attrs['aria-label'], 'Salud', 'la lista se nombra con el grupo');
});

test('lista: icono y texto van separados, y "Próximos objetivos" llega entero (el recorte es cosa del CSS)', () => {
    const e = loadBottomNav(); e.BN.syncToView('objectives');
    const h = e.els.bnPanelList.innerHTML;
    assert.ok(/bn-panel-icon" aria-hidden="true"><svg class="ti"[^>]*><use href="#ti-target"\/><\/svg><\/span>/.test(h) && />Próximos objetivos</.test(h));
    assert.ok(!/🎯/.test(h), 'el emoji no se duplica');
});

test('un grupo nuevo en NavMenu.groups tiene píldora y lista sin tocar BottomNav', () => {
    const e = loadBottomNav();
    e.NM.groups.nuevo = { label: '🧪 Laboratorio', items: [{ view: 'probando', label: '🔬 Probando' }, { view: 'otra', label: '⚗️ Otra' }], default: 'probando' };
    e.BN.syncToView('otra');
    assert.strictEqual(e.els.bnPill.hidden, false);
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Otra');
    assert.ok(e.els.bnPanelList.innerHTML.includes("selectPanel('probando')"));
});

test('píldora: una pantalla suelta fuera del menú ("medical") deja la píldora como estaba', () => {
    const e = loadBottomNav();
    e.BN.syncToView('injury'); e.BN.syncToView('medical');
    assert.strictEqual(e.els.bnPill.hidden, false);
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Lesiones');
});

test('píldora: cada grupo recuerda su apartado — al volver a Salud la píldora dice Lesiones', () => {
    const e = loadBottomNav();
    e.tap('salud'); e.BN._go('injury'); e.tap('carga'); e.BN._go('sessions');
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Historial');
    e.tap('salud');
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Lesiones');
});

test('lista: tocar la píldora abre y cierra (hidden + aria-expanded)', () => {
    const e = loadBottomNav(); e.BN.syncToView('teamload');
    assert.strictEqual(e.els.bnPanel.hidden, true);
    e.BN.togglePanel();
    assert.strictEqual(e.els.bnPanel.hidden, false);
    assert.strictEqual(e.els.bnPill.attrs['aria-expanded'], 'true');
    e.BN.togglePanel();
    assert.strictEqual(e.els.bnPanel.hidden, true);
    assert.strictEqual(e.els.bnPill.attrs['aria-expanded'], 'false');
});

test('lista: elegir un apartado navega, cierra la lista, devuelve el foco a la píldora y actualiza su nombre', () => {
    const e = loadBottomNav(); e.BN.syncToView('teamload'); e.BN.togglePanel();
    e.BN.selectPanel('calendar');
    assert.deepStrictEqual(J(e.visited), ['calendar']);
    assert.strictEqual(e.els.bnPanel.hidden, true);
    assert.strictEqual(e.els.bnPill.attrs['aria-expanded'], 'false');
    assert.strictEqual(e.els.bnPill.focused, 1);
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Calendario');
    assert.deepStrictEqual(J(e.activeGroups()), ['carga'], 'la pestaña de la barra sigue siendo Carga');
});

test('lista: elegir un apartado de Equipo navega y deja resaltado "Más"', () => {
    const e = loadBottomNav(); e.BN.syncToView('players'); e.BN.togglePanel(); e.BN.selectPanel('objectives');
    assert.deepStrictEqual(J(e.visited), ['objectives']);
    assert.deepStrictEqual(J(e.activeGroups()), ['more']);
    assert.strictEqual(e.els.bnPillLabel.textContent, 'Próximos objetivos');
});

test('lista: Escape la cierra y devuelve el foco a la píldora; con la lista cerrada no hace nada', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.syncToView('wellness');
    e.fire('keydown', { key: 'Escape' });
    assert.strictEqual(e.els.bnPill.focused, 0, 'cerrada: Escape no toca el foco');
    e.BN.togglePanel();
    e.fire('keydown', { key: 'a' });
    assert.strictEqual(e.els.bnPanel.hidden, false, 'otras teclas no la cierran');
    e.fire('keydown', { key: 'Escape' });
    assert.strictEqual(e.els.bnPanel.hidden, true);
    assert.strictEqual(e.els.bnPill.focused, 1);
});

test('lista: abrir y cerrar mueve también el fondo oscuro; tocarlo (onclick closePanel) la cierra sin robar el foco', () => {
    const e = loadBottomNav(); e.BN.syncToView('wellness');
    assert.ok(!e.els.bnPanelOverlay.classList.contains('bn-open'));
    e.BN.togglePanel();
    assert.ok(e.els.bnPanelOverlay.classList.contains('bn-open') && e.els.bnPanel.classList.contains('bn-open'));
    e.BN.closePanel();   // lo que ejecuta el onclick del fondo
    assert.ok(!e.els.bnPanelOverlay.classList.contains('bn-open') && e.els.bnPanel.hidden);
    assert.strictEqual(e.els.bnPill.focused, 0);
});

test('lista: abrir "Más" la cierra', () => {
    const e = loadBottomNav(); e.BN.syncToView('wellness'); e.BN.togglePanel();
    e.BN.toggleMore();
    assert.strictEqual(e.els.bnPanel.hidden, true);
    assert.strictEqual(e.els.bnPill.attrs['aria-expanded'], 'false');
    assert.ok(e.els.bnMoreMenu.classList.contains('bn-more-open'));
});

test('lista: cambiar de pestaña, o navegar sin la barra (widget, notificación), la cierra', () => {
    const e = loadBottomNav(); e.BN.syncToView('wellness'); e.BN.togglePanel();
    e.tap('carga');
    assert.strictEqual(e.els.bnPanel.hidden, true);
    e.BN.togglePanel(); e.BN.syncToView('rehab');
    assert.strictEqual(e.els.bnPanel.hidden, true);
    e.BN.syncToView('wellness'); e.BN.togglePanel(); e.tap('dashboard');
    assert.strictEqual(e.els.bnPanel.hidden, true);
    assert.strictEqual(e.els.bnPill.hidden, true);
});

test('init(): los listeners de cierre se registran UNA sola vez aunque se llame dos veces', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.init();
    assert.strictEqual((e.listeners.pointerdown || []).length, 0, 'tocar fuera lo resuelve el fondo, no un listener global');
    assert.strictEqual((e.listeners.keydown || []).length, 1);
});

// ── Iconos Tabler ────────────────────────────────────────────────────
test('iconos: la píldora y la lista usan el SVG Tabler de CADA apartado (campo icon de NavMenu.groups)', () => {
    const e = loadBottomNav();
    for (const [key, g] of groupsWithItems(e.NM)) for (const item of g.items) {
        e.BN.syncToView(item.view);
        assert.ok(e.els.bnPillIcon.innerHTML.includes(`<use href="#ti-${item.icon}"/>`), `${key}/${item.view}: píldora`);
        assert.ok(e.els.bnPanelList.innerHTML.includes(`<use href="#ti-${item.icon}"/>`), `${key}/${item.view}: lista`);
        assert.ok(!/<svg[^>]*>.*<\/svg>.*<svg/s.test(e.els.bnPillIcon.innerHTML), 'un solo icono en la píldora');
    }
});

test('iconos: el cajón «Más» dibuja el SVG Tabler de CADA apartado de los grupos que no están en la barra', () => {
    const e = loadBottomNav(); e.BN.renderMore();
    const h = e.els.bnMoreBody.innerHTML;
    for (const key of e.BN.moreGroups()) for (const item of e.NM.groups[key].items) {
        assert.ok(h.includes(`<use href="#ti-${item.icon}"/>`), `${key}/${item.view} sin icono Tabler en el cajón`);
    }
    assert.strictEqual((h.match(/bn-more-icon"[^>]*><svg/g) || []).length, e.BN.moreGroups().reduce((n, k) => n + e.NM.groups[k].items.length, 0));
});

test('iconos: el cajón «Más» usa el emoji si falta el símbolo', () => {
    const e = loadBottomNav(); delete e.els['ti-barbell']; e.BN.renderMore();
    assert.ok(/bn-more-icon" aria-hidden="true">🏋️</.test(e.els.bnMoreBody.innerHTML));
});

test('iconos: si falta el campo icon o el símbolo del sprite, se usa el emoji del label (nunca un hueco)', () => {
    const e = loadBottomNav();
    delete e.els['ti-target'];                       // símbolo que falta
    e.BN.syncToView('objectives');
    assert.ok(e.els.bnPillIcon.innerHTML === '🎯' && e.els.bnPanelList.innerHTML.includes('>🎯<'));
    e.NM.groups.carga.items[0].icon = undefined;     // campo que falta
    e.BN.syncToView('teamload');
    assert.strictEqual(e.els.bnPillIcon.innerHTML, '🔥');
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
    e.BN.syncToView('objectives'); assert.strictEqual(indX(e), 'translateX(300%)');
    e.BN.syncToView('wellness'); assert.strictEqual(indX(e), 'translateX(200%)');
});

test('indicador: con el cajón «Más» abierto va a «Más» y al cerrarlo vuelve a la pestaña activa', () => {
    const e = loadBottomNav(); e.BN.init(); e.tap('carga');
    e.BN.toggleMore(); assert.strictEqual(indX(e), 'translateX(300%)');
    e.BN.closeMore(); assert.strictEqual(indX(e), 'translateX(100%)');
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

test('scroll: bajar esconde la píldora y subir la vuelve a mostrar', () => {
    const e = scrolling();
    e.scroll(200); assert.ok(e.away(), 'al bajar se esconde');
    e.scroll(150); assert.ok(!e.away(), 'al subir se muestra');
    e.scroll(400); assert.ok(e.away());
});

test('scroll: el umbral es de 8px y el desplazamiento pequeño se acumula (no parpadea)', () => {
    const e = scrolling();
    e.scroll(100); assert.ok(e.away());
    e.scroll(95); assert.ok(e.away(), '5px hacia arriba: por debajo del umbral, sigue escondida');
    e.scroll(92); assert.ok(!e.away(), '8px acumulados hacia arriba: se muestra');
    e.scroll(95); e.scroll(98); assert.ok(!e.away(), '6px hacia abajo: aún no');
    e.scroll(100); assert.ok(e.away(), '8px acumulados hacia abajo: se esconde');
});

test('scroll: arriba del todo (≤8px) la píldora siempre se ve', () => {
    const e = scrolling();
    e.scroll(300); assert.ok(e.away());
    e.scroll(8); assert.ok(!e.away());
    e.scroll(0); assert.ok(!e.away());
    e.scroll(40); e.scroll(70); assert.ok(e.away(), 'al volver a bajar desde arriba se esconde');
});

test('scroll: sin scroll real (contenido que cabe en pantalla) la píldora nunca se esconde', () => {
    const e = scrolling(); e.page.height = 800;
    e.scroll(50); e.scroll(120);
    assert.ok(!e.away());
});

test('scroll: con la lista abierta no se esconde, y abrirla muestra la píldora', () => {
    const e = scrolling();
    e.scroll(300); assert.ok(e.away());
    e.scroll(280); assert.ok(!e.away());
    e.BN.togglePanel();
    e.scroll(500); assert.ok(!e.away(), 'lista abierta: siempre visible');
    e.BN.closePanel(); e.scroll(600); assert.ok(e.away(), 'cerrada: vuelve a esconderse');
});

test('scroll: con un modal abierto la píldora se ve y no se esconde', () => {
    const e = scrolling();
    e.scroll(300); assert.ok(e.away());
    e.page.modal = true;
    e.scroll(400); assert.ok(!e.away(), 'con modal: se muestra');
    e.scroll(500); assert.ok(!e.away(), 'con modal: no se esconde');
    e.page.modal = false;
    e.scroll(560); assert.ok(e.away(), 'cerrado el modal: funciona como siempre');
});

test('scroll: cambiar de pantalla devuelve la píldora y reinicia la referencia', () => {
    const e = scrolling();
    e.scroll(300); assert.ok(e.away());
    e.BN.syncToView('calendar');
    assert.ok(!e.away());
    e.window.scrollY = 0; e.scroll(0);
    assert.ok(!e.away());
});

test('scroll: el rebote elástico de iOS (fuera del rango del documento) no esconde ni muestra', () => {
    const e = scrolling(); e.page.height = 1800;           // máximo = 1000
    e.scroll(1000); assert.ok(e.away());
    e.scroll(1040); assert.ok(e.away(), 'rebote por debajo del final: sigue igual');
    e.scroll(1012); e.scroll(1000); assert.ok(e.away(), 'vuelta del rebote: no cuenta como subir');
    e.scroll(-30);  assert.ok(!e.away(), 'rebote por arriba = arriba del todo');
});

test('scroll: un solo listener pasivo en window y un solo procesado por fotograma (aunque init se llame dos veces)', () => {
    const e = loadBottomNav(); e.BN.init(); e.BN.init();
    assert.strictEqual((e.winListeners.scroll || []).length, 1);
    assert.strictEqual(e.winListeners.scroll[0].opts.passive, true);
    e.BN.syncToView('teamload');
    e.window.scrollY = 300;
    e.winListeners.scroll[0].fn(); e.winListeners.scroll[0].fn(); e.winListeners.scroll[0].fn();
    assert.strictEqual(e.rafQueue.length, 1, 'tres eventos en el mismo fotograma → una sola tarea');
});

test('scroll: en Inicio (sin píldora) el scroll no rompe nada y al entrar en Carga la píldora está visible', () => {
    const e = loadBottomNav(); e.BN.init();
    e.scroll(300); e.scroll(500);
    e.BN.syncToView('teamload');
    assert.strictEqual(e.els.bnPill.hidden, false);
    assert.ok(!e.away());
});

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
    assert.ok(!htmlSinScript.includes('selectMore('), 'llamadas a selectMore escritas a mano');
    assert.ok(!/transitionend/.test(BN_CODE));
    assert.ok(!/window\.NavMenu/.test(BN_CODE), 'NavMenu es un const: window.NavMenu no existe');
});

test('index.html: el cajón nace cerrado y accesible; el botón "Más" declara aria-expanded', () => {
    assert.ok(/id="bnMoreMenu"[^>]*role="dialog"[^>]*aria-hidden="true"/.test(html));
    assert.ok(/id="bnMoreBtn"[^>]*aria-expanded="false"/.test(html));
    assert.ok(!/id="bnMoreMenu"[^>]*style="display:none"/.test(html), 'ya no depende de style inline');
});

test('CSS: la cápsula mide ≥44px, flota sobre el borde (con la zona segura del iPhone aparte) y --bn-total es su borde superior', () => {
    const root = /--bn-h:\s*(\d+)px/.exec(clean); assert.ok(root);
    assert.ok(+root[1] >= 44, `--bn-h=${root[1]}px < 44px (mínimo recomendado para pulsar en iOS)`);
    assert.ok(/--bn-bottom:\s*max\(8px,\s*calc\(env\(safe-area-inset-bottom, 0px\)\s*-\s*10px\)\)/.test(clean), 'separación inferior con zona segura');
    assert.ok(/--bn-total:\s*calc\(var\(--bn-h\)\s*\+\s*var\(--bn-bottom\)\)/.test(clean), '--bn-total = alto + separación = borde superior');
    const bar = rule('.bottom-nav').body;
    assert.ok(/height:\s*var\(--bn-h\)/.test(bar) && /bottom:\s*var\(--bn-bottom\)/.test(bar));
    assert.ok(!/padding-bottom/.test(bar), 'la zona segura ya no se rellena dentro de la barra');
});

test('CSS: la barra es una cápsula flotante — márgenes laterales ≥12px, esquinas ≥24px, borde, sombra, sin desenfoque ni overflow', () => {
    const bar = rule('.bottom-nav').body;
    assert.ok(/left:\s*max\(12px,\s*env\(safe-area-inset-left/.test(bar) && /right:\s*max\(12px,\s*env\(safe-area-inset-right/.test(bar));
    assert.ok(px(bar, 'border-radius') >= 24, 'esquinas redondeadas');
    assert.ok(/border:\s*1px solid var\(--border\)/.test(bar) && /box-shadow:/.test(bar) && /z-index:\s*200/.test(bar));
    assert.ok(!/backdrop-filter|overflow/.test(bar), 'sin backdrop-filter ni overflow (WebKit)');
    assert.ok(!/border-top/.test(bar) && !/left:\s*0\b/.test(bar), 'ya no es una banda a todo el ancho');
});

test('CSS: con el cajón «Más» abierto la cápsula sube sobre su fondo oscuro (1060 > 1050) y bajo el cajón (1100)', () => {
    const z = +/z-index:\s*(\d+)/.exec(rule('.bottom-nav.bn-more-open').body)[1];
    const ov = +/z-index:\s*(\d+)/.exec(rule('.bn-more-overlay').body)[1], menu = +/z-index:\s*(\d+)/.exec(rule('.bn-more-menu').body)[1];
    assert.ok(z > ov && z < menu, `${ov} < ${z} < ${menu}`);
});

test('CSS: icono + gap + etiqueta CABEN dentro del botón (antes sobresalían de la barra)', () => {
    const h = +/--bn-h:\s*(\d+)px/.exec(clean)[1];
    const icon = px(rule('.bottom-nav-btn .bn-icon').body, 'height');
    const btn = rule('.bottom-nav-btn').body;
    const gap = px(btn, 'gap'), labelLine = px(btn, 'font-size') * 1.1;
    const content = icon + gap + labelLine, available = h - 2;   // 2px = bordes superior e inferior de la cápsula
    assert.ok(content + 8 <= available, `contenido ${content.toFixed(1)}px no cabe con margen en ${available}px`);
});

test('CSS: el fondo oscuro del cajón cubre toda la pantalla y el cajón es una tarjeta flotante apoyada sobre la cápsula', () => {
    const ov = rule('.bn-more-overlay').body, menu = rule('.bn-more-menu').body;
    assert.ok(/bottom:\s*0\s*;/.test(ov) && /top:\s*0\s*;/.test(ov), 'el fondo llega al borde inferior (la cápsula va por encima)');
    assert.ok(/bottom:\s*calc\(var\(--bn-total, 60px\)\s*\+\s*8px\)/.test(menu), 'el cajón queda 8px sobre el borde superior de la cápsula');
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

test('CSS: PC e iPad (≥641px) intactos — barra, píldora y lista viven SOLO en @media (max-width: 640px)', () => {
    for (const needle of ['.nav-groups { display: none; }', '.bottom-nav {', '.bn-indicator {', '.bn-dock {\n        display: block;', '--bn-h: 56px', '.bn-pill:not([hidden]) {', '.bn-panel.bn-open {', '.bn-panel-overlay.bn-open {', 'body.has-pill {']) {
        const idx = clean.lastIndexOf(needle); assert.ok(idx >= 0, needle);
        assert.ok(enclosingAtRules(idx).some(h => /^@media\s*\(max-width:\s*640px\)/.test(h)), `${needle} fuera de @media (max-width: 640px)`);
    }
    // fuera de la media query la píldora y la lista NO existen (PC, iPad horizontal)
    const base = clean.indexOf('.bn-pill,\n.bn-panel,\n.bn-panel-overlay,\n.bn-dock { display: none; }');
    assert.ok(base >= 0 && enclosingAtRules(base).length === 0, 'falta .bn-pill, .bn-panel, .bn-panel-overlay { display: none } a nivel global');
    // y en escritorio el cajón sigue oculto
    const hide = clean.indexOf('#bnMoreBtn, #bnMoreMenu, #bnMoreOverlay');
    assert.ok(hide >= 0 && enclosingAtRules(hide).some(h => /min-width:\s*641px/.test(h)));
    const ov = clean.lastIndexOf('.bn-more-overlay { display: none !important; }');
    assert.ok(ov >= 0 && enclosingAtRules(ov).some(h => /min-width:\s*641px/.test(h)));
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

test('index.html: píldora y lista nacen ocultas, antes de la barra, con aria-expanded/aria-controls apuntando a la lista', () => {
    const pill = (html.match(/<button[^>]*id="bnPill"[\s\S]*?<\/button>/) || [''])[0];
    assert.ok(pill, 'falta #bnPill');
    assert.ok(/\bhidden\b/.test(pill.split('>')[0]), 'la píldora debe nacer con hidden');
    assert.ok(/type="button"/.test(pill) && /aria-expanded="false"/.test(pill) && /aria-controls="bnPanel"/.test(pill));
    assert.ok(/onclick="BottomNav\.togglePanel\(\)"/.test(pill));
    assert.ok(/<div[^>]*id="bnPanel"/.test(html) && !/<div[^>]*id="bnPanel"[^>]*\bhidden\b/.test(html), 'la lista se abre con la clase bn-open, no con hidden');
    assert.ok(!/<div[^>]*id="bnPanel"[^>]*bn-open/.test(html), 'la lista nace cerrada');
    assert.ok(html.indexOf('id="bnPill"') < html.indexOf('<nav class="bottom-nav"') && html.indexOf('id="bnPanel"') < html.indexOf('<nav class="bottom-nav"'));
    assert.ok(!/id="navSubBar"[^>]*id="bnPill"/.test(html) && !pill.includes('navSubBar'), 'la píldora NO se construye con #navSubBar');
});

test('index.html: la lista no tiene apartados escritos a mano (salen de NavMenu.groups)', () => {
    const htmlSinScript = html.replace(BN_CODE, '');
    assert.ok(!htmlSinScript.includes('class="bn-panel-item'), 'apartados a mano');
    assert.ok(!htmlSinScript.includes('selectPanel('), 'llamadas a selectPanel a mano');
    assert.ok(/<div[^>]*id="bnPanelList"[^>]*><\/div>/.test(html), 'la lista debe nacer vacía');
});

test('CSS: la píldora va fija, centrada SIN transform, justo sobre la barra, bajo ella (z-index 199) y con ≥44px', () => {
    const b = rule('.bn-pill:not([hidden])').body;
    assert.ok(/position:\s*fixed/.test(b) && /z-index:\s*199/.test(b));
    assert.ok(/bottom:\s*calc\(var\(--bn-total, 60px\)\s*\+\s*10px\)/.test(b), 'debe apoyarse en --bn-total + 10px');
    assert.ok(/left:\s*0/.test(b) && /right:\s*0/.test(b) && /margin:\s*0 auto/.test(b) && /width:\s*max-content/.test(b), 'centrada con margin auto');
    assert.ok(!/translateX/.test(b) && !/(^|[;\s])transform:/.test(b), 'sin transform fijo: la fase 3 lo usa para esconderla');
    assert.ok(/max-width:\s*calc\(100vw - 24px\)/.test(b));
    assert.ok(px(b, 'min-height') >= 44);
});

test('CSS: el texto de la píldora no recorta con overflow (bug de WebKit: no se pintaba tras esconder/mostrar), lleva color explícito y no desborda', () => {
    const l = rule('.bn-pill-label').body;
    assert.ok(!/overflow|text-overflow/.test(l), 'sin overflow en el texto');
    assert.ok(/color:\s*inherit/.test(l) && /-webkit-text-fill-color:\s*currentColor/.test(l) && /white-space:\s*nowrap/.test(l));
    assert.ok(/max-width:\s*calc\(100vw - 24px\)/.test(rule('.bn-pill:not([hidden])').body), 'el ancho lo limita la píldora');
});

test('CSS: la lista queda sobre la píldora, cabe en pantallas bajas (scroll interno) y sus apartados miden ≥44px', () => {
    const b = rule('.bn-panel').body;
    assert.ok(/position:\s*fixed/.test(b) && /z-index:\s*199/.test(b));
    assert.ok(!/overflow/.test(b), 'el elemento animado no debe recortar ni hacer scroll (WebKit)');
    const l = rule('.bn-panel-list').body;
    assert.ok(/overflow-y:\s*auto/.test(l) && /max-height:/.test(l), 'el scroll vive en .bn-panel-list');
    assert.ok(/bottom:\s*calc\(var\(--bn-total, 60px\)\s*\+\s*10px\s*\+\s*44px/.test(b), 'debe empezar justo encima de la píldora');
    assert.ok(/left:\s*0/.test(b) && /right:\s*0/.test(b) && /margin:\s*0 auto/.test(b) && !/translateX/.test(b), 'centrada con margin auto, sin translateX');
    assert.ok(px(rule('.bn-panel-item').body, 'min-height') >= 44);
});

test('CSS: la píldora solo se muestra con :not([hidden]) (el atributo hidden manda)', () => {
    assert.ok(!/(^|[}{;])\s*\.bn-pill\s*\{[^}]*display:\s*(flex|block)/.test(clean), '.bn-pill con display visible anularía hidden');
});

test('CSS: lista y fondo CERRADOS son inertes (visibility + pointer-events) y abiertos se ven y reciben toques', () => {
    for (const sel of ['.bn-panel', '.bn-panel-overlay']) {
        const closed = rule(sel).body, open = rule(sel + '.bn-open').body;
        assert.ok(/opacity:\s*0/.test(closed) && /visibility:\s*hidden/.test(closed) && /pointer-events:\s*none/.test(closed), `${sel} cerrado`);
        assert.ok(/opacity:\s*1/.test(open) && /visibility:\s*visible/.test(open) && /pointer-events:\s*auto/.test(open), `${sel} abierto`);
        assert.ok(/visibility 0s linear/.test(closed), `${sel}: al cerrar, visibility espera a que acabe el fundido`);
    }
});

test('CSS: la animación de la lista usa SOLO opacity y transform (nada que fuerce layout)', () => {
    for (const sel of ['.bn-panel', '.bn-panel.bn-open', '.bn-panel-overlay', '.bn-panel-overlay.bn-open', '.bn-pill-chevron', '.bn-pill:not([hidden])', '.bn-pill--away:not([hidden])']) {
        const tr = /transition:\s*([^;]+);/.exec(rule(sel).body); assert.ok(tr, `${sel} sin transition`);
        const props = tr[1].split(',').map(s => s.trim().split(/\s+/)[0]);
        assert.ok(props.every(p => ['opacity', 'transform', 'visibility'].includes(p)), `${sel} anima ${props}`);
    }
});

test('CSS: prefers-reduced-motion quita las transiciones de la lista, el fondo y el chevron', () => {
    const idx = clean.lastIndexOf('.bn-panel, .bn-panel-overlay, .bn-pill-chevron');
    assert.ok(idx >= 0);
    const at = enclosingAtRules(idx);
    assert.ok(at.some(h => /prefers-reduced-motion:\s*reduce/.test(h)) && at.some(h => /max-width:\s*640px/.test(h)));
    assert.ok(/transition:\s*none/.test(clean.slice(idx, clean.indexOf('}', idx))));
});

test('CSS/HTML: el fondo de la lista queda bajo la píldora y la cápsula (z-index 198 < 199 < 200), bloquea el arrastre y cierra al tocarlo', () => {
    const o = rule('.bn-panel-overlay').body;
    assert.ok(/bottom:\s*0\s*;/.test(o) && /z-index:\s*198/.test(o) && /touch-action:\s*none/.test(o), 'cubre toda la pantalla; la cápsula (200) queda por encima');
    assert.ok(/<div[^>]*id="bnPanelOverlay"[^>]*onclick="BottomNav\.closePanel\(\)"/.test(html));
    assert.ok(/getElementById\('bnPanelOverlay'\)/.test(BN_CODE) && /touchmove/.test(BN_CODE.slice(BN_CODE.indexOf('init() {'))));
});

test('CSS: la píldora escondida baja hacia la barra, se desvanece y queda inerte (sin teclado ni toques)', () => {
    const a = rule('.bn-pill--away:not([hidden])').body;
    assert.ok(/transform:\s*translateY\(calc\(100% \+ 10px\)\)/.test(a), 'se desliza hasta quedar bajo la barra');
    assert.ok(/opacity:\s*0/.test(a) && /visibility:\s*hidden/.test(a) && /pointer-events:\s*none/.test(a));
    assert.ok(/visibility 0s linear 0\.2s/.test(a), 'visibility espera al final del deslizamiento');
    assert.ok(/transition:[^;]*transform[^;]*opacity/.test(rule('.bn-pill:not([hidden])').body));
    assert.ok(/z-index:\s*199/.test(rule('.bn-pill:not([hidden])').body), 'por debajo de la barra (200), que la tapa al esconderse');
});

test('CSS: prefers-reduced-motion también quita las transiciones de la píldora', () => {
    const idx = clean.lastIndexOf('.bn-panel, .bn-panel-overlay, .bn-pill-chevron');
    const blk = clean.slice(idx, clean.indexOf('}', idx));
    assert.ok(blk.includes('.bn-pill:not([hidden])') && blk.includes('.bn-pill--away:not([hidden])'));
});

test('CSS: con la píldora visible el contenido deja sitio (has-pill ≥ píldora 44px + 10px de separación)', () => {
    const idx = clean.indexOf('body { padding-bottom: calc(var(--bn-total) + 8px); }');
    assert.ok(idx >= 0 && enclosingAtRules(idx).some(h => /^@media\s*\(max-width:\s*640px\)/.test(h)));
    const extra = +/body\.has-pill\s*\{\s*padding-bottom:\s*calc\(var\(--bn-total\)\s*\+\s*(\d+)px\)/.exec(clean)[1];
    assert.ok(extra >= 44 + 10 + 8, `has-pill deja ${extra}px (<62px)`);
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

test('iconos: cada icon de NavMenu.groups tiene su <symbol> y no sobra ningún símbolo', () => {
    const symbols = [...html.matchAll(/<symbol id="ti-([a-z0-9-]+)" viewBox="0 0 24 24">/g)].map(x => x[1]);
    assert.strictEqual(new Set(symbols).size, symbols.length, 'símbolos repetidos');
    const NM = loadBottomNav().NM;
    const used = new Set(['dots']);   // "Más" no es un grupo de NavMenu
    for (const g of Object.values(NM.groups)) { if (g.icon) used.add(g.icon); (g.items || []).forEach(i => used.add(i.icon)); }
    for (const u of used) assert.ok(symbols.includes(u), `falta el símbolo ti-${u}`);
    for (const s of symbols) assert.ok(used.has(s), `símbolo sin usar: ti-${s}`);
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
    assert.ok(/bottom:\s*0/.test(b) && !/height:/.test(b), 'el indicador ocupa el alto de la cápsula');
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

test('zócalo: hay un elemento decorativo justo antes de la barra y no se usa para nada más', () => {
    assert.ok(/<div class="bn-dock" aria-hidden="true"><\/div>\s*<nav class="bottom-nav"/.test(html));
    assert.strictEqual((html.match(/class="bn-dock"/g) || []).length, 1);
});

test('CSS: el zócalo tapa de lado a lado desde el borde de la pantalla hasta el borde superior de la cápsula (--bn-total), opaco y del color de la página', () => {
    const b = rule('.bn-dock').body;
    assert.ok(/position:\s*fixed/.test(b) && /left:\s*0/.test(b) && /right:\s*0/.test(b) && /bottom:\s*0/.test(b));
    assert.ok(/height:\s*var\(--bn-total\)/.test(b), 'llega hasta el borde superior de la cápsula');
    assert.ok(/background:\s*var\(--bg-app\)/.test(b), 'mismo color que el fondo de la página, opaco');
    assert.ok(/border-top:\s*1px solid var\(--border\)/.test(b));
    assert.ok(!/backdrop-filter|opacity|overflow|rgba/.test(b), 'sin transparencia, desenfoque ni overflow');
});

test('CSS: la regla del zócalo en móvil va DESPUÉS del display:none de la base (misma especificidad: si va antes, el zócalo no se vería)', () => {
    const base = clean.indexOf('.bn-pill,\n.bn-panel,\n.bn-panel-overlay,\n.bn-dock { display: none; }');
    const media = clean.indexOf('.bn-dock {\n        display: block;');
    assert.ok(base >= 0 && media > base);
});

test('CSS: capas del zócalo — sobre el contenido, bajo los fondos oscuros (198/1050, que lo oscurecen) y bajo la cápsula (200)', () => {
    const dock = +/z-index:\s*(\d+)/.exec(rule('.bn-dock').body)[1];
    const lista = +/z-index:\s*(\d+)/.exec(rule('.bn-panel-overlay').body)[1];
    const mas = +/z-index:\s*(\d+)/.exec(rule('.bn-more-overlay').body)[1];
    const bar = +/z-index:\s*(\d+)/.exec(rule('.bottom-nav').body)[1];
    assert.ok(dock > 190 && dock < lista && lista < bar && bar < mas, `${dock} < ${lista} < ${bar} < ${mas}`);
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
