// Fireground engine tests. Node only, no packages.
// Run from the repo folder: node --test "tests/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, crew, inside, mayday, quiet } = require('./helpers.js');
const LAYOUTS = Object.keys(E.LAYOUTS);
const R = E.RULES;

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
  const old = JSON.parse(JSON.stringify(s)); old.version = 3; delete old.second;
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

// ---------------------------------------------------------------- hose reach
test('Auto IC: Engine 1 at full stretch backs up along its line to search a room it passed', () => {
  const s = quiet({ layout: 'mobile' }), e1 = crew(s, 'E1');
  Object.values(s.edges).forEach(e => {
    if (e.kind === 'door' && !e.exterior) e.open = true;
    if (e.kind === 'window') e.kind = 'wall';
  });
  Object.assign(E.edgeAt(s, 5, 1, 5, 0), { kind: 'window', broken: true });
  e1.x = 3; e1.y = 1; e1.lineFrom = { x: 5, y: 0 };                // 11 areas in: no hose left
  s.crews.filter(c => c !== e1).forEach(c => { c.out = true; });
  s.searched.forEach(row => row.fill(true)); s.searched[3][4] = false;   // the hall bath
  E.autoTurn(s, 'independent');
  assert.notDeepEqual([e1.x, e1.y], [3, 1]);
});

// ---------------------------------------------------------------- water and Engine 1
// Engine 1 in smoke in the den with fire on three sides.
function exposed(seed) {
  const s = quiet({ seed }), e1 = crew(s, 'E1');
  e1.x = 2; e1.y = 5; e1.lineFrom = { x: 0, y: 5 };
  s.hazard[5][2] = 1;
  [[1, 5], [2, 4], [2, 6]].forEach(([x, y]) => { s.hazard[y][x] = 2; });
  return s;
}
test('a charged line does not protect Engine 1 every single time', () => {
  let driven = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = exposed(seed), e1 = crew(s, 'E1');
    E.firePhase(s, false);
    if (e1.down || e1.x !== 2 || e1.y !== 5 || s.hazard[5][2] === 2) driven++;
  }
  assert.ok(driven > 0);
});
test('water protects only the area it was put on, and only for RULES.waterHolds fire phases', () => {
  let other = 0, later = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = exposed(seed);
    s.hazard[4][1] = 1;                            // another smoky area next to fire, no water on it
    assert.ok(E.act(s, 'E1', { type: 'water', dir: 'here' }));
    s.hazard[5][2] = 1;                            // smoke rolls straight back in
    assert.equal(s.wet[5][2], R.waterHolds);
    for (let i = 0; i < R.waterHolds; i++) {
      E.firePhase(s, false);
      assert.equal(s.hazard[5][2], 1, 'held, seed ' + seed);
      assert.equal(crew(s, 'E1').down, false);
      if (s.hazard[4][1] === 2) other++;
      s.rooms.D.rollover = false;
    }
    assert.equal(s.wet[5][2], 0);
    E.firePhase(s, false);
    if (s.hazard[5][2] === 2) later++;
  }
  assert.ok(other > 0, 'the area without water can ignite');
  assert.ok(later > 0, 'the protection runs out');
});
test('a flashover takes an area with water on it, and Engine 1 with it, unless the room was cooled', () => {
  const s = rolloverInDen(), e1 = crew(s, 'E1');
  s.hazard[5][2] = 1;
  assert.ok(E.act(s, 'E1', { type: 'water', dir: 'here' }));   // clears smoke, which is not gas cooling
  E.firePhase(s, false);
  assert.equal(s.rooms.D.flashed, true);
  assert.equal(e1.down, true);
});

// ---------------------------------------------------------------- all clear
function searchedQuiet(layout) {
  const s = quiet({ layout });
  E.LAYOUTS[layout].interior.forEach(([x, y]) => { s.searched[y][x] = true; s.second[y][x] = true; });
  return s;
}
test('all clear needs the primary, the secondary, everyone accounted for and no mayday', () => {
  const ready = change => {
    const s = searchedQuiet('ranch');
    s.hazard[1][1] = 2; s.searched[1][1] = s.second[1][1] = false;   // on fire, so it can't be searched
    if (change) change(s);
    return E.canDeclareAllClear(s);
  };
  assert.equal(ready(), true);
  assert.equal(ready(s => { s.searched[4][4] = false; }), false);
  assert.equal(ready(s => { s.second[4][4] = false; }), false);
  assert.equal(ready(s => { s.hazard[1][1] = 1; }), false, 'fire knocked down: now it has to be searched');
  assert.equal(ready(s => { s.victims.push({ id: 'V1', x: 4, y: 4, state: 'found', ten: 7 }); }), false);
  assert.equal(ready(s => { s.victims.push({ id: 'V1', x: 4, y: 4, state: 'lost', ten: 0 }); }), true);
  assert.equal(ready(s => { crew(s, 'L1').down = true; }), false);
});
test('the all clear is logged once, with its minute, and does not end the game by itself', () => {
  const s = searchedQuiet('ranch');
  s.hazard[1][1] = 2;
  for (let i = 0; i < 2; i++) { E.act(s, 'L1', { type: 'move', dir: 'E' }); E.endTurn(s); s.hazard.forEach(r => r.fill(0)); s.hazard[1][1] = 2; }
  assert.equal(s.stats.allClear, 1);
  assert.equal(s.over, null);
  assert.equal(s.events.filter(e => /^ALL CLEAR/.test(e.text)).length, 1);
  assert.match(s.events.find(e => /^ALL CLEAR/.test(e.text)).text, /still burning/);
});
test('the secondary search comes after the primary, costs RULES.secondaryCost and covers the room', () => {
  const s = quiet(), l1 = crew(s, 'L1');
  l1.x = 1; l1.y = 5; s.searched[5][1] = true; s.hazard[1][1] = 2;
  const offer = () => E.legalActions(s, 'L1').find(a => a.type === 'secondary');
  assert.equal(offer(), undefined);
  E.LAYOUTS.ranch.roomCells.D.forEach(([x, y]) => { s.searched[y][x] = true; });
  assert.equal(offer().cost, R.secondaryCost);
  assert.ok(E.act(s, 'L1', offer()));
  assert.equal(E.counts(s).secondary, 6);
  assert.equal(offer(), undefined);
});

// ---------------------------------------------------------------- two in, two out
test('the game says so when a player leaves no RIC outside', () => {
  const s = quiet();
  s.crews.forEach((c, i) => { c.x = 1 + i; c.y = 3; });
  s.events = [];
  E.endTurn(s);
  assert.ok(s.events.some(e => /RIC|two out/i.test(e.text)));
  assert.deepEqual(s.stats.twoOut, [1]);
});
// Puts a crew just outside the open front door (1,0), and the others on the lawn.
function atTheDoor(id) {
  const s = quiet();
  E.edgeAt(s, 1, 0, 1, 1).open = true;
  s.crews.forEach(c => { c.x = 5; c.y = 0; });
  crew(s, id).x = 1;
  return s;
}
const goIn = (s, id) => E.act(s, id, { type: 'move', dir: 'S' });
test('two in, two out: going in with the RIC outside is fine; sending the RIC in is a violation, not a block', () => {
  const ok = atTheDoor('L1');
  assert.ok(goIn(ok, 'L1')); E.endTurn(ok);
  assert.deepEqual(ok.stats.twoOut, []);
  assert.ok(E.afterAction(ok).lines.includes('Two in, two out: kept.'));

  const s = atTheDoor('E2');
  assert.ok(goIn(s, 'E2'), 'the player is not stopped');
  assert.equal(inside(s, crew(s, 'E2')), true);
  assert.deepEqual(s.stats.twoOut, [1]);
  assert.equal(s.events[s.events.length - 1].type, 'violation');
  E.endTurn(s);
  assert.deepEqual(s.stats.twoOut, [1], 'once a minute');
  E.endTurn(s);
  assert.deepEqual(s.stats.twoOut, [1, 2], 'and every minute it goes on');
  const r = E.afterAction(s);
  assert.ok(r.lines.some(t => /VIOLATION.*minutes 1, 2/.test(t)));
  assert.ok(r.lessons.some(l => l.topic === 'Two in, two out'));
  assert.equal(r.score.total, 100 - 2 * E.SCORE.twoOut);
});
test('two in, two out: in a mayday the RIC may go in, but another crew may not follow it', () => {
  const s = atTheDoor('E2'), l1 = crew(s, 'L1'), e1 = crew(s, 'E1');
  l1.x = 4; l1.y = 3; l1.down = true;
  assert.ok(goIn(s, 'E2')); E.endTurn(s);
  assert.deepEqual(s.stats.twoOut, []);
  e1.x = 1; e1.y = 0; crew(s, 'E2').y = 3;
  assert.ok(goIn(s, 'E1'));
  assert.deepEqual(s.stats.twoOut, [2]);
});
test('two in, two out: anyone may answer a mayday when no RIC is left to send', () => {
  const s = atTheDoor('E1'), e2 = crew(s, 'E2');
  e2.x = 4; e2.y = 3; e2.down = true;
  assert.ok(goIn(s, 'E1'));
  assert.deepEqual(s.stats.twoOut, []);
});
test('Auto IC: takes over from a player who left no RIC outside, and pulls the crews out', () => {
  const s = quiet();
  s.crews.forEach((c, i) => { c.x = 1 + i; c.y = 3; });
  for (let i = 0; i < 4; i++) { E.autoTurn(s, 'coordinated'); E.endTurn(s); }
  assert.equal(E.twoOutBroken(s), false);
});
test('the score is 100 less the listed points, and never below 0', () => {
  const s = quiet();
  assert.deepEqual(E.score(s), { total: 100, off: [] });
  s.stats.lost = 2; s.stats.maydays = 1;
  const r = E.score(s);
  assert.equal(r.total, 100 - 2 * E.SCORE.victim - E.SCORE.mayday);
  assert.equal(r.off.length, 2);
  s.stats.twoOut = Array.from({ length: 30 }, (_, i) => i + 1);
  assert.equal(E.score(s).total, 0);
});
