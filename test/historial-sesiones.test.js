// Carga → Historial: sesiones plegables, sin barra de filtros
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const ctx = vm.createContext({ console, window: {}, document: { getElementById: () => null } });
vm.runInContext(`
    function RPETracker() {}
    function toLocalISODate(d) { return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
    function esc(v) { return String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }
    var PlayerTokens = { avatar: () => '' };
`, ctx);
vm.runInContext(read('app-sessions.js'), ctx);

const daysAgo = (n, hour = 18) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
function tracker(sessions) {
    ctx.__data = JSON.stringify(sessions);
    return vm.runInContext(`(() => {
        const t = new RPETracker();
        t.sessions = JSON.parse(__data);
        t.players = [{ id: 'a', name: 'Ana' }, { id: 'b', name: '<Bea>' }];
        t.getTeamSessions = list => list.filter(s => !s.out);
        t.getRPEColor = () => '#000';
        return t;
    })()`, ctx);
}
const s = (id, playerId, date, extra = {}) => ({ id, playerId, date, rpe: 6, timeOfDay: 'afternoon', type: 'training', ...extra });

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('  ✅ ' + name); }
    catch (e) { failed++; console.log('  ❌ ' + name + '\n     ' + e.message); }
}

test('agrupa por fecha, turno y tipo; la más reciente primero y la tarde antes que la mañana', () => {
    const t = tracker([s('1', 'a', daysAgo(2)), s('2', 'b', daysAgo(2)),
        s('3', 'a', daysAgo(0, 10), { timeOfDay: 'morning' }), s('4', 'a', daysAgo(0, 9))]);
    const g = t._groupSessions(t.sessions);
    assert.strictEqual(g.map(x => x.items.map(i => i.id).join('+')).join(' '), '4 3 1+2');
});
test('sin sesiones no hay grupos', () => assert.strictEqual(tracker([])._groupSessions([]).length, 0));
test('la media excluye a quien está fuera del grupo; si solo está ella, muestra la suya', () => {
    const t = tracker([s('1', 'a', daysAgo(0), { rpe: 8 }), s('2', 'b', daysAgo(0), { rpe: 2, out: true })]);
    assert.strictEqual(t._sessionAvgRpe(t.sessions), 8);
    assert.strictEqual(t._sessionAvgRpe([t.sessions[1]]), 2);
});
test('la cabecera dice fecha, turno, tipo y jugadoras; escapa nombres y marca HOY', () => {
    const t = tracker([s('1', 'a', daysAgo(0)), s('2', 'b', daysAgo(0), { rpe: 7 })]);
    const html = t._sessionGroupHTML(t._groupSessions(t.sessions)[0], true);
    ['HOY', 'Tarde · 2 jugadoras', 'aria-label="Entrenamiento"', '6.5', 'RPE medio', ' open>', '&#60;Bea&#62;'].forEach(x => assert.ok(html.includes(x), x));
    assert.ok(!html.includes('<Bea>'));
});
test('lo que se abre o cierra se recuerda al repintar', () => {
    const t = tracker([]);
    t._rememberSessionToggle({ dataset: { key: 'k' }, open: false });
    assert.strictEqual(t._sessionOpen.get('k'), true);
    t._rememberSessionToggle({ dataset: { key: 'k' }, open: true });
    assert.strictEqual(t._sessionOpen.get('k'), false);
});
test('sin chips de fecha solo salen los últimos 7 días; con chips de jugadora, solo las suyas', () => {
    const t = tracker([s('1', 'a', daysAgo(1)), s('2', 'b', daysAgo(1)), s('3', 'a', daysAgo(30))]);
    assert.strictEqual(t.getFilteredAndSortedSessions().length, 2);
    t._sessionsPlayerFilter = vm.runInContext("new Set(['a'])", ctx);
    assert.strictEqual(t.getFilteredAndSortedSessions().map(x => x.id).join(), '1');
});
test('la barra de filtros ya no existe', () => {
    const html = read('index.html');
    ['searchSessions', 'sortSessions', 'advancedFiltersPanel', 'typeFilter', 'playerFilter', 'clearFilters']
        .forEach(id => assert.ok(!html.includes(id), id));
    assert.ok(!/advanced-filters|btn-filters-toggle|\.session-card\s*[{:]/.test(read('styles.css').replace(/\.str-session-card/g, '')));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
