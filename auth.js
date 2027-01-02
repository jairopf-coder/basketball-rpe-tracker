// ========== SISTEMA DE AUTENTICACIÓN — Firebase Auth ==========
// Roles: 'staff' (cuerpo técnico), 'fisio' (fisioterapeuta), 'player' (jugadora)
// Los roles se almacenan en /users/{uid}/role en Realtime Database.
// sessionStorage.appRole se sincroniza tras login para compatibilidad con el resto del código.

const AppAuth = {

    // ---- Estado interno ----
    _currentUser: null,   // firebase.User
    _currentRole: null,   // 'staff' | 'fisio' | 'player'

    // ---- API pública (compatibilidad con código existente) ----
    getRole()   { return this._currentRole || sessionStorage.getItem('appRole'); },
    isStaff()   { return this.getRole() === 'staff'; },
    isFisio()   { return this.getRole() === 'fisio'; },
    isPlayer()  { return this.getRole() === 'player'; },
    isStaffOrFisio() { return this.isStaff() || this.isFisio(); },

    logout() {
        // Detener reminder antes de limpiar sesión
        if (window.WellnessReminder) WellnessReminder.stop();
        const auth = window.firebaseAuth;
        if (auth) {
            auth.signOut().catch(() => {});
        }
        sessionStorage.removeItem('appRole');
        this._currentUser = null;
        this._currentRole = null;
        location.reload();
    },

    // ---- Leer rol desde /users/{uid}/role ----
    async _fetchRole(uid) {
        try {
            const snap = await window.firebaseDB.ref(`users/${uid}/role`).once('value');
            return snap.val(); // 'staff' | 'fisio' | 'player' | null
        } catch (e) {
            console.error('Error fetching role:', e);
            return null;
        }
    },

    // ---- Guardar rol en /users/{uid} (solo staff puede hacer esto) ----
    async _writeUserRecord(uid, email, role, displayName) {
        await window.firebaseDB.ref(`users/${uid}`).set({ email, role, displayName, createdAt: Date.now() });
    },

    // ---- Plataforma / PWA ----
    _platform() {
        const ua = navigator.userAgent;
        if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
        if (/android/i.test(ua)) return 'android';
        return 'desktop';
    },

    _isInstalledPWA() {
        return window.matchMedia('(display-mode: standalone)').matches
            || window.navigator.standalone === true;
    },

    // ---- Notificaciones ----
    async requestNotificationPermission() {
        if (!('Notification' in window)) return;
        if (Notification.permission === 'default') await Notification.requestPermission();
    },

    // ==========================================
    //  CHART.JS A DEMANDA
    //  Solo lo dibujan staff y fisio (RPETracker). Se descarga tras conocer el rol, para que ni el login ni las
    //  jugadoras carguen ~60 KiB que no usan. Misma versión que tenía index.html.
    // ==========================================
    _CHART_URL: 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js',
    _chartPromise: null,
    _loadChart() {
        if (window.Chart) return Promise.resolve();
        if (this._chartPromise) return this._chartPromise;
        this._chartPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = this._CHART_URL;
            s.onload = () => resolve();
            s.onerror = () => {
                this._chartPromise = null;   // permite reintentar
                s.remove();
                reject(new Error('No se pudo cargar Chart.js'));
            };
            document.head.appendChild(s);
        });
        return this._chartPromise;
    },

    // ==========================================
    //  PAQUETE DE STAFF A DEMANDA
    //  En la web compilada, el código de staff/fisio (app.js … team-load.js) va en app-staff.min.js, que NO está en
    //  index.html: el login y las jugadoras no lo descargan ni lo ejecutan. La compilación declara su URL en
    //  <meta name="staff-bundle">. En la página sin compilar no hay meta y los scripts ya están cargados.
    // ==========================================
    _staffPromise: null,
    _loadStaffBundle() {
        if (typeof RPETracker !== 'undefined') return Promise.resolve();
        if (this._staffPromise) return this._staffPromise;
        const meta = document.querySelector('meta[name="staff-bundle"]');
        const src = meta && meta.getAttribute('content');
        if (!src) return Promise.reject(new Error('No se encontró el paquete de staff'));
        this._staffPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve();
            s.onerror = () => {
                this._staffPromise = null;   // permite reintentar
                s.remove();
                reject(new Error('No se pudo cargar el paquete de staff'));
            };
            document.head.appendChild(s);
        });
        return this._staffPromise;
    },

    // ==========================================
    //  PANTALLA DE CARGA (el HTML y el CSS están en index.html)
    // ==========================================
    /** Retira #splash con un fundido. Se llama al empezar a mostrar la pantalla destino (login, app o jugadora):
     *  así, aunque algo falle después, la pantalla de carga nunca se queda tapando. Es seguro llamarla varias veces. */
    _hideSplash() {
        const el = document.getElementById('splash');
        if (!el || el.classList.contains('splash-out')) return;
        el.classList.add('splash-out');
        const remove = () => el.remove();
        el.addEventListener('transitionend', remove, { once: true });
        setTimeout(remove, 500);   // por si transitionend no llega (pestaña en segundo plano)
    },

    // ==========================================
    //  PANTALLA DE LOGIN
    // ==========================================
    showLoginScreen(errorMsg) {
        this._hideSplash();
        document.getElementById('app').style.display = 'none';

        const existing = document.getElementById('login-screen');
        if (existing) existing.remove();

        const platform = this._platform();
        const t = key => PlayerI18n.t(key);

        const screen = document.createElement('div');
        screen.id = 'login-screen';
        screen.innerHTML = `
            <div class="login-container">
                <div class="login-lang-row">${PlayerI18n.toggleHTML('AppAuth._onLoginLangChange')}</div>
                <div class="login-logo">🏀</div>
                <h1 class="login-title">${esc(t('loginTitle'))}</h1>
                <p class="login-subtitle">${esc(t('loginSubtitle'))}</p>

                <div class="login-form">
                    <div class="login-field">
                        <label class="login-label">${esc(t('loginEmail'))}</label>
                        <input
                            type="email"
                            id="login-email"
                            class="login-input"
                            placeholder="usuario@rpe.app"
                            autocomplete="email"
                            autocapitalize="none"
                            inputmode="email"
                        >
                    </div>
                    <div class="login-field">
                        <label class="login-label">${esc(t('loginPassword'))}</label>
                        <div class="login-input-wrap">
                            <input
                                type="password"
                                id="login-password"
                                class="login-input"
                                placeholder="••••••••"
                                autocomplete="current-password"
                            >
                            <button class="login-eye" id="login-eye" type="button" onclick="AppAuth._togglePassword()" aria-label="${esc(t('loginShowPwd'))}" aria-pressed="false" tabindex="-1">${Icon.html('eye')}</button>
                        </div>
                    </div>

                    <div id="login-error" class="login-error" style="display:${errorMsg ? 'block' : 'none'}">${errorMsg ? esc(errorMsg) : ''}</div>

                    <button type="button" class="btn-ui btn-ui--primary btn-ui--lg" id="login-btn" onclick="AppAuth.handleLogin()"><span class="btn-label">${esc(t('loginBtn'))}</span></button>
                </div>

                <details class="login-install-help">
                    <summary>${esc(t('installHelpToggle'))}</summary>
                    <div class="ig-steps login-install-steps">${this._renderInstallSteps(platform)}</div>
                </details>

                <p class="login-version">BasketballRPE v22</p>
            </div>
        `;
        document.body.insertBefore(screen, document.getElementById('app'));

        // Enter en cualquier campo lanza el login
        screen.querySelectorAll('input').forEach(input => {
            input.addEventListener('keydown', e => { if (e.key === 'Enter') AppAuth.handleLogin(); });
        });

        // Auto-focus email
        setTimeout(() => document.getElementById('login-email')?.focus(), 100);
    },

    /** Cambia idioma en el login y vuelve a pintar conservando el email ya escrito */
    _onLoginLangChange(lang) {
        PlayerI18n.setLang(lang);
        const email = document.getElementById('login-email')?.value || '';
        this.showLoginScreen();
        const emailInput = document.getElementById('login-email');
        if (emailInput) emailInput.value = email;
    },

    _togglePassword() {
        const input = document.getElementById('login-password');
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        const eye = document.getElementById('login-eye');
        if (eye) {
            eye.innerHTML = show ? Icon.html('eye-off') : Icon.html('eye');
            eye.setAttribute('aria-pressed', show ? 'true' : 'false');
        }
    },

    _setLoginBusy(busy) {
        const btn = document.getElementById('login-btn');
        if (!btn) return;
        btn.disabled = busy;
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = PlayerI18n.t(busy ? 'loginBusy' : 'loginBtn');
    },

    async handleLogin() {
        const email    = document.getElementById('login-email')?.value?.trim();
        const password = document.getElementById('login-password')?.value;
        const errorEl  = document.getElementById('login-error');

        if (!email || !password) {
            this._showLoginError('Introduce email y contraseña.');
            return;
        }

        this._setLoginBusy(true);
        if (errorEl) errorEl.style.display = 'none';

        try {
            const cred = await window.firebaseAuth.signInWithEmailAndPassword(email, password);
            // onAuthStateChanged se dispara automáticamente y gestiona el resto
        } catch (e) {
            this._setLoginBusy(false);
            this._showLoginError(this._authErrorMsg(e.code));
        }
    },

    _showLoginError(msg) {
        const el = document.getElementById('login-error');
        if (el) { el.textContent = msg; el.style.display = 'block'; }
    },

    _authErrorMsg(code) {
        const map = {
            'auth/user-not-found':      'No existe ninguna cuenta con ese email.',
            'auth/wrong-password':      'Contraseña incorrecta.',
            'auth/invalid-email':       'El formato del email no es válido.',
            'auth/too-many-requests':   'Demasiados intentos. Espera unos minutos.',
            'auth/network-request-failed': 'Sin conexión. Comprueba tu red.',
            'auth/invalid-credential':  'Email o contraseña incorrectos.',
        };
        return map[code] || `Error de acceso (${code})`;
    },

    // ==========================================
    //  INICIALIZACIÓN — onAuthStateChanged
    // ==========================================
    init() {
        if (!window.firebaseAuth) {
            // Firebase Auth puede no estar listo todavía (carga de SDK externa lenta).
            // Reintentamos hasta 10 veces con incremento de 200 ms antes de rendirnos.
            if (!this._authRetries) this._authRetries = 0;
            this._authRetries++;
            if (this._authRetries <= 10) {
                setTimeout(() => this.init(), this._authRetries * 200);
                return;
            }
            console.error('firebaseAuth no disponible tras varios intentos. Revisa firebase-config.js');
            this.showLoginScreen('Error de configuración. Recarga la página.');
            return;
        }

        window.firebaseAuth.onAuthStateChanged(async (user) => {
            if (!user) {
                // No autenticado → mostrar login
                this._currentUser = null;
                this._currentRole = null;
                sessionStorage.removeItem('appRole');
                const notice = this._notice;   // aviso pendiente (p. ej. fallo al cargar el paquete de staff)
                this._notice = null;
                this.showLoginScreen(notice);
                return;
            }

            // Autenticado → leer rol
            this._currentUser = user;
            const role = await this._fetchRole(user.uid);

            if (!role) {
                // UID existe en Auth pero no tiene registro en /users → logout
                await window.firebaseAuth.signOut();
                this.showLoginScreen('Tu cuenta no tiene rol asignado. Contacta al cuerpo técnico.');
                return;
            }

            this._currentRole = role;
            document.body?.classList.toggle('role-fisio', role === 'fisio');
            sessionStorage.setItem('appRole', role);

            // Staff y fisio dibujan gráficas: Chart.js debe estar antes de crear RPETracker. Se espera ANTES de quitar el login
            // (o con la pantalla de carga aún visible) para no dejar la pantalla en blanco. Si falla, se arranca igual.
            if (role === 'staff' || role === 'fisio') {
                const staffReady = this._loadStaffBundle();   // en paralelo con Chart.js
                staffReady.catch(() => {});
                await this._loadChart().catch(e => console.warn(e.message));
                try {
                    await staffReady;
                } catch (e) {
                    // Sin el paquete no se puede crear RPETracker: se vuelve al login con aviso (al entrar de nuevo se reintenta)
                    const msg = 'No se pudo cargar la aplicación. Comprueba la conexión y vuelve a entrar.';
                    this._notice = msg;
                    await window.firebaseAuth.signOut().catch(() => {});
                    this.showLoginScreen(msg);
                    return;
                }
            }

            // Eliminar pantalla de login si existe
            document.getElementById('login-screen')?.remove();

            // Encaminar según rol
            if (role === 'staff' || role === 'fisio') {
                this._hideSplash();
                document.getElementById('app').style.display = '';
                if (role === 'staff') AppAuth.requestNotificationPermission();
                if (!this._navInit && typeof BottomNav !== 'undefined') { this._navInit = true; BottomNav.init(); }
                if (!window.rpeTracker) window.rpeTracker = new RPETracker();
                if (role === 'staff' && window.WellnessReminder) WellnessReminder.start();
            } else if (role === 'player') {
                this._hideSplash();
                document.getElementById('app').style.display = 'none';
                if (this._isInstalledPWA()) {
                    PlayerView.show();
                } else {
                    this.showInstallGate();
                }
            } else {
                await window.firebaseAuth.signOut();
                this.showLoginScreen('Rol desconocido. Contacta al cuerpo técnico.');
            }
        });
    },

    // ==========================================
    //  GESTIÓN DE USUARIOS (solo para staff)
    // ==========================================

    // Modal de gestión de usuarios: crear / listar
    showUserManagement() {
        if (!this.isStaff()) return;

        const existing = document.getElementById('userMgmtModal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.className = 'modal active';
        modal.id = 'userMgmtModal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'userMgmtModalTitle');
        modal.innerHTML = `
            <div class="modal-content" style="max-width:520px">
                <div class="modal-header">
                    <h2 id="userMgmtModalTitle">👥 Cuentas</h2>
                    <button class="btn-close" aria-label="Cerrar" onclick="document.getElementById('userMgmtModal').remove()">${Icon.html('x')}</button>
                </div>

                <div class="modal-body">
                <div class="um-section">
                    <h3 class="um-section-title">➕ Crear nueva cuenta</h3>
                    <div class="form-group">
                        <label>Nombre completo</label>
                        <input type="text" id="um-displayName" placeholder="Ej: Ana García" class="form-input">
                    </div>
                    <div class="form-group">
                        <label>Email</label>
                        <div style="display:flex;gap:0.5rem;align-items:center;">
                            <input type="text" id="um-emailUser" placeholder="ana.garcia" class="form-input" style="flex:1">
                            <span style="color:var(--text-secondary);white-space:nowrap;">@rpe.app</span>
                        </div>
                        <small style="color:var(--text-secondary)">O escribe un email completo en el campo de arriba</small>
                    </div>
                    <div class="form-group">
                        <label>Contraseña inicial</label>
                        <input type="text" id="um-password" placeholder="Mín. 6 caracteres" class="form-input">
                    </div>
                    <div class="form-group">
                        <label>Rol</label>
                        <select id="um-role" class="form-input" onchange="AppAuth._toggleUmPlayerLink()">
                            <option value="player">👤 Jugadora</option>
                            <option value="fisio">🩺 Fisioterapeuta</option>
                            <option value="staff">🏋️ Cuerpo técnico</option>
                        </select>
                    </div>
                    <div class="form-group" id="um-playerLink-group">
                        <label>Jugadora vinculada</label>
                        <select id="um-playerLink" class="form-input">
                            <option value="">— Selecciona una jugadora —</option>
                            ${AppAuth._playerOptionsHtml()}
                        </select>
                        <small style="color:var(--text-secondary)">Así sus respuestas de wellness se asociarán a su ficha automáticamente.</small>
                    </div>
                    <div id="um-create-error" class="login-error" style="display:none"></div>
                    <button type="button" class="btn-ui btn-ui--primary" id="um-create-btn" onclick="AppAuth.createUser()"><span class="btn-label">Crear cuenta</span></button>
                </div>

                <div class="um-section" id="um-session-section" style="display:none;margin-top:1.5rem">
                    <h3 class="um-section-title">📝 Cuentas creadas en esta sesión</h3>
                    <p style="font-size:0.8rem;color:var(--text-secondary);margin:0 0 0.5rem">
                        Cópialas ahora a un lugar seguro (gestor de contraseñas, nota privada).
                        Esta lista desaparece al recargar la app y no se guarda en ningún sitio.
                    </p>
                    <div id="um-session-list" class="um-session-list"></div>
                    <button type="button" class="btn-ui btn-ui--sm" style="margin-top:0.5rem" onclick="AppAuth._copySessionAccounts()">${Icon.html('clipboard')}<span>Copiar todas</span></button>
                </div>

                <div class="um-section" style="margin-top:1.5rem">
                    <h3 class="um-section-title">📋 Usuarios registrados</h3>
                    <div id="um-user-list" class="um-user-list">
                        <div style="color:var(--text-secondary)">Cargando…</div>
                    </div>
                </div>
                </div>

                <div class="modal-footer">
                    <button type="button" class="btn-ui" onclick="document.getElementById('userMgmtModal').remove()">Cerrar</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        this._umFtRelease = trapFocus(modal);

        modal.addEventListener('click', e => {
            if (e.target === modal) { this._umFtRelease && this._umFtRelease(); modal.remove(); }
        });
        modal.addEventListener('keydown', e => {
            if (e.key === 'Escape') { this._umFtRelease && this._umFtRelease(); modal.remove(); }
        });

        this._loadUserList();
    },

    // Nombre completo (nombre + apellido) para identificar a la jugadora al vincular cuentas.
    // La app solo muestra el nombre; aquí hace falta el apellido para no vincular a la equivocada.
    _playerFullLabel(p) {
        const t = window.rpeTracker;
        return t && typeof t.playerFullName === 'function' ? t.playerFullName(p) : String((p && p.name) || '');
    },

    // Cuenta de jugadora que ya está vinculada a esa ficha (distinta de exceptUid), o null.
    // Mira la lista de cuentas si ya está cargada y, además, el vínculo guardado en la propia ficha.
    _accountOwnerOf(playerId, exceptUid) {
        if (!playerId) return null;
        const users = this._umUsers || {};
        const byUser = Object.entries(users).find(([uid, u]) => uid !== exceptUid && u && u.role === 'player' && u.playerId === playerId);
        if (byUser) return { uid: byUser[0], email: byUser[1].email || '' };
        // Si la lista de cuentas ya está cargada, manda ella (el authUid de la ficha puede estar desfasado).
        // Solo si aún no se ha cargado se usa el vínculo guardado en la ficha.
        if (this._umUsers) return null;
        const player = ((window.rpeTracker && window.rpeTracker.players) || []).find(p => p.id === playerId);
        if (player && player.authUid && player.authUid !== exceptUid) {
            return { uid: player.authUid, email: '' };
        }
        return null;
    },

    // Devuelve las <option> del roster de jugadoras para los selectores de vínculo.
    // Primero la plantilla actual y, al final, las de baja (no se pueden elegir para una cuenta nueva,
    // salvo la que ya está vinculada). Las que ya tienen cuenta llevan una marca.
    _playerOptionsHtml(selectedId, exceptUid) {
        const t = window.rpeTracker;
        const players = (t && t.players) || [];
        const activeIds = new Set(((t && t.activePlayers) || players).map(p => p.id));
        const byName = (a, b) => this._playerFullLabel(a).localeCompare(this._playerFullLabel(b));
        const sorted = [
            ...players.filter(p => activeIds.has(p.id)).sort(byName),
            ...players.filter(p => !activeIds.has(p.id)).sort(byName)
        ];
        return sorted.map(p => {
            const baja = !activeIds.has(p.id);
            const owner = this._accountOwnerOf(p.id, exceptUid);
            const marks = `${p.number ? ` #${esc(p.number)}` : ''}${baja ? ' (baja)' : ''}${owner ? ' · ya tiene cuenta' : ''}`;
            const disabled = baja && p.id !== selectedId ? ' disabled' : '';
            return `<option value="${esc(p.id)}" ${p.id === selectedId ? 'selected' : ''}${disabled}>${esc(this._playerFullLabel(p))}${marks}</option>`;
        }).join('');
    },

    // Pregunta antes de quitarle la jugadora a otra cuenta. Devuelve true si se puede continuar.
    async _confirmTakeOver(playerId, owner) {
        const player = ((window.rpeTracker && window.rpeTracker.players) || []).find(p => p.id === playerId);
        const name = player ? this._playerFullLabel(player) : 'esta jugadora';
        // AppConfirm escapa el mensaje con esc() y confirm() es texto plano, así que el email no puede inyectar HTML
        const message = name + ' ya tiene una cuenta vinculada' + (owner.email ? ' (' + owner.email + ')' : '') + '. ' +
            'Si continúas, esa cuenta quedará sin vincular y dejará de asociar sus respuestas a la ficha.';
        if (window.AppConfirm) {
            return AppConfirm.show({ title: '¿Cambiar la cuenta de la jugadora?', message, confirmText: 'Continuar', danger: true });
        }
        return confirm(message);
    },

    // Pinta la lista de cuentas creadas en esta sesión (solo en memoria, se pierde al recargar)
    _renderSessionAccounts() {
        const section = document.getElementById('um-session-section');
        const list    = document.getElementById('um-session-list');
        if (!section || !list || !this._sessionAccounts?.length) return;

        section.style.display = '';
        list.innerHTML = this._sessionAccounts.map(a => `
            <div class="um-session-row">
                <span><strong>${esc(a.displayName || '')}</strong> — ${esc(a.email)}</span>
                <span class="um-session-pass">🔑 ${esc(a.password)}</span>
            </div>
        `).join('');
    },

    _copySessionAccounts() {
        if (!this._sessionAccounts?.length) return;
        const text = this._sessionAccounts
            .map(a => `${a.displayName} | ${a.email} | ${a.password}`)
            .join('\n');
        navigator.clipboard.writeText(text)
            .then(() => {
                if (window.rpeTracker?.showToast) window.rpeTracker.showToast('📋 Copiado al portapapeles', 'success');
                else alert('Copiado al portapapeles');
            })
            .catch(() => alert('No se pudo copiar automáticamente. Selecciona el texto manualmente:\n\n' + text));
    },

    // Muestra/oculta el selector de jugadora vinculada según el rol elegido
    _toggleUmPlayerLink() {
        const role = document.getElementById('um-role')?.value;
        const group = document.getElementById('um-playerLink-group');
        if (group) group.style.display = role === 'player' ? '' : 'none';
    },

    _toggleUePlayerLink() {
        const role = document.getElementById('ue-role')?.value;
        const group = document.getElementById('ue-playerLink-group');
        if (group) group.style.display = role === 'player' ? '' : 'none';
    },

    _setUserCreateBusy(busy) {
        const btn = document.getElementById('um-create-btn');
        if (!btn) return;
        btn.disabled = busy;
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = busy ? 'Creando…' : 'Crear cuenta';
    },

    async createUser() {
        const displayName = document.getElementById('um-displayName')?.value?.trim();
        const emailRaw    = document.getElementById('um-emailUser')?.value?.trim();
        const password    = document.getElementById('um-password')?.value?.trim();
        const role        = document.getElementById('um-role')?.value;
        const errEl       = document.getElementById('um-create-error');

        // Email: si contiene @ se usa tal cual, si no se añade @rpe.app
        const email = emailRaw.includes('@') ? emailRaw : `${emailRaw}@rpe.app`;

        if (!displayName) { this._umError('Escribe el nombre completo.'); return; }
        if (!emailRaw)    { this._umError('Escribe el email o nombre de usuario.'); return; }
        if (!password || password.length < 8) { this._umError('La contraseña debe tener al menos 8 caracteres.'); return; }

        // Una cuenta de jugadora SIEMPRE debe quedar vinculada a su ficha: sin ficha, lo que envíe no se asociaría a nadie
        const linkedPlayerId = role === 'player' ? (document.getElementById('um-playerLink')?.value || '') : '';
        if (role === 'player' && !linkedPlayerId) { this._umError('Elige la jugadora a la que pertenece esta cuenta.'); return; }
        const previousOwner = this._accountOwnerOf(linkedPlayerId);
        if (previousOwner && !(await this._confirmTakeOver(linkedPlayerId, previousOwner))) return;

        this._setUserCreateBusy(true);
        if (errEl) errEl.style.display = 'none';

        let secondaryApp = null;
        let authUserCreated = false;
        try {
            // Crear usuario en Firebase Auth usando un Auth secundario para no perder la sesión del staff
            secondaryApp = firebase.initializeApp(firebase.app().options, `tmp_${Date.now()}`);
            const secondaryAuth = secondaryApp.auth();

            const cred = await secondaryAuth.createUserWithEmailAndPassword(email, password);
            authUserCreated = true;
            const uid  = cred.user.uid;

            // Actualizar displayName
            await cred.user.updateProfile({ displayName });

            // Guardar rol en Realtime Database (usando el auth PRINCIPAL del staff, que sí tiene permisos de escritura)
            const userRecord = { email, role, displayName, createdAt: Date.now() };
            if (linkedPlayerId) userRecord.playerId = linkedPlayerId;

            // Cuenta + vínculo con la ficha en UN solo paso: se guardan los dos o ninguno
            const paths = { [`users/${uid}`]: userRecord };
            if (linkedPlayerId) {
                paths[`players/${linkedPlayerId}/authUid`] = uid;                       // vínculo inverso en la ficha
                if (previousOwner) paths[`users/${previousOwner.uid}/playerId`] = null; // la cuenta anterior queda sin vincular
            }
            await window.firebaseDB.ref().update(paths);

            // Cerrar la app secundaria
            await secondaryApp.delete();
            secondaryApp = null;

            this._umSuccess(`✅ Cuenta creada: ${email}`);
            this._loadUserList();

            // Guardar en la lista de sesión (solo en memoria del navegador, nunca en Firebase)
            this._sessionAccounts = this._sessionAccounts || [];
            this._sessionAccounts.push({ displayName, email, password });
            this._renderSessionAccounts();

            // Limpiar formulario
            document.getElementById('um-displayName').value = '';
            document.getElementById('um-emailUser').value   = '';
            document.getElementById('um-password').value    = '';
            const linkSelect = document.getElementById('um-playerLink');
            if (linkSelect) linkSelect.value = '';

        } catch (e) {
            const msgs = {
                'auth/email-already-in-use': 'Ese email ya está registrado.',
                'auth/invalid-email':        'El formato del email no es válido.',
                'auth/weak-password':        'La contraseña es demasiado débil (mín. 6 caracteres).',
            };
            if (authUserCreated) {
                // La cuenta de acceso ya existe pero no se guardó su rol/vínculo: hay que repetirlo, no dejarlo a medias
                this._umError(`Se creó la cuenta de acceso pero NO se guardó su vínculo (${e.message}). ` +
                    `Elimina ${email} en Firebase Console → Authentication y vuelve a crearla.`);
            } else {
                this._umError(msgs[e.code] || `Error: ${e.message}`);
            }
            try { if (secondaryApp) await secondaryApp.delete(); } catch (_) { /* la app secundaria es desechable */ }
        } finally {
            this._setUserCreateBusy(false);
        }
    },

    _umError(msg) {
        const el = document.getElementById('um-create-error');
        if (el) { el.textContent = msg; el.style.display = 'block'; }
    },

    _umSuccess(msg) {
        const el = document.getElementById('um-create-error');
        if (el) { el.textContent = msg; el.style.display = 'block'; el.style.color = 'var(--success, #4caf50)'; }
        setTimeout(() => { if (el) { el.style.display = 'none'; el.style.color = ''; } }, 3000);
    },

    async _loadUserList() {
        const container = document.getElementById('um-user-list');
        if (!container) return;

        try {
            const snap = await window.firebaseDB.ref('users').once('value');
            const users = snap.val();

            if (!users) {
                container.innerHTML = '<div style="color:var(--text-secondary)">No hay usuarios registrados.</div>';
                return;
            }

            this._umUsers = users;
            const roleLabel = { staff: '🏋️ Staff', fisio: '🩺 Fisio', player: '👤 Jugadora' };
            const playersById = {};
            ((window.rpeTracker && window.rpeTracker.players) || []).forEach(p => { playersById[p.id] = this._playerFullLabel(p); });
            const rows = Object.entries(users).map(([uid, u]) => `
                <div class="um-user-row">
                    <div class="um-user-info">
                        <span class="um-user-name">${esc(u.displayName || '—')}</span>
                        <span class="um-user-email">${esc(u.email || '—')}${u.role === 'player' ? (u.playerId && playersById[u.playerId] ? ` · vinculada a ${esc(playersById[u.playerId])}` : ' · sin vincular') : ''}</span>
                    </div>
                    <span class="um-user-role um-role-${esc(u.role)}">${roleLabel[u.role] || esc(u.role)}</span>
                    <button type="button" class="um-edit-btn" onclick="AppAuth._umEdit('${uid}')" title="Editar usuario" aria-label="Editar usuario">${Icon.html('pencil')}</button>
                    <button type="button" class="um-reset-btn" onclick="AppAuth._umReset('${uid}')" title="Cambiar email o resetear contraseña en Firebase Console" aria-label="Cambiar email o resetear contraseña">${Icon.html('lock')}</button>
                    <button type="button" class="um-delete-btn" onclick="AppAuth._umDelete('${uid}')" title="Eliminar usuario" aria-label="Eliminar usuario">${Icon.html('trash')}</button>
                </div>
            `).join('');

            container.innerHTML = rows;
        } catch (e) {
            container.innerHTML = `<div style="color:var(--danger)">Error cargando usuarios: ${esc(e.message)}</div>`;
        }
    },

    // Abre la lista de usuarios de Firebase Authentication en una pestaña
    // nueva y copia el email al portapapeles, para pegarlo en el buscador
    // de Firebase Console y desde ahí cambiar el email real de login o
    // resetear la contraseña manualmente. Firebase no permite hacer ninguna
    // de las dos cosas sobre OTRA persona desde el navegador de la app
    // (solo sobre la propia sesión, vía showChangePasswordModal) — esto es
    // solo un atajo para llegar más rápido a la pantalla correcta.
    // Importante: el botón ✏️ "Editar usuario" solo cambia el email
    // MOSTRADO en esta lista (copia en Realtime Database) — no cambia el
    // email real con el que esa persona inicia sesión en Firebase Auth.
    openFirebaseUserReset(email) {
        const projectId = (typeof firebaseConfig !== 'undefined' && firebaseConfig.projectId) || 'basketball-rpe-tracker';
        if (email) {
            navigator.clipboard?.writeText(email).catch(() => {});
        }
        window.open(`https://console.firebase.google.com/project/${projectId}/authentication/users`, '_blank', 'noopener');
        if (window.rpeTracker?.showToast) {
            window.rpeTracker.showToast(email ? `📋 Email copiado: ${email}` : '🔗 Abriendo Firebase Console…', 'success');
        }
    },

    async deleteUser(uid, name) {
        // fix P-03: firma correcta de AppConfirm.show + precedencia de operador corregida
        let ok;
        if (window.AppConfirm) {
            ok = await AppConfirm.show({
                title: `¿Eliminar la cuenta de ${name}?`,
                message: 'Esta acción elimina solo el registro de rol. La cuenta de Auth debe borrarse manualmente en Firebase Console si es necesario.',
                confirmText: 'Eliminar',
                danger: true,
            });
        } else {
            ok = confirm(`¿Eliminar la cuenta de ${name}?`);
        }

        if (!ok) return;

        try {
            const snap = await window.firebaseDB.ref(`users/${uid}`).once('value');
            const linkedPlayerId = (snap.val() || {}).playerId || null;

            const paths = { [`users/${uid}`]: null };
            if (linkedPlayerId) paths[`players/${linkedPlayerId}/authUid`] = null;
            await window.firebaseDB.ref().update(paths);   // cuenta y vínculo se quitan juntos

            this._loadUserList();
        } catch (e) {
            AppAlert.show(`Error al eliminar: ${esc(e.message)}`);
        }
    },

    // Los botones de la lista de usuarios solo pasan el uid; el nombre y el email
    // se leen aquí de memoria para no meter texto de usuario dentro de un onclick="...".
    _umEdit(uid) {
        const u = (this._umUsers || {})[uid] || {};
        this.editUser(uid, u.displayName || '');
    },

    _umReset(uid) {
        const u = (this._umUsers || {})[uid] || {};
        this.openFirebaseUserReset(u.email || '');
    },

    _umDelete(uid) {
        const u = (this._umUsers || {})[uid] || {};
        this.deleteUser(uid, u.displayName || u.email || uid);
    },

    editUser(uid, currentName) {
        const existing = document.getElementById('um-edit-modal');
        if (existing) existing.remove();

        // Lee el nodo actual para tener email y role frescos
        window.firebaseDB.ref(`users/${uid}`).once('value').then(snap => {
            const u = snap.val() || {};
            const modal = document.createElement('div');
            modal.className = 'modal active';
            modal.id = 'um-edit-modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.setAttribute('aria-labelledby', 'umEditModalTitle');
            modal.innerHTML = `
                <div class="modal-content" style="max-width:420px">
                    <div class="modal-header">
                        <h2 id="umEditModalTitle">✏️ Editar usuario</h2>
                        <button class="btn-close" aria-label="Cerrar" onclick="document.getElementById('um-edit-modal').remove()">${Icon.html('x')}</button>
                    </div>
                    <div class="um-section">
                        <div class="form-group">
                            <label>Nombre completo</label>
                            <input type="text" id="ue-displayName" class="form-input" value="${esc(u.displayName || '')}">
                        </div>
                        <div class="form-group">
                            <label>Email</label>
                            <input type="text" id="ue-email" class="form-input" value="${esc(u.email || '')}">
                            <small style="color:var(--text-secondary)">Esto solo actualiza el email mostrado en esta lista. Para cambiar el email con el que esta persona inicia sesión, hazlo en Firebase Console → Authentication (botón 🔒).</small>
                        </div>
                        <div class="form-group">
                            <label>Rol</label>
                            <select id="ue-role" class="form-input" onchange="AppAuth._toggleUePlayerLink()">
                                <option value="player"  ${u.role === 'player'  ? 'selected' : ''}>👤 Jugadora</option>
                                <option value="fisio"   ${u.role === 'fisio'   ? 'selected' : ''}>🩺 Fisioterapeuta</option>
                                <option value="staff"   ${u.role === 'staff'   ? 'selected' : ''}>🏋️ Cuerpo técnico</option>
                            </select>
                        </div>
                        <div class="form-group" id="ue-playerLink-group" style="display:${u.role === 'player' ? '' : 'none'}">
                            <label>Jugadora vinculada</label>
                            <select id="ue-playerLink" class="form-input">
                                <option value="">— Sin vincular —</option>
                                ${AppAuth._playerOptionsHtml(u.playerId, uid)}
                            </select>
                        </div>
                        <div id="ue-error" class="login-error" style="display:none"></div>
                    </div>
                    <div class="modal-footer" style="gap:0.75rem">
                        <button type="button" class="btn-ui" onclick="document.getElementById('um-edit-modal').remove()">Cancelar</button>
                        <button type="button" class="btn-ui btn-ui--primary" onclick="AppAuth.saveEditUser('${uid}')">Guardar</button>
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
        });
    },

    async saveEditUser(uid) {
        const displayName = document.getElementById('ue-displayName')?.value?.trim();
        const email       = document.getElementById('ue-email')?.value?.trim();
        const role        = document.getElementById('ue-role')?.value;
        const errEl       = document.getElementById('ue-error');

        if (!displayName) {
            if (errEl) { errEl.textContent = 'El nombre no puede estar vacío.'; errEl.style.display = 'block'; }
            return;
        }

        try {
            const snap = await window.firebaseDB.ref(`users/${uid}`).once('value');
            const previousPlayerId = (snap.val() || {}).playerId || null;

            const newPlayerId = role === 'player' ? (document.getElementById('ue-playerLink')?.value || null) : null;

            // Si la jugadora elegida ya tiene otra cuenta, se avisa antes de quitársela
            const otherOwner = newPlayerId && newPlayerId !== previousPlayerId ? this._accountOwnerOf(newPlayerId, uid) : null;
            if (otherOwner && !(await this._confirmTakeOver(newPlayerId, otherOwner))) return;

            // Todos los cambios (cuenta + vínculo con la ficha) en UN solo paso: se guardan todos o ninguno
            const paths = {
                [`users/${uid}/displayName`]: displayName,
                [`users/${uid}/email`]: email,
                [`users/${uid}/role`]: role,
                [`users/${uid}/playerId`]: newPlayerId || null
            };
            if (previousPlayerId && previousPlayerId !== newPlayerId) paths[`players/${previousPlayerId}/authUid`] = null;
            if (newPlayerId) paths[`players/${newPlayerId}/authUid`] = uid;
            if (otherOwner) paths[`users/${otherOwner.uid}/playerId`] = null;
            await window.firebaseDB.ref().update(paths);

            document.getElementById('um-edit-modal')?.remove();
            this._loadUserList();
        } catch (e) {
            if (errEl) { errEl.textContent = `Error: ${e.message}`; errEl.style.display = 'block'; }
        }
    },

    // ==========================================
    //  PANTALLA WELLNESS (jugadoras)
    // ==========================================

    // ---- Wellness persistence ----
    async saveWellness(playerId, answers) {
        const entry = {
            playerId,
            userId: this._currentUser?.uid || null,
            timestamp: new Date().toISOString(),
            date: toLocalISODate(new Date()),
            sleep:   answers.sleep,
            fatigue: answers.fatigue,
            pain:    answers.pain,
        };
        try {
            if (window.firebaseDB) {
                await window.firebaseDB.ref('wellness').push(entry);
            }
            const stored = JSON.parse(localStorage.getItem('wellnessData') || '[]');
            stored.push(entry);
            localStorage.setItem('wellnessData', JSON.stringify(stored));
            return true;
        } catch (e) {
            const stored = JSON.parse(localStorage.getItem('wellnessData') || '[]');
            stored.push(entry);
            localStorage.setItem('wellnessData', JSON.stringify(stored));
            return true;
        }
    },

    loadWellnessData() {
        return JSON.parse(localStorage.getItem('wellnessData') || '[]');
    },

    hasAnsweredToday(playerId) {
        const today = toLocalISODate(new Date());
        return this.loadWellnessData().some(w => w.playerId === playerId && w.date === today);
    },

    showWellnessScreen() {
        const existing = document.getElementById('wellness-screen');
        if (existing) existing.remove();

        const screen = document.createElement('div');
        screen.id = 'wellness-screen';
        screen.innerHTML = `
            <div class="wl-container">
                <div class="wl-header">
                    <div class="wl-logo">🏀</div>
                    <h1 class="wl-title">¿Cómo estás hoy?</h1>
                    <p class="wl-subtitle">Cuestionario de bienestar · ${new Date().toLocaleDateString('es-ES', {weekday:'long', day:'numeric', month:'long'})}</p>
                </div>

                <div id="wl-step-select" class="wl-step">
                    <p class="wl-label">Selecciona tu nombre</p>
                    <div id="wl-player-list" class="wl-player-list">
                        <div class="wl-loading">Cargando jugadoras...</div>
                    </div>
                </div>

                <div id="wl-step-questions" class="wl-step" style="display:none">
                    <div class="wl-player-selected" id="wl-selected-name"></div>
                    <div class="wl-question">
                        <div class="wl-q-label">😴 Calidad del sueño</div>
                        <div class="wl-q-sub">¿Cómo has dormido esta noche?</div>
                        <div class="wl-scale">
                            ${[1,2,3,4,5].map(v => `
                                <button class="wl-scale-btn" data-q="sleep" data-v="${v}" onclick="AppAuth.selectScale('sleep',${v})">
                                    <div class="wl-scale-num">${v}</div>
                                    <div class="wl-scale-lbl">${['Muy mal','Mal','Regular','Bien','Muy bien'][v-1]}</div>
                                </button>`).join('')}
                        </div>
                    </div>
                    <div class="wl-question">
                        <div class="wl-q-label">💪 Nivel de fatiga</div>
                        <div class="wl-q-sub">¿Cómo te sientes físicamente?</div>
                        <div class="wl-scale">
                            ${[1,2,3,4,5].map(v => `
                                <button class="wl-scale-btn" data-q="fatigue" data-v="${v}" onclick="AppAuth.selectScale('fatigue',${v})">
                                    <div class="wl-scale-num">${v}</div>
                                    <div class="wl-scale-lbl">${['Agotada','Muy cansada','Cansada','Bien','Fresca'][v-1]}</div>
                                </button>`).join('')}
                        </div>
                    </div>
                    <div class="wl-question">
                        <div class="wl-q-label">🦵 Dolor muscular</div>
                        <div class="wl-q-sub">¿Tienes molestias o dolor?</div>
                        <div class="wl-scale">
                            ${[1,2,3,4,5].map(v => `
                                <button class="wl-scale-btn" data-q="pain" data-v="${v}" onclick="AppAuth.selectScale('pain',${v})">
                                    <div class="wl-scale-num">${v}</div>
                                    <div class="wl-scale-lbl">${['Mucho dolor','Dolor','Algo','Leve','Sin dolor'][v-1]}</div>
                                </button>`).join('')}
                        </div>
                    </div>
                    <button type="button" class="btn-ui btn-ui--primary btn-ui--lg" id="wl-submit-btn" onclick="AppAuth.submitWellness()" disabled><span class="btn-label">Enviar respuestas</span></button>
                </div>

                <div id="wl-step-done" class="wl-step" style="display:none">
                    <div class="wl-done-icon">✅</div>
                    <h2 class="wl-done-title">¡Gracias!</h2>
                    <p class="wl-done-sub">Tus respuestas han sido enviadas al cuerpo técnico.</p>
                    <button type="button" class="btn-ui" onclick="AppAuth.resetWellness()">Responder de nuevo</button>
                </div>

                <button type="button" class="btn-ui" onclick="AppAuth.showChangePasswordModal()">${Icon.html('key')}<span>Cambiar mi contraseña</span></button>
                <button type="button" class="wl-logout" onclick="AppAuth.logout()">${Icon.html('logout')}<span>Salir</span></button>
            </div>
        `;
        document.body.appendChild(screen);
        this._wellness = { sleep: 0, fatigue: 0, pain: 0 };
        this._selectedPlayerId = null;
        this.loadPlayersForWellness();
    },

    loadPlayersForWellness() {
        const render = (players) => {
            const list = document.getElementById('wl-player-list');
            if (!list) return;
            if (!players.length) {
                list.innerHTML = '<div class="wl-loading">No hay jugadoras registradas</div>';
                return;
            }
            // Los botones solo llevan el id; el nombre se lee de memoria (no va dentro del onclick)
            this._wlPlayers = {};
            players.forEach(p => { this._wlPlayers[p.id] = p; });
            list.innerHTML = players.map(p => {
                const name = String(p.name || '');
                return `
                <button class="wl-player-btn" data-pid="${esc(p.id)}" onclick="AppAuth._pickPlayer(this.dataset.pid)">
                    <span class="wl-player-avatar">${esc(name.charAt(0).toUpperCase())}</span>
                    <span class="wl-player-name">${esc(name)}${p.number ? ` #${esc(p.number)}` : ''}</span>
                </button>`;
            }).join('');
        };
        if (window.firebaseDB) {
            window.firebaseDB.ref('players').once('value')
                .then(snap => render(snap.val() ? Object.values(snap.val()) : []))
                .catch(() => render(JSON.parse(localStorage.getItem('basketballPlayers') || '[]')));
        } else {
            render(JSON.parse(localStorage.getItem('basketballPlayers') || '[]'));
        }
    },

    _pickPlayer(id) {
        const p = (this._wlPlayers || {})[id];
        this.selectPlayer(id, p ? String(p.name || '') : '');
    },

    selectPlayer(id, name) {
        this._selectedPlayerId = id;
        if (this.hasAnsweredToday(id)) {
            document.getElementById('wl-step-select').style.display = 'none';
            document.getElementById('wl-step-done').style.display = '';
            document.querySelector('.wl-done-title').textContent = '¡Ya respondiste hoy!';
            document.querySelector('.wl-done-sub').textContent   = 'Ya has enviado tu cuestionario de hoy. ¡Hasta mañana!';
            return;
        }
        document.getElementById('wl-step-select').style.display   = 'none';
        document.getElementById('wl-step-questions').style.display = '';
        document.getElementById('wl-selected-name').textContent    = `👤 ${name}`;
    },

    selectScale(question, value) {
        this._wellness[question] = value;
        document.querySelectorAll(`[data-q="${question}"]`).forEach(btn => {
            btn.classList.toggle('selected', parseInt(btn.dataset.v) === value);
        });
        const allAnswered = this._wellness.sleep > 0 && this._wellness.fatigue > 0 && this._wellness.pain > 0;
        const submitBtn = document.getElementById('wl-submit-btn');
        if (submitBtn) submitBtn.disabled = !allAnswered;
    },

    async submitWellness() {
        this._setWellnessBusy(true);
        await this.saveWellness(this._selectedPlayerId, this._wellness);
        document.getElementById('wl-step-questions').style.display = 'none';
        document.getElementById('wl-step-done').style.display = '';
    },

    _setWellnessBusy(busy) {
        const btn = document.getElementById('wl-submit-btn');
        if (!btn) return;
        btn.disabled = busy;
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = busy ? 'Enviando…' : 'Enviar respuestas';
    },

    resetWellness() {
        this._setWellnessBusy(false);   // texto otra vez "Enviar respuestas"…
        const submit = document.getElementById('wl-submit-btn');
        if (submit) submit.disabled = true;   // …y desactivado hasta contestar las tres
        this._wellness = { sleep: 0, fatigue: 0, pain: 0 };
        this._selectedPlayerId = null;
        document.getElementById('wl-step-done').style.display    = 'none';
        document.getElementById('wl-step-select').style.display  = '';
        this.loadPlayersForWellness();
    },

    // ==========================================
    //  INSTALL GATE (jugadoras sin PWA)
    // ==========================================
    showInstallGate() {
        const platform = this._platform();
        const existing = document.getElementById('install-gate');
        if (existing) existing.remove();

        const t = key => PlayerI18n.t(key);

        const screen = document.createElement('div');
        screen.id = 'install-gate';
        screen.innerHTML = `
            <div class="ig-container">
                <div class="login-lang-row">${PlayerI18n.toggleHTML('AppAuth._onGateLangChange')}</div>
                <div class="ig-logo">🏀</div>
                <h1 class="ig-title">${esc(t('installTitle'))}</h1>
                <p class="ig-subtitle">${esc(t('installSubtitle'))}</p>
                <div class="ig-steps">${this._renderInstallSteps(platform)}</div>
                <div class="ig-confirm">
                    <p class="ig-confirm-label">${esc(t('installConfirmLabel'))}</p>
                    <button class="ig-btn-already" onclick="AppAuth._checkInstallAndProceed()">
                        ${esc(t('installConfirmBtn'))}
                    </button>
                </div>
                <button class="wl-logout" onclick="AppAuth.logout()">${esc(t('installBackBtn'))}</button>
            </div>
        `;
        document.body.appendChild(screen);
    },

    /** Cambia idioma en la pantalla de instalación y vuelve a pintarla */
    _onGateLangChange(lang) {
        PlayerI18n.setLang(lang);
        this.showInstallGate();
    },

    /** Pasos ilustrados (iOS/Android/escritorio) para añadir la PWA a la pantalla de inicio.
     *  Reutilizado tanto en la ayuda desplegable del login como en la pantalla de bloqueo tras iniciar sesión. */
    _renderInstallSteps(platform) {
        const t = key => PlayerI18n.t(key);
        if (platform === 'ios') {
            return `
            <div class="ig-step">
                <div class="ig-step-num">1</div>
                <div class="ig-step-text">
                    <strong>${esc(t('iosStep1Title'))}</strong>
                    <span>${esc(t('iosStep1Sub'))}</span>
                </div>
                ${this._svgSafari()}
            </div>
            <div class="ig-step">
                <div class="ig-step-num">2</div>
                <div class="ig-step-text">
                    <strong>${esc(t('iosStep2Title'))}</strong>
                    <span>${esc(t('iosStep2Sub'))}</span>
                </div>
                ${this._svgShare()}
            </div>
            <div class="ig-step">
                <div class="ig-step-num">3</div>
                <div class="ig-step-text">
                    <strong>${esc(t('iosStep3Title'))}</strong>
                    <span>${esc(t('iosStep3Sub'))}</span>
                </div>
                ${this._svgAddHome()}
            </div>`;
        }
        if (platform === 'android') {
            return `
            <div class="ig-step">
                <div class="ig-step-num">1</div>
                <div class="ig-step-text">
                    <strong>${esc(t('androidStep1Title'))}</strong>
                    <span>${esc(t('androidStep1Sub'))}</span>
                </div>
                ${this._svgChrome()}
            </div>
            <div class="ig-step">
                <div class="ig-step-num">2</div>
                <div class="ig-step-text">
                    <strong>${esc(t('androidStep2Title'))}</strong>
                    <span>${esc(t('androidStep2Sub'))}</span>
                </div>
                ${this._svgMenuDots()}
            </div>
            <div class="ig-step">
                <div class="ig-step-num">3</div>
                <div class="ig-step-text">
                    <strong>${esc(t('androidStep3Title'))}</strong>
                    <span>${esc(t('androidStep3Sub'))}</span>
                </div>
                ${this._svgAddHome()}
            </div>`;
        }
        return `
            <div class="ig-step">
                <div class="ig-step-num">ℹ️</div>
                <div class="ig-step-text">
                    <strong>${esc(t('desktopStepTitle'))}</strong>
                    <span>${esc(t('desktopStepSub'))}</span>
                </div>
            </div>`;
    },

    _checkInstallAndProceed() {
        if (this._isInstalledPWA()) {
            document.getElementById('install-gate')?.remove();
            PlayerView.show();
        } else {
            const btn = document.querySelector('.ig-btn-already');
            if (btn) {
                const orig = btn.textContent;
                btn.textContent = PlayerI18n.t('installNotDetected');
                btn.style.background = 'var(--danger, #c62828)';
                setTimeout(() => { btn.textContent = orig; btn.style.background = ''; }, 3000);
            }
        }
    },

    // ---- SVG helpers install gate (sin cambios) ----
    _svgSafari() {
        return `<svg class="ig-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="24" cy="24" r="20" stroke="#007AFF" stroke-width="2.5" fill="none"/>
            <line x1="24" y1="8" x2="24" y2="11" stroke="#007AFF" stroke-width="2" stroke-linecap="round"/>
            <line x1="24" y1="37" x2="24" y2="40" stroke="#007AFF" stroke-width="2" stroke-linecap="round"/>
            <line x1="8" y1="24" x2="11" y2="24" stroke="#007AFF" stroke-width="2" stroke-linecap="round"/>
            <line x1="37" y1="24" x2="40" y2="24" stroke="#007AFF" stroke-width="2" stroke-linecap="round"/>
            <polygon points="24,14 27,28 24,26 21,28" fill="#007AFF"/>
        </svg>`;
    },
    _svgShare() {
        return `<svg class="ig-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="10" y="20" width="28" height="22" rx="4" stroke="#34C759" stroke-width="2.5" fill="none"/>
            <line x1="24" y1="6" x2="24" y2="28" stroke="#34C759" stroke-width="2.5" stroke-linecap="round"/>
            <polyline points="17,13 24,6 31,13" stroke="#34C759" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
        </svg>`;
    },
    _svgAddHome() {
        return `<svg class="ig-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="8" y="12" width="32" height="28" rx="5" stroke="#FF9500" stroke-width="2.5" fill="none"/>
            <line x1="24" y1="21" x2="24" y2="32" stroke="#FF9500" stroke-width="2.5" stroke-linecap="round"/>
            <line x1="18" y1="26.5" x2="30" y2="26.5" stroke="#FF9500" stroke-width="2.5" stroke-linecap="round"/>
            <path d="M16 12 L16 9 Q16 7 18 7 L30 7 Q32 7 32 9 L32 12" stroke="#FF9500" stroke-width="2" fill="none"/>
        </svg>`;
    },
    _svgChrome() {
        return `<svg class="ig-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="24" cy="24" r="18" stroke="#4285F4" stroke-width="2.5" fill="none"/>
            <circle cx="24" cy="24" r="7" fill="#4285F4"/>
            <line x1="24" y1="6" x2="24" y2="17" stroke="#EA4335" stroke-width="5" stroke-linecap="round"/>
            <line x1="6" y1="33" x2="15.5" y2="17" stroke="#FBBC05" stroke-width="5" stroke-linecap="round"/>
            <line x1="42" y1="33" x2="32.5" y2="17" stroke="#34A853" stroke-width="5" stroke-linecap="round"/>
        </svg>`;
    },
    _svgMenuDots() {
        return `<svg class="ig-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="10" y="6" width="28" height="36" rx="5" stroke="#666" stroke-width="2.5" fill="none"/>
            <circle cx="24" cy="16" r="2.5" fill="#666"/>
            <circle cx="24" cy="24" r="2.5" fill="#666"/>
            <circle cx="24" cy="32" r="2.5" fill="#666"/>
        </svg>`;
    },

    // ---- Cambiar mi propia contraseña (cualquier rol: staff, fisio, player) ----
    // Pide la contraseña actual para reautenticar (Firebase lo exige si la
    // sesión lleva tiempo abierta, y es buena práctica en dispositivos
    // compartidos del club) y luego la nueva contraseña, repetida.
    showChangePasswordModal() {
        document.getElementById('changePwdModal')?.remove();
        const modal = document.createElement('div');
        modal.className = 'modal active';
        modal.id = 'changePwdModal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'changePwdModalTitle');
        modal.innerHTML = `
            <div class="modal-content" style="max-width:420px">
                <div class="modal-header">
                    <h2 id="changePwdModalTitle">🔑 Cambiar mi contraseña</h2>
                    <button class="btn-close" aria-label="Cerrar" onclick="document.getElementById('changePwdModal').remove()">${Icon.html('x')}</button>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <label>Contraseña actual</label>
                        <input type="password" id="cp-current" class="form-input" autocomplete="current-password">
                    </div>
                    <div class="form-group">
                        <label>Nueva contraseña</label>
                        <input type="password" id="cp-new" class="form-input" placeholder="Mín. 6 caracteres" autocomplete="new-password">
                    </div>
                    <div class="form-group">
                        <label>Repite la nueva contraseña</label>
                        <input type="password" id="cp-new2" class="form-input" autocomplete="new-password">
                    </div>
                    <div id="cp-error" class="login-error" style="display:none"></div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn-ui" onclick="document.getElementById('changePwdModal').remove()">Cancelar</button>
                    <button type="button" class="btn-ui btn-ui--primary" id="cp-submit-btn" onclick="AppAuth._submitPasswordChange()"><span class="btn-label">Guardar</span></button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        this._cpFtRelease = trapFocus(modal);
        modal.addEventListener('click', e => {
            if (e.target === modal) { this._cpFtRelease?.(); modal.remove(); }
        });
        modal.addEventListener('keydown', e => {
            if (e.key === 'Escape') { this._cpFtRelease?.(); modal.remove(); }
        });
        document.getElementById('cp-current')?.focus();
    },

    _setPasswordChangeBusy(busy) {
        const btn = document.getElementById('cp-submit-btn');
        if (!btn) return;
        btn.disabled = busy;
        const label = btn.querySelector('.btn-label');
        if (label) label.textContent = busy ? 'Guardando…' : 'Guardar';
    },

    async _submitPasswordChange() {
        const current = document.getElementById('cp-current')?.value || '';
        const next    = document.getElementById('cp-new')?.value || '';
        const next2   = document.getElementById('cp-new2')?.value || '';
        const errorEl = document.getElementById('cp-error');
        const showErr = msg => { if (errorEl) { errorEl.textContent = msg; errorEl.style.display = 'block'; } };
        if (errorEl) errorEl.style.display = 'none';

        if (!current || !next || !next2) { showErr('Rellena los tres campos.'); return; }
        if (next.length < 6) { showErr('La nueva contraseña debe tener al menos 6 caracteres.'); return; }
        if (next !== next2) { showErr('Las contraseñas nuevas no coinciden.'); return; }

        const user = this._currentUser || window.firebaseAuth?.currentUser;
        if (!user || !user.email) { showErr('No se pudo identificar tu sesión. Vuelve a entrar e inténtalo de nuevo.'); return; }
        if (!window.firebase?.auth?.EmailAuthProvider) { showErr('No se pudo cargar el módulo de seguridad. Recarga la página e inténtalo de nuevo.'); return; }

        this._setPasswordChangeBusy(true);
        try {
            const credential = window.firebase.auth.EmailAuthProvider.credential(user.email, current);
            await user.reauthenticateWithCredential(credential);
            await user.updatePassword(next);
            document.getElementById('changePwdModal')?.remove();
            if (window.rpeTracker?.showToast) window.rpeTracker.showToast('✅ Contraseña actualizada', 'success');
            else alert('Contraseña actualizada correctamente.');
        } catch (e) {
            const map = {
                'auth/wrong-password':     'La contraseña actual no es correcta.',
                'auth/invalid-credential': 'La contraseña actual no es correcta.',
                'auth/too-many-requests':  'Demasiados intentos. Espera unos minutos.',
                'auth/weak-password':      'La nueva contraseña es demasiado débil.',
                'auth/network-request-failed': 'Sin conexión. Comprueba tu red.',
            };
            showErr(map[e.code] || `No se pudo cambiar la contraseña (${e.code || e.message}).`);
            this._setPasswordChangeBusy(false);
        }
    },

    // ---- Legacy stubs (por si algún módulo viejo los llama) ----
    addLogoutButton() {},
    showPinSettings()  { this.showUserManagement(); },
    showPinScreen()    { this.showLoginScreen(); },
    getPin()           { return ''; },

    // ---- Vista previa de jugadora (solo staff) ----
    // Muestra la pantalla real de jugadora sin cerrar la sesión de staff y
    // sin escribir ningún dato real: PlayerView entra en modo preview y
    // usa un uid de prueba aislado. Útil para comprobar diseño y flujo.
    enterPlayerPreview() {
        if (typeof PlayerView === 'undefined') return;
        document.getElementById('app').style.display = 'none';
        PlayerView.showPreview();
    },
    getCoachPin()      { return ''; },
    getPlayerPin()     { return ''; },
    savePins()         {},
};
// `const` no crea window.AppAuth, y varios permisos lo consultan así
window.AppAuth = AppAuth;

// ========== ARRANQUE ==========
window.addEventListener('load', () => {
    setTimeout(() => AppAuth.init(), 150);
});
