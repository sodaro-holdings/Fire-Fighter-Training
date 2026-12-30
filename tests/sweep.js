// Whole-game checks for one building. ranch.test.js, mobile.test.js and twostory.test.js
// each run these, so the test runner can play the three buildings at the same time.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, crew, inside, mayday, playWatched } = require('./helpers.js');
const POLICIES = ['coordinated', 'independent'];
const R = E.RULES;

// Every space Engine 1 can legally walk to from here, with full actions, opening doors on the way.
function canGetWaterOnFire(s) {
  const q = [JSON.parse(JSON.stringify(s))], seen = new Set();
  while (q.length && seen.size < 1500) {
    const t = q.shift(), e = crew(t, 'E1');
    e.ap = R.apPerTurn;
    for (const a of E.legalActions(t, 'E1')) {
      if (a.type === 'water' && a.label.startsWith('Knock down fire')) return true;
      if (a.type !== 'move' && !(a.type === 'door' && !a.label.startsWith('Close'))) continue;
      const u = JSON.parse(JSON.stringify(t));
      E.act(u, 'E1', a);
      const n = crew(u, 'E1'), key = [n.x, n.y, JSON.stringify(n.lineFrom), Object.values(u.edges).filter(e2 => e2.open).length].join();
      if (!seen.has(key)) { seen.add(key); q.push(u); }
    }
  }
  return false;
}

module.exports = layout => {
  test(layout + ': the same seed gives an identical game', () => {
    for (const policy of POLICIES) for (const seed of [1, 7, 42, 137, 499]) {
      const a = E.autoPlay(E.newGame({ seed, layout }), policy);
      const b = E.autoPlay(E.newGame({ seed, layout }), policy);
      assert.deepEqual(a, b, policy + ' seed ' + seed);
    }
  });

  test(layout + ': saving and loading mid-game changes nothing', () => {
    for (const policy of POLICIES) for (const seed of [3, 42, 200]) {
      const s = E.newGame({ seed, layout });
      for (let i = 0; i < 4 && !s.over; i++) { E.autoTurn(s, policy); E.endTurn(s); }
      const loaded = JSON.parse(JSON.stringify(s));
      assert.deepEqual(loaded, s, 'the state must be plain JSON');
      assert.deepEqual(E.autoPlay(loaded, policy), E.autoPlay(s, policy), policy + ' seed ' + seed);
    }
  });

  test(layout + ': every game ends, 200 seeds and both policies', () => {
    for (const policy of POLICIES) for (let seed = 1; seed <= 200; seed++) {
      const s = E.autoPlay(E.newGame({ seed, layout }), policy);
      assert.ok(s.over && E.OUTCOMES[s.over.outcome], policy + ' seed ' + seed + ' is unfinished');
    }
  });

  test(layout + ': no crew is ever offered a move into a burning area', () => {
    let moves = 0;
    const check = s => s.crews.forEach(c => E.legalActions(s, c.id).filter(a => a.type === 'move').forEach(a => {
      const copy = JSON.parse(JSON.stringify(s));
      assert.ok(E.act(copy, c.id, a), 'a legal move must work');
      const to = crew(copy, c.id);
      assert.notEqual(s.hazard[to.y][to.x], 2, 'seed ' + s.seed + ' turn ' + s.turn + ' ' + c.id + ' ' + a.dir);
      moves++;
    }));
    for (const policy of POLICIES) for (let seed = 1; seed <= 15; seed++) playWatched(E.newGame({ seed, layout }), policy, check);
    assert.ok(moves > 1000, 'the check has to see real moves, saw ' + moves);
  });

  test(layout + ': coordinated play never has crews inside with no RIC outside', () => {
    let turns = 0;
    for (let seed = 1; seed <= 500; seed++) {
      playWatched(E.newGame({ seed, layout }), 'coordinated', (s, when) => {
        if (s.over || mayday(s)) return;
        const others = s.crews.some(c => !c.out && inside(s, c));
        const ric = s.crews.some(c => c.role === 'ric' && !c.out && !c.down && !inside(s, c));
        if (others) turns++;
        assert.ok(!others || ric, 'seed ' + seed + ' turn ' + s.turn + ' after ' + when);
      });
    }
    assert.ok(turns > 2000, 'the check has to see crews inside, saw ' + turns);
  });

  test(layout + ': Engine 1 never stops short of fire it could reach', () => {
    for (const policy of POLICIES) for (let seed = 1; seed <= 150; seed++) {
      playWatched(E.newGame({ seed, layout }), policy, (s, when) => {
        const e = crew(s, 'E1');
        if (when !== 'crews' || s.over || e.ap < 2 || e.down || e.out || e.carrying || e.lowAir || !E.counts(s).fire) return;
        assert.ok(!canGetWaterOnFire(s), policy + ' seed ' + seed + ' turn ' + s.turn + ': idle at ' + e.x + ',' + e.y);
      });
    }
  });

  // A player who keeps the fire small without finishing it, and does the secondary search of
  // each room as soon as the primary allows. Every action is a legal one from a normal start.
  test(layout + ': the all-clear ending can be reached while the fire still burns', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const s = E.newGame({ seed, layout });
      while (!s.over) {
        s.crews.forEach(c => { const a = E.legalActions(s, c.id).find(q => q.type === 'secondary'); if (a) E.act(s, c.id, a); });
        if (E.counts(s).fire <= 4) crew(s, 'E1').ap = 0;
        E.autoTurn(s, 'coordinated');
        if (E.counts(s).fire > 0 && E.canDeclareAllClear(s)) {
          const minute = s.stats.allClear;
          assert.ok(minute > 0 && minute <= s.turn);
          assert.ok(E.declareAllClear(s));
          assert.equal(s.over.outcome, 'all_clear');
          assert.equal(s.over.success, true);
          assert.ok(E.afterAction(s).lines.includes('All clear: minute ' + minute + '.'));
          assert.deepEqual(s.stats.twoOut, []);
          return;
        }
        E.endTurn(s);
      }
    }
    assert.fail('never reached');
  });

  test(layout + ': the coordinated Auto IC never breaks two in, two out', () => {
    for (let seed = 1; seed <= 500; seed++) assert.deepEqual(E.autoPlay(E.newGame({ seed, layout }), 'coordinated').stats.twoOut, [], 'seed ' + seed);
  });
};
