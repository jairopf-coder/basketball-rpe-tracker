#!/usr/bin/env node
// ======================================================================
// BasketballRPE-Web — scripts/inventario-ui.js
// Informe de la migración de botones e iconos (Tabler + .btn-ui):
//   1. Por archivo: usos de las clases antiguas (btn-primary, btn-secondary, btn-danger),
//      usos de .btn-ui y líneas de botón que aún llevan emoji o símbolo de texto.
//   2. Tabla de emojis/símbolos únicos en botones (para decidir el icono Tabler de cada uno).
//
//   3. Excepciones acordadas (EXCEPCIONES): líneas con emoji que se quedan a propósito; se cuentan aparte
//      y no suman a lo pendiente.
//
//   Uso:  node scripts/inventario-ui.js
//
// Solo lee archivos: no modifica nada. La función pura `analizar` está probada en test/inventario-ui.test.js.
// Criterios (los mismos que el inventario inicial de la fase 3):
//   · Clase antigua: cuenta cada aparición del texto «btn-primary», «btn-secondary» o «btn-danger»
//     (btn-danger-sm cuenta como btn-danger).
//   · Línea de botón con emoji: línea que contiene «<button» o una clase btn-* / dqa-btn
//     y algún emoji o símbolo de texto (✕ ✓ ← → ＋ ⇕ ⋯ ⋮ ▶ ▼ ▲ ✏…). Un botón repartido en varias líneas
//     solo se detecta en la línea donde están la etiqueta y el emoji a la vez.
// ======================================================================

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// Emoji (con variación y uniones ZWJ) o símbolo de texto habitual en botones
const SIMBOLOS_TEXTO = '✕✓✔✖←→↑↓＋⇕⋯⋮▶▼▲✏';
const RE_EMOJI = new RegExp(
    '\\p{Extended_Pictographic}\\uFE0F?(?:\\u200D\\p{Extended_Pictographic}\\uFE0F?)*|[' + SIMBOLOS_TEXTO + ']', 'gu');
const RE_LINEA_BOTON = /<button\b|btn-|dqa-btn/;
const CLASES_ANTIGUAS = ['btn-primary', 'btn-secondary', 'btn-danger'];

// Líneas de botón con emoji que se dejan a propósito (decisiones de la migración).
const EXCEPCIONES = [
    { motivo: 'ventanas imprimibles (HTML propio, sin sprite)', patron: /window\.(close|print)\(\)/ },
    { motivo: 'tiles del menú de la jugadora', patron: /pv-menu-btn-/ },
    { motivo: 'insignias de ausencia/lesión', patron: /player-btn-flag/ },
    { motivo: 'navegación superior (emoji decorativo)', patron: /nav-ico/ }
];

function excepcionDe(linea) {
    const e = EXCEPCIONES.find(x => x.patron.test(linea));
    return e ? e.motivo : null;
}

function contar(texto, aguja) {
    let n = 0, i = texto.indexOf(aguja);
    while (i !== -1) { n++; i = texto.indexOf(aguja, i + aguja.length); }
    return n;
}

/**
 * @param {Object<string,string>} archivos  nombre de archivo → contenido
 * @returns {{porArchivo: Array, totales: Object, emojis: Array}}
 *   porArchivo: [{archivo, primary, secondary, danger, btnUi, lineasEmoji}] solo con algo que migrar o ya migrado,
 *               ordenado por pendiente (clases antiguas + líneas con emoji) de mayor a menor.
 *   emojis:     [{emoji, usos, archivos: {nombre: usos}}] ordenado por usos (sin las excepciones).
 *   excepciones: {motivo: líneas} de las líneas con emoji que se dejan a propósito.
 */
function analizar(archivos) {
    const porArchivo = [];
    const emojis = new Map();
    const totales = { primary: 0, secondary: 0, danger: 0, btnUi: 0, lineasEmoji: 0, lineasExcepcion: 0, archivosPendientes: 0 };
    const excepciones = {};

    Object.keys(archivos).sort().forEach(archivo => {
        const texto = String(archivos[archivo] || '');
        const fila = {
            archivo,
            primary: contar(texto, 'btn-primary'),
            secondary: contar(texto, 'btn-secondary'),
            danger: contar(texto, 'btn-danger'),
            btnUi: (texto.match(/(?<![\w-])btn-ui(?![\w-])/g) || []).length,
            lineasEmoji: 0,
            lineasExcepcion: 0
        };
        texto.split('\n').forEach(linea => {
            if (!RE_LINEA_BOTON.test(linea)) return;
            const encontrados = linea.match(RE_EMOJI);
            if (!encontrados) return;
            const motivo = excepcionDe(linea);
            if (motivo) {
                fila.lineasExcepcion++;
                excepciones[motivo] = (excepciones[motivo] || 0) + 1;
                return;
            }
            fila.lineasEmoji++;
            encontrados.forEach(crudo => {
                const e = crudo.replace(/\uFE0F/g, '');   // 🗑 y 🗑️ son el mismo emoji
                const reg = emojis.get(e) || { emoji: e, usos: 0, archivos: {} };
                reg.usos++;
                reg.archivos[archivo] = (reg.archivos[archivo] || 0) + 1;
                emojis.set(e, reg);
            });
        });
        if (fila.primary + fila.secondary + fila.danger + fila.btnUi + fila.lineasEmoji + fila.lineasExcepcion === 0) return;
        porArchivo.push(fila);
        totales.primary += fila.primary;
        totales.secondary += fila.secondary;
        totales.danger += fila.danger;
        totales.btnUi += fila.btnUi;
        totales.lineasEmoji += fila.lineasEmoji;
        totales.lineasExcepcion += fila.lineasExcepcion;
        if (pendiente(fila) > 0) totales.archivosPendientes++;
    });

    porArchivo.sort((a, b) => pendiente(b) - pendiente(a) || a.archivo.localeCompare(b.archivo));
    const listaEmojis = [...emojis.values()].sort((a, b) => b.usos - a.usos || a.emoji.localeCompare(b.emoji));
    return { porArchivo, totales, emojis: listaEmojis, excepciones };
}

function pendiente(f) { return f.primary + f.secondary + f.danger + f.lineasEmoji; }

function formatear(r) {
    const col = (v, n) => String(v).padStart(n);
    const out = [];
    out.push('Inventario de botones e iconos', '');
    out.push('archivo'.padEnd(28) + col('primary', 8) + col('second.', 8) + col('danger', 8) + col('emoji', 7) + col('btn-ui', 8));
    r.porArchivo.forEach(f => {
        out.push(f.archivo.padEnd(28) + col(f.primary, 8) + col(f.secondary, 8) + col(f.danger, 8) + col(f.lineasEmoji, 7) + col(f.btnUi, 8));
    });
    const t = r.totales;
    out.push('-'.repeat(67));
    out.push('TOTAL'.padEnd(28) + col(t.primary, 8) + col(t.secondary, 8) + col(t.danger, 8) + col(t.lineasEmoji, 7) + col(t.btnUi, 8));
    out.push('', `Archivos con algo pendiente: ${t.archivosPendientes}`);
    out.push(`Excepciones acordadas: ${t.lineasExcepcion}` + Object.entries(r.excepciones).map(([m, n]) => `\n  · ${m}: ${n}`).join(''), '');
    out.push('Emojis y símbolos únicos en botones (' + r.emojis.length + ')', '');
    r.emojis.forEach(e => {
        const top = Object.entries(e.archivos).sort((a, b) => b[1] - a[1]).slice(0, 3)
            .map(([n, c]) => `${n}×${c}`).join(', ');
        const cod = [...e.emoji].map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' ');
        out.push(`${e.emoji}  ${String(e.usos).padStart(3)}  ${cod.padEnd(18)} ${top}`);
    });
    return out.join('\n');
}

function leerProyecto() {
    const archivos = {};
    fs.readdirSync(ROOT)
        .filter(f => /\.(js|html)$/.test(f) && f !== 'xlsx.mini.min.js' && !/^firebase-config/.test(f))
        .forEach(f => { archivos[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); });
    return archivos;
}

if (require.main === module) console.log(formatear(analizar(leerProyecto())));

module.exports = { analizar, formatear, leerProyecto, EXCEPCIONES };
