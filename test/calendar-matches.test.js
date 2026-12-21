// test/calendar-matches.test.js
// Partidos programados en el calendario (rejilla, agenda y detalle del día).
// Ejecutar con:  node test/calendar-matches.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const box = { innerHTML: '' };
let mobile = false, modal = null, alerts = 0;
const ctx = vm.createContext({
    Date, AppReady: { dom() {} }, Icon: { html: () => '' },
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    toLocalISODate: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    AppAlert: { show() { alerts++; } },
    trapFocus: () => () => {},
    window: { matchMedia: () => ({ matches: mobile }), addEventListener() {} },
    document: {
        getElementById: id => id === 'calendarContainer' ? box : null,
        createElement: () => ({ setAttribute() {}, addEventListener() {} }),
        body: { appendChild(el) { modal = el; } },
    },
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('calendar.js'), ctx);
const t = vm.runInContext('new RPETracker()', ctx);
t.players = [{ id: 'p1', name: 'Ana' }];
t.getTeamSessions = x => x;
t.isTeamSession = () => true;
t.calculateAcuteChronicRatio = () => ({ ratio: '1.1' });
t.getRatioColor = () => '#4caf50';
t.getRPEColor = () => '#000';
t.sessions = [{ id: 's1', playerId: 'p1', date: '2026-12-12T12:00:00', type: 'match', rpe: 8 }];
t.matches = [
    { id: 'a', date: '2026-12-12', rival: 'Celta', venue: 'casa', competition: 'Liga', time: '18:00',
      localTeam: 'Ensino', visitorTeam: 'Celta', localScore: 0, visitorScore: 61 },
    { id: 'b', date: '2026-12-27', rival: '<img src=x>', venue: 'Pazo', competition: 'friendly', localScore: '', visitorScore: '' },
    { id: 'c', date: '2026-12-27', rival: 'Arxil', venue: '', localScore: '', visitorScore: '' },
];

// Trozo de HTML de un día concreto
const cell = day => box.innerHTML.split(/<div class="(?=calendar-day[ "]|cal-agenda-row)/)
    .find(c => c.includes(`showDaySessions(2026,11,${day})`));

[false, true].forEach(isMobile => {
    mobile = isMobile;
    const view = isMobile ? 'agenda' : 'rejilla';
    t.renderCalendar(2026, 11);

    // Partido ya jugado con sesión: rival sin repetir icono, sin borde discontinuo
    assert.ok(cell(12).includes('>vs Celta<'), view);
    assert.strictEqual((cell(12).match(/🏟️/g) || []).length, 1, view);
    assert.ok(!cell(12).includes('match-only'), view);

    // Solo programados (dos el mismo día): icono, borde, sin ratio ni RPE, HTML escapado
    assert.ok(cell(27).includes('🏟️ vs Arxil'), view);
    assert.ok(cell(27).includes('&lt;img') && !cell(27).includes('<img'), view);
    assert.ok(cell(27).includes('match-only'), view);
    assert.ok(!/ratio-badge|RPE|has-sessions|cal-agenda-empty/.test(cell(27)), view);

    // Día sin nada
    assert.ok(!cell(5).includes('cal-match'), view);
});

// Detalle del día
t.showDaySessions(2026, 11, 27);
assert.ok(modal.innerHTML.includes('Partido del 27/12/2026'));
assert.ok(modal.innerHTML.includes('Amistoso') && modal.innerHTML.includes('Arxil'));
assert.ok(!modal.innerHTML.includes('<img'));
t.showDaySessions(2026, 11, 12);
assert.ok(modal.innerHTML.includes('Sesiones del 12/12/2026'));
assert.ok(modal.innerHTML.includes('Ensino 0 – 61 Celta'), 'un marcador de 0 puntos también cuenta');
assert.ok(modal.innerHTML.includes('Ana'));
assert.strictEqual(alerts, 0);
t.showDaySessions(2026, 11, 5);
assert.strictEqual(alerts, 1);

// Guardar y borrar repintan también el calendario
const obj = read('objectives.js');
assert.strictEqual((obj.match(/this\._refreshMatchViews\(\);/g) || []).length, 2);
assert.ok(read('app.js').includes('this._refreshMatchViews();'));
console.log('OK calendar-matches');
