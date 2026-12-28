// Basketball RPE Tracker - Injury Management Part 2
// RTP Program, Availability, Progress Tracking

// ========== AVAILABILITY TABLE ==========

RPETracker.prototype.renderAvailabilityTable = function() {
    const today = new Date();
    const next7Days = [];
    
    for (let i = 0; i < 7; i++) {
        const date = new Date(today);
        date.setDate(today.getDate() + i);
        next7Days.push(date);
    }
    
    let html = `
        <div class="availability-section" style="background: var(--bg-surface); padding: 1.5rem; border-radius: 12px; margin: 1rem 0; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
            <h3 style="margin-top:0">📅 Disponibilidad Próximos 7 Días</h3>
            <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; margin-top: 1rem;">
                    <thead>
                        <tr style="background: var(--bg-subtle);">
                            <th style="padding: 0.75rem; text-align: left; border-bottom: 2px solid var(--border);">Jugadora</th>
                            ${next7Days.map(date => `
                                <th style="padding: 0.75rem; text-align: center; border-bottom: 2px solid var(--border);">
                                    <div>${date.toLocaleDateString('es-ES', { weekday: 'short' })}</div>
                                    <div style="font-size: 0.85rem; color: var(--text-secondary);">${date.getDate()}/${date.getMonth() + 1}</div>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${this.activePlayers.map(player => this.renderAvailabilityRow(player, next7Days)).join('')}
                    </tbody>
                </table>
            </div>
            <div style="display: flex; gap: 1rem; margin-top: 1rem; font-size: 0.85rem; flex-wrap: wrap;">
                <span>✅ Disponible</span>
                <span style="color: #ff9800;">⚠️ Limitada</span>
                <span style="color: #f44336;">🏥 Lesionada</span>
                <span style="color: #2196f3;">📋 RTP</span>
                <span style="color: #7b1fa2;">🚫 Ausente</span>
            </div>
        </div>
    `;
    
    return html;
};

RPETracker.prototype.renderAvailabilityRow = function(player, dates) {
    const activeInjury = this.injuries.find(i => i.playerId === player.id && i.status === 'active');
    
    let row = `
        <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 0.75rem; font-weight: 600;">
                ${esc(player.name)}${player.number ? ` #${esc(player.number)}` : ''}
            </td>
    `;
    
    dates.forEach(date => {
        const dateKey = toLocalISODate(date); // día local (toISOString daba el día UTC)
        const availability = this.availability[player.id]?.[dateKey];
        
        let icon = '✅';
        let color = '#4caf50';
        let title = 'Disponible';
        
        if (activeInjury) {
            icon = '🏥';
            color = '#f44336';
            title = 'Lesionada';
        } else if (availability === 'limited') {
            icon = '⚠️';
            color = '#ff9800';
            title = 'Disponibilidad limitada';
        } else if (availability === 'unavailable') {
            icon = '❌';
            color = '#f44336';
            title = 'No disponible';
        } else if (isAbsentMark(availability)) {
            icon = '🚫';
            color = '#7b1fa2';
            title = 'Ausente · ' + this.getAbsenceOn(player.id, dateKey).label;
        }
        
        row += `
            <td style="padding: 0.75rem; text-align: center; cursor: pointer;" 
                onclick="window.rpeTracker?.toggleAvailability('${player.id}', '${dateKey}')"
                title="${title}">
                <span style="font-size: 1.5rem; color: ${color};">${icon}</span>
            </td>
        `;
    });
    
    row += '</tr>';
    return row;
};

RPETracker.prototype.toggleAvailability = function(playerId, dateKey) {
    if (!this.availability[playerId]) {
        this.availability[playerId] = {};
    }
    
    const current = this.availability[playerId][dateKey];
    
    // Cycle through: null (available) → limited → unavailable → absent → available
    if (!current) {
        this.availability[playerId][dateKey] = 'limited';
    } else if (current === 'limited') {
        this.availability[playerId][dateKey] = 'unavailable';
    } else if (current === 'unavailable') {
        this.availability[playerId][dateKey] = 'absent';
    } else {
        delete this.availability[playerId][dateKey];
    }
    
    this.saveAvailability();
    this.renderInjuryHub?.();
};

// ========== ALTA Y VUELTA A LA BAJA ==========

RPETracker.prototype.markAsRecovered = function(injuryId) {
    const injury = this.injuries.find(i => i.id === injuryId);
    if (!injury) return;

    AppConfirm.show({title:'¿Dar de alta?',message:'Se guardará hoy como fecha de alta.',confirmText:'Dar de alta',danger:false}).then(ok => {
        if (!ok || injury.status === 'recovered') return;
        const today = toLocalISODate(new Date());
        injury.status = 'recovered';
        injury.endDate = today;
        injury.rtpPhase = 6;
        injury.history.push({ date: today, phase: 6 });
        this.saveInjuries();
        this.renderInjuryHub?.();
        this.showToast('✅ Jugadora dada de alta');
    });
};

// El historial conserva cada alta y cada vuelta a la baja: así los días en que
// entrenó con el alta siguen contando como disponible.
RPETracker.prototype.reopenInjury = function(injuryId, wasMistake) {
    const injury = this.injuries.find(i => i.id === injuryId);
    if (!injury || injury.status !== 'recovered') return;

    const today = toLocalISODate(new Date());
    const dischargedOn = injury.endDate ? String(injury.endDate).slice(0, 10) : today;
    const isDischarge = h => h.phase === 6 && String(h.date).slice(0, 10) === dischargedOn;
    const at = injury.history.map(isDischarge).lastIndexOf(true);

    injury.status = 'active';
    injury.endDate = null;
    injury.rtpPhase = 1;

    if (wasMistake) {
        if (at >= 0) injury.history.splice(at, 1);
        // Si quedara una fase antigua avanzada, la jugadora no contaría como baja
        if (this._injuryPhaseOn(injury, today) > 1) injury.history.push({ date: today, phase: 1 });
    } else {
        if (at < 0) injury.history.push({ date: dischargedOn, phase: 6 });
        injury.history.push({ date: today, phase: 1, reopenedAfter: dischargedOn });
    }

    this.saveInjuries();
    this.renderInjuryHub?.();
    this.showToast('🏥 Jugadora de nuevo de baja');
};

RPETracker.prototype.openReopenInjuryModal = function(injuryId) {
    const injury = this.injuries.find(i => i.id === injuryId);
    if (!injury || injury.status !== 'recovered') return;

    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="reopenTitle">
            <div class="modal-header">
                <h2 id="reopenTitle">Volver a dar de baja</h2>
                <button type="button" data-close class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body" style="padding:1.5rem">
                <p><strong>Ha recaído:</strong> los días con el alta no cuentan como baja.</p>
                <p><strong>El alta fue un error:</strong> se borra y la baja cuenta seguida.</p>
            </div>
            <div class="modal-footer">
                <button type="button" data-close class="btn-ui">Cancelar</button>
                <button type="button" data-mistake="1" class="btn-ui">El alta fue un error</button>
                <button type="button" data-mistake="" class="btn-ui btn-ui--primary">Ha recaído</button>
            </div>
        </div>`;
    document.body.appendChild(modal);

    modal.addEventListener('click', e => {
        const button = e.target.closest('button');
        if (e.target !== modal && !button) return;
        modal.remove();
        if (button && button.dataset.mistake !== undefined) this.reopenInjury(injuryId, !!button.dataset.mistake);
    });
};

// ========== HELPER FUNCTIONS ==========

RPETracker.prototype.getTypeName = function(type) {
    const types = {
        'muscle': 'Muscular',
        'joint': 'Articular',
        'bone': 'Ósea',
        'tendon': 'Tendón/Ligamento',
        'other': 'Otra'
    };
    return esc(types[type] || type || '—');
};

RPETracker.prototype.getLocationName = function(location) {
    const locations = {
        'ankle': 'Tobillo',
        'knee': 'Rodilla',
        'hamstring': 'Isquiotibiales',
        'quadriceps': 'Cuádriceps',
        'calf': 'Gemelos',
        'groin': 'Ingle',
        'back': 'Espalda',
        'shoulder': 'Hombro',
        'wrist': 'Muñeca',
        'finger': 'Dedos',
        'other': 'Otra'
    };
    return esc(locations[location] || location || '—');
};

// ========== CLINICAL NOTES DIARY ==========

RPETracker.prototype._loadClinicalNotes = function() {
    try {
        return JSON.parse(localStorage.getItem('basketballClinicalNotes') || '[]');
    } catch { return []; }
};

RPETracker.prototype._saveClinicalNotes = function() {
    if (window.firebaseSync?.saveClinicalNotes) {
        window.firebaseSync.saveClinicalNotes(this.clinicalNotes || []);
    } else {
        localStorage.setItem('basketballClinicalNotes', JSON.stringify(this.clinicalNotes || []));
    }
};

RPETracker.prototype.initClinicalNotes = function() {
    if (this.clinicalNotes) return;
    this.clinicalNotes = this._loadClinicalNotes();
    if (window.firebaseSync?.onClinicalNotesChange) {
        window.firebaseSync.onClinicalNotesChange(notes => {
            this.clinicalNotes = notes;
            // Refresh panel if open
            const panel = document.getElementById('clinicalNotesPanelContent');
            if (panel) this._renderClinicalNotesPanel(panel);
        });
    }
};

RPETracker.prototype.openClinicalNotesPanel = function(filterPlayerId) {
    this.initClinicalNotes();
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = 'clinicalNotesModal';
    modal.innerHTML = `
        <div class="modal-content" style="max-width:720px">
            <div class="modal-header">
                <h2>📓 Diario de Notas Clínicas</h2>
                <button onclick="this.closest('.modal').remove()" class="btn-close" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div id="clinicalNotesPanelContent" style="padding:1.5rem;max-height:75vh;overflow-y:auto"></div>
        </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    this._renderClinicalNotesPanel(
        document.getElementById('clinicalNotesPanelContent'),
        filterPlayerId || ''
    );
};

RPETracker.prototype._renderClinicalNotesPanel = function(container, filterPlayerId, filterText) {
    if (!container) return;
    const fp   = filterPlayerId !== undefined ? filterPlayerId : (container._filterPlayer || '');
    const ft   = filterText     !== undefined ? filterText     : (container._filterText  || '');
    container._filterPlayer = fp;
    container._filterText   = ft;

    const today = new Date().toISOString().split('T')[0];

    const playerOptions = this.players
        .map(p => `<option value="${p.id}" ${fp === p.id ? 'selected' : ''}>${esc(this.playerDisplayName(p))}</option>`)
        .join('');

    let notes = [...(this.clinicalNotes || [])].sort((a, b) => b.date.localeCompare(a.date));
    if (fp)  notes = notes.filter(n => n.playerId === fp);
    if (ft)  notes = notes.filter(n => n.text.toLowerCase().includes(ft.toLowerCase()));

    const noteRows = notes.length === 0
        ? `<div style="text-align:center;color:var(--text-muted);padding:2rem">Sin notas registradas</div>`
        : notes.map(n => {
            const player = this.players.find(p => p.id === n.playerId);
            if (!player) return '';
            return `
            <div class="cn-note-row" id="cn-row-${n.id}">
                <div class="cn-note-meta">
                    <span class="cn-note-player">${typeof PlayerTokens !== 'undefined' ? PlayerTokens.avatar(player, 22, '0.65rem') : ''} ${esc(player.name)}</span>
                    <span class="cn-note-date">${formatDMY(n.date)}</span>
                    <button class="cn-note-del" onclick="window.rpeTracker?._deleteClinicalNote('${n.id}')" title="Eliminar" aria-label="Eliminar">${Icon.html('trash')}</button>
                </div>
                <div class="cn-note-text" id="cn-text-${n.id}">${esc(n.text).replace(/\n/g,'<br>')}</div>
                <button class="cn-note-edit-btn" onclick="window.rpeTracker?._editClinicalNoteInline('${n.id}')" title="Editar" aria-label="Editar">${Icon.html('pencil')}</button>
            </div>`;
        }).join('');

    container.innerHTML = `
        <div class="cn-form">
            <div class="cn-form-row">
                <select class="filter-select" id="cnNewPlayer" style="flex:1">
                    <option value="">— Seleccionar jugadora —</option>
                    ${this.players.map(p => `<option value="${p.id}" ${fp===p.id?'selected':''}>${esc(this.playerDisplayName(p))}</option>`).join('')}
                </select>
                <input type="date" id="cnNewDate" class="filter-select" value="${today}" style="flex:0 0 auto">
            </div>
            <textarea id="cnNewText" rows="3" placeholder="Nota clínica: tratamiento, observación, evolución..." style="width:100%;margin:.5rem 0;padding:.6rem;border:1px solid var(--border);border-radius:8px;resize:vertical;font-family:inherit;background:var(--bg-card);color:var(--text-primary)"></textarea>
            <button type="button" class="btn-ui btn-ui--primary" onclick="window.rpeTracker?._saveClinicalNoteFromForm()" style="width:100%">${Icon.html('device-floppy')}Guardar nota</button>
        </div>

        <div class="cn-filters">
            <select class="filter-select" style="flex:1" onchange="window.rpeTracker?._cnFilter(this.value,null)">
                <option value="">Todas las jugadoras</option>
                ${playerOptions}
            </select>
            <input class="filter-select" type="search" placeholder="🔍 Buscar en notas…" value="${esc(ft)}"
                   oninput="window.rpeTracker?._cnFilter(null,this.value)"
                   style="flex:2;min-width:0">
        </div>

        <div class="cn-notes-list">${noteRows}</div>`;
};

RPETracker.prototype._cnFilter = function(playerVal, textVal) {
    const c = document.getElementById('clinicalNotesPanelContent');
    if (!c) return;
    const fp = playerVal !== null ? playerVal : c._filterPlayer;
    const ft = textVal   !== null ? textVal   : c._filterText;
    this._renderClinicalNotesPanel(c, fp, ft);
};

RPETracker.prototype._saveClinicalNoteFromForm = function() {
    this.initClinicalNotes();
    const playerId = document.getElementById('cnNewPlayer')?.value;
    const date     = document.getElementById('cnNewDate')?.value;
    const text     = (document.getElementById('cnNewText')?.value || '').trim();
    if (!playerId) { this.showToast('⚠️ Selecciona una jugadora', 'warning'); return; }
    if (!text)     { this.showToast('⚠️ Escribe una nota', 'warning'); return; }
    const note = { id: Date.now().toString(), playerId, date, text, createdAt: new Date().toISOString() };
    this.clinicalNotes.push(note);
    this._saveClinicalNotes();
    this.showToast('📓 Nota guardada');
    const c = document.getElementById('clinicalNotesPanelContent');
    if (c) this._renderClinicalNotesPanel(c);
};

RPETracker.prototype._deleteClinicalNote = function(noteId) {
    AppConfirm.show({title:'¿Eliminar nota clínica?',message:'Esta acción no se puede deshacer.',confirmText:'Eliminar',danger:true}).then(ok=>{ if(!ok) return;
    this.clinicalNotes = (this.clinicalNotes || []).filter(n => n.id !== noteId);
    this._saveClinicalNotes();
    const c = document.getElementById('clinicalNotesPanelContent');
    if (c) this._renderClinicalNotesPanel(c);
    });
};

RPETracker.prototype._editClinicalNoteInline = function(noteId) {
    const note = (this.clinicalNotes || []).find(n => n.id === noteId);
    if (!note) return;
    const textDiv = document.getElementById(`cn-text-${noteId}`);
    if (!textDiv) return;
    const original = note.text;
    textDiv.innerHTML = `
        <textarea style="width:100%;padding:.5rem;border:1px solid var(--primary);border-radius:6px;font-family:inherit;background:var(--bg-card);color:var(--text-primary);resize:vertical" rows="3">${esc(original)}</textarea>
        <div style="display:flex;gap:.5rem;margin-top:.4rem">
            <button type="button" class="btn-ui btn-ui--sm btn-ui--primary" style="flex:1" onclick="window.rpeTracker?._saveEditedNote('${noteId}',this)">${Icon.html('device-floppy')}Guardar</button>
            <button type="button" class="btn-ui btn-ui--sm" style="flex:1" onclick="window.rpeTracker?._cancelEditNote('${noteId}')">Cancelar</button>
        </div>`;
};

RPETracker.prototype._saveEditedNote = function(noteId, btn) {
    const textarea = btn.closest('div').previousElementSibling;
    const newText  = textarea?.value.trim();
    if (!newText) return;
    const note = (this.clinicalNotes || []).find(n => n.id === noteId);
    if (!note) return;
    note.text = newText;
    note.updatedAt = new Date().toISOString();
    this._saveClinicalNotes();
    this.showToast('✏️ Nota actualizada');
    const c = document.getElementById('clinicalNotesPanelContent');
    if (c) this._renderClinicalNotesPanel(c);
};

RPETracker.prototype._cancelEditNote = function(noteId) {
    const textDiv = document.getElementById(`cn-text-${noteId}`);
    // El texto se lee de memoria (no viaja dentro del onclick) y se escapa al pintarlo
    const note = (this.clinicalNotes || []).find(n => n.id === noteId);
    if (textDiv && note) textDiv.innerHTML = esc(note.text).replace(/\n/g,'<br>');
};


RPETracker.prototype.updateMissedSessions = function() {
    if (!this.injuries || !this.sessions) return;
    
    this.injuries.forEach(injury => {
        if (injury.status !== 'active') return;
        
        const startDate = new Date(injury.startDate);
        const endDate = injury.endDate ? new Date(injury.endDate) : new Date();
        
        // Count sessions of other players in this period
        const totalSessionsInPeriod = this.sessions.filter(s => {
            const sessionDate = new Date(s.date);
            return sessionDate >= startDate && sessionDate <= endDate && s.playerId !== injury.playerId;
        }).length;
        
        // Estimate missed sessions (assuming similar attendance)
        const avgSessionsPerPlayer = totalSessionsInPeriod / Math.max(this.players.length - 1, 1);
        injury.missedSessions = Math.round(avgSessionsPerPlayer > 0 ? avgSessionsPerPlayer : 0);
    });
    
    this.saveInjuries();
};

// Initialize on load
AppReady.dom(() => {
    if (typeof rpeTracker !== 'undefined' && rpeTracker.initializeInjuryManagement) {
        rpeTracker.initializeInjuryManagement();
    }
});
