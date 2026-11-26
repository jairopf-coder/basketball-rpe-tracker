// BasketballRPE-Web — error-log.js
// Registro LOCAL de errores. Se carga el primero (antes de Firebase y del resto) para no perderse ninguno.
//
//   · Guarda en ESTE dispositivo (localStorage) los últimos 30 errores de JavaScript, promesas rechazadas sin
//     capturar y recursos que no se pudieron cargar (un script, una hoja de estilos…). No envía nada fuera.
//   · Un fallo en bucle no llena el registro: máximo 6 entradas nuevas por minuto, y un error idéntico y seguido
//     solo suma «×n» a la anterior.
//   · El propio registro NUNCA debe provocar otro fallo: todo va dentro de try/catch.
//   · «Copiar diagnóstico» (menú de Opciones, backup.js) copia un texto con lo registrado, el navegador y la vista
//     actual para poder pegarlo en una conversación. No incluye nombres de jugadoras ni datos de wellness/RPE
//     (solo el nº de jugadoras), aunque el texto de un error ajeno puede mencionar un campo.
//
// Expone: window.ErrorLog = { log(err, dónde), entries(), count(), clear(), report(extra) }

(function () {
    'use strict';

    const KEY = 'rpeErrorLog';
    const MAX = 30;                 // entradas guardadas
    const MAX_MSG = 300;            // caracteres del mensaje
    const MAX_STACK = 600;          // caracteres de la traza
    const MAX_PER_MIN = 6;          // entradas nuevas por minuto

    let mem = [];
    let recent = [];                // marcas de tiempo de las últimas entradas nuevas (límite de ritmo)

    function load() {
        try {
            const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
            mem = Array.isArray(raw) ? raw.slice(-MAX) : [];
        } catch (e) { mem = []; }
    }

    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* sin espacio o bloqueado: se sigue en memoria */ }
    }

    function clip(value, n) {
        const s = String(value == null ? '' : value);
        return s.length > n ? s.slice(0, n) + '…' : s;
    }

    function currentView() {
        try { return (window.rpeTracker && window.rpeTracker.currentView) || ''; } catch (e) { return ''; }
    }

    function add(kind, message, stack, where) {
        try {
            const now = Date.now();
            const msg = clip(message, MAX_MSG);
            const at = clip(where, 120);
            const last = mem[mem.length - 1];
            if (last && last.kind === kind && last.msg === msg && last.where === at) {   // mismo error seguido
                last.n = (last.n || 1) + 1;
                last.t = now;
                save();
                return;
            }
            recent = recent.filter(t => now - t < 60000);
            if (recent.length >= MAX_PER_MIN) return;                                      // límite de ritmo
            recent.push(now);
            mem.push({ t: now, kind, msg, stack: clip(stack, MAX_STACK), where: at, view: currentView(), n: 1 });
            if (mem.length > MAX) mem = mem.slice(-MAX);
            save();
        } catch (e) { /* un fallo del registro no puede causar otro fallo */ }
    }

    // Se escucha en la fase de CAPTURA para ver también los errores de carga de <script> y <link> (no «suben» por el DOM)
    window.addEventListener('error', function (e) {
        try {
            const t = e && e.target;
            if (t && t !== window && (t.src || t.href)) {
                add('recurso', 'No se pudo cargar ' + (t.src || t.href), '', t.tagName || '');
                return;
            }
            const err = e && e.error;
            add('error', (e && e.message) || (err && err.message) || 'Error sin mensaje', err && err.stack,
                [e && e.filename, e && e.lineno, e && e.colno].filter(Boolean).join(':'));
        } catch (x) { /* nada */ }
    }, true);

    window.addEventListener('unhandledrejection', function (e) {
        try {
            const r = e && e.reason;
            add('promesa', r && r.message ? r.message : r, r && r.stack, '');
        } catch (x) { /* nada */ }
    });

    function fmtTime(ms) {
        const d = new Date(ms), p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }

    load();

    window.ErrorLog = {
        // Para errores que ya se capturan con try/catch pero conviene que queden anotados
        log(err, where) {
            add('capturado', err && err.message ? err.message : err, err && err.stack, where || '');
        },
        entries() { return mem.slice(); },
        count() { return mem.length; },
        clear() { mem = []; recent = []; save(); },
        // extra: líneas opcionales (p. ej. la versión de la caché del service worker)
        report(extra) {
            const lines = [];
            try {
                const nav = typeof navigator !== 'undefined' ? navigator : {};
                const scr = typeof screen !== 'undefined' ? screen : {};
                const standalone = !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
                lines.push('Diagnóstico BasketballRPE · ' + fmtTime(Date.now()));
                lines.push('Navegador: ' + (nav.userAgent || '?'));
                lines.push(`Pantalla: ${scr.width || '?'}x${scr.height || '?'} · píxeles ${window.devicePixelRatio || 1} · instalada como app: ${standalone ? 'sí' : 'no'}`);
                lines.push('Conexión: ' + (nav.onLine === false ? 'sin conexión' : 'en línea'));
                const t = window.rpeTracker;
                if (t) {
                    lines.push(`Vista: ${t.currentView || '?'} · jugadoras: ${(t.players || []).length} · sesiones cargadas: ${(t.sessions || []).length}`);
                }
                (extra || []).forEach(l => lines.push(String(l)));
            } catch (e) { lines.push('(no se pudo leer el entorno)'); }
            lines.push('');
            if (!mem.length) {
                lines.push('Sin errores registrados en este dispositivo.');
            } else {
                lines.push(`Errores registrados (${mem.length}, del más antiguo al más reciente):`);
                mem.forEach((x, i) => {
                    lines.push(`${i + 1}. [${fmtTime(x.t)}] ${x.kind}${x.n > 1 ? ' ×' + x.n : ''}${x.view ? ' · vista ' + x.view : ''}`);
                    lines.push('   ' + x.msg);
                    if (x.where) lines.push('   en ' + x.where);
                    if (x.stack) lines.push('   ' + String(x.stack).split('\n').slice(0, 3).join('\n   '));
                });
            }
            return lines.join('\n');
        }
    };
})();
