// app-sessions.js — Módulo de sesiones de equipo: creación, listado, detalle, edición (extraído de app.js V25)

RPETracker.prototype.openNewSessionModal = function() {
    if (this.activePlayers.length === 0) {
        AppAlert.show('⚠️ Primero debes añadir jugadoras en la sección "Jugadoras"');
        return;
    }
    this.selectedPlayerIds = [];
    const _modal1 = document.getElementById('newSessionModal');
    _modal1.classList.add('active');
    this._ftRelease = trapFocus(_modal1);
    this.setDefaultDateTime();
    // Si se cambia la fecha, se vuelve a evaluar quién está lesionada/no disponible ese día
    const _dateInput = document.getElementById('sessionDate');
    if (_dateInput) _dateInput.onchange = () => this.renderPlayerButtonsMulti();
    this._populateSeasonSelector();
    this.renderPlayerButtonsMulti();
    document.getElementById('sessionDuration').value = 60;
    // Reset duration buttons
    document.querySelectorAll('.duration-btn').forEach(b => b.classList.remove('selected'));
    const d60 = document.querySelector('[data-duration="60"]');
    if (d60) d60.classList.add('selected');
    // Fase 3B: reset del modo "minutos individuales" — cada sesión nueva empieza sin personalizar
    const indivCheck = document.getElementById('individualizeMinutes');
    if (indivCheck) indivCheck.checked = false;
    this._individualDurations = {};
    this.goToStep1();
};


// Fecha (YYYY-MM-DD) de la sesión que se está creando; si no hay, hoy.
RPETracker.prototype._newSessionDate = function() {
    const el = document.getElementById('sessionDate');
    return (el && el.value) ? el.value.slice(0, 10) : toLocalISODate(new Date());
};

// 'full' | 'partial' | 'out' de una jugadora para la fecha de la nueva sesión.
// Si el módulo de lesiones no estuviera disponible, no se bloquea nada (todas 'full').
RPETracker.prototype._sessionParticipation = function(playerId, dateISO) {
    return typeof this.getPlayerParticipation === 'function'
        ? this.getPlayerParticipation(playerId, dateISO)
        : 'full';
};

// Jugadoras que pueden participar en la sesión (todas menos las que están fuera ese día)
RPETracker.prototype._eligiblePlayerIds = function() {
    const date = this._newSessionDate();
    return this.getPlayersActiveOn(date).filter(p => this._sessionParticipation(p.id, date) !== 'out').map(p => p.id);
};

RPETracker.prototype.renderPlayerButtonsMulti = function() {
    const container = document.getElementById('playerButtons');
    if (!container) return;
    const date = this._newSessionDate();
    container.innerHTML = this.getPlayersActiveOn(date).map(player => {
        const color = PlayerTokens.get(player);
        const part = this._sessionParticipation(player.id, date);
        const selected = (this.selectedPlayerIds || []).includes(player.id);
        const absence = typeof this.getAbsenceOn === 'function' ? this.getAbsenceOn(player.id, date) : null;
        const absentLabel = absence ? 'Ausente: ' + absence.label : '';
        const flag = absence
            ? `<span class="player-btn-flag" title="${esc(absentLabel)} ese día" aria-label="${esc(absentLabel)} ese día">🚫</span>`
            : part === 'out'
            ? '<span class="player-btn-flag" title="Lesionada o no disponible ese día" aria-label="Lesionada o no disponible ese día">🏥</span>'
            : part === 'partial'
                ? '<span class="player-btn-flag" title="Participa con limitaciones ese día" aria-label="Participa con limitaciones ese día">🩹</span>'
                : '';
        return `
        <button type="button" class="player-btn${selected ? ' multi-selected' : ''}${part === 'out' ? ' player-btn--out' : ''}" data-player-id="${player.id}" style="--player-token:${color}">
            ${flag}
            <span class="player-btn-absent" role="button" data-absent-player="${player.id}"
                title="${absence ? 'Editar o quitar la ausencia' : 'Marcar ausente (selección, club, estudios…)'}"
                aria-label="${absence ? 'Editar o quitar la ausencia de ' : 'Marcar ausente a '}${esc(player.name)}">${absence ? Icon.html('pencil') : Icon.html('ban')}</span>
            ${PlayerTokens.avatar(player, 50, '1.3rem', 'player-btn-avatar')}
            <div class="player-btn-name">${esc(player.name)}</div>
            ${player.number ? `<div class="player-btn-number">#${esc(player.number)}</div>` : ''}
        </button>`;
    }).join('');
    this.updateSelectedCount();
};

RPETracker.prototype._populateSeasonSelector = function() {
    const sel = document.getElementById('sessionSeason');
    if (!sel) return;
    const seasons = Store.getSeasonsFromSessions(this.sessions);
    sel.innerHTML = seasons.map(s =>
        `<option value="${s}"${s === Store.getActiveSeason() ? ' selected' : ''}>${s}</option>`
    ).join('') + `<option value="__new__">+ Nueva temporada…</option>`;

    // Mostrar/ocultar input de temporada nueva
    sel.onchange = () => {
        const wrap = document.getElementById('newSeasonInputWrap');
        if (wrap) wrap.style.display = sel.value === '__new__' ? 'flex' : 'none';
    };

    const wrap = document.getElementById('newSeasonInputWrap');
    if (wrap) wrap.style.display = 'none';
};

RPETracker.prototype._getSelectedSeason = function() {
    const sel = document.getElementById('sessionSeason');
    if (!sel) return Store.getActiveSeason();
    if (sel.value === '__new__') {
        const input = document.getElementById('newSeasonInput');
        const val   = (input ? input.value : '').trim();
        if (!val) {
            this.showToast('⚠️ Escribe el nombre de la nueva temporada', 'warning');
            return null; // señal de error
        }
        return val;
    }
    return sel.value || Store.getActiveSeason();
};

RPETracker.prototype.togglePlayerSelection = function(playerId) {
    if (!this.selectedPlayerIds) this.selectedPlayerIds = [];
    const idx = this.selectedPlayerIds.indexOf(playerId);
    if (idx === -1) {
        this.selectedPlayerIds.push(playerId);
        // Aviso (sin bloquear): puede que haga trabajo individual y el staff quiera registrarlo
        if (this._sessionParticipation(playerId, this._newSessionDate()) === 'out') {
            const p = this.players.find(x => x.id === playerId);
            const absence = typeof this.getAbsenceOn === 'function' ? this.getAbsenceOn(playerId, this._newSessionDate()) : null;
            // showToast pinta con textContent (no HTML): el nombre no necesita esc()
            if (absence) {
                this.showToast('🚫 ' + (p ? p.name : 'Esta jugadora') + ' figura como ausente (' + absence.label + ') ese día. Se registrará su sesión y se quitará su ausencia de ese día; comprueba que es correcto.', 'warning');
            } else {
                this.showToast('🏥 ' + (p ? p.name : 'Esta jugadora') + ' figura como lesionada o no disponible ese día. Se registrará su sesión; comprueba que es correcto.', 'warning');
            }
        }
    } else {
        this.selectedPlayerIds.splice(idx, 1);
    }
    // Update button styles
    document.querySelectorAll('.player-btn').forEach(btn => {
        const id = btn.dataset.playerId;
        btn.classList.toggle('multi-selected', this.selectedPlayerIds.includes(id));
    });
    this.updateSelectedCount();
};

// Mini-formulario para marcar (o quitar) la ausencia de una jugadora desde el Paso 1 de Nueva sesión.
// Primer día = fecha de la sesión; "Hasta" = último día de ausencia (incluido). Por defecto, solo ese día.
RPETracker.prototype.openAbsentModal = function(playerId) {
    const player = (this.players || []).find(p => p.id === playerId);
    if (!player) return;
    const day = this._newSessionDate();
    const current = this.getAbsenceOn(playerId, day);
    const prev = document.getElementById('absentModal');
    if (prev) prev.remove();

    // Sin motivo por defecto: no se inventa uno si no se elige
    const reasonOptions = `<option value=""${current && current.reason ? '' : ' selected'}>Sin especificar</option>`
        + Object.keys(ABSENCE_REASONS).map(k =>
            `<option value="${k}"${current && current.reason === k ? ' selected' : ''}>${esc(ABSENCE_REASONS[k])}</option>`).join('');
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = 'absentModal';
    modal.innerHTML = `
        <div class="modal-content" style="max-width:420px">
            <div class="modal-header">
                <h2>🚫 Ausente</h2>
                <button type="button" class="btn-close" id="absentClose" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body" style="padding:1.25rem 1.5rem">
                <p style="margin:0 0 1rem"><strong>${esc(player.name)}</strong> · desde el ${esc(day.split('-').reverse().join('/'))}</p>
                <div class="form-group">
                    <label for="absentReason">Motivo</label>
                    <select id="absentReason">${reasonOptions}</select>
                </div>
                <div class="form-group">
                    <label for="absentUntil">Hasta (incluido)</label>
                    <input type="date" id="absentUntil" value="${esc(day)}" min="${esc(day)}">
                    <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.3rem">Si lo dejas igual, solo se marca ese día. No cuenta en carga ni RPE; el wellness sigue contando.</div>
                </div>
                ${current ? `<div style="font-size:0.85rem;color:var(--text-muted)">Ya figura como ausente (${esc(current.label)}). Guardar actualiza el motivo y las fechas.</div>` : ''}
            </div>
            <div class="modal-footer">
                ${current ? '<button type="button" class="btn-ui" id="absentClear">Quitar ausencia</button>' : ''}
                <button type="button" class="btn-ui" id="absentCancel">Cancelar</button>
                <button type="button" class="btn-ui btn-ui--primary" id="absentSave">${Icon.html('device-floppy')}<span>Guardar</span></button>
            </div>
        </div>`;
    document.body.appendChild(modal);

    const release = typeof trapFocus === 'function' ? trapFocus(modal) : null;
    const close = () => { if (release) release(); modal.remove(); };
    modal.querySelector('#absentClose').onclick = close;
    modal.querySelector('#absentCancel').onclick = close;
    modal.querySelector('#absentSave').onclick = () => {
        const until = modal.querySelector('#absentUntil').value || day;
        const res = this.setAbsence(playerId, day, until, modal.querySelector('#absentReason').value);
        if (!res.ok) { this.showToast('⚠️ ' + res.error, 'warning'); return; }
        // Una ausente no entra en la sesión: se quita de la selección si estaba marcada
        this.selectedPlayerIds = (this.selectedPlayerIds || []).filter(id => id !== playerId);
        close();
        this.renderPlayerButtonsMulti();
        this.showToast(res.marked === 0
            ? 'ℹ️ No se ha marcado ningún día: ya tiene sesión guardada en esas fechas'
            // showToast pinta con textContent (no HTML): el nombre no necesita esc()
            : '🚫 ' + player.name + ': ausente ' + (res.marked === 1 ? '1 día' : res.marked + ' días')
                + (res.skipped ? ' (' + res.skipped + ' con sesión, sin marcar)' : ''), 'success');
    };
    const clearBtn = modal.querySelector('#absentClear');
    if (clearBtn) clearBtn.onclick = () => {
        const n = this.clearAbsenceFrom(playerId, day);
        close();
        this.renderPlayerButtonsMulti();
        this.showToast(`✅ Ausencia quitada (${n === 1 ? '1 día' : n + ' días'})`, 'success');
    };
};

RPETracker.prototype.updateSelectedCount = function() {
    const el = document.getElementById('selectedCount');
    if (!el) return;
    const n = (this.selectedPlayerIds || []).length;
    el.textContent = n === 0 ? '0 jugadoras seleccionadas'
        : n === 1 ? '1 jugadora seleccionada'
        : `${n} jugadoras seleccionadas`;
    el.classList.toggle('has-selection', n > 0);

    // Update select-all button
    const btn = document.getElementById('selectAllBtn');
    if (!btn) return;
    // "Todas" = todas las que pueden participar ese día (las lesionadas/no disponibles no cuentan)
    const eligible = this._eligiblePlayerIds();
    const allSelected = eligible.length > 0 && eligible.every(id => this.selectedPlayerIds.includes(id));
    if (allSelected) {
        btn.textContent = 'Deseleccionar todas';
        btn.classList.add('active');
    } else {
        btn.textContent = 'Seleccionar todas';
        btn.classList.remove('active');
    }
};

RPETracker.prototype.selectAllPlayers = function() {
    if (!this.selectedPlayerIds) this.selectedPlayerIds = [];
    // "Todas" = las que pueden participar ese día: una lesionada (o no disponible) no entrena y
    // el RPE es obligatorio para cada seleccionada, así que se le tendría que inventar un valor.
    const eligible = this._eligiblePlayerIds();
    const allSelected = eligible.length > 0 && eligible.every(id => this.selectedPlayerIds.includes(id));
    if (allSelected) {
        this.selectedPlayerIds = [];
    } else {
        this.selectedPlayerIds = eligible;
        const skipped = this.getPlayersActiveOn(this._newSessionDate()).length - eligible.length;
        if (skipped > 0) {
            this.showToast(`🏥 ${skipped === 1 ? '1 jugadora no se ha seleccionado' : skipped + ' jugadoras no se han seleccionado'} (lesionada, ausente o no disponible ese día). Puedes añadirla a mano.`, 'info');
        }
    }
    document.querySelectorAll('.player-btn').forEach(btn => {
        btn.classList.toggle('multi-selected', this.selectedPlayerIds.includes(btn.dataset.playerId));
    });
    this.updateSelectedCount();
};

RPETracker.prototype.selectPlayer = function(playerId) {
    this.togglePlayerSelection(playerId);
};

RPETracker.prototype.goToStep1 = function() {
    document.getElementById('sessionStep1').style.display = '';
    document.getElementById('sessionStep2').style.display = 'none';
    document.getElementById('modalTitle').textContent = 'Nueva Sesión — Paso 1';
    document.getElementById('dot1').classList.add('active');
    document.getElementById('dot1').classList.remove('done');
    document.getElementById('dot2').classList.remove('active');
};

RPETracker.prototype.goToStep2 = function() {
    if (!this.selectedPlayerIds || this.selectedPlayerIds.length === 0) {
        this.showToast('⚠️ Selecciona al menos una jugadora', 'warning');
        return;
    }
    const date = document.getElementById('sessionDate').value;
    if (!date) {
        this.showToast('⚠️ Selecciona una fecha', 'warning');
        return;
    }
    this.renderPlayerRpeList();
    document.getElementById('sessionStep1').style.display = 'none';
    document.getElementById('sessionStep2').style.display = '';
    document.getElementById('modalTitle').textContent = 'Nueva Sesión — Paso 2';
    document.getElementById('dot1').classList.remove('active');
    document.getElementById('dot1').classList.add('done');
    document.getElementById('dot2').classList.add('active');
    // Scroll al inicio del modal al entrar en paso 2
    const mc = document.querySelector('#newSessionModal .modal-content');
    if (mc) mc.scrollTop = 0;
};

RPETracker.prototype.renderPlayerRpeList = function() {
    const container = document.getElementById('playerRpeList');
    if (!container) return;
    // Fase 3B: si el checkbox "Individualizar minutos" está activo, cada jugadora
    // tiene su propio campo de minutos (precargado con la duración general del Paso 1
    // solo la PRIMERA vez; si ya se personalizó antes, se respeta ese valor).
    const individualize = document.getElementById('individualizeMinutes')?.checked || false;
    const generalDuration = parseInt(document.getElementById('sessionDuration')?.value) || 60;
    if (!this._individualDurations) this._individualDurations = {};

    container.innerHTML = this.selectedPlayerIds.map(playerId => {
        const player = this.players.find(p => p.id === playerId);
        if (!player) return '';
        const color = PlayerTokens.get(player);
        const playerDuration = this._individualDurations[playerId] != null
            ? this._individualDurations[playerId]
            : generalDuration;
        return `
            <div class="player-rpe-item" id="rpe-item-${player.id}" style="border-left:3px solid ${color}">
                <div class="player-rpe-header">
                    ${PlayerTokens.avatar(player, 36, '0.9rem', 'player-rpe-avatar')}
                    <div class="player-rpe-name">${esc(player.name)}${player.number ? ` <span style="opacity:0.6;font-size:0.85rem">#${esc(player.number)}</span>` : ''}</div>
                    <div style="display:flex;align-items:center;gap:6px;">
                        <div class="player-rpe-label-text" id="rpeLbl-${player.id}" style="text-align:right">${this.getRPELabel(5)}</div>
                    </div>
                </div>
                ${individualize ? `
                <div class="player-rpe-duration">
                    <span class="player-rpe-duration-label">⏱️ Minutos:</span>
                    <input type="number" class="sd-duration-input" id="playerDuration-${player.id}"
                        min="1" max="300" value="${playerDuration}"
                        onchange="window.rpeTracker?._updateIndividualDuration('${player.id}', this.value)">
                </div>` : ''}
                <div class="rpe-btn-grid" id="rpeBtns-${player.id}">
                    ${[1,2,3,4,5,6,7,8,9,10].map(v => `
                        <button type="button" class="rpe-num-btn"
                            data-player="${player.id}" data-val="${v}"
                            onclick="window.rpeTracker?.selectRPEButton('${player.id}',${v})">
                            ${v}
                        </button>`).join('')}
                </div>
                <input type="hidden" id="rpeHidden-${player.id}" value="">
                <textarea class="player-rpe-notes" id="notes-${player.id}" rows="2"
                    placeholder="Incidencias de ${esc(player.name)} (opcional)..."></textarea>
            </div>`;
    }).join('');
};

// Fase 3B: guarda en memoria el minuto personalizado de una jugadora mientras
// dura la creación de la sesión (se resetea en openNewSessionModal).
RPETracker.prototype._updateIndividualDuration = function(playerId, value) {
    if (!this._individualDurations) this._individualDurations = {};
    const n = parseInt(value);
    if (isNaN(n) || n < 1 || n > 300) return; // valor inválido: se ignora, el input HTML ya limita min/max
    this._individualDurations[playerId] = n;
};


RPETracker.prototype.selectRPEButton = function(playerId, value) {
    const val = parseInt(value);
    // Update hidden input
    const hidden = document.getElementById(`rpeHidden-${playerId}`);
    if (hidden) hidden.value = val;
    // Update label
    const lbl = document.getElementById(`rpeLbl-${playerId}`);
    if (lbl) lbl.textContent = this.getRPELabel(val);
    // Update button styles
    document.querySelectorAll(`#rpeBtns-${playerId} .rpe-num-btn`).forEach(btn => {
        const v = parseInt(btn.dataset.val);
        const active = v === val;
        const color = this.getRPEColor(v);
        btn.classList.toggle('selected', active);
        if (active) {
            btn.style.background = color;
            btn.style.color = 'white';
            btn.style.borderColor = color;
        } else {
            btn.style.removeProperty('background');
            btn.style.removeProperty('color');
            btn.style.removeProperty('border-color');
        }
    });
};

// Estado del botón «Guardar sesión» del paso 2 (bloqueado + «Guardando…» mientras se guarda)
RPETracker.prototype._setSaveSessionBusy = function(busy) {
    const btn = document.getElementById('saveSessionBtn');
    if (!btn) return;
    btn.disabled = busy;
    const label = btn.querySelector('.btn-label');
    if (label) label.textContent = busy ? 'Guardando…' : 'Guardar sesión';
};

RPETracker.prototype.saveTeamSession = function() {
    if (this._savingTeamSession) return;
    this._savingTeamSession = true;
    this._setSaveSessionBusy(true);
    try {
    const dateValue = document.getElementById('sessionDate').value;
    const timeOfDay = document.querySelector('input[name="sessionTime"]:checked').value;
    const timeString = timeOfDay === 'morning' ? 'T10:00:00' : 'T18:00:00';
    const fullDateTime = dateValue + timeString;
    const duration = parseInt(document.getElementById('sessionDuration').value) || 60;
    const individualize = document.getElementById('individualizeMinutes')?.checked || false;
    const type = document.querySelector('input[name="sessionType"]:checked').value;
    const season = this._getSelectedSeason();
    if (season === null) return; // error ya mostrado

    // Verificar que todas las jugadoras tengan RPE seleccionado
    const missingRpe = (this.selectedPlayerIds || []).filter(pid => {
        const h = document.getElementById('rpeHidden-' + pid);
        return !h || h.value === '';
    });
    if (missingRpe.length > 0) {
        const names = missingRpe.map(pid => {
            const p = this.players.find(x => x.id === pid);
            return p ? p.name : pid;
        }).join(', ');
        this.showToast('Selecciona RPE para: ' + names, 'warning');
        this._setSaveSessionBusy(false);
        this._savingTeamSession = false;
        return;
    }

    const baseId = Date.now();

    this.selectedPlayerIds.forEach((playerId, i) => {
        const hidden = document.getElementById(`rpeHidden-${playerId}`);
        const notesEl = document.getElementById(`notes-${playerId}`);
        const rpe = hidden ? parseInt(hidden.value) || 0 : 0;
        const notes = notesEl ? notesEl.value : '';
        // Fase 3B: con "Individualizar minutos" activo, cada jugadora usa su propia
        // duración (leída del input visible o, si no está, de lo guardado en memoria);
        // si algo falla, cae de vuelta a la duración general — nunca se guarda sin valor.
        let playerDuration = duration;
        if (individualize) {
            const durInput = document.getElementById(`playerDuration-${playerId}`);
            const fromInput = durInput ? parseInt(durInput.value) : NaN;
            const fromMemory = this._individualDurations ? this._individualDurations[playerId] : undefined;
            playerDuration = !isNaN(fromInput) && fromInput > 0 ? fromInput
                : (fromMemory != null ? fromMemory : duration);
        }
        const session = {
            id: (baseId + i).toString(),
            playerId,
            date: fullDateTime,
            timeOfDay,
            type,
            rpe,
            duration: playerDuration,
            load: rpe * playerDuration,
            notes,
            season
        };
        this.sessions.push(session);
    });

    this.saveSessions();
    // Si estaba marcada como ausente ese día y ha entrenado, se quita la marca de ESE día
    if (typeof this.clearAbsenceOn === 'function') this.clearAbsenceOn(this.selectedPlayerIds, dateValue);
    this.renderSessions();
    if (this.currentView === 'dashboard') this.renderDashboard();
    this.closeModal('newSessionModal');
    const n = this.selectedPlayerIds.length;

    // Batch 3: show ratio in toast for single-player saves
    if (n === 1) {
        const pid = this.selectedPlayerIds[0];
        const p = this.players.find(pl => pl.id === pid);
        const ratio = this.calculateAcuteChronicRatio(pid);
        const r = parseFloat(ratio.ratio);
        const _t1 = this.getPlayerThresholds(pid); const icon = isNaN(r) ? '' : r > _t1.high ? '🔴' : r > _t1.opt ? '🟠' : r < _t1.low ? '🔵' : '🟢';
        const rLabel = ratio.ratio === 'N/A' ? '' : ` · Ratio A:C: ${ratio.ratio} ${icon}`;
        this.showToast(`✅ Sesión guardada${rLabel}`, 'success');
    } else {
        this.showToast(`✅ ${n} sesiones guardadas`, 'success');
    }

    // Fire A:C push notifications for any player above critical threshold
    const _savedIds = [...this.selectedPlayerIds];
    setTimeout(() => PushNotifications.checkACAlerts(this, _savedIds), 300);

    this.selectedPlayerIds = [];
    } finally {
        this._savingTeamSession = false;
        this._setSaveSessionBusy(false);
    }
};

RPETracker.prototype.selectDuration = function(duration) {
    // Remove previous selection
    document.querySelectorAll('.duration-btn').forEach(btn => {
        btn.classList.remove('selected');
    });
    
    // Select new duration button if it exists
    const selectedBtn = document.querySelector(`[data-duration="${duration}"]`);
    if (selectedBtn) {
        selectedBtn.classList.add('selected');
        document.getElementById('customDuration').value = '';
    }
    
    // Set hidden input value
    document.getElementById('sessionDuration').value = duration;
};

RPETracker.prototype.getBasicFilteredSessions = function() {
    let filtered = [...this.sessions];
    
    if (this.currentPlayerFilter !== 'all') {
        filtered = filtered.filter(s => s.playerId === this.currentPlayerFilter);
    }
    
    if (this.currentTypeFilter !== 'all') {
        filtered = filtered.filter(s => s.type === this.currentTypeFilter);
    }
    
    return filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
};

// ── Navegación por chips: Mes → Semana → Jugadora(s) ──────────────────────

// Devuelve, de más reciente a más antiguo, solo los meses que tienen
// al menos una sesión guardada (nunca un mes vacío).
RPETracker.prototype._getSessionMonthsWithData = function() {
    const seen = new Map(); // key "YYYY-M" -> {year, month, count}
    this.sessions.forEach(s => {
        const d = new Date(s.date);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        if (!seen.has(key)) seen.set(key, { year: d.getFullYear(), month: d.getMonth() });
    });
    return [...seen.values()].sort((a, b) => (b.year - a.year) || (b.month - a.month));
};

// Devuelve las semanas (lunes a domingo) de un mes concreto que tienen
// al menos una sesión, ordenadas cronológicamente. Una semana puede
// empezar en el mes anterior o terminar en el siguiente; se muestra
// igualmente si algún día de esa semana cae dentro del mes filtrado.
RPETracker.prototype._getSessionWeeksInMonth = function(year, month) {
    const monthSessions = this.sessions.filter(s => {
        const d = new Date(s.date);
        return d.getFullYear() === year && d.getMonth() === month;
    });
    const seen = new Map(); // key = lunes en formato ISO -> {start, end}
    monthSessions.forEach(s => {
        const d = new Date(s.date);
        const dow = (d.getDay() + 6) % 7; // 0=lunes..6=domingo
        const monday = new Date(d);
        monday.setHours(0, 0, 0, 0);
        monday.setDate(d.getDate() - dow);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        sunday.setHours(23, 59, 59, 999);
        const key = toLocalISODate(monday);
        if (!seen.has(key)) seen.set(key, { start: monday, end: sunday });
    });
    return [...seen.values()].sort((a, b) => a.start - b.start);
};

RPETracker.prototype._sessionsSelectMonth = function(year, month) {
    if (this._sessionsMonthFilter && this._sessionsMonthFilter.year === year && this._sessionsMonthFilter.month === month) {
        // Ya estaba seleccionado: deseleccionar (vuelve a "últimos 7 días")
        this._sessionsMonthFilter = null;
    } else {
        this._sessionsMonthFilter = { year, month };
    }
    this._sessionsWeekFilter = null; // cambiar de mes limpia la semana elegida
    this.renderSessions();
};

RPETracker.prototype._sessionsSelectWeek = function(startISO) {
    const weeks = this._getSessionWeeksInMonth(this._sessionsMonthFilter.year, this._sessionsMonthFilter.month);
    const match = weeks.find(w => toLocalISODate(w.start) === startISO);
    if (!match) return;
    if (this._sessionsWeekFilter && toLocalISODate(this._sessionsWeekFilter.start) === startISO) {
        this._sessionsWeekFilter = null; // deseleccionar: vuelve a ver el mes completo
    } else {
        this._sessionsWeekFilter = match;
    }
    this.renderSessions();
};

RPETracker.prototype._sessionsToggleChipPlayer = function(playerId) {
    if (!this._sessionsPlayerFilter) this._sessionsPlayerFilter = new Set();
    if (this._sessionsPlayerFilter.has(playerId)) this._sessionsPlayerFilter.delete(playerId);
    else this._sessionsPlayerFilter.add(playerId);
    this.renderSessions();
};

RPETracker.prototype._sessionsSelectAllPlayers = function() {
    if (!this._sessionsPlayerFilter) this._sessionsPlayerFilter = new Set();
    this._sessionsPlayerFilter.clear();
    this.renderSessions();
};

// Atajo mostrado en el mensaje de "sin sesiones recientes": abre el chip
// del mes más reciente con datos, para ver el histórico completo.
RPETracker.prototype._sessionsJumpToLatestMonth = function() {
    const months = this._getSessionMonthsWithData();
    if (months.length === 0) return;
    this._sessionsSelectMonth(months[0].year, months[0].month);
};

const MONTH_NAMES_ES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

RPETracker.prototype._renderSessionsNavChips = function() {
    const wrap = document.getElementById('sessionsNavChips');
    if (!wrap) return;

    const months = this._getSessionMonthsWithData();
    const monthChips = months.map(({ year, month }) => {
        const active = this._sessionsMonthFilter && this._sessionsMonthFilter.year === year && this._sessionsMonthFilter.month === month;
        return `<button type="button" class="player-filter-chip ${active ? 'player-filter-chip--selected' : ''}"
                style="--chip-color:var(--primary)"
                onclick="window.rpeTracker._sessionsSelectMonth(${year},${month})">
                ${MONTH_NAMES_ES[month]} ${year}
                ${active ? '<span class="player-filter-chip-check">✓</span>' : ''}
            </button>`;
    }).join('');

    let weekChipsHTML = '';
    if (this._sessionsMonthFilter) {
        const weeks = this._getSessionWeeksInMonth(this._sessionsMonthFilter.year, this._sessionsMonthFilter.month);
        const weekChips = weeks.map(w => {
            const iso = toLocalISODate(w.start);
            const active = this._sessionsWeekFilter && toLocalISODate(this._sessionsWeekFilter.start) === iso;
            const label = formatDMRange(w.start, w.end);
            return `<button type="button" class="player-filter-chip ${active ? 'player-filter-chip--selected' : ''}"
                    style="--chip-color:var(--secondary,#1a6fff)"
                    onclick="window.rpeTracker._sessionsSelectWeek('${iso}')">
                    ${label}
                    ${active ? '<span class="player-filter-chip-check">✓</span>' : ''}
                </button>`;
        }).join('');
        weekChipsHTML = `<div class="player-filter-chips" id="sessionsWeekChips" style="margin:0.5rem 0 0;">${weekChips}</div>`;
    }

    // Todas las jugadoras (las de baja al final y con su marca): su historial sigue siendo consultable
    const selectedCount = this._sessionsPlayerFilter ? this._sessionsPlayerFilter.size : 0;
    const allSelected = selectedCount === 0;
    const playerChips = this.playersForHistory().map(p => {
        const color = PlayerTokens.get(p);
        const checked = this._sessionsPlayerFilter && this._sessionsPlayerFilter.has(p.id);
        return `<button type="button" class="player-filter-chip ${checked ? 'player-filter-chip--selected' : ''}"
                style="--chip-color:${color}"
                title="${esc(this.playerLabel(p))}"
                onclick="window.rpeTracker._sessionsToggleChipPlayer('${p.id}')">
                ${esc(this.playerChipLabel(p))}
                ${checked ? '<span class="player-filter-chip-check">✓</span>' : ''}
            </button>`;
    }).join('');

    wrap.innerHTML = `
        <div class="player-filter-chips" id="sessionsMonthChips" style="margin:0;">${monthChips}</div>
        ${weekChipsHTML}
        <div class="player-filter-chips" id="sessionsPlayerChips" style="margin:0.5rem 0 0;">
            <button type="button" class="player-filter-all-btn ${allSelected ? 'player-filter-all-btn--active' : ''}"
                onclick="window.rpeTracker._sessionsSelectAllPlayers()">
                ${allSelected ? '✓ Todas' : 'Todas'}
            </button>
            ${playerChips}
        </div>
    `;
};

RPETracker.prototype.renderSessions = function() {
    const listContainer = document.getElementById('sessionList');
    const emptyState = document.getElementById('emptyState');

    this._renderSessionsNavChips();
    
    // Use advanced filtering if available
    const filteredSessions = typeof this.getFilteredAndSortedSessions === 'function' 
        ? this.getFilteredAndSortedSessions()
        : this.getBasicFilteredSessions();
    
    if (filteredSessions.length === 0) {
        listContainer.innerHTML = '';
        emptyState.classList.add('active');
        // Mensaje distinto si está vacío solo por el límite de "últimos 7
        // días" (sin ningún otro filtro activo) y sí hay historial más atrás.
        const noFiltersActive = !this._sessionsMonthFilter && !this._sessionsWeekFilter
            && !document.getElementById('dateFrom')?.value && !document.getElementById('dateTo')?.value
            && (!this._sessionsPlayerFilter || this._sessionsPlayerFilter.size === 0)
            && this.currentPlayerFilter === 'all' && this.currentTypeFilter === 'all'
            && !document.getElementById('searchSessions')?.value;
        const hasOlderHistory = noFiltersActive && this.sessions.length > 0;
        const emptyIcon = emptyState.querySelector('.empty-icon');
        const emptyTitle = emptyState.querySelector('h3');
        const emptyText = emptyState.querySelector('p');
        if (hasOlderHistory) {
            if (emptyIcon) emptyIcon.textContent = '🏀';
            if (emptyTitle) emptyTitle.textContent = 'Sin sesiones en los últimos 7 días';
            if (emptyText) emptyText.innerHTML = 'Hay historial más antiguo — <a href="#" onclick="window.rpeTracker._sessionsJumpToLatestMonth();return false;">míralo por mes</a>.';
        } else {
            if (emptyIcon) emptyIcon.textContent = '🏀';
            if (emptyTitle) emptyTitle.textContent = 'No hay sesiones registradas';
            if (emptyText) emptyText.textContent = 'Pulsa el botón "+" para registrar tu primer entrenamiento';
        }
        return;
    }
    
    emptyState.classList.remove('active');
    
    const sorted = filteredSessions;
    
    listContainer.innerHTML = sorted.map(session => {
        const player = this.players.find(p => p.id === session.playerId);
        const playerName = player ? player.name : 'Desconocida';

        // Batch 2: time badge — solo HOY/AYER aportan urgencia real;
        // a partir de 2 días la fecha corta ya es suficiente y no se duplica info.
        const sessionDate = new Date(session.date);
        const today = new Date(); today.setHours(0,0,0,0);
        const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
        sessionDate.setHours(0,0,0,0);
        let timeBadge = '';
        if (sessionDate.getTime() === today.getTime()) {
            timeBadge = '<span class="session-time-badge badge-today">HOY</span>';
        } else if (sessionDate.getTime() === yesterday.getTime()) {
            timeBadge = '<span class="session-time-badge badge-yesterday">AYER</span>';
        }

        // Fecha corta: L/M/X/J/V/S/D-DD/MM/AA (usa session.timeOfDay, el dato
        // real guardado, en vez de adivinar el turno por la hora del reloj).
        const _wd = ['D','L','M','X','J','V','S'][sessionDate.getDay()];
        const _dd = String(sessionDate.getDate()).padStart(2,'0');
        const _mm = String(sessionDate.getMonth()+1).padStart(2,'0');
        const _yy = String(sessionDate.getFullYear()).slice(-2);
        const shortDate = `${_wd}-${_dd}/${_mm}/${_yy}`;

        // El icono de la izquierda ya identifica Entrenamiento y Partido, asi que su
        // texto sobra. Tiro / Gym / Recuperacion conservan el texto: sus iconos son
        // menos evidentes. getSessionTypeName() devuelve 'Entrenamiento' por defecto
        // (mismo criterio que el icono, que por defecto es el de entrenamiento).
        const _typeName = this.getSessionTypeName(session.type);
        const typeLabel = (_typeName === 'Entrenamiento' || _typeName === 'Partido') ? '' : ` - ${esc(_typeName)}`;
        const timeIcon = session.timeOfDay === 'morning' ? '☀️' : '🌙';

        return `
            <div class="session-card" onclick="window.rpeTracker?.showSessionDetail('${session.id}')">
                <div class="session-icon ${session.type}" title="${esc(_typeName)}" aria-label="${esc(_typeName)}">
                    ${{training:'🏀',match:'🏟️',shooting:'🎯',gym:'🏋️',recovery:'💪'}[session.type] || '🏀'}
                </div>
                <div class="session-info">
                    <div class="session-type">
                        ${player ? PlayerTokens.avatar(player, 18, '0.55rem', 'session-player-token') : ''}
                        ${esc(playerName)}${typeLabel}
                        ${timeBadge}
                        <span class="session-date">- ${shortDate} - ${timeIcon}</span>
                    </div>
                </div>
                <div class="session-rpe">
                    <span class="session-rpe-number" style="color: ${this.getRPEColor(session.rpe)}">${session.rpe}</span>
                    <span class="session-rpe-label">RPE</span>
                </div>
            </div>
        `;
    }).join('');

    // Batch 3: keep nav badge in sync
    if (typeof this._updateNavAlertBadge === 'function') this._updateNavAlertBadge();
};

RPETracker.prototype.showSessionDetail = function(id) {
    const session = this.sessions.find(s => s.id === id);
    if (!session) return;
    
    this.currentSessionId = id;
    const player = this.players.find(p => p.id === session.playerId);
    const playerName = player ? player.name : 'Desconocida';
    
    const timeOfDay = session.timeOfDay === 'morning' ? '☀️ Mañana' : '🌙 Tarde';

    // Batch 3: calculate A:C ratio context
    const ratio = player ? this.calculateAcuteChronicRatio(player.id) : null;
    const ratioVal  = ratio ? ratio.ratio : 'N/A';
    const ratioColor = ratio ? this.getRatioColor(ratioVal) : '#999';
    const ratioIcon = (() => {
        const r = parseFloat(ratioVal);
        if (isNaN(r)) return '—';
        const _t2 = this.getPlayerThresholds(null);
        if (r > _t2.high) return '🔴';
        if (r > _t2.opt)  return '🟠';
        if (r < _t2.low)  return '🔵';
        return '🟢';
    })();

    // Batch 3: session position in player history
    const playerSessions = this.sessions
        .filter(s => s.playerId === session.playerId)
        .sort((a, b) => new Date(a.date) - new Date(b.date));
    const sessionIdx = playerSessions.findIndex(s => s.id === session.id) + 1;
    const totalSessions = playerSessions.length;

    // Fase 3A: grupo de sesiones "hermanas" (misma sesión de equipo: fecha+turno+tipo),
    // para poder navegar Anterior/Siguiente editando minutos jugadora a jugadora.
    // Mismo criterio de agrupación que countUniqueSessions/getUniqueSessions.
    const groupKey = `${session.date.slice(0,10)}_${session.timeOfDay || 'unknown'}_${session.type || 'training'}`;
    const siblingSessions = this.sessions
        .filter(s => `${s.date.slice(0,10)}_${s.timeOfDay || 'unknown'}_${s.type || 'training'}` === groupKey)
        .map(s => {
            const p = this.players.find(pl => pl.id === s.playerId);
            return { id: s.id, name: p ? p.name : 'Desconocida' };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    this._sessionGroup = siblingSessions.map(s => s.id);
    const groupIdx = this._sessionGroup.indexOf(id);
    
    const content = document.getElementById('detailContent');
    content.innerHTML = `
        ${player ? `
        <div class="sd-player-header">
            ${PlayerTokens.avatar(player, 44, '1.1rem')}
            <div class="sd-player-info">
                <div class="sd-player-name">${esc(playerName)}${player.number ? ` <span class="sd-player-number">#${esc(player.number)}</span>` : ''}</div>
                <div class="sd-player-meta">Sesión ${sessionIdx} de ${totalSessions}</div>
            </div>
            <div class="sd-ratio-badge" style="color:${ratioColor};border-color:${ratioColor}20;background:${ratioColor}12">
                <span class="sd-ratio-icon">${ratioIcon}</span>
                <span class="sd-ratio-val">${ratioVal}</span>
                <span class="sd-ratio-lbl">Ratio A:C</span>
            </div>
        </div>` : ''}
        <div class="detail-row">
            <span class="detail-label">Tipo</span>
            <span>${{training:'🏀 Entrenamiento',match:'🏟️ Partido',shooting:'🎯 Tiro',gym:'🏋️ Gym',recovery:'💪 Recuperación'}[session.type] || '🏀 Entrenamiento'}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Fecha</span>
            <span>${this.formatDate(session.date)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Momento</span>
            <span>${timeOfDay}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Duración</span>
            <span class="sd-duration-edit">
                <input type="number" id="detailDurationInput" class="sd-duration-input"
                    min="1" max="300" value="${session.duration || 60}"
                    onblur="window.rpeTracker?._saveDetailDuration()">
                <span class="sd-duration-unit">min</span>
            </span>
        </div>
        <div class="detail-rpe-display">
            <span class="detail-rpe-number" style="color: ${this.getRPEColor(session.rpe)}">${session.rpe}</span>
            <div>${this.getRPELabel(session.rpe)}</div>
        </div>
        <div class="detail-row sd-load-row">
            <span class="detail-label">Carga Total (sRPE)</span>
            <span id="detailLoadValue" style="font-size: 1.5rem; font-weight: 700; color: var(--primary);">${session.load || (session.rpe * (session.duration || 60))}</span>
        </div>
        ${session.notes ? `
            <div class="detail-row">
                <span class="detail-label">Incidencias</span>
            </div>
            <div class="detail-notes">${esc(session.notes)}</div>
        ` : '<div class="detail-notes" style="font-style: italic; color: var(--text-faint);">Sin incidencias registradas</div>'}
        ${playerSessions.length >= 2 ? `
        <div class="detail-rpe-hist-section">
            <div class="detail-rpe-hist-title">📊 Distribución RPE — historial de ${esc(playerName)}</div>
            <div class="detail-rpe-hist-box"><canvas id="rpeHistogramCanvas"></canvas></div>
        </div>` : ''}
        ${typeof this.renderGpsSummaryBlock === 'function' ? this.renderGpsSummaryBlock(session) : ''}
    `;

    // Fase 3A: navegación Anterior/Siguiente entre jugadoras de la misma sesión de equipo
    const navEl = document.getElementById('detailGroupNav');
    if (navEl) {
        if (siblingSessions.length > 1) {
            navEl.style.display = '';
            navEl.innerHTML = `
                <button type="button" class="btn-ui btn-ui--icon btn-ui--sm sd-nav-btn" id="detailPrevBtn"
                    ${groupIdx <= 0 ? 'disabled' : ''}
                    title="Jugadora anterior" aria-label="Jugadora anterior"
                    onclick="window.rpeTracker?._gotoDetailSibling(-1)">${Icon.html('chevron-left')}</button>
                <span class="sd-nav-count">${groupIdx + 1} de ${siblingSessions.length}</span>
                <button type="button" class="btn-ui btn-ui--icon btn-ui--sm sd-nav-btn" id="detailNextBtn"
                    ${groupIdx >= siblingSessions.length - 1 ? 'disabled' : ''}
                    title="Jugadora siguiente" aria-label="Jugadora siguiente"
                    onclick="window.rpeTracker?._gotoDetailSibling(1)">${Icon.html('chevron-right')}</button>
            `;
        } else {
            navEl.style.display = 'none';
            navEl.innerHTML = '';
        }
    }
    
    const _dModal = document.getElementById('detailModal');
    _dModal.classList.add('active');
    this._ftRelease3 = trapFocus(_dModal);

    // Render RPE histogram after modal is in DOM
    if (playerSessions.length >= 2) {
        requestAnimationFrame(() => this._renderRPEHistogram(playerSessions, session.rpe));
    }
};

// Fase 3A: guarda solo la duración editada desde el detalle de sesión (sin abrir
// el modal completo de edición). Recalcula load y refresca listas/dashboard.
RPETracker.prototype._saveDetailDuration = function() {
    if (!this.currentSessionId) return;
    const input = document.getElementById('detailDurationInput');
    if (!input) return;
    const session = this.sessions.find(s => s.id === this.currentSessionId);
    if (!session) return;

    const newDuration = parseInt(input.value);
    if (isNaN(newDuration) || newDuration < 1 || newDuration > 300) {
        // Valor inválido: revertir al valor guardado, sin tocar datos
        input.value = session.duration || 60;
        return;
    }
    if (newDuration === session.duration) return; // sin cambios reales

    session.duration = newDuration;
    session.load = session.rpe * newDuration;

    this.saveSessions();

    // Refrescar el número de carga en el propio modal sin re-renderizar todo
    // (evita perder el foco/valor del input mientras el usuario navega)
    const loadEl = document.getElementById('detailLoadValue');
    if (loadEl) loadEl.textContent = session.load;

    this.renderSessions();
    if (this.currentView === 'dashboard') this.renderDashboard();
    this.showToast('✅ Minutos actualizados', 'success');
};

// Fase 3A: navega a la sesión anterior/siguiente dentro del mismo grupo
// (misma sesión de equipo: fecha+turno+tipo), guardando antes cualquier cambio pendiente.
RPETracker.prototype._gotoDetailSibling = function(direction) {
    if (!this._sessionGroup || !this.currentSessionId) return;
    // Asegurar que un cambio de minutos sin "blur" (p.ej. Enter) no se pierde al navegar
    this._saveDetailDuration();

    const idx = this._sessionGroup.indexOf(this.currentSessionId);
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= this._sessionGroup.length) return;

    this.showSessionDetail(this._sessionGroup[nextIdx]);
};

RPETracker.prototype._renderRPEHistogram = function(playerSessions, currentRpe) {
    const canvas = document.getElementById('rpeHistogramCanvas');
    if (!canvas) return;
    if (canvas._chartInstance) { canvas._chartInstance.destroy(); canvas._chartInstance = null; }

    // Build counts for RPE 1-10
    const counts = Array(10).fill(0);
    playerSessions.forEach(s => { if (s.rpe >= 1 && s.rpe <= 10) counts[s.rpe - 1]++; });
    const labels = ['1','2','3','4','5','6','7','8','9','10'];

    const rpeColors = [
        '#43a047','#66bb6a','#9ccc65','#d4e157',
        '#ffee58','#ffa726','#ef6c00','#e53935','#b71c1c','#7b1fa2'
    ];

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textColor = isDark ? '#aaa' : '#666';
    const gridColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';

    const barColors = rpeColors.map((c, i) => {
        const isActive = (i + 1) === currentRpe;
        return isActive ? c : (isDark ? c + '55' : c + '77');
    });

    canvas._chartInstance = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: 'Sesiones',
                data: counts,
                backgroundColor: barColors,
                borderColor: rpeColors,
                borderWidth: (ctx) => (ctx.dataIndex + 1 === currentRpe ? 2 : 0),
                borderRadius: 4,
                borderSkipped: false,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 500, easing: 'easeOutQuart' },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        title: (items) => `RPE ${items[0].label}`,
                        label: (ctx) => `${ctx.raw} sesión${ctx.raw !== 1 ? 'es' : ''}`
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: textColor, font: { size: 10 } },
                    grid: { display: false },
                    title: { display: true, text: 'RPE', color: textColor, font: { size: 10 } }
                },
                y: {
                    ticks: { color: textColor, font: { size: 10 }, precision: 0 },
                    grid: { color: gridColor },
                    beginAtZero: true,
                    title: { display: true, text: 'Sesiones', color: textColor, font: { size: 10 } }
                }
            }
        }
    });
};

RPETracker.prototype.deleteCurrentSession = function() {
    if (!this.currentSessionId) return;
    AppConfirm.show({
        title: '¿Eliminar esta sesión?',
        message: 'Esta acción no se puede deshacer.',
        confirmText: 'Eliminar',
        cancelText: 'Cancelar',
        danger: true
    }).then(ok => {
        if (!ok) return;
        this.sessions = this.sessions.filter(s => s.id !== this.currentSessionId);
        this.saveSessions();
        this.renderSessions();
        this.closeModal('detailModal');
        this.showToast('🗑️ Sesión eliminada', 'info');
    });
};

RPETracker.prototype.countUniqueSessions = function(sessions) {
    const keys = new Set(sessions.map(s => {
        const dateKey = s.date.slice(0, 10);
        return `${dateKey}_${s.timeOfDay || 'unknown'}_${s.type || 'training'}`;
    }));
    return keys.size;
};

RPETracker.prototype.getUniqueSessions = function(sessions) {
    const seen = new Set();
    return sessions.filter(s => {
        const key = `${s.date.slice(0,10)}_${s.timeOfDay||'unknown'}_${s.type||'training'}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
};

RPETracker.prototype.getSessionTypeName = function(type) {
    const names = {training:'Entrenamiento', match:'Partido', shooting:'Tiro', gym:'Gym', recovery:'Recuperación'};
    return names[type] || 'Entrenamiento';
};

RPETracker.prototype.editSession = function(sessionId) {
    const session = this.sessions.find(s => s.id === sessionId);
    if (!session) return;
    
    // Populate edit form
    document.getElementById('editSessionId').value = session.id;
    document.getElementById('editSessionPlayer').value = session.playerId;
    
    const dateStr = toLocalISODate(session.date);
    document.getElementById('editSessionDate').value = dateStr;
    
    // Set time of day
    if (session.timeOfDay === 'morning') {
        document.getElementById('editTimeMorning').checked = true;
    } else {
        document.getElementById('editTimeAfternoon').checked = true;
    }
    
    // Set duration
    document.getElementById('editSessionDuration').value = session.duration || 60;
    
    // Set type
    if (session.type === 'training') {
        document.getElementById('editTypeTraining').checked = true;
    } else {
        document.getElementById('editTypeMatch').checked = true;
    }
    
    // Set RPE
    document.getElementById('editRpeSlider').value = session.rpe;
    this.updateEditRPEDisplay(session.rpe);
    
    // Set notes
    document.getElementById('editSessionNotes').value = session.notes || '';
    
    // Populate player select
    const playerSelect = document.getElementById('editSessionPlayer');
    // Una sesión antigua de una jugadora ya de baja debe poder editarse: se mantiene su jugadora en la lista
    const _sessionDay = String(session.date || '').slice(0, 10);
    playerSelect.innerHTML = this.players.filter(p => p.id === session.playerId || this.isPlayerActiveOn(p, _sessionDay)).map(p => 
        `<option value="${p.id}" ${p.id === session.playerId ? 'selected' : ''}>${esc(this.playerDisplayName(p))}${p.number ? ` #${esc(p.number)}` : ''}</option>`
    ).join('');
    
    // Open modal
    const _esModal = document.getElementById('editSessionModal');
    _esModal.classList.add('active');
    if (this._ftRelease4) { this._ftRelease4(); }
    this._ftRelease4 = trapFocus(_esModal);
    this.closeModal('detailModal');
};

RPETracker.prototype.handleEditSessionSubmit = function(e) {
    e.preventDefault();
    
    const sessionId = document.getElementById('editSessionId').value;
    const session = this.sessions.find(s => s.id === sessionId);
    
    if (!session) {
        AppAlert.show('❌ Sesión no encontrada');
        return;
    }
    
    const dateValue = document.getElementById('editSessionDate').value;
    const timeOfDay = document.querySelector('input[name="editSessionTime"]:checked').value;
    const timeString = timeOfDay === 'morning' ? 'T10:00:00' : 'T18:00:00';
    const fullDateTime = dateValue + timeString;
    
    const rpe = parseInt(document.getElementById('editRpeSlider').value);
    const duration = parseInt(document.getElementById('editSessionDuration').value);
    const load = rpe * duration;
    
    // Update session
    session.date = fullDateTime;
    session.timeOfDay = timeOfDay;
    session.type = document.querySelector('input[name="editSessionType"]:checked').value;
    session.rpe = rpe;
    session.duration = duration;
    session.load = load;
    session.notes = document.getElementById('editSessionNotes').value;
    
    this.saveSessions();
    this.renderSessions();
    this.closeModal('editSessionModal');
    this.showToast('✅ Sesión actualizada correctamente');

    // Si esta sesión tenía un aviso de RPE distinto al enviado por la jugadora,
    // al editarla ya no hace falta seguir mostrándolo.
    if (this._rpeDiscrepancies && this._rpeDiscrepancies.length) {
        this._rpeDiscrepancies = this._rpeDiscrepancies.filter(d => d.sessionId !== sessionId);
    }
    if (typeof this._refreshAlertBadges === 'function') this._refreshAlertBadges();
    if (this.currentView === 'dashboard' && typeof this.renderDashboard === 'function') this.renderDashboard();
};

RPETracker.prototype.updateEditRPEDisplay = function(value) {
    const rpeValue = parseInt(value);
    const color = this.getRPEColor(rpeValue);
    const label = this.getRPELabel(rpeValue);
    
    document.getElementById('editRpeValue').textContent = rpeValue;
    document.getElementById('editRpeValue').style.color = color;
    document.getElementById('editRpeLabel').textContent = label;
    
    const slider = document.getElementById('editRpeSlider');
    slider.style.background = `linear-gradient(to right, ${color} 0%, ${color} ${rpeValue * 10}%, #ddd ${rpeValue * 10}%, #ddd 100%)`;
    
    // Update scale
    const rpeBar = document.getElementById('editRpeBar');
    let html = '';
    for (let i = 1; i <= 10; i++) {
        const barColor = i <= rpeValue ? this.getRPEColor(i) : '#e0e0e0';
        html += `<div style="flex: 1; height: 30px; background: ${barColor}; border-radius: 4px; display: flex; align-items: center; justify-content: center; font-size: 0.7rem; color: ${i <= rpeValue ? 'white' : '#999'};">${i}</div>`;
    }
    rpeBar.innerHTML = html;
};

RPETracker.prototype.setupSearchAndFilters = function() {
    const searchInput = document.getElementById('searchSessions');
    const sortSelect = document.getElementById('sortSessions');
    const dateFromInput = document.getElementById('dateFrom');
    const dateToInput = document.getElementById('dateTo');
    const rpeMinInput = document.getElementById('rpeMin');
    const rpeMaxInput = document.getElementById('rpeMax');
    
    if (searchInput) {
        searchInput.addEventListener('input', () => this.renderSessions());
    }
    
    if (sortSelect) {
        sortSelect.addEventListener('change', () => this.renderSessions());
    }
    
    if (dateFromInput) dateFromInput.addEventListener('change', () => this.renderSessions());
    if (dateToInput) dateToInput.addEventListener('change', () => this.renderSessions());
    if (rpeMinInput) rpeMinInput.addEventListener('change', () => this.renderSessions());
    if (rpeMaxInput) rpeMaxInput.addEventListener('change', () => this.renderSessions());
};

RPETracker.prototype.getFilteredAndSortedSessions = function() {
    let filtered = [...this.sessions];
    
    // Player filter (select clásico, oculto — se mantiene por compatibilidad)
    if (this.currentPlayerFilter !== 'all') {
        filtered = filtered.filter(s => s.playerId === this.currentPlayerFilter);
    }

    // Player filter (chips nuevos, multi-selección). Si hay chips
    // seleccionados, se combinan con el filtro anterior (ambos deben
    // cumplirse, pero en la práctica solo se usa uno de los dos a la vez).
    if (this._sessionsPlayerFilter && this._sessionsPlayerFilter.size > 0) {
        filtered = filtered.filter(s => this._sessionsPlayerFilter.has(s.playerId));
    }
    
    // Type filter
    if (this.currentTypeFilter !== 'all') {
        filtered = filtered.filter(s => s.type === this.currentTypeFilter);
    }
    
    // Search text
    const searchText = document.getElementById('searchSessions')?.value.toLowerCase();
    if (searchText) {
        filtered = filtered.filter(s => {
            const player = this.players.find(p => p.id === s.playerId);
            const playerName = player ? player.name.toLowerCase() : '';
            const notes = (s.notes || '').toLowerCase();
            return playerName.includes(searchText) || notes.includes(searchText);
        });
    }
    
    // Date range (filtro manual "Desde/Hasta" del panel avanzado)
    const dateFrom = document.getElementById('dateFrom')?.value;
    const dateTo = document.getElementById('dateTo')?.value;
    
    if (dateFrom) {
        const fromDate = new Date(dateFrom);
        filtered = filtered.filter(s => new Date(s.date) >= fromDate);
    }
    
    if (dateTo) {
        const toDate = new Date(dateTo);
        toDate.setHours(23, 59, 59);
        filtered = filtered.filter(s => new Date(s.date) <= toDate);
    }

    // Chips de mes/semana. Si hay una semana seleccionada, filtra a esos
    // 7 días exactos; si solo hay un mes (sin semana), filtra a ese mes
    // completo. Se ignoran si el usuario ya está usando Desde/Hasta manual.
    if (!dateFrom && !dateTo && this._sessionsWeekFilter) {
        const { start, end } = this._sessionsWeekFilter;
        filtered = filtered.filter(s => { const d = new Date(s.date); return d >= start && d <= end; });
    } else if (!dateFrom && !dateTo && this._sessionsMonthFilter) {
        const { year, month } = this._sessionsMonthFilter;
        filtered = filtered.filter(s => { const d = new Date(s.date); return d.getFullYear() === year && d.getMonth() === month; });
    } else if (!dateFrom && !dateTo && !this._sessionsMonthFilter && !this._sessionsWeekFilter) {
        // Sin ningún filtro de fecha activo: por defecto solo los últimos
        // 7 días, para no cargar cientos de tarjetas de golpe. El usuario
        // navega al historial completo eligiendo un mes.
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        sevenDaysAgo.setHours(0, 0, 0, 0);
        filtered = filtered.filter(s => new Date(s.date) >= sevenDaysAgo);
    }
    
    // RPE range
    const rpeMin = document.getElementById('rpeMin')?.value;
    const rpeMax = document.getElementById('rpeMax')?.value;
    
    if (rpeMin) {
        filtered = filtered.filter(s => s.rpe >= parseInt(rpeMin));
    }
    
    if (rpeMax) {
        filtered = filtered.filter(s => s.rpe <= parseInt(rpeMax));
    }
    
    // Sort
    const sortBy = document.getElementById('sortSessions')?.value || 'date-desc';
    
    switch(sortBy) {
        case 'date-asc':
            filtered.sort((a, b) => new Date(a.date) - new Date(b.date));
            break;
        case 'date-desc':
            filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
            break;
        case 'rpe-asc':
            filtered.sort((a, b) => a.rpe - b.rpe);
            break;
        case 'rpe-desc':
            filtered.sort((a, b) => b.rpe - a.rpe);
            break;
        case 'player':
            filtered.sort((a, b) => {
                const playerA = this.players.find(p => p.id === a.playerId);
                const playerB = this.players.find(p => p.id === b.playerId);
                const nameA = playerA ? playerA.name : '';
                const nameB = playerB ? playerB.name : '';
                return nameA.localeCompare(nameB);
            });
            break;
    }
    
    return filtered;
};


// ========== RPE ENVIADO POR JUGADORAS: BANDEJA DE PENDIENTES ==========
//
// La vista de jugadora guarda su RPE en /playerRpeReports/{uid}/{fecha}/{turno}
// con { uid, date, sessionType, rpe, ts, playerId? }. sessionType es
// 'morning' | 'afternoon' | 'match'.
//
// IMPORTANTE: estos RPE NO se convierten en sesiones por sí solos (antes se
// creaban sesiones "wpr_" con 60 min inventados y reaparecían al borrarlas).
// Ahora aparecen en una tarjeta de Inicio ("RPE de jugadoras pendientes") y
// el staff decide, jugadora a jugadora:
//   - Añadir: escribe sus minutos y se crea una sesión normal con ese RPE.
//   - Descartar: el RPE se marca como revisado y deja de aparecer.
// Un RPE deja de estar pendiente cuando (a) ya existe una sesión de esa
// jugadora/fecha/turno/tipo, o (b) está marcado como revisado (reviewed:true,
// que se guarda en el propio registro de Firebase; el staff ya tiene permiso
// de escritura ahí). Si el RPE del staff difiere del de la jugadora se avisa
// en Inicio, como antes; nunca se sobrescribe una sesión existente.

RPETracker.prototype._registerPlayerRpeListener = function() {
    if (this._playerRpeListenerSet) return;
    if (!window.firebaseDB) return;
    this._playerRpeListenerSet = true;
    this._rpeDiscrepancies = this._rpeDiscrepancies || [];

    window.firebaseDB.ref('playerRpeReports').on('value', snapshot => {
        const val = snapshot.val() || {};
        const allEntries = [];
        Object.keys(val).forEach(uid => {
            const dateMap = val[uid];
            if (!dateMap || typeof dateMap !== 'object') return;
            Object.keys(dateMap).forEach(dateKey => {
                const typeMap = dateMap[dateKey];
                if (!typeMap || typeof typeMap !== 'object') return;
                Object.keys(typeMap).forEach(typeKey => {
                    // Se valida todo (uid, fecha, turno, RPE) antes de usarlo: la _path que
                    // sale de aquí acaba dentro de un onclick, así que no puede traer texto libre.
                    const clean = SafeData.rpeEntry(typeMap[typeKey], uid, dateKey, typeKey);
                    if (clean) allEntries.push(clean);
                });
            });
        });
        this._applyPlayerRpeEntries(allEntries);
        if (window._devMode) console.log('🔄 RPE de jugadoras actualizado desde Firebase', allEntries.length, 'entries');
    });
};

// Traduce sessionType ('morning'|'afternoon'|'match') al type/timeOfDay
// que usa el resto de la app para las sesiones del staff.
RPETracker.prototype._sessionTypeToTypeTimeOfDay = function(sessionType, matchTime) {
    // Los envíos de partido anteriores no traen hora: se asume mañana
    if (sessionType === 'match') return { type: 'match', timeOfDay: matchTime || 'morning' };
    if (sessionType === 'afternoon') return { type: 'training', timeOfDay: 'afternoon' };
    return { type: 'training', timeOfDay: 'morning' }; // 'morning' o valor inesperado
};

// Guarda los RPE recibidos y calcula los avisos de RPE distinto.
// NO crea sesiones.
RPETracker.prototype._applyPlayerRpeEntries = function(entries) {
    this._playerRpeRaw = entries || [];
    this._rpeDiscrepancies = this._analyzePlayerRpe().discrepancies;
    // El RPE distinto es una alerta más: se refrescan la insignia y el icono aunque no estemos en Inicio
    if (typeof this._refreshAlertBadges === 'function') this._refreshAlertBadges();
    // Llega de Firebase (puede venir en ráfaga): repintado agrupado; sin el planificador (módulo suelto), al instante
    if (typeof this._scheduleRender === 'function') this._scheduleRender('dashboard');
    else if (this.currentView === 'dashboard' && typeof this.renderDashboard === 'function') this.renderDashboard();
};

// Clasifica los RPE de jugadoras con el estado ACTUAL de sesiones y jugadoras
// (se calcula al pintar, así no depende de qué llegue antes de Firebase).
//   pending       → con jugadora vinculada, sin sesión y sin revisar
//   unlinked      → cuenta sin vincular a ninguna jugadora
//   discrepancies → ya hay sesión del staff con otro RPE
RPETracker.prototype._analyzePlayerRpe = function() {
    const pending = [], unlinked = [], discrepancies = [];
    // Las sesiones solo se cargan desde el inicio de temporada; RPE anteriores
    // parecerían "sin sesión" aunque la tengan, así que se ignoran.
    const windowStart = typeof getCurrentSeasonWindowStart === 'function' ? getCurrentSeasonWindowStart() : '';

    (this._playerRpeRaw || []).forEach(entry => {
        if (!entry || !entry.date || entry.rpe == null) return;
        if (windowStart && entry.date < windowStart) return;

        let playerId = entry.playerId || null;
        if (!playerId && entry.uid) {
            const linked = (this.players || []).find(p => p.authUid === entry.uid);
            if (linked) playerId = linked.id;
        }

        const sessionType = entry.sessionType || 'morning';
        const { type, timeOfDay } = this._sessionTypeToTypeTimeOfDay(sessionType, entry.timeOfDay);
        const item = {
            key: entry._path || `${entry.uid}/${entry.date}/${sessionType}`,
            path: entry._path || null,
            uid: entry.uid, date: entry.date, sessionType, type, timeOfDay, rpe: entry.rpe,
        };

        if (playerId) {
            const existing = (this.sessions || []).find(s =>
                s.playerId === playerId &&
                (s.date || '').slice(0, 10) === entry.date &&
                // Un partido sin hora indicada vale para el partido de ese día, sea cuando sea
                (s.timeOfDay === timeOfDay || (type === 'match' && !entry.timeOfDay)) &&
                s.type === type
            );
            if (existing) {
                if (existing.rpe !== entry.rpe) {
                    const player = (this.players || []).find(p => p.id === playerId);
                    discrepancies.push({
                        sessionId: existing.id,
                        playerName: player ? player.name : 'Jugadora',
                        date: entry.date,
                        staffRpe: existing.rpe,
                        playerRpe: entry.rpe,
                    });
                }
                return; // ya registrado por el staff: nunca se sobrescribe
            }
        }

        if (entry.reviewed === true) return;
        if (!playerId) { unlinked.push(item); return; }
        const player = (this.players || []).find(p => p.id === playerId);
        pending.push(Object.assign(item, { playerId, playerName: player ? player.name : 'Jugadora' }));
    });

    // Más reciente primero; dentro de cada día/turno, por nombre.
    const byDateDesc = (a, b) => b.date.localeCompare(a.date) || a.sessionType.localeCompare(b.sessionType);
    pending.sort((a, b) => byDateDesc(a, b) || a.playerName.localeCompare(b.playerName));
    unlinked.sort(byDateDesc);
    return { pending, unlinked, discrepancies };
};

RPETracker.prototype._priTurnLabel = function(sessionType, timeOfDay) {
    if (sessionType === 'match') return '🏀 Partido' + (timeOfDay === 'afternoon' ? ' · Tarde' : ' · Mañana');
    return sessionType === 'afternoon' ? 'Tarde' : 'Mañana';
};

RPETracker.prototype._priDateLabel = function(isoDate) {
    return formatWeekdayDM(isoDate);
};

RPETracker.prototype._priInputId = function(key) {
    return 'priMin_' + String(key).replace(/[^a-zA-Z0-9]/g, '_');
};

// Recuerda los minutos escritos para que no se pierdan si Inicio se repinta
// (p. ej. porque llega otro dato de Firebase mientras escribes).
RPETracker.prototype._priSetMinutes = function(key, value) {
    this._priMinutes = this._priMinutes || {};
    this._priMinutes[key] = value;
};

RPETracker.prototype._renderPlayerRpeInbox = function() {
    const { pending, unlinked } = this._analyzePlayerRpe();
    if (!pending.length && !unlinked.length) return '';
    const mins = this._priMinutes || {};

    // Agrupar por día + turno: en un partido las quedan todas juntas.
    const groups = [];
    pending.forEach(item => {
        const gKey = item.date + '|' + item.sessionType + '|' + item.timeOfDay;
        let g = groups.find(x => x.gKey === gKey);
        if (!g) { g = { gKey, date: item.date, sessionType: item.sessionType, timeOfDay: item.timeOfDay, items: [] }; groups.push(g); }
        g.items.push(item);
    });

    const groupsHtml = groups.map(g => `
        <div class="pri-group">
            <div class="pri-group-title">${esc(this._priDateLabel(g.date))} · ${this._priTurnLabel(g.sessionType, g.timeOfDay)}
                <span class="pri-group-count">${g.items.length}</span></div>
            ${g.items.map(it => {
                const k = esc(it.key);
                return `<div class="pri-row">
                    <div class="pri-info">
                        <span class="pri-name">${esc(it.playerName)}</span>
                        <span class="pri-rpe" style="background:${this.getRPEColor(it.rpe)}">RPE ${it.rpe}</span>
                    </div>
                    <div class="pri-actions">
                        <input type="number" inputmode="numeric" min="1" max="300" placeholder="min"
                            class="pri-min" id="${this._priInputId(it.key)}" aria-label="Minutos de ${esc(it.playerName)}"
                            value="${esc(mins[it.key] || '')}"
                            oninput="window.rpeTracker?._priSetMinutes('${k}', this.value)"
                            onkeydown="if(event.key==='Enter'){window.rpeTracker?.addPendingPlayerRpe('${k}')}">
                        <button type="button" class="pri-add" onclick="window.rpeTracker?.addPendingPlayerRpe('${k}')">Añadir</button>
                        <button type="button" class="pri-dismiss" title="Descartar" aria-label="Descartar RPE de ${esc(it.playerName)}"
                            onclick="window.rpeTracker?.dismissPendingPlayerRpe('${k}')">${Icon.html('x')}</button>
                    </div>
                </div>`;
            }).join('')}
        </div>`).join('');

    const unlinkedHtml = unlinked.length ? `
        <div class="pri-group">
            <div class="pri-group-title">Cuentas sin vincular a una jugadora
                <span class="pri-group-count">${unlinked.length}</span></div>
            ${unlinked.map(it => `<div class="pri-row">
                <div class="pri-info">
                    <span class="pri-name pri-name--muted">⚠️ …${esc(String(it.uid || '').slice(-6))}</span>
                    <span class="pri-meta">${esc(this._priDateLabel(it.date))} · ${this._priTurnLabel(it.sessionType, it.timeOfDay)}</span>
                    <span class="pri-rpe" style="background:${this.getRPEColor(it.rpe)}">RPE ${it.rpe}</span>
                </div>
                <div class="pri-actions">
                    <button type="button" class="pri-dismiss" title="Descartar" aria-label="Descartar"
                        onclick="window.rpeTracker?.dismissPendingPlayerRpe('${esc(it.key)}')">${Icon.html('x')}</button>
                </div>
            </div>`).join('')}
            <p class="pri-hint">Vincula esa cuenta a su jugadora en la sección Jugadoras para que aparezca con su nombre.</p>
        </div>` : '';

    return `<div class="pri-card">
        <h3 class="pri-title">📥 RPE de jugadoras pendientes <span class="pri-count">${pending.length + unlinked.length}</span></h3>
        <p class="pri-sub">Escribe los minutos de cada una y pulsa <strong>Añadir</strong>: se guarda como una sesión normal. Si un RPE no lo quieres, pulsa la X.</p>
        ${groupsHtml}${unlinkedHtml}
    </div>`;
};

// Marca el RPE como revisado (Firebase + copia local) para que deje de salir.
RPETracker.prototype._markPlayerRpeReviewed = function(item) {
    const raw = (this._playerRpeRaw || []).find(e => e._path && e._path === item.path);
    if (raw) raw.reviewed = true;
    if (!window.firebaseDB || !item.path) return Promise.resolve();
    return window.firebaseDB.ref(item.path)
        .update({ reviewed: true, reviewedAt: new Date().toISOString() })
        .catch(err => console.warn('No se pudo marcar el RPE como revisado:', err));
};

RPETracker.prototype._priFind = function(key) {
    const a = this._analyzePlayerRpe();
    return a.pending.find(x => x.key === key) || a.unlinked.find(x => x.key === key) || null;
};

RPETracker.prototype._priRefresh = function() {
    if (this.currentView === 'dashboard' && typeof this.renderDashboard === 'function') this.renderDashboard();
};

RPETracker.prototype.addPendingPlayerRpe = function(key) {
    const item = this._priFind(key);
    if (!item || !item.playerId) { this.showToast('Ese RPE ya no está pendiente', 'info'); this._priRefresh(); return; }

    const input = document.getElementById(this._priInputId(key));
    const raw = input ? input.value : (this._priMinutes || {})[key];
    const minutes = parseInt(raw, 10);
    if (!minutes || minutes < 1 || minutes > 300) {
        this.showToast(`⚠️ Escribe los minutos de ${item.playerName} (1-300)`, 'warning');
        if (input && input.focus) input.focus();
        return;
    }

    // id único aunque se añadan varias seguidas en el mismo milisegundo
    const usedIds = new Set((this.sessions || []).map(x => x.id));
    let n = Date.now();
    while (usedIds.has(String(n))) n++;

    this.sessions.push({
        id: String(n),
        playerId: item.playerId,
        date: item.date + (item.timeOfDay === 'afternoon' ? 'T18:00:00' : 'T10:00:00'),
        timeOfDay: item.timeOfDay,
        type: item.type,
        rpe: item.rpe,
        duration: minutes,
        load: item.rpe * minutes,
        notes: '',
        season: Store.getActiveSeason(),
    });

    if (this._priMinutes) delete this._priMinutes[key];
    this.saveSessions();
    this.renderSessions();
    this._markPlayerRpeReviewed(item);
    this._priRefresh();
    this.showToast(`✅ ${item.playerName}: RPE ${item.rpe} · ${minutes} min`, 'success');
    setTimeout(() => {
        if (typeof PushNotifications !== 'undefined') PushNotifications.checkACAlerts(this, [item.playerId]);
    }, 300);
};

RPETracker.prototype.dismissPendingPlayerRpe = function(key) {
    const item = this._priFind(key);
    if (!item) { this._priRefresh(); return; }
    const who = item.playerName || 'cuenta sin vincular';
    AppConfirm.show({
        title: '¿Descartar este RPE?',
        message: `${who} · ${this._priDateLabel(item.date)} · ${this._priTurnLabel(item.sessionType, item.timeOfDay)} · RPE ${item.rpe}. No se creará ninguna sesión.`,
        confirmText: 'Descartar',
        cancelText: 'Cancelar',
        danger: true
    }).then(ok => {
        if (!ok) return;
        if (this._priMinutes) delete this._priMinutes[key];
        this._markPlayerRpeReviewed(item);
        this._priRefresh();
    });
};
