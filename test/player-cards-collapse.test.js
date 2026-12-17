// test/player-cards-collapse.test.js
// Equipo → Jugadoras: tarjetas plegables en todos los anchos, en 2 columnas, sin chips (app-players.js + styles.css).
//  · todas salen colapsadas · tocar la cabecera abre/cierra solo esa tarjeta (sin repintar) · el ⋮ no despliega
//  · la cabecera es siempre un botón accesible (role, tabindex, aria-expanded)
//  · la lista se reparte en 2 columnas independientes (primera mitad | segunda mitad)
//  · los chips de Equipo ya no existen (el CSS de chips sigue, lo usan otras pantallas)
//  · el CSS del plegado vale en todos los anchos; las 2 columnas pasan a 1 solo en ≤768 px
// Ejecutar con:  node test/player-cards-collapse.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

const list = { innerHTML: '', _l: {}, cards: [],
    addEventListener(t, f) { this._l[t] = f; },
    querySelectorAll(sel) { return sel === '.player-card' ? this.cards : []; } };
// Botón «Expandir/Colapsar todas»: solo icono (aria-label, title y el href del <use> siguen al estado)
const useEl = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
const toggleBtn = { hidden: true, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
    querySelector(sel) { return sel === 'use' ? useEl : null; } };
const toggleLabel = () => toggleBtn.attrs['aria-label'];
const ctx = vm.createContext({
    console, Date, Math, JSON, Set, Map, Object, Array, Number, String, parseInt, parseFloat, isNaN, Promise, setTimeout,
    document: { getElementById: id => ({ playersList: list, playersToggleAllBtn: toggleBtn })[id] || null },
    window: {},
    requestAnimationFrame: () => {},
    rpeTracker: null,
    PlayerTokens: { get: () => '#111111', avatar: () => '<span class="player-token-dot"></span>' },
    esc: s => String(s),
});
// Icon real (el de security.js): se evalúa solo su bloque para no cargar el resto de security.js
const SEC = fs.readFileSync(path.join(ROOT, 'security.js'), 'utf8');
vm.runInContext(SEC.slice(SEC.indexOf('const Icon = {'), SEC.indexOf('window.Icon = Icon;')) + '\nglobalThis.Icon = Icon;', ctx);
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app-players.js'), 'utf8'), ctx);

function makeTracker(n = 3) {
    const T = vm.runInContext('new RPETracker()', ctx);
    T.players = Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), name: 'Jugadora' + (i + 1), number: i + 4 }));
    T.sessions = [];
    T.dndCalls = 0;
    T._renderPlayersNamesBanner = T._renderPlayersBajas = () => {};
    T._initRosterDragAndDrop = () => { T.dndCalls++; };
    T.playerDisplayName = p => p.name;
    T.calculateAcuteChronicRatio = () => ({ ratio: 1.1 });
    T.getRatioColor = () => '#000';
    T.countUniqueSessions = s => s.length;
    list.innerHTML = ''; list._l = {}; list.cards = []; list._playerCardsBound = false;
    toggleBtn.hidden = true; toggleBtn.attrs = {}; useEl.attrs = {};
    return T;
}
const cardsIn = html => [...html.matchAll(/class="player-card (player-card--(?:collapsed|expanded))"[^>]*data-player-id="([^"]+)"/g)]
    .map(m => ({ id: m[2], state: m[1].replace('player-card--', '') }));
const states = T => { T.renderPlayers(); return Object.fromEntries(cardsIn(list.innerHTML).map(c => [c.id, c.state])); };
const columns = html => html.split('<div class="player-col">').slice(1).map(c => cardsIn(c).map(x => x.id));

function fakeCard(id, open) {
    const cls = new Set(['player-card', open ? 'player-card--expanded' : 'player-card--collapsed']);
    const info = { attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); },
        closest(sel) { return sel === '.player-info' ? this : sel === '.player-card' ? card : null; } };
    const card = { dataset: { playerId: id }, cls, info,
        classList: { toggle(c, on) { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) },
        querySelector: s => (s === '.player-info' ? info : null) };
    return card;
}
const clickOnHeader = card => ({ target: { closest: s => (s === '.player-info' ? card.info : null) } });
const clickOnMenu = () => ({ target: { closest: () => null } });

console.log('\nTarjetas plegables de Equipo');

test('todas las tarjetas salen colapsadas, con su chevron', () => {
    const T = makeTracker();
    assert.deepStrictEqual(states(T), { p1: 'collapsed', p2: 'collapsed', p3: 'collapsed' });
    assert.strictEqual((list.innerHTML.match(/player-card-chevron/g) || []).length, 3);
    assert.ok(!list.innerHTML.includes('player-card--expanded'));
});

test('la fila colapsada conserva nombre, número, tendencia y ⋮ (siguen en el HTML)', () => {
    const T = makeTracker(1);
    T.sessions = [
        { playerId: 'p1', rpe: 5, duration: 60, date: new Date(Date.now() - 2 * 86400000).toISOString() },
        { playerId: 'p1', rpe: 5, duration: 60, date: new Date(Date.now() - 9 * 86400000).toISOString() },
    ];
    T.renderPlayers();
    const h = list.innerHTML;
    assert.ok(h.includes('Jugadora1') && h.includes('#4'), 'nombre y número');
    assert.ok(h.includes('player-trend'), 'tendencia');
    assert.ok(h.includes('player-menu-btn'), '⋮');
});

test('la cabecera es siempre un botón accesible y aria-expanded sigue al estado', () => {
    const T = makeTracker(2);
    T._playerCardsOpenSet().add('p2');
    T.renderPlayers();
    const heads = [...list.innerHTML.matchAll(/<div class="player-info"([^>]*)>/g)].map(m => m[1]);
    assert.strictEqual(heads.length, 2);
    heads.forEach(h => assert.ok(h.includes('role="button"') && h.includes('tabindex="0"')));
    assert.ok(heads[0].includes('aria-expanded="false"'));
    assert.ok(heads[1].includes('aria-expanded="true"'));
});

test('un repintado conserva las tarjetas abiertas con el dedo', () => {
    const T = makeTracker();
    T._playerCardsOpenSet().add('p2');
    assert.deepStrictEqual(states(T), { p1: 'collapsed', p2: 'expanded', p3: 'collapsed' });
    assert.deepStrictEqual(states(T), { p1: 'collapsed', p2: 'expanded', p3: 'collapsed' });
});

test('tocar la cabecera abre y cierra solo esa tarjeta, sin repintar la lista', () => {
    const T = makeTracker();
    T.renderPlayers();
    const html0 = list.innerHTML;
    list.cards = [fakeCard('p1'), fakeCard('p2'), fakeCard('p3')];
    list._l.click(clickOnHeader(list.cards[1]));
    assert.ok(list.cards[1].cls.has('player-card--expanded') && !list.cards[1].cls.has('player-card--collapsed'));
    assert.strictEqual(list.cards[1].info.attrs['aria-expanded'], 'true');
    assert.ok(list.cards[0].cls.has('player-card--collapsed') && list.cards[2].cls.has('player-card--collapsed'));
    list._l.click(clickOnHeader(list.cards[1]));
    assert.ok(list.cards[1].cls.has('player-card--collapsed'));
    assert.strictEqual(list.cards[1].info.attrs['aria-expanded'], 'false');
    assert.strictEqual(list.innerHTML, html0, 'no se ha repintado');
    assert.strictEqual(T._playerCardsExpanded.size, 0);
});

test('el toque en el ⋮ (fuera de .player-info) no despliega la tarjeta', () => {
    const T = makeTracker();
    T.renderPlayers();
    list.cards = [fakeCard('p1')];
    list._l.click(clickOnMenu());
    assert.ok(list.cards[0].cls.has('player-card--collapsed'));
    assert.strictEqual(T._playerCardsExpanded.size, 0);
});

test('Enter y Espacio en la cabecera la despliegan; otras teclas no', () => {
    const T = makeTracker();
    T.renderPlayers();
    list.cards = [fakeCard('p1')];
    let prevented = 0;
    const key = k => ({ key: k, target: clickOnHeader(list.cards[0]).target, preventDefault() { prevented++; } });
    list._l.keydown(key('a'));
    assert.ok(list.cards[0].cls.has('player-card--collapsed'));
    list._l.keydown(key('Enter'));
    assert.ok(list.cards[0].cls.has('player-card--expanded'));
    list._l.keydown(key(' '));
    assert.ok(list.cards[0].cls.has('player-card--collapsed'));
    assert.strictEqual(prevented, 2);
});

test('el listener se registra una sola vez aunque se pinte varias veces', () => {
    const T = makeTracker();
    let adds = 0;
    const orig = list.addEventListener;
    list.addEventListener = function (t, f) { adds++; return orig.call(this, t, f); };
    T.renderPlayers(); T.renderPlayers(); T.renderPlayers();
    list.addEventListener = orig;
    assert.strictEqual(adds, 2, 'click + keydown, una vez');
});

console.log('\nBotón Expandir todas / Colapsar todas');

test('al pintar, el botón aparece con «Expandir todas» (icono ⌄) y se oculta sin plantilla', () => {
    let T = makeTracker(3); T.renderPlayers();
    assert.strictEqual(toggleBtn.hidden, false);
    assert.strictEqual(toggleLabel(), 'Expandir todas');
    assert.strictEqual(toggleBtn.attrs.title, 'Expandir todas');
    assert.strictEqual(useEl.attrs.href, '#ti-chevrons-down');
    T = makeTracker(0); T.renderPlayers();
    assert.strictEqual(toggleBtn.hidden, true);
    T = makeTracker(2); T.players.forEach(p => { p.archived = true; }); T.renderPlayers();
    assert.strictEqual(toggleBtn.hidden, true, 'solo bajas = sin tarjetas');
});

test('con todas abiertas el icono pasa a ⌃ y la etiqueta a «Colapsar todas»; al cerrar, vuelve', () => {
    const T = makeTracker(2); T.renderPlayers();
    list.cards = [fakeCard('p1'), fakeCard('p2')];
    T._playerCardsToggleAll();
    assert.strictEqual(useEl.attrs.href, '#ti-chevrons-up');
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
    T._playerCardsToggleAll();
    assert.strictEqual(useEl.attrs.href, '#ti-chevrons-down');
    assert.strictEqual(toggleLabel(), 'Expandir todas');
});

test('«Expandir todas» abre todas las tarjetas sin repintar y el botón pasa a «Colapsar todas»', () => {
    const T = makeTracker(3); T.renderPlayers();
    const html0 = list.innerHTML;
    list.cards = [fakeCard('p1'), fakeCard('p2'), fakeCard('p3')];
    T._playerCardsToggleAll();
    list.cards.forEach(c => {
        assert.ok(c.cls.has('player-card--expanded') && !c.cls.has('player-card--collapsed'));
        assert.strictEqual(c.info.attrs['aria-expanded'], 'true');
    });
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
    assert.strictEqual(list.innerHTML, html0, 'no se ha repintado');
    assert.deepStrictEqual([...T._playerCardsExpanded].sort(), ['p1', 'p2', 'p3']);
});

test('«Colapsar todas» cierra todas y vacía el estado', () => {
    const T = makeTracker(3); T.renderPlayers();
    list.cards = [fakeCard('p1', true), fakeCard('p2', true), fakeCard('p3', true)];
    ['p1', 'p2', 'p3'].forEach(id => T._playerCardsOpenSet().add(id));
    T._syncPlayerCardsToggleAll();
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
    T._playerCardsToggleAll();
    list.cards.forEach(c => assert.ok(c.cls.has('player-card--collapsed')));
    assert.strictEqual(T._playerCardsExpanded.size, 0);
    assert.strictEqual(toggleLabel(), 'Expandir todas');
});

test('con alguna abierta, el botón sigue diciendo «Expandir todas» y abre las que faltan', () => {
    const T = makeTracker(3); T.renderPlayers();
    list.cards = [fakeCard('p1'), fakeCard('p2'), fakeCard('p3')];
    list._l.click(clickOnHeader(list.cards[0]));
    assert.strictEqual(toggleLabel(), 'Expandir todas');
    T._playerCardsToggleAll();
    list.cards.forEach(c => assert.ok(c.cls.has('player-card--expanded')));
});

test('abrir las tarjetas una a una hasta la última cambia el botón a «Colapsar todas» (y al revés)', () => {
    const T = makeTracker(2); T.renderPlayers();
    list.cards = [fakeCard('p1'), fakeCard('p2')];
    list._l.click(clickOnHeader(list.cards[0]));
    list._l.click(clickOnHeader(list.cards[1]));
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
    list._l.click(clickOnHeader(list.cards[1]));
    assert.strictEqual(toggleLabel(), 'Expandir todas');
});

test('las bajas no cuentan: abrir a las activas basta para «Colapsar todas»', () => {
    const T = makeTracker(3);
    T.players[2].archived = true;
    T.renderPlayers();
    T._playerCardsToggleAll();
    assert.deepStrictEqual([...T._playerCardsExpanded].sort(), ['p1', 'p2']);
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
});

test('tras «Expandir todas», un repintado conserva todas abiertas', () => {
    const T = makeTracker(3); T.renderPlayers();
    T._playerCardsToggleAll();
    assert.deepStrictEqual(states(T), { p1: 'expanded', p2: 'expanded', p3: 'expanded' });
    assert.strictEqual(toggleLabel(), 'Colapsar todas');
});

test('index.html: cabecera con ⇕ · Añadir · ⋯ en ese orden, solo iconos Tabler y sin la barra antigua', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const head = html.slice(html.indexOf('<div class="players-header">'), html.indexOf('id="playersNamesBanner"'));
    const pos = ['id="playersToggleAllBtn"', 'id="addPlayerBtn"', 'id="playersMoreBtn"'].map(k => head.indexOf(k));
    assert.ok(pos.every(i => i > 0) && pos[0] < pos[1] && pos[1] < pos[2], 'orden: expandir, añadir, más');
    assert.ok(/id="playersToggleAllBtn"[^>]*aria-label="Expandir todas"[^>]*hidden/.test(head), 'solo icono, con aria-label y oculto de inicio');
    assert.ok(/id="playersToggleAllBtn"[^>]*onclick="window\.rpeTracker\?\._playerCardsToggleAll\(\)"/.test(head));
    assert.ok(/id="playersMoreBtn"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*showPlayersHeaderMenu\(this, event\)/.test(head));
    assert.ok(/id="addPlayerBtn" class="btn-ui"/.test(head), 'Añadir sin acento naranja ni btn-primary');
    assert.ok(!/btn-primary|btn-secondary|📄|📋/.test(head), 'sin estilo antiguo ni emojis en los botones');
    assert.ok(!html.includes('playersToolbar') && !html.includes('bulkImportPlayersBtn'));
});
test('el sprite incluye los iconos que usa la cabecera', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ['plus', 'file-text', 'chevrons-down', 'chevrons-up', 'dots', 'clipboard-list']
        .forEach(n => assert.ok(html.includes(`<symbol id="ti-${n}"`), 'falta ti-' + n));
});

console.log('\nDos columnas y sin chips');

test('la lista se reparte en 2 columnas: primera mitad | segunda mitad', () => {
    let T = makeTracker(6); T.renderPlayers();
    assert.deepStrictEqual(columns(list.innerHTML), [['p1', 'p2', 'p3'], ['p4', 'p5', 'p6']]);
    T = makeTracker(5); T.renderPlayers();
    assert.deepStrictEqual(columns(list.innerHTML), [['p1', 'p2', 'p3'], ['p4', 'p5']]);
    T = makeTracker(1); T.renderPlayers();
    assert.deepStrictEqual(columns(list.innerHTML), [['p1'], []]);
});

test('las bajas no salen y el reparto cuenta solo a la plantilla actual', () => {
    const T = makeTracker(5);
    T.players[0].archived = true; T.players[3].archived = true;
    T.renderPlayers();
    assert.deepStrictEqual(columns(list.innerHTML), [['p2', 'p3'], ['p5']]);
});

test('sin jugadoras o todas de baja sale el aviso, sin columnas', () => {
    let T = makeTracker(0);
    assert.doesNotThrow(() => T.renderPlayers());
    assert.ok(list.innerHTML.includes('No hay jugadoras registradas') && !list.innerHTML.includes('player-col'));
    T = makeTracker(2); T.players.forEach(p => { p.archived = true; });
    T.renderPlayers();
    assert.ok(list.innerHTML.includes('Todas las jugadoras están de baja') && !list.innerHTML.includes('player-col'));
});

test('el reordenar con arrastre sigue activo y recibe todo el contenedor', () => {
    const T = makeTracker(4);
    T.renderPlayers();
    assert.strictEqual(T.dndCalls, 1);
});

test('los chips de Equipo ya no existen (ni funciones, ni contenedor, ni filtro)', () => {
    const T = makeTracker();
    ['_renderPlayerFilterChips', '_playerFilterToggle', '_playerFilterSelectAll', '_playerCardsCollapsible', '_syncPlayerCardsA11y']
        .forEach(f => assert.strictEqual(T[f], undefined, f + ' debería haberse borrado'));
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(!html.includes('playerFilterChips'), 'index.html aún tiene #playerFilterChips');
    assert.ok(!/_playerFilterSelected/.test(fs.readFileSync(path.join(ROOT, 'app-players.js'), 'utf8')));
});

test('los chips del resto de pantallas siguen (su CSS no se ha tocado)', () => {
    const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
    assert.ok(/\.player-filter-chip \{/.test(css) && /\.player-filter-chips \{/.test(css));
    assert.ok(/player-filter-chip/.test(fs.readFileSync(path.join(ROOT, 'app-sessions.js'), 'utf8')));
});

// ---- CSS
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const depthAt = (text, idx) => { let d = 0; for (let i = 0; i < idx; i++) { if (text[i] === '{') d++; else if (text[i] === '}') d--; } return d; };
function mediaBlock(text, header) {
    const i = text.indexOf(header);
    if (i < 0) return null;
    let depth = 0;
    for (let j = text.indexOf('{', i); j < text.length; j++) {
        if (text[j] === '{') depth++;
        if (text[j] === '}' && --depth === 0) return text.slice(i, j + 1);
    }
    return null;
}
test('el plegado y el apilado de la tarjeta valen en todos los anchos (fuera de @media por ancho)', () => {
    // La animación del chevron va en @media (prefers-reduced-motion), que no es de ancho: por eso se busca el bloque con display:block
    const chevron = css.search(/\.player-card-chevron \{\s*display: block/);
    const reglas = { chevron, stats: css.lastIndexOf('.player-card--collapsed .player-stats'),
        colapsada: css.lastIndexOf('.player-card--collapsed {'), cabecera: css.lastIndexOf('.player-info {') };
    Object.entries(reglas).forEach(([nombre, i]) => {
        assert.ok(i > 0, 'falta la regla de ' + nombre);
        assert.strictEqual(depthAt(css, i), 0, nombre + ' está dentro de una @media');
    });
});
test('colapsada oculta meta, estadísticas y sparkline; expandida no oculta nada', () => {
    const hide = css.match(/\.player-card--collapsed \.player-meta,[\s\S]*?\{[^}]*display:\s*none/);
    assert.ok(hide && /player-stats/.test(hide[0]) && /player-sparkline-row/.test(hide[0]));
    assert.ok(!/player-card--expanded[^{]*\{[^}]*display:\s*none/.test(css));
});
test('2 columnas por defecto y una sola en ≤768 px', () => {
    const i = css.indexOf('#playersList {');
    assert.ok(i > 0 && depthAt(css, i) === 0);
    assert.ok(/#playersList \{[^}]*grid-template-columns:\s*1fr 1fr/.test(css), 'dos columnas');
    const mobile = mediaBlock(css.slice(i), '@media (max-width: 768px)');
    assert.ok(mobile && /#playersList \{\s*display:\s*block/.test(mobile), 'una columna en iPhone');
});
test('el asa de arrastrar solo se oculta en táctil, no por ancho', () => {
    const block = mediaBlock(css, '@media (hover: none)');
    assert.ok(block && block.includes('.player-card-drag-handle'));
});
test('.btn-ui es la única fuente del aspecto (sin .dqa-btn) y respeta [hidden]; «jugadora» se oculta en iPhone', () => {
    assert.ok(/\.btn-ui \{\s*display: flex/.test(css) && !css.includes('dqa-btn'), 'una sola fuente del aspecto');
    assert.ok(/\.btn-ui\[hidden\] \{\s*display:\s*none/.test(css));
    assert.ok(css.indexOf('.btn-ui[hidden]') > css.indexOf('.btn-ui {\n    display: flex'), 'el [hidden] va después');
    assert.ok(/\.btn-ui--icon \{[^}]*width:\s*40px/.test(css));
    const mobile = mediaBlock(css.slice(css.indexOf('.btn-ui-extra') - 40), '@media (max-width: 768px)');
    assert.ok(mobile && /\.btn-ui-extra \{\s*display:\s*none/.test(mobile));
    assert.ok(!/players-toolbar|players-toggle-all-btn/.test(css), 'sin restos de la barra antigua');
});
test('el CSS tiene las llaves balanceadas', () => {
    assert.strictEqual(css.split('{').length, css.split('}').length);
});

(async () => {
    let passed = 0, failed = 0;
    for (const { name, fn } of queue) {
        try { await fn(); console.log(`  ✅ ${name}`); passed++; }
        catch (e) { console.log(`  ❌ ${name}\n     ${e.message}`); failed++; }
    }
    console.log(`\n${failed ? '❌' : '✅'} ${passed} OK, ${failed} fallos`);
    process.exit(failed ? 1 : 0);
})();
