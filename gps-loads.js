// ============================================================
//  gps-loads.js — Cargas objetivas del GPS (solo cálculo).
//  Cada métrica se compara con la media de las sesiones ANTERIORES de la
//  misma jugadora (this.sessions ya viene limitado a la temporada).
//  C.Metabólica y C.Neuromuscular: 100 = habitual. C.GPS: 200 = habitual.
// ============================================================

const GPS_LOAD_GROUPS = {
    metab: ['distanceM', 'highMetabolicDistanceM'],
    neuro: ['accelTotal', 'decelTotal', 'directionChanges', 'jumps']
};
const GPS_LOAD_MIN_SESSIONS = 5;

// Añade los totales de aceleraciones y desaceleraciones (alta + máxima).
RPETracker.prototype._gpsWithTotals = function(gps) {
    if (!gps) return null;
    const sum = (a, b) => a == null && b == null ? null : (a || 0) + (b || 0);
    return {
        ...gps,
        accelTotal: sum(gps.highAccelerations, gps.maxAccelerations),
        decelTotal: sum(gps.highDecelerations, gps.maxDecelerations)
    };
};

// Devuelve { metab, neuro, total }: cada uno { value, preliminary } o null.
RPETracker.prototype.calculateGpsLoads = function(playerId, sessionId) {
    const empty = { metab: null, neuro: null, total: null };
    const gpsOf = s => this._gpsWithTotals(this.gpsData?.[s.id]?.[playerId]);
    const own = (this.sessions || []).filter(s => s.playerId === playerId);
    const session = own.find(s => s.id === sessionId);
    const current = session && gpsOf(session);
    if (!current) return empty;

    // La media respeta el selector Todas / Solo partidos / Solo entrenos.
    const comparable = typeof this._applyGpsTypeFilter === 'function' ? this._applyGpsTypeFilter(own) : own;
    const previous = comparable.filter(s => new Date(s.date) < new Date(session.date)).map(gpsOf).filter(Boolean);

    const group = keys => {
        const parts = [];
        keys.forEach(key => {
            if (current[key] == null) return;
            const values = previous.map(g => g[key]).filter(v => v != null);
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            if (mean > 0) parts.push({ pct: current[key] / mean * 100, count: values.length });
        });
        if (!parts.length) return null;
        return {
            value: Math.round(parts.reduce((a, p) => a + p.pct, 0) / parts.length),
            preliminary: parts.some(p => p.count < GPS_LOAD_MIN_SESSIONS)
        };
    };

    const metab = group(GPS_LOAD_GROUPS.metab);
    const neuro = group(GPS_LOAD_GROUPS.neuro);
    const total = metab && neuro
        ? { value: metab.value + neuro.value, preliminary: metab.preliminary || neuro.preliminary }
        : null;
    return { metab, neuro, total };
};
