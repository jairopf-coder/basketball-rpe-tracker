// test/player-cards-collapse.test.js
// Equipo → Jugadoras en iPhone: tarjetas plegables (app-players.js + styles.css).
//  · sin filtro todas salen colapsadas · los chips abren las tarjetas que seleccionan · «Todas» las cierra
//  · tocar la cabecera abre/cierra solo esa tarjeta (sin repintar) · el ⋮ no despliega
//  · fuera de iPhone (>768 px) el toque no hace nada y la cabecera no es un botón
//  · el CSS del plegado solo existe dentro de @media (max-width: 768px)
// Ejecutar con:  node test/player-cards-collapse.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

let mobile = true;
const list = { innerHTML: '', _l: {}, cards: [],
    addEventListener(t, f) { this._l[t] = f; },
    querySelectorAll(sel) { return sel === '.player-card' ? this.cards : []; } };
const ctx = vm.createContext({
    console, Date, Math, JSON, Set, Map, Object, Array, Number, String, parseInt, parseFloat, isNaN, Promise, setTimeout,
    document: { getElementById: id => (id === 'playersList' ? list : null) },
    window: { matchMedia: q => ({ matches: mobile && /768/.test(q), addEventListener() {} }) },
    requestAnimationFrame: () => {},
    rpeTracker: null,
    PlayerTokens: { get: () => '#111111', avatar: () => '<span class="player-token-dot"></span>' },
    esc: s => String(s),
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app-players.js'), 'utf8'), ctx);

function makeTracker(n = 3) {
    const T = vm.runInContext('new RPETracker()', ctx);
    T.players = Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), name: 'Jugadora' + (i + 1), number: i + 4 }));
    T.sessions = [];
    T._renderPlayersNamesBanner = T._renderPlayersBajas = T._initRosterDragAndDrop = () => {};
    T.playerDisplayName = p => p.name;
    T.calculateAcuteChronicRatio = () => ({ ratio: 1.1 });
    T.getRatioColor = () => '#000';
    T.countUniqueSessions = s => s.length;
    list.innerHTML = ''; list._l = {}; list.cards = []; list._playerCardsBound = false;
    mobile = true;
    return T;
}
const cardsIn = html => [...html.matchAll(/class="player-card (player-card--(?:collapsed|expanded))"[^>]*data-player-id="([^"]+)"/g)]
    .map(m => ({ id: m[2], state: m[1].replace('player-card--', '') }));
const states = T => { T.renderPlayers(); return Object.fromEntries(cardsIn(list.innerHTML).map(c => [c.id, c.state])); };

function fakeCard(id, open) {
    const cls = new Set(['player-card', open ? 'player-card--expanded' : 'player-card--collapsed']);
    const info = { attrs: {}, hasAttribute(k) { return k in this.attrs; }, setAttribute(k, v) { this.attrs[k] = String(v); },
        removeAttribute(k) { delete this.attrs[k]; }, closest(sel) { return sel === '.player-info' ? this : sel === '.player-card' ? card : null; } };
    const card = { dataset: { playerId: id }, cls, info,
        classList: { toggle(c, on) { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) },
        querySelector: s => (s === '.player-info' ? info : null) };
    return card;
}
const clickOnHeader = card => ({ target: { closest: s => (s === '.player-info' ? card.info : null) } });
const clickOnMenu = () => ({ target: { closest: () => null } });

console.log('\nTarjetas plegables de Equipo');

test('sin filtro todas las tarjetas salen colapsadas, con su chevron', () => {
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

test('elegir un chip expande esa tarjeta; con dos chips se expanden las dos', () => {
    const T = makeTracker();
    T._playerFilterToggle('p2');
    assert.deepStrictEqual(states(T), { p2: 'expanded' });
    T._playerFilterToggle('p3');
    assert.deepStrictEqual(states(T), { p2: 'expanded', p3: 'expanded' });
});

test('quitar un chip deja el resto expandido; quitar el último vuelve a «Todas» colapsada', () => {
    const T = makeTracker();
    T._playerFilterToggle('p1'); T._playerFilterToggle('p2');
    T._playerFilterToggle('p1');
    assert.deepStrictEqual(states(T), { p2: 'expanded' });
    T._playerFilterToggle('p2');
    assert.deepStrictEqual(states(T), { p1: 'collapsed', p2: 'collapsed', p3: 'collapsed' });
    assert.strictEqual(T._playerCardsExpanded.size, 0);
});

test('«Todas» colapsa todo aunque hubiera tarjetas abiertas con el dedo', () => {
    const T = makeTracker();
    T.renderPlayers();
    T._playerCardsOpenSet().add('p1');
    T._playerFilterToggle('p3');
    T._playerFilterSelectAll();
    assert.deepStrictEqual(states(T), { p1: 'collapsed', p2: 'collapsed', p3: 'collapsed' });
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
    assert.ok(list.cards[0].cls.has('player-card--collapsed') && list.cards[2].cls.has('player-card--collapsed'));
    list._l.click(clickOnHeader(list.cards[1]));
    assert.ok(list.cards[1].cls.has('player-card--collapsed'));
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

test('fuera de iPhone (>768 px) tocar la tarjeta no hace nada', () => {
    const T = makeTracker();
    T.renderPlayers();
    list.cards = [fakeCard('p1')];
    mobile = false;
    list._l.click(clickOnHeader(list.cards[0]));
    assert.ok(list.cards[0].cls.has('player-card--collapsed'));
    assert.strictEqual(T._playerCardsExpanded.size, 0);
});

test('la cabecera es un botón accesible solo en iPhone, y aria-expanded sigue al estado', () => {
    const T = makeTracker();
    T.renderPlayers();
    list.cards = [fakeCard('p1', true), fakeCard('p2', false)];
    T._syncPlayerCardsA11y(list);
    assert.strictEqual(list.cards[0].info.attrs.role, 'button');
    assert.strictEqual(list.cards[0].info.attrs.tabindex, '0');
    assert.strictEqual(list.cards[0].info.attrs['aria-expanded'], 'true');
    assert.strictEqual(list.cards[1].info.attrs['aria-expanded'], 'false');
    list._l.click(clickOnHeader(list.cards[1]));
    assert.strictEqual(list.cards[1].info.attrs['aria-expanded'], 'true');
    mobile = false;
    T._syncPlayerCardsA11y(list);
    assert.deepStrictEqual(list.cards[0].info.attrs, {});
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

test('sin jugadoras o con filtro vacío no falla', () => {
    const T = makeTracker(0);
    assert.doesNotThrow(() => T.renderPlayers());
    assert.doesNotThrow(() => T._playerFilterSelectAll());
});

// ---- CSS: el plegado solo vive dentro de @media (max-width: 768px)
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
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
test('el CSS del plegado está solo dentro de @media (max-width: 768px)', () => {
    const start = css.indexOf('.player-card-chevron { display: none; }');
    assert.ok(start > 0, 'falta el chevron oculto por defecto');
    const block = mediaBlock(css.slice(start), '@media (max-width: 768px)');
    assert.ok(block && block.includes('.player-card--collapsed .player-stats'), 'bloque móvil');
    const outside = css.replace(block, '');
    assert.ok(!/player-card--(collapsed|expanded)/.test(outside), 'reglas de plegado fuera del bloque móvil');
});
test('colapsada oculta meta, estadísticas y sparkline; expandida no oculta nada', () => {
    const block = mediaBlock(css.slice(css.indexOf('.player-card-chevron { display: none; }')), '@media (max-width: 768px)');
    const hide = block.match(/\.player-card--collapsed \.player-meta,[\s\S]*?\{[^}]*display:\s*none/);
    assert.ok(hide && /player-stats/.test(hide[0]) && /player-sparkline-row/.test(hide[0]));
    assert.ok(!/player-card--expanded[^{]*\{[^}]*display:\s*none/.test(block));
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
