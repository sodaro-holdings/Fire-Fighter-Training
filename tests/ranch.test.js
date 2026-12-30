'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, fingerprint } = require('./helpers.js');
const baseline = require('./fixtures/ranch-baseline.json');
const POLICIES = ['coordinated', 'independent'];
require('./sweep.js')('ranch');

// ---------------------------------------------------------------- ranch baseline
for (const policy of POLICIES) {
  test('ranch: ' + policy + ' results for seeds 1 to 500 match the recorded baseline', () => {
    assert.equal(baseline[policy].length, 500);
    baseline[policy].forEach((want, i) => {
      assert.equal(fingerprint(E.autoPlay(E.newGame({ seed: baseline.firstSeed + i }), policy)), want, 'seed ' + (baseline.firstSeed + i));
    });
  });
}
test('ranch: benchmark totals match the published table', () => {
  const pub = {
    coordinated: { controlled: 497, lodd: 2, rescued: 755, victims: 827, avgTurns: 13 },
    independent: { controlled: 498, lodd: 2, rescued: 770, victims: 827, avgTurns: 10.4 },
  };
  for (const policy of POLICIES) {
    const r = E.runBenchmark({ games: 500, policy, seed: 1 });
    assert.deepEqual({ controlled: r.outcomes.controlled, lodd: r.outcomes.lodd, rescued: r.rescued, victims: r.victims, avgTurns: r.avgTurns }, pub[policy]);
    assert.equal(r.unfinished, 0);
  }
});
