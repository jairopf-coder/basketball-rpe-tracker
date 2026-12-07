# Compilación de la web para publicar

**Qué es:** al desplegar, la CI (GitHub Actions) agrupa los ~45 scripts de la app en 2 archivos y minifica
scripts y CSS. Así la pantalla de acceso aparece antes (antes había que bajar 46 archivos para verla).
**El código del repositorio NO cambia**: sigues editando los mismos archivos de siempre.

## Qué publica
| Archivo | Qué es |
|---|---|
| `app-core.min.js` | los 4 scripts de la cabecera (store, security, firebase-sync, push-client) |
| `app.min.js` | los 40 scripts del final de la página (chart.js … auth.js) |
| `styles.min.css` | el CSS minificado |
| `index.html` | la página con las etiquetas ya reducidas |
| `index-src.html` | **la página SIN compilar** (salida de emergencia, ver abajo) |

`error-log.js` y `firebase-config.js` se quedan sueltos. Los archivos fuente de siempre siguen publicados.

## Seguridad: la compilación se verifica sola
Antes de dar nada por bueno comprueba que el orden y la posición de los scripts no cambian, que existen todos los
archivos que enlazan `index.html` y `sw.js`, que la app compilada tiene los mismos nombres globales y los mismos
métodos que la original, y que el CSS conserva las mismas clases, variables, animaciones y media queries.
**Si algo no cuadra, el paso «Compilar» falla y NO se publica nada** (la web publicada sigue como estaba).

## Si algo va mal en producción
1. **Lo más rápido:** abre `https://jairopf-coder.github.io/basketball-rpe-tracker/index-src.html` (la misma app sin compilar).
2. **Volver a publicar sin compilar:** GitHub → Actions → *Deploy* → *Run workflow* → marca **sin_compilar**.
3. **Revertir:** deshacer el commit que añadió la compilación (`git revert`) y subirlo.

## Probarlo en tu ordenador (opcional)
```
npm ci --prefix scripts/build      # una vez (instala esbuild, ~12 MB, solo para compilar)
node scripts/build-web.js          # compila en la carpeta dist/ (no toca nada más; dist/ no se sube a git)
node scripts/run-tests.js          # ahora también ejecuta test/build-bundle.test.js
```
Sin `esbuild` instalado, ese test se omite con un aviso y el resto sigue igual.
