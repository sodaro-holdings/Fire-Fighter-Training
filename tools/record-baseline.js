#!/usr/bin/env node
// Writes the ranch fingerprints that engine.test.js checks. Run it ONLY after an
// approved rule change, and update every published benchmark number at the same time.
// Usage: node tools/record-baseline.js
'use strict';
const fs = require('fs'), path = require('path');
const E = require('../game/engine.js');
const { fingerprint } = require('../tests/helpers.js');
const out = {
  about: 'One line per seed: outcome, end turn, rescued, lost, maydays. Ranch layout, seeds 1 to 500.',
  firstSeed: 1, games: 500,
};
for (const policy of ['coordinated', 'independent']) {
  out[policy] = [];
  for (let seed = 1; seed <= out.games; seed++) out[policy].push(fingerprint(E.autoPlay(E.newGame({ seed }), policy)));
}
const file = path.join(__dirname, '..', 'tests', 'fixtures', 'ranch-baseline.json');
fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
console.log('Wrote ' + file);
