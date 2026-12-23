// Los datos de lesiones/disponibilidad llegados de otro dispositivo repintan el hub visible.
//   node test/lesiones-refresco.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

function run(view) {
    const calls = { hub: 0, dashboard: 0 };
    const listeners = {};
    const ctx = vm.createContext({
        console,
        localStorage: { getItem: () => null, setItem: () => {} },
        firebaseSync: {
            onInjuriesChange: cb => { listeners.injuries = cb; },
            onAvailabilityChange: cb => { listeners.availability = cb; },
        },
    });
    ctx.window = ctx;
    vm.runInContext('class RPETracker {}', ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'injury-management.js'), 'utf8'), ctx);
    const t = vm.runInContext('new RPETracker()', ctx);
    t.currentView = view;
    t.renderInjuryHub = () => { calls.hub++; };
    t._scheduleRender = () => { calls.dashboard++; };
    t.initializeInjuryManagement();
    listeners.injuries([]);
    listeners.availability({});
    return calls;
}

assert.deepStrictEqual(run('injury'), { hub: 2, dashboard: 2 });
assert.deepStrictEqual(run('calendar'), { hub: 0, dashboard: 2 });
console.log('✅ lesiones-refresco: 2 casos OK');
