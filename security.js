// ============================================================
//  security.js — Utilidades de seguridad centralizadas
//  - esc(): sanitización XSS para innerHTML
//  - AppConfirm: modal de confirmación (reemplaza confirm())
//  - AppAlert: modal de alerta    (reemplaza alert())
//  - Icon: icono Tabler del sprite (Icon.html('trash'))
//  - AppPrompt: modal de entrada  (reemplaza prompt())
//  - LoadCalculator: caché de EWMA/AC para evitar recálculos
// ============================================================

// ── 1. SANITIZACIÓN XSS ────────────────────────────────────
/**
 * Escapa caracteres HTML para uso seguro en innerHTML, tanto en texto como
 * dentro de atributos entre comillas (value="${esc(x)}", title="${esc(x)}"...).
 * Uso: element.innerHTML = `<h3>${esc(player.name)}</h3>`
 *
 * OJO: esc() NO es seguro dentro de un onclick="...('${esc(x)}')": el navegador
 * decodifica las entidades antes de ejecutar el JavaScript. Ahí hay que pasar
 * solo un id y leer el dato de memoria (ver AppAuth._umEdit).
 */
function esc(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
window.esc = esc;

// ── 1b. DATOS QUE ESCRIBEN LAS JUGADORAS ───────────────────
/**
 * Las jugadoras escriben directamente en Firebase (/wellnessPlayer y
 * /playerRpeReports) y una cuenta manipulada puede guardar cualquier cosa,
 * saltándose la pantalla de la app (texto con HTML en un número, claves raras...).
 * Todo lo que llega de esos dos nodos se limpia AQUÍ, una sola vez, antes de que
 * el resto de la app lo use o lo pinte. Si algo no es válido se descarta o se
 * deja en null; nunca se arregla "a ojo".
 */
const SafeData = {
    DATE_RE: /^\d{4}-\d{2}-\d{2}$/,
    ID_RE: /^[A-Za-z0-9_-]{1,128}$/,
    TS_RE: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})?$/,
    SESSION_TYPES: ['morning', 'afternoon', 'match'],

    date(v) { return typeof v === 'string' && this.DATE_RE.test(v) ? v : null; },
    id(v) { return typeof v === 'string' && this.ID_RE.test(v) ? v : null; },
    ts(v) { return typeof v === 'string' && this.TS_RE.test(v) ? v : null; },
    sessionType(v) { return this.SESSION_TYPES.indexOf(v) !== -1 ? v : null; },

    // Número real dentro del rango (acepta "7" pero no "<img...>", true, {} ni NaN)
    num(v, min, max) {
        let n = null;
        if (typeof v === 'number') n = v;
        else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) n = Number(v);
        return n !== null && isFinite(n) && n >= min && n <= max ? n : null;
    },

    /** Entrada de /wellnessPlayer/{uid}/{fecha}. uid = el de la RUTA (el real). */
    wellnessEntry(raw, uid, dateKey) {
        if (!raw || typeof raw !== 'object' || !this.id(uid)) return null;
        const date = this.date(raw.date) || this.date(dateKey);
        if (!date) return null;
        const out = {
            uid, date,
            sleep: this.num(raw.sleep, 0, 10),
            fatigue: this.num(raw.fatigue, 0, 10),
            mood: this.num(raw.mood, 0, 10),
            pain: this.num(raw.pain, 0, 10),
            rpe: this.num(raw.rpe, 0, 10),
            ts: this.ts(raw.ts),
        };
        const playerId = this.id(raw.playerId);
        if (playerId) out.playerId = playerId;
        if (raw.period === true) out.period = true;
        if (raw.review === 'ok' || raw.review === 'no') out.review = raw.review;
        if (typeof raw.reason === 'string' && raw.reason.trim()) out.reason = raw.reason.trim().slice(0, 200);
        return out;
    },

    /** Entrada de /playerRpeReports/{uid}/{fecha}/{turno}. Sin RPE válido (1-10) se descarta. */
    rpeEntry(raw, uid, dateKey, typeKey) {
        if (!raw || typeof raw !== 'object' || !this.id(uid)) return null;
        const date = this.date(dateKey);
        const sessionType = this.sessionType(typeKey);
        const rpe = this.num(raw.rpe, 1, 10);
        if (!date || !sessionType || rpe === null) return null;
        const out = {
            uid, date, sessionType, rpe,
            ts: this.ts(raw.ts),
            reviewed: raw.reviewed === true,
            _path: 'playerRpeReports/' + uid + '/' + date + '/' + sessionType,
        };
        const playerId = this.id(raw.playerId);
        if (playerId) out.playerId = playerId;
        if (raw.timeOfDay === 'morning' || raw.timeOfDay === 'afternoon') out.timeOfDay = raw.timeOfDay;
        return out;
    },
};
window.SafeData = SafeData;

// ── 1c. CELDAS DE CSV ──────────────────────────────────────
/**
 * Devuelve una celda de CSV lista para pegar: entre comillas, con las comillas
 * internas duplicadas, y con un apóstrofo delante si empieza por = + - @ (o tabulador /
 * retorno), para que Excel o LibreOffice no la ejecuten como fórmula.
 * Uso: csv += `${csvCell(player.name)},${csvCell(session.notes)}\n`;
 */
function csvCell(value) {
    let s = value == null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
}
window.csvCell = csvCell;

// ── 2. MODAL DE CONFIRMACIÓN (reemplaza confirm() nativo) ──
const AppConfirm = {
    _resolve: null,

    // Compara lo escrito con lo exigido sin distinguir mayúsculas, tildes ni espacios de más
    matches(typed, required) {
        const n = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/\s+/g, ' ').trim();
        return n(required) !== '' && n(typed) === n(required);
    },

    // requireText: si se indica, el botón de confirmar solo se activa al escribir ese texto
    // (para acciones irreversibles; p. ej. el nombre de la jugadora que se va a eliminar).
    show({ title = '¿Confirmar acción?', message = '', confirmText = 'Confirmar',
           cancelText = 'Cancelar', danger = false, requireText = '' } = {}) {
        return new Promise(resolve => {
            this._resolve = resolve;
            const existing = document.getElementById('appConfirmModal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'appConfirmModal';
            modal.className = 'modal active';
            modal.style.cssText = 'z-index:9999';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'appConfirmTitle');
            modal.innerHTML = `
                <div class="modal-content modal-small" style="max-width:400px">
                    <div class="modal-header">
                        <h2 id="appConfirmTitle">${esc(title)}</h2>
                    </div>
                    <div style="padding:1rem 1.5rem">
                        <p style="color:var(--text-secondary);line-height:1.5${requireText ? ';white-space:pre-line' : ''}">${esc(message)}</p>
                        ${requireText ? `<label for="appConfirmInput" style="display:block;margin-top:1rem;font-size:0.9rem;color:var(--text-secondary)">Para confirmar, escribe: <strong>${esc(requireText)}</strong></label>
                        <input type="text" id="appConfirmInput" class="form-input" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%;margin-top:0.5rem">` : ''}
                    </div>
                    <div class="modal-footer" style="gap:0.75rem">
                        <button type="button" class="btn-ui" id="appConfirmCancel">${esc(cancelText)}</button>
                        <button type="button" class="btn-ui ${danger ? 'btn-ui--danger' : 'btn-ui--primary'}" id="appConfirmOk">${esc(confirmText)}</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            const okBtn = document.getElementById('appConfirmOk');
            if (requireText) {
                const input = document.getElementById('appConfirmInput');
                okBtn.disabled = true;
                input.addEventListener('input', () => {
                    const ok = this.matches(input.value, requireText);
                    okBtn.disabled = !ok;
                });
            }
            okBtn.addEventListener('click', () => { if (!okBtn.disabled) this._done(true); });
            document.getElementById('appConfirmCancel').addEventListener('click', () => this._done(false));
            modal.addEventListener('click', e => { if (e.target === modal) this._done(false); });
            this._escHandler = (e) => { if (e.key === 'Escape') this._done(false); };
            document.addEventListener('keydown', this._escHandler);
            setTimeout(() => {
                const btn = requireText
                    ? document.getElementById('appConfirmInput')
                    : (danger ? document.getElementById('appConfirmOk') : document.getElementById('appConfirmCancel'));
                btn?.focus();
            }, 50);
        });
    },

    _done(result) {
        document.getElementById('appConfirmModal')?.remove();
        if (this._escHandler) {
            document.removeEventListener('keydown', this._escHandler);
            this._escHandler = null;
        }
        if (this._resolve) { this._resolve(result); this._resolve = null; }
    }
};
window.AppConfirm = AppConfirm;

// ── 3. MODAL DE ALERTA (reemplaza alert() nativo) ──────────
/**
 * Reemplaza window.alert(). Funciona en iOS PWA.
 * Uso: await AppAlert.show('Mensaje de error');
 *      AppAlert.show('Mensaje'); // sin await también funciona
 */
const AppAlert = {
    show(message, title = 'Aviso') {
        return new Promise(resolve => {
            const existing = document.getElementById('appAlertModal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'appAlertModal';
            modal.className = 'modal active';
            modal.style.cssText = 'z-index:9999';
            modal.setAttribute('role', 'alertdialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'appAlertTitle');
            modal.innerHTML = `
                <div class="modal-content modal-small" style="max-width:380px">
                    <div class="modal-header">
                        <h2 id="appAlertTitle">${esc(title)}</h2>
                    </div>
                    <div style="padding:1rem 1.5rem">
                        <p style="color:var(--text-secondary);line-height:1.5">${esc(message)}</p>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn-ui btn-ui--primary" id="appAlertOk">Aceptar</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            const close = () => {
                modal.remove();
                document.removeEventListener('keydown', escH);
                resolve();
            };
            const escH = (e) => { if (e.key === 'Escape' || e.key === 'Enter') close(); };
            document.getElementById('appAlertOk').addEventListener('click', close);
            document.addEventListener('keydown', escH);
            setTimeout(() => document.getElementById('appAlertOk')?.focus(), 50);
        });
    }
};
window.AppAlert = AppAlert;

// ── 3b. ICONOS TABLER (sprite de index.html) ───────────────
/**
 * Devuelve el <svg> de un icono Tabler del sprite de index.html, listo para innerHTML.
 * Icon.html('trash')                 → <svg class="ti" aria-hidden="true" focusable="false"><use href="#ti-trash"/></svg>
 * Icon.html('trash', 'ti--danger')   → añade clases CSS extra a class="ti".
 * Decorativo (aria-hidden): el botón o la opción que lo contiene lleva su propio texto o aria-label.
 * Seguridad: el nombre y las clases extra solo admiten [a-z0-9-] (las extra, también espacios entre clases);
 * si no cumplen, devuelve '' en vez de inyectar nada en el HTML.
 */
const Icon = {
    html(nombre, extra) {
        if (typeof nombre !== 'string' || !/^[a-z0-9-]+$/.test(nombre)) return '';
        const clases = extra == null || extra === '' ? '' : String(extra);
        if (clases && !/^[a-z0-9-]+(?: [a-z0-9-]+)*$/.test(clases)) return '';
        const id = nombre.startsWith('ti-') ? nombre : 'ti-' + nombre;
        return `<svg class="ti${clases ? ' ' + clases : ''}" aria-hidden="true" focusable="false"><use href="#${id}"/></svg>`;
    }
};
window.Icon = Icon;

// ── 4. MODAL DE ENTRADA (reemplaza prompt() nativo) ────────
/**
 * Reemplaza window.prompt(). Funciona en iOS PWA.
 * Devuelve el string introducido, o null si cancela.
 * Uso: const val = await AppPrompt.show('Nombre:', 'valor por defecto');
 */
const AppPrompt = {
    show(message, defaultValue = '', title = 'Introducir valor') {
        return new Promise(resolve => {
            const existing = document.getElementById('appPromptModal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'appPromptModal';
            modal.className = 'modal active';
            modal.style.cssText = 'z-index:9999';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'appPromptTitle');
            modal.innerHTML = `
                <div class="modal-content modal-small" style="max-width:380px">
                    <div class="modal-header">
                        <h2 id="appPromptTitle">${esc(title)}</h2>
                    </div>
                    <div style="padding:1rem 1.5rem;display:flex;flex-direction:column;gap:.75rem">
                        <label style="color:var(--text-secondary);font-size:.9rem">${esc(message)}</label>
                        <input id="appPromptInput" class="form-control" type="text"
                               value="${esc(defaultValue)}" style="font-size:1rem">
                    </div>
                    <div class="modal-footer" style="gap:.75rem">
                        <button type="button" class="btn-ui" id="appPromptCancel">Cancelar</button>
                        <button type="button" class="btn-ui btn-ui--primary" id="appPromptOk">Aceptar</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            const ok = () => {
                const val = document.getElementById('appPromptInput').value;
                modal.remove();
                document.removeEventListener('keydown', escH);
                resolve(val);
            };
            const cancel = () => {
                modal.remove();
                document.removeEventListener('keydown', escH);
                resolve(null);
            };
            const escH = (e) => {
                if (e.key === 'Escape') cancel();
                if (e.key === 'Enter')  ok();
            };
            document.getElementById('appPromptOk').addEventListener('click', ok);
            document.getElementById('appPromptCancel').addEventListener('click', cancel);
            document.addEventListener('keydown', escH);
            setTimeout(() => {
                const inp = document.getElementById('appPromptInput');
                inp?.focus();
                inp?.select();
            }, 50);
        });
    }
};
window.AppPrompt = AppPrompt;

// ── 5. CACHÉ DE CÁLCULOS EWMA/AC ──────────────────────────
// La caché es de UNA lista de sesiones concreta (WeakMap: la propia lista es la clave). Se renueva sola si:
//   · se sustituye la lista entera (datos que llegan de otro dispositivo, borrados, fusiones…): es otra lista;
//   · cambia su longitud (alguien hace push/splice sin guardar);
//   · se llama a invalidate() (saveSessions: ediciones en el sitio de una sesión).
// Antes la clave era solo «jugadora + nº de sesiones»: una edición remota con el mismo nº de sesiones dejaba el
// ratio A:C viejo hasta el siguiente guardado. Con WeakMap, las listas antiguas se liberan solas.
const ACCache = {
    _tick: 0,
    _byList: new WeakMap(),     // lista de sesiones → { tick, len, map: id → resultado }

    _bucket(sessions) {
        if (sessions === null || typeof sessions !== 'object') return null;
        let b = this._byList.get(sessions);
        if (!b || b.tick !== this._tick || b.len !== sessions.length) {
            b = { tick: this._tick, len: sessions.length, map: new Map() };
            this._byList.set(sessions, b);
        }
        return b.map;
    },

    get(id, sessions) {
        const m = this._bucket(sessions);
        return m ? (m.get(id) ?? null) : null;
    },

    set(id, sessions, value) {
        const m = this._bucket(sessions);
        if (m) m.set(id, value);
    },

    invalidate() {
        this._tick++;
    }
};
window.ACCache = ACCache;

// ── 6. ZONA ARIA-LIVE PARA LECTORES DE PANTALLA ──────────
document.addEventListener('DOMContentLoaded', () => {
    if (!document.getElementById('a11yLive')) {
        const el = document.createElement('div');
        el.id = 'a11yLive';
        el.setAttribute('aria-live', 'polite');
        el.setAttribute('aria-atomic', 'true');
        el.className = 'sr-only';
        document.body.appendChild(el);
    }
});

function announceA11y(message) {
    const el = document.getElementById('a11yLive');
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = message; });
}
window.announceA11y = announceA11y;

// ── 7. FOCUS TRAP — accesibilidad WCAG 2.1 AA ──────────────
function trapFocus(el) {
    const focusable = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),a[href]';
    const first = () => el.querySelectorAll(focusable)[0];
    const last  = () => { const all = el.querySelectorAll(focusable); return all[all.length - 1]; };

    function handler(e) {
        if (e.key !== 'Tab') return;
        if (e.shiftKey) {
            if (document.activeElement === first()) { e.preventDefault(); last()?.focus(); }
        } else {
            if (document.activeElement === last())  { e.preventDefault(); first()?.focus(); }
        }
    }
    el.addEventListener('keydown', handler);
    setTimeout(() => first()?.focus(), 50);
    return () => el.removeEventListener('keydown', handler);
}
window.trapFocus = trapFocus;

// ── 8. SKELETON SCREENS ─────────────────────────────────────
const Skeleton = {
    show(container, count = 3, height = '88px') {
        if (!container) return;
        container.innerHTML = Array.from({ length: count }, () =>
            `<div class="skeleton-card" style="height:${height};border-radius:var(--border-radius-md);background:var(--color-background-secondary);animation:skeleton-pulse 1.4s ease-in-out infinite;margin-bottom:0.5rem"></div>`
        ).join('');
        if (!document.getElementById('skeleton-styles')) {
            const s = document.createElement('style');
            s.id = 'skeleton-styles';
            s.textContent = `@keyframes skeleton-pulse{0%,100%{opacity:1}50%{opacity:.4}}`;
            document.head.appendChild(s);
        }
    },
    clear(container) {
        if (!container) return;
        const cards = container.querySelectorAll('.skeleton-card');
        cards.forEach(c => c.remove());
    }
};
window.Skeleton = Skeleton;

// ── 9. ÍNDICE DE FATIGA DEL EQUIPO ──────────────────────────
function calcTeamFatigueIndex(players, getACRatio, wellnessData = []) {
    if (!players?.length) return { index: 0, label: 'Sin datos', color: 'var(--text-secondary)', components: {} };

    let acSum = 0, acCount = 0;
    for (const p of players) {
        const r = parseFloat(getACRatio(p.id)?.ratio);
        if (!isNaN(r)) {
            acSum += Math.min(r / 1.5, 1);
            acCount++;
        }
    }
    const acScore = acCount ? (acSum / acCount) * 40 : 20;

    const today = toLocalISODate(new Date());
    const recent = wellnessData.filter(w => w.date >= today.slice(0, 7));
    let wellScore = 20;
    if (recent.length) {
        const avg = recent.reduce((s, w) => s + (w.score || w.total || 50), 0) / recent.length;
        wellScore = Math.max(0, Math.min(40, ((100 - avg) / 100) * 40));
    }

    const restScore = 10;
    const index = Math.round(acScore + wellScore + restScore);
    const clamped = Math.min(100, Math.max(0, index));

    let label, color;
    if (clamped >= 75)      { label = 'Fatiga alta';     color = 'var(--color-danger, #E24B4A)'; }
    else if (clamped >= 50) { label = 'Fatiga moderada'; color = 'var(--color-warning, #EF9F27)'; }
    else if (clamped >= 25) { label = 'Normal';           color = 'var(--color-success, #639922)'; }
    else                    { label = 'Descansado';       color = 'var(--color-success, #639922)'; }

    return { index: clamped, label, color, components: { acScore: Math.round(acScore), wellScore: Math.round(wellScore), restScore } };
}
window.calcTeamFatigueIndex = calcTeamFatigueIndex;
