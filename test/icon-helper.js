// test/icon-helper.js
// Devuelve el código del bloque `Icon` REAL de security.js, para los tests que cargan archivos de la app
// en un contexto vm sin cargar todo security.js (así no pisan sus stubs de esc/AppConfirm).
//   vm.runInContext(require('./icon-helper')(), ctx);
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function iconSource() {
    const sec = fs.readFileSync(path.join(__dirname, '..', 'security.js'), 'utf8');
    const ini = sec.indexOf('const Icon = {');
    const fin = sec.indexOf('window.Icon = Icon;');
    if (ini < 0 || fin < 0) throw new Error('icon-helper: no encuentro el bloque Icon en security.js');
    return sec.slice(ini, fin) + '\nglobalThis.Icon = Icon;';
};
