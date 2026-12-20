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
    
    getExpectedReturn() {
        if (this.endDate) return null;
        
        const start = new Date(this.startDate);
        const expectedDays = this.timeline.max;
        const returnDate = new Date(start);
        returnDate.setDate(returnDate.getDate() + expectedDays);
        return returnDate;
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

// ---- A:C chart data for 4 weeks prior to injury date ----
RPETracker.prototype._getACDataForInjury = function(injury) {
    const MATCH_MULT = RPETracker.MATCH_LOAD_MULTIPLIER || 1.5;
    const injuryDate = new Date(injury.startDate);
    injuryDate.setHours(0, 0, 0, 0);

    const playerSessions = (this.sessions || [])
        .filter(s => s.playerId === injury.playerId)
        .map(s => ({
            ...s,
            date: new Date(s.date),
            load: (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? MATCH_MULT : 1)
        }))
        .filter(s => s.date <= injuryDate);

    const lambdaAcute   = 2 / (7 + 1);
    const lambdaChronic = 2 / (28 + 1);

    // Seed from all available history before injury
    const allLoads = playerSessions.map(s => s.load);
    const seedLoad = allLoads.length > 0 ? allLoads.reduce((a, b) => a + b, 0) / allLoads.length : 0;
    let ewmaAcute   = seedLoad;
    let ewmaChronic = seedLoad;

    // Walk day by day over the 28 days before injury (+ seed 28 more days for chronic warmup)
    const WARMUP_DAYS = 28;
    const WINDOW_DAYS = 28; // 4 weeks to display
    const labels = [];
    const ratioData = [];
    const sessionDays = []; // indices with real sessions

    for (let i = WARMUP_DAYS + WINDOW_DAYS; i >= 0; i--) {
        const d = new Date(injuryDate);
        d.setDate(injuryDate.getDate() - i);
        d.setHours(0, 0, 0, 0);

        const dailySessions = playerSessions.filter(s => {
            const sd = new Date(s.date); sd.setHours(0, 0, 0, 0);
            return sd.getTime() === d.getTime();
        });
        const dailyLoad = dailySessions.reduce((sum, s) => sum + s.load, 0);

        ewmaAcute   = (lambdaAcute   * dailyLoad) + ((1 - lambdaAcute)   * ewmaAcute);
        ewmaChronic = (lambdaChronic * dailyLoad) + ((1 - lambdaChronic) * ewmaChronic);
        const ratio = ewmaChronic > 0 ? ewmaAcute / ewmaChronic : 0;

        // Only collect display window (last WINDOW_DAYS)
        if (i <= WINDOW_DAYS) {
            labels.push(`${d.getDate()}/${d.getMonth() + 1}`);
            ratioData.push(parseFloat(ratio.toFixed(3)));
            if (dailySessions.length > 0) sessionDays.push(labels.length - 1);
        }
    }

    // Check minimum data requirement
    const sessionsInWindow = playerSessions.filter(s => {
        const sd = new Date(s.date); sd.setHours(0, 0, 0, 0);
        const windowStart = new Date(injuryDate); windowStart.setDate(injuryDate.getDate() - WINDOW_DAYS);
        return sd >= windowStart && sd <= injuryDate;
    });

    return { labels, ratioData, sessionDays, sessionsInWindow: sessionsInWindow.length };
};

RPETracker.prototype._renderInjuryACChart = function(injury) {
    const canvasId = `acInjuryChart_${injury.id}`;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const { labels, ratioData, sessionDays, sessionsInWindow } = this._getACDataForInjury(injury);
    if (sessionsInWindow < 3) return; // not enough data — placeholder already shown

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
    const textColor = isDark ? '#aaa' : '#666';
    const sevColors = { minor: '#4caf50', moderate: '#ff9800', severe: '#f44336', very_severe: '#7b1fa2' };
    const lineColor = sevColors[injury.severity] || '#ff6600';

    const zonePlugin = {
        id: 'injuryACZones',
        beforeDraw(chart) {
            const { ctx, chartArea: ca, scales: { y } } = chart;
            if (!ca) return;
            const dark = document.documentElement.getAttribute('data-theme') === 'dark';
            const zones = [
                { min: 0,   max: 0.8, color: dark ? 'rgba(30,120,220,0.18)' : 'rgba(21,101,192,0.10)' },
                { min: 0.8, max: 1.3, color: dark ? 'rgba(34,168,97,0.18)'  : 'rgba(76,175,80,0.12)'  },
                { min: 1.3, max: 1.5, color: dark ? 'rgba(245,166,35,0.22)' : 'rgba(255,152,0,0.16)'  },
                { min: 1.5, max: 3.0, color: dark ? 'rgba(229,57,53,0.20)'  : 'rgba(244,67,54,0.12)'  },
            ];
            ctx.save();
            zones.forEach(z => {
                const yTop    = y.getPixelForValue(z.max);
                const yBottom = y.getPixelForValue(z.min);
                const top    = Math.max(yTop, ca.top);
                const bottom = Math.min(yBottom, ca.bottom);
                if (bottom <= top) return;
                ctx.fillStyle = z.color;
                ctx.fillRect(ca.left, top, ca.width, bottom - top);
            });
            // Threshold lines
            [0.8, 1.3, 1.5].forEach(v => {
                const yLine = y.getPixelForValue(v);
                if (yLine < ca.top || yLine > ca.bottom) return;
                ctx.strokeStyle = dark ? 'rgba(255,255,255,0.20)' : 'rgba(0,0,0,0.18)';
                ctx.lineWidth = 1;
                ctx.setLineDash([4, 3]);
                ctx.beginPath(); ctx.moveTo(ca.left, yLine); ctx.lineTo(ca.right, yLine); ctx.stroke();
                ctx.setLineDash([]);
            });
            // Injury marker — last day vertical line
            const lastX = ca.right;
            ctx.strokeStyle = dark ? 'rgba(244,67,54,0.70)' : 'rgba(244,67,54,0.60)';
            ctx.lineWidth = 2;
            ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(lastX, ca.top); ctx.lineTo(lastX, ca.bottom); ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 9px system-ui';
            ctx.fillStyle = dark ? 'rgba(255,100,100,0.85)' : 'rgba(200,30,30,0.75)';
            ctx.textAlign = 'right';
            ctx.fillText('🏥 lesión', lastX - 3, ca.top + 11);
            ctx.restore();
        }
    };

    if (canvas._chartInstance) canvas._chartInstance.destroy();
    canvas._chartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        plugins: [zonePlugin],
        data: {
            labels,
            datasets: [{
                label: 'Ratio A:C',
                data: ratioData,
                borderColor: lineColor,
                backgroundColor: 'transparent',
                fill: false,
                tension: 0.35,
                pointRadius: (ctx) => sessionDays.includes(ctx.dataIndex) ? 3 : 0,
                pointHoverRadius: 5,
                pointBackgroundColor: lineColor,
                borderWidth: 2,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `A:C ${ctx.parsed.y.toFixed(2)}`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: textColor, font: { size: 9 }, maxTicksLimit: 7 },
                    grid: { color: gridColor }
                },
                y: {
                    min: 0,
                    max: 2.2,
                    ticks: { color: textColor, font: { size: 9 }, stepSize: 0.5 },
                    grid: { color: gridColor }
                }
            }
        }
    });
};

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

            if (document.getElementById('injuryManagementView') && typeof this.renderInjuryManagement === 'function') {
                this.renderInjuryManagement();
            }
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

            if (document.getElementById('injuryManagementView') && typeof this.renderInjuryManagement === 'function') {
                this.renderInjuryManagement();
            }
            this._scheduleRender('dashboard');
            if (window._devMode) console.log('🔄 Disponibilidad actualizada desde Firebase');
        });
    }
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
    if (typeof this.renderInjuryHub === 'function') {
        this.renderInjuryHub();
    } else if (typeof this.renderInjuryManagement === 'function') {
        this.renderInjuryManagement();
    }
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
    // La vista de lesiones activa es el "hub" (weekplan-medical.js); refrescamos esa.
    // Fallback al render clásico solo si el hub no está disponible.
    if (typeof this.renderInjuryHub === 'function') {
        this.renderInjuryHub();
    } else if (typeof this.renderInjuryManagement === 'function') {
        this.renderInjuryManagement();
    }
    this.showToast('🏥 Lesión registrada');
};

// ========== INJURY DASHBOARD ==========

RPETracker.prototype.renderInjuryManagement = function() {
    const container = document.getElementById('injuryManagementView');
    if (!container) return;

    const activeInjuries    = this.injuries.filter(i => i.status === 'active');
    const recoveredInjuries = this.injuries.filter(i => i.status === 'recovered');
    const totalMissed = this.injuries.reduce((s, i) => s + (i.missedSessions || 0), 0);
    const tab = this._injuryTab || 'activas';

    const statsBar = `
        <div class="inj-stats-bar">
            <div class="inj-stat"><span class="inj-stat-val" style="color:#f44336">${activeInjuries.length}</span><span class="inj-stat-lbl">Activas</span></div>
            <div class="inj-stat"><span class="inj-stat-val" style="color:#ff9800">${totalMissed}</span><span class="inj-stat-lbl">Sesiones perdidas</span></div>
            <div class="inj-stat"><span class="inj-stat-val" style="color:#4caf50">${recoveredInjuries.length}</span><span class="inj-stat-lbl">Recuperadas</span></div>
            <div class="inj-stat"><span class="inj-stat-val" style="color:var(--primary)">${this.injuries.length}</span><span class="inj-stat-lbl">Total</span></div>
        </div>`;

    const tabBar = `
        <div class="inj-tabs">
            <button class="inj-tab${tab==='activas'?' active':''}" onclick="window.rpeTracker?._setInjuryTab('activas')">
                🏥 Activas${activeInjuries.length ? ` <span class="inj-tab-badge">${activeInjuries.length}</span>` : ''}
            </button>
            <button class="inj-tab${tab==='historial'?' active':''}" onclick="window.rpeTracker?._setInjuryTab('historial')">
                📋 Historial
            </button>
            <button class="inj-tab${tab==='disponibilidad'?' active':''}" onclick="window.rpeTracker?._setInjuryTab('disponibilidad')">
                📅 Disponibilidad
            </button>
            <button class="inj-tab${tab==='notas'?' active':''}" onclick="window.rpeTracker?._setInjuryTab('notas')">
                📓 Notas
            </button>
        </div>`;

    let tabContent = '';
    if (tab === 'activas') {
        tabContent = activeInjuries.length === 0
            ? '<div class="inj-empty">✅ Ninguna jugadora lesionada actualmente</div>'
            : activeInjuries.map(inj => this.renderInjuryCard(inj)).join('');
    } else if (tab === 'historial') {
        tabContent = recoveredInjuries.length === 0
            ? '<div class="inj-empty">Sin lesiones recuperadas registradas</div>'
            : `<div class="inj-history-grid">${recoveredInjuries.map(inj => this.renderCompactInjuryCard(inj)).join('')}</div>`;
    } else if (tab === 'disponibilidad') {
        tabContent = this.renderAvailabilityTable();
    } else if (tab === 'notas') {
        tabContent = '<div id="clinicalNotesPanelContent" style="padding:0"></div>';
    }

    container.innerHTML = `
        <div class="inj-wrap">
            <div class="inj-header">
                <h2>🏥 Lesiones</h2>
                <button type="button" onclick="window.rpeTracker?.openAddInjuryModal()" class="btn-ui btn-ui--primary">${Icon.html('plus')}Registrar</button>
            </div>
            ${statsBar}${tabBar}
            <div class="inj-tab-content">${tabContent}</div>
        </div>`;

    // Init A:C charts for active injury cards after DOM paint
    if (tab === 'activas') {
        setTimeout(() => {
            activeInjuries.forEach(inj => {
                if (typeof this._renderInjuryACChart === 'function') {
                    this._renderInjuryACChart(inj);
                }
                if (typeof this._renderPrePostChart === 'function') {
                    this._renderPrePostChart(inj);
                }
            });
        }, 0);
    }
    if (tab === 'historial') {
        setTimeout(() => {
            recoveredInjuries.forEach(inj => {
                if (typeof this._renderPrePostChart === 'function') {
                    this._renderPrePostChart(inj);
                }
            });
        }, 0);
    }
    if (tab === 'notas') {
        setTimeout(() => {
            const c = document.getElementById('clinicalNotesPanelContent');
            if (c && typeof this._renderClinicalNotesPanel === 'function') {
                this.initClinicalNotes();
                this._renderClinicalNotesPanel(c, '', '');
            }
        }, 0);
    }
};

RPETracker.prototype._setInjuryTab = function(tab) {
    this._injuryTab = tab;
    this.renderInjuryManagement();
};

// ========== RENDER INJURY CARD ==========

RPETracker.prototype.renderInjuryCard = function(injury) {
    const player = this.players.find(p => p.id === injury.playerId);
    if (!player) return '';

    const daysInjured     = injury.getDaysInjured();
    const expectedReturn  = injury.getExpectedReturn();
    const daysRemaining   = expectedReturn ? Math.ceil((expectedReturn - new Date()) / 86400000) : 0;
    const phase           = RTP_PHASES ? RTP_PHASES[injury.rtpPhase] : null;
    const progressPercent = injury.rtpProgress || 0;

    const sevColor = { minor:'#4caf50', moderate:'#ff9800', severe:'#f44336', very_severe:'#7b1fa2' };
    const sevLabel = { minor:'Leve', moderate:'Moderada', severe:'Grave', very_severe:'Muy grave' };
    const col = sevColor[injury.severity] || '#999';

    // RTP phase stepper
    const totalPhases = RTP_PHASES ? Object.keys(RTP_PHASES).length : 5;
    const curPhase = parseInt(injury.rtpPhase) || 1;
    const stepperHTML = Array.from({length: totalPhases}, (_, i) => {
        const n = i + 1;
        const isDone   = n < curPhase;
        const isActive = n === curPhase;
        const pName    = RTP_PHASES?.[n]?.name || '';
        return `<div class="rtp-step${isDone?' rtp-done':''}${isActive?' rtp-active':''}" title="Fase ${n}${pName?' — '+pName:''}">${isDone?'✓':n}</div>${n<totalPhases?'<div class="rtp-conn"></div>':''}`;
    }).join('');

    const painColor = injury.painLevel > 6 ? '#f44336' : injury.painLevel > 3 ? '#ff9800' : '#4caf50';

    return `
        <div class="inj-card" style="border-left:4px solid ${col}">
            <div class="inj-card-top">
                <div class="inj-card-player">
                    ${typeof PlayerTokens !== 'undefined' ? PlayerTokens.avatar(player, 28, '0.75rem') : `<div style="width:28px;height:28px;border-radius:50%;background:${player.color||col};display:flex;align-items:center;justify-content:center;font-size:0.75rem;color:#fff;font-weight:600">${player.name.charAt(0)}</div>`}
                    <div>
                        <div class="inj-card-name">${esc(player.name)}${player.number ? ` <span class="inj-num">#${esc(player.number)}</span>` : ''}</div>
                        <div class="inj-card-badges">
                            <span class="inj-badge" style="background:${col}">${sevLabel[injury.severity]||'—'}</span>
                            <span class="inj-badge inj-badge-blue">${this.getLocationName(injury.location)}</span>
                            <span class="inj-badge inj-badge-purple">${this.getTypeName(injury.type)}</span>
                            ${injury.mechanism ? `<span class="inj-badge inj-badge-gray">${esc(injury.mechanism)}</span>` : ''}
                        </div>
                    </div>
                </div>
                <div class="inj-card-days">
                    <span class="inj-days-num" style="color:${col}">${daysInjured}</span>
                    <span class="inj-days-lbl">días</span>
                </div>
            </div>

            <div class="rtp-stepper-wrap">
                <div class="rtp-stepper">${stepperHTML}</div>
                <div class="rtp-phase-label">Fase ${curPhase}${phase ? ' — ' + phase.name : ''} · <strong>${progressPercent}%</strong></div>
                <div class="rtp-track"><div class="rtp-fill" style="width:${progressPercent}%;background:${col}"></div></div>
            </div>

            <div class="inj-card-meta">
                <div><span class="inj-meta-lbl">Sesiones perdidas</span><span class="inj-meta-val">${injury.missedSessions||0}</span></div>
                <div><span class="inj-meta-lbl">Retorno estimado</span><span class="inj-meta-val">${expectedReturn ? (daysRemaining > 0 ? daysRemaining + ' días' : 'Próximamente') : '—'}</span></div>
                ${injury.painLevel != null ? `<div><span class="inj-meta-lbl">Dolor EVA</span><span class="inj-meta-val" style="color:${painColor}">${injury.painLevel}/10</span></div>` : ''}
            </div>

            ${injury.description ? `<div class="inj-desc">📝 ${esc(injury.description)}</div>` : ''}
            ${injury.initialTreatment ? `<div class="inj-desc" style="background:var(--bg-subtle)">🩹 ${esc(injury.initialTreatment)}</div>` : ''}

            ${(() => {
                // ── Criterios de progresión de fase actual ──────────────────
                if (!phase || !phase.criteria || !phase.criteria.conditions) return '';
                const savedChecks = (injury.history || []).slice().reverse()
                    .find(h => h.criteriaChecks && Array.isArray(h.criteriaChecks))?.criteriaChecks || [];
                const checkedIds  = new Set(savedChecks);
                const total       = phase.criteria.conditions.length;
                const checked     = phase.criteria.conditions.filter(c => checkedIds.has(c.id)).length;
                const minReq      = phase.criteria.minConditions || total;
                const ready       = checked >= minReq;
                const pct         = Math.round((checked / total) * 100);
                const barColor    = ready ? '#4caf50' : checked > 0 ? '#ff9800' : '#ccc';
                const criteriaRows = phase.criteria.conditions.map(c => {
                    const isChecked = checkedIds.has(c.id);
                    return `<div class="inj-criteria-row ${isChecked ? 'inj-criteria-met' : ''}">
                        <span class="inj-criteria-icon">${isChecked ? '✅' : '⬜'}</span>
                        <span class="inj-criteria-label">${c.label}</span>
                    </div>`;
                }).join('');
                return `
                <div class="inj-criteria-section">
                    <div class="inj-criteria-header">
                        <span class="inj-criteria-title">📋 Criterios para avanzar a Fase ${curPhase + 1}</span>
                        <span class="inj-criteria-badge" style="background:${barColor === '#4caf50' ? '#e8f5e9' : barColor === '#ff9800' ? '#fff8e1' : 'var(--bg-subtle)'};color:${barColor}">${checked}/${total} · mín ${minReq}${ready ? ' ✓' : ''}</span>
                    </div>
                    <div class="inj-criteria-bar-wrap">
                        <div class="inj-criteria-bar-fill" style="width:${pct}%;background:${barColor}"></div>
                    </div>
                    <div class="inj-criteria-list">${criteriaRows}</div>
                </div>`;
            })()}

            ${(() => {
                // ── Gráfico A:C 4 semanas previas ──────────────────────────
                const acData = typeof this._getACDataForInjury === 'function'
                    ? this._getACDataForInjury(injury) : null;
                const hasData = acData && acData.sessionsInWindow >= 3;
                return `
                <div class="inj-ac-section">
                    <div class="inj-ac-header">📈 Ratio A:C — 4 semanas previas a la lesión</div>
                    ${hasData
                        ? `<div class="inj-ac-canvas-wrap"><canvas id="acInjuryChart_${injury.id}"></canvas></div>`
                        : `<div class="inj-ac-nodata">Sin datos de carga suficientes (mín. 3 sesiones en las 4 semanas previas)</div>`
                    }
                </div>`;
            })()}

            <div class="inj-card-actions">
                <button onclick="window.rpeTracker?.updateRTPPhase('${injury.id}')" class="btn-ui btn-ui--primary" style="flex:1">${Icon.html('refresh')}Actualizar fase</button>
                <button onclick="window.rpeTracker?.showRTPProgram('${injury.id}')" class="btn-ui" style="flex:1">${Icon.html('clipboard-list')}Programa</button>
                <button onclick="window.rpeTracker?.openClinicalNotesPanel('${injury.playerId}')" class="btn-ui" style="flex:0 0 auto">${Icon.html('notebook')}Notas</button>
                <button onclick="window.rpeTracker?.markAsRecovered('${injury.id}')" class="btn-ui" style="color:#4caf50;border-color:#4caf50">${Icon.html('check')}Alta</button>
            </div>
        </div>`;
};

// ========== RENDER COMPACT INJURY CARD ==========

RPETracker.prototype.renderCompactInjuryCard = function(injury) {
    const player = this.players.find(p => p.id === injury.playerId);
    if (!player) return '';

    const daysInjured = injury.getDaysInjured();
    const sevLabel = { minor:'Leve', moderate:'Moderada', severe:'Grave', very_severe:'Muy grave' };
    const sevColor = { minor:'#4caf50', moderate:'#ff9800', severe:'#f44336', very_severe:'#7b1fa2' };
    const col = '#' + (sevColor[injury.severity] || '999').replace('#','');

    // Pre/post comparison data
    const ppData = typeof this._getPrePostData === 'function' ? this._getPrePostData(injury) : null;

    return `
        <div class="inj-history-card" style="border-left:4px solid #${(sevColor[injury.severity]||'999').replace('#','')}">
            <div class="inj-history-top">
                <div>
                    <div class="inj-card-name">${esc(player.name)}${player.number ? ` <span class="inj-num">#${esc(player.number)}</span>` : ''}</div>
                    <div class="inj-card-badges" style="margin-top:.3rem">
                        <span class="inj-badge" style="background:#${(sevColor[injury.severity]||'999').replace('#','')}">${sevLabel[injury.severity]||'—'}</span>
                        <span class="inj-badge inj-badge-blue">${this.getLocationName(injury.location)}</span>
                        <span class="inj-badge inj-badge-gray">✅ Alta</span>
                    </div>
                </div>
                <div style="text-align:right;font-size:.85rem;color:var(--text-secondary)">
                    <div>${new Date(injury.startDate).toLocaleDateString('es-ES')} → ${injury.endDate ? new Date(injury.endDate).toLocaleDateString('es-ES') : '—'}</div>
                    <div style="font-weight:600;color:var(--text-primary)">${daysInjured} días · ${injury.missedSessions||0} sesiones perdidas</div>
                </div>
            </div>

            ${ppData ? `
            <div class="inj-prepost-section">
                <div class="inj-prepost-header">📊 Comparativa pre/post lesión — 4 semanas</div>
                ${ppData.hasData ? `
                <div class="inj-prepost-body">
                    <div class="inj-prepost-cols">
                        ${this._renderPrePostColumn('Antes de lesión', ppData.pre, ppData.post, '#ff9800')}
                        ${this._renderPrePostColumn('Tras el alta', ppData.post, ppData.pre, '#4caf50')}
                    </div>
                    <div class="inj-prepost-chart-wrap">
                        <canvas id="prepost_${injury.id}" height="140"></canvas>
                    </div>
                    ${ppData.warning ? `<div class="inj-prepost-warning">⚠️ ${ppData.warning}</div>` : ''}
                </div>
                ` : `<div class="inj-ac-nodata">${ppData.noDataReason}</div>`}
            </div>
            ` : ''}

            <div style="display:flex;gap:.5rem;margin-top:.75rem">
                <button onclick="window.rpeTracker?.openClinicalNotesPanel('${injury.playerId}')" class="btn-ui btn-ui--sm" style="flex:1">${Icon.html('notebook')}Notas clínicas</button>
            </div>
        </div>
    `;
};

// Continue in next file...


// ========== PRE/POST INJURY COMPARISON ==========

RPETracker.prototype._getPrePostData = function(injury) {
    if (!injury.endDate) return null;

    const startDate = new Date(injury.startDate);
    const endDate   = new Date(injury.endDate);
    const msWeek    = 7 * 24 * 3600 * 1000;
    const ms4w      = 4 * msWeek;

    const preStart  = new Date(startDate.getTime() - ms4w);
    const postEnd   = new Date(endDate.getTime()   + ms4w);

    const playerSessions = (this.sessions || [])
        .filter(s => s.playerId === injury.playerId)
        .map(s => ({ ...s, dt: new Date(s.date), load: s.load || (s.rpe * (s.duration || 60)) }));

    const preSess  = playerSessions.filter(s => s.dt >= preStart  && s.dt <  startDate);
    const postSess = playerSessions.filter(s => s.dt >  endDate   && s.dt <= postEnd);

    const wellness = (this.wellnessData || []).filter(w => w.playerId === injury.playerId);
    const wOverall = (arr) => {
        const vals = arr.map(w => {
            const m = ['sleep','fatigue','mood','soreness'].map(k => w[k]).filter(v => v != null);
            return m.length ? m.reduce((a,b)=>a+b,0)/m.length : null;
        }).filter(v => v != null);
        return vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
    };

    const preWell  = wellness.filter(w => { const d=new Date(w.date); return d>=preStart && d<startDate; });
    const postWell = wellness.filter(w => { const d=new Date(w.date); return d>endDate && d<=postEnd; });

    const avg = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : null;
    const weeklyLoad = arr => {
        if (!arr.length) return null;
        const total = arr.reduce((s,s2) => s + s2.load, 0);
        return total / 4; // 4-week average
    };

    const warnings = [];
    if (preSess.length  < 3) warnings.push(`pocas sesiones pre-lesión (${preSess.length})`);
    if (postSess.length < 3) warnings.push(`pocas sesiones post-alta (${postSess.length})`);

    if (preSess.length < 2 && postSess.length < 2) {
        return { hasData: false, noDataReason: 'Sin suficientes sesiones en las ventanas de comparación (mín. 2 en cada período)' };
    }

    // Build weekly series for chart (4 buckets each side)
    const weekBuckets = (sessions, refDate, direction) => {
        const buckets = [0,0,0,0];
        sessions.forEach(s => {
            const diffMs = direction === 'pre'
                ? (refDate.getTime() - s.dt.getTime())
                : (s.dt.getTime() - refDate.getTime());
            const weekIdx = Math.min(3, Math.floor(diffMs / msWeek));
            buckets[weekIdx] += s.load;
        });
        return direction === 'pre' ? buckets.reverse() : buckets;
    };

    return {
        hasData: true,
        warning: warnings.length ? warnings.join(' · ') : null,
        pre: {
            sessions:    preSess.length,
            sessionsPerWeek: preSess.length / 4,
            avgWeeklyLoad: weeklyLoad(preSess),
            peakLoad:    preSess.length ? Math.max(...preSess.map(s => s.load)) : null,
            wellness:    wOverall(preWell),
            weeklyBuckets: weekBuckets(preSess, startDate, 'pre')
        },
        post: {
            sessions:    postSess.length,
            sessionsPerWeek: postSess.length / 4,
            avgWeeklyLoad: weeklyLoad(postSess),
            peakLoad:    postSess.length ? Math.max(...postSess.map(s => s.load)) : null,
            wellness:    wOverall(postWell),
            weeklyBuckets: weekBuckets(postSess, endDate, 'post')
        }
    };
};

RPETracker.prototype._renderPrePostColumn = function(label, data, other, color) {
    const fmt  = v => v != null ? Math.round(v) : '—';
    const fmtW = v => v != null ? v.toFixed(1) : '—';
    const delta = (a, b, higherIsBetter = true) => {
        if (a == null || b == null || b === 0) return '';
        const pct = Math.round(((a - b) / b) * 100);
        const positive = higherIsBetter ? pct > 0 : pct < 0;
        const arrow = pct > 0 ? '↑' : pct < 0 ? '↓' : '→';
        return `<span style="color:${positive?'#4caf50':'#f44336'};font-size:.75rem;margin-left:.3rem">${arrow}${Math.abs(pct)}%</span>`;
    };

    return `
        <div class="inj-prepost-col" style="border-top:3px solid ${color}">
            <div class="inj-prepost-col-title" style="color:${color}">${label}</div>
            <div class="inj-prepost-stat">
                <span class="inj-prepost-stat-lbl">Sesiones/semana</span>
                <span class="inj-prepost-stat-val">${fmtW(data.sessionsPerWeek)}${delta(data.sessionsPerWeek, other.sessionsPerWeek)}</span>
            </div>
            <div class="inj-prepost-stat">
                <span class="inj-prepost-stat-lbl">Carga media/semana</span>
                <span class="inj-prepost-stat-val">${fmt(data.avgWeeklyLoad)}${delta(data.avgWeeklyLoad, other.avgWeeklyLoad)}</span>
            </div>
            <div class="inj-prepost-stat">
                <span class="inj-prepost-stat-lbl">Carga pico</span>
                <span class="inj-prepost-stat-val">${fmt(data.peakLoad)}${delta(data.peakLoad, other.peakLoad, false)}</span>
            </div>
            <div class="inj-prepost-stat">
                <span class="inj-prepost-stat-lbl">Wellness medio</span>
                <span class="inj-prepost-stat-val">${data.wellness != null ? data.wellness.toFixed(1)+'/5' : '—'}${data.wellness && other.wellness ? delta(data.wellness, other.wellness) : ''}</span>
            </div>
        </div>`;
};

RPETracker.prototype._renderPrePostChart = function(injury) {
    if (injury.status !== 'recovered' || !injury.endDate) return;
    const canvasId = `prepost_${injury.id}`;
    const canvas   = document.getElementById(canvasId);
    if (!canvas) return;

    const ppData = this._getPrePostData(injury);
    if (!ppData?.hasData) return;

    const isDark    = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
    const textColor = isDark ? '#aaa' : '#666';

    const labels = ['–4 sem', '–3 sem', '–2 sem', '–1 sem', '+1 sem', '+2 sem', '+3 sem', '+4 sem'];
    const preData  = [...ppData.pre.weeklyBuckets,  null, null, null, null];
    const postData = [null, null, null, null, ...ppData.post.weeklyBuckets];

    // Injury/alta marker plugin
    const markerPlugin = {
        id: 'prepostMarker',
        afterDraw(chart) {
            const { ctx, chartArea: ca, scales: { x } } = chart;
            if (!ca) return;
            const midX = x.getPixelForValue(3.5);
            const dark = document.documentElement.getAttribute('data-theme') === 'dark';
            ctx.save();
            ctx.strokeStyle = dark ? 'rgba(244,67,54,0.70)' : 'rgba(244,67,54,0.60)';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.moveTo(midX, ca.top); ctx.lineTo(midX, ca.bottom); ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 9px system-ui';
            ctx.fillStyle = dark ? 'rgba(255,100,100,0.85)' : 'rgba(200,30,30,0.75)';
            ctx.textAlign = 'center';
            ctx.fillText('🏥 lesión / alta', midX, ca.top + 11);
            ctx.restore();
        }
    };

    if (canvas._chartInstance) canvas._chartInstance.destroy();
    canvas._chartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        plugins: [markerPlugin],
        data: {
            labels,
            datasets: [
                {
                    label: 'Pre-lesión',
                    data: preData,
                    backgroundColor: 'rgba(255,152,0,0.7)',
                    borderColor: '#ff9800',
                    borderWidth: 1,
                    borderRadius: 4,
                    skipNull: true
                },
                {
                    label: 'Post-alta',
                    data: postData,
                    backgroundColor: 'rgba(76,175,80,0.7)',
                    borderColor: '#4caf50',
                    borderWidth: 1,
                    borderRadius: 4,
                    skipNull: true
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
                legend: {
                    display: true,
                    position: 'bottom',
                    labels: { color: textColor, boxWidth: 12, font: { size: 11 } }
                },
                tooltip: {
                    callbacks: {
                        label: ctx => `${ctx.dataset.label}: ${Math.round(ctx.parsed.y)} UA`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: textColor, font: { size: 10 } },
                    grid: { color: gridColor }
                },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: 'Carga (UA)', color: textColor, font: { size: 10 } },
                    ticks: { color: textColor, font: { size: 10 } },
                    grid: { color: gridColor }
                }
            }
        }
    });
};
