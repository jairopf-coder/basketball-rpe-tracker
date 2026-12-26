// Turno del partido en la parte del cuerpo técnico (app-sessions.js). Uso: node test/match-time.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'app-sessions.js'), 'utf8');
const fn = name => src.match(new RegExp(`RPETracker\\.prototype\\.${name} = function[\\s\\S]*?\\n\\};`))[0];
const ctx = vm.createContext({});
vm.runInContext('function RPETracker() {}\n' + fn('_sessionTypeToTypeTimeOfDay') + fn('_priTurnLabel') + '\nthis.T = new RPETracker();', ctx);
const T = ctx.T;
assert.strictEqual(T._sessionTypeToTypeTimeOfDay('match', 'afternoon').timeOfDay, 'afternoon');
assert.strictEqual(T._sessionTypeToTypeTimeOfDay('match').timeOfDay, 'morning');
assert.strictEqual(T._priTurnLabel('match', 'afternoon'), '🏀 Partido · Tarde');
assert.strictEqual(T._priTurnLabel('afternoon', 'afternoon'), 'Tarde');
console.log('✓ match-time.test.js');
