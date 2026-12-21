// test/objectives-calendar.test.js
// "Próximos objetivos" vive bajo el calendario. Ejecutar:  node test/objectives-calendar.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const box = () => ({ innerHTML: '', scrolled: 0, scrollIntoView() { this.scrolled++; } });
const els = { calendarContainer: box(), objectivesContainer: box() };
const ctx = vm.createContext({
    Date, AppReady: { dom() {} }, Icon: { html: () => '' }, esc: s => String(s),
    toLocalISODate: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    window: { matchMedia: () => ({ matches: true }), addEventListener() {} },
    document: { getElementById: id => els[id] || null, createElement: () => ({}), head: { appendChild() {} } },
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('calendar.js'), ctx);
vm.runInContext(read('objectives.js'), ctx);
const t = vm.runInContext('new RPETracker()', ctx);
t.sessions = [];
t.getTeamSessions = x => x;
const match = (id, date) => ({ id, date, rival: id, venue: 'casa', localScore: '', visitorScore: '' });

// Sin partidos, solo próximos, y próximos + disputados
t.matches = [];
t.renderObjectives();
assert.ok(els.objectivesContainer.innerHTML.includes('No hay partidos'));
t.matches = [match('futuro', '2999-01-01')];
t.renderObjectives();
assert.ok(!els.objectivesContainer.innerHTML.includes('obj-past-group'));
t.matches.push(match('viejo1', '2000-01-01'), match('viejo2', '2000-02-01'));
t.renderObjectives();
let html = els.objectivesContainer.innerHTML;
assert.ok(html.includes('Disputados (2)'));
assert.ok(!/<details class="obj-past-group" open/.test(html), 'plegado por defecto');
assert.ok(html.indexOf('vs futuro') < html.indexOf('<details'), 'los próximos quedan fuera del plegado');
t._objPastOpen = true;
t.renderObjectives();
assert.ok(/<details class="obj-past-group" open/.test(els.objectivesContainer.innerHTML), 'recuerda que estaba abierto');

// Cambiar de mes no borra los objetivos
const before = els.objectivesContainer.innerHTML;
t.calendarYear = 2026; t.calendarMonth = 11;
t.nextMonth();
assert.ok(els.calendarContainer.innerHTML.includes('Enero 2027'));
assert.strictEqual(els.objectivesContainer.innerHTML, before);

// Acceso desde Inicio
const views = [];
t.switchView = v => views.push(v);
t.goToObjectives();
assert.deepStrictEqual(views, ['calendar']);
assert.strictEqual(els.objectivesContainer.scrolled, 1);

// Cableado
assert.ok(!/objectivesView|view: 'objectives'/.test(read('index.html') + read('app.js')));
assert.ok(!/switchView\('objectives'\)/.test(read('dashboard-renderer.js')));
assert.ok(/id="calendarContainer"[\s\S]*id="objectivesContainer"/.test(read('index.html')));
console.log('OK objectives-calendar');
