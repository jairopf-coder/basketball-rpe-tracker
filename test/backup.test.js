// Copia, restauración y borrado (backup.js, código real). Uso: node test/backup.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'backup.js'), 'utf8');

function setup(tree, { online = true, failRead } = {}) {
    const log = { updates: [], files: [], alerts: [] };
    const db = {
        ref: p => ({
            once: async () => {
                if (p === failRead) throw new Error('permission_denied');
                if (p === '.info/connected') return { val: () => online };
                const v = p.split('/').reduce((o, k) => (o || {})[k], tree);
                return { val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))) };
            },
            update: async u => { log.updates.push(JSON.parse(JSON.stringify(u))); },
        }),
    };
    const ctx = vm.createContext({
        console: { error() {}, warn() {} }, setTimeout, clearTimeout,
        window: { firebaseDB: db }, location: { reload() {} },
        localStorage: { removeItem() {} }, Store: { KEYS: {} },
        AppAlert: { show: m => log.alerts.push(m) },
        toLocalISODate: () => '2026-12-26',
    });
    vm.runInContext('function RPETracker() {}\n' + src + '\nthis.T = RPETracker;', ctx);
    const app = new ctx.T();
    app.showToast = () => {};
    app._downloadJSON = data => log.files.push(JSON.parse(JSON.stringify(data)));
    app.run = code => { ctx.app = app; return vm.runInContext(code, ctx); };
    return { app, log };
}

const TREE = {
    players: { p1: { id: 'p1', name: 'Ana' } },
    sessions: { s1: { id: 's1', date: '2024-01-10', rpe: 5, duration: 60 } },
    gymSessions: { g1: { id: 'g1' } },
    matches: { m1: { id: 'm1' } },
    anamnesis: { p1: { note: 'x' } },
    wellnessPlayer: { u1: { '2026-12-01': { date: '2026-12-01' } } },
    users: { u1: { role: 'player' } },
};

(async () => {
    // Todos los métodos a los que llama el menú ⚙️ existen
    const menu = src.slice(src.indexOf('showGearMenu = function'), src.indexOf('// ─── Backup ───'));
    const all = fs.readdirSync(root).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    [...menu.matchAll(/rpeTracker\?\.(\w+)\(/g)].forEach(([, m]) =>
        assert.ok(new RegExp(`prototype\\.${m} *=|^\\s*(async )?${m}\\([^)]*\\) *\\{`, 'm').test(all), 'no existe ' + m));

    // Copia completa, sin cuentas
    let t = setup(TREE);
    await t.app.downloadBackup();
    const file = t.log.files[0];
    assert.strictEqual(file.nodes.matches.m1.id, 'm1');
    assert.strictEqual(file.nodes.anamnesis.p1.note, 'x');
    assert.strictEqual(file.sessions[0].date, '2024-01-10');
    assert.ok(!('users' in file.nodes));

    // Restaurar: una sola escritura, incluye gimnasio, no toca cuentas
    file.nodes.users = { u9: { role: 'staff' } };
    await t.app._applyRestore(file);
    const u = t.log.updates[0];
    assert.ok(u.gymSessions.g1 && u['anamnesis/p1'] && u['wellnessPlayer/u1/2026-12-01']);
    assert.ok(!Object.keys(u).some(k => k.startsWith('users')));

    // Copia antigua: guarda gimnasio y plan; lo que no trae no se toca
    t = setup(TREE);
    await t.app._applyRestore({ players: [{ id: 'p1' }], sessions: [], gymSessions: [{ id: 'g1' }], weekPlan: { a: 1 } });
    assert.deepStrictEqual(Object.keys(t.log.updates[0]).sort(), ['gymSessions', 'players', 'sessions', 'weekPlan']);

    // Sin conexión o con una lectura denegada: ni archivo ni cambios
    for (const opts of [{ online: false }, { failRead: 'matches' }]) {
        t = setup(TREE, opts);
        await t.app.downloadBackup();
        assert.strictEqual(t.log.files.length, 0);
        assert.strictEqual(t.log.alerts.length, 1);
        assert.strictEqual(t.log.updates.length, 0);
    }
    // Reset total: borra todos los nodos y nunca las cuentas
    t = setup(TREE);
    const dom = { fullResetInput: { value: 'BORRAR TODO' }, clearChallengeInput: { value: '7' } };
    t.app.run('var document = { getElementById: id => (' + JSON.stringify(dom) + ')[id] || null };');
    await t.app._confirmFullReset();
    const borrado = t.log.updates[0];
    ['players', 'gpsData', 'availability', 'templates', 'testSettings', 'anamnesis/p1', 'wellnessPlayer/u1']
        .forEach(k => assert.strictEqual(borrado[k], null, k));
    assert.ok(!Object.keys(borrado).some(k => k.startsWith('users')));

    // Borrar temporada: sesiones, wellness, lesiones y envíos; las jugadoras se quedan
    t = setup(TREE);
    t.app.run('var document = { getElementById: id => (' + JSON.stringify(dom) + ')[id] || null }; Store.getActiveSeason = () => "2026-27";');
    await t.app._confirmSeasonClear(7);
    assert.deepStrictEqual(Object.keys(t.log.updates[0]).sort(), ['injuries', 'sessions', 'wellness', 'wellnessPlayer/u1']);
    console.log('✓ backup.test.js');
})().catch(e => { console.error(e); process.exit(1); });

// Menú ⚙️: el fisio no ve «Cuentas» ni «Reset total»; el staff sí
for (const [isStaff, expected] of [[false, false], [true, true]]) {
    let overlay;
    const ctx = vm.createContext({
        window: {}, Icon: { html: () => '' }, AppAuth: { isStaff: () => isStaff }, requestAnimationFrame() {},
        document: { getElementById: () => null, createElement: () => (overlay = { style: {} }), addEventListener() {}, body: { appendChild() {} } },
    });
    vm.runInContext('function RPETracker() {}\n' + src + '\nnew RPETracker().showGearMenu();', ctx);
    assert.strictEqual(overlay.innerHTML.includes('showUserManagement'), expected);
    assert.strictEqual(overlay.innerHTML.includes('showFullResetModal'), expected);
}
console.log('✓ menú ⚙️ por rol');
