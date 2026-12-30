// Carga → Análisis → RPE Plan vs Real: las 5 últimas sesiones con plan, plegables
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
    var Icon = { html: () => '' };
`, ctx);
vm.runInContext(read('app-sessions.js'), ctx);
vm.runInContext(read('app-analytics.js'), ctx);

function tracker(days) {
    ctx.__days = days;
    return vm.runInContext(`(() => {
        const t = new RPETracker();
        t.players = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bea' }];
        t.sessions = [];
        for (let d = 0; d < __days; d++) {
            const date = new Date(); date.setDate(date.getDate() - d); date.setHours(18, 0, 0, 0);
            t.players.forEach((p, i) => t.sessions.push({ id: p.id + d, playerId: p.id, date: date.toISOString(),
                rpe: i ? 9 : 6, timeOfDay: 'afternoon', type: 'training' }));
        }
        const slot = { enabled: true, type: 'training', intensity: 'medium' };
        t.getWeekPlanDays = () => Object.fromEntries(['dom','lun','mar','mie','jue','vie','sab'].map(k => [k, { afternoon: slot }]));
        t.getTeamSessions = list => list;
        t.playerLabel = p => p.name;
        return t;
    })()`, ctx);
}

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('  ✅ ' + name); }
    catch (e) { failed++; console.log('  ❌ ' + name + '\n     ' + e.message); }
}
const count = (html, re) => (html.match(re) || []).length;

test('solo salen 5 sesiones y solo la primera abierta', () => {
    const html = tracker(9)._renderRpePlanVsReal();
    assert.strictEqual(count(html, /<details /g), 5);
    assert.strictEqual(count(html, / open>/g), 1);
});
test('la cabecera lleva el plan y los desajustes; la tabla, 3 columnas', () => {
    const html = tracker(1)._renderRpePlanVsReal();
    ['Tarde · Plan 6 (Media)', '>1</span>', 'desajuste</span>', 'HOY'].forEach(x => assert.ok(html.includes(x), x));
    assert.strictEqual(count(html, /<th>/g), 3);
});
test('con una jugadora elegida y sin desajustes muestra ✓', () => {
    const t = tracker(2);
    t._pvr_playerFilter = 'a';
    const html = t._renderRpePlanVsReal();
    assert.ok(html.includes('en plan') && !html.includes('<span>Bea</span>'));
});
test('lo abierto se recuerda y no se mezcla con el Historial', () => {
    const t = tracker(3);
    const key = /data-key="([^"]+)"/.exec(t._renderRpePlanVsReal())[1];
    assert.ok(key.startsWith('pvr:'));
    t._rememberSessionToggle({ dataset: { key }, open: true });
    assert.strictEqual(count(t._renderRpePlanVsReal(), / open>/g), 0);
});
test('sin sesiones muestra el aviso y ningún desplegable', () => {
    const html = tracker(0)._renderRpePlanVsReal();
    assert.ok(html.includes('No hay sesiones recientes') && !html.includes('<details'));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
