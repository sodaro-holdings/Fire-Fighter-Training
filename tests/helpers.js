// Shared by the tests and tools/record-baseline.js.
'use strict';
const E = require('../game/engine.js');

// A finished game in one short string: outcome, end turn, rescued, lost, maydays.
const fingerprint = s => [s.over ? s.over.outcome : 'unfinished', s.over ? s.over.turn : s.turn,
  s.stats.rescued, s.stats.lost, s.stats.maydays].join(' ');

const crew = (s, id) => s.crews.find(c => c.id === id);
const inside = (s, c) => E.interior(s, c.x, c.y);
const mayday = s => s.crews.some(c => c.down);

// A building with no fire, no smoke, nobody inside and every door shut, so a test
// can set up exactly the situation it wants.
function quiet(opts) {
  const s = E.newGame(Object.assign({ seed: 1, occupants: 0 }, opts));
  s.hazard.forEach(row => row.fill(0));
  s.burn.forEach(row => row.fill(0));
  Object.values(s.rooms).forEach(r => { r.rollover = r.flashed = r.cooled = false; });
  Object.values(s.edges).forEach(e => {
    e.fireTurns = 0;
    if (e.kind === 'door') { e.open = false; delete e.burned; }
    if (e.kind === 'window') e.broken = false;
  });
  s.damage = 0; s.structWarned = false; s.events = [];
  return s;
}

// Plays a game with the Auto IC the way autoPlay does, calling check(s, when) after
// every crew phase ('crews') and every fire phase ('fire').
function playWatched(s, policy, check) {
  let guard = 0;
  while (!s.over && guard++ < 70) {
    E.autoTurn(s, policy);
    check(s, 'crews');
    if (!s.over && policy !== 'independent' && E.canDeclareAllClear(s) && E.counts(s).fire === 0) E.declareAllClear(s);
    if (!s.over) { E.endTurn(s); check(s, 'fire'); }
  }
  return s;
}

module.exports = { E, fingerprint, crew, inside, mayday, quiet, playWatched };
