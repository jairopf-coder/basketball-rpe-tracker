// Wellness atrasado: no cuenta hasta que el staff lo acepta (wellness.js real).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({ console, window: {}, document: { getElementById: () => null, createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} } });
vm.runInContext(`
    function RPETracker() {}
    const Icon = { html: () => '' };
    ${read('store.js').match(/function toLocalISODate[\s\S]*?\r?\n}/)[0]}
    const esc = s => String(s).replace(/</g, '&lt;');
    const formatWeekdayDM = d => d;
    ${read('wellness.js')}
    this.T = RPETracker; this.isLate = isLateWellness;
`, ctx);

const entry = extra => Object.assign({ uid: 'u1', date: '2027-01-08', sleep: 4, fatigue: 3, mood: 5, pain: 2, ts: '2027-01-10T10:00:00.000Z' }, extra);

assert.strictEqual(ctx.isLate(entry()), true, 'enviado dos días después');
assert.strictEqual(ctx.isLate(entry({ date: '2027-01-10' })), false, 'enviado en su día');
assert.strictEqual(ctx.isLate(entry({ date: '2026-12-28', ts: '2026-12-30T10:00:00.000Z' })), false, 'anterior a la función: ya contaba');
assert.strictEqual(ctx.isLate(entry({ ts: null })), false, 'sin hora de envío');

const t = new ctx.T();
t.players = [{ id: 'p1', name: 'Ana <b>', authUid: 'u1' }];
t.wellnessData = [];
const merged = e => t._mergeWellnessPlayer([], [e]).length;
assert.strictEqual(merged(entry()), 0, 'pendiente no cuenta');
assert.strictEqual(merged(entry({ review: 'no' })), 0, 'descartado no cuenta');
assert.strictEqual(merged(entry({ review: 'ok' })), 1, 'aceptado cuenta');

t._wellnessPlayerCache = [entry({ reason: '<img>' }), entry({ date: '2027-01-07', review: 'ok' }), entry({ uid: 'sinVincular' })];
assert.strictEqual(t._pendingLateWellness().length, 1, 'solo lo pendiente y vinculado');
const html = t._renderLateWellnessInbox();
assert.ok(html.includes('Aceptar') && html.includes('Descartar') && html.includes('Muscular 2'));
assert.ok(!html.includes('<img>') && !html.includes('Ana <b>'), 'texto de la jugadora escapado');
t._wellnessPlayerCache = [];
assert.strictEqual(t._renderLateWellnessInbox(), '', 'sin pendientes no hay tarjeta');

console.log('✅ late-wellness: OK');
