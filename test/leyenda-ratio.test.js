// test/leyenda-ratio.test.js
// Leyenda del ratio A:C en Inicio: botón de información que se abre y se cierra.
// Ejecutar con:  node test/leyenda-ratio.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const listeners = {};
const ctx = vm.createContext({
    console,
    window: {},
    document: {
        getElementById: () => ({}),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        removeEventListener: type => { delete listeners[type]; },
    },
});
vm.runInContext('function RPETracker() {}', ctx);
vm.runInContext(read('dashboard-renderer.js'), ctx);
const app = vm.runInContext('new RPETracker()', ctx);

const attrs = { 'aria-expanded': 'false' };
const button = {
    getAttribute: k => attrs[k],
    setAttribute: (k, v) => { attrs[k] = v; },
    contains: target => target === button,
};
const isOpen = () => attrs['aria-expanded'] === 'true';

app.toggleDashLegend(button);
assert.ok(isOpen(), 'se abre');
listeners.click({ type: 'click', target: button });
assert.ok(isOpen(), 'el propio botón no lo cierra el escuchador global');
app.toggleDashLegend(button);
assert.ok(!isOpen(), 'segundo toque cierra');

app.toggleDashLegend(button);
listeners.click({ type: 'click', target: {} });
assert.ok(!isOpen(), 'tocar fuera cierra');
assert.ok(!listeners.click && !listeners.keydown, 'no quedan escuchadores');

app.toggleDashLegend(button);
listeners.keydown({ type: 'keydown', key: 'a' });
assert.ok(isOpen());
listeners.keydown({ type: 'keydown', key: 'Escape' });
assert.ok(!isOpen(), 'Escape cierra');

assert.ok(read('index.html').includes('id="ti-info-circle"'), 'icono en el sprite');
console.log('✓ leyenda-ratio: OK');
