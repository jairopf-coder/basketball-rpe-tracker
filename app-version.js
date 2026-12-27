// app-version.js — avisa cuando hay publicada una versión más nueva que la que está abierta.
// La versión abierta es el «?v=» que pone la compilación a app.min.js; la publicada, CACHE_VERSION de sw.js
// (las dos las sella deploy.yml). Sin compilar (en local o index-src.html) no comprueba nada.
const AppVersion = (() => {
    const TRIED_KEY = 'appUpdateTried';   // versión que ya se intentó cargar con el botón
    const BAR_ID = 'app-update';

    function _parse(version) {
        const m = /^v(\d+)(?:-b(\d+))?$/.exec(version || '');
        return m ? [Number(m[1]), Number(m[2] || 0)] : null;
    }

    // Solo «más nueva»: justo tras un despliegue la caché de GitHub puede dar aún el sw.js anterior
    function isNewer(published, running) {
        const p = _parse(published), r = _parse(running);
        if (!p || !r) return false;
        return p[0] > r[0] || (p[0] === r[0] && p[1] > r[1]);
    }

    function _runningVersion() {
        const script = document.querySelector('script[src*="app.min.js?v="]');
        return script ? script.getAttribute('src').split('?v=')[1] : '';
    }

    async function check() {
        const running = _runningVersion();
        if (!running || !navigator.onLine) return;
        try {
            const res = await fetch('sw.js', { cache: 'no-store' });
            if (!res.ok) return;
            const m = /const CACHE_VERSION = '([^']*)'/.exec(await res.text());
            if (m && isNewer(m[1], running)) _show(m[1]);
        } catch (_) { /* sin conexión: ya se comprobará más tarde */ }
    }

    function _element(tag, className, text) {
        const el = document.createElement(tag);
        el.className = className;
        el.textContent = text || '';
        return el;
    }

    function _show(published) {
        if (document.getElementById(BAR_ID)) return;
        const bar = _element('div', 'app-update');
        bar.id = BAR_ID;
        bar.setAttribute('role', 'status');

        const button = _element('button', 'btn-ui', PlayerI18n.t('updButton'));
        button.type = 'button';
        button.addEventListener('click', () => { button.disabled = true; _update(published); });
        bar.append(_element('span', 'app-update-title', PlayerI18n.t('updTitle')), button);

        // Ya pulsó el botón y sigue en la versión antigua: se explica cómo forzarlo
        if (_readTried() === published) {
            const touch = window.matchMedia('(pointer: coarse)').matches;
            bar.append(_element('span', 'app-update-help', PlayerI18n.t(touch ? 'updHelpTouch' : 'updHelpDesktop')));
        }
        document.body.prepend(bar);
    }

    function _readTried() {
        try { return sessionStorage.getItem(TRIED_KEY); } catch (_) { return null; }
    }

    async function _update(published) {
        try { sessionStorage.setItem(TRIED_KEY, published); } catch (_) { /* sin almacenamiento */ }
        // Renueva la copia de la página que guarda el navegador antes de recargar
        try { await fetch(location.href, { cache: 'reload' }); } catch (_) { /* se recarga igualmente */ }
        location.reload();
    }

    // Al abrir y al volver a la app (el móvil la deja abierta en segundo plano sin recargarla)
    if (typeof document !== 'undefined') {
        document.addEventListener('DOMContentLoaded', check);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }

    return { check, isNewer };
})();
