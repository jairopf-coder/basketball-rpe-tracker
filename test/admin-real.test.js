// test/admin-real.test.js
// ============================================================
// El script de avisos (scripts/send-reminders.js) usa firebase-admin. Los demás tests lo sustituyen por un
// «admin» falso, y por eso no detectaron que firebase-admin 14 ya no tiene la forma antigua de usarse
// (admin.credential, admin.database(), admin.app()). Este test usa la librería REAL, con una cuenta de servicio
// inventada y SIN conectarse a internet: comprueba que el adaptador (loadRealAdmin) llama bien a cada pieza.
//
// Necesita firebase-admin (npm ci --prefix scripts). Si no está instalado, el test se OMITE con un aviso
// (la CI de tests no lo instala: solo se ejecuta en tu ordenador).
//
// Ejecutar con:  node test/admin-real.test.js
// ============================================================

'use strict';
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');

const SCRIPTS = path.join(__dirname, '..', 'scripts');
const S = require(path.join(SCRIPTS, 'send-reminders.js'));

// firebase-admin vive en scripts/node_modules (send-reminders.js lo busca desde su propia carpeta)
let adminAvailable = true;
try { require.resolve('firebase-admin/app', { paths: [SCRIPTS] }); } catch (_) { adminAvailable = false; }

if (!adminAvailable) {
    console.log('\n  ⏭️  OMITIDO: falta firebase-admin (solo lo usa el envío de avisos).');
    console.log('     Para ejecutar este test: npm ci --prefix scripts\n');
    console.log('0 OK, 0 fallos (omitido)');
    process.exit(0);
}

let passed = 0, failed = 0;
async function test(name, fn) {
    try { await fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${String(err.message).split('\n')[0]}`); failed++; }
}

// Cuenta de servicio inventada, con una clave RSA válida generada al momento (no es de ningún proyecto real)
const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const FAKE_ACCOUNT = {
    type: 'service_account', project_id: 'demo-test', private_key: privateKey,
    client_email: 'demo@demo-test.iam.gserviceaccount.com',
};

(async () => {
    console.log('\nfirebase-admin real (sin red)');
    const admin = S.loadRealAdmin();

    await test('el adaptador expone lo que usa el script: credential.cert, initializeApp, database, app', () => {
        assert.strictEqual(typeof admin.credential.cert, 'function');
        assert.strictEqual(typeof admin.initializeApp, 'function');
        assert.strictEqual(typeof admin.database, 'function');
        assert.strictEqual(typeof admin.app, 'function');
    });

    await test('credential.cert acepta la cuenta de servicio, initializeApp arranca y database().ref() ofrece lo que usa makeAdminDb', () => {
        admin.initializeApp({ credential: admin.credential.cert(FAKE_ACCOUNT), databaseURL: 'https://demo-test-default-rtdb.firebaseio.com' });
        const ref = admin.database().ref('sessions');
        ['once', 'remove', 'orderByChild'].forEach(m => assert.strictEqual(typeof ref[m], 'function', 'ref().' + m));
        const q = ref.orderByChild('date').startAt('2026-12-07');
        assert.strictEqual(typeof q.endAt, 'function');
        assert.strictEqual(typeof q.endAt('2026-12-07\uf8ff').once, 'function');
    });

    await test('app().delete() cierra la conexión sin fallar (así termina el proceso en la CI)', async () => {
        await admin.app().delete();
    });

    console.log(`\n${passed} OK, ${failed} fallos`);
    process.exit(failed ? 1 : 0);
})();
