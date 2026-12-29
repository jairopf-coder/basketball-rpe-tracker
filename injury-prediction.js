// Basketball RPE Tracker - Injury Risk Prediction (ML-based)

// ========== INJURY RISK PREDICTION ==========

RPETracker.prototype.predictInjuryRisk = function(playerId) {
    const player = this.players.find(p => p.id === playerId);
    if (!player) return null;

    const playerSessions = this.sessions
        .filter(s => s.playerId === playerId)
        .map(s => ({
            ...s,
            date: new Date(s.date),
            load: (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? RPETracker.MATCH_LOAD_MULTIPLIER : 1)
        }))
        .sort((a, b) => a.date - b.date);

    const SESSION_FULL  = 14;
    const SESSION_MIN   = 8;
    const sessionCount  = playerSessions.length;

    if (sessionCount < SESSION_MIN) {
        return {
            riskLevel: 'unknown',
            probability: 0,
            confidence: 'none',
            sessionCount,
            color: '#9e9e9e',
            colorHex: '#9e9e9e',
            message: `Datos insuficientes (${sessionCount}/${SESSION_MIN} sesiones). Se necesitan al menos ${SESSION_MIN} sesiones para activar la predicción.`,
            factors: [],
            recommendations: ['Registra más sesiones para activar la predicción de riesgo.']
        };
    }

    const isLowConfidence = sessionCount < SESSION_FULL;

    const factors = this.calculateRiskFactors(playerId, playerSessions);

    let riskScore = 0;
    const weights = {
        ratioAC:    0.30,
        spikeLoad:  0.25,
        monotony:   0.15,
        strain:     0.15,
        recentLoad: 0.10,
        recovery:   0.05
    };

    const ratio = this.calculateAcuteChronicRatio(playerId);
    const r = parseFloat(ratio.ratio) || 0;

    const _tIP = this.getPlayerThresholds(playerId);
    if (r > _tIP.high)      riskScore += weights.ratioAC * 100;
    else if (r > _tIP.opt)  riskScore += weights.ratioAC * 70;
    else if (r < _tIP.low)  riskScore += weights.ratioAC * 40;
    else                    riskScore += weights.ratioAC * 20;

    const spikeRisk = factors.spikeLoad;
    riskScore += weights.spikeLoad * spikeRisk;

    const advancedStats = this.calculateAdvancedStats ? this.calculateAdvancedStats(playerId) : {};
    const monotony = parseFloat(advancedStats.monotony) || 0;

    if (monotony > 3)      riskScore += weights.monotony * 80;
    else if (monotony > 2) riskScore += weights.monotony * 50;
    else                   riskScore += weights.monotony * 20;

    const strain = parseFloat(advancedStats.strain) || 0;
    if (strain > 8000)      riskScore += weights.strain * 90;
    else if (strain > 5000) riskScore += weights.strain * 60;
    else                    riskScore += weights.strain * 30;

    riskScore += weights.recentLoad * factors.recentHighLoad;
    riskScore += weights.recovery * factors.insufficientRecovery;


    let riskLevel, confidence, message, colorHex;

    if (riskScore >= 70) {
        riskLevel  = 'high';
        confidence = 'high';
        message    = '🚨 ALTO RIESGO de lesión en los próximos 7 días. Reducir carga inmediatamente y considerar descanso.';
        colorHex   = '#f44336';
    } else if (riskScore >= 50) {
        riskLevel  = 'moderate';
        confidence = 'medium';
        message    = '⚠️ RIESGO MODERADO. Monitorizar de cerca, reducir intensidad y aumentar recuperación.';
        colorHex   = '#ff9800';
    } else if (riskScore >= 30) {
        riskLevel  = 'low';
        confidence = 'medium';
        message    = 'ℹ️ Riesgo bajo-moderado. Mantener monitorización y evitar picos de carga.';
        colorHex   = '#2196f3';
    } else {
        riskLevel  = 'minimal';
        confidence = 'high';
        message    = '✅ Riesgo mínimo. Condiciones óptimas para continuar entrenamiento.';
        colorHex   = '#4caf50';
    }

    return {
        riskLevel,
        probability: Math.round(riskScore),
        confidence: isLowConfidence ? 'low' : 'normal',
        sessionCount,
        message,
        color: colorHex,
        colorHex,
        factors: [
            {
                name: 'Ratio A:C',
                value: ratio.ratio,
                impact: r > _tIP.high ? 'Alto' : r > _tIP.opt ? 'Moderado' : r < _tIP.low ? 'Bajo-Mod' : 'Mínimo',
                status: r > _tIP.high ? 'danger' : r > _tIP.opt ? 'warning' : 'ok'
            },
            {
                name: 'Picos de Carga',
                value: spikeRisk > 50 ? 'Detectados' : 'Normales',
                impact: spikeRisk > 50 ? 'Alto' : 'Bajo',
                status: spikeRisk > 50 ? 'warning' : 'ok'
            },
            {
                name: 'Monotonía',
                value: monotony.toFixed(1),
                impact: monotony > 3 ? 'Alto' : monotony > 2 ? 'Moderado' : 'Bajo',
                status: monotony > 3 ? 'warning' : 'ok'
            },
            {
                name: 'Strain',
                value: strain > 0 ? Math.round(strain) : '—',
                impact: strain > 8000 ? 'Alto' : strain > 5000 ? 'Moderado' : 'Bajo',
                status: strain > 8000 ? 'danger' : strain > 5000 ? 'warning' : 'ok'
            },
            {
                name: 'Recuperación',
                value: factors.insufficientRecovery > 50 ? 'Insuficiente' : 'Adecuada',
                impact: factors.insufficientRecovery > 50 ? 'Moderado' : 'Bajo',
                status: factors.insufficientRecovery > 50 ? 'warning' : 'ok'
            },
        ],
        recommendations: this.getInjuryPreventionRecommendations(riskLevel, factors, ratio, playerId)
    };
};

RPETracker.prototype.calculateRiskFactors = function(playerId, playerSessions) {
    const now = new Date();

    let spikeRisk = 0;
    const last7Days = playerSessions.filter(s => {
        const diff = (now - s.date) / (1000 * 60 * 60 * 24);
        return diff <= 7;
    });

    const previous7Days = playerSessions.filter(s => {
        const diff = (now - s.date) / (1000 * 60 * 60 * 24);
        return diff > 7 && diff <= 14;
    });

    const lastWeekAvg = last7Days.length > 0
        ? last7Days.reduce((sum, s) => sum + s.load, 0) / last7Days.length : 0;

    const prevWeekAvg = previous7Days.length > 0
        ? previous7Days.reduce((sum, s) => sum + s.load, 0) / previous7Days.length : 0;

    if (prevWeekAvg > 0) {
        const increase = ((lastWeekAvg - prevWeekAvg) / prevWeekAvg) * 100;
        if (increase > 30) spikeRisk = Math.min(100, increase * 1.5);
    }

    const last3Days = playerSessions.filter(s => {
        const diff = (now - s.date) / (1000 * 60 * 60 * 24);
        return diff <= 3;
    });

    const highRPECount = last3Days.filter(s => s.rpe >= 8).length;
    const recentHighLoad = highRPECount >= 2 ? 80 : highRPECount >= 1 ? 40 : 10;

    let shortRecoveryCount = 0;
    for (let i = 1; i < last7Days.length; i++) {
        const gap = (last7Days[i].date - last7Days[i - 1].date) / (1000 * 60 * 60);
        if (gap < 24) shortRecoveryCount++;
    }

    const insufficientRecovery = last7Days.length > 0
        ? (shortRecoveryCount / last7Days.length) * 100 : 0;

    return { spikeLoad: spikeRisk, recentHighLoad, insufficientRecovery };
};

RPETracker.prototype.getInjuryPreventionRecommendations = function(riskLevel, factors, ratio, playerId) {
    const recommendations = [];

    switch (riskLevel) {
        case 'high':
            recommendations.push('🛑 Descanso activo durante 2-3 días');
            recommendations.push('🧘 Sesiones de recuperación: estiramientos, movilidad, masajes');
            recommendations.push('💧 Priorizar hidratación y nutrición');
            recommendations.push('😴 Asegurar 8+ horas de sueño');
            recommendations.push('📉 Reducir carga 40-50% en próximas sesiones');
            break;
        case 'moderate':
            recommendations.push('⚠️ Reducir intensidad 20-30% en próxima sesión');
            recommendations.push('🔄 Alternar días intensos con recuperación');
            recommendations.push('🎯 Evitar ejercicios de alto impacto temporalmente');
            recommendations.push('💆 Incluir sesiones de recuperación activa');
            break;
        case 'low':
            recommendations.push('👁️ Monitorizar síntomas de fatiga');
            recommendations.push('⚖️ Mantener balance entre carga y recuperación');
            recommendations.push('📊 Continuar registrando RPE consistentemente');
            break;
        case 'minimal':
            recommendations.push('✅ Condiciones óptimas para progresión');
            recommendations.push('📈 Puede aumentar carga gradualmente (5-10%)');
            recommendations.push('💪 Mantener variedad en entrenamientos');
            break;
    }

    const r = parseFloat(ratio.ratio) || 0;
    const _tRec = this.getPlayerThresholds(playerId); if (r > _tRec.high) recommendations.push('🚨 Ratio A:C crítico: reducir carga ya');
    if (factors.spikeLoad > 50)            recommendations.push('📊 Detectado pico de carga: evitar aumentos bruscos');
    if (factors.insufficientRecovery > 50) recommendations.push('⏰ Aumentar tiempo entre sesiones (48h mínimo)');

    return recommendations;
};

// ========== RENDER INJURY PREDICTION UI ==========

// Jugadoras con el detalle abierto (se conserva al repintar)
RPETracker.prototype._predState = { expanded: new Set() };

const RISK_LEVELS = {
    high:     { order: 4, label: 'Alto' },
    moderate: { order: 3, label: 'Moderado' },
    low:      { order: 2, label: 'Bajo' },
    minimal:  { order: 1, label: 'Mínimo' },
    unknown:  { order: 0, label: 'Sin datos' },
};

// Lista compacta en Lesiones → Gestión: una fila por jugadora, de más a menos riesgo
RPETracker.prototype.renderInjuryPredictionDashboard = function() {
    const container = document.getElementById('injuryPredictionView');
    if (!container) return;

    // Las predicciones de riesgo pueden usar tendencias a medio plazo que
    // excedan la ventana de ~4 meses cargada al iniciar. Si el histórico
    // completo aún no está cargado, lo cargamos en segundo plano y
    // re-renderizamos cuando esté listo (no bloquea el render inicial).
    if (!this._fullHistoryLoaded) {
        this.ensureFullSessionHistory().then(() => {
            if (this.currentView === 'injury' && this._injuryHubTab === 'gestion') this.renderInjuryPredictionDashboard();
        });
    }

    const rows = this.activePlayers   // el riesgo se predice para la plantilla actual
        .map(player => ({ player, pred: this.predictInjuryRisk(player.id) }))
        .sort((a, b) => RISK_LEVELS[b.pred.riskLevel].order - RISK_LEVELS[a.pred.riskLevel].order
            || b.pred.probability - a.pred.probability);

    container.innerHTML = `
        <h3 class="ijh-section-title ijh-risk-title">Riesgo de lesión · próximos 7 días</h3>
        ${rows.length
            ? `<div class="risk-list">${rows.map(r => this._renderRiskRow(r.player, r.pred)).join('')}</div>`
            : '<div class="pred-empty">No hay jugadoras registradas.</div>'}
        <details class="pred-how-details">
            <summary class="pred-how-summary">
                <span>Cómo se calcula</span>
                <span class="pred-how-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="pred-how-body">
                <p>El sistema combina <strong>6 factores ponderados</strong> para estimar el riesgo de lesión en los próximos 7 días:</p>
                <div class="pred-how-grid">
                    <div class="pred-how-item"><strong>30%</strong> Ratio Agudo:Crónico (A:C) — compara la carga reciente vs. la habitual</div>
                    <div class="pred-how-item"><strong>25%</strong> Picos de carga — detecta aumentos bruscos semana a semana (&gt;30%)</div>
                    <div class="pred-how-item"><strong>15%</strong> Monotonía — variabilidad de las cargas de entrenamiento</div>
                    <div class="pred-how-item"><strong>15%</strong> Strain — producto de carga semanal × monotonía</div>
                    <div class="pred-how-item"><strong>10%</strong> Carga reciente — sesiones con RPE ≥ 8 en los últimos 3 días</div>
                    <div class="pred-how-item"><strong>5%</strong> Recuperación — sesiones con menos de 24h de descanso entre sí</div>
                </div>
                <p class="pred-how-note">Requiere <strong>mínimo 8 sesiones</strong> por jugadora para activar la predicción (confianza plena con 14+). Metodología basada en ACWR (Hulin et al., 2016) y Strain de Foster.</p>
            </div>
        </details>`;
};

RPETracker.prototype._renderRiskRow = function(player, pred) {
    const known = pred.riskLevel !== 'unknown';
    const lowData = pred.confidence === 'low';
    const injured = (this.injuries || []).some(i => i.playerId === player.id && i.status === 'active');
    const notes = [injured ? 'Lesionada' : '', lowData ? '⚠️ pocos datos' : ''].filter(Boolean).join(' · ');

    const factors = pred.factors.length ? `
        <div class="pred-factors">
            <div class="pred-factors-title">Factores de riesgo</div>
            ${pred.factors.map(f => `
                <div class="pred-factor-row pred-factor--${f.status}">
                    <span class="pred-factor-name">${f.name}</span>
                    <span class="pred-factor-value">${f.value}</span>
                    <span class="pred-factor-impact">${f.impact}</span>
                </div>`).join('')}
        </div>` : '';

    // A una lesionada no se le recomienda cambiar la carga de equipo
    const recs = !injured && pred.recommendations.length ? `
        <div class="pred-recs-title">Recomendaciones</div>
        <ul class="pred-recs">${pred.recommendations.map(r => `<li>${r}</li>`).join('')}</ul>` : '';

    return `
        <details class="risk-row" ${this._predState.expanded.has(player.id) ? 'open' : ''}
            ontoggle="window.rpeTracker?._predState.expanded[this.open ? 'add' : 'delete']('${player.id}')">
            <summary>
                <span class="risk-name">${esc(player.name)}${notes ? `<small>${notes}</small>` : ''}</span>
                <span class="pred-level-badge pred-level-badge--${pred.riskLevel}">${RISK_LEVELS[pred.riskLevel].label}</span>
                <span class="risk-pct">${known ? `${pred.probability}%` : '—'}</span>
                <span class="risk-chevron" aria-hidden="true">›</span>
            </summary>
            <div class="risk-body">
                ${injured ? '' : `<p class="pred-message" style="border-left-color:${pred.colorHex}">${pred.message}</p>`}
                ${lowData ? `<p>${pred.sessionCount} de 14 sesiones registradas: la estimación mejora con más datos.</p>` : ''}
                ${factors}
                ${recs}
            </div>
        </details>`;
};
