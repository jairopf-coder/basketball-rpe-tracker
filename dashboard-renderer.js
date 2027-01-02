// BasketballRPE-Web — dashboard-renderer.js
// Extracted from app.js (V21 refactor)
// Expone métodos renderDashboard y helpers asociados como RPETracker.prototype.*
// Depende de: ewma-calculator.js (readinessLabel, calculateAcuteChronicRatio, getPlayerThresholds)
//             security.js (ACCache, calcTeamFatigueIndex)
//             Skeleton (ui-helpers.js)

'use strict';

// ── Leyenda del ratio A:C (en móvil se abre con el botón de información) ──
RPETracker.prototype.toggleDashLegend = function(button) {
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    if (!open) return;
    // Se cierra al tocar en otro sitio o con Escape
    const close = e => {
        if (e.type === 'keydown' ? e.key !== 'Escape' : button.contains(e.target)) return;
        button.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', close, true);
        document.removeEventListener('keydown', close);
    };
    document.addEventListener('click', close, true);
    document.addEventListener('keydown', close);
};

// ── Recuentos de la tarjeta resumen ──────────────────────────────────
// Semana = lunes a domingo. Las medias usan solo semanas terminadas con algún entreno o partido,
// para que los parones y la semana a medias no las bajen.
RPETracker.prototype._dashSessionCounts = function(sessions, today) {
    const mondayOf = iso => {
        const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
        const date = new Date(y, m - 1, d);
        date.setDate(date.getDate() - (date.getDay() + 6) % 7);
        return toLocalISODate(date);
    };
    const thisMonday = mondayOf(today);
    const relevant = sessions.filter(s => ['training', 'match'].includes(s.type || 'training'));
    const count = list => ({
        training: this.countUniqueSessions(list.filter(s => (s.type || 'training') === 'training')),
        match:    this.countUniqueSessions(list.filter(s => s.type === 'match')),
    });
    const finished = relevant.filter(s => mondayOf(s.date) < thisMonday);
    const weeks = new Set(finished.map(s => mondayOf(s.date))).size;
    const done = count(finished);
    const average = n => (weeks ? (n / weeks).toFixed(1).replace('.', ',') : '—');
    return {
        week:   count(relevant.filter(s => mondayOf(s.date) === thisMonday)),
        season: count(relevant),
        weekly: { training: average(done.training), match: average(done.match) },
    };
};

// ── Gráfica «Carga equipo 7d» ──
RPETracker.prototype._drawTeamLoadChart = function(_teamSessions) {
    // Cada repintado crea un canvas nuevo: hay que cerrar la gráfica anterior o se acumulan
    this._teamLoadChart?.destroy();
    this._teamLoadChart = null;
    const canvas = document.getElementById('teamSparklineCanvas');
    if (!canvas) return;
    const now = new Date();
    const teamData = [];
    const dayLabels = [];
    const DAY_SHORT = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    for (let d = 6; d >= 0; d--) {
        const dayStart = new Date(now); dayStart.setDate(dayStart.getDate() - d); dayStart.setHours(0,0,0,0);
        const dayEnd   = new Date(dayStart); dayEnd.setHours(23,59,59,999);
        const dayLoad  = _teamSessions
            .filter(s => { const sd = new Date(s.date); return sd >= dayStart && sd <= dayEnd; })
            .reduce((sum, s) => sum + (s.load || s.rpe * (s.duration || 60)), 0);
        teamData.push(dayLoad);
        const isToday = d === 0;
        dayLabels.push(isToday ? 'Hoy' : DAY_SHORT[dayStart.getDay()]);
    }
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textCol = isDark ? '#888' : '#999';
    this._teamLoadChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels: dayLabels,
            datasets: [{
                data: teamData,
                backgroundColor: teamData.map((_, i) =>
                    i === 6 ? '#ff6600' : 'rgba(255,102,0,0.35)'),
                borderRadius: 3,
                borderSkipped: false,
            }]
        },
        options: {
            responsive: true,          // ocupa el ancho del contenedor .db-team-sparkline
            maintainAspectRatio: false,   // y su alto fijo
            animation: false,
            plugins: { legend: { display: false }, tooltip: {
                callbacks: { label: ctx => `Carga: ${ctx.raw}` }
            }},
            scales: {
                x: { ticks: { color: textCol, font: { size: 9 } }, grid: { display: false } },
                y: { display: false, beginAtZero: true }
            }
        }
    });
};

// ── renderDashboard ──────────────────────────────────────────────────
RPETracker.prototype.renderDashboard = function() {
    const container = document.getElementById('dashboardContent');
    if (!container) return;

    // Show skeleton while computing (clears automatically when we set innerHTML)
    if (container.children.length === 0 || container.querySelector('.skeleton-card')) {
        if (typeof Skeleton !== 'undefined') Skeleton.show(container, 4, '72px');
    }

    // Stats
    // Medias y recuentos de EQUIPO: sin las sesiones de jugadoras que ese día estaban fuera del
    // grupo (readaptación / trabajo individual). Siguen en su ficha y en su historial.
    const _teamSessions = typeof this.getTeamSessions === 'function' ? this.getTeamSessions(this.sessions) : this.sessions;
    const counts = this._dashSessionCounts(_teamSessions, toLocalISODate(new Date()));
    const isMobile = !!window.matchMedia?.('(max-width: 768px)').matches;
    const seasonOpen = !isMobile || this._seasonOpen === true;
    const avgRPE = _teamSessions.length > 0
        ? (_teamSessions.reduce((sum, s) => sum + s.rpe, 0) / _teamSessions.length).toFixed(1) : '—';
    const sevenDaysAgo = new Date(); sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const recent7 = _teamSessions.filter(s => new Date(s.date) >= sevenDaysAgo);
    const avgRPE7 = recent7.length > 0
        ? (recent7.reduce((s, x) => s + x.rpe, 0) / recent7.length).toFixed(1) : '—';

    // RPE medio de la última sesión (agrupando por fecha+turno+tipo, igual que countUniqueSessions)
    let avgRPELastSession = '—';
    if (_teamSessions.length > 0) {
        const sortedByDate = [..._teamSessions].sort((a, b) => new Date(b.date) - new Date(a.date));
        const last = sortedByDate[0];
        const lastKey = `${last.date.slice(0, 10)}_${last.timeOfDay || 'unknown'}_${last.type || 'training'}`;
        const lastSessionEntries = _teamSessions.filter(s =>
            `${s.date.slice(0, 10)}_${s.timeOfDay || 'unknown'}_${s.type || 'training'}` === lastKey
        );
        avgRPELastSession = (lastSessionEntries.reduce((sum, s) => sum + s.rpe, 0) / lastSessionEntries.length).toFixed(1);
    }

    // Active injuries
    const activeInjuries = (this.injuries || []).filter(i => i.status === 'active').length;

    // Wellness data — hoy
    const _wToday = toLocalISODate(new Date());
    const _wData  = this.wellnessData || [];
    const _pendingW = this.activePlayers.filter(p => !_wData.some(e => e.playerId === p.id && e.date === _wToday));

    // Build player data
    const getStatus = (r, playerId) => {
        const n = parseFloat(r);
        if (isNaN(n) || r === 'N/A') return { icon: '—', color: '#ccc', cls: 'wh-nodata', risk: -1 };
        const _tS = this.getPlayerThresholds(playerId || null);
        if (n > _tS.high) return { icon: '🔴', color: '#f44336', cls: 'wh-bad',  risk: 4 };
        if (n > _tS.opt)  return { icon: '🟠', color: '#ff9800', cls: 'wh-warn', risk: 3 };
        if (n < _tS.low)  return { icon: '🔵', color: '#2196f3', cls: 'wh-blue', risk: 1 };
        return           { icon: '🟢', color: '#4caf50', cls: 'wh-good', risk: 2 };
    };

    // Jugadoras que hoy NO entrenan con el grupo (lesión en fases 1-4 o marcadas "no disponible"):
    // su ratio A:C cae por falta de carga, no por descarga planificada, y sale "insuficiente" sin
    // ser un dato útil. Se listan al final con 🏥 en vez de ratio; su wellness y readiness se ven igual.
    const _isOutToday = id => this._acIsOutToday(id, _wToday);

    let players = this.activePlayers.map(player => {
        const ratio = this.calculateAcuteChronicRatio(player.id);
        const out = _isOutToday(player.id);
        const st = out ? { icon: '', color: 'var(--text-faint)', cls: 'wh-nodata', risk: -1 } : getStatus(ratio.ratio, player.id);
        return { player, ratio, st, out, r: out ? 0 : (parseFloat(ratio.ratio) || 0) };
    });

    // Orden fijo por riesgo: lo usan las alertas y la vista de día de partido.
    // El orden de la tabla de jugadoras lo elige la usuaria con las cabeceras (sortDashBy).
    players.sort((a, b) => b.st.risk - a.st.risk || b.r - a.r);
    // Las que no entrenan van siempre al final (el orden anterior se conserva dentro de cada grupo)
    players = [...players.filter(p => !p.out), ...players.filter(p => p.out)];

    // Grupos de disponibilidad: «no disp.» sigue la misma regla de participación que la tabla (lesión en
    // fases 1-4, no disponible o ausente). Alimentan las etiquetas-filtro, el KPI y la vista de partido.
    const availGroups = { ok: [], caution: [], out: [] };
    players.forEach(entry => {
        const r = parseFloat(entry.ratio.ratio);
        const t = this.getPlayerThresholds(entry.player.id);
        entry.group = entry.out ? 'out' : (r > t.high || (r > 0 && r < t.low)) ? 'caution' : 'ok';
        availGroups[entry.group].push({ player: entry.player, ratio: entry.ratio, r });
    });

    const pendingWellness = _pendingW.length;

    // ── Alertas de Inicio (dashboard-alerts.js): viven dentro del KPI «alerta/alertas» (total + panel al pulsarlo).
    //    Las entradas salen de _dashAlertsInputs(), la MISMA función que usan la insignia de Análisis y el icono de
    //    la app (_dashAlertsTotal), con las filas de jugadoras que esta tabla ya tiene calculadas.
    //    Arriba de Inicio solo queda el recordatorio de planificación de los domingos. ──
    const alertsSum = this._dashAlertsSummary(this._dashAlertsInputs(players));
    const bannerHTML = this._renderDashPlanningReminder();

    // ── Match-day mode ─────────────────────────────────────────
    const todayKey = ['dom','lun','mar','mie','jue','vie','sab'][new Date().getDay()];
    const todayPlan = (this.getWeekPlanDays ? this.getWeekPlanDays() : {})[todayKey] || {};
    const isMatchDay = ['morning','afternoon'].some(s => todayPlan[s]?.type === 'match' && todayPlan[s]?.enabled);
    const matchDayBtnLabel = this._matchDayMode ? Icon.html('arrow-left') + 'Vista normal' : Icon.html('ball-basketball') + 'Modo partido';

    // ── KPI: Ratio A:C medio del equipo (últimos 7 días) ──────────
    // Solo cuentan las jugadoras que participan hoy: el ratio de una lesionada cae por falta de
    // carga (no por descarga planificada) y bajaría la media del equipo.
    const _acRoster = typeof this.getParticipatingPlayers === 'function'
        ? this.getParticipatingPlayers(toLocalISODate(new Date()))
        : this.activePlayers;
    const _acValues = _acRoster
        .map(p => this.calculateAcuteChronicRatio(p.id))
        .filter(r => r.confidence !== 'low' && r.ratio !== 'N/A')
        .map(r => parseFloat(r.ratio))
        .filter(v => !isNaN(v));
    const teamAC     = _acValues.length > 0
        ? (_acValues.reduce((s, v) => s + v, 0) / _acValues.length).toFixed(2)
        : '—';
    const teamACStatus = teamAC === '—' ? 'neutral'
        : parseFloat(teamAC) > 1.5 ? 'danger'
        : parseFloat(teamAC) > 1.3 ? 'warn'
        : parseFloat(teamAC) < 0.8 ? 'low'
        : 'ok';

    const pendingCount   = _pendingW.length;

    container.innerHTML = `
        ${bannerHTML}
        ${typeof this._renderPlayerRpeInbox === 'function' ? this._renderPlayerRpeInbox() : ''}
        ${typeof this._renderLateWellnessInbox === 'function' ? this._renderLateWellnessInbox() : ''}
        ${isMatchDay || this._matchDayMode ? `
        <div class="db-matchday-bar">
            <span class="db-matchday-badge">🏟️ DÍA DE PARTIDO</span>
            <button class="btn-ui btn-ui--sm" onclick="window.rpeTracker?._toggleMatchDayMode()">${matchDayBtnLabel}</button>
        </div>` : ''}

        ${this._matchDayMode ? this._renderMatchDayView(availGroups, players) : `


        <!-- KPI bar: siempre visible arriba -->
        <div class="db-kpi-bar">${(() => {
            // Próximo partido
            const nm = this.getNextMatch ? this.getNextMatch() : null;
            let nextMatchHtml = '—';
            let nextMatchSub  = 'próximo partido';
            if (nm) {
                const { dm, weekday } = (() => {
                    const [y,mo,d] = nm.date.split('-').map(Number);
                    const dt = new Date(y, mo-1, d);
                    const days = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
                    return { dm: formatDM(dt), weekday: days[dt.getDay()] };
                })();
                nextMatchHtml = `${weekday} ${dm}`;
                nextMatchSub  = `vs ${esc(nm.rival || '—')}`;
            }
            return `
            <div class="db-kpi db-kpi--${teamACStatus} db-kpi--7d" title="Ratio A:C medio del equipo (jugadoras con datos suficientes: ${_acValues.length}/${_acRoster.length})">
                <span class="db-kpi-val">${teamAC}</span>
                <span class="db-kpi-lbl">ratio A:C 7d</span>
            </div>
            <div class="db-kpi db-kpi--${avgRPE7 !== '—' && parseFloat(avgRPE7) > 7 ? 'warn' : avgRPE7 !== '—' && parseFloat(avgRPE7) < 4 ? 'low' : 'neutral'} db-kpi--7d">
                <span class="db-kpi-val">${avgRPE7}</span>
                <span class="db-kpi-lbl">RPE medio 7d</span>
            </div>
            <div class="db-kpi db-kpi--alerts db-kpi--${this._dashAlertsKpiSeverity(alertsSum.a)}${alertsSum.a.total && !alertsSum.info.seen ? ' db-kpi--unseen' : ''}" ${this._dashAlertsKpiAttrs(alertsSum)}>
                <span class="db-kpi-val">${alertsSum.a.total}</span>
                <span class="db-kpi-lbl">${this._dashAlertsKpiWord(alertsSum.a)}</span>
            </div>
            <div class="db-kpi db-kpi--${availGroups.out.length > 0 ? 'warn' : 'ok'}" onclick="window.rpeTracker?.switchView('injury')" title="Ver lesiones">
                <span class="db-kpi-val">${availGroups.ok.length}/${this.activePlayers.length}</span>
                <span class="db-kpi-lbl">aptas hoy</span>
            </div>
            <div class="db-kpi db-kpi--${pendingCount > 0 ? 'warn' : 'ok'} db-kpi--pending" onclick="window.rpeTracker?.openWellnessQuick()" title="Wellness del equipo hoy">
                <span class="db-kpi-val">${this.activePlayers.length - pendingCount}/${this.activePlayers.length}</span>
                <span class="db-kpi-lbl">wellness hoy</span>
            </div>
            <div class="db-kpi db-kpi--match" onclick="window.rpeTracker?.goToObjectives()" title="Ver próximos objetivos">
                <span class="db-kpi-val db-kpi-val--match">${nextMatchHtml}</span>
                <span class="db-kpi-lbl">${nextMatchSub}</span>
            </div>`;
        })()}</div>

        <div class="db-split">

            <!-- COLUMNA IZQUIERDA: tarjeta gráfico + tarjeta métricas + tarjeta calendario -->
            <div class="db-left">

                <!-- Tarjeta 1: Gráfico de carga 7d -->
                <div class="db-left-section">
                    <div class="db-left-label">📈 Carga equipo 7d</div>
                    <div class="db-team-sparkline"><canvas id="teamSparklineCanvas" role="img" aria-label="Carga del equipo de los últimos 7 días"></canvas></div>
                </div>

                <!-- Tarjeta 2: Resumen semana + temporada -->
                <div class="db-left-section">
                    <div class="db-left-label">Esta semana</div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Entrenamientos</span>
                        <span class="db-metric-val">${counts.week.training}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Partidos</span>
                        <span class="db-metric-val">${counts.week.match}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">RPE medio última sesión</span>
                        <span class="db-metric-val" style="color:#ff9800">${avgRPELastSession}</span>
                    </div>
                    <details class="db-season"${seasonOpen ? ' open' : ''}>
                    <summary class="db-left-label" onclick="window.rpeTracker._seasonOpen = !this.parentElement.open">Temporada${Icon.html('chevron-down')}</summary>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Entrenamientos</span>
                        <span class="db-metric-val">${counts.season.training}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Partidos</span>
                        <span class="db-metric-val">${counts.season.match}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Entrenamientos por semana</span>
                        <span class="db-metric-val">${counts.weekly.training}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Partidos por semana</span>
                        <span class="db-metric-val">${counts.weekly.match}</span>
                    </div>
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">RPE medio global</span>
                        <span class="db-metric-val">${avgRPE}</span>
                    </div>
                    ${activeInjuries > 0 ? `
                    <div class="db-metric-row">
                        <span class="db-metric-lbl">Lesionadas</span>
                        <span class="db-metric-val" style="color:#f44336">${activeInjuries}</span>
                    </div>` : ''}
                    </details>
                </div>

            </div>

            <!-- COLUMNA DERECHA: tarjeta ratio A:C + comparativa + radar -->
            <div class="db-right">

                <!-- Tarjeta 3: Ratio A:C jugadoras -->
                <div class="db-right-sticky">
                    <div class="db-right-header">
                        <div class="db-right-header-left">
                            <span class="db-right-title">Ratio A:C — jugadoras</span>
                            <div class="db-avail-pills-inline">
                                ${this._dashFilterPill('ok', availGroups.ok.length, 'aptas')}
                                ${this._dashFilterPill('caution', availGroups.caution.length, 'precaución')}
                                ${this._dashFilterPill('out', availGroups.out.length, 'no disp.')}
                            </div>
                        </div>
                        <div class="db-right-header-btns">
                            <button class="btn-ui btn-ui--icon btn-ui--sm" onclick="window.rpeTracker?.generateTeamStatusPDF()" title="Informe PDF" aria-label="Informe PDF">${Icon.html('file-type-pdf')}</button>
                        </div>
                    </div>
                </div><!-- /db-right-sticky -->
                <div class="db-players${this._dashAcNumbers ? ' db-players--nums' : ''}">
                    ${this.activePlayers.length > 0 ? this._renderPlayersTable(players) : '<div class="db-empty">Sin jugadoras</div>'}
                </div>
                <div class="db-right-legend">
                    <button type="button" class="btn-ui btn-ui--icon btn-ui--sm db-legend-btn" aria-expanded="false" aria-controls="dbLegend" aria-label="Ver leyenda" onclick="window.rpeTracker?.toggleDashLegend(this)">${Icon.html('info-circle')}</button>
                    <div class="db-legend-items" id="dbLegend">
                        <span style="color:#4caf50">● óptimo</span>
                        <span style="color:#ff9800">● precaución</span>
                        <span style="color:#f44336">● peligro</span>
                        <span style="color:#2196f3">● bajo</span>
                        <span class="db-legend-extra">⚠️ pocos datos · Ø bienestar 7d · R readiness</span>
                    </div>
                </div>

            </div>

            <!-- COLUMNA DERECHA (nueva): Calendario + Wellness/Fatiga/Pendientes -->
            <div class="db-cal-col">

                <!-- Tarjeta 5: Calendario -->
                <div class="db-cal" id="dbCalColumn">
                    <!-- filled by renderDashboardCalendar() -->
                </div>

                <!-- Tarjeta 7: Wellness hoy / Fatiga / Pendientes -->
                <div class="db-rw-card" id="dbRightWidgets">
                    <!-- filled by _renderRightWidgets() -->
                </div>

            </div>

        </div>
        `}
    `;

    requestAnimationFrame(() => {
        this._drawTeamLoadChart(_teamSessions);
        // nav alert badge
        this._updateNavAlertBadge();
        // Render mini calendar column
        this.renderDashboardCalendar();
        this._renderRightWidgets();
        // Render comparativa de jugadoras (radar wellness)
        this._renderComparisonRadar();
        this._bindComparisonEvents();
        this._syncDashAlertsPanel();   // si el panel de avisos estaba abierto, se refresca bajo el KPI nuevo
    });
};

// ── Repintado AGRUPADO para eventos de datos ────────────────────────────────────────────────
// Los listeners de Firebase (sesiones, jugadoras, partidos, lesiones, disponibilidad, wellness, plan semanal…)
// llegan en ráfagas, sobre todo al abrir la app: cada uno repintaba Inicio por su cuenta (varias veces seguidas).
// _scheduleRender(kind) junta todas las peticiones de un mismo tipo en UN solo repintado:
//   · espera RENDER_DEBOUNCE_MS desde la última petición (si siguen llegando, vuelve a esperar), pero
//   · nunca más de RENDER_MAX_WAIT_MS desde la primera, para que un flujo continuo no deje la pantalla sin actualizar.
// Solo para datos que llegan de fuera. Lo que hace la propia usuaria (guardar una sesión, cambiar de pestaña)
// sigue repintando al instante. kind: 'dashboard' | 'sessions'.
// 'dashboard' solo repinta si Inicio es la vista actual; si no, refresca la insignia y el icono de alertas,
// que dependen de los mismos datos y antes se actualizaban como efecto de repintar Inicio.
const RENDER_DEBOUNCE_MS = 120;
const RENDER_MAX_WAIT_MS = 500;
RPETracker.prototype._scheduleRender = function(kind) {
    const queue = this._renderQueue || (this._renderQueue = {});
    const now = Date.now();
    const entry = queue[kind] || (queue[kind] = { first: now, timer: null });
    if (entry.timer) clearTimeout(entry.timer);
    const wait = Math.max(0, Math.min(RENDER_DEBOUNCE_MS, entry.first + RENDER_MAX_WAIT_MS - now));
    entry.timer = setTimeout(() => {
        delete queue[kind];                 // se libera ANTES de repintar: si el repintado falla, la siguiente petición funciona
        this._flushRender(kind);
    }, wait);
};

RPETracker.prototype._flushRender = function(kind) {
    if (kind === 'sessions') {
        if (typeof this.renderSessions === 'function') this.renderSessions();
    } else if (kind === 'dashboard') {
        if (this.currentView === 'dashboard' && typeof this.renderDashboard === 'function') this.renderDashboard();
        else if (typeof this._refreshAlertBadges === 'function') this._refreshAlertBadges();
    } else if (kind === 'teamload' && this.currentView === 'teamload') {
        if (typeof this.renderTeamLoad === 'function') this.renderTeamLoad();
        if (typeof this.renderMicrociclo === 'function') this.renderMicrociclo();
    }
};

// ── _toggleMatchDayMode ──────────────────────────────────────────────
RPETracker.prototype._toggleMatchDayMode = function() {
    this._matchDayMode = !this._matchDayMode;
    this.renderDashboard();
};

// ── _renderMatchDayView ──────────────────────────────────────────────
RPETracker.prototype._renderMatchDayView = function(availGroups, players) {
    const today  = toLocalISODate(new Date());
    const wData  = this.wellnessData || [];

    const playerCard = ({ player, ratio, icon, r }) => {
        const w      = wData.find(e => e.playerId === player.id && e.date === today);
        const wScore = w ? this._wOverall(w) : null;
        const wColor = wScore ? this._wColor(wScore) : '#aaa';
        const rColor = this.getRatioColor(ratio.ratio);
        const inj    = (this.injuries||[]).find(i => i.playerId === player.id && i.status === 'active');
        const _tMD = this.getPlayerThresholds(player?.id); return `<div class="md-card ${inj ? 'md-card--out' : r > _tMD.high ? 'md-card--danger' : r >= _tMD.opt ? 'md-card--warn' : ''}">
            <div class="md-card-top">
                ${PlayerTokens.avatar(player, 30, '0.75rem')}
                <div class="md-card-name">${esc(player.name)}${player.number ? `<span class="db-num"> #${esc(player.number)}</span>` : ''}</div>
                <span class="md-card-icon">${icon}</span>
            </div>
            <div class="md-card-row">
                <span class="md-lbl">Ratio</span>
                <span class="md-val" style="color:${rColor}">${ratio.confidence === 'low' ? '<span class="badge-insuf" title="' + (ratio.message||'Datos insuficientes') + '">⚠️ Insuf.</span>' : ratio.ratio === 'N/A' ? '—' : ratio.ratio}</span>
            </div>
            <div class="md-card-row">
                <span class="md-lbl">Wellness</span>
                <span class="md-val" style="color:${wColor}">${wScore !== null ? wScore.toFixed(1) : '—'}</span>
            </div>
            ${inj ? `<div class="md-card-inj">🚑 ${this.getLocationName?.(inj.location)||'Lesión activa'}</div>` : ''}
        </div>`;
    };

    const okCards  = availGroups.ok.map(e =>
        playerCard({ player: e.player, ratio: e.ratio, icon: '🟢', r: e.r })).join('');
    const warnCards = availGroups.caution.map(e =>
        playerCard({ player: e.player, ratio: e.ratio, icon: e.r > (this.getPlayerThresholds(e.player.id).high) ? '🔴' : '🔵', r: e.r })).join('');
    const outCards = availGroups.out.map(e =>
        playerCard({ player: e.player, ratio: e.ratio, icon: '🔴', r: e.r })).join('');

    const todayW = wData.filter(e => e.date === today);
    const avgW   = todayW.length
        ? (todayW.reduce((s,e) => s + this._wOverall(e), 0) / todayW.length).toFixed(1) : '—';
    const atRisk = players.filter(p => !p.out && p.ratio.confidence !== 'low' && parseFloat(p.ratio.ratio) > this.getPlayerThresholds(p.player.id).high).length;

    return `<div class="md-wrap">
        <div class="md-summary">
            <div class="md-pill"><span class="md-pill-val">${availGroups.ok.length}</span><span class="md-pill-lbl">Disponibles</span></div>
            <div class="md-pill md-pill--warn"><span class="md-pill-val">${availGroups.caution.length}</span><span class="md-pill-lbl">Precaución</span></div>
            <div class="md-pill md-pill--out"><span class="md-pill-val">${availGroups.out.length}</span><span class="md-pill-lbl">No disp.</span></div>
            <div class="md-pill"><span class="md-pill-val">${avgW}</span><span class="md-pill-lbl">Wellness</span></div>
            <div class="md-pill ${atRisk > 0 ? 'md-pill--danger' : ''}"><span class="md-pill-val">${atRisk}</span><span class="md-pill-lbl">Riesgo alto</span></div>
        </div>
        ${warnCards || outCards ? `
            <div class="md-section">⚠️ Requieren atención</div>
            <div class="md-grid">${warnCards}${outCards}</div>` : ''}
        <div class="md-section">✅ Disponibles para el partido</div>
        <div class="md-grid">${okCards || '<p class="db-empty">Sin jugadoras disponibles</p>'}</div>
    </div>`;
};

// ── "Faltan hoy": quién no ha cubierto wellness / RPE ─────────────────
// Nombre corto para listas: solo el nombre de pila; si dos jugadoras comparten
// nombre, se añade la inicial del primer apellido ("María G.").
// Si la ficha ya tiene el apellido separado, manda playerDisplayName (app-players.js).
RPETracker.prototype._shortPlayerName = function(player) {
    if (String(player.lastName || '').trim()) return this.playerDisplayName(player);
    const parts = String(player.name || '').trim().split(/\s+/);
    const first = parts[0] || '';
    const sameFirst = (this.players || []).filter(p =>
        String(p.name || '').trim().split(/\s+/)[0] === first).length > 1;
    return sameFirst && parts.length > 1 ? `${first} ${parts[1].charAt(0)}.` : first;
};

// Devuelve { date, wellness, rpe, hasSessionToday } con las jugadoras que faltan hoy.
//  - wellness: sin ninguna entrada de wellness hoy (enviada por ella o registrada por el staff).
//  - rpe: solo se calcula si hoy ya hay alguna sesión registrada (que no sea descanso);
//    así no se marca a todo el equipo en días sin entreno. Cuenta como "con RPE" quien
//    tiene sesión hoy o ha enviado su RPE (aunque el staff lo haya descartado).
//    Se excluyen las jugadoras que hoy no participan en el trabajo de equipo (lesión en fases
//    1-4 o marcada "no disponible"); en fase 5 o 6 de la readaptación sí se les pide el RPE.
RPETracker.prototype._pendingToday = function() {
    const today = toLocalISODate(new Date());
    const players = this.activePlayers || [];
    const wellnessData = this.wellnessData || [];
    const wellness = players.filter(p => !wellnessData.some(e => e.playerId === p.id && e.date === today));

    const sessionsToday = (this.sessions || []).filter(s =>
        (s.date || '').slice(0, 10) === today && s.type !== 'rest');
    let rpe = [];
    if (sessionsToday.length) {
        const done = new Set(sessionsToday.map(s => s.playerId));
        (this._playerRpeRaw || []).forEach(e => {
            if (e.date !== today) return;
            const linked = e.playerId ? { id: e.playerId }
                : players.find(p => p.authUid && p.authUid === e.uid);
            if (linked) done.add(linked.id);
        });
        rpe = players.filter(p => !done.has(p.id) && this.getPlayerParticipation(p.id, today) !== 'out');
    }
    return { date: today, wellness, rpe, hasSessionToday: sessionsToday.length > 0 };
};

// Mensaje listo para pegar en WhatsApp. Vacío si no falta nadie.
// Solo nombres y qué falta: nunca datos de salud.
RPETracker.prototype._pendingNoticeText = function() {
    const p = this._pendingToday();
    if (!p.wellness.length && !p.rpe.length) return '';
    const names = list => list.map(x => this._shortPlayerName(x)).join(', ');
    const lines = ['¡Hola! Recordad rellenar hoy en la app:'];
    if (p.wellness.length) lines.push(`• Wellness: ${names(p.wellness)}`);
    if (p.rpe.length)      lines.push(`• RPE: ${names(p.rpe)}`);
    lines.push('¡Gracias! 🏀');
    return lines.join('\n');
};

// ── Avisos push: qué jugadoras los tienen activados (solo lectura para el staff) ──
// Lee /pushStatus (solo { active, updatedAt }; las suscripciones en sí NO son legibles por el staff).
// Si falta la clave VAPID o las reglas de Firebase aún no están publicadas, simplemente no se muestra nada.
RPETracker.prototype._pushFeatureOn = function() {
    return typeof PushClient !== 'undefined' && PushClient.isConfigured();
};

RPETracker.prototype._registerPushStatusListener = function() {
    if (this._pushStatusListenerSet || !window.firebaseDB || !this._pushFeatureOn()) return;
    this._pushStatusListenerSet = true;
    this._pushStatus = this._pushStatus || {};
    window.firebaseDB.ref('pushStatus').on('value', snap => {
        this._pushStatus = snap.val() || {};
        this._scheduleRender('dashboard');
    }, err => {
        this._pushStatus = {};
        console.warn('pushStatus no disponible (¿reglas de Firebase sin publicar?):', err && err.code);
    });
};

RPETracker.prototype._hasPushActive = function(player) {
    if (!this._pushFeatureOn()) return false;
    const st = player && player.authUid && this._pushStatus ? this._pushStatus[player.authUid] : null;
    return !!(st && st.active === true);
};

RPETracker.prototype.copyPendingNotice = function() {
    const text = this._pendingNoticeText();
    if (!text) { this.showToast('Hoy no falta nadie por rellenar', 'info'); return; }
    const done = () => this.showToast('📋 Aviso copiado. Pégalo en WhatsApp.', 'success');
    const fallback = () => {
        // Respaldo para navegadores sin portapapeles moderno
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) done(); else this.showToast('No se pudo copiar. Prueba con el botón de WhatsApp.', 'warning');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
};

RPETracker.prototype.sendPendingNoticeWhatsApp = function() {
    const text = this._pendingNoticeText();
    if (!text) { this.showToast('Hoy no falta nadie por rellenar', 'info'); return; }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
};

// ── _renderRightWidgets — wellness + fatiga + pending en tarjeta propia ──
RPETracker.prototype._renderRightWidgets = function() {
    const col = document.getElementById('dbRightWidgets');
    if (!col) return;

    const _wToday = toLocalISODate(new Date());
    const _wData  = this.wellnessData || [];

    // Wellness summary: siempre visible; sin respuestas, barras vacías y «—»
    const wsum = (() => {
        const todayEntries = _wData.filter(e => e.date === _wToday);
        const avg = (field) => {
            const vals = todayEntries.map(e => e[field]).filter(v => v != null);
            return vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1) : '—';
        };
        const sleep = avg('sleep'), fatigue = avg('fatigue'), mood = avg('mood'), soreness = avg('soreness');
        // Las cuatro dimensiones usan la misma escala: 1 = peor, 5 = mejor
        const col = (val) => {
            const n = parseFloat(val);
            if (isNaN(n)) return 'var(--text-faint)';
            return n >= 3.5 ? '#4caf50' : n <= 2.5 ? '#f44336' : '#ff9800';
        };
        const pct = (val) => Math.round((parseFloat(val)||0) / 5 * 100);
        return `<div class="db-rw-section">
            <div class="db-rw-label">Wellness hoy
                <span class="db-rw-coverage">${todayEntries.length}/${this.activePlayers.length}</span>
            </div>
            <div class="db-rw-bars">
                ${[['😴 Sueño', sleep],['⚡ Energía', fatigue],['😊 Humor', mood],['💪 Muscular', soreness]]
                    .map(([lbl, val]) => `
                <div class="db-rw-bar-row">
                    <span class="db-rw-bar-lbl">${lbl}</span>
                    <div class="db-rw-bar-track"><div class="db-rw-bar-fill" style="width:${pct(val)}%;background:${col(val)}"></div></div>
                    <span class="db-rw-bar-num" style="color:${col(val)}">${val}</span>
                </div>`).join('')}
            </div>
        </div>`;
    })();

    // Fatigue index
    const _tfResult = (typeof calcTeamFatigueIndex === 'function' && this.activePlayers.length > 0)
        ? calcTeamFatigueIndex(this.activePlayers, (pid) => this.calculateAcuteChronicRatio(pid), _wData)
        : null;
    const fatigueHTML = _tfResult ? `<div class="db-rw-section">
        <div class="db-rw-label">Fatiga del equipo</div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
            <span style="font-size:0.75rem;color:var(--text-secondary)">${_tfResult.label}</span>
            <span style="font-size:0.82rem;font-weight:600;color:${_tfResult.color}">${_tfResult.index}/100</span>
        </div>
        <div style="height:6px;background:var(--bg-subtle);border-radius:3px;overflow:hidden">
            <div style="width:${_tfResult.index}%;height:100%;background:${_tfResult.color};border-radius:3px"></div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.65rem;color:var(--text-faint);margin-top:3px">
            <span>Descansado</span><span>Fatiga alta</span>
        </div>
    </div>` : '';

    // "Faltan hoy": quién no ha cubierto wellness ni RPE + aviso para WhatsApp
    const pend = this._pendingToday();
    // En verde: tiene los avisos activados en su móvil (el texto oculto lo dice al lector de pantalla)
    const pendingName = p => {
        const name = esc(this._shortPlayerName(p));
        return this._hasPushActive(p) ? `<span class="db-rw-push">${name}<span class="sr-only"> (con avisos)</span></span>` : name;
    };
    const pendingRow = (label, list) => list.length
        ? `<div class="db-rw-pending"><span class="db-rw-pending-label">${label}:</span> <span class="db-rw-pending-names">${list.map(pendingName).join(', ')}</span></div>`
        : '';
    const pendingHTML = (pend.wellness.length || pend.rpe.length) ? `<div class="db-rw-section">
        <div class="db-rw-label">Faltan hoy</div>
        ${pendingRow('Wellness', pend.wellness)}
        ${pendingRow('RPE', pend.rpe)}
        <div class="db-rw-pending-actions">
            <button type="button" class="btn-ui btn-ui--icon" onclick="window.rpeTracker?.copyPendingNotice()" aria-label="Copiar aviso" title="Copiar aviso">${Icon.html('clipboard')}</button>
            <button type="button" class="btn-ui btn-ui--icon" onclick="window.rpeTracker?.sendPendingNoticeWhatsApp()" aria-label="WhatsApp" title="WhatsApp">${Icon.html('brand-whatsapp')}</button>
        </div>
    </div>` : `<div class="db-rw-section"><div class="db-rw-pending db-rw-pending--ok">✅ Todas al día</div></div>`;

    // Render into dedicated card (id="dbRightWidgets")
    col.innerHTML = wsum + fatigueHTML + pendingHTML;
};

// ── renderDashboardCalendar ──────────────────────────────────────────
RPETracker.prototype.renderDashboardCalendar = function() {
    const col = document.getElementById('dbCalColumn');
    if (!col) return;

    // Init state
    if (!this._dbCal) {
        const now = new Date();
        this._dbCal = { mode: 'month', year: now.getFullYear(), month: now.getMonth(), weekOffset: 0 };
    }

    const { mode, year, month, weekOffset } = this._dbCal;

    // Color map by session type
    const typeColor = {
        training: '#2196f3',
        match:    '#f44336',
        recovery: '#4caf50',
        shooting: '#9c27b0',
        gym:      '#795548',
        rest:     '#bdbdbd'
    };
    const typeIcon = {
        training: '🏀',
        match:    '🏟️',
        recovery: '💪',
        shooting: '🎯',
        gym:      '🏋️',
        rest:     '—'
    };
    const typeLabel = {
        training: 'Entreno',
        match:    'Partido',
        recovery: 'Recuperación',
        shooting: 'Tiro',
        gym:      'Gym',
        rest:     'Descanso'
    };

    // Build a map: dateStr → [{type, source:'real'|'plan'}]
    const eventMap = {};

    const addEvent = (dateStr, type, source) => {
        if (!eventMap[dateStr]) eventMap[dateStr] = [];
        eventMap[dateStr].push({ type, source });
    };

    // Real sessions (unique dates with dominant type)
    this.sessions.forEach(s => {
        if (s.date) addEvent(s.date, s.type || 'training', 'real');
    });

    // WeekPlan events — cada semana proyectada usa SU PROPIO plan guardado
    // (antes se repetía la misma plantilla en todas las semanas)
    if (this.weekPlan && typeof this.getWeekPlanDays === 'function') {
        const dayKeys = ['lun','mar','mie','jue','vie','sab','dom'];
        const now = new Date();
        const todayDow = (now.getDay() + 6) % 7; // 0=Mon
        const monday = new Date(now);
        monday.setDate(now.getDate() - todayDow);
        monday.setHours(0,0,0,0);

        for (let wOff = -4; wOff <= 8; wOff++) {
            const weekMonday = new Date(monday);
            weekMonday.setDate(monday.getDate() + wOff * 7);
            const weekDays = this.getWeekPlanDays(weekMonday);

            dayKeys.forEach((key, idx) => {
                const dayData = weekDays[key];
                if (!dayData) return;
                const d = new Date(weekMonday);
                d.setDate(weekMonday.getDate() + idx);
                const dateStr = toLocalISODate(d);
                ['morning','afternoon'].forEach(slot => {
                    const s = dayData[slot];
                    if (s && s.enabled && s.type && s.type !== 'rest') {
                        addEvent(dateStr, s.type, 'plan');
                    }
                });
            });
        }
    }

    // Partidos programados (módulo "Próximos objetivos") — fecha exacta, no recurrente
    (this.matches || []).forEach(m => {
        if (m.date) addEvent(m.date, 'match', 'scheduled');
    });

    // Si un partido programado coincide con una sesión ya registrada ese mismo día,
    // no lo dupliquemos: la sesión real (con RPE) ya representa ese partido.
    Object.keys(eventMap).forEach(dateStr => {
        const evts = eventMap[dateStr];
        const hasRealMatch = evts.some(e => e.type === 'match' && e.source === 'real');
        if (hasRealMatch) {
            eventMap[dateStr] = evts.filter(e => !(e.type === 'match' && e.source === 'scheduled'));
        }
    });

    // Nav label
    const monthNames = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                        'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

    let navLabel = '';
    if (mode === 'month') {
        navLabel = `${monthNames[month]} ${year}`;
    } else {
        // Weekly: find Mon of offset week
        const now2 = new Date();
        const todayDow2 = (now2.getDay() + 6) % 7;
        const mon = new Date(now2);
        mon.setDate(now2.getDate() - todayDow2 + weekOffset * 7);
        const sun = new Date(mon);
        sun.setDate(mon.getDate() + 6);
        navLabel = formatDMRange(mon, sun);
    }

    // Build content
    let bodyHTML = '';

    if (mode === 'month') {
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        // start on Monday: JS getDay 0=Sun → convert to Mon-based
        let startDow = (firstDay.getDay() + 6) % 7; // 0=Mon
        const today = toLocalISODate(new Date());

        bodyHTML += `<div class="db-mini-cal">
            <div class="db-mini-cal-grid">
                <div class="db-mini-cal-dow">L</div>
                <div class="db-mini-cal-dow">M</div>
                <div class="db-mini-cal-dow">X</div>
                <div class="db-mini-cal-dow">J</div>
                <div class="db-mini-cal-dow">V</div>
                <div class="db-mini-cal-dow">S</div>
                <div class="db-mini-cal-dow">D</div>`;

        // Empty cells before first day
        for (let i = 0; i < startDow; i++) {
            bodyHTML += `<div class="db-mini-day empty"></div>`;
        }

        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
            const isToday = dateStr === today;
            const events  = eventMap[dateStr] || [];

            // Evento dominante del día (real > partido programado > plan; partido > entreno > resto)
            const realEvents      = events.filter(e => e.source === 'real');
            const scheduledEvents = events.filter(e => e.source === 'scheduled');
            const planEvents      = events.filter(e => e.source === 'plan');
            const dominant  = realEvents.length ? realEvents : (scheduledEvents.length ? scheduledEvents : planEvents);
            const hasMatch  = dominant.some(e => e.type === 'match');
            const topType   = hasMatch ? 'match' : (dominant[0]?.type || null);

            // "Confirmado" = ya jugado/registrado o partido con fecha exacta (no una suposición semanal)
            const isConfirmed = realEvents.length > 0 || scheduledEvents.length > 0;

            let dotHTML = '';
            if (topType) {
                const color  = typeColor[topType] || '#ccc';
                dotHTML = `<div class="db-mini-day-dot" style="background:${color};opacity:${isConfirmed ? 1 : 0.45};"></div>`;
                // Second dot if two different types on same day
                const types = [...new Set(dominant.map(e => e.type))];
                if (types.length > 1) {
                    const second = types.find(t => t !== topType);
                    if (second) dotHTML += `<div class="db-mini-day-dot" style="background:${typeColor[second]||'#ccc'};opacity:${isConfirmed?1:0.45};"></div>`;
                }
            }

            const hasBg   = topType && topType !== 'rest';
            const bgStyle = hasBg ? `background:${typeColor[topType]}12;` : '';
            const hasEvt  = events.length > 0;

            const scheduledMatch = topType === 'match' ? (this.matches || []).find(m => m.date === dateStr) : null;
            const tooltip = topType
                ? (typeLabel[topType] + (scheduledMatch && scheduledMatch.rival ? ' vs ' + scheduledMatch.rival : ''))
                : 'Sin actividad';

            bodyHTML += `<div class="db-mini-day${isToday ? ' today' : ''}${hasEvt ? ' has-event' : ''}"
                onclick="window.rpeTracker?.showDashboardDaySummary('${dateStr}')"
                style="${bgStyle}"
                title="${esc(tooltip)}">
                <div class="db-mini-day-num">${d}</div>
                <div style="display:flex;gap:2px;flex-wrap:wrap;justify-content:center;margin-top:1px;">${dotHTML}</div>
            </div>`;
        }

        bodyHTML += `</div></div>`; // close grid + mini-cal

        // Legend
        bodyHTML += `<div class="db-cal-legend">
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#2196f3"></div>Entreno</div>
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#f44336"></div>Partido</div>
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#4caf50"></div>Rec.</div>
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#795548"></div>Gym</div>
            <div class="db-cal-legend-item" style="opacity:0.55">● plan &nbsp; <span style="opacity:1">●</span> real</div>
        </div>`;

    } else {
        // Weekly view
        const now3  = new Date();
        const dow3  = (now3.getDay() + 6) % 7;
        const mon   = new Date(now3);
        mon.setDate(now3.getDate() - dow3 + weekOffset * 7);
        mon.setHours(0,0,0,0);
        const today3 = toLocalISODate(new Date());
        const dayShort = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];

        for (let i = 0; i < 7; i++) {
            const d = new Date(mon);
            d.setDate(mon.getDate() + i);
            const dateStr = toLocalISODate(d);
            const isToday = dateStr === today3;
            const events  = eventMap[dateStr] || [];

            // Deduplicate by type+source
            const seen = new Set();
            const uniq = events.filter(e => {
                const k = e.type + e.source;
                if (seen.has(k)) return false;
                seen.add(k); return true;
            });

            const sourceTag = { plan: ' <span style="font-size:0.6rem;opacity:0.6">(plan)</span>', scheduled: ' <span style="font-size:0.6rem;opacity:0.6">(programado)</span>' };

            bodyHTML += `<div class="db-week-day-row${isToday ? ' today-row' : ''}"
                onclick="window.rpeTracker?.showDashboardDaySummary('${dateStr}')">
                <div class="db-week-day-label">
                    <div class="db-week-day-name">${dayShort[i]}</div>
                    <div class="db-week-day-num">${d.getDate()}</div>
                </div>
                ${uniq.length === 0
                    ? `<span class="db-week-rest">Descanso</span>`
                    : `<div class="db-week-sessions">${
                        uniq.map(e => `
                            <div class="db-week-session-chip">
                                <div class="db-week-session-dot" style="background:${typeColor[e.type]||'#ccc'};opacity:${e.source==='plan'?0.45:1};"></div>
                                <span>${typeIcon[e.type]} ${typeLabel[e.type]}${sourceTag[e.source] || ''}</span>
                            </div>`).join('')
                    }</div>`
                }
            </div>`;
        }

        bodyHTML = `<div class="db-week-view">${bodyHTML}</div>`;

        // Legend
        bodyHTML += `<div class="db-cal-legend">
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#2196f3"></div>Entreno</div>
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#f44336"></div>Partido</div>
            <div class="db-cal-legend-item"><div class="db-cal-legend-dot" style="background:#4caf50"></div>Rec.</div>
            <div class="db-cal-legend-item" style="opacity:0.55">● plan &nbsp; <span style="opacity:1">●</span> real</div>
        </div>`;
    }

    col.innerHTML = `
        <div class="db-cal-header">
            <span class="db-cal-title">Calendario</span>
            <div class="db-cal-tabs">
                <button class="db-cal-tab${mode==='week'?' active':''}"
                    onclick="window.rpeTracker?._dbCalSetMode('week')">Sem</button>
                <button class="db-cal-tab${mode==='month'?' active':''}"
                    onclick="window.rpeTracker?._dbCalSetMode('month')">Mes</button>
            </div>
        </div>
        <div class="db-cal-nav">
            <button class="btn-ui btn-ui--icon btn-ui--sm" onclick="window.rpeTracker?._dbCalNav(-1)" aria-label="Anterior" title="Anterior">${Icon.html('chevron-left')}</button>
            <span class="db-cal-nav-label">${navLabel}</span>
            <button class="btn-ui btn-ui--icon btn-ui--sm" onclick="window.rpeTracker?._dbCalNav(1)" aria-label="Siguiente" title="Siguiente">${Icon.html('chevron-right')}</button>
        </div>
        <div class="db-cal-body">
            ${bodyHTML}
        </div>
    `;
};

// ── showDashboardDaySummary ────────────────────────────────────────────
// Resumen al pulsar un día del mini-calendario de inicio: combina partido
// programado (si lo hay), sesiones ya registradas (RPE) y, si no hay nada
// real todavía, lo que diga la planificación semanal para ese día.
RPETracker.prototype.showDashboardDaySummary = function(dateStr) {
    const [y, mo, da] = dateStr.split('-').map(Number);
    const { day, month, weekday } = _formatDate(dateStr);
    const today = toLocalISODate(new Date());

    const match   = (this.matches || []).find(m => m.date === dateStr) || null;
    const _dayAll = this.sessions.filter(s => s.date === dateStr);
    // Solo trabajo de equipo: las sesiones individuales de jugadoras fuera ese día no entran en la media
    const entries = typeof this.getTeamSessions === 'function' ? this.getTeamSessions(_dayAll) : _dayAll;

    let html = '';

    // 1) Partido programado (fecha exacta, módulo "Próximos objetivos")
    if (match) {
        const isHome     = match.venue === 'casa';
        const venueLabel = isHome ? '🏠 Casa' : `✈️ ${esc(match.venue || '—')}`;
        const timeLabel  = match.time ? `🕐 ${esc(match.time)}` : '';
        const compLabel  = match.competition === 'friendly' ? 'Amistoso' : esc(match.competition || 'Liga');
        const hasResult  = match.localScore !== '' && match.localScore !== undefined
                         && match.visitorScore !== '' && match.visitorScore !== undefined;
        const resultHTML = hasResult
            ? `<div class="cal-modal-day-avg" style="margin-top:0.5rem;">${esc(match.localTeam || 'Local')} <strong>${match.localScore}</strong> – <strong>${match.visitorScore}</strong> ${esc(match.visitorTeam || 'Visitante')}</div>`
            : (dateStr < today ? '<div style="font-size:0.8rem;color:var(--text-faint);margin-top:0.4rem;">Sin resultado registrado</div>' : '');

        html += `
            <div class="cal-modal-slot">
                <div class="cal-modal-slot-header">
                    <span class="cal-modal-slot-title">🏟️ Partido vs ${esc(match.rival || '—')}</span>
                    <span class="cal-modal-slot-meta">${venueLabel}${timeLabel ? ' &nbsp;·&nbsp; ' + timeLabel : ''} &nbsp;·&nbsp; ${compLabel}</span>
                </div>
                ${resultHTML}
                <div style="margin-top:0.6rem;">
                    <button class="btn-ui btn-ui--icon btn-ui--sm" onclick="window.rpeTracker?._dbCalGoEditMatch('${match.id}')" title="Editar partido" aria-label="Editar partido">${Icon.html('pencil')}</button>
                </div>
            </div>
        `;
    }

    // 2) Sesiones ya registradas ese día (RPE real)
    if (entries.length > 0) {
        const slots     = this.groupSessionsBySlot(entries);
        const slotLabel = { morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche' };

        slots.forEach(slot => {
            const label    = slotLabel[slot.timeOfDay] || slot.timeOfDay;
            const icon     = slot.type === 'match' ? '🏟️' : '🏀';
            const typeName = slot.type === 'match' ? 'Partido' : 'Entrenamiento';
            const avgRPE   = (slot.entries.reduce((s, x) => s + x.rpe, 0) / slot.entries.length).toFixed(1);
            const dur      = slot.entries[0].duration || 60;

            html += `
                <div class="cal-modal-slot">
                    <div class="cal-modal-slot-header">
                        <span class="cal-modal-slot-title">${icon} ${label} · ${typeName}</span>
                        <span class="cal-modal-slot-meta">${dur}min &nbsp;·&nbsp; RPE medio <strong>${avgRPE}</strong> &nbsp;·&nbsp; ${slot.entries.length} jugadora${slot.entries.length !== 1 ? 's' : ''}</span>
                    </div>
                </div>
            `;
        });

        html += `
            <div style="display:flex;justify-content:center;margin-top:0.5rem;">
                <button class="btn-ui btn-ui--sm" onclick="window.rpeTracker?._dbCalGoDayDetail('${dateStr}')">Ver detalle por jugadora</button>
            </div>
        `;
    }

    // 3) Si no hay nada real todavía, mostrar lo planificado para ese día de la semana
    if (entries.length === 0 && !match && typeof this.getWeekPlanDays === 'function') {
        const dayKeys = ['lun','mar','mie','jue','vie','sab','dom'];
        const dateForPlan = new Date(y, mo - 1, da);
        const dow     = (dateForPlan.getDay() + 6) % 7; // 0=Lun
        const dayPlan = this.getWeekPlanDays(dateForPlan)[dayKeys[dow]] || {};
        const slotLabel2 = { morning: 'Mañana', afternoon: 'Tarde' };
        const typeLabel2 = { training: 'Entreno', match: 'Partido', recovery: 'Recuperación', shooting: 'Tiro', gym: 'Gym' };
        const typeIcon2  = { training: '🏀', match: '🏟️', recovery: '💪', shooting: '🎯', gym: '🏋️' };

        const planSlots = ['morning', 'afternoon']
            .map(slotKey => {
                const s = dayPlan[slotKey];
                if (!s || !s.enabled || !s.type || s.type === 'rest') return null;
                return { slotKey, ...s };
            })
            .filter(Boolean);

        if (planSlots.length > 0) {
            html += planSlots.map(s => `
                <div class="cal-modal-slot">
                    <div class="cal-modal-slot-header">
                        <span class="cal-modal-slot-title">${typeIcon2[s.type] || '🏀'} ${slotLabel2[s.slotKey]} · ${typeLabel2[s.type] || s.type} <span style="font-size:0.65rem;opacity:0.6;">(planificado)</span></span>
                        <span class="cal-modal-slot-meta">${s.duration || 60}min${s.focus ? ' &nbsp;·&nbsp; ' + esc(s.focus) : ''}</span>
                    </div>
                </div>
            `).join('');
        }
    }

    if (!html) {
        html = `<div class="an-empty" style="padding:1.5rem;text-align:center;color:var(--text-secondary)">Sin actividad programada este día</div>`;
    }

    const MODAL_ID = 'dbDaySummaryModal';
    document.getElementById(MODAL_ID)?.remove();

    const labelId = 'dbDaySummaryTitle';
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = MODAL_ID;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', labelId);
    modal.innerHTML = `
        <div class="modal-content cal-modal-content">
            <div class="modal-header">
                <h2 id="${labelId}">${weekday} ${day} de ${month}</h2>
                <button onclick="document.getElementById('${MODAL_ID}')?.remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="cal-modal-body">${html}</div>
        </div>
    `;
    document.body.appendChild(modal);

    const ftRelease = trapFocus(modal);
    modal.addEventListener('click', e => { if (e.target === modal) { ftRelease(); modal.remove(); } });
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') { ftRelease(); modal.remove(); } });
};

// Abre el formulario de edición de un partido desde el resumen del día
RPETracker.prototype._dbCalGoEditMatch = function(matchId) {
    document.getElementById('dbDaySummaryModal')?.remove();
    this.goToObjectives();
    if (typeof this._objShowForm === 'function') this._objShowForm(matchId);
};

// Abre el detalle completo (por jugadora) de un día desde el resumen del mini-calendario
RPETracker.prototype._dbCalGoDayDetail = function(dateStr) {
    document.getElementById('dbDaySummaryModal')?.remove();
    const [y, mo, da] = dateStr.split('-').map(Number);
    if (typeof this.showDaySessions === 'function') this.showDaySessions(y, mo - 1, da);
};

// ── renderTeamRatios ─────────────────────────────────────────────────
RPETracker.prototype.renderTeamRatios = function() {
    if (this.activePlayers.length === 0) {
        return '<p style="color: var(--gray); text-align: center;">No hay jugadoras registradas</p>';
    }

    const getStatus = (r, playerId) => {
        const n = parseFloat(r);
        if (isNaN(n) || r === 'N/A') return { label: 'Sin datos', cls: 'status-nodata', icon: '—' };
        const _tL = this.getPlayerThresholds(playerId || null);
        if (n > _tL.high) return { label: 'Peligro',   cls: 'status-danger',  icon: '🔴' };
        if (n > _tL.opt)  return { label: 'Precaución', cls: 'status-caution', icon: '🟠' };
        if (n < _tL.low)  return { label: 'Por debajo', cls: 'status-low',     icon: '🔵' };
        return           { label: 'Óptimo',    cls: 'status-ok',      icon: '🟢' };
    };

    const cards = this.activePlayers.map(player => {
        const ratio = this.calculateAcuteChronicRatio(player.id);
        const st = getStatus(ratio.ratio, player.id);
        const num = player.number ? `<span class="rcard-number">#${esc(player.number)}</span>` : '';
        return `
            <div class="rcard ${st.cls}">
                <div class="rcard-top">
                    <div class="rcard-avatar">${esc(player.name.charAt(0).toUpperCase())}</div>
                    <div class="rcard-info">
                        <div class="rcard-name">${esc(player.name)}${num}</div>
                        <div class="rcard-status-label">${st.icon} ${st.label}</div>
                    </div>
                </div>
                <div class="rcard-ratio">${ratio.confidence === 'low' ? '<span class="badge-insuf" title="' + (ratio.message||'Datos insuficientes') + '">⚠️ Datos insuficientes</span>' : ratio.ratio === 'N/A' ? '—' : ratio.ratio}</div>
                <div class="rcard-bar-wrap">
                    <div class="rcard-bar">
                        <div class="rcard-bar-fill" style="width:${Math.min((parseFloat(ratio.ratio)||0)/2*100, 100)}%; background:${this.getRatioColor(ratio.ratio)};"></div>
                        <div class="rcard-bar-marker safe-lo"></div>
                        <div class="rcard-bar-marker safe-hi"></div>
                    </div>
                </div>
            </div>`;
    }).join('');

    return `
        <h3 style="margin: 2rem 0 1rem; font-size: 1rem; color: #555; font-weight: 600;">
            📊 Ratio Agudo:Crónico — Vista rápida del equipo
        </h3>
        <div class="rcard-legend">
            <span class="rleg rleg-ok">🟢 Óptimo (0.8–1.3)</span>
            <span class="rleg rleg-caution">🟠 Precaución (1.3–1.5)</span>
            <span class="rleg rleg-danger">🔴 Peligro (&gt;1.5)</span>
            <span class="rleg rleg-low">🔵 Por debajo (&lt;0.8)</span>
        </div>
        <div class="rcard-grid">${cards}</div>`;
};


// ── badge-insuf styles (inyectado una vez al cargar el módulo) ─────────────
(function() {
    if (document.getElementById('badge-insuf-style')) return;
    var s = document.createElement('style');
    s.id = 'badge-insuf-style';
    s.textContent = [
        '.badge-insuf {',
        '  display: inline-flex; align-items: center; gap: 3px;',
        '  font-size: 11px; font-weight: 600;',
        '  color: var(--color-warning, #f9a825);',
        '  background: var(--color-warning-bg, #fffde7);',
        '  border: 1px solid var(--color-warning, #f9a825);',
        '  border-radius: 10px; padding: 1px 6px;',
        '  cursor: default; white-space: nowrap;',
        '}',
        '[data-theme="dark"] .badge-insuf {',
        '  color: #ffd54f; background: #3e3000; border-color: #ffd54f;',
        '}'
    ].join(' ');
    document.head.appendChild(s);
}());
