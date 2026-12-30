#!/usr/bin/env node
// Fireground (beta): run the Auto IC through many incidents.
// Usage: node tools/benchmark.js [games=500] [firstSeed=1] [--layout ranch|mobile|twostory|all]
'use strict';
const path = require('path');
const E = require(path.join(__dirname, '..', 'game', 'engine.js'));
const args = process.argv.slice(2), known = Object.keys(E.LAYOUTS);
let layout = 'ranch';
const at = args.findIndex(a => a === '--layout' || a.startsWith('--layout='));
if (at >= 0) {
  const joined = args[at].includes('=');
  layout = joined ? args[at].split('=')[1] : args[at + 1];
  args.splice(at, joined ? 1 : 2);
}
if (layout !== 'all' && !known.includes(layout)) {
  console.error('Unknown layout: ' + layout + '. Use one of: ' + known.join(', ') + ', all');
  process.exit(1);
}
const games = parseInt(args[0] || '500', 10);
const seed = parseInt(args[1] || '1', 10);
for (const id of layout === 'all' ? known : [layout]) {
  for (const policy of ['coordinated', 'independent']) {
    const r = E.runBenchmark({ games, policy, seed, layout: id });
    const pct = n => Math.round(100 * n / Math.max(1, r.victims)) + '%';
    console.log(`\n${E.LAYOUTS[id].name}, ${policy}: ${games} games, seeds ${seed}-${seed + games - 1}`);
    for (const [k, v] of Object.entries(r.outcomes)) console.log(`  ${E.OUTCOMES[k].label.padEnd(50)} ${v}`);
    console.log(`  Occupants rescued ${r.rescued} of ${r.victims} (${pct(r.rescued)}), lost ${r.lost}`);
    console.log(`  Maydays ${r.maydays}, average ${r.avgTurns} minutes, unfinished ${r.unfinished}`);
    console.log(`  Two in, two out: ${r.twoOut} minutes with crews inside and no RIC outside`);
  }
}
