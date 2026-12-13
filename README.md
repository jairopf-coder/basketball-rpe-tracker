# 🏀 Basketball RPE Tracker

Aplicación web colaborativa para el seguimiento del RPE (Rate of Perceived Exertion) en equipos de baloncesto.

## 🌟 Características

- ✅ **Sincronización en tiempo real** entre múltiples usuarios
- 📊 **Dashboard con analíticas avanzadas**
- 👥 **Gestión de jugadores** con categorías de edad
- 📅 **Calendario de sesiones** con vista mensual
- 🏥 **Seguimiento de lesiones** y cargas
- 🔮 **Predicción de riesgos** basada en tendencias
- 📱 **PWA** - Instalable en móviles y tablets
- 💾 **Backup/Restore** de datos
- 📥 **Exportación a CSV/JSON**

## 🚀 Demo en Vivo

[Ver demo](https://TU_USUARIO.github.io/basketball-rpe-tracker/) _(Actualiza este enlace después de publicar)_

## 📖 Documentación

- **[CHECKLIST.md](CHECKLIST.md)** - Lista rápida de pasos para publicar (30 min)
- **[INSTRUCCIONES-FIREBASE.md](INSTRUCCIONES-FIREBASE.md)** - Guía completa paso a paso

## ⚡ Inicio Rápido

### Desarrollo Local

```bash
# Clonar repositorio
git clone https://github.com/TU_USUARIO/basketball-rpe-tracker.git
cd basketball-rpe-tracker

# Configurar Firebase
# 1. Crear proyecto en https://firebase.google.com
# 2. Editar firebase-config.js con tus credenciales

# Iniciar servidor local (en Windows: python -m http.server 3000)
python3 -m http.server 3000

# Abrir en navegador
# http://localhost:3000
```

### Publicar en GitHub Pages

1. Sigue el [CHECKLIST.md](CHECKLIST.md)
2. Tu app estará en: `https://TU_USUARIO.github.io/basketball-rpe-tracker/`
3. ⚠️ Antes de compartir el enlace, publica las reglas de `firebase-rules.json` en Firebase
   (Parte 4 de INSTRUCCIONES-FIREBASE.md). Sin ellas la base de datos queda sin proteger.

## 🛠️ Tecnologías

- **Frontend**: Vanilla JavaScript (sin frameworks)
- **Backend**: Firebase Realtime Database
- **Hosting**: GitHub Pages (gratuito)
- **PWA**: Service Worker para funcionalidad offline

## 📊 Capturas de Pantalla

_(Añadir capturas de pantalla aquí después de publicar)_

## 🤝 Contribuir

Las contribuciones son bienvenidas. Por favor:

1. Fork el proyecto
2. Crea una rama (`git checkout -b feature/nueva-funcionalidad`)
3. Commit tus cambios (`git commit -m 'Añadir nueva funcionalidad'`)
4. Push a la rama (`git push origin feature/nueva-funcionalidad`)
5. Abre un Pull Request

## 📝 Licencia

Este proyecto es de código abierto y está disponible bajo la licencia MIT.

## 👤 Autor

Creado con ❤️ para equipos de baloncesto que quieren optimizar sus cargas de entrenamiento.

## 🆘 Soporte

¿Problemas? Consulta [INSTRUCCIONES-FIREBASE.md](INSTRUCCIONES-FIREBASE.md) o abre un [issue](https://github.com/TU_USUARIO/basketball-rpe-tracker/issues).

---

**¿Te gusta este proyecto?*** Dale una ⭐ en GitHub!

## 🎨 Créditos

- **Iconos de la navegación móvil:** [Tabler Icons](https://tabler.io/icons) 3.57.0 (estilo outline), licencia MIT, © Paweł Kuna. Van incrustados como sprite SVG en `index.html` (sin CDN). Texto de la licencia en `licencias/tabler-icons-LICENSE.txt`.
