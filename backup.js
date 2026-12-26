// Backup, Restore & Season Management

// ─── Gear menu (replaces scattered header buttons) ───────────────────────────

// ── Diagnóstico: copia al portapapeles el registro LOCAL de errores (error-log.js) ─────────────────
RPETracker.prototype.copyDiagnostics = async function() {
    const log = window.ErrorLog;
    if (!log) { this.showToast('⚠️ El registro de errores no está disponible', 'warning'); return; }
    const extra = [];
    try {
        if (window.caches && typeof window.caches.keys === 'function') {
            const names = (await window.caches.keys()).filter(n => n.indexOf('rpe-basketball') === 0);
            if (names.length) extra.push('Versión instalada (caché): ' + names.join(', '));
        }
    } catch (e) { /* sin acceso a la caché: se sigue sin esa línea */ }
    const text = log.report(extra);
    let ok = false;
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            ok = true;
        }
    } catch (e) { /* permiso denegado: se prueba la alternativa */ }
    if (!ok) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            ta.remove();
        } catch (e) { ok = false; }
    }
    const n = log.count();
    // showToast pinta con textContent (no HTML)
    this.showToast(ok
        ? '🛠️ Diagnóstico copiado (' + (n ? n + (n === 1 ? ' error registrado' : ' errores registrados') : 'sin errores registrados') + ')'
        : '⚠️ No se pudo copiar el diagnóstico. Inténtalo de nuevo', ok ? 'success' : 'warning');
};

RPETracker.prototype.showGearMenu = function() {
    document.getElementById('gearMenuOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'gearMenuOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2000';
    overlay.onclick = e => { if (e.target === overlay) overlay.remove(); };
    const _escGear = e => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _escGear); } };
    document.addEventListener('keydown', _escGear);

    const staff = typeof AppAuth !== 'undefined' && AppAuth.isStaff();
    // Cada opción cierra el menú antes de actuar
    const item = (icon, label, action, extra = '') => `
        <button type="button" class="gear-item${extra}" onclick="document.getElementById('gearMenuOverlay').remove();${action}">
            <span class="gear-icon">${icon}</span><span>${label}</span>
        </button>`;
    const group = (icon, label, items) => `
        <details class="gear-group">
            <summary class="gear-item"><span class="gear-icon">${icon}</span><span>${label}</span></summary>
            ${items}
        </details>`;
    const errors = window.ErrorLog ? window.ErrorLog.count() : 0;
    const divider = '<div class="gear-divider"></div>';

    overlay.innerHTML = `
        <div class="gear-dropdown" id="gearDropdown">
            ${item(Icon.html('device-floppy'), 'Backup completo', 'window.rpeTracker?.downloadBackup()')}
            ${staff ? item(Icon.html('folder-open'), 'Restaurar backup', "document.getElementById('restoreFile').click()") : ''}
            ${group(Icon.html('download'), 'Exportar',
                item(Icon.html('download'), 'CSV', 'window.rpeTracker?.exportData()') +
                item(Icon.html('file-type-pdf'), 'PDF de sesiones', 'window.rpeTracker?.exportSessionsHistoryPDF()') +
                item(Icon.html('stethoscope'), 'Para el fisio', 'window.rpeTracker?.openExportFisioModal()'))}
            ${item(Icon.html('history'), 'Ver temporada anterior', "document.getElementById('seasonFileInput').click()")}
            ${staff ? group(Icon.html('trash'), 'Borrar datos',
                item(Icon.html('archive'), 'Exportar temporada y borrar datos', 'window.rpeTracker?.exportSeasonAndClear()', ' gear-item--danger') +
                item(Icon.html('bomb'), 'Reset total (empezar de 0)', 'window.rpeTracker?.showFullResetModal()', ' gear-item--danger')) : ''}
            ${divider}
            ${item(Icon.html('moon'), 'Modo oscuro / claro', 'DarkMode.toggle()')}
            ${item(Icon.html('tool'), 'Copiar diagnóstico' + (errors ? ` (${errors})` : ''), 'window.rpeTracker?.copyDiagnostics()')}
            ${divider}
            ${item(Icon.html('lock'), 'Cambiar mi contraseña', 'AppAuth.showChangePasswordModal()')}
            ${staff ? item(Icon.html('key'), 'Cuentas', 'AppAuth.showUserManagement()') : ''}
            ${item(Icon.html('eye'), 'Vista previa jugadora', 'AppAuth.enterPlayerPreview()')}
            ${item(Icon.html('logout'), 'Salir', 'AppAuth.logout()', ' gear-item--danger')}
        </div>`;

    document.body.appendChild(overlay);

    // Position dropdown below gear button
    requestAnimationFrame(() => {
        const btn = document.getElementById('gearBtn');
        const dd  = document.getElementById('gearDropdown');
        if (btn && dd) {
            const r = btn.getBoundingClientRect();
            dd.style.top  = (r.bottom + 6) + 'px';
            dd.style.right = (window.innerWidth - r.right) + 'px';
            dd.style.maxHeight = `calc(100dvh - ${r.bottom + 14}px - env(safe-area-inset-bottom, 0px))`;
        }
    });
};

// ─── Backup ──────────────────────────────────────────────────────────────────
// La copia se lee directamente de la nube (no de la memoria de la app), así incluye
// todas las temporadas y también lo que no está cargado en pantalla.
// Fuera a propósito: cuentas de acceso (users) y suscripciones de avisos.

const BACKUP_NODES = [
    'players', 'sessions', 'testSessions', 'wellness', 'injuries', 'gymSessions', 'strength',
    'weekPlan', 'matches', 'seasonBlocks', 'clinicalNotes', 'availability', 'gpsData',
    'gpsPlayerMap', 'exerciseLibrary', 'gymTemplates', 'templates', 'testSettings'
];
// Nodos que las reglas solo dejan escribir por hijo. El número es la profundidad de escritura.
const BACKUP_CHILD_NODES = { wellnessPlayer: 2, playerRpeReports: 3, anamnesis: 1 };

const BACKUP_LOCAL_DATA = [
    'sessions', 'players', 'injuries', 'wellness', 'wellnessData', 'availability', 'clinicalNotes',
    'weekPlan', 'seasonBlocks', 'templates', 'exercises', 'gymSessions', 'gymTemplates',
    'testSessions', 'gpsData', 'gpsPlayerMap'
];

const _isSafeKey = k => !/[.#$/\[\]]/.test(k);

function _withTimeout(promise, ms = 30000) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('la nube no responde')), ms); });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// Sin conexión, la lectura devolvería datos parciales y la escritura quedaría en el aire
async function _requireConnection() {
    const snap = window.firebaseDB && await _withTimeout(window.firebaseDB.ref('.info/connected').once('value'));
    if (!snap || snap.val() !== true) throw new Error('no hay conexión');
}

async function _readNode(path) {
    const snap = await _withTimeout(window.firebaseDB.ref(path).once('value'));
    return snap.val() ?? null;
}

// Devuelve todos los nodos, o lanza un error: nunca una copia a medias
async function _readCloudNodes() {
    await _requireConnection();
    const names = [...BACKUP_NODES, 'wellnessPlayer', 'playerRpeReports'];
    const values = await Promise.all(names.map(_readNode));
    const nodes = Object.fromEntries(names.map((name, i) => [name, values[i]]));
    const playerIds = Object.keys(nodes.players || {});
    const sheets = await Promise.all(playerIds.map(id => _readNode('anamnesis/' + id)));
    nodes.anamnesis = Object.fromEntries(playerIds.map((id, i) => [id, sheets[i]]).filter(([, v]) => v !== null));
    return nodes;
}

// Añade a «updates» las rutas hijas hasta la profundidad que permiten las reglas
function _addChildPaths(updates, path, value, depth) {
    Object.entries(value || {}).forEach(([key, child]) => {
        if (!_isSafeKey(key)) return;
        if (depth > 1 && child && typeof child === 'object') _addChildPaths(updates, `${path}/${key}`, child, depth - 1);
        else updates[`${path}/${key}`] = child;
    });
}

// Copia completa: solo nodos conocidos. Lo enviado por jugadoras después de la copia se conserva.
function _updatesFromNodes(nodes) {
    const updates = {};
    BACKUP_NODES.forEach(name => { if (name in nodes) updates[name] = nodes[name]; });
    Object.entries(BACKUP_CHILD_NODES).forEach(([name, depth]) => _addChildPaths(updates, name, nodes[name], depth));
    return updates;
}

// Copias antiguas (sin «nodes»): listas sueltas; lo que no traen no se toca
function _updatesFromLegacy(backup) {
    const updates = {};
    const lists = { players: 'players', sessions: 'sessions', wellnessData: 'wellness', injuries: 'injuries', gymSessions: 'gymSessions', testSessions: 'testSessions' };
    Object.entries(lists).forEach(([field, node]) => {
        if (!Array.isArray(backup[field])) return;
        const items = backup[field].filter(i => i && i.id && !(node === 'wellness' && i.source === 'player'));
        updates[node] = items.length ? Object.fromEntries(items.map(i => [i.id, i])) : null;
    });
    if (backup.weekPlan) updates.weekPlan = backup.weekPlan;
    return updates;
}

// «Copia del 26/12/2026, 18:30 · 12 jugadoras · 340 sesiones»
function _describeBackup(backup) {
    const when = new Date(backup.exportDate).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    const count = (list, one, many) => `${(list || []).length} ${(list || []).length === 1 ? one : many}`;
    return `Copia del ${when} · ${count(backup.players, 'jugadora', 'jugadoras')} · ${count(backup.sessions, 'sesión', 'sesiones')}`;
}

const _canDelete = () => typeof AppAuth === 'undefined' || !AppAuth.isStaff || AppAuth.isStaff();

// Cambios sin enviar de este dispositivo: tras borrar o restaurar, reenviarlos recuperaría datos viejos
function _clearPendingWrites() {
    if (typeof indexedDB === 'undefined') return Promise.resolve();
    return new Promise(resolve => {
        const open = indexedDB.open('rpe_offline');
        open.onerror = () => resolve();
        open.onsuccess = () => {
            const db = open.result;
            const done = () => { db.close(); resolve(); };
            if (!db.objectStoreNames.contains('rpe_pendingWrites')) return done();
            const tx = db.transaction('rpe_pendingWrites', 'readwrite');
            tx.objectStore('rpe_pendingWrites').clear();
            tx.oncomplete = tx.onerror = done;
        };
    });
}

// Añade a «updates» el borrado de lo que las reglas solo dejan borrar por hijo
function _addChildDeletes(updates, nodes, names) {
    names.forEach(name => {
        const ids = name === 'anamnesis' ? nodes.players : nodes[name];
        Object.keys(ids || {}).forEach(id => { updates[`${name}/${id}`] = null; });
    });
}

function _clearLocalData() {
    BACKUP_LOCAL_DATA.forEach(key => localStorage.removeItem(Store.KEYS[key]));
}

RPETracker.prototype._buildBackup = async function(type) {
    const nodes = await _readCloudNodes();
    const list = name => Object.values(nodes[name] || {});
    // Las claves sueltas se mantienen para «Ver temporada anterior»
    return {
        version: '4.0',
        type,
        exportDate: new Date().toISOString(),
        players:      list('players'),
        sessions:     list('sessions'),
        wellnessData: this.wellnessData || [],
        injuries:     list('injuries'),
        gymSessions:  list('gymSessions'),
        testSessions: list('testSessions'),
        weekPlan:     nodes.weekPlan,
        nodes
    };
};

RPETracker.prototype.downloadBackup = async function() {
    if (this._backupBusy) return;
    if (typeof this._wellnessCanSave === 'function' && !this._wellnessCanSave()) return;
    this._backupBusy = true;
    this.showToast('Preparando la copia…');
    try {
        const backup = await this._buildBackup('full-backup');
        this._downloadJSON(backup, `RPE_Backup_${toLocalISODate(new Date())}.json`);
        this.showToast('✅ Copia descargada', 'success');
    } catch (e) {
        console.error('Error creando la copia:', e);
        AppAlert.show('❌ No se pudo crear la copia: ' + e.message);
    } finally {
        this._backupBusy = false;
    }
};

RPETracker.prototype._applyRestore = async function(backup) {
    if (!_canDelete()) return;
    if (typeof this._wellnessCanSave === 'function' && !this._wellnessCanSave()) return;
    try {
        await _requireConnection();
        const updates = backup.nodes ? _updatesFromNodes(backup.nodes) : _updatesFromLegacy(backup);
        // Una sola escritura: o se restaura todo o no cambia nada
        await window.firebaseDB.ref().update(updates);
        _clearLocalData();
        await _clearPendingWrites();
        this.showToast('✅ Datos restaurados', 'success');
        setTimeout(() => location.reload(), 1500);
    } catch (e) {
        console.error('Error restaurando:', e);
        AppAlert.show('❌ No se pudo restaurar: ' + e.message);
    }
};


RPETracker.prototype.restoreBackup = function(event) {
    const file = event.target.files[0];
    if (!file) return;

    // Validar extensión
    if (!file.name.endsWith('.json')) {
        AppAlert.show('❌ El archivo debe tener extensión .json');
        event.target.value = '';
        return;
    }

    // Validar tamaño máximo 10 MB
    if (file.size > 50 * 1024 * 1024) {
        AppAlert.show('❌ El archivo supera el tamaño máximo permitido (50 MB)');
        event.target.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const backup = JSON.parse(e.target.result);
            if (!Array.isArray(backup.players) || !Array.isArray(backup.sessions)) { AppAlert.show('❌ Archivo de backup inválido: formato incorrecto'); return; }

            // Las copias completas se restauran tal cual; las antiguas se validan antes
            if (!backup.nodes) {
                // Validar estructura interna: players
                for (let i = 0; i < backup.players.length; i++) {
                    const p = backup.players[i];
                    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') {
                        AppAlert.show(`❌ Backup inválido: jugadora en posición ${i} no tiene id y name válidos`);
                        return;
                    }
                }

                // Validar estructura interna: sessions
                for (let i = 0; i < backup.sessions.length; i++) {
                    const s = backup.sessions[i];
                    if (!s || typeof s.id !== 'string' || typeof s.date !== 'string' ||
                        typeof s.rpe !== 'number' || typeof s.duration !== 'number') {
                        AppAlert.show(`❌ Backup inválido: sesión en posición ${i} no tiene los campos requeridos (id, date, rpe, duration)`);
                        return;
                    }
                }
            }

            AppConfirm.show({title:'¿Restaurar backup?',message:`${_describeBackup(backup)}. Esto REEMPLAZARÁ todos los datos actuales.`,confirmText:'Restaurar',cancelText:'Cancelar',danger:true}).then(ok=>{ if (ok) this._applyRestore(backup); });
        } catch (err) { AppAlert.show('❌ Error al leer el archivo: ' + err.message); }
    };
    reader.readAsText(file);
    event.target.value = '';
};

// ─── Export Season + Clear (with math challenge) ─────────────────────────────

RPETracker.prototype.exportSeasonAndClear = function() {
    if (!_canDelete()) return;
    const a = Math.floor(Math.random() * 20) + 5;
    const b = Math.floor(Math.random() * 20) + 5;
    const answer = a + b;

    const overlay = document.createElement('div');
    overlay.id = 'clearConfirmOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:3000;display:flex;align-items:center;justify-content:center';

    overlay.innerHTML = `
        <div class="clear-confirm-modal">
            <div class="clear-confirm-icon">⚠️</div>
            <h2 class="clear-confirm-title">Nueva temporada</h2>
            <p class="clear-confirm-desc">
                Se descargará un backup completo con todos los datos de esta temporada.<br>
                Después se borrarán <strong>todas las sesiones, el wellness, los RPE de las jugadoras y las lesiones</strong>.<br>
                Todo lo demás se mantiene.
            </p>
            <div class="clear-confirm-challenge">
                <span class="clear-challenge-label">Para confirmar, resuelve:</span>
                <span class="clear-challenge-sum">${a} + ${b} = ?</span>
                <input type="number" id="clearChallengeInput" class="clear-challenge-input"
                    placeholder="Resultado" autocomplete="off" inputmode="numeric">
                <span id="clearChallengeError" class="clear-challenge-error" style="display:none">Resultado incorrecto</span>
            </div>
            <div class="clear-confirm-actions">
                <button type="button" class="btn-ui" onclick="document.getElementById('clearConfirmOverlay').remove()">Cancelar</button>
                <button type="button" class="btn-ui btn-ui--danger" onclick="window.rpeTracker?._confirmSeasonClear(${answer})">
                    ${Icon.html('archive')}<span>Exportar y borrar</span>
                </button>
            </div>
        </div>`;

    document.body.appendChild(overlay);
    setTimeout(() => document.getElementById('clearChallengeInput')?.focus(), 100);
};

RPETracker.prototype._confirmSeasonClear = async function(expectedAnswer) {
    const input = document.getElementById('clearChallengeInput');
    const errorEl = document.getElementById('clearChallengeError');
    const given = parseInt(input?.value);

    if (given !== expectedAnswer) {
        if (errorEl) { errorEl.style.display = 'block'; }
        if (input)   { input.style.borderColor = '#f44336'; input.focus(); }
        return;
    }

    // Sin los datos de wellness cargados, la copia de seguridad saldría incompleta
    // y el borrado sobrescribiría lo que hay en la nube: no se hace nada.
    if (typeof this._wellnessCanSave === 'function' && !this._wellnessCanSave()) return;

    // La copia va primero: si falla, no se borra nada
    if (this._backupBusy || !_canDelete()) return;
    this._backupBusy = true;
    let backup;
    try {
        const now = new Date();
        const season = Store.getActiveSeason();
        backup = await this._buildBackup('season-archive');
        backup.season = season;
        this._downloadJSON(backup, `RPE_Temporada_${season}_${toLocalISODate(now)}.json`);
    } catch (e) {
        console.error('Error creando la copia de temporada:', e);
        AppAlert.show('❌ No se pudo crear la copia, no se ha borrado nada: ' + e.message);
        return;
    } finally {
        this._backupBusy = false;
    }

    // Borrado en una sola escritura, también de las sesiones que no están cargadas en pantalla
    try {
        const updates = { sessions: null, wellness: null, injuries: null };
        _addChildDeletes(updates, backup.nodes, ['wellnessPlayer', 'playerRpeReports']);
        await window.firebaseDB.ref().update(updates);
    } catch (e) {
        console.error('Error borrando la temporada:', e);
        AppAlert.show('❌ No se ha borrado nada: ' + e.message);
        return;
    }
    ['sessions', 'wellness', 'wellnessData', 'injuries'].forEach(key => localStorage.removeItem(Store.KEYS[key]));
    await _clearPendingWrites();

    document.getElementById('clearConfirmOverlay')?.remove();
    this.showToast('✅ Temporada archivada y datos borrados', 'success');
    setTimeout(() => location.reload(), 1500);
};

// ─── Reset total (empezar de 0, sin tocar el login) ────────────────────────────

RPETracker.prototype.showFullResetModal = function() {
    if (typeof AppAuth !== 'undefined' && AppAuth.isStaff && !AppAuth.isStaff()) return;

    document.getElementById('fullResetOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'fullResetOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:3000;display:flex;align-items:center;justify-content:center;padding:1rem';

    overlay.innerHTML = `
        <div class="clear-confirm-modal">
            <div class="clear-confirm-icon">🧨</div>
            <h2 class="clear-confirm-title">Reset total de la app</h2>
            <p class="clear-confirm-desc">
                Se descargará primero un backup completo con <strong>todo</strong> lo que hay ahora
                (jugadoras, sesiones, wellness, RPE, lesiones, gimnasio y plantillas, tests, GPS,
                disponibilidad, partidos, planificación y notas clínicas).<br><br>
                Después se borrará todo ese contenido. El equipo quedará vacío, listo para empezar
                la temporada desde 0.<br><br>
                <strong>Tu cuenta y las demás cuentas de acceso (staff, fisio, jugadoras) no se tocan</strong>
                — podrás seguir entrando con tu usuario y contraseña de siempre.<br><br>
                Esta acción no se puede deshacer.
            </p>
            <div class="clear-confirm-challenge">
                <span class="clear-challenge-label">Para confirmar, escribe exactamente:</span>
                <span class="clear-challenge-sum">BORRAR TODO</span>
                <input type="text" id="fullResetInput" class="clear-challenge-input"
                    placeholder="Escribe aquí" autocomplete="off">
                <span id="fullResetError" class="clear-challenge-error" style="display:none">No coincide. Escribe exactamente BORRAR TODO</span>
            </div>
            <div class="clear-confirm-actions">
                <button type="button" class="btn-ui" onclick="document.getElementById('fullResetOverlay').remove()">Cancelar</button>
                <button type="button" class="btn-ui btn-ui--danger" id="fullResetConfirmBtn" onclick="window.rpeTracker?._confirmFullReset()">
                    ${Icon.html('trash')}<span class="btn-label">Borrar todo y empezar de 0</span>
                </button>
            </div>
        </div>`;

    document.body.appendChild(overlay);
    setTimeout(() => document.getElementById('fullResetInput')?.focus(), 100);
};

RPETracker.prototype._setFullResetBusy = function(busy) {
    const btn = document.getElementById('fullResetConfirmBtn');
    if (!btn) return;
    btn.disabled = busy;
    const label = btn.querySelector('.btn-label');
    if (label) label.textContent = busy ? 'Borrando…' : 'Borrar todo y empezar de 0';
};

RPETracker.prototype._confirmFullReset = async function() {
    const input = document.getElementById('fullResetInput');
    const errorEl = document.getElementById('fullResetError');
    const given = (input?.value || '').trim().toUpperCase();

    if (given !== 'BORRAR TODO') {
        if (errorEl) errorEl.style.display = 'block';
        if (input) { input.style.borderColor = '#f44336'; input.focus(); }
        return;
    }

    this._setFullResetBusy(true);

    try {
        // 1. Copia completa antes de borrar nada
        const backup = await this._buildBackup('full-reset-backup');
        this._downloadJSON(backup, `RPE_Backup_ResetTotal_${toLocalISODate(new Date())}.json`);

        // 2. Borrado en una sola escritura. 'users' nunca se incluye: son las cuentas de acceso.
        const updates = {};
        BACKUP_NODES.forEach(node => { updates[node] = null; });
        _addChildDeletes(updates, backup.nodes, Object.keys(BACKUP_CHILD_NODES));
        await window.firebaseDB.ref().update(updates);

        // 3. Limpiar también los restos en este dispositivo
        _clearLocalData();
        await _clearPendingWrites();

        document.getElementById('fullResetOverlay')?.remove();
        this.showToast('✅ App reiniciada. Ya puedes añadir tu equipo real.', 'success');
        setTimeout(() => location.reload(), 1500);

    } catch (e) {
        console.error('Error en reset total:', e);
        if (errorEl) {
            errorEl.textContent = 'Error al borrar: ' + (e.message || e);
            errorEl.style.display = 'block';
        }
        this._setFullResetBusy(false);
    }
};

// ─── View past season ─────────────────────────────────────────────────────────

RPETracker.prototype.loadSeasonArchive = function(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            if (!data.players || !data.sessions) { AppAlert.show('❌ Archivo no reconocido'); return; }
            this._showSeasonViewer(data, file.name);
        } catch (err) { AppAlert.show('❌ Error al leer: ' + err.message); }
    };
    reader.readAsText(file);
    event.target.value = '';
};

RPETracker.prototype._showSeasonViewer = function(data, filename) {
    document.getElementById('seasonViewerOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'seasonViewerOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:3000;display:flex;align-items:center;justify-content:center;padding:1rem';

    const exportDate = data.exportDate ? new Date(data.exportDate).toLocaleDateString('es-ES', {day:'numeric',month:'long',year:'numeric'}) : '—';
    const season = data.season || filename.replace('.json','');

    // Stats
    const totalSessions = data.sessions.length;
    const totalPlayers  = data.players.length;
    const avgRPE = totalSessions ? (data.sessions.reduce((s,x)=>s+x.rpe,0)/totalSessions).toFixed(1) : '—';
    const activeInj = (data.injuries||[]).filter(i=>i.status==='active').length;
    const wEntries = (data.wellnessData||[]).length;

    // Per-player summary
    const playerRows = data.players.map(p => {
        const ps = data.sessions.filter(s=>s.playerId===p.id);
        const load = ps.reduce((s,x)=>s+(x.load||x.rpe*(x.duration||60)),0);
        const rpe7 = ps.length ? (ps.reduce((s,x)=>s+x.rpe,0)/ps.length).toFixed(1) : '—';
        const inj = (data.injuries||[]).filter(i=>i.playerId===p.id).length;
        const wCount = (data.wellnessData||[]).filter(w=>w.playerId===p.id).length;
        return `<tr class="sv-player-row">
            <td class="sv-td sv-td--name">${esc(p.name)}${p.number?` <span class="sv-number">#${esc(p.number)}</span>`:''}</td>
            <td class="sv-td sv-td--center">${ps.length}</td>
            <td class="sv-td sv-td--center sv-td--rpe">${rpe7}</td>
            <td class="sv-td sv-td--center">${load.toLocaleString('es-ES')}</td>
            <td class="sv-td sv-td--center">${wCount}</td>
            <td class="sv-td sv-td--center sv-td--inj ${inj>0?'sv-td--inj-active':''}">${inj>0?inj:'—'}</td>
        </tr>`;
    }).join('');

    overlay.innerHTML = `
        <div class="sv-modal">
            <div class="sv-header">
                <div>
                    <div class="sv-title">📅 Temporada archivada</div>
                    <div class="sv-subtitle">${season} · Exportado ${exportDate}</div>
                </div>
                <button class="wb-close" onclick="document.getElementById('seasonViewerOverlay').remove()" aria-label="Cerrar">${Icon.html('x')}</button>
            </div>
            <div class="sv-kpis">
                <div class="sv-kpi"><div class="sv-kpi-num">${totalPlayers}</div><div class="sv-kpi-lbl">Jugadoras</div></div>
                <div class="sv-kpi"><div class="sv-kpi-num">${totalSessions}</div><div class="sv-kpi-lbl">Sesiones</div></div>
                <div class="sv-kpi"><div class="sv-kpi-num">${avgRPE}</div><div class="sv-kpi-lbl">RPE medio</div></div>
                <div class="sv-kpi"><div class="sv-kpi-num">${wEntries}</div><div class="sv-kpi-lbl">Registros wellness</div></div>
                <div class="sv-kpi ${activeInj>0?'sv-kpi--danger':'sv-kpi--ok'}"><div class="sv-kpi-num">${activeInj}</div><div class="sv-kpi-lbl">Lesiones activas</div></div>
            </div>
            <div class="sv-body">
                <table style="width:100%;border-collapse:collapse;font-size:13px">
                    <thead><tr class="sv-thead-row">
                        <th class="sv-th sv-th--left">Jugadora</th>
                        <th class="sv-th">Sesiones</th>
                        <th class="sv-th">RPE med.</th>
                        <th class="sv-th">Carga UA</th>
                        <th class="sv-th">Wellness</th>
                        <th class="sv-th">Lesiones</th>
                    </tr></thead>
                    <tbody>${playerRows}</tbody>
                </table>
            </div>
            <div class="sv-footer">
                <span class="sv-filename">${filename}</span>
                <button type="button" class="btn-ui" onclick="document.getElementById('seasonViewerOverlay').remove()">Cerrar</button>
            </div>
        </div>`;

    document.body.appendChild(overlay);
};

// ─── Helper ───────────────────────────────────────────────────────────────────

RPETracker.prototype._downloadJSON = function(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
};
