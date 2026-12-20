// ============================================================
//  gps-tracking.js — Fase 1: Integración de datos GPS (Oli Sports)
//
//  Qué hace este módulo:
//   1. Importa el CSV que exporta Oli por sesión.
//   2. Empareja cada fila (jugadora de Oli) con una jugadora del
//      roster interno por nombre y apellido (el ID de Oli ya no identifica).
//   3. Guarda los datos GPS vinculados a una sesión interna
//      concreta (sessionGroupId, ver más abajo) en Firebase.
//   4. Muestra un resumen compacto en la ficha de sesión ya
//      existente (showSessionDetail, en app-sessions.js).
//
//  Qué NO hace (a propósito, por seguridad):
//   - No modifica `this.sessions`, ni `rpe`, ni `load`.
//   - No toca ewma-calculator.js ni injury-prediction.js.
//   - No cambia el flujo de creación/guardado de sesiones.
//
//  Estructura en Firebase:
//   gpsData/{sessionGroupId}/{playerId} = { ...métricas... }
//
//  sessionGroupId: todas las filas guardadas por RPETracker al
//  pulsar "Guardar sesión" comparten el mismo `baseId` como prefijo
//  de su id (id = baseId + índice). Usamos ese baseId como el
//  identificador de "sesión de equipo" para agrupar el GPS de
//  todas las jugadoras de esa sesión.
// ============================================================

RPETracker.prototype.initializeGpsTracking = function() {
    this.gpsData = this.loadGpsData();
    // El ID de Oli ya no se usa en ningún sitio (las jugadoras se identifican por nombre y apellido):
    // se limpia la copia local del antiguo mapeo.
    try { localStorage.removeItem('basketballGpsPlayerMap'); } catch (e) { /* sin acceso a localStorage */ }

    // Mismo patrón que initializeInjuryManagement(): seed local +
    // listener en tiempo real + anti-eco mientras hay un write en vuelo.
    if (window.firebaseSync && !this._gpsDataListenerSet) {
        this._gpsDataListenerSet = true;
        window.firebaseSync.onGpsDataChange((updated) => {
            if (this._savingGpsData) return;

            if (updated === null) {
                // Nodo no existe aún en Firebase: si había datos locales
                // previos (no debería en Fase 1, pero por consistencia
                // con el resto de módulos), los empujamos.
                if (this.gpsData && Object.keys(this.gpsData).length > 0) {
                    this.saveGpsData();
                }
                return;
            }

            this.gpsData = updated || {};
            if (window._devMode) console.log('🔄 Datos GPS actualizados desde Firebase');
        });
    }
};

RPETracker.prototype.loadGpsData = function() {
    const stored = localStorage.getItem('basketballGpsData');
    return stored ? JSON.parse(stored) : {};
};

RPETracker.prototype.saveGpsData = function() {
    if (window.firebaseSync) {
        this._savingGpsData = true;
        window.firebaseSync.saveGpsData(this.gpsData).finally(() => {
            this._savingGpsData = false;
        });
    } else {
        localStorage.setItem('basketballGpsData', JSON.stringify(this.gpsData));
    }
};

// ========== Utilidades de emparejamiento de jugadoras ==========

// Normaliza un nombre para comparar sin acentos, mayúsculas ni espacios extra.
RPETracker.prototype._normalizePlayerName = function(name) {
    return (name || '')
        .toString()
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''); // quita acentos
};

// Palabras de un nombre, sin acentos, mayúsculas ni signos ("Van-Dijk" → ["van", "dijk"]).
RPETracker.prototype._nameTokens = function(name) {
    return this._normalizePlayerName(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
};

// Jugadoras que pueden corresponder a un nombre de Oli, comparando nombre completo (nombre + apellido):
//   exact   → mismas palabras en el mismo orden ("Elba Garfella Béjar" = "elba garfella bejar")
//   partial → todas las palabras de un nombre están, COMPLETAS, en el otro (Oli con un apellido de más
//             o de menos), o son las mismas palabras en otro orden
// Se comparan palabras enteras, no trozos de texto: "Ana" no está dentro de "Tetiana".
RPETracker.prototype._gpsNameCandidates = function(oliName) {
    const out = { exact: [], partial: [] };
    const oli = this._nameTokens(oliName);
    if (!oli.length) return out;
    const oliSet = new Set(oli);
    this.players.forEach(p => {
        const mine = this._nameTokens(this.playerFullName(p));
        if (!mine.length) return;
        if (mine.length === oli.length && mine.every((w, i) => w === oli[i])) { out.exact.push(p); return; }
        const mineSet = new Set(mine);
        if (oli.every(w => mineSet.has(w)) || mine.every(w => oliSet.has(w))) out.partial.push(p);
    });
    return out;
};

// Intenta encontrar la jugadora interna que corresponde a un nombre de Oli.
// Devuelve { player, confidence } donde confidence es 'exact' | 'partial' | null.
// Si hay más de una candidata posible no elige ninguna: que decida el staff en el modal.
RPETracker.prototype._matchGpsPlayerByName = function(oliName) {
    const c = this._gpsNameCandidates(oliName);
    if (c.exact.length === 1) return { player: c.exact[0], confidence: 'exact' };
    if (c.exact.length === 0 && c.partial.length === 1) return { player: c.partial[0], confidence: 'partial' };
    return { player: null, confidence: null };
};

// Empareja las filas del CSV con la plantilla SOLO por nombre y apellido (el ID de Oli ya no identifica).
// Una jugadora no puede quedar asignada a dos filas: si dos filas la reclaman, se queda la coincidencia
// exacta (si hay una sola) y las demás pasan a "sin identificar" para que el staff las asigne.
RPETracker.prototype._matchGpsRecords = function(records) {
    const picks = records.map(rec => this._matchGpsPlayerByName(rec.oliPlayerName));
    const rowsByPlayer = new Map();
    picks.forEach((pk, i) => {
        if (!pk.player) return;
        const rows = rowsByPlayer.get(pk.player.id) || [];
        rows.push(i);
        rowsByPlayer.set(pk.player.id, rows);
    });

    const keep = new Set();
    rowsByPlayer.forEach(rows => {
        if (rows.length === 1) { keep.add(rows[0]); return; }
        const exact = rows.filter(i => picks[i].confidence === 'exact');
        if (exact.length === 1) keep.add(exact[0]);
    });

    const matched = [];
    const unmatched = [];
    records.forEach((record, i) => {
        if (keep.has(i)) matched.push({ record, player: picks[i].player, confidence: picks[i].confidence });
        else unmatched.push(record);
    });
    return { matched, unmatched };
};

// ========== Parseo del CSV de Oli ==========

// Parser CSV simple pero robusto a comillas y comas dentro de campos
// (el export de Oli envuelve todos los campos en comillas dobles).
RPETracker.prototype._parseCsvText = function(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    // Normaliza saltos de línea de Windows
    const clean = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    for (let i = 0; i < clean.length; i++) {
        const c = clean[i];
        if (inQuotes) {
            if (c === '"') {
                if (clean[i + 1] === '"') { field += '"'; i++; }
                else { inQuotes = false; }
            } else {
                field += c;
            }
        } else {
            if (c === '"') inQuotes = true;
            else if (c === ',') { row.push(field); field = ''; }
            else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
            else field += c;
        }
    }
    if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }

    return rows.filter(r => r.length > 1 || (r.length === 1 && r[0] !== ''));
};

// Columnas del CSV de Oli que nos interesa guardar. El resto del CSV
// se ignora a propósito (Fase 1: solo lo necesario para el resumen
// y el detalle ampliado, ver README de la conversación de diseño).
//
// IMPORTANTE (a partir del CSV del 10/09/2026): Oli añadió un nuevo
// bloque de "zonas de velocidad" (Caminata/Trote/MSR/HSR/Sprint, cada
// una con conteo (#) y distancia (m)) que sustituye a las columnas
// antiguas de trote/caminata y a "Carreras de Alta/Máx. Int.".
//
// Estas columnas nuevas tienen EXACTAMENTE EL MISMO NOMBRE que las
// viejas que sustituyen ('Trote (m)', 'Caminata (m)'), así que un CSV
// con ambos bloques a la vez tiene columnas de cabecera duplicadas.
// Por eso este mapeo va por POSICIÓN (índice) para esas columnas
// concretas en vez de por nombre — ver `OLI_FIELD_MAP_BY_POSITION`
// más abajo y `_resolveOliColumnIndexes()`.
const OLI_FIELD_MAP = {
    'Nombre del Jugador':                    'oliPlayerName',
    'ID del Jugador':                        'oliPlayerId',
    'Fecha':                                  'oliDate',
    'Tipo de Sesión':                         'oliSessionType',
    'Etiqueta MD':                            'oliMdTag',
    'Tiempo de Juego (min)':                 'playTimeMin',
    'Vel. Max. (km/h)':                      'maxSpeedKmh',
    'Dist. Recorrida (m)':                   'distanceM',
    'Saltos (#)':                            'jumps',
    'Cambios de Dirección (#)':              'directionChanges',
    'Ace. Máx. Int. (#)':                    'maxAccelerations',
    'Ace. Máx. Int. (m)':                    'maxAccelerationsM',
    'Desac. Máx. Int. (#)':                  'maxDecelerations',
    'Desac. Máx. Int. (m)':                  'maxDecelerationsM',
    'Ace. Alta Int. (#)':                    'highAccelerations',
    'Ace. Alta Int. (m)':                    'highAccelerationsM',
    'Desac. Alta Int. (#)':                  'highDecelerations',
    'Desac. Alta Int. (m)':                  'highDecelerationsM',
    'Impactos baja intensidad (#)':          'impactsLow',
    'Impactos media intensidad (#)':         'impactsMedium',
    'Impactos alta intensidad (#)':          'impactsHigh',
    'Impactos máxima intensidad (#)':        'impactsMax',
    'Energía Metabólica Total (kJ/kg)':      'metabolicEnergyKjKg',
    'Calorías Totales Quemadas (kcal)':      'caloriesTotal',
    'Vol. de la sesión':                     'sessionVolume',
    'Int. de la sesión':                     'sessionIntensity',
    'RPE':                                    'oliRpe',
    's-RPE':                                  'oliSrpe',
};

// Columnas del nuevo bloque de "zonas de velocidad" (# y m). Estas
// SUSTITUYEN a las columnas antiguas 'Trote (m)' / 'Caminata (m)' (que
// ya no se usan) y a 'Carreras de Alta Int.' / 'Carreras de Máx. Int.'
// (High Speed Running sustituye a "Alta Int.", Sprint sustituye a
// "Máx. Int."). Si el CSV NO trae este bloque (formato viejo, antes
// del 10/09/2026), estos campos simplemente quedan a null y la UI
// los muestra como "—", sin romper nada.
const OLI_SPEED_ZONE_COLUMNS = [
    { name: 'Caminata(#)',                   key: 'walkCount' },
    { name: 'Caminata (m)',                  key: 'walkM' },
    { name: 'Trote(#)',                      key: 'jogCount' },
    { name: 'Trote (m)',                     key: 'jogM' },
    { name: 'Moderate Speed Running(#)',     key: 'moderateRunCount' },
    { name: 'Moderate Speed Running (m)',    key: 'moderateRunM' },
    { name: 'High Speed Running(#)',         key: 'highIntensityRuns' },
    { name: 'High Speed Running (m)',        key: 'highIntensityRunsM' },
    { name: 'Sprint(#)',                     key: 'maxIntensityRuns' },
    { name: 'Sprint (m)',                    key: 'maxIntensityRunsM' },
];

// Nombres de columna que además de existir en OLI_SPEED_ZONE_COLUMNS
// pueden aparecer DUPLICADOS en la cabecera (por el bloque viejo).
// Cuando busquemos estas columnas del bloque nuevo, tenemos que coger
// la ÚLTIMA aparición (el bloque nuevo va siempre al final del CSV,
// después del bloque viejo de aceleraciones/desaceleraciones).
const OLI_DUPLICATE_COLUMN_NAMES = new Set(['Trote (m)', 'Caminata (m)']);

// Localiza, para cada columna del bloque de zonas de velocidad, su
// índice correcto en la cabecera — usando la ÚLTIMA aparición del
// nombre cuando hay duplicados, y la única aparición en caso
// contrario. Devuelve { key: index|undefined }.
function _resolveSpeedZoneIndexes(header) {
    const indexes = {};
    OLI_SPEED_ZONE_COLUMNS.forEach(col => {
        let idx;
        if (OLI_DUPLICATE_COLUMN_NAMES.has(col.name)) {
            idx = header.lastIndexOf(col.name); // última aparición = bloque nuevo
        } else {
            idx = header.indexOf(col.name);
        }
        indexes[col.key] = idx >= 0 ? idx : undefined;
    });
    return indexes;
}

// Convierte el texto crudo del CSV en un array de objetos con las
// columnas relevantes ya traducidas a nombres internos y números.
RPETracker.prototype.parseOliGpsCsv = function(text) {
    const rows = this._parseCsvText(text);
    if (rows.length < 2) return [];

    const header = rows[0].map(h => h.trim());

    // Columnas "normales" (sin duplicados): por nombre, primera aparición.
    const colIndex = {};
    header.forEach((h, i) => { if (colIndex[h] === undefined) colIndex[h] = i; });

    // Columnas del bloque de zonas de velocidad: resueltas aparte,
    // por posición, para no chocar con nombres duplicados.
    const speedZoneIndex = _resolveSpeedZoneIndexes(header);

    const records = [];
    for (let r = 1; r < rows.length; r++) {
        const raw = rows[r];
        if (!raw || raw.every(v => v === '')) continue; // fila vacía

        const record = {};
        Object.keys(OLI_FIELD_MAP).forEach(oliCol => {
            const idx = colIndex[oliCol];
            if (idx === undefined) return;
            const internalKey = OLI_FIELD_MAP[oliCol];
            const value = raw[idx] !== undefined ? raw[idx].trim() : '';
            const isNumeric = !['oliPlayerName', 'oliPlayerId', 'oliDate', 'oliSessionType', 'oliMdTag'].includes(internalKey);
            record[internalKey] = isNumeric ? (value === '' ? null : parseFloat(value)) : value;
        });

        OLI_SPEED_ZONE_COLUMNS.forEach(col => {
            const idx = speedZoneIndex[col.key];
            if (idx === undefined) { record[col.key] = null; return; }
            const value = raw[idx] !== undefined ? raw[idx].trim() : '';
            record[col.key] = value === '' ? null : parseFloat(value);
        });

        if (record.oliPlayerName) records.push(record);
    }
    return records;
};

// ========== Flujo de importación (UI) ==========

// ---- NUEVO punto de entrada: botón "📤 Importar CSV" en la pestaña
// GPS (fuera de la ficha de sesión). Permite subir el CSV de Oli UNA
// SOLA VEZ para todo el equipo, en vez de entrar jugadora por
// jugadora desde el historial. Reutiliza el mismo parser, el mismo
// emparejamiento de nombres y el mismo modal de confirmación que ya
// usaba `openGpsImportForSession` — no se toca ni se duplica esa
// lógica, solo se añade una forma más cómoda de llegar a ella.
//
// Paso 1: elegir a qué "entreno" ya registrado en la app corresponde
//         el CSV (mismo agrupador fecha+tipo que usa la Comparativa
//         equipo, vía _getTeamSessionOptions).
// Paso 2: elegir el archivo CSV; si su fecha no coincide con la del
//         entreno elegido, se avisa pero se deja continuar.
// Paso 3: el modal de verificación de jugadoras ya existente.
RPETracker.prototype.openGpsImportFromTab = function() {
    const teamSessions = this._getTeamSessionOptions();
    if (teamSessions.length === 0) {
        this.showToast('⚠️ Todavía no hay ningún entreno o partido registrado', 'warning');
        return;
    }

    let modal = document.getElementById('gpsImportPickSessionModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'gpsImportPickSessionModal';
        modal.className = 'modal modal--top';
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-content" style="max-width:480px;">
            <div class="modal-header">
                <h2>📤 Importar CSV de Oli</h2>
                <button class="modal-close" onclick="document.getElementById('gpsImportPickSessionModal').classList.remove('active')" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body">
                <p style="font-size:0.9rem;color:var(--text-secondary,#666);margin-bottom:12px;">
                    Elige a qué entreno o partido ya registrado en la app corresponde este archivo. Después podrás verificar que cada jugadora del CSV coincide con la de tu plantilla.
                </p>
                <select id="gpsImportPickSessionSelect" style="width:100%;">
                    ${teamSessions.map(s => `<option value="${s.id}" data-date="${s.date}">${esc(s.label)}</option>`).join('')}
                </select>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn-ui" onclick="document.getElementById('gpsImportPickSessionModal').classList.remove('active')">Cancelar</button>
                <button type="button" class="btn-ui btn-ui--primary" onclick="window.rpeTracker._gpsImportPickSessionContinue()">Siguiente: elegir CSV${Icon.html('arrow-right')}</button>
            </div>
        </div>`;

    modal.classList.add('active');
};

RPETracker.prototype._gpsImportPickSessionContinue = function() {
    const select = document.getElementById('gpsImportPickSessionSelect');
    if (!select) return;
    const sessionGroupId = select.value;
    const sessionDate = select.selectedOptions[0] ? select.selectedOptions[0].getAttribute('data-date') : null;

    const modal = document.getElementById('gpsImportPickSessionModal');
    if (modal) modal.classList.remove('active');

    this._gpsImportExpectedDate = sessionDate;
    this.openGpsImportForSession(sessionGroupId);
};

// Punto de entrada: botón "Importar datos GPS" en la ficha de sesión.
RPETracker.prototype.openGpsImportForSession = function(sessionGroupId) {
    this._gpsImportSessionGroupId = sessionGroupId;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';
    input.style.display = 'none';
    input.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => this._handleGpsCsvLoaded(evt.target.result, sessionGroupId);
        reader.onerror = () => this.showToast('⚠️ No se pudo leer el archivo CSV', 'warning');
        reader.readAsText(file, 'UTF-8');
        input.remove();
    };
    document.body.appendChild(input);
    input.click();
};

RPETracker.prototype._handleGpsCsvLoaded = function(csvText, sessionGroupId) {
    let records;
    try {
        records = this.parseOliGpsCsv(csvText);
    } catch (e) {
        console.error('Error parseando CSV de Oli:', e);
        this.showToast('⚠️ El archivo no tiene el formato esperado', 'warning');
        return;
    }

    if (records.length === 0) {
        this.showToast('⚠️ No se encontraron filas de jugadoras en el CSV', 'warning');
        return;
    }

    // Emparejar cada fila con una jugadora interna por nombre y apellido.
    const { matched, unmatched } = this._matchGpsRecords(records);

    this._showGpsImportConfirmModal(sessionGroupId, matched, unmatched);
};

// Modal de confirmación: permite corregir el emparejamiento antes de guardar.
RPETracker.prototype._showGpsImportConfirmModal = function(sessionGroupId, matched, unmatched) {
    let modal = document.getElementById('gpsImportModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'gpsImportModal';
        modal.className = 'modal modal--top';
        document.body.appendChild(modal);
    }

    const playerOptions = (selectedId) => this.playerOptionsHtml(p =>
        `<option value="${p.id}" ${p.id === selectedId ? 'selected' : ''}>${esc(this.playerFullName(p))}</option>`
    ) + `<option value="">— Ignorar esta fila —</option>`;

    const rowHtml = (item, idx) => {
        const badge = item.confidence === 'exact' ? '✅ Coincidencia exacta'
            : '❓ Verifica esta jugadora';
        return `
        <div class="gps-match-row" data-oli-id="${esc(item.record.oliPlayerId)}" data-idx="${idx}">
            <div class="gps-match-oli-name">${esc(item.record.oliPlayerName)}</div>
            <div class="gps-match-badge">${badge}</div>
            <select class="gps-match-select" id="gpsMatchSelect-${idx}">
                ${playerOptions(item.player.id)}
            </select>
        </div>`;
    };

    const unmatchedHtml = unmatched.length > 0 ? `
        <div class="gps-unmatched-section">
            <div class="gps-unmatched-title">⚠️ Filas sin jugadora identificada (${unmatched.length})</div>
            ${unmatched.map((rec, idx) => `
                <div class="gps-match-row" data-oli-id="${esc(rec.oliPlayerId)}" data-idx="u${idx}">
                    <div class="gps-match-oli-name">${esc(rec.oliPlayerName)}</div>
                    <select class="gps-match-select" id="gpsMatchSelect-u${idx}">
                        <option value="">— Ignorar esta fila —</option>
                        ${this.playerOptionsHtml(p => `<option value="${p.id}">${esc(this.playerFullName(p))}</option>`)}
                    </select>
                </div>
            `).join('')}
        </div>` : '';

    // Aviso no bloqueante: si este import viene del botón "📤 Importar CSV"
    // de la pestaña GPS (que ya sabe qué entreno se eligió), comprobamos
    // que la fecha del CSV coincide con la del entreno. Si no coincide,
    // se avisa pero se deja continuar (el entrenador decide).
    //
    // OJO: session.date guarda fecha+hora ("2026-09-10T18:00:00"), pero
    // oliDate del CSV solo trae la fecha ("2026-09-10"). Comparamos
    // únicamente los primeros 10 caracteres (YYYY-MM-DD) de ambos.
    let dateWarningHtml = '';
    if (this._gpsImportExpectedDate) {
        const csvDate = (matched[0] && matched[0].record.oliDate) || (unmatched[0] && unmatched[0].oliDate) || null;
        const expectedDateOnly = String(this._gpsImportExpectedDate).slice(0, 10);
        const csvDateOnly = csvDate ? String(csvDate).slice(0, 10) : null;
        if (csvDateOnly && csvDateOnly !== expectedDateOnly) {
            dateWarningHtml = `
                <div style="background:var(--warning-soft);color:var(--warning);border:1px solid var(--warning);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:0.85rem;">
                    ⚠️ La fecha del CSV (<strong>${esc(csvDateOnly)}</strong>) no coincide con la del entreno que elegiste (<strong>${esc(expectedDateOnly)}</strong>). Comprueba que es el archivo correcto antes de guardar.
                </div>`;
        }
        this._gpsImportExpectedDate = null; // solo se usa una vez
    }

    modal.innerHTML = `
        <div class="modal-content" style="max-width:560px;max-height:85vh;max-height:85dvh;">
            <div class="modal-header">
                <h2>📡 Confirmar datos GPS importados</h2>
                <button class="modal-close" onclick="document.getElementById('gpsImportModal').classList.remove('active')" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body">
                ${dateWarningHtml}
                <p style="font-size:0.9rem;color:var(--text-secondary,#666);margin-bottom:12px;">
                    Revisa que cada jugadora del archivo de Oli esté bien asociada a tu plantilla (se emparejan por nombre y apellido). Puedes corregirlo con el desplegable.
                    ${(matched.length + unmatched.length) > 6 ? '<br><strong>⬇ Desplázate para ver todas las jugadoras</strong>' : ''}
                </p>
                ${matched.map((item, idx) => rowHtml(item, idx)).join('')}
                ${unmatchedHtml}
            </div>
            <div class="modal-footer">
                <button type="button" class="btn-ui" onclick="document.getElementById('gpsImportModal').classList.remove('active')">Cancelar</button>
                <button type="button" class="btn-ui btn-ui--primary" onclick="window.rpeTracker._confirmGpsImport('${sessionGroupId}')">${Icon.html('device-floppy')}Guardar datos GPS</button>
            </div>
        </div>`;

    this._pendingGpsImport = { sessionGroupId, matched, unmatched };
    modal.classList.add('active');
};

// Misma clave de agrupación "sesión de equipo" que usa showSessionDetail
// (app-sessions.js) para las hermanas ◀ Anterior · Siguiente ▶: mismo
// día + turno + tipo. La reutilizamos aquí para saber, para cada
// jugadora, cuál es SU sesión individual dentro de ese mismo entreno.
RPETracker.prototype._gpsGroupKeyForSession = function(session) {
    return `${String(session.date).slice(0, 10)}_${session.timeOfDay || 'unknown'}_${session.type || 'training'}`;
};

// Busca, dentro del mismo entreno/partido que sessionGroupId (misma
// fecha+turno+tipo), la sesión individual de una jugadora concreta.
RPETracker.prototype._findPlayerSessionInGroup = function(sessionGroupId, playerId) {
    const refSession = (this.sessions || []).find(s => s.id === sessionGroupId);
    if (!refSession) return null;
    const groupKey = this._gpsGroupKeyForSession(refSession);
    return (this.sessions || []).find(s =>
        s.playerId === playerId && this._gpsGroupKeyForSession(s) === groupKey
    ) || null;
};

RPETracker.prototype._confirmGpsImport = function(sessionGroupId) {
    const pending = this._pendingGpsImport;
    if (!pending) return;

    // FIX importación múltiple: antes se guardaba TODO bajo la clave
    // sessionGroupId (el id de UNA sola jugadora), pero el resto de la
    // app lee el GPS de cada jugadora con SU PROPIO session.id. Por eso
    // solo la jugadora cuyo id coincidía con sessionGroupId veía datos.
    // Ahora resolvemos, para cada fila del CSV, la sesión individual
    // real de esa jugadora dentro del mismo entreno (mismo día+turno+
    // tipo) y guardamos ahí. Si una jugadora no tiene sesión ese día
    // (no se le creó RPE), se avisa en vez de perder el dato en silencio.
    const rowsToProcess = [];
    pending.matched.forEach((item, idx) => {
        const sel = document.getElementById(`gpsMatchSelect-${idx}`);
        const playerId = sel ? sel.value : item.player.id;
        if (!playerId) return; // ignorada
        rowsToProcess.push({ playerId, record: item.record });
    });
    pending.unmatched.forEach((rec, idx) => {
        const sel = document.getElementById(`gpsMatchSelect-u${idx}`);
        const playerId = sel ? sel.value : '';
        if (!playerId) return;
        rowsToProcess.push({ playerId, record: rec });
    });

    if (rowsToProcess.length === 0) {
        this.showToast('⚠️ No se guardó ninguna fila', 'warning');
        return;
    }

    if (!this.gpsData) this.gpsData = {};
    const savedPlayerNames = [];
    const skippedPlayerNames = [];

    rowsToProcess.forEach(({ playerId, record }) => {
        const targetSession = this._findPlayerSessionInGroup(sessionGroupId, playerId);
        const player = this.players.find(p => p.id === playerId);
        if (!targetSession) {
            skippedPlayerNames.push(player ? this.playerFullName(player) : playerId);
            return;
        }
        if (!this.gpsData[targetSession.id]) this.gpsData[targetSession.id] = {};
        this.gpsData[targetSession.id][playerId] = record;
        savedPlayerNames.push(player ? this.playerFullName(player) : playerId);
    });

    if (savedPlayerNames.length > 0) {
        this.saveGpsData();
    }

    const modal = document.getElementById('gpsImportModal');
    if (modal) modal.classList.remove('active');
    this._pendingGpsImport = null;

    if (savedPlayerNames.length > 0) {
        this.showToast(`✅ Datos GPS guardados para ${savedPlayerNames.length} jugadora(s)`, 'success');
    }
    if (skippedPlayerNames.length > 0) {
        this.showToast(`⚠️ Sin sesión registrada ese día para: ${skippedPlayerNames.join(', ')}. Créales primero la sesión de RPE y vuelve a importar.`, 'warning');
    }

    // Refrescar la ficha de sesión si sigue abierta
    if (this.currentSessionId && typeof this.showSessionDetail === 'function') {
        this.showSessionDetail(this.currentSessionId);
    }

    // Refrescar la pantalla Carga-GPS si es la que está a la vista: el listener de Firebase ignora
    // a propósito el eco de nuestro propio guardado (_savingGpsData), así que sin esto la tabla y
    // las gráficas no mostraban lo importado hasta recargar la página. Se vuelve a pintar con la
    // misma función que usan las pestañas: conserva pestaña, jugadoras y filtros elegidos.
    if (savedPlayerNames.length > 0 && this.currentView === 'gpsanalytics'
        && typeof this.renderGpsAnalyticsView === 'function') {
        this.renderGpsAnalyticsView();
    }
};

// ========== Renderizado del resumen en la ficha de sesión ==========

// Deriva el "sessionGroupId" de un id de sesión individual. Todas las
// filas guardadas juntas por saveTeamSession() comparten el mismo
// baseId como prefijo (ver app-sessions.js: id = baseId + índice).
// Aquí usamos directamente el id de la sesión como agrupador simple:
// como el GPS se importa desde dentro de la ficha de una sesión
// concreta, basta con usar ese mismo id de sesión como sessionGroupId.
RPETracker.prototype._getGpsForSession = function(session) {
    if (!this.gpsData || !session) return null;
    const group = this.gpsData[session.id];
    if (!group) return null;
    return group[session.playerId] || null;
};

// Genera el HTML del bloque resumen GPS para insertar en showSessionDetail.
// Devuelve '' si no hay datos (no se muestra nada, no rompe el layout).
RPETracker.prototype.renderGpsSummaryBlock = function(session) {
    const gps = this._getGpsForSession(session);
    const importButton = `
        <button type="button" class="btn-ui btn-ui--sm" style="margin-top:8px;"
            onclick="window.rpeTracker.openGpsImportForSession('${session.id}')">${Icon.html('antenna')}${gps ? 'Reimportar' : 'Importar'} datos GPS (Oli)</button>`;

    if (!gps) {
        return `
        <div class="detail-row gps-summary-empty">
            <span class="detail-label">Datos GPS</span>
            <span style="font-style:italic;color:var(--text-faint);">Sin datos importados</span>
        </div>
        ${importButton}`;
    }

    // Oli exporta 0 en RPE cuando no se ha rellenado, no deja la celda
    // vacía de verdad (confirmado con datos reales) — se trata como
    // "sin dato", igual que en gps-injury-signal.js.
    const hasOliRpe = gps.oliRpe !== null && gps.oliRpe !== undefined && gps.oliRpe !== 0;
    const rpeDiff = (hasOliRpe && session.rpe)
        ? Math.abs(session.rpe - gps.oliRpe)
        : null;
    const rpeWarning = rpeDiff !== null && rpeDiff >= 2;

    return `
        <div class="gps-summary-card" style="margin-top:14px;padding:12px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
            <div style="font-weight:600;margin-bottom:8px;color:var(--text-primary);">📡 Datos GPS (Oli Sports)</div>
            <div class="gps-summary-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;font-size:0.9rem;color:var(--text-primary);">
                <div>🏃 Distancia: <strong>${gps.distanceM != null ? Math.round(gps.distanceM) + ' m' : '—'}</strong></div>
                <div>⚡ Vel. máx: <strong>${gps.maxSpeedKmh != null ? gps.maxSpeedKmh + ' km/h' : '—'}</strong></div>
                <div>🔼 Sprints: <strong>${gps.highIntensityRuns != null ? gps.highIntensityRuns : '—'}</strong></div>
                <div>🦘 Saltos: <strong>${gps.jumps != null ? gps.jumps : '—'}</strong></div>
            </div>
            ${hasOliRpe ? `
            <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:0.9rem;color:var(--text-primary);">
                RPE app: <strong>${session.rpe}</strong> &nbsp;·&nbsp; RPE Oli: <strong>${gps.oliRpe}</strong>
                ${rpeWarning ? ' <span style="color:#e67e22;">⚠️ Discrepancia notable</span>' : ''}
            </div>` : ''}
            ${this._renderIioBlock(session)}
        </div>
        ${importButton}`;
};

// Bloque del Índice de Intensidad Objetiva (IIO), comparado con el
// s-RPE que reporta la propia Oli (esfuerzo percibido × duración,
// calculado por ellos). Se muestra solo si hay datos suficientes;
// nunca bloquea ni sustituye el resto del resumen GPS.
RPETracker.prototype._renderIioBlock = function(session) {
    if (typeof this.calculateGpsIntensityIndex !== 'function') return '';
    const iio = this.calculateGpsIntensityIndex(session.playerId, session.id);
    if (!iio) return '';

    const gps = this._getGpsForSession(session);
    // Mismo criterio que en el RPE: Oli exporta 0 cuando no se ha
    // rellenado, no deja la celda vacía de verdad — se trata como
    // "sin dato" (un s-RPE real de 0 no es posible en una sesión
    // registrada, ya que implicaría duración o esfuerzo nulos).
    const srpe = gps && gps.oliSrpe != null && gps.oliSrpe !== 0 ? gps.oliSrpe : null;

    // El IIO es 0-100, el s-RPE de Oli suele ser RPE(0-10) × duración,
    // en una escala distinta. Se muestran ambos valores, no se
    // fusionan — el objetivo es ver si divergen, no crear un tercer
    // número. Como referencia rápida se normaliza el s-RPE contra el
    // máximo histórico de s-RPE de la jugadora, igual criterio que el IIO.
    let srpeNormalized = null;
    if (srpe != null) {
        const history = (this.sessions || [])
            .filter(s => s.playerId === session.playerId)
            .filter(s => new Date(s.date) <= new Date(session.date))
            .map(s => this.gpsData && this.gpsData[s.id] && this.gpsData[s.id][session.playerId] ? this.gpsData[s.id][session.playerId].oliSrpe : null)
            .filter(v => v != null && v !== 0);
        const maxSrpe = history.length > 0 ? Math.max(...history) : srpe;
        srpeNormalized = maxSrpe > 0 ? Math.min(100, Math.round((srpe / maxSrpe) * 100)) : null;
    }

    const diff = srpeNormalized != null ? Math.abs(iio.score - srpeNormalized) : null;
    const warn = diff !== null && diff >= 25; // divergencia notable en escala 0-100

    return `
        <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:0.9rem;color:var(--text-primary);">
            <div style="display:flex;justify-content:space-between;align-items:center;">
                <span>📐 Intensidad objetiva (IIO): <strong>${iio.score}/100</strong> ${iio.confidence === 'preliminar' ? '<span style="font-size:0.75rem;color:var(--text-secondary);">(preliminar, pocas sesiones aún)</span>' : ''}</span>
            </div>
            ${srpeNormalized != null ? `
            <div style="margin-top:4px;">
                vs. s-RPE percibido (normalizado): <strong>${srpeNormalized}/100</strong>
                ${warn ? ' <span style="color:#e67e22;">⚠️ Divergencia notable entre esfuerzo objetivo y percibido</span>' : ''}
            </div>` : ''}
        </div>`;
};
