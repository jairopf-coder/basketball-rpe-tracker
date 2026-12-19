// test/botones-informes.test.js
// Fase 9d: informes (pdf-reports.js, custom-report.js) y objetivos (objectives.js) migrados a .btn-ui.
// Ejecutar con:  node test/botones-informes.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pdf = read('pdf-reports.js'), custom = read('custom-report.js'), obj = read('objectives.js'), html = read('index.html');
const symbols = new Set([...html.matchAll(/<symbol id="ti-([a-z0-9-]+)"/g)].map(m => m[1]));
const EMOJI = /\p{Extended_Pictographic}/u;
const OLD = /(?<![\w-])btn-(primary|secondary|danger)\b/;

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log(`  ✅ ${name}`); passed++; }
    catch (err) { console.log(`  ❌ ${name}\n     ${err.message}`); failed++; }
}
// Botón que contiene `marca`; se excluyen los de cierre (✕, fase 10) y los de las ventanas de informe imprimibles
const boton = (src, marca) => {
    const m = (src.match(/<button[^>]*>[\s\S]*?<\/button>/g) || [])
        .find(b => b.includes(marca) && !/modal-close|print-btn|close-btn/.test(b));
    assert.ok(m, 'no encuentro el botón ' + marca);
    return m;
};
const extract = (src, re) => { const m = re.exec(src); assert.ok(m, 'no encuentro ' + re); return m[0]; };

console.log('\npdf-reports.js');
test('sin .btn-primary / .btn-secondary / .btn-danger', () => assert.ok(!OLD.test(pdf)));
test('modal de tests: Cancelar contorneado, Excel contorneado y Generar informe naranja, con iconos y sin emoji', () => {
    const c = boton(pdf, "getElementById('testsReportModal').classList.remove('active')");
    assert.ok(/class="btn-ui"/.test(c) && !EMOJI.test(c));
    const x = boton(pdf, 'generateTestsExcel');
    assert.ok(/class="btn-ui"/.test(x) && x.includes("Icon.html('download')") && !EMOJI.test(x));
    const g = boton(pdf, 'generateTestsReport');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(g) && g.includes("Icon.html('file-text')") && !EMOJI.test(g));
});
test('atajos de rango y marcar todos/ninguno: btn-ui--sm sin estilos en línea', () => {
    ['_setTestsReportRange(30)', '_setTestsReportRange(90)', '_setTestsReportRange(null)', '_toggleAllTestsReportChecks(true)', '_toggleAllTestsReportChecks(false)']
        .forEach(m => { const b = boton(pdf, m); assert.ok(/class="btn-ui btn-ui--sm"/.test(b) && !/style=/.test(b), m); });
});
test('menú de informe por jugadora: 4 filas btn-ui con icono Tabler y sin emoji', () => {
    [['weekly', 'calendar-week'], ['monthly', 'calendar'], ['seasonal', 'chart-bar'], ['showCustomReportDialog', 'report-analytics']].forEach(([m, ico]) => {
        const b = boton(pdf, m === 'showCustomReportDialog' ? m : `'${m}'`);
        assert.ok(/class="btn-ui"/.test(b) && b.includes(`Icon.html('${ico}')`) && !EMOJI.test(b), m);
    });
});
test('las ventanas de informe imprimibles no se tocan (siguen con print-btn y close-btn)', () => {
    assert.ok((pdf.match(/class="print-btn/g) || []).length >= 5);
    assert.ok(pdf.includes('🖨️ Imprimir / Guardar PDF'));
});

console.log('\ncustom-report.js');
test('sin .btn-primary / .btn-secondary / .btn-danger', () => assert.ok(!OLD.test(custom)));
test('Cancelar contorneado y Generar PDF naranja con icono', () => {
    assert.ok(/class="btn-ui"/.test(boton(custom, "getElementById('customReportModal').classList.remove('active')")));
    const g = boton(custom, 'generateCustomReport');
    assert.ok(/class="btn-ui btn-ui--primary"/.test(g) && g.includes("Icon.html('file-text')") && !EMOJI.test(g));
});
test('chip(): btn-ui--sm con aria-pressed="false" y sin estilos en línea', () => {
    const c = extract(custom, /const chip = [\s\S]*?<\/button>`;/);
    assert.ok(c.includes('btn-ui btn-ui--sm crChip') && c.includes('aria-pressed="false"') && !/style=/.test(c));
});

// Atajos con DOM simulado: classList y atributos reales, y las funciones reales del archivo
function chips(keys) {
    const mk = key => {
        const cls = new Set(['btn-ui', 'btn-ui--sm', 'crChip']);
        return { dataset: { key }, attrs: { 'aria-pressed': 'false' }, cls,
            classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: c => cls.has(c) },
            setAttribute(k, v) { this.attrs[k] = v; }, parentElement: null };
    };
    const list = keys.map(mk);
    const parent = { querySelectorAll: () => list };
    list.forEach(c => { c.parentElement = parent; });
    return list;
}
function runtime(list) {
    const sb = { console, CR_PERIOD_KINDS: ['3w', '4w', 'month'],
        document: { querySelector: sel => list.find(c => sel.includes(`"${c.dataset.key}"`)) || null, querySelectorAll: () => list } };
    sb.window = sb;
    const ctx = vm.createContext(sb);
    vm.runInContext('function RPETracker() {} RPETracker.prototype._crRefreshInfo = function() {};', ctx);
    vm.runInContext(extract(custom, /function _crSetChipActive[\s\S]*?\n\}/), ctx);
    vm.runInContext(extract(custom, /RPETracker\.prototype\._crMarkChip = [\s\S]*?\n\};/), ctx);
    vm.runInContext(extract(custom, /RPETracker\.prototype\._crDatesEdited = [\s\S]*?\n\};/), ctx);
    return vm.runInContext('new RPETracker()', ctx);
}
test('_crMarkChip: solo el atajo elegido queda naranja y con aria-pressed="true"', () => {
    const list = chips(['3w', '4w', 'month']), t = runtime(list);
    t._crMarkChip('.crChip[data-key="4w"]');
    assert.deepStrictEqual(list.map(c => c.classList.contains('btn-ui--primary')), [false, true, false]);
    assert.deepStrictEqual(list.map(c => c.attrs['aria-pressed']), ['false', 'true', 'false']);
    t._crMarkChip('.crChip[data-key="month"]');
    assert.deepStrictEqual(list.map(c => c.classList.contains('btn-ui--primary')), [false, false, true]);
    assert.ok(list.every(c => c.classList.contains('btn-ui') && c.classList.contains('btn-ui--sm')), 'conserva btn-ui y btn-ui--sm');
});
test('_crMarkChip con un selector sin coincidencia no cambia nada ni lanza error', () => {
    const list = chips(['3w', '4w']), t = runtime(list);
    t._crMarkChip('.crChip[data-key="4w"]');
    t._crMarkChip('.crChip[data-key="zz"]');
    assert.deepStrictEqual(list.map(c => c.attrs['aria-pressed']), ['false', 'true']);
});
test('_crDatesEdited: al tocar las fechas se apagan los atajos de periodo', () => {
    const list = chips(['3w', '4w', 'month']), t = runtime(list);
    t._crMarkChip('.crChip[data-key="3w"]');
    t._crDatesEdited();
    assert.ok(list.every(c => !c.classList.contains('btn-ui--primary') && c.attrs['aria-pressed'] === 'false'));
});

console.log('\nobjectives.js');
test('sin .btn-primary / .btn-secondary / .btn-danger ni clases obj-btn en uso ni en el CSS interno', () => {
    assert.ok(!OLD.test(obj) && !/obj-btn(?!-)/.test(obj) && !/obj-btn-(primary|secondary)/.test(obj));
});
test('Añadir partido (naranja pequeño), Guardar (naranja) y Cancelar (contorneado)', () => {
    const a = boton(obj, '_objShowForm()');
    assert.ok(/class="btn-ui btn-ui--primary btn-ui--sm"/.test(a) && a.includes("Icon.html('plus')") && !EMOJI.test(a));
    assert.ok(/class="btn-ui btn-ui--primary"/.test(boton(obj, '_objSave(')));
    assert.ok(/class="btn-ui"/.test(boton(obj, '_objCloseForm()')));
});
test('editar, eliminar y Casa: icono Tabler, aria-label donde es solo icono, sin emoji', () => {
    const e = boton(obj, "_objShowForm('${m.id}')"), d = boton(obj, '_objDelete');
    assert.ok(e.includes("Icon.html('pencil')") && /aria-label="[^"]+"/.test(e) && !EMOJI.test(e));
    assert.ok(d.includes("Icon.html('trash')") && /aria-label="[^"]+"/.test(d) && !EMOJI.test(d));
    const h = boton(obj, 'obj-venue-home-btn');
    assert.ok(h.includes("Icon.html('home')") && h.includes('Casa') && !EMOJI.test(h));
});

console.log('\nSprite');
test('existen los símbolos usados', () => {
    ['calendar-week', 'calendar', 'chart-bar', 'report-analytics', 'file-text', 'download', 'plus', 'pencil', 'trash', 'home']
        .forEach(s => assert.ok(symbols.has(s), 'falta ti-' + s));
});

console.log(`\n${passed} OK, ${failed} fallos`);
process.exit(failed ? 1 : 0);
