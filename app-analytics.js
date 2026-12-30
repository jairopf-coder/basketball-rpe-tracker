// app-analytics.js — Módulo de analíticas: evolución, A:C, Foster, RPE plan vs real (extraído de app.js V24)
//
// Subpestañas (mismo patrón que gps-tracking-analytics.js / _gpsAnSwitchTab):
// 'evolution'  -> Ratio A:C del equipo o de una jugadora (carga, Foster y temporada). Por defecto
// 'planreal'   -> RPE Planificado vs. Percibido
// 'comparison' -> Comparativa de Jugadoras + Comparador
RPETracker.prototype._setAnalyticsTab = function(tab) {
    this._analyticsTab = tab;
    this.renderAnalytics();
};

RPETracker.prototype.renderAnalytics = function() {
    const container = document.getElementById('analyticsContent');
    if (!container) return;

    if (this.players.length === 0) {
        container.innerHTML = `
            <div class="empty-state active">
                <div class="empty-icon">📈</div>
                <h3>No hay datos para analizar</h3>
                <p>Añade jugadoras y registra sesiones para ver el análisis</p>
            </div>
        `;
        return;
    }

    if (!this._analyticsTab) this._analyticsTab = 'evolution';
    const tab = this._analyticsTab;

    container.innerHTML = `
        <div class="an-tabs">
            <button class="an-tab ${tab === 'evolution' ? 'active' : ''}" onclick="window.rpeTracker._setAnalyticsTab('evolution')">${Icon.html('calendar-stats')}Evolución</button>
            <button class="an-tab ${tab === 'planreal' ? 'active' : ''}" onclick="window.rpeTracker._setAnalyticsTab('planreal')">${Icon.html('clipboard-check')}RPE Plan vs Real</button>
            <button class="an-tab ${tab === 'comparison' ? 'active' : ''}" onclick="window.rpeTracker._setAnalyticsTab('comparison')">${Icon.html('chart-bar')}Comparativa</button>
        </div>
        <div id="analyticsTabContent" style="padding-top:10px;"></div>
    `;

    this._renderAnalyticsTabContent();
};

RPETracker.prototype._renderAnalyticsTabContent = function() {
    const el = document.getElementById('analyticsTabContent');
    if (!el) return;
    const tab = this._analyticsTab || 'evolution';

    if (tab === 'planreal') {
        el.innerHTML = `<div class="an-section-block" id="rpePlanVsRealBlock">${this._renderRpePlanVsReal()}</div>`;

    } else if (tab === 'comparison') {
        el.innerHTML = `
            <div class="an-section-block">${this.renderPlayerComparison()}</div>
            <div id="comparisonModule"></div>`;
        setTimeout(() => this.renderComparisonModule(), 50);

    } else {
        el.innerHTML = `<div id="evolutionCharts"></div>`;
        this.renderEvolutionCharts();
    }
};

RPETracker.prototype._renderRpePlanVsReal = function() {
    const INTENSITY_RPE = { none: 0, low: 4, medium: 6, high: 7.5, max: 9 };
    const INTENSITY_LABEL = { none: 'Descanso', low: 'Baja', medium: 'Media', high: 'Alta', max: 'Máx.' };
    const DAY_KEYS = ['dom','lun','mar','mie','jue','vie','sab'];

    // Cada semana tiene su propio plan guardado (ya no es una única plantilla
    // repetida): para cada sesión se busca el plan de SU semana concreta.
    // Si esa semana no llegó a guardarse nunca, se usa la plantilla antigua
    // (legacyTemplate) solo como referencia orientativa para no perder de
    // golpe el histórico de comparación de semanas anteriores a esta mejora.
    const buildPlanSlot = (dateObj, slot) => {
        if (typeof this.getWeekPlanDays !== 'function') return null;
        const dayKey = DAY_KEYS[dateObj.getDay()];
        const dayPlan = this.getWeekPlanDays(dateObj)[dayKey] || {};
        const s = dayPlan[slot];
        if (!s || !s.enabled || s.type === 'rest') return null;
        return {
            intensity: s.intensity || 'none',
            plannedRpe: INTENSITY_RPE[s.intensity] || 0,
            intensityLabel: INTENSITY_LABEL[s.intensity] || '—',
            type: s.type || 'training',
            focus: s.focus || '',
            duration: s.duration || 0
        };
    };

    // ¿Hay algún plan configurado en las últimas 8 semanas? (independiente de
    // si hay sesiones registradas que además coincidan con él)
    let hasPlan = false;
    if (typeof this.getWeekPlanDays === 'function') {
        for (let wOff = -8; wOff <= 0 && !hasPlan; wOff++) {
            const wDate = new Date(); wDate.setDate(wDate.getDate() + wOff * 7);
            const wDays = this.getWeekPlanDays(wDate);
            hasPlan = Object.values(wDays).some(d =>
                ['morning','afternoon'].some(sl => d[sl]?.enabled && d[sl]?.type !== 'rest'));
        }
    }

    // Build rows: for each session in last 8 weeks, try to match to plan slot
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 56); // 8 weeks back
    // Se compara con el plan del EQUIPO: sin las sesiones de jugadoras fuera del grupo ese día
    const recentSessions = this.getTeamSessions(this.sessions).filter(s => {
        if (!s.date || !s.rpe) return false;
        return new Date(s.date) >= cutoff;
    });

    const rows = [];
    recentSessions.forEach(s => {
        const dateObj = new Date(s.date);
        const slot    = s.timeOfDay || 'morning';
        const planSlot = buildPlanSlot(dateObj, slot);
        if (!planSlot) return; // no plan para ese slot — se omite
        if (planSlot.plannedRpe === 0) return; // rest day — skip

        const player = this.players.find(p => p.id === s.playerId);
        if (!player) return;

        const delta = parseFloat((s.rpe - planSlot.plannedRpe).toFixed(1));
        const absDelta = Math.abs(delta);
        const isMismatch = absDelta >= 2;
        const isHighMismatch = absDelta >= 3;
        let deltaIcon = '', deltaColor = 'var(--text-secondary)';
        if (isMismatch) {
            deltaIcon = delta > 0 ? '▲' : '▼';
            deltaColor = isHighMismatch ? '#f44336' : '#ff9800';
        } else {
            deltaIcon = '✓';
            deltaColor = '#4caf50';
        }

        rows.push({ session: s, player, planSlot, delta, isMismatch, isHighMismatch, deltaIcon, deltaColor });
    });

    // Player filter state (stored on instance)
    const filterPlayer = this._pvr_playerFilter || 'all';

    const filteredRows = filterPlayer === 'all'
        ? rows
        : rows.filter(r => r.player.id === filterPlayer);

    const playerOptions = this.players
        .filter(p => rows.some(r => r.player.id === p.id))
        .map(p => `<option value="${p.id}"${filterPlayer === p.id ? ' selected' : ''}>${esc(this.playerLabel(p))}</option>`)
        .join('');

    // Las 5 sesiones más recientes con plan; solo la última sale abierta
    const rowBySession = new Map(filteredRows.map(r => [r.session, r]));
    const groupsHTML = this._groupSessions(filteredRows.map(r => r.session)).slice(0, 5).map((group, index) => {
        const key = `pvr:${group.key}`;
        const open = this._sessionOpen?.has(key) ? this._sessionOpen.get(key) : index === 0;
        return this._pvrGroupHTML(key, group, group.items.map(s => rowBySession.get(s)), open);
    }).join('');

    return `
    <div class="an-section-title-row">
        <h4 class="an-section-title">📋 RPE Planificado vs. Percibido</h4>
    </div>
    ${!hasPlan ? `
    <div class="pvr-no-plan">
        <span>📅</span> No hay plan semanal configurado. Actívalo en la pestaña <strong>Planificación</strong> para cruzar los datos.
    </div>` : rows.length === 0 ? `
    <div class="pvr-no-plan">
        <span>📋</span> No hay sesiones recientes que coincidan con el plan semanal (últimas 8 semanas).
    </div>` : `
    <div class="pvr-controls">
        <label class="pvr-filter-label">Jugadora:
            <select class="pvr-player-select" onchange="window.rpeTracker?._pvrSetFilter(this.value)">
                <option value="all"${filterPlayer === 'all' ? ' selected' : ''}>Todas</option>
                ${playerOptions}
            </select>
        </label>
        <span class="pvr-legend">
            <span style="color:#4caf50">✓ OK</span>
            <span style="color:#ff9800">▲▼ ≥2 pts</span>
            <span style="color:#f44336">▲▼ ≥3 pts (crítico)</span>
        </span>
    </div>
    ${groupsHTML || '<p class="pvr-empty">Sin sesiones con plan para esta jugadora</p>'}`}`;
};

// Cabecera: lo común a toda la sesión (fecha, turno y plan) y cuántas jugadoras se desajustan
RPETracker.prototype._pvrGroupHTML = function(key, group, rows, open) {
    const { planSlot } = rows[0];
    const turn = group.timeOfDay === 'afternoon' ? 'Tarde' : 'Mañana';
    const typeName = this.getSessionTypeName(group.type);
    const typeText = typeName === 'Entrenamiento' || typeName === 'Partido' ? '' : ` · ${typeName}`;
    const icon = {training:'🏀',match:'🏟️',shooting:'🎯',gym:'🏋️',recovery:'💪'}[group.type] || '🏀';
    const mismatches = rows.filter(r => r.isMismatch).length;
    const color = rows.some(r => r.isHighMismatch) ? '#f44336' : mismatches ? '#ff9800' : '#4caf50';

    const body = [...rows]
        .sort((a, b) => a.player.name.localeCompare(b.player.name))
        .map(r => `
        <tr class="pvr-row${r.isMismatch ? ' pvr-row--mismatch' : ''}${r.isHighMismatch ? ' pvr-row--high' : ''}">
            <td class="pvr-player">
                ${PlayerTokens.avatar(r.player, 20, '0.6rem')}
                <span>${esc(r.player.name.split(' ')[0])}</span>
            </td>
            <td class="pvr-rpe-val">${esc(r.session.rpe)}</td>
            <td class="pvr-delta" style="color:${r.deltaColor}">
                <span class="pvr-delta-icon">${r.deltaIcon}</span>
                <span>${r.delta > 0 ? '+' : ''}${r.delta}</span>
            </td>
        </tr>`).join('');

    return `<details class="session-group" data-key="${esc(key)}"${open ? ' open' : ''}>
        <summary class="session-summary" onclick="window.rpeTracker?._rememberSessionToggle(this.parentElement)">
            <span class="session-icon ${esc(group.type)}" role="img" aria-label="${esc(typeName)}">${icon}</span>
            <span class="session-summary-text">
                <span class="session-summary-date">${this._sessionDateHTML(group.date)}</span>
                <span class="session-summary-meta">${turn}${esc(typeText)} · Plan ${planSlot.plannedRpe} (${planSlot.intensityLabel})</span>
            </span>
            <span class="session-rpe">
                <span class="session-rpe-number" style="color:${color}">${mismatches || '✓'}</span>
                <span class="session-rpe-label">${mismatches === 0 ? 'en plan' : mismatches === 1 ? 'desajuste' : 'desajustes'}</span>
            </span>
        </summary>
        <div class="pvr-table-wrap">
            <table class="pvr-table">
                <thead><tr><th>Jugadora</th><th>RPE real</th><th>Diferencia</th></tr></thead>
                <tbody>${body}</tbody>
            </table>
        </div>
    </details>`;
};

RPETracker.prototype._pvrSetFilter = function(playerId) {
    this._pvr_playerFilter = playerId;
    const block = document.getElementById('rpePlanVsRealBlock');
    if (block) block.innerHTML = this._renderRpePlanVsReal();
};

RPETracker.prototype._calcFosterMetrics = function(playerId) {
    const MATCH_MULT = RPETracker.MATCH_LOAD_MULTIPLIER;
    const now = new Date();
    const dailyLoads = [];
    for (let i = 6; i >= 0; i--) {
        const dayStart = new Date(now); dayStart.setDate(dayStart.getDate() - i); dayStart.setHours(0,0,0,0);
        const dayEnd   = new Date(dayStart); dayEnd.setHours(23,59,59,999);
        const load = this.sessions
            .filter(s => s.playerId === playerId)
            .filter(s => { const sd = new Date(s.date); return sd >= dayStart && sd <= dayEnd; })
            .reduce((sum, s) => sum + (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? MATCH_MULT : 1), 0);
        dailyLoads.push(load);
    }
    const total7d = dailyLoads.reduce((a, b) => a + b, 0);
    const mean7d  = total7d / 7;
    const variance = dailyLoads.reduce((acc, v) => acc + Math.pow(v - mean7d, 2), 0) / 7;
    const sd7d    = Math.sqrt(variance);
    const monotony = sd7d > 0 ? mean7d / sd7d : null;
    const strain   = monotony !== null ? total7d * monotony : null;
    return { dailyLoads, total7d: Math.round(total7d), mean7d: Math.round(mean7d), sd7d: Math.round(sd7d), monotony, strain };
};

RPETracker.prototype._renderFosterBlock = function(player) {
    const m = this._calcFosterMetrics(player.id);
    if (m.total7d === 0) return `<div class="foster-block foster-block--empty">Sin carga en los últimos 7 días</div>`;

    const monoVal  = m.monotony !== null ? m.monotony.toFixed(2) : '—';
    const strainVal = m.strain !== null ? Math.round(m.strain).toLocaleString('es-ES') : '—';

    // Semáforo monotonía
    const monoCls = m.monotony === null ? 'foster-pill--neutral'
        : m.monotony > 2   ? 'foster-pill--danger'
        : m.monotony > 1.5 ? 'foster-pill--warning'
        : 'foster-pill--ok';
    const monoIcon = m.monotony === null ? '—' : m.monotony > 2 ? '🔴' : m.monotony > 1.5 ? '🟠' : '🟢';

    // Semáforo strain
    const strainCls = m.strain === null ? 'foster-pill--neutral'
        : m.strain > 6000 ? 'foster-pill--danger'
        : m.strain > 4500 ? 'foster-pill--warning'
        : 'foster-pill--ok';
    const strainIcon = m.strain === null ? '—' : m.strain > 6000 ? '🔴' : m.strain > 4500 ? '🟠' : '🟢';

    return `<div class="foster-block">
        <div class="foster-row">
            <div class="foster-metric">
                <span class="foster-label">Monotonía</span>
                <span class="foster-pill ${monoCls}">${monoIcon} ${monoVal}</span>
                <span class="foster-hint">umbral &gt;2</span>
            </div>
            <div class="foster-metric">
                <span class="foster-label">Strain</span>
                <span class="foster-pill ${strainCls}">${strainIcon} ${strainVal} UA</span>
                <span class="foster-hint">umbral &gt;6000</span>
            </div>
            <div class="foster-metric foster-metric--load">
                <span class="foster-label">Carga 7d</span>
                <span class="foster-value">${m.total7d.toLocaleString('es-ES')} UA</span>
                <span class="foster-hint">media ${m.mean7d} · SD ${m.sd7d}</span>
            </div>
        </div>
    </div>`;
};

RPETracker.EVOLUTION_PERIODS = [14, 28, 56, 90];

// Jugadora elegida en Evolución; null = vista de equipo
RPETracker.prototype._evoPlayer = function() {
    return this.playersForHistory().find(p => p.id === this._evoPlayerId) || null;
};

RPETracker.prototype._renderEvoChips = function(selected) {
    const chip = (id, active, content) => `<button type="button" class="chart-chip${active ? ' chart-chip--active' : ''}"
        data-pid="${id}" aria-pressed="${active}" onclick="window.rpeTracker?.setEvoPlayer('${id}')">${content}</button>`;

    const players = this.playersForHistory().map(p => {
        const ratio = this.calculateAcuteChronicRatio(p.id).ratio;
        const color = ratio === 'N/A' ? '#999' : this.getRatioColor(parseFloat(ratio), p.id);
        return chip(p.id, p === selected, `${PlayerTokens.avatar(p, 20, '0.55rem')}
            <span class="chart-chip-name">${esc(this.playerChipLabel(p))}</span>
            <span class="chart-chip-ratio" style="color:${color}">${ratio === 'N/A' ? '—' : ratio}</span>`);
    }).join('');

    return chip('', !selected, '<span class="chart-chip-name chart-chip-name--team">Equipo</span>') + players;
};

RPETracker.prototype._renderEvoTeam = function() {
    return `<div class="chart-container">
        <div class="chart-header"><h4>Ratio A:C del equipo</h4></div>
        <div class="chart-box chart-box--team"><canvas id="evo-team-chart"></canvas></div>
        <p class="evo-hint">Toca un nombre de la leyenda para ocultar su línea, o una jugadora arriba para ver su detalle.</p>
    </div>`;
};

RPETracker.prototype._renderEvoPlayer = function(p) {
    const title = `${esc(p.name)}${p.number ? ` #${esc(p.number)}` : ''}`;
    if (!this.sessions.some(s => s.playerId === p.id)) {
        return `<div class="chart-container"><h4>${title}</h4><p class="evo-hint">Sin sesiones registradas todavía.</p></div>`;
    }
    return `<div class="evolution-player-row">
        <div class="chart-container">
            <div class="chart-header"><h4>${title} — Ratio A:C y carga diaria</h4></div>
            <div class="chart-box"><canvas id="chart-${p.id}"></canvas></div>
            ${this._renderFosterBlock(p)}
        </div>
        <div class="chart-container">
            <div class="chart-header">
                <h4>Temporada — UA semanal</h4>
                <span class="evo-hint"><span style="color:#e53935">●</span> Lesión &nbsp; <span style="color:#fb8c00">●</span> Partido</span>
            </div>
            <div class="chart-box"><canvas id="season-chart-${p.id}"></canvas></div>
        </div>
    </div>`;
};

RPETracker.prototype._renderEwmaInfo = function() {
    const open = Store.getString('ewmaOpen') === 'true';
    return `<details class="ewma-info-box" id="ewmaDetails" ${open ? 'open' : ''}>
        <summary class="ewma-summary">
            <span>ℹ️ Método EWMA — ¿Cómo se calcula el ratio A:C?</span>
            <span class="ewma-toggle-hint">ver más</span>
        </summary>
        <div class="ewma-body">
            <p style="margin-bottom:0.5rem"><strong>Carga = RPE × Duración</strong> (método sRPE)</p>
            <p style="margin-bottom:0.5rem">Esta app usa el <strong>método EWMA</strong>, el estándar científico usado por equipos profesionales para calcular el ratio Agudo:Crónico.</p>
            <p style="margin-bottom:0.5rem"><strong>Interpretación del Ratio:</strong></p>
            <ul style="margin-left:1.5rem;color:var(--gray)">
                <li><strong style="color:#2e7d32">0.8–1.3 (Verde):</strong> 🟢 Zona óptima</li>
                <li><strong style="color:#ef6c00">1.3–1.5 (Naranja):</strong> 🟠 Precaución</li>
                <li><strong style="color:#c62828">&gt;1.5 (Rojo):</strong> 🔴 Peligro</li>
                <li><strong style="color:#1565c0">&lt;0.8 (Azul):</strong> 🔵 Descarga</li>
            </ul>
        </div>
    </details>`;
};

RPETracker.prototype.renderEvolutionCharts = function() {
    const container = document.getElementById('evolutionCharts');
    if (!container) return;
    // Liberar los gráficos anteriores antes de sustituir sus canvas
    container.querySelectorAll('canvas').forEach(c => c._chartInstance?.destroy());

    const player = this._evoPlayer();
    const days = this._evoDays || 28;
    const periods = RPETracker.EVOLUTION_PERIODS.map(d => `<button type="button" class="chart-period-btn${d === days ? ' active' : ''}"
        aria-pressed="${d === days}" data-days="${d}" onclick="window.rpeTracker?.setEvoPeriod(${d})">${d}d</button>`).join('');

    container.innerHTML = `
        <div class="chart-chips-wrap" role="group" aria-label="Equipo o jugadora">${this._renderEvoChips(player)}</div>
        <div class="chart-period-btns evo-periods" role="group" aria-label="Periodo del ratio A:C">${periods}</div>
        ${player ? this._renderEvoPlayer(player) : this._renderEvoTeam()}
        ${this._renderEwmaInfo()}
    `;

    requestAnimationFrame(() => {
        if (!player) return this._drawACCurveChart();
        this.renderPlayerEvolutionChart(player.id, days);
        this.renderPlayerSeasonChart(player.id);
    });
};

// Repinta y devuelve el foco al botón pulsado (teclado y lectores de pantalla)
RPETracker.prototype._rerenderEvolution = function(focusSelector) {
    this.renderEvolutionCharts();
    document.querySelector(`#evolutionCharts ${focusSelector}`)?.focus({ preventScroll: true });
};

RPETracker.prototype.setEvoPlayer = function(playerId) {
    this._evoPlayerId = playerId || null;
    this._rerenderEvolution(`[data-pid="${playerId}"]`);
};

RPETracker.prototype.setEvoPeriod = function(days) {
    this._evoDays = days;
    this._rerenderEvolution(`[data-days="${days}"]`);
};

// Zonas de fondo y líneas de umbral del ratio A:C (equipo y jugadora)
RPETracker.prototype._acZonePlugin = function({ low, opt, high }) {
    return {
        id: 'ratioZones',
        beforeDraw(chart) {
            const { ctx, chartArea: ca, scales: { y } } = chart;
            if (!ca) return;
            const dark = document.documentElement.getAttribute('data-theme') === 'dark';
            const zones = [
                [0, low, dark ? 'rgba(30,120,220,0.22)' : 'rgba(21,101,192,0.13)', 'Baja carga'],
                [low, opt, dark ? 'rgba(34,168,97,0.22)' : 'rgba(76,175,80,0.16)', 'Óptimo'],
                [opt, high, dark ? 'rgba(245,166,35,0.28)' : 'rgba(255,152,0,0.20)', 'Precaución'],
                [high, 3, dark ? 'rgba(229,57,53,0.25)' : 'rgba(244,67,54,0.15)', 'Alto riesgo'],
            ];
            const ink = a => dark ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
            ctx.save();
            ctx.font = '10px system-ui, sans-serif';
            zones.forEach(([min, max, color, label]) => {
                const top = Math.max(y.getPixelForValue(max), ca.top);
                const bottom = Math.min(y.getPixelForValue(min), ca.bottom);
                if (bottom <= top) return;
                ctx.fillStyle = color;
                ctx.fillRect(ca.left, top, ca.width, bottom - top);
                if (bottom - top <= 12) return;
                ctx.fillStyle = ink(0.55);
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, ca.right - 6, (top + bottom) / 2);
            });
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = ink(0.25);
            ctx.lineWidth = 1.5;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            [low, opt, high].forEach(v => {
                const py = y.getPixelForValue(v);
                if (py < ca.top || py > ca.bottom) return;
                ctx.beginPath();
                ctx.moveTo(ca.left, py);
                ctx.lineTo(ca.right, py);
                ctx.stroke();
                ctx.fillStyle = ink(0.45);
                ctx.fillText(String(v), ca.left + 3, py - 2);
            });
            ctx.restore();
        }
    };
};

RPETracker.prototype._drawACCurveChart = function() {
    const canvas = document.getElementById('evo-team-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    canvas._chartInstance?.destroy();

    const days    = this._evoDays || 28;
    const now     = new Date();
    const labels  = [];
    for (let d = days - 1; d >= 0; d--) {
        const dt = new Date(now);
        dt.setDate(now.getDate() - d);
        labels.push(formatDM(dt));
    }

    const datasets = [];
    this.activePlayers.forEach(p => {
        const color = PlayerTokens.get(p);
        const label = p.name + (p.number ? ` #${p.number}` : '');

        datasets.push({
            label,
            data: this.acRatioSeries(p.id, days),
            borderColor: color,
            backgroundColor: color + '18',
            borderWidth: 2,
            pointRadius: 2,
            tension: 0.35,
            spanGaps: false
        });
    });

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridC  = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    // Se lee el color real ya calculado por el CSS (--text-secondary) en vez de
    // un valor fijo, para que los ejes siempre tengan buen contraste en el tema
    // activo. Si por lo que sea el navegador aún no tiene el valor calculado
    // (string vacío), se usa un color de reserva fijo — nunca queda "undefined".
    const cssTextSecondary = getComputedStyle(document.documentElement)
        .getPropertyValue('--text-secondary').trim();
    const textC = cssTextSecondary || (isDark ? '#c4c4cc' : '#3f3f46');
    // Nombres de jugadoras en la leyenda: blanco en modo oscuro para que
    // destaquen más; en modo claro se mantiene el mismo color que los ejes.
    const legendTextC = isDark ? '#ffffff' : textC;

    canvas._chartInstance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        plugins: [this._acZonePlugin(this.getPlayerThresholds(null))],
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 300 },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        boxWidth: 12, font: { size: 11 }, color: legendTextC,
                        generateLabels: chart => chart.data.datasets.map((ds, i) => ({
                            text: ds.label,
                            fillStyle: ds.borderColor || '#999',
                            strokeStyle: ds.borderColor || '#999',
                            fontColor: legendTextC,
                            lineWidth: 2,
                            hidden: !chart.isDatasetVisible(i),
                            datasetIndex: i
                        }))
                    }
                },
                tooltip: { mode: 'index', intersect: false,
                    callbacks: { label: ctx => `${ctx.dataset.label}: ${ctx.raw?.toFixed(2) ?? '—'}` }
                }
            },
            scales: {
                x: { ticks: { color: textC, maxTicksLimit: 7, font: { size: 10 } }, grid: { color: gridC } },
                y: { min: 0, max: 2.5, ticks: { color: textC, font: { size: 10 } }, grid: { color: gridC } }
            }
        }
    });
};

RPETracker.prototype.renderPlayerEvolutionChart = function(playerId, daysBack = 30) {
    const canvasId = `chart-${playerId}`;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    // Destroy previous Chart.js instance if it exists
    if (canvas._chartInstance) {
        canvas._chartInstance.destroy();
        canvas._chartInstance = null;
    }

    const MATCH_MULT = RPETracker.MATCH_LOAD_MULTIPLIER;
    const playerSessions = this.sessions
        .filter(s => s.playerId === playerId)
        .map(s => ({ ...s, date: new Date(s.date), load: (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? MATCH_MULT : 1) }))
        .sort((a, b) => a.date - b.date);

    if (playerSessions.length === 0) return;

    const now = new Date();
    const labels = [];
    const loadData = [];
    const ratioData = this.acRatioSeries(playerId, daysBack + 1);

    for (let i = daysBack; i >= 0; i--) {
        const currentDate = new Date(now);
        currentDate.setDate(currentDate.getDate() - i);
        currentDate.setHours(0, 0, 0, 0);

        const dailyLoad = playerSessions
            .filter(s => new Date(s.date).setHours(0, 0, 0, 0) === currentDate.getTime())
            .reduce((sum, s) => sum + s.load, 0);

        labels.push(`${currentDate.getDate()}/${currentDate.getMonth() + 1}`);
        loadData.push(dailyLoad);
    }

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridColor  = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
    const textColor  = isDark ? '#aaa' : '#666';

    const instance = new Chart(canvas.getContext('2d'), {
        type: 'line',
        plugins: [this._acZonePlugin(this.getPlayerThresholds(playerId))],
        data: {
            labels,
            datasets: [
                {
                    label: 'Ratio A:C',
                    data: ratioData,
                    borderColor: '#ff6600',
                    backgroundColor: 'rgba(255,102,0,0.08)',
                    fill: false,
                    tension: 0.35,
                    pointRadius: (ctx) => (ratioData[ctx.dataIndex] > 0 ? 3 : 0),
                    pointHoverRadius: 6,
                    pointBackgroundColor: (ctx) => {
                        const v = ratioData[ctx.dataIndex];
                        if (v <= 0) return 'transparent';
                        const _tPt = this.getPlayerThresholds(playerId);
                        if (v < _tPt.low)   return '#1565c0';
                        if (v <= _tPt.opt)  return '#2e7d32';
                        if (v <= _tPt.high) return '#ef6c00';
                        return '#c62828';
                    },
                    borderWidth: 2,
                    yAxisID: 'y',
                },
                {
                    label: 'Carga diaria',
                    data: loadData,
                    type: 'bar',
                    backgroundColor: 'rgba(33,150,243,0.18)',
                    borderColor: 'rgba(33,150,243,0.4)',
                    borderWidth: 1,
                    borderRadius: 2,
                    yAxisID: 'y2',
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 600, easing: 'easeOutQuart' },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    labels: { color: textColor, font: { size: 11, family: 'system-ui, -apple-system, sans-serif' }, boxWidth: 14 }
                },
                tooltip: {
                    backgroundColor: isDark ? 'rgba(30,30,30,0.92)' : 'rgba(255,255,255,0.96)',
                    titleColor: isDark ? '#fff' : '#111',
                    bodyColor: isDark ? '#ccc' : '#444',
                    borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)',
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        afterBody: (items) => {
                            const ratio = items.find(i => i.dataset.label === 'Ratio A:C');
                            if (!ratio) return [];
                            const v = ratio.raw;
                            if (v <= 0) return ['Estado: Sin datos'];
                            const _tTt = this.getPlayerThresholds(playerId);
                            if (v < _tTt.low)   return [`Estado: ⬇️ Descarga (${v.toFixed(2)})`];
                            if (v <= _tTt.opt)  return [`Estado: ✅ Óptimo (${v.toFixed(2)})`];
                            if (v <= _tTt.high) return [`Estado: ⚠️ Precaución (${v.toFixed(2)})`];
                            return [`Estado: 🚨 Peligro (${v.toFixed(2)})`];
                        }
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: textColor, font: { size: 10, family: 'system-ui, sans-serif' }, maxTicksLimit: 10 },
                    grid: { color: gridColor }
                },
                y: {
                    position: 'left',
                    min: 0,
                    max: 2.5,
                    ticks: {
                        color: textColor, font: { size: 10, family: 'system-ui, sans-serif' },
                        callback: v => v.toFixed(1)
                    },
                    grid: { color: gridColor },
                    title: { display: true, text: 'Ratio A:C', color: textColor, font: { size: 10 } }
                },
                y2: {
                    position: 'right',
                    min: 0,
                    grid: { drawOnChartArea: false },
                    ticks: { color: textColor, font: { size: 10, family: 'system-ui, sans-serif' } },
                    title: { display: true, text: 'Carga', color: textColor, font: { size: 10 } }
                }
            }
        }
    });

    canvas._chartInstance = instance;
};

RPETracker.prototype.renderPlayerSeasonChart = function(playerId) {
    const canvasId = `season-chart-${playerId}`;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    if (canvas._chartInstance) { canvas._chartInstance.destroy(); canvas._chartInstance = null; }

    const MATCH_MULT = RPETracker.MATCH_LOAD_MULTIPLIER;
    const playerSessions = this.sessions
        .filter(s => s.playerId === playerId)
        .map(s => ({
            ...s,
            date: s.date.slice(0, 10),
            load: (s.load || (s.rpe * (s.duration || 60))) * (s.type === 'match' ? MATCH_MULT : 1)
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

    if (playerSessions.length === 0) return;

    // Bucket by ISO week string YYYY-Www
    const toISOWeek = (dateStr) => {
        const d = new Date(dateStr + 'T00:00:00');
        const day = d.getDay() || 7;
        d.setDate(d.getDate() + 4 - day);
        const yearStart = new Date(d.getFullYear(), 0, 1);
        const wk = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
        return `${d.getFullYear()}-W${String(wk).padStart(2, '0')}`;
    };

    const weekMap = {};
    const weekMatches = {};
    playerSessions.forEach(s => {
        const w = toISOWeek(s.date);
        weekMap[w] = (weekMap[w] || 0) + s.load;
        if (s.type === 'match') weekMatches[w] = true;
    });

    const weeks = Object.keys(weekMap).sort();
    const loads = weeks.map(w => Math.round(weekMap[w]));
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textColor = isDark ? '#ccc' : '#555';
    const gridColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';

    // Injury markers as vertical lines
    const playerInjuries = (this.injuries || []).filter(i => i.playerId === playerId && i.startDate);
    const injuryWeeks = playerInjuries.map(i => toISOWeek(i.startDate.slice(0, 10)));

    const injuryLinePlugin = {
        id: 'injuryLines',
        afterDraw(chart) {
            const { ctx, chartArea: ca, scales: { x } } = chart;
            if (!ca) return;
            ctx.save();
            weeks.forEach((w, i) => {
                if (injuryWeeks.includes(w)) {
                    const xPos = x.getPixelForValue(i);
                    ctx.beginPath();
                    ctx.strokeStyle = 'rgba(229,57,53,0.85)';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([4, 3]);
                    ctx.moveTo(xPos, ca.top);
                    ctx.lineTo(xPos, ca.bottom);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }
            });
            ctx.restore();
        }
    };

    const barColor = alpha => weeks.map(w => weekMatches[w]
        ? `rgba(251,140,0,${alpha})`
        : (isDark ? `rgba(100,160,255,${alpha})` : `rgba(33,150,243,${alpha})`));

    const instance = new Chart(canvas, {
        type: 'bar',
        plugins: [injuryLinePlugin],
        data: {
            labels: weeks.map(w => w.replace('-W', ' S')),
            datasets: [{
                label: 'UA semanal',
                data: loads,
                backgroundColor: barColor(0.55),
                borderColor: barColor(0.85),
                borderWidth: 1,
                borderRadius: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 500 },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: isDark ? 'rgba(30,30,30,0.92)' : 'rgba(255,255,255,0.96)',
                    titleColor: isDark ? '#fff' : '#111',
                    bodyColor: isDark ? '#ccc' : '#444',
                    borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)',
                    borderWidth: 1,
                    callbacks: {
                        afterLabel: (item) => {
                            const w = weeks[item.dataIndex];
                            const parts = [];
                            if (weekMatches[w]) parts.push('🏟️ Partido esta semana');
                            if (injuryWeeks.includes(w)) parts.push('🔴 Lesión registrada');
                            return parts;
                        }
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: textColor,
                        font: { size: 10 },
                        maxRotation: 45,
                        autoSkip: true,
                        maxTicksLimit: 20
                    },
                    grid: { color: gridColor }
                },
                y: {
                    min: 0,
                    ticks: { color: textColor, font: { size: 10 } },
                    grid: { color: gridColor },
                    title: { display: true, text: 'UA', color: textColor, font: { size: 10 } }
                }
            }
        }
    });

    canvas._chartInstance = instance;
};

RPETracker.prototype.getRatioColor = function(ratio, playerId) {
    if (ratio === 'N/A') return '#999';
    const r = parseFloat(ratio);
    const t = this.getPlayerThresholds(playerId);
    if (r < t.low)   return '#1565c0'; // Blue - Detraining
    if (r <= t.opt)  return '#2e7d32'; // Green - Optimal
    if (r <= t.high) return '#ef6c00'; // Orange - Caution
    return '#c62828'; // Red - Danger
};


RPETracker.prototype.getRatioStatus = function(ratio) {
    if (ratio === 'N/A') return 'Sin datos';
    const r = parseFloat(ratio);
    const _tRS = this.getPlayerThresholds(null); if (r < _tRS.low) return '⬇️ Descarga';
    if (r <= 1.3) return '✅ Óptimo';
    if (r <= 1.5) return '⚠️ Precaución';
    return '🚨 Peligro';
};

