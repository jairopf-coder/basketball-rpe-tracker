// Pestaña Evolución: selección única (equipo o jugadora) y periodo del ratio A:C.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const el = { innerHTML: '', querySelectorAll: () => [] };
const ctx = vm.createContext({
    document: { getElementById: id => (id === 'evolutionCharts' ? el : null), querySelector: () => null },
    requestAnimationFrame: fn => fn(),
    PlayerTokens: { avatar: () => '' },
    Store: { getString: () => null },
    esc: s => String(s),
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('app-analytics.js'), ctx);

const T = vm.runInContext('new RPETracker()', ctx);
const carla = { id: 'a', name: 'Carla' }, marta = { id: 'b', name: 'Marta' };
T.players = [carla, marta];
T.sessions = [{ playerId: 'a' }];
T.playersForHistory = () => T.players;
T.playerChipLabel = p => p.name;
T.calculateAcuteChronicRatio = id => ({ ratio: id === 'a' ? '1.10' : 'N/A' });
T.getPlayerThresholds = () => ({ low: 0.8, opt: 1.3, high: 1.5 });
T._renderFosterBlock = () => '';
let drawn = [];
T._drawACCurveChart = () => drawn.push('equipo');
T.renderPlayerEvolutionChart = (id, days) => drawn.push(`ac:${id}:${days}`);
T.renderPlayerSeasonChart = id => drawn.push(`temporada:${id}`);

let ok = 0;
function test(name, fn) { drawn = []; fn(); ok++; console.log('  ✓ ' + name); }
const pressed = () => [...el.innerHTML.matchAll(/data-pid="([^"]*)" aria-pressed="true"/g)].map(m => m[1]);

test('por defecto: equipo, 28 días y solo la curva de plantilla', () => {
    T.renderEvolutionCharts();
    assert.deepStrictEqual(pressed(), ['']);
    assert.ok(el.innerHTML.includes('id="evo-team-chart"'));
    assert.deepStrictEqual(drawn, ['equipo']);
});
test('elegir jugadora: un solo chip marcado y sus dos gráficas', () => {
    T.setEvoPlayer('a');
    assert.deepStrictEqual(pressed(), ['a']);
    assert.ok(!el.innerHTML.includes('evo-team-chart'));
    assert.deepStrictEqual(drawn, ['ac:a:28', 'temporada:a']);
});
test('cambiar el periodo conserva la jugadora', () => {
    T.setEvoPeriod(90);
    assert.deepStrictEqual(drawn, ['ac:a:90', 'temporada:a']);
});
test('jugadora sin sesiones: mensaje en vez de gráficas vacías', () => {
    T.setEvoPlayer('b');
    assert.ok(el.innerHTML.includes('Sin sesiones registradas'));
    assert.ok(!el.innerHTML.includes('<canvas'));
});
test('volver a Equipo, y una jugadora que ya no existe cae en Equipo', () => {
    T.setEvoPlayer('');
    assert.deepStrictEqual(pressed(), ['']);
    T._evoPlayerId = 'borrada';
    T.renderEvolutionCharts();
    assert.deepStrictEqual(pressed(), ['']);
});
console.log(`${ok} pruebas correctas`);
