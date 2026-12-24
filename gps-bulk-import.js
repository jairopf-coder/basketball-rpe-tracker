// ============================================================
//  gps-bulk-import.js — Importación de uno o varios CSV de Oli
//  (botón «Importar CSV» de la pestaña GPS).
//  Reutiliza de gps-tracking.js el parser, el emparejamiento de nombres
//  y la búsqueda de la sesión de cada jugadora. El botón de la ficha de
//  sesión sigue usando su propio modal.
// ============================================================

// Sesiones de equipo (mismo día + turno + tipo), de más reciente a más antigua.
// No aplica el filtro Partidos/Entrenos de la pantalla: aquí deben salir todas.
RPETracker.prototype._gpsSessionGroups = function() {
    const groups = new Map();
    (this.sessions || []).forEach(s => {
        const key = this._gpsGroupKeyForSession(s);
        if (!groups.has(key)) {
            const date = String(s.date).slice(0, 10);
            const type = s.type || 'training';
            const turn = { morning: ' · Mañana', evening: ' · Tarde' }[s.timeOfDay] || '';
            const typeName = { match: 'Partido', training: 'Entreno' }[type] || type;
            const label = `${date.split('-').reverse().join('/')}${turn} — ${typeName}`;
            groups.set(key, { id: s.id, date, type, label });
        }
    });
    return [...groups.values()].sort((a, b) => b.date.localeCompare(a.date));
};

// Propone sesión solo si no hay dudas: una única del mismo día y tipo.
RPETracker.prototype._gpsBulkPropose = function(file, groups) {
    const sameDay = groups.filter(g => g.date === file.date);
    const isMatch = { GAME: true, TRAINING: false }[file.oliType];
    const fits = isMatch === undefined ? sameDay : sameDay.filter(g => (g.type === 'match') === isMatch);
    return { sameDay, proposedId: fits.length === 1 ? fits[0].id : '' };
};

// Lee el texto de un CSV. Devuelve { name, date, oliType, records } o { name, error }.
RPETracker.prototype._gpsBulkReadFile = function(name, text) {
    const records = this.parseOliGpsCsv(text);
    if (!records.length) return { name, error: 'No tiene filas de jugadoras con el formato de Oli' };
    const dates = new Set(records.map(r => String(r.oliDate || '').slice(0, 10)));
    if (dates.size > 1) return { name, error: 'Mezcla varias fechas' };
    const oliType = String(records[0].oliSessionType || '').toUpperCase();
    return { name, date: [...dates][0], oliType, records };
};

// Un elemento por nombre distinto entre todos los archivos, con su jugadora propuesta.
RPETracker.prototype._gpsBulkNames = function(files) {
    const byKey = new Map();
    files.forEach(f => f.records.forEach(r => {
        const key = this._normalizePlayerName(r.oliPlayerName);
        if (!byKey.has(key)) byKey.set(key, r);
    }));
    const { matched } = this._matchGpsRecords([...byKey.values()]);
    const found = new Map(matched.map(m => [m.record, m]));
    return [...byKey].map(([key, record]) => ({
        key,
        name: record.oliPlayerName,
        playerId: found.get(record)?.player.id || '',
        confidence: found.get(record)?.confidence || null
    }));
};

// Guarda en this.gpsData. sessionIds va en paralelo a files ('' = no importar) y
// playerByKey es { nombre normalizado: playerId }. Si hay un conflicto no guarda nada.
RPETracker.prototype._gpsBulkApply = function(files, sessionIds, playerByKey) {
    const chosen = files.map((file, i) => ({ file, sessionId: sessionIds[i] })).filter(c => c.sessionId);
    if (!chosen.length) return { error: 'Elige la sesión de al menos un archivo' };
    if (new Set(chosen.map(c => c.sessionId)).size < chosen.length) {
        return { error: 'Hay dos archivos asignados a la misma sesión' };
    }
    const playerOf = r => playerByKey[this._normalizePlayerName(r.oliPlayerName)];
    const repeated = chosen.find(({ file }) => {
        const ids = file.records.map(playerOf).filter(Boolean);
        return new Set(ids).size < ids.length;
    });
    if (repeated) {
        const fileName = repeated.file.name; // sin esc(): showToast escribe con textContent
        return { error: `Dos filas de «${fileName}» tienen la misma jugadora` };
    }

    if (!this.gpsData) this.gpsData = {};
    const results = chosen.map(({ file, sessionId }) => {
        const result = { name: file.name, sessionId, saved: 0, replaced: 0, noSession: [], ignored: [] };
        file.records.forEach(record => {
            const playerId = playerOf(record);
            if (!playerId) { result.ignored.push(record.oliPlayerName); return; }
            const session = this._findPlayerSessionInGroup(sessionId, playerId);
            if (!session) { result.noSession.push(record.oliPlayerName); return; }
            if (this.gpsData[session.id]?.[playerId]) result.replaced++;
            this.gpsData[session.id] = { ...this.gpsData[session.id], [playerId]: record };
            result.saved++;
        });
        return result;
    });
    if (results.some(r => r.saved)) this.saveGpsData();
    return { results };
};

// Nº de jugadoras que ya tienen GPS guardado en una sesión de equipo.
RPETracker.prototype._gpsBulkExisting = function(sessionId) {
    return this.players.filter(p => {
        const session = this._findPlayerSessionInGroup(sessionId, p.id);
        return session && this.gpsData?.[session.id]?.[p.id];
    }).length;
};

// ---------- Interfaz ----------

RPETracker.prototype.openGpsImportFromTab = function() {
    if (!(this.sessions || []).length) {
        this.showToast('⚠️ Todavía no hay ningún entreno o partido registrado', 'warning');
        return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv';
    input.multiple = true;
    input.style.display = 'none';
    input.onchange = async () => {
        const picked = [...input.files];
        input.remove();
        const files = await Promise.all(picked.map(async f => {
            try {
                return this._gpsBulkReadFile(f.name, await f.text());
            } catch (e) {
                console.error('Error leyendo CSV de Oli:', e);
                return { name: f.name, error: 'No se pudo leer' };
            }
        }));
        if (files.length) this._showGpsBulkReview(files);
    };
    document.body.appendChild(input);
    input.click();
};

RPETracker.prototype._gpsBulkModal = function(title, body, footer) {
    let modal = document.getElementById('gpsBulkModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'gpsBulkModal';
        modal.className = 'modal modal--top';
        document.body.appendChild(modal);
    }
    modal.innerHTML = `
        <div class="modal-content" style="max-width:560px;max-height:85vh;max-height:85dvh;">
            <div class="modal-header">
                <h2>${title}</h2>
                <button class="modal-close" onclick="document.getElementById('gpsBulkModal').classList.remove('active')" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="modal-body">${body}</div>
            <div class="modal-footer">${footer}</div>
        </div>`;
    modal.classList.add('active');
};

RPETracker.prototype._showGpsBulkReview = function(allFiles) {
    const files = allFiles.filter(f => !f.error).sort((a, b) => a.date.localeCompare(b.date));
    const names = this._gpsBulkNames(files);
    const groups = this._gpsSessionGroups();
    this._pendingGpsBulk = { files, names };

    const option = (g, selected) => `<option value="${esc(g.id)}" ${g.id === selected ? 'selected' : ''}>${esc(g.label)}</option>`;
    const fileHtml = (file, i) => {
        const { sameDay, proposedId } = this._gpsBulkPropose(file, groups);
        const others = groups.filter(g => !sameDay.includes(g));
        const kind = file.oliType === 'GAME' ? 'Partido' : file.oliType === 'TRAINING' ? 'Entreno' : 'Tipo desconocido';
        const hint = proposedId ? ''
            : sameDay.length ? '❓ Elige la sesión'
            : '⚠️ No hay ninguna sesión en la app ese día';
        return `
            <div style="padding:8px 0;border-bottom:1px solid var(--border);">
                <label for="gpsBulkSession-${i}" style="display:block;font-weight:600;">
                    ${esc(file.date.split('-').reverse().join('/'))} · ${kind} · ${file.records.length} jugadoras
                </label>
                <small style="color:var(--text-secondary);">${esc(file.name)}</small>
                <select id="gpsBulkSession-${i}" style="width:100%;margin-top:4px;" onchange="window.rpeTracker._gpsBulkMarkExisting(${i})">
                    <option value="">— No importar —</option>
                    ${sameDay.length ? `<optgroup label="Mismo día">${sameDay.map(g => option(g, proposedId)).join('')}</optgroup>` : ''}
                    <optgroup label="Otros días">${others.map(g => option(g, proposedId)).join('')}</optgroup>
                </select>
                <div id="gpsBulkHint-${i}" role="status" style="font-size:0.85rem;color:var(--warning);">${hint}</div>
            </div>`;
    };

    const nameHtml = (n, i) => `
        <div class="gps-match-row">
            <label class="gps-match-oli-name" for="gpsBulkName-${i}">${esc(n.name)}</label>
            <span class="gps-match-badge">${n.confidence === 'exact' ? '✅' : n.playerId ? '❓ Verifica' : '⚠️ No reconocida'}</span>
            <select class="gps-match-select" id="gpsBulkName-${i}">
                <option value="">— Ignorar —</option>
                ${this.playerOptionsHtml(p => `<option value="${esc(p.id)}" ${p.id === n.playerId ? 'selected' : ''}>${esc(this.playerFullName(p))}</option>`)}
            </select>
        </div>`;
    // Las dudosas, a la vista; las exactas, plegadas.
    const rows = names.map((n, i) => ({ exact: n.confidence === 'exact', html: nameHtml(n, i) }));
    const doubts = rows.filter(r => !r.exact).map(r => r.html).join('');
    const exact = rows.filter(r => r.exact).map(r => r.html);

    const errors = allFiles.filter(f => f.error)
        .map(f => `<p style="color:var(--warning);">⚠️ ${esc(f.name)}: ${esc(f.error)}</p>`).join('');
    const body = `
        ${errors}
        ${files.map(fileHtml).join('')}
        ${doubts ? `<h3 style="margin-top:16px;font-size:1rem;">Revisa estos nombres (valen para todos los archivos)</h3>${doubts}` : ''}
        ${exact.length ? `<details style="margin-top:12px;"><summary>${exact.length} jugadoras reconocidas</summary>${exact.join('')}</details>` : ''}`;

    const footer = `
        <button type="button" class="btn-ui" onclick="document.getElementById('gpsBulkModal').classList.remove('active')">Cancelar</button>
        ${files.length ? `<button type="button" class="btn-ui btn-ui--primary" onclick="window.rpeTracker._confirmGpsBulk()">${Icon.html('device-floppy')}Guardar datos GPS</button>` : ''}`;

    this._gpsBulkModal('📡 Revisar importación', body, footer);
    files.forEach((_, i) => {
        if (document.getElementById(`gpsBulkSession-${i}`).value) this._gpsBulkMarkExisting(i);
    });
};

RPETracker.prototype._gpsBulkMarkExisting = function(i) {
    const sessionId = document.getElementById(`gpsBulkSession-${i}`).value;
    const count = sessionId ? this._gpsBulkExisting(sessionId) : 0;
    document.getElementById(`gpsBulkHint-${i}`).textContent = count
        ? `⚠️ Ya tiene datos de ${count} jugadora(s): se sustituirán`
        : '';
};

RPETracker.prototype._confirmGpsBulk = function() {
    const pending = this._pendingGpsBulk;
    if (!pending) return;
    const sessionIds = pending.files.map((_, i) => document.getElementById(`gpsBulkSession-${i}`).value);
    const playerByKey = {};
    pending.names.forEach((n, i) => { playerByKey[n.key] = document.getElementById(`gpsBulkName-${i}`).value; });

    const { error, results } = this._gpsBulkApply(pending.files, sessionIds, playerByKey);
    if (error) { this.showToast(`⚠️ ${error}`, 'warning'); return; }
    this._pendingGpsBulk = null;
    this._showGpsBulkSummary(pending.files, results);

    // El listener de Firebase ignora el eco del propio guardado: repintar a mano.
    if (this.currentView === 'gpsanalytics') this.renderGpsAnalyticsView();
};

RPETracker.prototype._showGpsBulkSummary = function(files, results) {
    const labels = new Map(this._gpsSessionGroups().map(g => [g.id, g.label]));
    const line = (text, list) => list.length
        ? `<div style="color:var(--warning);font-size:0.85rem;">${text}: ${list.map(n => esc(n)).join(', ')}</div>` : '';
    const skipped = files.length - results.length;
    const body = results.map(r => `
        <div style="padding:8px 0;border-bottom:1px solid var(--border);">
            <strong>${esc(labels.get(r.sessionId) || r.name)}</strong>
            <div>${r.saved ? '✅' : '⚠️'} ${r.saved} guardadas${r.replaced ? ` (${r.replaced} sustituidas)` : ''}</div>
            ${line('Sin sesión de RPE ese día (créala y vuelve a importar)', r.noSession)}
            ${line('Ignoradas', r.ignored)}
        </div>`).join('') + (skipped ? `<p>${skipped} archivo(s) sin importar.</p>` : '');
    this._gpsBulkModal('📡 Resumen de la importación', body,
        `<button type="button" class="btn-ui btn-ui--primary" onclick="document.getElementById('gpsBulkModal').classList.remove('active')">Cerrar</button>`);
};
