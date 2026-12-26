// El fisio puede guardar, pero un borrado no sale del móvil (firebase-sync.js). Uso: node test/fisio-no-borra.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'firebase-sync.js'), 'utf8');
const fn = src.match(/FirebaseSync\.prototype\._saveByDiff = async function[\s\S]*?\n\};/)[0];

async function save(patch, fisio) {
    const sent = [];
    const ctx = vm.createContext({
        setTimeout() {}, location: {}, window: { AppAuth: { isFisio: () => fisio } },
        SyncDiff: { plan: () => ({ ok: true, count: 1, patch, next: {} }) },
    });
    vm.runInContext('function FirebaseSync() {}\n' + fn + '\nthis.F = FirebaseSync;', ctx);
    const s = new ctx.F();
    s.db = { ref: () => ({ update: async p => sent.push(p) }) };
    s._diffState = () => ({ loaded: true, saving: 0 });
    s._storeMirror = () => {};
    return { ok: await s._saveByDiff('sessions', [], 'sesiones'), sent };
}

(async () => {
    assert.strictEqual((await save({ s1: { id: 's1' } }, true)).sent.length, 1);
    const borrado = await save({ s1: null }, true);
    assert.strictEqual(borrado.ok, false);
    assert.strictEqual(borrado.sent.length, 0);
    assert.strictEqual((await save({ s1: null }, false)).sent.length, 1);
    console.log('✓ fisio-no-borra.test.js');
})().catch(e => { console.error(e); process.exit(1); });
