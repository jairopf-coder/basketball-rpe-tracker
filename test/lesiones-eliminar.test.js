// test/lesiones-eliminar.test.js — eliminar una lesión (solo staff, con confirmación)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let staff = true, answer = true, asked = 0;
const ctx = vm.createContext({
    RPETracker: function () {}, AppReady: { dom() {} }, formatDMY: d => d,
    AppConfirm: { show: () => { asked++; return Promise.resolve(answer); } },
    window: { AppAuth: { isStaff: () => staff } }, document: { getElementById: () => null }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'injury-management.js'), 'utf8'), ctx);
let saved = 0;
const t = new ctx.RPETracker();
Object.assign(t, { players: [], getLocationName: l => l, saveInjuries: () => saved++, showToast() {} });
const reset = () => { t.injuries = [{ id: 'i1' }, { id: 'i2' }]; saved = asked = 0; };

(async () => {
    reset(); await t.deleteInjury('i1');
    assert.deepStrictEqual(Array.from(t.injuries, i => i.id), ['i2']);
    assert.strictEqual(saved, 1);

    reset(); answer = false; await t.deleteInjury('i1');
    assert.strictEqual(t.injuries.length, 2);
    assert.strictEqual(saved, 0, 'al cancelar no se guarda');

    reset(); answer = true; staff = false; await t.deleteInjury('i1');
    assert.strictEqual(t.injuries.length, 2);
    assert.strictEqual(asked, 0, 'el fisio no puede borrar');

    reset(); staff = true; await t.deleteInjury('no-existe');
    assert.strictEqual(asked, 0);
    console.log('✓ lesiones-eliminar: OK');
})().catch(e => { console.error(e); process.exit(1); });
