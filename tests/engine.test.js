// Fireground engine tests. Node only, no packages.
// Run from the repo folder: node --test "tests/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, fingerprint, crew, inside, mayday, quiet, playWatched } = require('./helpers.js');
const baseline = require('./fixtures/ranch-baseline.json');
const POLICIES = ['coordinated', 'independent'];
const LAYOUTS = Object.keys(E.LAYOUTS);
const R = E.RULES;

// ---------------------------------------------------------------- determinism
for (const layout of LAYOUTS) {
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
}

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
    coordinated: { controlled: 498, lodd: 2, rescued: 757, victims: 827, avgTurns: 12.9 },
    independent: { controlled: 497, lodd: 2, rescued: 772, victims: 827, avgTurns: 10.4 },
  };
  for (const policy of POLICIES) {
    const r = E.runBenchmark({ games: 500, policy, seed: 1 });
    assert.deepEqual({ controlled: r.outcomes.controlled, lodd: r.outcomes.lodd, rescued: r.rescued, victims: r.victims, avgTurns: r.avgTurns }, pub[policy]);
    assert.equal(r.unfinished, 0);
  }
});

// ---------------------------------------------------------------- rules
test('a closed door burns through after exactly RULES.doorBurnThrough turns of fire', () => {
  const s = quiet();
  const door = E.edgeAt(s, 1, 3, 1, 4);          // hallway to den
  assert.equal(door.kind, 'door');
  s.hazard[4][1] = 2;
  for (let i = 1; i < R.doorBurnThrough; i++) {
    E.firePhase(s, false);
    assert.equal(door.open, false, 'still closed after ' + i + ' turns');
  }
  E.firePhase(s, false);
  assert.equal(door.open, true);
  assert.equal(door.burned, true);
  assert.ok(s.events.some(e => /burned through the den door/.test(e.text)));
});

test('a closed door that is no longer exposed starts its count again', () => {
  const s = quiet();
  const door = E.edgeAt(s, 1, 3, 1, 4);
  s.hazard[4][1] = 2;
  E.firePhase(s, false); E.firePhase(s, false);
  assert.equal(door.fireTurns, 2);
  s.hazard.forEach(row => row.fill(0));
  E.firePhase(s, false);
  assert.equal(door.fireTurns, 0);
});

// Den, 2 by 3 areas, four of them burning and rollover already showing.
function rolloverInDen() {
  const s = quiet();
  [[1, 4], [2, 4], [1, 5], [1, 6]].forEach(([x, y]) => { s.hazard[y][x] = 2; s.burn[y][x] = 3; });
  s.rooms.D.rollover = true;
  const e1 = crew(s, 'E1');
  e1.x = 2; e1.y = 5; e1.lineFrom = { x: 0, y: 5 };
  return s;
}
test('rollover becomes a flashover when nobody cools the room', () => {
  const s = rolloverInDen();
  crew(s, 'E1').x = 1; crew(s, 'E1').y = 0;     // nobody in there
  E.firePhase(s, false);
  assert.equal(s.rooms.D.flashed, true);
  assert.equal(s.stats.flashovers, 1);
});
test('gas cooling stops the rollover', () => {
  const s = rolloverInDen();
  assert.ok(E.act(s, 'E1', { type: 'water', dir: 'N' }));
  E.firePhase(s, false);
  assert.equal(s.rooms.D.flashed, false);
  assert.equal(s.rooms.D.rollover, false);
  assert.equal(s.stats.flashovers, 0);
  assert.equal(crew(s, 'E1').down, false);
  assert.ok(s.events.some(e => /Gas cooling in the den stopped the rollover/.test(e.text)));
});

test('the low-air alarm sounds at RULES.lowAir, and an empty bottle is a mayday', () => {
  const s = quiet();
  const l1 = crew(s, 'L1');
  l1.x = 4; l1.y = 3;
  while (l1.air > R.lowAir + 1) { E.endTurn(s); assert.equal(l1.lowAir, false, 'no alarm at ' + l1.air); }
  E.endTurn(s);
  assert.equal(l1.air, R.lowAir);
  assert.equal(l1.lowAir, true);
  assert.equal(s.stats.lowAir, 1);
  while (l1.air > 0) E.endTurn(s);
  assert.equal(l1.down, true);
  assert.equal(s.stats.maydays, 1);
});

test('second alarm: Engine 3 arrives and takes over RIC at minute 8', () => {
  const s = quiet();
  while (s.turn < R.secondAlarmAt - 1) E.endTurn(s);
  assert.equal(crew(s, 'E3'), undefined);
  assert.equal(crew(s, 'E2').role, 'ric');
  E.endTurn(s);
  assert.equal(R.secondAlarmAt, 8);
  assert.deepEqual(s.secondAlarm, { at: 8, arrived: 8, handover: 8 });
  assert.equal(crew(s, 'E3').role, 'ric');
  assert.equal(crew(s, 'E2').role, 'search');
});
test('second alarm: the handover waits while a mayday is running', () => {
  const s = quiet();
  while (s.turn < R.secondAlarmAt - 1) E.endTurn(s);
  const l1 = crew(s, 'L1');
  l1.x = 4; l1.y = 3; l1.down = true;
  E.endTurn(s); E.endTurn(s);
  assert.equal(s.secondAlarm.arrived, 8);
  assert.equal(s.secondAlarm.handover, null);
  assert.equal(crew(s, 'E2').role, 'ric');
  l1.down = false; l1.out = true;                 // mayday resolved
  E.endTurn(s);
  assert.equal(s.secondAlarm.handover, 10);
  assert.equal(crew(s, 'E2').role, 'search');
});

// ---------------------------------------------------------------- buildings
for (const id of LAYOUTS) {
  test(id + ': the floor plan is sound', () => {
    const L = E.LAYOUTS[id], s = quiet({ layout: id }), at = ([x, y]) => E.room(s, x, y);
    L.map.forEach(row => assert.equal(row.length, L.W, 'every row is the same width'));
    assert.equal(L.floors.reduce((n, f) => n + f.w, 0), L.W, 'floors cover the grid');
    assert.equal(L.total, L.map.join('').replace(/[. ]/g, '').length);
    L.openings.concat(L.doors).forEach(([ax, ay, bx, by]) => {
      assert.equal(Math.abs(ax - bx) + Math.abs(ay - by), 1);
      assert.ok(at([ax, ay]) && at([bx, by]) && at([ax, ay]) !== at([bx, by]), 'joins two rooms: ' + [ax, ay, bx, by]);
    });
    L.exterior.forEach(e => {
      assert.ok(at(e.a) && !at(e.b), e.name + ' joins inside and outside');
      const edge = E.edgeAt(s, ...e.a, ...e.b);
      assert.equal(edge.kind, e.kind);
      if (e.kind === 'door') assert.equal(L.map[e.b[1]][e.b[0]], '.', e.name + ' opens onto the ground');
    });
    L.likely.concat(L.others, L.origins).forEach(c => assert.ok(L.rooms[c], c));
    L.origins.forEach(c => assert.ok(L.sides[c], 'dispatch needs a side for ' + c));
    Object.values(L.staging).forEach(([x, y]) => assert.equal(L.map[y][x], '.', 'crews stage on the ground'));
    // Every area can be reached on foot from where Engine 1 stages.
    const seen = new Set([L.staging.E1.join()]), q = [L.staging.E1];
    while (q.length) {
      const [x, y] = q.pop();
      E.near(s, x, y).forEach(n => {
        const e = s.edges[n.key];
        if (!e || e.kind === 'wall' || seen.has(n.x + ',' + n.y)) return;
        seen.add(n.x + ',' + n.y); q.push([n.x, n.y]);
      });
    }
    L.interior.forEach(c => assert.ok(seen.has(c.join()), 'cannot reach ' + c));
  });

  test(id + ': search totals and the review use this building', () => {
    const s = quiet({ layout: id });
    assert.deepEqual(E.searchProgress(s), { done: 0, total: E.LAYOUTS[id].total });
    const text = E.afterAction(s).lines.join(' ');
    assert.ok(text.includes('0 of ' + E.LAYOUTS[id].total + ' areas') && text.includes(E.LAYOUTS[id].name));
    E.LAYOUTS[id].interior.forEach(([x, y]) => { s.searched[y][x] = true; });
    E.act(s, 'E1', { type: 'move', dir: 'W' });
    assert.equal(s.over && s.over.outcome, 'controlled');
  });

  test(id + ': the chosen origin and occupants are used', () => {
    for (const origin of E.LAYOUTS[id].origins) {
      const s = E.newGame({ seed: 5, layout: id, origin, occupants: '3' });
      assert.equal(s.origin, origin);
      assert.equal(s.victims.length, 3);
      assert.deepEqual(s.setup, { origin, occupants: 3 });
    }
    assert.deepEqual(E.newGame({ seed: 5, layout: id, origin: 'zz' }).setup, { origin: null, occupants: 'random' });
  });
}
test('the ranch is the default building, and an unknown one is an error', () => {
  assert.equal(E.newGame({ seed: 1 }).layout, 'ranch');
  assert.equal(E.LAYOUTS.ranch.total, 48);
  assert.throws(() => E.newGame({ layout: 'castle' }), /Unknown building/);
  assert.throws(() => E.newGame({ layout: 'constructor' }), /Unknown building/);
});
test('saves from another version, or damaged saves, are not resumed', () => {
  const s = E.newGame({ seed: 1, layout: 'twostory' });
  assert.equal(E.canResume(JSON.parse(JSON.stringify(s))), true);
  const old = JSON.parse(JSON.stringify(s)); old.version = 2; delete old.layout;
  [null, {}, 'x', old, Object.assign({}, s, { layout: 'castle' }), Object.assign({}, s, { layout: 'ranch' }), Object.assign({}, s, { hazard: null })]
    .forEach(bad => assert.equal(E.canResume(bad), false));
});

// ---------------------------------------------------------------- stairs
const [LOW_X, LOW_Y, HIGH_X, HIGH_Y] = E.LAYOUTS.twostory.stairs[0];
test('stairs: a crew climbs and comes down for RULES.stairCost, or 1 more while carrying', () => {
  const s = quiet({ layout: 'twostory' }), l1 = crew(s, 'L1');
  l1.x = LOW_X; l1.y = LOW_Y;
  assert.ok(!E.legalActions(s, 'L1').some(a => a.dir === 'DOWN'));
  assert.equal(E.legalActions(s, 'L1').find(a => a.dir === 'UP').cost, R.stairCost);
  assert.ok(E.act(s, 'L1', { type: 'move', dir: 'UP' }));
  assert.deepEqual([l1.x, l1.y, l1.ap], [HIGH_X, HIGH_Y, R.apPerTurn - R.stairCost]);
  assert.equal(E.floorOf(s, l1.x), 1);
  l1.ap = R.apPerTurn;
  s.victims.push({ id: 'V1', x: HIGH_X, y: HIGH_Y, state: 'found', ten: 7, by: null });
  assert.ok(E.act(s, 'L1', { type: 'lift', target: 'V1' }));
  assert.ok(E.act(s, 'L1', { type: 'move', dir: 'DOWN' }));
  assert.deepEqual([l1.x, l1.y, l1.ap], [LOW_X, LOW_Y, R.apPerTurn - 1 - R.stairCost - 1]);
});
test('stairs: nobody can climb into fire', () => {
  const s = quiet({ layout: 'twostory' }), l1 = crew(s, 'L1');
  l1.x = LOW_X; l1.y = LOW_Y; s.hazard[HIGH_Y][HIGH_X] = 2;
  assert.ok(!E.legalActions(s, 'L1').some(a => a.type === 'move' && a.dir === 'UP'));
});
test('stairs: smoke goes up much more often than down', () => {
  const spread = (fx, fy, tx, ty) => {
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = quiet({ seed, layout: 'twostory' });
      s.hazard[fy][fx] = 1;
      E.firePhase(s, false);
      if (s.hazard[ty][tx] > 0) n++;
    }
    return n / 400;
  };
  const up = spread(LOW_X, LOW_Y, HIGH_X, HIGH_Y), down = spread(HIGH_X, HIGH_Y, LOW_X, LOW_Y);
  assert.ok(Math.abs(up - R.stairSmokeUp) < 0.06, 'up ' + up);
  assert.ok(Math.abs(down - R.stairSmokeDown) < 0.06, 'down ' + down);
});
test('stairs: fire below ignites smoke above more often than the other way round', () => {
  const ignites = (fx, fy, tx, ty) => {
    let n = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const s = quiet({ seed, layout: 'twostory' });
      s.hazard[fy][fx] = 2; s.hazard[ty][tx] = 1;
      E.firePhase(s, false);
      if (s.hazard[ty][tx] === 2) n++;
    }
    return n / 1000;
  };
  const up = ignites(LOW_X, LOW_Y, HIGH_X, HIGH_Y), down = ignites(HIGH_X, HIGH_Y, LOW_X, LOW_Y);
  assert.ok(Math.abs(up - R.igniteBase * R.stairIgniteUp) < 0.05, 'up ' + up);
  assert.ok(Math.abs(down - R.igniteBase * R.stairIgniteDown) < 0.04, 'down ' + down);
});
test('upstairs windows let air in when they fail, but nobody can use them to get in or out', () => {
  const s = quiet({ layout: 'twostory' }), l1 = crew(s, 'L1');
  const w = E.edgeAt(s, 10, 2, 9, 2);             // bedroom 1
  assert.equal(w.upper, true);
  l1.x = 10; l1.y = 2; s.hazard[2][11] = 1;
  assert.ok(!E.legalActions(s, 'L1').some(a => a.dir === 'W'));
  l1.x = 4; l1.y = 0; s.hazard[2][11] = 0; s.hazard[2][10] = 2;
  for (let i = 0; i < R.windowFails; i++) E.firePhase(s, false);
  assert.equal(w.broken, true);
  assert.equal(E.canPass(w), false);
  assert.equal(E.spreads(w), true);
});
test('mobile home: its own numbers apply there and nowhere else', () => {
  const s = quiet({ layout: 'mobile' }), limit = E.rulesFor(s).doorBurnThrough;
  assert.ok(limit < R.doorBurnThrough);
  const door = E.edgeAt(s, 3, 4, 3, 5);           // bedroom 1
  s.hazard[4][3] = 2;
  for (let i = 1; i < limit; i++) E.firePhase(s, false);
  assert.equal(door.open, false);
  E.firePhase(s, false);
  assert.equal(door.open, true);
  assert.deepEqual(E.rulesFor(quiet()), R);
});

// ---------------------------------------------------------------- Auto IC
test('Auto IC: Engine 1 at full stretch, low on air, still finds its way out along the line', () => {
  const s = quiet({ layout: 'mobile' }), e1 = crew(s, 'E1');
  Object.values(s.edges).forEach(e => { if (e.kind === 'door' && !e.exterior) e.open = true; });
  e1.x = 3; e1.y = 1;                             // 11 areas of hose from the living room window
  e1.lineFrom = { x: 5, y: 0 };
  E.edgeAt(s, 5, 1, 5, 0).broken = true;
  Object.values(s.edges).forEach(e => { if (e.kind === 'window' && !e.broken) e.kind = 'wall'; });
  e1.air = 4; e1.lowAir = true;
  for (let i = 0; i < 5 && inside(s, e1); i++) { E.autoTurn(s, 'coordinated'); E.endTurn(s); }
  assert.equal(e1.down, false);
  assert.equal(inside(s, e1), false);
});
test('Auto IC: a crew without the air to carry a victim out goes for a fresh bottle first', () => {
  const setUp = air => {
    const s = quiet({ layout: 'twostory' }), l1 = crew(s, 'L1');
    Object.values(s.edges).forEach(e => { if (e.kind === 'door') { e.open = true; e.locked = false; } });
    s.victims.push({ id: 'V1', x: 16, y: 1, state: 'found', ten: 7, by: null });
    l1.x = 16; l1.y = 1; l1.air = air;
    s.claims.V1 = 'L1';
    E.autoTurn(s, 'coordinated');
    return l1;
  };
  assert.equal(setUp(20).carrying && setUp(20).carrying.id, 'V1');
  assert.equal(setUp(8).carrying, null);
});

// ---------------------------------------------------------------- known issues
// These describe how the rules could work, not how they work today. They are
// waiting for a decision, so they are skipped. Don't change the rules to pass them.
test('KNOWN ISSUE: the game says so when a player leaves no RIC outside', {
  skip: 'Rule decision pending (review F1): two in, two out is an Auto IC policy, and a player can break it without any warning',
}, () => {
  const s = quiet();
  s.crews.forEach((c, i) => { c.x = 1 + i; c.y = 3; });
  s.events = [];
  E.endTurn(s);
  assert.ok(s.events.some(e => /RIC|two out/i.test(e.text)));
});
test('KNOWN ISSUE: the all-clear ending can be reached while the fire still burns', {
  skip: 'Rule decision pending (review F2): search needs every area, and a burning area cannot be searched, so all_clear never happens on the ranch',
}, () => {
  let n = 0;
  for (const policy of POLICIES) n += E.runBenchmark({ games: 500, policy, seed: 1 }).outcomes.all_clear;
  assert.ok(n > 0);
});
test('KNOWN ISSUE: a charged line does not protect Engine 1 every single time', {
  skip: 'Rule decision pending (review F4): Engine 1 with a line always holds its area against fire',
}, () => {
  let driven = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = quiet({ seed }), e1 = crew(s, 'E1');
    e1.x = 2; e1.y = 5; e1.lineFrom = { x: 0, y: 5 };
    s.hazard[5][2] = 1;
    [[1, 5], [2, 4], [2, 6]].forEach(([x, y]) => { s.hazard[y][x] = 2; });
    E.firePhase(s, false);
    if (e1.down || e1.x !== 2 || e1.y !== 5 || s.hazard[5][2] === 2) driven++;
  }
  assert.ok(driven > 0);
});
