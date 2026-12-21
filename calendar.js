// Basketball RPE Tracker - Calendar View & Advanced Features

// ========== HELPERS ==========

// Agrupa las entradas individuales en sesiones reales (por fecha + timeOfDay)
RPETracker.prototype.groupSessionsBySlot = function(entries) {
    const map = {};
    entries.forEach(s => {
        const key = `${s.date}__${s.timeOfDay || 'morning'}`;
        if (!map[key]) map[key] = { timeOfDay: s.timeOfDay || 'morning', type: s.type, entries: [] };
        map[key].entries.push(s);
    });
    return Object.values(map);
};

// ========== CALENDAR VIEW ==========

RPETracker.prototype.renderCalendar = function(year, month) {
    const container = document.getElementById('calendarContainer');
    if (!container) return;

    const firstDay           = new Date(year, month, 1);
    const lastDay            = new Date(year, month + 1, 0);
    const daysInMonth        = lastDay.getDate();
    // Semana empezando en lunes: getDay() da 0=domingo..6=sábado; lo
    // convertimos a 0=lunes..6=domingo para el offset de la rejilla.
    const startingDayOfWeek  = (firstDay.getDay() + 6) % 7;

    const monthNames = ['Enero','Febrero','Marzo','Abril','Mayo','Junio',
                        'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

    const header = `
        <div class="calendar-header">
            <button type="button" onclick="window.rpeTracker?.previousMonth()" class="btn-ui btn-ui--icon" title="Mes anterior" aria-label="Mes anterior">${Icon.html('chevron-left')}</button>
            <h2>${monthNames[month]} ${year}</h2>
            <button type="button" onclick="window.rpeTracker?.nextMonth()" class="btn-ui btn-ui--icon" title="Mes siguiente" aria-label="Mes siguiente">${Icon.html('chevron-right')}</button>
        </div>
    `;

    // Recopila y calcula, para cada día del mes, los datos que se pintan
    // (slots, RPE medio, ratio, color) — se usan igual tanto para la
    // rejilla de escritorio como para la agenda de móvil, así que solo se
    // calculan una vez. El ratio A:C de cada día se calcula "tal como
    // estaba" ese día (con las sesiones hasta esa fecha), no el de hoy.
    const slotLabel = { morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche' };
    const dayData = [];
    for (let day = 1; day <= daysInMonth; day++) {
        const currentDate = new Date(year, month, day);
        const allDayEntries = this.sessions.filter(s => {
            const d = new Date(s.date);
            return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
        });
        // Medias y ratio del día: solo trabajo de equipo. Las sesiones de jugadoras fuera del
        // grupo ese día (lesión / no disponible) se cuentan aparte y se ven en el detalle.
        const dayEntries = this.getTeamSessions(allDayEntries);
        const individualCount = allDayEntries.length - dayEntries.length;

        const isToday = new Date().toDateString() === currentDate.toDateString();
        const slots   = this.groupSessionsBySlot(dayEntries);

        let avgRatio = 0, ratioColor = '#eee';
        if (dayEntries.length > 0) {
            const ratios = dayEntries.map(s => {
                const r = this.calculateAcuteChronicRatio(s.playerId, 7, currentDate);
                return parseFloat(r.ratio) || 0;
            }).filter(r => r > 0);
            if (ratios.length) {
                avgRatio   = ratios.reduce((a, b) => a + b, 0) / ratios.length;
                ratioColor = this.getRatioColor(avgRatio.toFixed(2));
            }
        }

        const matches = this._calMatchesOn(toLocalISODate(currentDate));
        dayData.push({ day, isToday, slots, avgRatio, ratioColor, individualCount, matches });
    }

    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    container.innerHTML = header + (isMobile
        ? this._renderCalendarAgenda(year, month, dayData, slotLabel)
        : this._renderCalendarGrid(year, month, dayData, slotLabel, startingDayOfWeek))
        + this._renderCalendarInfoCard();

    // Repintar si el ancho de pantalla cruza el breakpoint móvil/escritorio
    // (p.ej. al girar el móvil), para cambiar entre agenda y rejilla sin
    // tener que cambiar de mes. Se registra una sola vez.
    if (!this._calendarResizeBound) {
        this._calendarResizeBound = true;
        let lastIsMobile = isMobile;
        window.addEventListener('resize', () => {
            const nowMobile = window.matchMedia('(max-width: 768px)').matches;
            if (nowMobile !== lastIsMobile) {
                lastIsMobile = nowMobile;
                if (this.currentView === 'calendar') this.renderCalendar(this.calendarYear, this.calendarMonth);
            }
        });
    }
};

// Rejilla de escritorio (7 columnas, semana de lunes a domingo) — mismo
// aspecto que siempre ha tenido esta vista.
RPETracker.prototype._renderCalendarGrid = function(year, month, dayData, slotLabel, startingDayOfWeek) {
    let html = `
        <div class="calendar-grid">
            <div class="calendar-day-header">Lun</div>
            <div class="calendar-day-header">Mar</div>
            <div class="calendar-day-header">Mié</div>
            <div class="calendar-day-header">Jue</div>
            <div class="calendar-day-header">Vie</div>
            <div class="calendar-day-header">Sáb</div>
            <div class="calendar-day-header">Dom</div>
    `;

    for (let i = 0; i < startingDayOfWeek; i++) {
        html += '<div class="calendar-day empty"></div>';
    }

    dayData.forEach(({ day, isToday, slots, avgRatio, ratioColor, individualCount, matches = [] }) => {
        const dayClass = 'calendar-day' + (isToday ? ' today' : '') + (slots.length > 0 ? ' has-sessions' : '')
            + (matches.length > 0 && slots.length === 0 ? ' match-only' : '');

        let sessionHTML = '';
        if (slots.length === 1) {
            const slot   = slots[0];
            const avgRPE = (slot.entries.reduce((s, x) => s + x.rpe, 0) / slot.entries.length).toFixed(1);
            const icon   = slot.type === 'match' ? '🏟️' : '🏀';
            sessionHTML  = `
                <span class="session-count" title="${slot.entries.length} jugadora${slot.entries.length !== 1 ? 's' : ''}">${icon} ${slot.entries.length}</span>
                <span class="cal-rpe-avg">RPE ${avgRPE}</span>
            `;
        } else if (slots.length > 1) {
            sessionHTML = `<span class="session-count">${slots.length} sesiones</span>`;
            slots.forEach(slot => {
                const avgRPE = (slot.entries.reduce((s, x) => s + x.rpe, 0) / slot.entries.length).toFixed(1);
                const icon   = slot.type === 'match' ? '🏟️' : '🏀';
                const label  = slotLabel[slot.timeOfDay] || slot.timeOfDay;
                sessionHTML += `<span class="cal-slot-line">${icon} ${label} · RPE ${avgRPE}</span>`;
            });
        }

        if (avgRatio > 0 && slots.length > 0) {
            sessionHTML += `<span class="ratio-badge" style="background:${ratioColor};color:white;">${avgRatio.toFixed(1)}</span>`;
        }
        sessionHTML += this._calIndividualBadge(individualCount);
        sessionHTML = this._calMatchLines(matches, slots) + sessionHTML;

        html += `
            <div class="${dayClass}" onclick="window.rpeTracker?.showDaySessions(${year},${month},${day})"
                 style="background:${avgRatio > 0 ? ratioColor + '18' : 'transparent'};">
                <div class="calendar-day-number">${day}</div>
                <div class="calendar-day-sessions">${sessionHTML}</div>
            </div>
        `;
    });

    html += '</div>';
    return html;
};

// Agenda vertical para móvil: una fila por día, con el número de día a
// la izquierda y el resumen de sesiones a la derecha (mismos datos,
// colores e iconos que la rejilla; mismo modal al pulsar). Evita las
// celdas de tamaño desigual y el ancho excesivo de la rejilla de 7
// columnas en pantallas estrechas.
RPETracker.prototype._renderCalendarAgenda = function(year, month, dayData, slotLabel) {
    const dowNames = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
    const FIRST_COL_DAYS = 15; // columna izquierda: días 1-15; la derecha: del 16 al final
    const rows = [];

    dayData.forEach(({ day, isToday, slots, avgRatio, ratioColor, individualCount, matches = [] }) => {
        const dow = (new Date(year, month, day).getDay() + 6) % 7;
        const rowClass = 'cal-agenda-row' + (isToday ? ' today' : '') + (slots.length > 0 ? ' has-sessions' : '')
            + (matches.length > 0 && slots.length === 0 ? ' match-only' : '');

        let sessionHTML = '';
        if (slots.length === 0) {
            sessionHTML = individualCount > 0 || matches.length > 0 ? '' : '<span class="cal-agenda-empty">—</span>';
        } else if (slots.length === 1) {
            const slot   = slots[0];
            const avgRPE = (slot.entries.reduce((s, x) => s + x.rpe, 0) / slot.entries.length).toFixed(1);
            const icon   = slot.type === 'match' ? '🏟️' : '🏀';
            sessionHTML  = `
                <span class="session-count" title="${slot.entries.length} jugadora${slot.entries.length !== 1 ? 's' : ''}">${icon} ${slot.entries.length}</span>
                <span class="cal-rpe-avg">RPE ${avgRPE}</span>
            `;
        } else {
            sessionHTML = `<span class="session-count">${slots.length} sesiones</span>`;
            slots.forEach(slot => {
                const avgRPE = (slot.entries.reduce((s, x) => s + x.rpe, 0) / slot.entries.length).toFixed(1);
                const icon   = slot.type === 'match' ? '🏟️' : '🏀';
                const label  = slotLabel[slot.timeOfDay] || slot.timeOfDay;
                sessionHTML += `<span class="cal-slot-line">${icon} ${label} · RPE ${avgRPE}</span>`;
            });
        }

        if (avgRatio > 0 && slots.length > 0) {
            sessionHTML += `<span class="ratio-badge" style="background:${ratioColor};color:white;">${avgRatio.toFixed(1)}</span>`;
        }
        sessionHTML += this._calIndividualBadge(individualCount);
        sessionHTML = this._calMatchLines(matches, slots) + sessionHTML;

        rows.push(`
            <div class="${rowClass}" onclick="window.rpeTracker?.showDaySessions(${year},${month},${day})"
                 style="background:${avgRatio > 0 ? ratioColor + '18' : 'transparent'};">
                <div class="cal-agenda-daycol">
                    <span class="cal-agenda-daynum">${day}</span>
                    <span class="cal-agenda-dow">${dowNames[dow]}</span>
                </div>
                <div class="cal-agenda-sessions">${sessionHTML}</div>
            </div>
        `);
    });

    // Dos columnas independientes (así un día de varias líneas solo estira la suya).
    // En pantallas estrechas el CSS las apila en una sola columna, con el mismo orden.
    return '<div class="calendar-agenda">'
        + '<div class="cal-agenda-col">' + rows.slice(0, FIRST_COL_DAYS).join('') + '</div>'
        + '<div class="cal-agenda-col">' + rows.slice(FIRST_COL_DAYS).join('') + '</div>'
        + '</div>';
};

// ========== PARTIDOS PROGRAMADOS (Próximos objetivos) ==========

RPETracker.prototype._calMatchesOn = function(dateStr) {
    return (this.matches || []).filter(m => m.date === dateStr);
};

// Línea «vs Rival» de cada partido del día. Si ya hay una sesión de tipo partido,
// va sin icono porque la línea de la sesión ya lo muestra. No cuenta en RPE ni ratio.
RPETracker.prototype._calMatchLines = function(matches, slots) {
    const icon = slots.some(s => s.type === 'match') ? '' : '🏟️ ';
    return matches.map(m => {
        const rival = esc(m.rival || '—');
        return `<span class="cal-match" title="Partido vs ${rival}">${icon}vs ${rival}</span>`;
    }).join('');
};

// Bloque con los datos del partido, arriba en el detalle del día.
RPETracker.prototype._calMatchDetail = function(m) {
    const hasValue = v => v !== '' && v !== undefined && v !== null;
    const competition = m.competition === 'friendly' ? 'Amistoso' : (m.competition || 'Liga');
    const result = hasValue(m.localScore) && hasValue(m.visitorScore)
        ? `${m.localTeam || 'Local'} ${m.localScore} – ${m.visitorScore} ${m.visitorTeam || 'Visitante'}`
        : '';
    const meta = [m.time, m.venue === 'casa' ? 'Casa' : m.venue, competition, result]
        .filter(Boolean).map(v => esc(v)).join(' &nbsp;·&nbsp; ');
    return `
        <div class="cal-modal-slot">
            <div class="cal-modal-slot-header">
                <span class="cal-modal-slot-title">🏟️ vs ${esc(m.rival || '—')}</span>
                <span class="cal-modal-slot-meta">${meta}</span>
            </div>
        </div>
    `;
};

// Marca pequeña en un día con sesiones INDIVIDUALES (jugadoras lesionadas o no disponibles ese
// día): no cuentan en las medias del equipo, pero así se sabe que existen.
RPETracker.prototype._calIndividualBadge = function(count) {
    if (!count) return '';
    const txt = count === 1 ? '1 sesión individual' : count + ' sesiones individuales';
    return `<span class="cal-individual" title="${txt} (jugadora lesionada o no disponible): no cuenta en las medias del equipo">🏥 ${count}</span>`;
};

// Tarjeta desplegable "info" bajo el calendario: explica cada dato que se
// ve en un día de entreno. Reutiliza el estilo .ewma-info-box. Recuerda si
// estaba abierta al cambiar de mes (this._calInfoOpen).
RPETracker.prototype._renderCalendarInfoCard = function() {
    const open = this._calInfoOpen ? 'open' : '';
    return `
        <details class="ewma-info-box cal-info-box" id="calInfoDetails" ${open}
                 ontoggle="if (window.rpeTracker) window.rpeTracker._calInfoOpen = this.open">
            <summary class="ewma-summary">
                <span>ℹ️ ¿Qué significa cada dato del calendario?</span>
                <span class="ewma-toggle-hint">ver más</span>
            </summary>
            <div class="ewma-body">
                <ul style="margin-left:1.25rem;color:var(--gray);line-height:1.5">
                    <li><strong>🏀 / 🏟️ + número:</strong> tipo de sesión (entrenamiento o partido) y cuántas jugadoras tienen RPE registrado ese día.</li>
                    <li><strong>RPE 6.2:</strong> media del esfuerzo percibido (escala 1–10) de esas jugadoras en la sesión.</li>
                    <li><strong>vs Rival:</strong> partido de «Próximos objetivos». Con borde discontinuo si todavía no hay ninguna sesión registrada ese día.</li>
                    <li><strong>2 sesiones:</strong> si hay más de una sesión el mismo día, aparece una línea por turno (Mañana, Tarde o Noche) con su RPE medio.</li>
                    <li><strong>Etiqueta de color (ej. 1.1):</strong> ratio A:C medio de las jugadoras que entrenaron ese día, calculado con las sesiones hasta esa fecha. Compara la carga reciente (agudo) con la habitual (crónico).
                        <div style="margin-top:0.25rem">
                            <span style="color:#1565c0;font-weight:700">&lt;0.8 azul</span> · descarga &nbsp;
                            <span style="color:#2e7d32;font-weight:700">0.8–1.3 verde</span> · óptimo &nbsp;
                            <span style="color:#ef6c00;font-weight:700">1.3–1.5 naranja</span> · precaución &nbsp;
                            <span style="color:#c62828;font-weight:700">&gt;1.5 rojo</span> · peligro
                        </div>
                    </li>
                    <li><strong>Fondo del día:</strong> tinte suave del mismo color que la etiqueta del ratio.</li>
                    <li><strong>Sin etiqueta de ratio:</strong> todavía no hay datos suficientes (menos de 7 sesiones en los 28 días anteriores).</li>
                    <li><strong>🏥 + número:</strong> sesiones individuales de jugadoras lesionadas o no disponibles ese día. Se guardan en su ficha, pero no cuentan en los promedios del equipo (RPE, ratio); se ven en el detalle del día.</li>
                    <li><strong>Borde naranja grueso:</strong> es el día de hoy.</li>
                    <li><strong>Al pulsar un día</strong> se abre el detalle por jugadora: RPE, carga (RPE × minutos) y ratio A:C de ese día.</li>
                </ul>
            </div>
        </details>
    `;
};

// ========== DAY MODAL ==========

RPETracker.prototype.showDaySessions = function(year, month, day) {
    const date    = new Date(year, month, day);
    const entries = this.sessions.filter(s => s.date.slice(0, 10) === toLocalISODate(date));

    const matches = this._calMatchesOn(toLocalISODate(date));

    if (entries.length === 0 && matches.length === 0) { AppAlert.show('No hay sesiones en este día'); return; }

    const slots     = this.groupSessionsBySlot(entries);
    const slotLabel = { morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche' };
    const slotOrder = { morning: 0, afternoon: 1, evening: 2 };
    slots.sort((a, b) => (slotOrder[a.timeOfDay] ?? 9) - (slotOrder[b.timeOfDay] ?? 9));

    let html = matches.map(m => this._calMatchDetail(m)).join('');
    let anyOut = false;   // ¿hay alguna jugadora fuera del grupo ese día?

    slots.forEach(slot => {
        const label    = slotLabel[slot.timeOfDay] || slot.timeOfDay;
        const icon     = slot.type === 'match' ? '🏟️' : '🏀';
        const typeName = slot.type === 'match' ? 'Partido' : 'Entrenamiento';
        // Medias del turno: solo trabajo de equipo (las jugadoras fuera ese día se listan, pero no cuentan)
        const teamEntries = slot.entries.filter(e => this.isTeamSession(e));
        const avgRPE   = teamEntries.length ? (teamEntries.reduce((s, x) => s + x.rpe, 0) / teamEntries.length).toFixed(1) : '—';
        const avgLoad  = teamEntries.length ? Math.round(teamEntries.reduce((s, x) => s + (x.load || x.rpe * (x.duration || 60)), 0) / teamEntries.length) : '—';
        const dur      = slot.entries[0].duration || 60;
        const hasNotes = slot.entries.some(e => e.notes);

        html += `
            <div class="cal-modal-slot">
                <div class="cal-modal-slot-header">
                    <span class="cal-modal-slot-title">${icon} ${label} · ${typeName}</span>
                    <span class="cal-modal-slot-meta">${dur}min &nbsp;·&nbsp; RPE medio <strong>${avgRPE}</strong> &nbsp;·&nbsp; Carga media <strong>${avgLoad}</strong></span>
                </div>
                <table class="cal-modal-table">
                    <thead>
                        <tr>
                            <th>Jugadora</th>
                            <th>RPE</th>
                            <th>Carga</th>
                            <th>Ratio A:C</th>
                            ${hasNotes ? '<th>Notas</th>' : ''}
                        </tr>
                    </thead>
                    <tbody>
        `;

        slot.entries
            .sort((a, b) => {
                const pa = this.players.find(p => p.id === a.playerId);
                const pb = this.players.find(p => p.id === b.playerId);
                return (pa?.name || '').localeCompare(pb?.name || '');
            })
            .forEach(entry => {
                const player = this.players.find(p => p.id === entry.playerId);
                const isOut  = !this.isTeamSession(entry);
                anyOut = anyOut || isOut;
                const name   = (player
                    ? `${esc(player.name)}${player.number ? ' <span class="db-num">#' + esc(player.number) + '</span>' : ''}`
                    : 'Desconocida') + (isOut ? ' <span title="Fuera del grupo ese día: no cuenta en las medias del equipo">🏥</span>' : '');
                const ratio  = this.calculateAcuteChronicRatio(entry.playerId, 7, date);
                const rColor = this.getRatioColor(ratio.ratio);
                const load   = entry.load || entry.rpe * (entry.duration || 60);

                html += `
                    <tr onclick="window.rpeTracker?.showSessionDetail('${entry.id}')" style="cursor:pointer;${isOut ? 'opacity:0.6;' : ''}">
                        <td>${name}</td>
                        <td><span style="color:${this.getRPEColor(entry.rpe)};font-weight:700;">${entry.rpe}</span></td>
                        <td>${load}</td>
                        <td><span style="color:${rColor};font-weight:600;">${ratio.ratio}</span></td>
                        ${hasNotes ? `<td class="cal-modal-notes">${esc(entry.notes || '—')}</td>` : ''}
                    </tr>
                `;
            });

        html += `</tbody></table></div>`;
    });

    // Media global del día si hay más de una sesión
    const teamDay = this.getTeamSessions(entries);
    if (slots.length > 1 && teamDay.length > 0) {
        const dayAvgRPE  = (teamDay.reduce((s, x) => s + x.rpe, 0) / teamDay.length).toFixed(1);
        const dayAvgLoad = Math.round(teamDay.reduce((s, x) => s + (x.load || x.rpe * (x.duration || 60)), 0) / teamDay.length);
        html += `
            <div class="cal-modal-day-avg">
                Media del día &nbsp;·&nbsp; RPE <strong>${dayAvgRPE}</strong> &nbsp;·&nbsp; Carga <strong>${dayAvgLoad}</strong>
            </div>
        `;
    }
    if (anyOut) {
        html += `<div class="cal-modal-day-avg" style="font-size:0.8rem;">🏥 Jugadora fuera del grupo ese día (lesión o no disponible): su sesión se guarda, pero no cuenta en las medias del equipo.</div>`;
    }

    const MODAL_ID = 'daySessionsModal';
    const existingDay = document.getElementById(MODAL_ID);
    if (existingDay) existingDay.remove();

    const labelId = 'daySessionsTitle';
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = MODAL_ID;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', labelId);
    modal.innerHTML = `
        <div class="modal-content cal-modal-content">
            <div class="modal-header">
                <h2 id="${labelId}">${entries.length ? 'Sesiones' : 'Partido'} del ${day}/${month + 1}/${year}</h2>
                <button onclick="document.getElementById('${MODAL_ID}')?.remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="cal-modal-body">${html}</div>
        </div>
    `;
    document.body.appendChild(modal);

    const ftRelease = trapFocus(modal);

    modal.addEventListener('click', e => {
        if (e.target === modal) { ftRelease(); modal.remove(); }
    });
    modal.addEventListener('keydown', e => {
        if (e.key === 'Escape') { ftRelease(); modal.remove(); }
    });
};

// ========== NAV ==========

RPETracker.prototype.initializeCalendar = function() {
    this.calendarYear  = new Date().getFullYear();
    this.calendarMonth = new Date().getMonth();
};

RPETracker.prototype.previousMonth = function() {
    this.calendarMonth--;
    if (this.calendarMonth < 0) { this.calendarMonth = 11; this.calendarYear--; }
    this.renderCalendar(this.calendarYear, this.calendarMonth);
};

RPETracker.prototype.nextMonth = function() {
    this.calendarMonth++;
    if (this.calendarMonth > 11) { this.calendarMonth = 0; this.calendarYear++; }
    this.renderCalendar(this.calendarYear, this.calendarMonth);
};

// ========== TEMPORAL COMPARISON ==========

RPETracker.prototype.renderTemporalComparison = function(playerId) {
    const now = new Date();
    const thisWeekStart = new Date(now);
    thisWeekStart.setDate(now.getDate() - now.getDay());
    thisWeekStart.setHours(0, 0, 0, 0);
    const lastWeekStart = new Date(thisWeekStart);
    lastWeekStart.setDate(lastWeekStart.getDate() - 7);

    const playerSessions   = this.sessions.filter(s => s.playerId === playerId);
    const thisWeekSessions = playerSessions.filter(s => new Date(s.date) >= thisWeekStart);
    const lastWeekSessions = playerSessions.filter(s => { const d = new Date(s.date); return d >= lastWeekStart && d < thisWeekStart; });

    const sumLoad = arr => arr.reduce((sum, s) => sum + (s.load || s.rpe * (s.duration || 60)), 0);
    const avgRPE  = arr => arr.length ? arr.reduce((sum, s) => sum + s.rpe, 0) / arr.length : 0;

    const thisLoad = sumLoad(thisWeekSessions), lastLoad = sumLoad(lastWeekSessions);
    const thisAvg  = avgRPE(thisWeekSessions),  lastAvg  = avgRPE(lastWeekSessions);

    return {
        thisWeek: { sessions: thisWeekSessions.length, load: Math.round(thisLoad), avgRPE: thisAvg.toFixed(1) },
        lastWeek: { sessions: lastWeekSessions.length, load: Math.round(lastLoad), avgRPE: lastAvg.toFixed(1) },
        changes:  {
            load:     lastLoad > 0 ? ((thisLoad - lastLoad) / lastLoad * 100).toFixed(1) : 0,
            rpe:      lastAvg  > 0 ? ((thisAvg  - lastAvg)  / lastAvg  * 100).toFixed(1) : 0,
            sessions: thisWeekSessions.length - lastWeekSessions.length
        }
    };
};

// ========== WEEKLY SUMMARY ==========

RPETracker.prototype.getWeeklySummary = function() {
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    weekStart.setHours(0, 0, 0, 0);

    const weekSessions  = this.sessions.filter(s => new Date(s.date) >= weekStart);
    const totalLoad     = weekSessions.reduce((sum, s) => sum + (s.load || s.rpe * (s.duration || 60)), 0);
    const avgRPE        = weekSessions.length ? weekSessions.reduce((sum, s) => sum + s.rpe, 0) / weekSessions.length : 0;
    const playersAtRisk = this.activePlayers.filter(p => parseFloat(this.calculateAcuteChronicRatio(p.id).ratio) > 1.5);

    return {
        sessions:      weekSessions.length,
        totalLoad:     Math.round(totalLoad),
        avgRPE:        avgRPE.toFixed(1),
        training:      weekSessions.filter(s => s.type === 'training').length,
        matches:       weekSessions.filter(s => s.type === 'match').length,
        playersAtRisk: playersAtRisk.length,
        riskPlayers:   playersAtRisk.map(p => ({ name: p.name, number: p.number, ratio: this.calculateAcuteChronicRatio(p.id).ratio }))
    };
};

AppReady.dom(() => {
    if (typeof rpeTracker !== 'undefined') rpeTracker.initializeCalendar();
});

// ========== SEASON BLOCKS ==========

RPETracker.prototype._seasonBlockTypes = [
    { key: 'preseason',    label: 'Pretemporada',  color: '#1e88e5', icon: '🏗️' },
    { key: 'competition',  label: 'Competición',   color: '#e53935', icon: '🏆' },
    { key: 'taper',        label: 'Taper',         color: '#8e24aa', icon: '⬇️' },
    { key: 'rest',         label: 'Descanso',      color: '#43a047', icon: '💤' },
];

RPETracker.prototype.loadSeasonBlocks = function() {
    if (window.firebaseSync) {
        window.firebaseSync.onSeasonBlocksChange(blocks => {
            this.seasonBlocks = blocks || [];
            // Refresh badge if weekplan is visible
            if (this.currentView === 'weekplan' && typeof this.renderWeeklyPlanning === 'function') {
                this.renderWeeklyPlanning();
            }
        });
    } else {
        try {
            this.seasonBlocks = JSON.parse(localStorage.getItem('rpe_seasonBlocks') || '[]');
        } catch(e) { this.seasonBlocks = []; }
    }
};

RPETracker.prototype.saveSeasonBlocks = function() {
    if (window.firebaseSync) {
        window.firebaseSync.saveSeasonBlocks(this.seasonBlocks || []);
    } else {
        localStorage.setItem('rpe_seasonBlocks', JSON.stringify(this.seasonBlocks || []));
    }
};

RPETracker.prototype.getActiveSeasonBlock = function() {
    if (!this.seasonBlocks) return null;
    const today = toLocalISODate(new Date());
    return this.seasonBlocks.find(b => b.start <= today && b.end >= today) || null;
};

RPETracker.prototype.renderSeasonBlocksManager = function(targetId) {
    const container = document.getElementById(targetId || 'seasonBlocksView');
    if (!container) return;
    if (!this.seasonBlocks) this.loadSeasonBlocks();

    const types = this._seasonBlockTypes;
    const blocks = (this.seasonBlocks || []).slice().sort((a, b) => a.start.localeCompare(b.start));

    const today = toLocalISODate(new Date());

    const blocksHTML = blocks.length === 0
        ? `<div class="an-empty" style="padding:2rem;text-align:center;color:var(--text-secondary)">Sin bloques de temporada definidos</div>`
        : blocks.map(b => {
            const t = types.find(t => t.key === b.type) || types[0];
            const isActive = b.start <= today && b.end >= today;
            const isPast   = b.end < today;
            return `
                <div class="season-block-row${isActive ? ' season-block-active' : isPast ? ' season-block-past' : ''}">
                    <span class="season-block-icon">${t.icon}</span>
                    <span class="season-block-label" style="color:${t.color}">${t.label}</span>
                    <span class="season-block-dates">${b.start} → ${b.end}</span>
                    ${b.note ? `<span class="season-block-note">${esc(b.note)}</span>` : ''}
                    ${isActive ? `<span class="season-active-badge">● Activo</span>` : ''}
                    <button type="button" class="btn-icon-sm" onclick="window.rpeTracker?.openSeasonBlockModal('${b.id}')" title="Editar" aria-label="Editar bloque">${Icon.html('pencil')}</button>
                    <button type="button" class="btn-icon-sm" onclick="window.rpeTracker?.deleteSeasonBlock('${b.id}')" title="Eliminar" aria-label="Eliminar bloque">${Icon.html('trash')}</button>
                </div>
            `;
        }).join('');

    container.innerHTML = `
        <div class="weekplan-header">
            <div>
                <h2 class="view-title" style="margin:0 0 .25rem">📆 Bloques de Temporada</h2>
                <p style="margin:0;color:var(--text-secondary);font-size:.85rem">Gestión de fases: pretemporada, competición, taper</p>
            </div>
            <button type="button" class="btn-ui btn-ui--icon btn-ui--sm btn-ui--primary" onclick="window.rpeTracker?.openSeasonBlockModal()" title="Nuevo bloque" aria-label="Nuevo bloque">${Icon.html('plus')}</button>
        </div>
        <div class="season-blocks-list">${blocksHTML}</div>
    `;
};

RPETracker.prototype.openSeasonBlockModal = function(blockId) {
    const existing = blockId ? (this.seasonBlocks || []).find(b => b.id === blockId) : null;
    const types = this._seasonBlockTypes;

    const MODAL_ID = 'seasonBlockModal';
    const prevModal = document.getElementById(MODAL_ID);
    if (prevModal) prevModal.remove();

    const labelId = 'seasonBlockModalTitle';
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = MODAL_ID;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', labelId);
    modal.innerHTML = `
        <div class="modal-content" style="max-width:420px">
            <div class="modal-header">
                <h2 id="${labelId}">${existing ? 'Editar bloque' : 'Nuevo bloque de temporada'}</h2>
                <button onclick="document.getElementById('${MODAL_ID}')?.remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body" style="padding:1.25rem;display:flex;flex-direction:column;gap:1rem">
                <div>
                    <label class="form-label">Tipo de bloque</label>
                    <select id="sbType" class="form-control">
                        ${types.map(t => `<option value="${t.key}" ${existing && existing.type === t.key ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}
                    </select>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:.75rem">
                    <div>
                        <label class="form-label">Fecha inicio</label>
                        <input type="date" id="sbStart" class="form-control" value="${existing ? existing.start : ''}">
                    </div>
                    <div>
                        <label class="form-label">Fecha fin</label>
                        <input type="date" id="sbEnd" class="form-control" value="${existing ? existing.end : ''}">
                    </div>
                </div>
                <div>
                    <label class="form-label">Nota (opcional)</label>
                    <input type="text" id="sbNote" class="form-control" placeholder="Ej: Liga ACB" value="${existing ? esc(existing.note || '') : ''}">
                </div>
                <div style="display:flex;gap:.5rem;justify-content:flex-end">
                    <button type="button" class="btn-ui" onclick="document.getElementById('${MODAL_ID}')?.remove()">Cancelar</button>
                    <button type="button" class="btn-ui btn-ui--primary" id="sbSaveBtn">${Icon.html('device-floppy')}Guardar</button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const ftRelease = trapFocus(modal);

    modal.addEventListener('click', e => {
        if (e.target === modal) { ftRelease(); modal.remove(); }
    });
    modal.addEventListener('keydown', e => {
        if (e.key === 'Escape') { ftRelease(); modal.remove(); }
    });

    modal.querySelector('#sbSaveBtn').addEventListener('click', () => {
        const type  = modal.querySelector('#sbType').value;
        const start = modal.querySelector('#sbStart').value;
        const end   = modal.querySelector('#sbEnd').value;
        const note  = modal.querySelector('#sbNote').value.trim();

        if (!start || !end) { AppAlert.show('Introduce fechas de inicio y fin'); return; }
        if (end < start)    { AppAlert.show('La fecha fin debe ser posterior al inicio'); return; }

        if (!this.seasonBlocks) this.seasonBlocks = [];

        if (existing) {
            Object.assign(existing, { type, start, end, note });
        } else {
            this.seasonBlocks.push({ id: `sb_${Date.now()}`, type, start, end, note });
        }

        this.saveSeasonBlocks();
        ftRelease();
        modal.remove();
        this.renderSeasonBlocksManager();
        // Refresh weekplan header badge if visible
        const wpView = document.getElementById('weeklyPlanView');
        if (wpView && wpView.style.display !== 'none') this.renderWeeklyPlanning();
    });
};

RPETracker.prototype.deleteSeasonBlock = function(id) {
    AppConfirm.show({title:'¿Eliminar bloque?',message:'Esta acción no se puede deshacer.',confirmText:'Eliminar',danger:true}).then(ok=>{ if(!ok) return;
    this.seasonBlocks = (this.seasonBlocks || []).filter(b => b.id !== id);
    this.saveSeasonBlocks();
    this.renderSeasonBlocksManager();
    const wpView = document.getElementById('weeklyPlanView');
    if (wpView && wpView.style.display !== 'none') this.renderWeeklyPlanning();
    });
};
