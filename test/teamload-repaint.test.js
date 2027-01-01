// Carga equipo se repinta cuando llegan sesiones o jugadoras, y solo si es la pantalla abierta.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const match = read('dashboard-renderer.js').match(/RPETracker\.prototype\._flushRender = (function[\s\S]*?\r?\n});/);
assert.ok(match, 'no se encuentra _flushRender');
const flush = vm.runInNewContext(`(${match[1]})`);

function run(currentView) {
    const calls = [];
    flush.call({
        currentView,
        renderTeamLoad: () => calls.push('mapa'),
        renderMicrociclo: () => calls.push('microciclo'),
    }, 'teamload');
    return calls;
}
assert.deepStrictEqual(run('teamload'), ['mapa', 'microciclo']);
assert.deepStrictEqual(run('dashboard'), []);

const requests = read('app.js').match(/_scheduleRender\('teamload'\)/g) || [];
assert.strictEqual(requests.length, 2, 'los listeners de sesiones y jugadoras deben pedir el repintado');

console.log('✅ teamload-repaint: OK');
