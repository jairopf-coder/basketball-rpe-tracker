// BasketballRPE-Web — ewma-calculator.js
// Extracted from app.js (V21 refactor)
// Expone: RPETracker.prototype.readinessLabel
//          RPETracker.prototype.calculateAcuteChronicRatio
//          RPETracker.prototype.acRatioSeries
//          RPETracker.prototype.getPlayerThresholds
// Depende de: ACCache (security.js), calcTeamFatigueIndex (security.js)

'use strict';

// ── readinessLabel ─────────────────────────────────────────────────────────
RPETracker.prototype.readinessLabel = function(score) {
    if (score === null) return { icon: '—', color: '#999', bg: 'transparent', cls: 'rdy-none' };
    if (score >= 70)    return { icon: '🟢', color: '#2e7d32', bg: '#e8f5e9', cls: 'rdy-green' };
    if (score >= 45)    return { icon: '🟡', color: '#f9a825', bg: '#fffde7', cls: 'rdy-yellow' };
    return               { icon: '🔴', color: '#c62828', bg: '#ffebee', cls: 'rdy-red' };
};

// ── calculateAcuteChronicRatio ─────────────────────────────────────────────
// asOfDate (opcional): calcula el ratio "tal como estaba" al final de ese día,
// usando solo las sesiones hasta esa fecha (p. ej. para el calendario).
// Sin asOfDate se comporta exactamente igual que siempre (ratio de hoy).
RPETracker.prototype.calculateAcuteChronicRatio = function(playerId, minSessions = 7, asOfDate = null) {
        // Fin del día de referencia (solo en modo histórico) y clave de caché propia
        let asOfEnd = null, cacheId = playerId;
        if (asOfDate) {
            asOfEnd = new Date(asOfDate);
            asOfEnd.setHours(23, 59, 59, 999);
            const pad = n => String(n).padStart(2, '0');
            cacheId = `${playerId}@${asOfEnd.getFullYear()}-${pad(asOfEnd.getMonth() + 1)}-${pad(asOfEnd.getDate())}`;
        }
        // El resultado depende también de minSessions y, en modo «ahora», del DÍA (ventanas de 7 y 28 días)
        if (!asOfDate) {
            const t = new Date(), pad = n => String(n).padStart(2, '0');
            cacheId += `|${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
        }
        if (minSessions !== 7) cacheId += `#${minSessions}`;
        // Memoize result: la caché se renueva sola si cambia la lista de sesiones (ver ACCache en security.js)
        if (typeof ACCache !== 'undefined') {
            const cached = ACCache.get(cacheId, this.sessions);
            if (cached !== null) return cached;
        }
        const result = this._computeAcuteChronicRatio(playerId, minSessions, asOfEnd);
        // Se guardan TODOS los resultados, también «Datos insuficientes» (antes se recalculaban en cada llamada)
        if (typeof ACCache !== 'undefined') ACCache.set(cacheId, this.sessions, result);
        return result;
    };

// Cálculo (sin caché) del ratio A:C EWMA de una jugadora. asOfEnd = fin del día de referencia (histórico) o null.
RPETracker.prototype._computeAcuteChronicRatio = function(playerId, minSessions, asOfEnd) {
        const MATCH_MULT = RPETracker.MATCH_LOAD_MULTIPLIER;
        const playerSessions = this.sessions
            .filter(s => s.playerId === playerId)
            .map(s => ({
                ...s,
                date: new Date(s.date),
                load: (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? MATCH_MULT : 1)
            }))
            // Descartar sesiones con load no numérico o no positivo (datos corruptos/NaN)
            .filter(s => Number.isFinite(s.load) && s.load > 0)
            // Modo histórico: ignorar sesiones posteriores al día de referencia
            .filter(s => !asOfEnd || s.date <= asOfEnd)
            .sort((a, b) => a.date - b.date); // Sort chronologically
        
        if (playerSessions.length === 0) {
            return {
                acute: 0,
                chronic: 0,
                ratio: 'N/A',
                confidence: 'low',
                message: 'Datos insuficientes',
                sessions7d: 0,
                sessions21d: 0,
                totalLoad7d: 0,
                totalLoad21d: 0
            };
        }

        // Sesiones en los últimos 28 días, usadas para el chequeo de confianza
        const now = asOfEnd ? new Date(asOfEnd) : new Date();
        const twentyEightDaysAgoCheck = new Date(now);
        twentyEightDaysAgoCheck.setDate(twentyEightDaysAgoCheck.getDate() - 28);
        const recentSessionsCount = playerSessions.filter(s => s.date >= twentyEightDaysAgoCheck).length;

        if (recentSessionsCount < minSessions) {
            return {
                acute: 0,
                chronic: 0,
                ratio: 'N/A',
                confidence: 'low',
                message: 'Datos insuficientes',
                sessions7d: playerSessions.filter(s => {
                    const d = new Date(now); d.setDate(d.getDate() - 7);
                    return s.date >= d;
                }).length,
                sessions21d: recentSessionsCount,
                totalLoad7d: 0,
                totalLoad21d: 0
            };
        }
        
        // EWMA parameters (based on scientific literature)
        // Acute: lambda = 2/(7+1) = 0.25 (7-day window)
        // Chronic: lambda = 2/(28+1) = 0.069 (28-day window)
        const lambdaAcute = 2 / (7 + 1);
        const lambdaChronic = 2 / (28 + 1);

        // Seed EWMA with average daily load from all historical sessions,
        // so it converges immediately instead of starting cold from 0.
        const allLoads = playerSessions.map(s => s.load);
        const seedLoad = allLoads.length > 0
            ? allLoads.reduce((a, b) => a + b, 0) / allLoads.length
            : 0;

        let ewmaAcute = seedLoad;
        let ewmaChronic = seedLoad;

        // Calculate EWMA for each day
        const maxDaysBack = 56; // Look back 56 days (8 weeks) for better chronic baseline
        
        // Carga de cada día, agrupada una sola vez (las gráficas piden decenas de fechas seguidas)
        const loadByDay = new Map();
        for (const s of playerSessions) {
            const day = new Date(s.date).setHours(0, 0, 0, 0);
            loadByDay.set(day, (loadByDay.get(day) || 0) + s.load);
        }
        
        for (let i = maxDaysBack; i >= 0; i--) {
            const currentDate = new Date(now);
            currentDate.setDate(currentDate.getDate() - i);
            currentDate.setHours(0, 0, 0, 0);
            const dailyLoad = loadByDay.get(currentDate.getTime()) || 0;
            
            // Update EWMA
            // EWMA formula: EWMA_today = lambda × load_today + (1 - lambda) × EWMA_yesterday
            ewmaAcute = (lambdaAcute * dailyLoad) + ((1 - lambdaAcute) * ewmaAcute);
            ewmaChronic = (lambdaChronic * dailyLoad) + ((1 - lambdaChronic) * ewmaChronic);
        }
        
        // Calculate ACWR (Acute:Chronic Workload Ratio)
        const ratio = ewmaChronic > 0 ? (ewmaAcute / ewmaChronic) : 0;
        
        // Get session counts for display
        const sevenDaysAgo = new Date(now);
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        
        const twentyEightDaysAgo = new Date(now);
        twentyEightDaysAgo.setDate(twentyEightDaysAgo.getDate() - 28);
        
        const acuteSessions = playerSessions.filter(s => s.date >= sevenDaysAgo);
        const chronicSessions = playerSessions.filter(s => s.date >= twentyEightDaysAgo);
        
        const totalLoad7d = acuteSessions.reduce((sum, s) => sum + s.load, 0);
        const totalLoad28d = chronicSessions.reduce((sum, s) => sum + s.load, 0);
        
        const result = {
            acute: ewmaAcute,
            chronic: ewmaChronic,
            ratio: ratio > 0 ? ratio.toFixed(2) : 'N/A',
            confidence: 'high',
            message: '',
            sessions7d: acuteSessions.length,
            sessions21d: chronicSessions.length,
            totalLoad7d: Math.round(totalLoad7d),
            totalLoad21d: Math.round(totalLoad28d)
        };
        return result;
    };

// ── acRatioSeries ─────────────────────────────────────────────────────────
// Serie diaria del ratio A:C oficial: los últimos `days` días, con hoy al final.
// Las gráficas la usan para mostrar las mismas cifras que Inicio y las alertas.
// null = datos insuficientes ese día (hueco en la línea).
RPETracker.prototype.acRatioSeries = function(playerId, days) {
    return Array.from({ length: days }, (_, i) => {
        const back = days - 1 - i;
        const date = new Date();
        date.setDate(date.getDate() - back);
        // Hoy sin fecha: exactamente la misma llamada (y caché) que el resto de la app
        const result = this.calculateAcuteChronicRatio(playerId, 7, back ? date : null);
        const ratio = parseFloat(result.ratio);
        return Number.isFinite(ratio) ? ratio : null;
    });
};

// ── getPlayerThresholds ───────────────────────────────────────────────────
RPETracker.prototype.getPlayerThresholds = function(playerId) {
        const player = playerId ? this.players.find(p => p.id === playerId) : null;
        return {
            low:  (player?.acThresholdLow  != null) ? Number(player.acThresholdLow)  : 0.8,
            opt:  (player?.acThresholdOpt  != null) ? Number(player.acThresholdOpt)  : 1.3,
            high: (player?.acThresholdHigh != null) ? Number(player.acThresholdHigh) : 1.5
        };
    };
