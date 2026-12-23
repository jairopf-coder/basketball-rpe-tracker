// Basketball RPE Tracker - Injury Management & Return to Play

// ========== INJURY DATA MODEL ==========

class Injury {
    constructor(data) {
        this.id = data.id || Date.now().toString();
        this.playerId = data.playerId;
        this.type = data.type; // 'muscle', 'joint', 'bone', 'other'
        this.location = data.location; // 'ankle', 'knee', 'hamstring', etc.
        this.severity = data.severity; // 'minor', 'moderate', 'severe', 'very_severe'
        this.startDate = data.startDate;
        this.endDate = data.endDate || null; // null if still injured
        this.description = data.description || '';
        this.mechanism = data.mechanism || '';               // Mecanismo lesional (ya se capturaba en el formulario pero no se guardaba)
        this.initialTreatment = data.initialTreatment || '';  // Tratamiento inicial aplicado (idem)
        this.painLevel = (data.painLevel === null || data.painLevel === undefined) ? null : data.painLevel; // Dolor EVA 0-10 (idem)
        this.rtpPhase = data.rtpPhase || 1; // Return to Play phase (1-6)
        this.rtpProgress = data.rtpProgress || 0; // 0-100%
        this.notes = data.notes || '';
        this.missedSessions = data.missedSessions || 0;
        this.status = data.status || 'active'; // 'active', 'recovered', 'recurring'
        this.timeline = data.timeline || this.calculateTimeline(data.severity);
        this.history = data.history || []; // Progress updates
    }
    
    calculateTimeline(severity) {
        // Estimated recovery days by severity
        const timelines = {
            'minor': { min: 3, max: 7 },
            'moderate': { min: 7, max: 21 },
            'severe': { min: 21, max: 90 },
            'very_severe': { min: 90, max: 270 } // Lesiones mayores/quirúrgicas: rotura de Aquiles, LCA, fracturas graves...
        };
        return timelines[severity] || timelines['moderate'];
    }
    
    getDaysInjured() {
        const start = new Date(this.startDate);
        const end = this.endDate ? new Date(this.endDate) : new Date();
        return Math.ceil((end - start) / (1000 * 60 * 60 * 24));
    }
    
}

// ========== RETURN TO PLAY PHASES ==========

const RTP_PHASES = {
    1: {
        name: 'Descanso y Recuperación',
        description: 'Sin actividad. Tratamiento médico y fisioterapia.',
        activities: ['Reposo', 'Fisioterapia', 'Movilidad pasiva'],
        loadRecommendation: { rpe: 0, duration: 0 },
        criteria: {
            summary: 'Sin dolor en reposo',
            minConditions: 2,
            conditions: [
                { id: 'p1c1', label: 'Sin dolor en reposo (EVA = 0)' },
                { id: 'p1c2', label: 'Inflamación/edema controlado' },
                { id: 'p1c3', label: 'Aprobación médica para iniciar movilidad' }
            ]
        }
    },
    2: {
        name: 'Movilidad Activa',
        description: 'Ejercicios de movilidad sin carga.',
        activities: ['Movilidad activa', 'Ejercicios isométricos', 'Bicicleta estática'],
        loadRecommendation: { rpe: 2, duration: 20 },
        criteria: {
            summary: 'Movilidad completa sin dolor',
            minConditions: 3,
            conditions: [
                { id: 'p2c1', label: 'Rango de movimiento completo (ROM ≥ 90% contralateral)' },
                { id: 'p2c2', label: 'Sin dolor en movilidad activa (EVA ≤ 1)' },
                { id: 'p2c3', label: 'Isométricos sin compensación ni dolor' },
                { id: 'p2c4', label: 'Marcha normal sin cojera' }
            ]
        }
    },
    3: {
        name: 'Ejercicios con Carga Progresiva',
        description: 'Introducción de ejercicios con peso corporal.',
        activities: ['Sentadillas', 'Estocadas', 'Trabajo de fuerza básico'],
        loadRecommendation: { rpe: 3, duration: 30 },
        criteria: {
            summary: 'Fuerza >70% miembro sano',
            minConditions: 3,
            conditions: [
                { id: 'p3c1', label: 'Fuerza muscular >70% del miembro contralateral (dinamómetro o test manual)' },
                { id: 'p3c2', label: 'Sentadilla monopodal sin dolor ni compensación' },
                { id: 'p3c3', label: 'Sin dolor durante ni 24h post-ejercicio (EVA ≤ 2)' },
                { id: 'p3c4', label: 'Equilibrio monopodal ≥ 20 segundos' }
            ]
        }
    },
    4: {
        name: 'Ejercicios Específicos del Deporte',
        description: 'Movimientos propios del baloncesto sin contacto.',
        activities: ['Dribling', 'Tiro estático', 'Pases', 'Desplazamientos laterales'],
        loadRecommendation: { rpe: 4, duration: 45 },
        criteria: {
            summary: 'Sin dolor en gestos específicos de baloncesto',
            minConditions: 3,
            conditions: [
                { id: 'p4c1', label: 'Carrera continua 10 min sin dolor ni cojera' },
                { id: 'p4c2', label: 'Cambios de dirección y pivotes sin dolor (EVA = 0)' },
                { id: 'p4c3', label: 'Salto y aterrizaje bilateral sin asimetría visible' },
                { id: 'p4c4', label: 'Dribling y gestos técnicos a velocidad moderada sin molestias' }
            ]
        }
    },
    5: {
        name: 'Entrenamiento Modificado',
        description: 'Participación parcial en entrenamientos del equipo.',
        activities: ['Entrenamiento técnico', 'Juegos reducidos', 'Sin contacto'],
        loadRecommendation: { rpe: 5, duration: 60 },
        criteria: {
            summary: 'Completa sesiones de equipo sin limitaciones funcionales',
            minConditions: 4,
            conditions: [
                { id: 'p5c1', label: 'Completa entrenamiento completo sin restricciones de carga' },
                { id: 'p5c2', label: 'Confianza plena de la jugadora en el gesto lesionado' },
                { id: 'p5c3', label: 'Ratio A:C en zona óptima (0.8–1.3) durante 7 días' },
                { id: 'p5c4', label: 'Sin dolor ni inflamación post-entrenamiento' },
                { id: 'p5c5', label: 'Aval del cuerpo médico para competición' }
            ]
        }
    },
    6: {
        name: 'Retorno Completo',
        description: 'Participación completa sin restricciones.',
        activities: ['Entrenamiento completo', 'Contacto', 'Competición'],
        loadRecommendation: { rpe: 7, duration: 75 },
        criteria: {
            summary: 'Sin dolor, fuerza 100%, confianza total',
            minConditions: 3,
            conditions: [
                { id: 'p6c1', label: 'Sin dolor en ningún gesto deportivo (EVA = 0)' },
                { id: 'p6c2', label: 'Fuerza ≥ 90% miembro contralateral' },
                { id: 'p6c3', label: 'La jugadora se siente lista para competir' }
            ]
        }
    }
};

// ========== INJURY MANAGEMENT SYSTEM ==========

RPETracker.prototype.initializeInjuryManagement = function() {
    this.injuries = this.loadInjuries();
    this.availability = this.loadAvailability();

    // Guard: registrar el listener en tiempo real UNA sola vez. Sin esto,
    // una lesión guardada en un dispositivo nunca llegaba a los demás (mismo
    // bug de sincronización ya diagnosticado y corregido para el plan
    // semanal): este módulo solo leía localStorage al arrancar.
    if (window.firebaseSync && !this._injuriesListenerSet) {
        this._injuriesListenerSet = true;
        window.firebaseSync.onInjuriesChange((updatedInjuries) => {
            // Ignorar el eco del propio write mientras está en vuelo
            if (this._savingInjuries) return;

            this.injuries = (updatedInjuries || []).map(d => new Injury(d));

            this._refreshInjuryHub();
            this._scheduleRender('dashboard');
            if (window._devMode) console.log('🔄 Lesiones actualizadas desde Firebase');
        });
    }

    // Mismo patrón de sincronización para la disponibilidad de jugadoras
    // (calendario de "limitada"/"no disponible"), que hasta ahora solo
    // vivía en localStorage y nunca llegaba a otros dispositivos.
    if (window.firebaseSync && !this._availabilityListenerSet) {
        this._availabilityListenerSet = true;
        window.firebaseSync.onAvailabilityChange((updatedAvailability) => {
            if (this._savingAvailability) return;

            if (updatedAvailability === null) {
                // El nodo no existe aún en Firebase: es la primera vez que
                // este dispositivo sincroniza. Empujamos lo que ya
                // tuviéramos en local para no perder disponibilidad
                // registrada antes de este arreglo.
                if (this.availability && Object.keys(this.availability).length > 0) {
                    this.saveAvailability();
                }
                return;
            }

            this.availability = updatedAvailability || {};

            this._refreshInjuryHub();
            this._scheduleRender('dashboard');
            if (window._devMode) console.log('🔄 Disponibilidad actualizada desde Firebase');
        });
    }
};

// Datos llegados de otro dispositivo: repinta Lesiones solo si está a la vista.
RPETracker.prototype._refreshInjuryHub = function() {
    if (this.currentView === 'injury') this.renderInjuryHub?.();
};

RPETracker.prototype.loadInjuries = function() {
    // Seed inmediato desde localStorage para render inicial sin esperar Firebase.
    // El listener registrado en initializeInjuryManagement() se encarga de
    // traer después el estado real desde Firebase (incluyendo lesiones
    // guardadas desde otros dispositivos).
    const stored = localStorage.getItem('basketballInjuries');
    if (!stored) return [];

    const data = JSON.parse(stored);
    return data.map(d => new Injury(d));
};

RPETracker.prototype.saveInjuries = function() {
    if (window.firebaseSync) {
        // Evita que el listener reactivo sobreescriba el estado local
        // mientras este write está en vuelo.
        this._savingInjuries = true;
        window.firebaseSync.saveInjuries(this.injuries).finally(() => {
            this._savingInjuries = false;
        });
    } else {
        localStorage.setItem('basketballInjuries', JSON.stringify(this.injuries));
    }
};

RPETracker.prototype.loadAvailability = function() {
    // Seed inmediato desde localStorage; el listener registrado en
    // initializeInjuryManagement() trae después el estado real de Firebase.
    const stored = localStorage.getItem('basketballAvailability');
    return stored ? JSON.parse(stored) : {};
};

RPETracker.prototype.saveAvailability = function() {
    if (window.firebaseSync) {
        this._savingAvailability = true;
        window.firebaseSync.saveAvailability(this.availability).finally(() => {
            this._savingAvailability = false;
        });
    } else {
        localStorage.setItem('basketballAvailability', JSON.stringify(this.availability));
    }
};

// ========== PARTICIPACIÓN EN EL TRABAJO DE EQUIPO ==========
//
// Cómo participa una jugadora en la dinámica del grupo en una FECHA (YYYY-MM-DD):
//   'out'     → no entrena con el grupo (lesión en fases 1-4, marcada "no disponible", o ya de baja
//               en el equipo desde el día siguiente a su último día).
//               No debe contar en medias de carga ni en comparaciones con el plan.
//   'partial' → participa con limitaciones (lesión en fase 5, o marcada "limitada"). SÍ cuenta.
//   'full'    → participa con normalidad.
// Se calcula con las fechas de la lesión y la fase que tenía ESE día (historial),
// no con el estado de hoy, así las semanas pasadas siguen siendo correctas.
// El wellness NO usa esta función: cuenta para todas las jugadoras (también las ausentes).
// 'Ausente' (selección, acto del club, examen, día libre…) cuenta como 'out' para la carga y el RPE.
RPETracker.prototype.getPlayerParticipation = function(playerId, dateISO) {
    const day = String(dateISO || toLocalISODate(new Date())).slice(0, 10);

    // 0) Ya de baja en el equipo ese día (ver isPlayerActiveOn en app-players.js)
    const owner = (this.players || []).find(p => p.id === playerId);
    if (owner && typeof this.isPlayerActiveOn === 'function' && !this.isPlayerActiveOn(owner, day)) return 'out';

    let result = 'full';
    const raise = level => { if (level === 'out' || (level === 'partial' && result === 'full')) result = level; };

    // 1) Disponibilidad marcada a mano para ese día
    const mark = this.availability && this.availability[playerId] ? this.availability[playerId][day] : null;
    if (mark === 'unavailable' || isAbsentMark(mark)) raise('out');
    else if (mark === 'limited') raise('partial');

    // 2) Lesiones vigentes ese día
    (this.injuries || []).forEach(inj => {
        if (!inj || inj.playerId !== playerId) return;
        const start = inj.startDate ? String(inj.startDate).slice(0, 10) : null;
        if (start && day < start) return;
        if (inj.status === 'recovered') {
            if (!start || !inj.endDate || day >= String(inj.endDate).slice(0, 10)) return;
        } else if (inj.status !== 'active') {
            return; // otros estados no cambian el comportamiento actual de la app
        }
        const phase = this._injuryPhaseOn(inj, day);
        if (phase <= 4) raise('out');
        else if (phase === 5) raise('partial');
    });
    return result;
};

// Fase de Return to Play que tenía una lesión en una fecha. Sin historial usa la
// fase actual; con historial, la última registrada hasta ese día (antes de la
// primera actualización, la fase 1).
RPETracker.prototype._injuryPhaseOn = function(inj, day) {
    const hist = (inj.history || [])
        .filter(h => h && h.date && h.phase)
        .map(h => ({ d: String(h.date).slice(0, 10), phase: parseInt(h.phase) || 1 }))
        .sort((a, b) => a.d.localeCompare(b.d));
    if (!hist.length) return parseInt(inj.rtpPhase) || 1;
    let phase = 1;
    hist.forEach(h => { if (h.d <= day) phase = h.phase; });
    return phase;
};

// ¿Esta sesión cuenta como trabajo de EQUIPO? No cuenta si la jugadora estaba fuera del grupo
// ese día (lesión en fases 1-4 o no disponible): suele ser readaptación o trabajo individual.
// Esas sesiones se conservan en su ficha y su historial, pero no entran en medias ni totales
// de equipo (RPE medio del día, carga del equipo, comparación con el plan...).
RPETracker.prototype.isTeamSession = function(s) {
    if (!s || !s.playerId || !s.date) return true;
    return this.getPlayerParticipation(s.playerId, String(s.date).slice(0, 10)) !== 'out';
};

// Lista de sesiones sin las que no cuentan como trabajo de equipo (ver isTeamSession).
// Sin lesiones ni marcas de disponibilidad devuelve la misma lista, sin recorrerla.
RPETracker.prototype.getTeamSessions = function(sessions) {
    const list = sessions || this.sessions || [];
    const hasMarks = this.availability && Object.keys(this.availability).length > 0;
    if (!(this.injuries && this.injuries.length) && !hasMarks) return list;
    const memo = new Map();   // una comprobación por jugadora y día, no por sesión
    return list.filter(s => {
        if (!s || !s.playerId || !s.date) return true;
        const key = s.playerId + '|' + String(s.date).slice(0, 10);
        let out = memo.get(key);
        if (out === undefined) { out = !this.isTeamSession(s); memo.set(key, out); }
        return !out;
    });
};

// Jugadoras de la plantilla que participan en el trabajo de equipo en una fecha.
RPETracker.prototype.getParticipatingPlayers = function(dateISO) {
    return this.getPlayersActiveOn(dateISO).filter(p => this.getPlayerParticipation(p.id, dateISO) !== 'out');
};

// ========== AUSENCIAS (selección, club, estudios, día libre…) ==========
//
// Una jugadora ausente no entrena ese día por un motivo que no es una lesión. Se guarda en
// `availability` como una marca más: 'absent' o 'absent:<motivo>' (p. ej. 'absent:seleccion').
// Para la carga y el RPE cuenta como 'out' (ver getPlayerParticipation); el wellness NO cambia.
const ABSENCE_REASONS = {
    seleccion: 'Selección',
    club: 'Acto del club',
    estudios: 'Estudios',
    libre: 'Día libre',
    otro: 'Otro'
};
const MAX_ABSENCE_DAYS = 90;   // tope de una sola vez: evita un año mal escrito que marque media temporada

function isAbsentMark(mark) {
    return typeof mark === 'string' && (mark === 'absent' || mark.indexOf('absent:') === 0);
}

// Suma n días (puede ser negativo) a una fecha YYYY-MM-DD, en día local.
function _absenceAddDays(iso, n) {
    const p = String(iso).slice(0, 10).split('-').map(Number);
    return toLocalISODate(new Date(p[0], p[1] - 1, p[2] + n));
}

function _absenceIsISO(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
        && _absenceAddDays(s, 0) === s;   // descarta fechas imposibles como 2026-02-31
}

// null si no está ausente ese día; si lo está: { reason: clave|null, label: texto }
RPETracker.prototype.getAbsenceOn = function(playerId, dateISO) {
    const day = String(dateISO || toLocalISODate(new Date())).slice(0, 10);
    const mark = this.availability && this.availability[playerId] ? this.availability[playerId][day] : null;
    if (!isAbsentMark(mark)) return null;
    const key = mark.indexOf(':') > -1 ? mark.slice(mark.indexOf(':') + 1) : '';
    return { reason: key || null, label: ABSENCE_REASONS[key] || 'Ausente' };
};

// Marca como ausente desde `fromISO` hasta `toISO` (ambos incluidos).
// Los días en que ya tiene una sesión guardada no se marcan (ese día sí hay datos).
// Devuelve { ok, marked, skipped } o { ok:false, error }.
RPETracker.prototype.setAbsence = function(playerId, fromISO, toISO, reasonKey) {
    if (!(this.players || []).some(p => p.id === playerId)) return { ok: false, error: 'Jugadora no encontrada' };
    if (!_absenceIsISO(fromISO) || !_absenceIsISO(toISO)) return { ok: false, error: 'Fecha no válida' };
    if (toISO < fromISO) return { ok: false, error: 'La fecha de vuelta no puede ser anterior al primer día' };
    const days = [];
    for (let d = fromISO; d <= toISO; d = _absenceAddDays(d, 1)) {
        days.push(d);
        if (days.length > MAX_ABSENCE_DAYS) return { ok: false, error: `Máximo ${MAX_ABSENCE_DAYS} días de una vez` };
    }
    const withData = new Set((this.sessions || [])
        .filter(s => s && s.playerId === playerId && s.date)
        .map(s => String(s.date).slice(0, 10)));
    const value = ABSENCE_REASONS[reasonKey] ? 'absent:' + reasonKey : 'absent';
    if (!this.availability) this.availability = {};
    if (!this.availability[playerId]) this.availability[playerId] = {};
    let marked = 0, skipped = 0;
    days.forEach(d => {
        if (withData.has(d)) { skipped++; return; }
        this.availability[playerId][d] = value;
        marked++;
    });
    if (marked > 0) this.saveAvailability();
    return { ok: true, marked, skipped };
};

// Quita la ausencia de `fromISO` y de los días seguidos que sigan ausentes (hasta el primer día libre).
RPETracker.prototype.clearAbsenceFrom = function(playerId, fromISO) {
    const marks = this.availability && this.availability[playerId];
    if (!marks || !_absenceIsISO(fromISO)) return 0;
    let removed = 0;
    for (let d = fromISO; isAbsentMark(marks[d]); d = _absenceAddDays(d, 1)) { delete marks[d]; removed++; }
    if (removed > 0) this.saveAvailability();
    return removed;
};

// Al guardar una sesión: quien ha entrenado ese día no estaba ausente. Solo se quita ESE día;
// una ausencia futura ya anunciada (p. ej. un examen del viernes) se mantiene.
RPETracker.prototype.clearAbsenceOn = function(playerIds, dayISO) {
    const day = String(dayISO || '').slice(0, 10);
    let removed = 0;
    (playerIds || []).forEach(pid => {
        const marks = this.availability && this.availability[pid];
        if (marks && isAbsentMark(marks[day])) { delete marks[day]; removed++; }
    });
    if (removed > 0) this.saveAvailability();
    return removed;
};

// ========== ADD/EDIT INJURY ==========

RPETracker.prototype.openAddInjuryModal = function(playerId = null) {
    const modal = document.createElement('div');
    modal.className = 'modal active';
    
    const playerOptions = this.playerOptionsHtml(p => 
        `<option value="${p.id}" ${p.id === playerId ? 'selected' : ''}>${esc(this.playerDisplayName(p))}${p.number ? ` #${esc(p.number)}` : ''}</option>`
    );
    
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>🏥 Registrar Lesión</h2>
                <button onclick="this.closest('.modal').remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <form id="injuryForm" style="display:flex;flex-direction:column;flex:1;min-height:0">
                <div class="modal-body" style="padding: 1.5rem">
                <div class="form-group">
                    <label>👤 Jugadora</label>
                    <select id="injuryPlayerId" required>
                        <option value="">Selecciona jugadora</option>
                        ${playerOptions}
                    </select>
                </div>
                
                <div class="form-group">
                    <label>🩹 Tipo de Lesión</label>
                    <select id="injuryType" required>
                        <option value="muscle">Muscular</option>
                        <option value="joint">Articular</option>
                        <option value="bone">Ósea</option>
                        <option value="tendon">Tendón/Ligamento</option>
                        <option value="other">Otra</option>
                    </select>
                </div>
                
                <div class="form-group">
                    <label>📍 Localización</label>
                    <select id="injuryLocation" required>
                        <option value="ankle">Tobillo</option>
                        <option value="knee">Rodilla</option>
                        <option value="hamstring">Isquiotibiales</option>
                        <option value="quadriceps">Cuádriceps</option>
                        <option value="calf">Gemelos</option>
                        <option value="groin">Ingle</option>
                        <option value="back">Espalda</option>
                        <option value="shoulder">Hombro</option>
                        <option value="wrist">Muñeca</option>
                        <option value="finger">Dedos</option>
                        <option value="other">Otra</option>
                    </select>
                </div>
                
                <div class="form-group">
                    <label>⚠️ Severidad</label>
                    <select id="injurySeverity" required onchange="window.rpeTracker?.updateInjuryTimeline()">
                        <option value="minor">Leve (3-7 días)</option>
                        <option value="moderate">Moderada (1-3 semanas)</option>
                        <option value="severe">Grave (3-12 semanas)</option>
                        <option value="very_severe">Muy grave (3-9 meses, quirúrgica)</option>
                    </select>
                </div>
                
                <div class="form-group">
                    <label>📅 Fecha de Lesión</label>
                    <input type="date" id="injuryStartDate" required>
                </div>
                
                <div class="form-group">
                    <label>📝 Descripción</label>
                    <textarea id="injuryDescription" rows="2" placeholder="Describe cómo ocurrió la lesión..."></textarea>
                </div>

                <div class="form-group">
                    <label>⚡ Mecanismo lesional</label>
                    <select id="injuryMechanism">
                        <option value="">Sin especificar</option>
                        <option value="Contacto">Contacto (choque/caída)</option>
                        <option value="Sobreuso">Sobreuso / carga acumulada</option>
                        <option value="Fatiga">Fatiga muscular</option>
                        <option value="Reglamentario">Falta reglamentaria</option>
                        <option value="Gesto técnico">Gesto técnico / torsión</option>
                        <option value="Otro">Otro</option>
                    </select>
                </div>

                <div class="form-group">
                    <label>🩹 Tratamiento inicial aplicado</label>
                    <input type="text" id="injuryInitialTreatment" placeholder="p.ej. Hielo 20min, vendaje funcional...">
                </div>

                <div class="form-group">
                    <label>😣 Dolor inicial (EVA): <strong id="injuryPainDisplay">5</strong>/10</label>
                    <input type="range" id="injuryPainLevel" min="0" max="10" value="5"
                           oninput="document.getElementById('injuryPainDisplay').textContent=this.value"
                           style="width:100%;margin-top:0.25rem">
                    <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--text-muted)">
                        <span>Sin dolor</span><span>Máximo</span>
                    </div>
                </div>

                <div id="injuryTimeline" style="background:var(--bg-subtle);padding:0.6rem 1rem;border-radius:8px;margin-top:0.5rem;font-size:0.88rem">
                    <strong>Tiempo estimado:</strong> <span id="timelineText">3-7 días</span>
                </div>
                </div><!-- /modal-body -->

                <div class="modal-footer">
                    <button type="button" onclick="this.closest('.modal').remove()" class="btn-ui">Cancelar</button>
                    <button type="submit" class="btn-ui btn-ui--primary">${Icon.html('device-floppy')}Guardar lesión</button>
                </div>
            </form>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // Set today as default
    document.getElementById('injuryStartDate').valueAsDate = new Date();
    
    // Form submit
    document.getElementById('injuryForm').addEventListener('submit', (e) => {
        e.preventDefault();
        this.saveNewInjury();
        modal.remove();
    });
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
};

RPETracker.prototype.updateInjuryTimeline = function() {
    const severity = document.getElementById('injurySeverity').value;
    const timelines = {
        'minor': '3-7 días',
        'moderate': '1-3 semanas (7-21 días)',
        'severe': '3-12 semanas (21-90 días)',
        'very_severe': '3-9 meses (90-270 días)'
    };
    
    document.getElementById('timelineText').textContent = timelines[severity] || '1-3 semanas';
};

// ========== EDITAR LESIÓN EXISTENTE ==========
// Modal independiente del de "Nueva lesión" (IDs de campo distintos con prefijo "edit")
// para que nunca puedan chocar si por lo que sea ambos modales llegaran a coexistir en el DOM.

RPETracker.prototype.editInjuryModal = function(injuryId) {
    const injury = this.injuries.find(i => i.id === injuryId);
    if (!injury) {
        if (typeof AppAlert !== 'undefined') AppAlert.show('❌ Lesión no encontrada');
        else alert('❌ Lesión no encontrada');
        return;
    }

    const modal = document.createElement('div');
    modal.className = 'modal active';

    const playerOptions = this.playerOptionsHtml(p =>
        `<option value="${p.id}" ${p.id === injury.playerId ? 'selected' : ''}>${esc(this.playerDisplayName(p))}${p.number ? ` #${p.number}` : ''}</option>`
    );

    const typeOptions = { muscle: 'Muscular', joint: 'Articular', bone: 'Ósea', tendon: 'Tendón/Ligamento', other: 'Otra' };
    const locationOptions = { ankle: 'Tobillo', knee: 'Rodilla', hamstring: 'Isquiotibiales', quadriceps: 'Cuádriceps', calf: 'Gemelos', groin: 'Ingle', back: 'Espalda', shoulder: 'Hombro', wrist: 'Muñeca', finger: 'Dedos', other: 'Otra' };
    const severityOptions = { minor: 'Leve (3-7 días)', moderate: 'Moderada (1-3 semanas)', severe: 'Grave (3-12 semanas)', very_severe: 'Muy grave (3-9 meses, quirúrgica)' };
    const mechanismOptions = ['Contacto', 'Sobreuso', 'Fatiga', 'Reglamentario', 'Gesto técnico', 'Otro'];

    const buildSelect = (id, options, current, onchange) => `
        <select id="${id}" required ${onchange ? `onchange="${onchange}"` : ''}>
            ${Object.entries(options).map(([val, label]) =>
                `<option value="${val}" ${val === current ? 'selected' : ''}>${label}</option>`
            ).join('')}
        </select>`;

    const painLevel = injury.painLevel != null ? injury.painLevel : 5;

    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2>✏️ Editar Lesión</h2>
                <button onclick="this.closest('.modal').remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <form id="editInjuryForm" style="display:flex;flex-direction:column;flex:1;min-height:0">
                <div class="modal-body" style="padding: 1.5rem">
                <div class="form-group">
                    <label>👤 Jugadora</label>
                    <select id="editInjuryPlayerId" required>
                        ${playerOptions}
                    </select>
                </div>

                <div class="form-group">
                    <label>🩹 Tipo de Lesión</label>
                    ${buildSelect('editInjuryType', typeOptions, injury.type)}
                </div>

                <div class="form-group">
                    <label>📍 Localización</label>
                    ${buildSelect('editInjuryLocation', locationOptions, injury.location)}
                </div>

                <div class="form-group">
                    <label>⚠️ Severidad</label>
                    ${buildSelect('editInjurySeverity', severityOptions, injury.severity, "window.rpeTracker?.updateEditInjuryTimeline()")}
                </div>

                <div class="form-group">
                    <label>📅 Fecha de Lesión</label>
                    <input type="date" id="editInjuryStartDate" value="${esc(injury.startDate || '')}" required>
                </div>

                <div class="form-group">
                    <label>📝 Descripción</label>
                    <textarea id="editInjuryDescription" rows="2" placeholder="Describe cómo ocurrió la lesión...">${esc(injury.description || '')}</textarea>
                </div>

                <div class="form-group">
                    <label>⚡ Mecanismo lesional</label>
                    <select id="editInjuryMechanism">
                        <option value="" ${!injury.mechanism ? 'selected' : ''}>Sin especificar</option>
                        ${mechanismOptions.map(m => `<option value="${m}" ${injury.mechanism === m ? 'selected' : ''}>${m}${m === 'Contacto' ? ' (choque/caída)' : m === 'Sobreuso' ? ' / carga acumulada' : m === 'Fatiga' ? ' muscular' : m === 'Reglamentario' ? '' : m === 'Gesto técnico' ? ' / torsión' : ''}</option>`).join('')}
                    </select>
                </div>

                <div class="form-group">
                    <label>🩹 Tratamiento inicial aplicado</label>
                    <input type="text" id="editInjuryInitialTreatment" value="${esc(injury.initialTreatment || '')}" placeholder="p.ej. Hielo 20min, vendaje funcional...">
                </div>

                <div class="form-group">
                    <label>😣 Dolor inicial (EVA): <strong id="editInjuryPainDisplay">${painLevel}</strong>/10</label>
                    <input type="range" id="editInjuryPainLevel" min="0" max="10" value="${painLevel}"
                           oninput="document.getElementById('editInjuryPainDisplay').textContent=this.value"
                           style="width:100%;margin-top:0.25rem">
                    <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--text-muted)">
                        <span>Sin dolor</span><span>Máximo</span>
                    </div>
                </div>

                <div id="editInjuryTimeline" style="background:var(--bg-subtle);padding:0.6rem 1rem;border-radius:8px;margin-top:0.5rem;font-size:0.88rem">
                    <strong>Tiempo estimado:</strong> <span id="editTimelineText">—</span>
                </div>
                </div><!-- /modal-body -->

                <div class="modal-footer">
                    <button type="button" onclick="this.closest('.modal').remove()" class="btn-ui">Cancelar</button>
                    <button type="submit" class="btn-ui btn-ui--primary">${Icon.html('device-floppy')}Guardar cambios</button>
                </div>
            </form>
        </div>
    `;

    document.body.appendChild(modal);

    this.updateEditInjuryTimeline();

    document.getElementById('editInjuryForm').addEventListener('submit', (e) => {
        e.preventDefault();
        this.saveEditedInjury(injuryId);
        modal.remove();
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
};

RPETracker.prototype.updateEditInjuryTimeline = function() {
    const severity = document.getElementById('editInjurySeverity')?.value;
    const timelines = {
        'minor': '3-7 días',
        'moderate': '1-3 semanas (7-21 días)',
        'severe': '3-12 semanas (21-90 días)',
        'very_severe': '3-9 meses (90-270 días)'
    };
    const el = document.getElementById('editTimelineText');
    if (el) el.textContent = timelines[severity] || '1-3 semanas';
};

RPETracker.prototype.saveEditedInjury = function(injuryId) {
    const injury = this.injuries.find(i => i.id === injuryId);
    if (!injury) return;

    // Solo se actualizan los campos del formulario de edición.
    // rtpPhase, rtpProgress, status, endDate, history y id NO se tocan aquí:
    // esos los gestionan "Actualizar RTP" y "Dar de alta", para no pisar ese progreso.
    injury.playerId = document.getElementById('editInjuryPlayerId').value;
    injury.type = document.getElementById('editInjuryType').value;
    injury.location = document.getElementById('editInjuryLocation').value;
    injury.severity = document.getElementById('editInjurySeverity').value;
    injury.startDate = document.getElementById('editInjuryStartDate').value;
    injury.description = document.getElementById('editInjuryDescription').value;
    injury.mechanism = document.getElementById('editInjuryMechanism')?.value || '';
    injury.initialTreatment = document.getElementById('editInjuryInitialTreatment')?.value || '';
    injury.painLevel = parseInt(document.getElementById('editInjuryPainLevel')?.value);
    if (isNaN(injury.painLevel)) injury.painLevel = null;
    // El tiempo estimado de recuperación depende de la severidad; se recalcula si ha cambiado.
    injury.timeline = injury.calculateTimeline(injury.severity);

    this.saveInjuries();
    this.renderInjuryHub?.();
    this.showToast('✏️ Lesión actualizada');
};

RPETracker.prototype.saveNewInjury = function() {
    const injury = new Injury({
        playerId: document.getElementById('injuryPlayerId').value,
        type: document.getElementById('injuryType').value,
        location: document.getElementById('injuryLocation').value,
        severity: document.getElementById('injurySeverity').value,
        startDate: document.getElementById('injuryStartDate').value,
        description: document.getElementById('injuryDescription').value,
        mechanism: document.getElementById('injuryMechanism')?.value || '',
        initialTreatment: document.getElementById('injuryInitialTreatment')?.value || '',
        painLevel: parseInt(document.getElementById('injuryPainLevel')?.value) || null
    });
    
    this.injuries.push(injury);
    this.saveInjuries();
    this.renderInjuryHub?.();
    this.showToast('🏥 Lesión registrada');
};

// ========== INJURY DASHBOARD ==========

// ========== RENDER INJURY CARD ==========

// ========== RENDER COMPACT INJURY CARD ==========

// Continue in next file...


// ========== PRE/POST INJURY COMPARISON ==========
