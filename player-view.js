// ======================================================================
// PLAYER VIEW — Vista exclusiva para rol 'player' en modo PWA instalada
// Menú principal: Wellness diario | RPE de sesión
//   - Wellness: sueño/fatiga/ánimo/dolor → /wellnessPlayer/{uid}/{date}
//   - RPE: jugadora elige Mañana/Tarde/Partido y valora 1-10 con botones
//          de color → /playerRpeReports/{uid}/{date}/{sessionType}
//     (nodo separado de /sessions del staff: no conocemos la duración,
//      así que no se mezcla con el cálculo de carga de entrenamiento)
// ======================================================================
// Requiere: AppAuth, PlayerI18n, window.firebaseDB (opcional — funciona offline)
// ======================================================================

const PlayerView = (() => {

    // ---- Colores fijos de la escala RPE (no dependen del idioma) ----
    const RPE_COLORS = [
        '', '#22c55e','#4ade80','#86efac','#fde047',
        '#fb923c','#f97316','#ef4444','#dc2626','#b91c1c','#7f1d1d',
    ];

    const RPE_TYPES = [
        { key: 'morning',   icon: '☀️', labelKey: 'rpeTypeMorning' },
        { key: 'afternoon', icon: '🌙', labelKey: 'rpeTypeAfternoon' },
        { key: 'match',     icon: '🏟️', labelKey: 'rpeTypeMatch' },
    ];

    // ---- Estado interno ----
    let _view = 'menu'; // 'menu' | 'wellness' | 'wellnessDone' | 'rpeType' | 'rpeValue' | 'rpeDone'
    let _screenEl = null;
    // Modo vista previa: activado por el staff para ver/testear la pantalla
    // de jugadora sin escribir datos reales en Firebase ni mezclarlos con
    // su propia cuenta. Mientras está activo, todo lo que normalmente
    // usaría el uid real de AppAuth se sustituye por un uid de prueba,
    // y el guardado real hacia Firebase/localStorage queda desactivado.
    let _previewMode = false;
    const DAYS_BACK = 7;   // hasta cuántos días atrás puede responder
    let _wellnessState = _emptyWellness();
    let _rpeState = _emptyRpe();
    // Avisos push (ver push-client.js). null = aún no se ha consultado el estado.
    let _pushState = null;      // 'unconfigured' | 'preview' | 'unsupported' | 'denied' | 'active' | 'ready'
    let _pushBusy = false;
    let _pushMsgKey = '';       // clave i18n de un mensaje bajo el botón (errores)

    // ---- Helpers ----
    function _emptyWellness() { return { date: _today(), sleep: 0, fatigue: 0, mood: 0, pain: 0, period: false, reason: '' }; }
    function _emptyRpe() { return { date: _today(), sessionType: null, value: 0, matchTime: null }; }

    function _minDate() {
        const d = new Date();
        d.setDate(d.getDate() - DAYS_BACK);
        return toLocalISODate(d);
    }

    function _validDate(val) { return val && val >= _minDate() && val <= _today() ? val : _today(); }

    function _today() {
        return toLocalISODate(new Date());
    }

    // uid a usar en todas las lecturas/escrituras de esta pantalla. En modo
    // vista previa se usa uno de prueba, aislado de cualquier jugadora real.
    function _getUid() {
        return _previewMode ? '__preview__' : AppAuth._currentUser?.uid;
    }

    function _esc(str) {
        return String(str)
            .replace(/&/g,'&amp;')
            .replace(/</g,'&lt;')
            .replace(/>/g,'&gt;')
            .replace(/"/g,'&quot;')
            .replace(/'/g,'&#39;');
    }

    function _allWellnessAnswered() {
        return _wellnessState.sleep > 0
            && _wellnessState.fatigue > 0
            && _wellnessState.mood > 0
            && _wellnessState.pain > 0;
    }

    function _fmtDate(iso) {
        const [y, m, d] = iso.split('-');
        return new Date(y, m - 1, d).toLocaleDateString(PlayerI18n.t('dateLocale'), {
            weekday: 'long', day: 'numeric', month: 'long',
        });
    }

    // ---- Persistencia ----
    // Cada envío se guarda primero en el móvil y solo sale de la cola cuando la nube lo confirma.
    // Sin cobertura Firebase no da error: la escritura se queda esperando, por eso hay tiempo límite.
    const QUEUE_KEY = 'pv_offline_q';
    const SEND_TIMEOUT_MS = 8000;
    let _draining = false;
    let _watching = false;
    let _rejectedNotice = false;

    function _withTimeout(promise, ms) {
        let timer;
        const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); });
        return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
    }

    const _isRejection = e => /permission[_ ]denied/i.test((e && (e.code || e.message)) || '');

    async function _getLinkedPlayerId(uid) {
        if (!window.firebaseDB) return null;
        const key = 'pv_player_' + uid;
        try {
            const snap = await _withTimeout(window.firebaseDB.ref('users/' + uid + '/playerId').once('value'), 3000);
            if (snap.val()) localStorage.setItem(key, snap.val());
            return snap.val() || null;
        } catch (_) { return localStorage.getItem(key); /* sin conexión: el último conocido */ }
    }

    function _readQueue() {
        try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); }
        catch (_) { return []; }
    }

    function _isPending(path) {
        return _readQueue().some(item => item.path === path);
    }

    // Un envío por ruta: el más nuevo sustituye al anterior
    function _queue(path, data) {
        const q = _readQueue().filter(item => item.path !== path);
        q.push({ path, data, queued: Date.now() });
        localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
    }

    // Quita solo ese envío: si mientras tanto hay uno más nuevo en la misma ruta, se conserva
    function _dequeue(path, data) {
        const sent = JSON.stringify(data);
        const q = _readQueue().filter(item => !(item.path === path && JSON.stringify(item.data) === sent));
        localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
    }

    async function _alreadySaved(path, data) {
        try {
            const saved = (await _withTimeout(window.firebaseDB.ref(path).once('value'), 3000)).val();
            return !!saved && saved.ts === data.ts;
        } catch (_) { return false; }
    }

    // Devuelve 'sent' o 'pending'. Lanza error si la nube rechaza el envío.
    async function _send(path, data) {
        if (!window.firebaseDB) return 'pending';
        const write = window.firebaseDB.ref(path).set(data);
        write.then(() => { _dequeue(path, data); _refreshStatus(); }, () => {}); // puede llegar tarde
        try {
            await _withTimeout(write, SEND_TIMEOUT_MS);
            _dequeue(path, data);
            return 'sent';
        } catch (e) {
            if (!_isRejection(e)) return 'pending';
            _dequeue(path, data);
            // Solo se puede crear: un reintento de algo que ya llegó se rechaza, pero está guardado
            if (await _alreadySaved(path, data)) return 'sent';
            localStorage.removeItem('pv_player_' + _getUid());
            throw Object.assign(new Error('rejected'), { rejected: true });
        }
    }

    async function _writeToFirebase(path, entry) {
        if (_previewMode) {
            // Modo vista previa: no se escribe nada real. Se simula un
            // pequeño delay para que el flujo (spinner, confirmación) se
            // sienta igual que en producción.
            await new Promise(resolve => setTimeout(resolve, 300));
            return;
        }
        _queue(path, entry);
        await _send(path, entry);
    }

    // Un envío rechazado deja de contar como respondido, para que pueda repetirlo
    function _forgetAnswer(path) {
        const [node, uid, date, type] = path.split('/');
        const key = node === 'wellnessPlayer' ? 'pv_wellness' : 'pv_rpe';
        const stored = JSON.parse(localStorage.getItem(key) || '{}');
        if (!stored[uid] || !stored[uid][date]) return;
        if (type) delete stored[uid][date][type]; else delete stored[uid][date];
        localStorage.setItem(key, JSON.stringify(stored));
    }

    // Repinta solo las pantallas de estado; nunca un formulario a medias
    function _refreshStatus() {
        if (_view === 'menu' || _view === 'rpeType') _render();
        else if (_view === 'wellnessDone') _renderWellnessDone(false);
        else if (_view === 'rpeDone') _renderRpeDone(false);
    }

    // Reintenta lo pendiente de ESTA cuenta (al abrir la pantalla y al recuperar la conexión)
    async function _drainQueue() {
        const uid = _getUid();
        if (_draining || _previewMode || !uid || !window.firebaseDB) return;
        _draining = true;
        try {
            for (const item of _readQueue().filter(i => i.path.split('/')[1] === uid)) {
                try {
                    if (await _send(item.path, item.data) === 'pending') break;
                } catch (_) {
                    _forgetAnswer(item.path);
                    _rejectedNotice = true;
                }
            }
        } finally {
            _draining = false;
            _refreshStatus();
        }
    }

    function _watchConnection() {
        if (_watching || !window.firebaseDB) return;
        _watching = true;
        window.firebaseDB.ref('.info/connected').on('value', snap => { if (snap.val() === true) _drainQueue(); });
    }

    async function _saveWellness() {
        if (_previewMode) {
            // Sandbox puro: no se lee ni se escribe nada real, solo se
            // simula el tiempo de guardado para que el flujo se sienta igual.
            await new Promise(resolve => setTimeout(resolve, 300));
            return;
        }
        const uid = _getUid();
        if (!uid) throw new Error('Usuario no autenticado');
        const playerId = await _getLinkedPlayerId(uid);

        const entry = {
            uid, date: _wellnessState.date,
            sleep: _wellnessState.sleep, fatigue: _wellnessState.fatigue,
            mood: _wellnessState.mood, pain: _wellnessState.pain,
            ts: new Date().toISOString(),
        };
        // Solo se guarda cuando está marcado; sin marca = no tiene la regla
        if (_wellnessState.period) entry.period = true;
        const reason = _wellnessState.date < _today() ? _wellnessState.reason.trim() : '';
        if (reason) entry.reason = reason.slice(0, 200);
        if (playerId) entry.playerId = playerId;

        await _writeToFirebase(`wellnessPlayer/${uid}/${_wellnessState.date}`, entry);

        const stored = JSON.parse(localStorage.getItem('pv_wellness') || '{}');
        if (!stored[uid]) stored[uid] = {};
        stored[uid][_wellnessState.date] = entry;
        localStorage.setItem('pv_wellness', JSON.stringify(stored));
    }

    async function _saveRpe() {
        if (_previewMode) {
            await new Promise(resolve => setTimeout(resolve, 300));
            return;
        }
        const uid = _getUid();
        if (!uid) throw new Error('Usuario no autenticado');
        const playerId = await _getLinkedPlayerId(uid);
        const date = _rpeState.date;
        const sessionType = _rpeState.sessionType;

        const entry = {
            uid, date, sessionType, rpe: _rpeState.value,
            ts: new Date().toISOString(),
        };
        if (playerId) entry.playerId = playerId;
        if (sessionType === 'match') entry.timeOfDay = _rpeState.matchTime;

        await _writeToFirebase(`playerRpeReports/${uid}/${date}/${sessionType}`, entry);

        const stored = JSON.parse(localStorage.getItem('pv_rpe') || '{}');
        if (!stored[uid]) stored[uid] = {};
        if (!stored[uid][date]) stored[uid][date] = {};
        stored[uid][date][sessionType] = entry;
        localStorage.setItem('pv_rpe', JSON.stringify(stored));
    }

    function _hasAnsweredWellness(date) {
        const uid = _getUid();
        if (!uid) return false;
        const stored = JSON.parse(localStorage.getItem('pv_wellness') || '{}');
        return !!(stored[uid] && stored[uid][date]);
    }

    function _hasAnsweredRpe(date, sessionType) {
        const uid = _getUid();
        if (!uid) return false;
        const stored = JSON.parse(localStorage.getItem('pv_rpe') || '{}');
        return !!(stored[uid] && stored[uid][date] && stored[uid][date][sessionType]);
    }

    function _showInlineError(anchorBtn, msg) {
        const errEl = document.getElementById('pv-error-msg');
        if (errEl) { errEl.textContent = msg; return; }
        const p = document.createElement('p');
        p.id = 'pv-error-msg';
        p.className = 'pv-error';
        p.textContent = msg;
        if (anchorBtn && anchorBtn.parentNode) anchorBtn.parentNode.insertBefore(p, anchorBtn);
    }

    // ---- Render: piezas reutilizables ----
    function _shell(inner) {
        const name = _previewMode
            ? 'Vista previa (staff)'
            : (AppAuth._currentUser?.displayName || PlayerI18n.t('pvDefaultName'));
        const exitBtn = _previewMode
            ? `<button type="button" class="pv-logout" onclick="PlayerView.exitPreview()">${Icon.html('arrow-left')}<span>Volver al panel de staff</span></button>`
            : `<button type="button" class="pv-logout" onclick="PlayerView._onLogout()">${Icon.html('logout')}<span>${_esc(PlayerI18n.t('pvLogout'))}</span></button>`;
        return `
        <div class="pv-container">
            ${_previewMode ? `<div class="pv-preview-banner">${Icon.html('eye')}<span>Vista previa — nada de lo que hagas aquí se guarda de verdad</span></div>` : ''}
            <div class="pv-lang-row">${PlayerI18n.toggleHTML('PlayerView._onLangChange')}</div>
            ${_view !== 'menu' ? '' : `<div class="pv-header">
                <div class="pv-logo"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#ffffff" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="1.5" x2="14" y2="1.5" stroke-width="1.6"/><line x1="12" y1="1.5" x2="12" y2="4" stroke-width="1.6"/><line x1="18.5" y1="4.5" x2="20" y2="3" stroke-width="1.4"/><circle cx="12" cy="13" r="9.5" stroke-width="1.4"/><polyline points="6,13 8.3,13 9.5,9.5 11,16.5 12.3,11 13.3,13 18,13" stroke-width="1.4"/></svg></div>
                <h1 class="pv-title">${_esc(PlayerI18n.t('pvGreeting'))} ${_esc(name)}!</h1>
                <p class="pv-subtitle">${_fmtDate(_today())}</p>
            </div>`}
            ${inner}
            ${exitBtn}
        </div>`;
    }

    function _backButton(action) {
        return `<button type="button" class="pv-back-btn" onclick="${action}">${Icon.html('arrow-left')}<span>${_esc(PlayerI18n.t('backBtn'))}</span></button>`;
    }

    function _renderWellnessButtons() {
        const meta = PlayerI18n.wellnessMeta();
        return Object.entries(meta).map(([key, m]) => {
            const selected = _wellnessState[key];
            return `
            <div class="pv-question">
                <div class="pv-q-label">${m.icon} ${_esc(m.label)}</div>
                <div class="pv-scale">
                    ${[1,2,3,4,5].map(v => `
                        <button
                            class="pv-scale-btn${selected === v ? ' selected' : ''}"
                            onclick="PlayerView._onWellness('${key}', ${v})"
                            aria-label="${_esc(m.subs[v-1])}, ${v}"
                            aria-pressed="${selected === v}"
                        >
                            <span class="pv-scale-num">${v}</span>
                            <span class="pv-scale-lbl">${_esc(m.subs[v-1])}</span>
                        </button>`).join('')}
                </div>
            </div>`;
        }).join('');
    }

    // Casilla opcional: se marca mientras dure la regla; al terminar, no se marca nada.
    function _renderPeriodToggle() {
        const on = _wellnessState.period;
        return `
        <div class="pv-question">
            <div class="pv-q-label">${_esc(PlayerI18n.t('pvPeriodLabel'))}</div>
            <button type="button" id="pv-period-btn"
                class="pv-period-btn${on ? ' selected' : ''}"
                aria-pressed="${on}"
                onclick="PlayerView._onPeriod()">
                ${_esc(PlayerI18n.t('pvPeriodYes'))}
            </button>
            <div class="pv-period-hint">${_esc(PlayerI18n.t('pvPeriodHint'))}</div>
        </div>`;
    }

    function _renderDateField(value, handler) {
        return `
        <div class="pv-date-row">
            <label class="pv-date-label" for="pv-date-input">${_esc(PlayerI18n.t('pvDateLabel'))}</label>
            <input type="date" id="pv-date-input" class="pv-date-input"
                value="${_esc(value)}" min="${_esc(_minDate())}" max="${_esc(_today())}"
                onchange="PlayerView.${handler}(this.value)">
        </div>`;
    }

    function _renderReasonField() {
        return `
        <label class="pv-date-label pv-reason-label" for="pv-reason-input">${_esc(PlayerI18n.t('pvReasonLabel'))}</label>
        <input type="text" id="pv-reason-input" class="pv-date-input pv-reason-input" maxlength="200"
            value="${_esc(_wellnessState.reason)}" oninput="PlayerView._onReason(this.value)">
        <p class="pv-hint">${_esc(PlayerI18n.t('pvLateHint'))}</p>`;
    }

    // ---- Render: pantallas ----
    function _render() {
        if (!_screenEl) return;
        switch (_view) {
            case 'wellness':    return _renderWellnessForm();
            case 'wellnessDone': return _renderWellnessDone(false);
            case 'rpeType':     return _renderRpeTypeSelect();
            case 'rpeValue':    return _renderRpeValueSelect();
            case 'rpeDone':     return _renderRpeDone();
            case 'menu':
            default:            return _renderMenu();
        }
    }

    // Tarjeta "Avisos": permite activar/desactivar los recordatorios en este móvil.
    // No se pinta nada hasta conocer el estado ni si falta la clave VAPID.
    function _renderPushCard() {
        if (!_pushState || _pushState === 'unconfigured') return '';
        const t = k => _esc(PlayerI18n.t(k));
        let body = '';
        if (_pushBusy) {
            body = `<div class="pv-push-status">${t('pvPushWorking')}</div>`;
        } else if (_pushState === 'active') {
            body = `<div class="pv-push-status ok">${t('pvPushActive')}</div>
                    <button type="button" class="pv-push-link" onclick="PlayerView._onDisablePush()">${t('pvPushDisable')}</button>`;
        } else if (_pushState === 'ready') {
            body = `<button type="button" class="btn-ui btn-ui--primary" onclick="PlayerView._onEnablePush()">${t('pvPushEnable')}</button>`;
        } else if (_pushState === 'denied') {
            body = `<div class="pv-push-status warn">${t('pvPushDenied')}</div>`;
        } else if (_pushState === 'unsupported') {
            body = `<div class="pv-push-status warn">${t('pvPushUnsupported')}</div>`;
        } else if (_pushState === 'preview') {
            body = `<div class="pv-push-status">${t('pvPushPreview')}</div>`;
        }
        const msg = _pushMsgKey ? `<div class="pv-push-msg">${t(_pushMsgKey)}</div>` : '';
        return `
        <div class="pv-push-card" id="pv-push-card">
            <div class="pv-push-title">${t('pvPushTitle')}</div>
            <div class="pv-push-desc">${t('pvPushDesc')}</div>
            ${body}${msg}
            <div class="pv-push-privacy">${t('pvPushPrivacy')}</div>
        </div>`;
    }

    function _renderMenu() {
        const wellnessDone = _hasAnsweredWellness(_today());
        const wellnessMark = _isPending(`wellnessPlayer/${_getUid()}/${_today()}`) ? '⏳' : '✅';
        const notice = _rejectedNotice ? `<p class="pv-error" role="alert">${_esc(PlayerI18n.t('pvRejected'))}</p>` : '';
        const sent = RPE_TYPES.filter(t => _hasAnsweredRpe(_today(), t.key));
        const sentLine = sent.length
            ? `<small class="pv-menu-sent">${sent.map(t => `${_isPending(`playerRpeReports/${_getUid()}/${_today()}/${t.key}`) ? '⏳' : '✅'} ${_esc(PlayerI18n.t(t.labelKey))}`).join(' · ')}</small>`
            : '';
        _screenEl.innerHTML = _shell(`
            ${notice}
            <button class="pv-menu-btn${wellnessDone ? ' done' : ''}" onclick="PlayerView._goWellness()">
                <span><span class="pv-menu-btn-icon">🧘</span>${_esc(PlayerI18n.t('menuWellnessBtn'))}</span>
                ${wellnessDone ? `<span class="pv-menu-btn-check">${wellnessMark}</span>` : ''}
            </button>
            <button class="pv-menu-btn" onclick="PlayerView._goRpeType()">
                <span><span class="pv-menu-btn-icon">🏃</span>${_esc(PlayerI18n.t('menuRpeBtn'))}${sentLine}</span>
            </button>
            ${_renderPushCard()}
        `);
    }

    function _missingWellnessText() {
        const n = ['sleep', 'fatigue', 'mood', 'pain'].filter(k => !_wellnessState[k]).length;
        if (!n) return '';
        return n === 1 ? PlayerI18n.t('pvMissingOne') : PlayerI18n.t('pvMissingMany').replace('{n}', n);
    }

    function _renderWellnessForm() {
        const date = _wellnessState.date;
        const body = _hasAnsweredWellness(date)
            ? `<p class="pv-hint">${_esc(PlayerI18n.t(_isPending(`wellnessPlayer/${_getUid()}/${date}`) ? 'pvPendingTitle' : 'pvSentDay'))}</p>`
            : `${_renderWellnessButtons()}
                ${_renderPeriodToggle()}
                ${date < _today() ? _renderReasonField() : ''}
                <button type="button" class="btn-ui btn-ui--primary btn-ui--lg" id="pv-submit-btn"
                    onclick="PlayerView._onSubmitWellness()" ${_allWellnessAnswered() ? '' : 'disabled'}
                ><span class="btn-label">${_esc(PlayerI18n.t('pvSubmit'))}</span></button>
                <p class="pv-hint" id="pv-missing" aria-live="polite">${_esc(_missingWellnessText())}</p>`;
        _screenEl.innerHTML = _shell(`
            ${_backButton('PlayerView._goMenu()')}
            <div id="pv-step-form">
                ${_renderDateField(date, '_onDate')}
                ${body}
            </div>
        `);
    }

    function _renderWellnessDone(justSubmitted) {
        const anim = justSubmitted ? ' pv-anim' : '';   // solo se anima justo al enviar, no al reabrir la pantalla
        const pending = _isPending(`wellnessPlayer/${_getUid()}/${justSubmitted ? _wellnessState.date : _today()}`);
        const title = pending ? 'pvPendingTitle' : justSubmitted ? 'pvDoneTitle' : 'pvAlreadyTitle';
        const sub = pending ? 'pvPendingSub' : justSubmitted ? 'pvDoneSub' : 'pvAlreadySub';
        _screenEl.innerHTML = _shell(`
            ${_backButton('PlayerView._goMenu()')}
            <div class="pv-done-icon${anim}">${pending ? '⏳' : '✅'}</div>
            <h2 class="pv-done-title${anim}">${_esc(PlayerI18n.t(title))}</h2>
            <p class="pv-done-sub${anim}">${PlayerI18n.t(sub)}</p>
        `);
    }

    function _renderRpeTypeSelect() {
        const rows = RPE_TYPES.map(t => {
            const done = _hasAnsweredRpe(_rpeState.date, t.key);
            const mark = _isPending(`playerRpeReports/${_getUid()}/${_rpeState.date}/${t.key}`) ? '⏳' : '✅';
            return `
            <button class="pv-type-btn${done ? ' done' : ''}" ${done ? 'disabled' : ''} onclick="PlayerView._selectRpeType('${t.key}')">
                <span>${t.icon} ${_esc(PlayerI18n.t(t.labelKey))}</span>
                ${done ? `<span class="pv-menu-btn-check">${mark}</span>` : ''}
            </button>`;
        }).join('');
        _screenEl.innerHTML = _shell(`
            ${_backButton('PlayerView._goMenu()')}
            ${_renderDateField(_rpeState.date, '_onRpeDate')}
            <div class="pv-question">
                <div class="pv-q-label">${_esc(PlayerI18n.t('rpeSelectTypeTitle'))}</div>
                <div class="pv-type-row">${rows}</div>
            </div>
        `);
    }

    function _rpeReady() {
        return _rpeState.value > 0 && (_rpeState.sessionType !== 'match' || !!_rpeState.matchTime);
    }

    function _renderMatchTime() {
        if (_rpeState.sessionType !== 'match') return '';
        const buttons = RPE_TYPES.filter(t => t.key !== 'match').map(t => {
            const on = _rpeState.matchTime === t.key;
            return `<button type="button" class="pv-time-btn${on ? ' selected' : ''}" aria-pressed="${on}"
                onclick="PlayerView._onMatchTime('${t.key}')">${t.icon} ${_esc(PlayerI18n.t(t.labelKey))}</button>`;
        }).join('');
        return `
            <div class="pv-question">
                <div class="pv-q-label">${_esc(PlayerI18n.t('pvMatchTime'))}</div>
                <div class="pv-time-row">${buttons}</div>
            </div>`;
    }

    function _renderRpeValueSelect() {
        const v = _rpeState.value;
        const labels = PlayerI18n.rpeLabels();
        const desc = v > 0 ? `${v} — ${labels[v]}` : PlayerI18n.t('pvRpeMove');
        const type = RPE_TYPES.find(t => t.key === _rpeState.sessionType) || RPE_TYPES[0];
        const missing = _rpeState.sessionType === 'match' && !_rpeState.matchTime ? PlayerI18n.t('pvPickTime')
            : v > 0 ? '' : PlayerI18n.t('pvRpeMove');
        // El color de la escala va en borde y fondo; el número usa un color legible sobre cada uno
        const grid = [1,2,3,4,5,6,7,8,9,10].map(n => {
            const c = RPE_COLORS[n];
            const style = n === v
                ? `background:${c};border-color:${c};color:${n >= 8 ? '#fff' : '#111'}`
                : `border-color:${c}`;
            return `<button class="pv-rpe-btn${n === v ? ' selected' : ''}" style="${style}" aria-pressed="${n === v}" onclick="PlayerView._onRpeValue(${n})">${n}</button>`;
        }).join('');
        _screenEl.innerHTML = _shell(`
            ${_backButton('PlayerView._goRpeType()')}
            <h2 class="pv-session-title">${type.icon} ${_esc(PlayerI18n.t(type.labelKey))} · ${_esc(_fmtDate(_rpeState.date))}</h2>
            ${_renderMatchTime()}
            <div class="pv-question">
                <div class="pv-q-label">${_esc(PlayerI18n.t('pvRpeLabel'))}</div>
                <div class="pv-q-sub">${_esc(PlayerI18n.t('rpeSelectValueSub'))}</div>
                <div class="pv-rpe-grid">${grid}</div>
                <div class="pv-rpe-desc">${_esc(desc)}</div>
            </div>
            <button type="button" class="btn-ui btn-ui--primary btn-ui--lg" id="pv-rpe-submit-btn"
                onclick="PlayerView._onSubmitRpe()" ${_rpeReady() ? '' : 'disabled'}
            ><span class="btn-label">${_esc(PlayerI18n.t('rpeSubmit'))}</span></button>
            <p class="pv-hint" aria-live="polite">${_esc(missing)}</p>
        `);
    }

    function _renderRpeDone(justSubmitted) {
        const anim = justSubmitted ? ' pv-anim' : '';   // solo se anima justo al enviar (un cambio de idioma repinta sin animar)
        const pending = _isPending(`playerRpeReports/${_getUid()}/${_rpeState.date}/${_rpeState.sessionType}`);
        _screenEl.innerHTML = _shell(`
            <div class="pv-done-icon${anim}">${pending ? '⏳' : '✅'}</div>
            <h2 class="pv-done-title${anim}">${_esc(PlayerI18n.t(pending ? 'pvPendingTitle' : 'pvDoneTitle'))}</h2>
            <p class="pv-done-sub${anim}">${PlayerI18n.t(pending ? 'pvPendingSub' : 'pvDoneSub')}</p>
            <button class="pv-menu-btn" style="margin-top:1rem" onclick="PlayerView._goMenu()">
                ${_esc(PlayerI18n.t('backToMenuBtn'))}
            </button>
        `);
    }

    // Comprueba en Firebase si hoy ya se registró wellness/RPE (evita que
    // responder desde un dispositivo y luego abrir la app en otro el mismo
    // día deje ver el formulario como si no se hubiera respondido).
    async function _syncDayStatus(date) {
        const uid = _getUid();
        if (!uid || !window.firebaseDB) return;
        const today = date;

        try {
            const [wellSnap, rpeSnap] = await Promise.all([
                window.firebaseDB.ref(`wellnessPlayer/${uid}/${today}`).once('value'),
                window.firebaseDB.ref(`playerRpeReports/${uid}/${today}`).once('value'),
            ]);

            let changed = false;

            if (wellSnap.exists()) {
                const stored = JSON.parse(localStorage.getItem('pv_wellness') || '{}');
                if (!stored[uid]) stored[uid] = {};
                if (!stored[uid][today]) { stored[uid][today] = wellSnap.val(); changed = true; }
                localStorage.setItem('pv_wellness', JSON.stringify(stored));
            }

            if (rpeSnap.exists()) {
                const stored = JSON.parse(localStorage.getItem('pv_rpe') || '{}');
                if (!stored[uid]) stored[uid] = {};
                const remote = rpeSnap.val() || {};
                if (!stored[uid][today]) stored[uid][today] = {};
                for (const sessionType of Object.keys(remote)) {
                    if (!stored[uid][today][sessionType]) {
                        stored[uid][today][sessionType] = remote[sessionType];
                        changed = true;
                    }
                }
                localStorage.setItem('pv_rpe', JSON.stringify(stored));
            }

            // Solo repintamos si seguimos en una pantalla afectada por el
            // estado "ya respondido", para no interrumpir un formulario que
            // la jugadora esté rellenando ahora mismo.
            if (changed && (_view === 'menu' || _view === 'rpeType' || _view === 'wellness')) {
                _render();
            }
        } catch (_) {
            // Sin conexión o error puntual: nos quedamos con el estado local.
        }
    }

    // ---- Pantalla principal ----
    function show() {
        document.getElementById('app').style.display = 'none';

        const existing = document.getElementById('player-view-screen');
        if (existing) existing.remove();

        _wellnessState = _emptyWellness();
        _rpeState = _emptyRpe();
        _view = 'menu';

        _screenEl = document.createElement('div');
        _screenEl.id = 'player-view-screen';
        document.body.appendChild(_screenEl);

        _rejectedNotice = false;
        _render();
        _watchConnection();
        _drainQueue();
        _syncDayStatus(_today());
        _initPush();
    }

    // Vista previa para el staff: igual que show(), pero en modo aislado
    // (sin escritura real, uid de prueba). No se llama a _drainQueue()
    // porque no debe intentar sincronizar nada real al entrar.
    function showPreview() {
        _previewMode = true;
        document.getElementById('app').style.display = 'none';

        const existing = document.getElementById('player-view-screen');
        if (existing) existing.remove();

        _wellnessState = _emptyWellness();
        _rpeState = _emptyRpe();
        _view = 'menu';

        _screenEl = document.createElement('div');
        _screenEl.id = 'player-view-screen';
        document.body.appendChild(_screenEl);

        _render();
        _initPush();
    }

    // Vuelve al panel de staff y desactiva el modo vista previa.
    function exitPreview() {
        _previewMode = false;
        document.getElementById('player-view-screen')?.remove();
        document.getElementById('app').style.display = '';
    }

    // ---- Navegación ----
    // Fundido breve al NAVEGAR entre pantallas. Solo lo llaman las funciones _go*/_select*:
    // _render() también repinta por datos de Firebase o por cambio de idioma y ahí NO debe animar.
    function _animateScreen() {
        const container = _screenEl && _screenEl.firstElementChild;
        if (container) container.classList.add('pv-screen-in');
    }
    function _goMenu() {
        _view = 'menu';
        _rpeState = _emptyRpe();
        _render();
        _animateScreen();
    }
    function _goWellness() {
        _wellnessState = _emptyWellness();
        _view = 'wellness'; _render(); _animateScreen();
        if (typeof AppVersion !== 'undefined') AppVersion.check();
    }
    function _goRpeType()  { _view = 'rpeType'; _render(); _animateScreen(); }
    function _selectRpeType(type) {
        _rpeState.sessionType = type;
        _rpeState.value = 0;
        _rpeState.matchTime = null;
        _view = 'rpeValue';
        _render();
        _animateScreen();
    }

    // ---- Handlers de formulario ----
    function _onWellness(key, val) {
        _wellnessState[key] = val;
        document.querySelectorAll(`.pv-scale-btn[onclick*="'${key}'"]`).forEach(btn => {
            const btnVal = parseInt(btn.querySelector('.pv-scale-num').textContent, 10);
            btn.classList.toggle('selected', btnVal === val);
            btn.setAttribute('aria-pressed', btnVal === val ? 'true' : 'false');
        });
        const btn = document.getElementById('pv-submit-btn');
        if (btn) btn.disabled = !_allWellnessAnswered();
        const missing = document.getElementById('pv-missing');
        if (missing) missing.textContent = _missingWellnessText();
    }

    // ---- Avisos push ----
    // Consulta el estado y, en la pantalla real (no en vista previa), vuelve a guardar la
    // suscripción si existe o limpia el 🔔 si ya no es válida.
    async function _initPush() {
        if (typeof PushClient === 'undefined') return;
        try {
            // La jugadora no pasa por RPETracker (que es quien registra el service worker en staff):
            // se registra aquí, ANTES de consultar el estado. En la vista previa el staff ya lo tiene.
            if (!_previewMode) await PushClient.registerServiceWorker();
            _pushState = await PushClient.getState({ preview: _previewMode });
            if (_view === 'menu') _render();
            if (!_previewMode) await PushClient.syncOnOpen(_getUid(), window.firebaseDB);
        } catch (_) { /* los avisos son opcionales: nunca deben romper la pantalla */ }
    }

    // OJO: PushClient.enable() se llama ANTES de repintar y sin ningún await previo.
    // iOS solo muestra el permiso de notificaciones dentro del gesto de la jugadora.
    function _onEnablePush() {
        if (_pushBusy || _previewMode || typeof PushClient === 'undefined') return;
        _pushBusy = true;
        _pushMsgKey = '';
        const p = PushClient.enable(_getUid(), window.firebaseDB);
        if (_view === 'menu') _render();
        p.then(r => {
            _pushBusy = false;
            if (r.ok) {
                _pushState = 'active';
            } else if (r.reason === 'denied') {
                _pushState = 'denied';
            } else if (r.reason === 'save') {
                _pushState = 'active';   // el móvil quedó suscrito; se reintentará el guardado al abrir
                _pushMsgKey = 'pvPushErrSave';
            } else if (r.reason === 'unsupported') {
                _pushState = 'unsupported';
            } else {
                _pushMsgKey = r.reason === 'dismissed' ? 'pvPushErrDismissed'
                            : r.reason === 'sw'        ? 'pvPushErrSw'
                            :                            'pvPushErrGeneric';
            }
            if (_view === 'menu') _render();
        }).catch(() => {
            _pushBusy = false;
            _pushMsgKey = 'pvPushErrGeneric';
            if (_view === 'menu') _render();
        });
    }

    async function _onDisablePush() {
        if (_pushBusy || _previewMode || typeof PushClient === 'undefined') return;
        _pushBusy = true;
        _pushMsgKey = '';
        if (_view === 'menu') _render();
        try {
            const r = await PushClient.disable(_getUid(), window.firebaseDB);
            if (r.ok) _pushState = 'ready'; else _pushMsgKey = 'pvPushErrGeneric';
        } catch (_) {
            _pushMsgKey = 'pvPushErrGeneric';
        }
        _pushBusy = false;
        if (_view === 'menu') _render();
    }

    function _onReason(val) { _wellnessState.reason = val; }

    function _onPeriod() {
        _wellnessState.period = !_wellnessState.period;
        const btn = document.getElementById('pv-period-btn');
        if (btn) {
            btn.classList.toggle('selected', _wellnessState.period);
            btn.setAttribute('aria-pressed', _wellnessState.period ? 'true' : 'false');
        }
    }

    function _onDate(val) {
        _wellnessState.date = _validDate(val);
        _render();
        _syncDayStatus(_wellnessState.date);
    }

    function _onRpeDate(val) {
        _rpeState.date = _validDate(val);
        _render();
        _syncDayStatus(_rpeState.date);
    }

    function _onMatchTime(time) {
        _rpeState.matchTime = time;
        _renderRpeValueSelect();
    }

    function _onLogout() {
        AppConfirm.show({
            title: PlayerI18n.t('pvLogoutTitle'), message: PlayerI18n.t('pvLogoutMsg'),
            confirmText: PlayerI18n.t('pvLogout'), cancelText: PlayerI18n.t('pvCancel'), danger: true,
        }).then(ok => { if (ok) AppAuth.logout(); });
    }

    function _onRpeValue(n) {
        _rpeState.value = n;
        _renderRpeValueSelect();
    }

    /** Cambia el idioma y vuelve a pintar la pantalla actual conservando las respuestas ya dadas */
    function _onLangChange(lang) {
        PlayerI18n.setLang(lang);
        _render();
    }

    /** Bloquea/desbloquea un botón de envío cambiando solo su .btn-label (idleKey = clave i18n del texto en reposo) */
    function _setSubmitBusy(btn, busy, idleKey) {
        if (!btn) return;
        btn.disabled = busy;
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = PlayerI18n.t(busy ? 'pvSaving' : idleKey);
    }

    async function _onSubmitWellness() {
        if (!_allWellnessAnswered()) return;
        const btn = document.getElementById('pv-submit-btn');
        _setSubmitBusy(btn, true, 'pvSubmit');
        try {
            await _saveWellness();
            _view = 'wellnessDone';
            _renderWellnessDone(true);
        } catch (e) {
            _setSubmitBusy(btn, false, 'pvSubmit');
            _showInlineError(btn, PlayerI18n.t(e.rejected ? 'pvRejected' : 'pvErrorSave'));
        }
    }

    async function _onSubmitRpe() {
        if (!_rpeReady()) return;
        const btn = document.getElementById('pv-rpe-submit-btn');
        _setSubmitBusy(btn, true, 'rpeSubmit');
        try {
            await _saveRpe();
            _view = 'rpeDone';
            _renderRpeDone(true);
        } catch (e) {
            _setSubmitBusy(btn, false, 'rpeSubmit');
            _showInlineError(btn, PlayerI18n.t(e.rejected ? 'pvRejected' : 'pvErrorSave'));
        }
    }

    // ---- API pública ----
    return {
        show,
        showPreview,
        exitPreview,
        _onWellness,
        _onPeriod,
        _onEnablePush,
        _onDisablePush,
        _onDate,
        _onRpeDate,
        _onReason,
        _onMatchTime,
        _onLogout,
        _onRpeValue,
        _onSubmitWellness,
        _onSubmitRpe,
        _onLangChange,
        _goMenu,
        _goWellness,
        _goRpeType,
        _selectRpeType,
        _drainQueue,
    };

})();
