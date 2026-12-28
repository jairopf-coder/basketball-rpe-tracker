// test/app-auth-global.test.js — los permisos consultan window.AppAuth: auth.js tiene que publicarlo.
// Los demás tests lo simulan, así que sin esta prueba el fallo no se ve.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');

const start = src.indexOf('const AppAuth = {');
const published = 'window.AppAuth = AppAuth;';
const end = src.indexOf(published);
assert.ok(start >= 0 && end > start, 'auth.js no publica window.AppAuth');

const ctx = vm.createContext({ window: {} });
vm.runInContext(src.slice(start, end + published.length), ctx);
for (const fn of ['isStaff', 'isFisio']) assert.strictEqual(typeof ctx.window.AppAuth[fn], 'function', fn);

console.log('✓ app-auth-global: OK');
