// Basketball RPE Tracker - UI Helpers & Utilities

// NOTE: showPlayerReportMenu → superseded by pdf-reports.js (better implementation)

// ========== TEMPLATE MANAGEMENT UI ==========

RPETracker.prototype.showTemplateManager = function() {
    if (!this.templates) this.templates = [];

    // Evitar duplicados en DOM
    const MODAL_ID = 'templateManagerModal';
    const existing = document.getElementById(MODAL_ID);
    if (existing) existing.remove();

    const labelId = 'templateManagerTitle';

    let templatesHTML = this.templates.length > 0
        ? this.templates.map(t => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.75rem; background: #f5f5f5; border-radius: 8px; margin-bottom: 0.5rem;">
                <div>
                    <strong>${esc(t.name)}</strong><br>
                    <small style="color: var(--gray);">
                        RPE ${t.rpe} | ${t.duration}min | ${t.type === 'training' ? '🏀 Entrenamiento' : '🏟️ Partido'} |
                        ${t.timeOfDay === 'morning' ? '☀️ Mañana' : '🌙 Tarde'}
                    </small>
                </div>
                <div style="display: flex; gap: 0.5rem;">
                    <button onclick="window.rpeTracker?.applyTemplate('${t.id}'); document.getElementById('${MODAL_ID}')?.remove();"
                            class="btn-secondary" style="padding: 0.5rem 1rem;">
                        ✅ Usar
                    </button>
                    <button onclick="window.rpeTracker?.deleteTemplate('${t.id}'); window.rpeTracker?.showTemplateManager();"
                            class="btn-danger" style="padding: 0.5rem 1rem;">
                        🗑️
                    </button>
                </div>
            </div>
        `).join('')
        : '<p style="text-align: center; color: var(--gray);">No hay plantillas guardadas</p>';

    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.id = MODAL_ID;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', labelId);
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h2 id="${labelId}">📋 Plantillas de Sesión</h2>
                <button onclick="document.getElementById('${MODAL_ID}')?.remove()" class="btn-close" aria-label="Cerrar">&times;</button>
            </div>
            <div style="padding: 1.5rem;">
                ${templatesHTML}
                <button onclick="window.rpeTracker?.createTemplate(); window.rpeTracker?.showTemplateManager();"
                        class="btn-primary" style="width: 100%; margin-top: 1rem;">
                    + Crear Nueva Plantilla
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const ftRelease = trapFocus(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) { ftRelease(); modal.remove(); }
    });

    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { ftRelease(); modal.remove(); }
    });
};

RPETracker.prototype.deleteTemplate = function(templateId) {
    AppConfirm.show({title:'¿Eliminar plantilla?',message:'Esta acción no se puede deshacer.',confirmText:'Eliminar',danger:true}).then(ok=>{ if(!ok) return;
    
    this.templates = this.templates.filter(t => t.id !== templateId);
    this.saveTemplates();
    this.showToast('🗑️ Plantilla eliminada');
    });
};

// ========== ADVANCED STATS PANEL ==========


// ========== QUICK ACTIONS ==========


// Add template button to new session modal
document.addEventListener('DOMContentLoaded', () => {
    const sessionForm = document.getElementById('sessionForm');
    if (sessionForm && typeof rpeTracker !== 'undefined') {
        const templateBtn = document.createElement('button');
        templateBtn.type = 'button';
        templateBtn.className = 'btn-secondary';
        templateBtn.textContent = '📋 Usar Plantilla';
        templateBtn.style.marginTop = '1rem';
        templateBtn.onclick = () => {
            if (rpeTracker.showTemplateManager) {
                rpeTracker.showTemplateManager();
            }
        };
        
        // Find form and add button before submit buttons
        const formGroups = sessionForm.querySelectorAll('.form-group');
        if (formGroups.length > 0) {
            const lastGroup = formGroups[formGroups.length - 1];
            const templateBtnContainer = document.createElement('div');
            templateBtnContainer.style.textAlign = 'center';
            templateBtnContainer.appendChild(templateBtn);
            lastGroup.parentNode.insertBefore(templateBtnContainer, lastGroup.nextSibling);
        }
    }
});
