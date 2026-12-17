// test/inventario-ui.test.js
// Función pura de scripts/inventario-ui.js: cuenta clases antiguas, .btn-ui y emojis en líneas de botón.
// Ejecutar con:  node test/inventario-ui.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const { analizar } = require(path.join(__dirname, '..', 'scripts', 'inventario-ui.js'));

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}

console.log('\nInventario de UI');

const MUESTRA = {
    'a.js': [
        '<button class="btn-primary">💾 Guardar</button>',
        '<button class="btn-secondary btn-danger-sm">🗑️ Borrar</button>',
        '<button class="btn-ui btn-ui--icon"><svg class="ti"><use href="#ti-trash"/></svg></button>',
        '<button type="button">✕</button>',
        '<p>🗑 texto suelto, no es un botón</p>',
        '<button class="btn-secondary">Cancelar</button>'
    ].join('\n'),
    'b.js': '<button class="btn-ui"><span>Añadir</span></button>',
    'c.js': 'const x = 1; // nada que migrar'
};

test('cuenta las clases antiguas (btn-danger-sm cuenta como danger) y .btn-ui sin contar --icon', () => {
    const f = analizar(MUESTRA).porArchivo.find(x => x.archivo === 'a.js');
    assert.deepStrictEqual([f.primary, f.secondary, f.danger, f.btnUi], [1, 2, 1, 1]);
});
test('solo cuenta emojis en líneas de botón (no en texto suelto)', () => {
    const r = analizar(MUESTRA);
    assert.strictEqual(r.porArchivo.find(x => x.archivo === 'a.js').lineasEmoji, 3);
    assert.strictEqual(r.totales.lineasEmoji, 3);
});
test('une 🗑 y 🗑️ y da la tabla de emojis únicos ordenada por usos', () => {
    const r = analizar(MUESTRA);
    assert.deepStrictEqual(r.emojis.map(e => e.emoji).sort(), ['✕', '🗑', '💾'].sort());
    assert.ok(r.emojis.every(e => e.usos === 1 && e.archivos['a.js'] === 1));
});
test('omite archivos sin nada y ordena por lo pendiente', () => {
    const r = analizar(MUESTRA);
    assert.deepStrictEqual(r.porArchivo.map(f => f.archivo), ['a.js', 'b.js']);
    assert.strictEqual(r.totales.archivosPendientes, 1, 'b.js ya está migrado');
});
test('entradas vacías o no textuales no rompen', () => {
    const r = analizar({ 'x.js': '', 'y.js': null });
    assert.deepStrictEqual(r.porArchivo, []);
    assert.deepStrictEqual(r.emojis, []);
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
