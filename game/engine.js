/*
 * Fireground (beta): game engine.
 *
 * Original code by Sodaro Holdings, 2026. The rules are our own and are listed,
 * with their verification status, in docs/game-rules.md.
 * The design was informed by our review of a reference simulation
 * (docs/upstream-review.md). No code from that repository is used: it has no license.
 *
 * No dependencies. Works in the browser (window.FireEngine) and in Node (require).
 * The game state is plain JSON, so it can be saved, shared or sent to an AI agent.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FireEngine = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  const W = 10, H = 8;                 // grid including a one-cell yard around the house

  // Tunable rules. Anything marked "verify" in docs/game-rules.md is a training
  // assumption, not a fire-service fact, until an instructor checks it.
  const RULES = {
    apPerTurn: 4,          // actions per crew per turn (one turn is about one minute)
    airFull: 20,           // air units in a full bottle
    lowAir: 7,             // low-air alarm at about one third of a bottle (verify)
    hoseReach: 11,         // cells a hand line reaches past the point of entry
    maydayLimit: 5,        // turns a downed crew can wait for RIC
    collapseAt: 150,       // structural damage that forces defensive operations
    turnLimit: 60,
    victimTenability: 7,   // turns a victim survives in smoke
    doorBurnThrough: 5,    // turns of fire before a closed door fails
    windowFails: 3,        // turns of fire before a window fails
    preburn: 3,            // fire phases before the first crew arrives
    secondAlarmAt: 8,      // minute the second-alarm engine arrives and takes over RIC (game assumption)
  };

  // Single-story ranch home. Rows y = 1..6, columns x = 1..8.
  const LAYOUT = [
    'LLKKAABB',
    'LLKKAABB',
    'HHHHHHHH',
    'DDGGTTCC',
    'DDGGTTCC',
    'DDGGUUCC',
  ];
  const ROOM_NAMES = {
    L: 'Living room', K: 'Kitchen', A: 'Bedroom 1', B: 'Bedroom 2', H: 'Hallway',
    D: 'Den', G: 'Garage', T: 'Bathroom', C: 'Bedroom 3', U: 'Utility room',
  };
  // Openings without a door (archways): living room to kitchen and to the hallway.
  const OPENINGS = [[2, 1, 3, 1], [2, 2, 3, 2], [1, 2, 1, 3], [2, 2, 2, 3]];
  const INTERIOR_DOORS = [
    [3, 2, 3, 3], // kitchen - hallway
    [5, 2, 5, 3], // bedroom 1
    [7, 2, 7, 3], // bedroom 2
    [1, 3, 1, 4], // den
    [3, 3, 3, 4], // garage - hallway
    [5, 3, 5, 4], // bathroom
    [7, 3, 7, 4], // bedroom 3
    [4, 6, 5, 6], // garage - utility room
  ];
  // Side A is the street side (top). Facing the house from the street, B is on the
  // left (the right edge of the map), C is the rear and D is on the right.
  const EXTERIOR = [
    { a: [1, 1], b: [1, 0], kind: 'door', name: 'Front door', side: 'A', locked: true },
    { a: [4, 1], b: [4, 0], kind: 'door', name: 'Kitchen door', side: 'A' },
    { a: [6, 6], b: [6, 7], kind: 'door', name: 'Back door', side: 'C' },
    { a: [3, 6], b: [3, 7], kind: 'door', name: 'Garage door', side: 'C', heavy: true },
    { a: [5, 1], b: [5, 0], kind: 'window', name: 'Bedroom 1 window', side: 'A' },
    { a: [8, 1], b: [9, 1], kind: 'window', name: 'Bedroom 2 window', side: 'B' },
    { a: [8, 5], b: [9, 5], kind: 'window', name: 'Bedroom 3 window', side: 'B' },
    { a: [1, 5], b: [0, 5], kind: 'window', name: 'Den window', side: 'D' },
  ];
  const DIRS = [
    { k: 'N', dx: 0, dy: -1, name: 'north' },
    { k: 'E', dx: 1, dy: 0, name: 'east' },
    { k: 'S', dx: 0, dy: 1, name: 'south' },
    { k: 'W', dx: -1, dy: 0, name: 'west' },
  ];
  const DIR = {};
  DIRS.forEach(d => { DIR[d.k] = d; });

  const OUTCOMES = {
    controlled: { label: 'Fire under control', success: true },
    all_clear: { label: 'All clear: search complete, defensive operations', success: true },
    collapse: { label: 'Collapse: the building was lost', success: false },
    lodd: { label: 'Firefighter lost', success: false },
    extended: { label: 'Extended operations: time limit reached', success: false },
  };

  // ---------------------------------------------------------------- helpers
  function rand(s) {
    // mulberry32: small, fast, and its whole state is one number we keep in s.rng
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(s, list) { return list[Math.floor(rand(s) * list.length)]; }
  function grid(v) { const g = []; for (let y = 0; y < H; y++) { g.push(new Array(W).fill(v)); } return g; }
  function inBounds(x, y) { return x >= 0 && x < W && y >= 0 && y < H; }
  function interior(x, y) { return x >= 1 && x <= 8 && y >= 1 && y <= 6; }
  function room(x, y) { return interior(x, y) ? LAYOUT[y - 1][x - 1] : null; }
  function ekey(x1, y1, x2, y2) {
    return (y1 < y2 || (y1 === y2 && x1 < x2))
      ? x1 + ',' + y1 + '|' + x2 + ',' + y2
      : x2 + ',' + y2 + '|' + x1 + ',' + y1;
  }
  function parseKey(k) { return k.split('|').map(p => p.split(',').map(Number)); }
  function edgeAt(s, x1, y1, x2, y2) { return s.edges[ekey(x1, y1, x2, y2)]; }
  function canPass(e) { return !!e && (e.kind === 'open' || (e.kind === 'door' && e.open) || e.kind === 'window'); }
  function spreads(e) { return !!e && (e.kind === 'open' || (e.kind === 'door' && e.open) || (e.kind === 'window' && e.broken)); }
  function roomCells(code) {
    const out = [];
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (room(x, y) === code) out.push([x, y]);
    return out;
  }
  function crewById(s, id) { return s.crews.find(c => c.id === id); }
  function lname(n) { return n.charAt(0).toLowerCase() + n.slice(1); }
  function log(s, type, text) { s.events.push({ turn: s.turn, type: type, text: text }); }

  function buildEdges(s) {
    const edges = {};
    const opening = {}, door = {}, ext = {};
    OPENINGS.forEach(p => { opening[ekey(p[0], p[1], p[2], p[3])] = true; });
    INTERIOR_DOORS.forEach(p => { door[ekey(p[0], p[1], p[2], p[3])] = p; });
    EXTERIOR.forEach(e => { ext[ekey(e.a[0], e.a[1], e.b[0], e.b[1])] = e; });
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const nx = x + dx, ny = y + dy;
          if (!inBounds(nx, ny)) continue;
          const k = ekey(x, y, nx, ny);
          const ia = interior(x, y), ib = interior(nx, ny);
          let e;
          if (!ia && !ib) e = { kind: 'open', yard: true };
          else if (ia && ib) {
            if (room(x, y) === room(nx, ny) || opening[k]) e = { kind: 'open' };
            else if (door[k]) {
              const ra = room(x, y), rb = room(nx, ny);
              const named = ra === 'H' ? rb : ra;
              e = { kind: 'door', open: rand(s) < 0.6, name: ROOM_NAMES[named] + ' door' };
            } else e = { kind: 'wall' };
          } else {
            const d = ext[k];
            if (!d) e = { kind: 'wall', exterior: true };
            else if (d.kind === 'door') {
              e = { kind: 'door', open: false, exterior: true, name: d.name, side: d.side, locked: !!d.locked, heavy: !!d.heavy };
            } else e = { kind: 'window', broken: false, exterior: true, name: d.name, side: d.side };
          }
          e.fireTurns = 0;
          edges[k] = e;
        }
      }
    }
    return edges;
  }

  function countHaz(s, h) {
    let n = 0;
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (s.hazard[y][x] === h) n++;
    return n;
  }
  function countVents(s) {
    let n = 0;
    for (const k in s.edges) { const e = s.edges[k]; if (e.exterior && spreads(e)) n++; }
    return n;
  }
  function searchProgress(s) {
    let done = 0;
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (s.searched[y][x]) done++;
    return { done: done, total: 48 };
  }
  function searchDone(s) { return searchProgress(s).done === 48; }
  function victimsInside(s) { return s.victims.filter(v => v.state === 'found' || v.state === 'carried').length; }
  function anyDown(s) { return s.crews.some(c => c.down); }
  function nearFire(s, x, y) {
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (!interior(nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = edgeAt(s, x, y, nx, ny);
      if (e && e.kind !== 'wall' && !(e.kind === 'door' && !e.open)) return true;
    }
    return false;
  }
  function counts(s) {
    const v = { total: s.victims.length, hidden: 0, found: 0, carried: 0, rescued: 0, lost: 0 };
    s.victims.forEach(x => { v[x.state]++; });
    return {
      fire: countHaz(s, 2), smoke: countHaz(s, 1), search: searchProgress(s),
      damage: s.damage, damagePct: Math.min(100, Math.round(100 * s.damage / RULES.collapseAt)), victims: v,
    };
  }

  // ---------------------------------------------------------------- setup
  function makeCrew(id, name, role, x, y) {
    return {
      id: id, name: name, role: role, x: x, y: y, prev: null, ap: RULES.apPerTurn, air: RULES.airFull,
      lowAir: false, lowAirTurns: 0, worked: false, down: false, downWhy: null, downTurns: 0,
      carriedBy: null, carrying: null, lineFrom: null, out: false,
    };
  }

  function newGame(opts) {
    opts = opts || {};
    const seed = (opts.seed !== undefined && opts.seed !== null && opts.seed !== '' && !isNaN(+opts.seed))
      ? (+opts.seed >>> 0) : (Math.floor(Math.random() * 2147483647) >>> 0);
    const s = {
      version: 2, seed: seed, rng: seed, turn: 0, over: null,
      secondAlarm: { at: RULES.secondAlarmAt, arrived: null, handover: null },
      hazard: grid(0), burn: grid(0), searched: grid(false),
      victims: [], crews: [], rooms: {}, claims: {}, damage: 0, events: [], structWarned: false,
      stats: {
        firstWater: null, searchDone: null, found: 0, rescued: 0, lost: 0, maydays: 0, maydaysResolved: 0,
        lowAir: 0, doorControl: 0, flashovers: 0, burnThrough: 0, retreats: 0,
      },
    };
    s.edges = buildEdges(s);
    Object.keys(ROOM_NAMES).forEach(code => { s.rooms[code] = { rollover: false, flashed: false, cooled: false }; });

    // Where the fire starts
    const origins = ['K', 'A', 'B', 'C', 'D', 'G', 'L'];
    const origin = (opts.origin && origins.indexOf(opts.origin) >= 0) ? opts.origin : pick(s, origins);
    const start = pick(s, roomCells(origin));
    s.hazard[start[1]][start[0]] = 2;
    s.origin = origin;

    // Occupants: bedrooms are the most likely places, but not the only ones.
    let n;
    if (opts.occupants !== undefined && opts.occupants !== null && opts.occupants !== 'random' && opts.occupants !== '') {
      n = Math.max(0, Math.min(4, Math.floor(+opts.occupants) || 0));
    } else {
      const r = rand(s);
      n = r < 0.15 ? 0 : r < 0.5 ? 1 : r < 0.8 ? 2 : 3;
    }
    const used = {};
    used[start[0] + ',' + start[1]] = true;
    for (let i = 0; i < n; i++) {
      let cell, tries = 0;
      do {
        const code = rand(s) < 0.6 ? pick(s, ['A', 'B', 'C']) : pick(s, ['L', 'K', 'H', 'D', 'T', 'U']);
        cell = pick(s, roomCells(code));
        tries++;
      } while (used[cell[0] + ',' + cell[1]] && tries < 50);
      used[cell[0] + ',' + cell[1]] = true;
      s.victims.push({ id: 'V' + (i + 1), x: cell[0], y: cell[1], state: 'hidden', ten: RULES.victimTenability, by: null, lostAt: null, foundAt: null });
    }
    // What dispatch says can be wrong. Search everything anyway.
    const rr = rand(s);
    s.reported = rr < 0.15 ? 'unknown' : rr < 0.75 ? String(n) : String(Math.max(0, n + (rand(s) < 0.5 ? -1 : 1)));

    s.crews.push(makeCrew('E1', 'Engine 1', 'attack', 2, 0));
    s.crews.push(makeCrew('L1', 'Ladder 1', 'search', 3, 0));
    s.crews.push(makeCrew('E2', 'Engine 2', 'ric', 1, 0));

    for (let i = 0; i < RULES.preburn; i++) firePhase(s, true);
    s.turn = 1;
    const side = { L: 'A', K: 'A', A: 'A', B: 'B', C: 'B', D: 'D', G: 'C' }[origin];
    log(s, 'dispatch', 'Structure fire, single-story ranch home, Pearl River County. Smoke showing, fire visible in the ' +
      lname(ROOM_NAMES[origin]) + ' (Side ' + side + '). Occupants reported: ' + s.reported + '.');
    log(s, 'dispatch', 'Engine 1 has the attack line, Ladder 1 has primary search, Engine 2 is the rapid intervention crew (RIC). Second alarm requested: Engine 3 due at minute ' + RULES.secondAlarmAt + '.');
    return s;
  }

  // ---------------------------------------------------------------- fire phase
  function down(s, c, why) {
    if (c.down || c.out) return;
    c.down = true; c.downWhy = why; c.downTurns = 0; c.ap = 0;
    if (c.carrying) drop(s, c);
    s.stats.maydays++;
    log(s, 'mayday', 'MAYDAY: ' + c.name + ' ' + why + ' in the ' + lname(ROOM_NAMES[room(c.x, c.y)] || 'yard') + '. RIC, go.');
  }

  function firePhase(s, pre) {
    const hz = s.hazard;
    const next = hz.map(row => row.slice());

    // Doors and windows exposed to fire
    for (const k in s.edges) {
      const e = s.edges[k];
      if (e.kind !== 'door' && e.kind !== 'window') continue;
      const [a, b] = parseKey(k);
      const hot = (interior(a[0], a[1]) && hz[a[1]][a[0]] === 2) || (interior(b[0], b[1]) && hz[b[1]][b[0]] === 2);
      if (!hot) { e.fireTurns = 0; continue; }
      e.fireTurns++;
      if (e.kind === 'door' && !e.open && e.fireTurns >= RULES.doorBurnThrough) {
        e.open = true; e.burned = true; e.locked = false; s.stats.burnThrough++;
        log(s, 'fire', 'Fire burned through the ' + lname(e.name) + '.');
      }
      if (e.kind === 'window' && !e.broken && e.fireTurns >= RULES.windowFails) {
        e.broken = true;
        log(s, 'fire', 'Heat failed the ' + lname(e.name) + '. The fire is getting more air.');
      }
    }

    // Growth. Only interior cells can burn, and smoke next to fire can ignite.
    const vent = countVents(s);
    const pIgnite = Math.min(0.45, 0.16 + 0.07 * vent);
    for (let y = 1; y <= 6; y++) {
      for (let x = 1; x <= 8; x++) {
        const h = hz[y][x];
        if (h === 0) continue;
        if (h === 2) { s.burn[y][x]++; s.damage++; }
        for (const d of DIRS) {
          const nx = x + d.dx, ny = y + d.dy;
          if (!interior(nx, ny) || !spreads(edgeAt(s, x, y, nx, ny))) continue;
          if (h === 2) {
            if (hz[ny][nx] === 0 && rand(s) < 0.6) next[ny][nx] = Math.max(next[ny][nx], 1);
            else if (hz[ny][nx] === 1 && rand(s) < pIgnite) next[ny][nx] = 2;
          } else if (hz[ny][nx] === 0 && rand(s) < 0.3) {
            next[ny][nx] = Math.max(next[ny][nx], 1);
          }
        }
      }
    }

    // Crews whose cell is about to ignite
    if (!pre) {
      for (const c of s.crews) {
        if (c.out || c.down || !interior(c.x, c.y)) continue;
        if (next[c.y][c.x] !== 2 || hz[c.y][c.x] === 2) continue;
        if (c.role === 'attack' && c.lineFrom && !c.carrying) {
          next[c.y][c.x] = 1;
          log(s, 'fire', c.name + ' held the fire back with the line.');
        } else if (c.prev && canPass(edgeAt(s, c.x, c.y, c.prev.x, c.prev.y)) &&
                   (!interior(c.prev.x, c.prev.y) || next[c.prev.y][c.prev.x] !== 2)) {
          c.x = c.prev.x; c.y = c.prev.y; c.prev = null; s.stats.retreats++;
          log(s, 'fire', 'Heat drove ' + c.name + ' back.');
        } else {
          down(s, c, 'was caught by fire');
        }
      }
    }

    // Flashover: a warning (rollover) first, then the whole room lights up.
    for (const code of Object.keys(ROOM_NAMES)) {
      const cells = roomCells(code);
      let fires = 0, maxBurn = 0;
      cells.forEach(([x, y]) => { if (next[y][x] === 2) fires++; maxBurn = Math.max(maxBurn, s.burn[y][x]); });
      const st = s.rooms[code];
      const risky = fires * 2 >= cells.length && maxBurn >= 3 && fires < cells.length;
      if (!risky) { st.rollover = false; st.cooled = false; continue; }
      if (st.cooled) {
        // Water into the hot gas layer this turn: the rollover stops (gas cooling).
        if (st.rollover && !pre) log(s, 'attack', 'Gas cooling in the ' + lname(ROOM_NAMES[code]) + ' stopped the rollover.');
        st.rollover = false; st.cooled = false; continue;
      }
      if (!st.rollover) {
        st.rollover = true;
        if (!pre) log(s, 'warn', 'Rollover seen in the ' + lname(ROOM_NAMES[code]) + '. Flashover is close.');
        continue;
      }
      cells.forEach(([x, y]) => { next[y][x] = 2; });
      st.rollover = false; st.flashed = true; s.stats.flashovers++;
      log(s, 'fire', 'FLASHOVER in the ' + lname(ROOM_NAMES[code]) + '.');
      if (!pre) s.crews.forEach(c => { if (!c.out && !c.down && room(c.x, c.y) === code) down(s, c, 'was caught in the flashover'); });
    }
    s.hazard = next;

    // Victims
    for (const v of s.victims) {
      if (v.state !== 'hidden' && v.state !== 'found' && v.state !== 'carried') continue;
      const carrier = v.state === 'carried' ? crewById(s, v.by) : null;
      const x = carrier ? carrier.x : v.x, y = carrier ? carrier.y : v.y;
      if (!interior(x, y)) continue;
      const h = next[y][x];
      if (h === 1) v.ten--;
      if (h === 2 || v.ten <= 0) {
        const wasHidden = v.state === 'hidden';
        if (carrier) { carrier.carrying = null; v.x = x; v.y = y; }
        v.state = 'lost'; v.lostAt = s.turn; v.lostHidden = wasHidden; s.stats.lost++;
        if (!wasHidden) log(s, 'victim', 'A victim in the ' + lname(ROOM_NAMES[room(x, y)]) + ' did not survive.');
      }
    }
    // Downed crews in a burning cell lose time faster
    if (!pre) s.crews.forEach(c => { if (c.down && interior(c.x, c.y) && next[c.y][c.x] === 2) c.downTurns++; });

    if (!s.structWarned && s.damage >= RULES.collapseAt * 0.6) {
      s.structWarned = true;
      if (!pre) log(s, 'warn', 'Structural warning: the roof is sagging. Plan to be out before it fails.');
    }
  }

  // ---------------------------------------------------------------- turns and endings
  function end(s, outcome, note) {
    if (s.over) return;
    s.over = { outcome: outcome, turn: s.turn, label: OUTCOMES[outcome].label, success: OUTCOMES[outcome].success, note: note || '' };
    log(s, 'end', OUTCOMES[outcome].label + (note ? ' ' + note : '') + '.');
  }

  function checkEnd(s) {
    if (s.over) return;
    if (s.crews.some(c => c.down && c.downTurns > RULES.maydayLimit)) { end(s, 'lodd'); return; }
    if (s.damage >= RULES.collapseAt) {
      const inside = s.crews.filter(c => !c.out && interior(c.x, c.y)).length;
      end(s, 'collapse', inside ? '(' + inside + ' crew inside)' : '');
      return;
    }
    if (countHaz(s, 2) === 0 && searchDone(s) && victimsInside(s) === 0 && !anyDown(s)) { end(s, 'controlled'); return; }
    if (s.turn > RULES.turnLimit) end(s, 'extended');
  }

  function canDeclareAllClear(s) { return !s.over && searchDone(s) && victimsInside(s) === 0 && !anyDown(s); }
  function declareAllClear(s) {
    if (!canDeclareAllClear(s)) return false;
    end(s, countHaz(s, 2) === 0 ? 'controlled' : 'all_clear');
    return true;
  }

  function endTurn(s) {
    if (s.over) return s;
    firePhase(s, false);
    for (const c of s.crews) {
      if (c.out) continue;
      if (c.down) { if (!c.carriedBy) c.downTurns++; continue; }
      if (interior(c.x, c.y)) {
        c.air -= 1 + (c.worked ? 1 : 0);
        if (c.lowAir) c.lowAirTurns++;
        if (!c.lowAir && c.air <= RULES.lowAir) {
          c.lowAir = true; s.stats.lowAir++;
          log(s, 'air', c.name + ': low-air alarm (' + Math.max(0, c.air) + ' of ' + RULES.airFull + '). Time to get out.');
        }
        if (c.air <= 0) { c.air = 0; down(s, c, 'ran out of air'); }
      }
      c.worked = false;
      if (!c.down) c.ap = RULES.apPerTurn;
    }
    s.turn++;
    secondAlarm(s);
    checkEnd(s);
    return s;
  }

  // Second alarm: Engine 3 arrives, takes over as RIC, and Engine 2 is released to
  // search. The handover waits while a mayday is running, so a RIC is always outside.
  function secondAlarm(s) {
    const a = s.secondAlarm;
    if (!a || s.over) return;
    if (!a.arrived && s.turn >= a.at) {
      a.arrived = s.turn;
      s.crews.push(makeCrew('E3', 'Engine 3', 'ric', 0, 0));
      log(s, 'dispatch', 'Engine 3 (second alarm) is on scene and staging as the new RIC.');
    }
    if (a.arrived && !a.handover && !s.crews.some(c => c.down)) {
      const e2 = crewById(s, 'E2'), e3 = crewById(s, 'E3');
      if (e2 && e3 && e2.role === 'ric' && !e2.out && !e3.down && !e3.out) {
        e2.role = 'search';
        a.handover = s.turn;
        log(s, 'dispatch', 'RIC handed over to Engine 3. Engine 2 is released for search.');
      }
    }
  }

  // ---------------------------------------------------------------- actions
  function hoseLen(s, fromX, fromY, toX, toY) {
    // shortest stretch of hose from the point of entry, counted in interior cells
    const seen = {}, q = [[fromX, fromY, 0]];
    seen[fromX + ',' + fromY] = true;
    while (q.length) {
      const [x, y, d] = q.shift();
      if (x === toX && y === toY) return d;
      for (const dd of DIRS) {
        const nx = x + dd.dx, ny = y + dd.dy;
        if (!inBounds(nx, ny) || seen[nx + ',' + ny]) continue;
        if (!canPass(edgeAt(s, x, y, nx, ny))) continue;
        seen[nx + ',' + ny] = true;
        q.push([nx, ny, d + (interior(nx, ny) ? 1 : 0)]);
      }
    }
    return Infinity;
  }

  function unsearchedNear(s, c) {
    const out = [];
    const r = room(c.x, c.y);
    if (!r) return out;
    for (const d of DIRS) {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      if (room(nx, ny) !== r || s.searched[ny][nx] || s.hazard[ny][nx] === 2) continue;
      out.push([nx, ny]);
    }
    return out;
  }

  function legalActions(s, id) {
    const c = crewById(s, id), out = [];
    if (!c || s.over || c.out || c.down) return out;
    const inside = interior(c.x, c.y);
    const hands = !c.carrying;
    for (const d of DIRS) {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      if (!inBounds(nx, ny)) continue;
      const e = edgeAt(s, c.x, c.y, nx, ny);
      if (!e || e.kind === 'wall') continue;
      if (e.kind === 'door') {
        if (!e.open) {
          const forced = e.locked || e.heavy;
          out.push({ type: 'door', dir: d.k, cost: forced ? 2 : 1, label: (e.locked ? 'Force the ' : 'Open the ') + lname(e.name) + ' (' + d.name + ')' });
        } else if (!e.burned) {
          out.push({ type: 'door', dir: d.k, cost: 1, label: 'Close the ' + lname(e.name) + ' (' + d.name + ')' });
        }
      }
      if (canPass(e) && !(interior(nx, ny) && s.hazard[ny][nx] === 2)) {
        const cost = 1 + (e.kind === 'window' ? 1 : 0) + (c.carrying ? 1 : 0);
        const lineOk = !(c.role === 'attack' && c.lineFrom && interior(nx, ny) &&
          hoseLen(s, c.lineFrom.x, c.lineFrom.y, nx, ny) > RULES.hoseReach);
        if (lineOk) {
          out.push({ type: 'move', dir: d.k, cost: cost, label: e.kind === 'window' ? 'Go through the ' + lname(e.name) : 'Move ' + d.name });
        }
      }
      if (c.role === 'attack' && hands && interior(nx, ny) && s.hazard[ny][nx] > 0 && canPass(e)) {
        out.push({ type: 'water', dir: d.k, cost: 1, label: (s.hazard[ny][nx] === 2 ? 'Knock down fire ' : 'Clear smoke ') + d.name });
      }
    }
    if (c.role === 'attack' && hands && inside && s.hazard[c.y][c.x] === 1) out.push({ type: 'water', dir: 'here', cost: 1, label: 'Clear smoke here' });
    if (inside && unsearchedNear(s, c).length) out.push({ type: 'search', cost: 1, label: 'Search around you (' + lname(ROOM_NAMES[room(c.x, c.y)]) + ')' });
    const v = s.victims.find(x => x.state === 'found' && x.x === c.x && x.y === c.y);
    if (v && hands) out.push({ type: 'lift', target: v.id, cost: 1, label: 'Pick up the victim' });
    const dn = s.crews.find(o => o !== c && o.down && !o.carriedBy && o.x === c.x && o.y === c.y);
    if (dn && hands) out.push({ type: 'package', target: dn.id, cost: 2, label: 'Package ' + dn.name + ' (mayday)' });
    if (c.carrying) out.push({ type: 'drop', cost: 0, label: 'Put down' });
    if (!inside && c.air < RULES.airFull) out.push({ type: 'bottle', cost: 2, label: 'Change air bottle' });
    return out.filter(a => a.cost <= c.ap);
  }

  function markSearched(s, x, y, c) {
    if (!interior(x, y) || s.searched[y][x]) return;
    s.searched[y][x] = true;
    for (const v of s.victims) {
      if (v.state === 'hidden' && v.x === x && v.y === y) {
        v.state = 'found'; v.foundAt = s.turn; s.stats.found++;
        log(s, 'victim', c.name + ' found a victim in the ' + lname(ROOM_NAMES[room(x, y)]) + '.');
      }
    }
    if (searchDone(s) && s.stats.searchDone === null) {
      s.stats.searchDone = s.turn;
      log(s, 'search', 'Primary search complete.');
    }
  }

  function drop(s, c) {
    const t = c.carrying;
    if (!t) return;
    if (t.kind === 'victim') {
      const v = s.victims.find(x => x.id === t.id);
      v.state = 'found'; v.by = null; v.x = c.x; v.y = c.y;
    } else {
      const o = crewById(s, t.id);
      o.carriedBy = null; o.x = c.x; o.y = c.y;
    }
    c.carrying = null;
  }

  function deliver(s, c) {
    const t = c.carrying;
    if (!t) return;
    if (t.kind === 'victim') {
      const v = s.victims.find(x => x.id === t.id);
      v.state = 'rescued'; v.by = null; v.x = c.x; v.y = c.y; v.rescuedAt = s.turn; s.stats.rescued++;
      log(s, 'victim', c.name + ' brought a victim out to EMS.');
    } else {
      const o = crewById(s, t.id);
      o.carriedBy = null; o.down = false; o.out = true; o.x = c.x; o.y = c.y; s.stats.maydaysResolved++;
      log(s, 'mayday', o.name + ' is out and with EMS. Mayday resolved.');
    }
    c.carrying = null;
  }

  function act(s, id, a) {
    const c = crewById(s, id);
    if (!c || !a) return false;
    const legal = legalActions(s, id).find(x => x.type === a.type && (x.dir || null) === (a.dir || null) &&
      (x.target || null) === (a.target || null));
    if (!legal) return false;
    c.ap -= legal.cost;
    const d = DIR[a.dir];
    if (a.type === 'move') {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      const e = edgeAt(s, c.x, c.y, nx, ny);
      if (e.kind === 'window' && !e.broken) { e.broken = true; log(s, 'vent', c.name + ' took the ' + lname(e.name) + '. It is now open to air.'); }
      const wasIn = interior(c.x, c.y), nowIn = interior(nx, ny);
      if (c.role === 'attack' && !wasIn && nowIn && !c.lineFrom && !c.carrying) {
        c.lineFrom = { x: c.x, y: c.y };
        log(s, 'attack', c.name + ' stretched the line in through the ' + lname(e.name || 'opening') + '.');
      }
      if (c.role === 'attack' && wasIn && !nowIn) c.lineFrom = null;
      c.prev = { x: c.x, y: c.y };
      c.x = nx; c.y = ny;
      if (c.carrying) {
        c.worked = true;
        if (c.carrying.kind === 'crew') { const o = crewById(s, c.carrying.id); o.x = nx; o.y = ny; }
        if (!nowIn) deliver(s, c);
      }
      if (nowIn) markSearched(s, nx, ny, c);
    } else if (a.type === 'door') {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      const e = edgeAt(s, c.x, c.y, nx, ny);
      if (e.open) {
        e.open = false;
        const other = interior(nx, ny) && s.hazard[ny][nx] === 2;
        const mine = interior(c.x, c.y) && s.hazard[c.y][c.x] === 2;
        if (other || mine) { s.stats.doorControl++; log(s, 'door', c.name + ' closed the ' + lname(e.name) + ' on the fire (door control).'); }
      } else {
        if (e.locked) { e.locked = false; log(s, 'door', c.name + ' forced the ' + lname(e.name) + '.'); }
        e.open = true;
        if (legal.cost > 1) c.worked = true;
      }
    } else if (a.type === 'water') {
      let tx = c.x, ty = c.y;
      if (a.dir !== 'here') {
        tx = c.x + d.dx; ty = c.y + d.dy;
        const e = edgeAt(s, c.x, c.y, tx, ty);
        if (e.kind === 'window' && !e.broken) e.broken = true;
      }
      const was = s.hazard[ty][tx];
      s.hazard[ty][tx] = was === 2 ? 1 : 0;
      if (was === 2) s.rooms[room(tx, ty)].cooled = true;
      c.worked = true;
      if (was === 2 && s.stats.firstWater === null) {
        s.stats.firstWater = s.turn;
        log(s, 'attack', 'Water on the fire (' + c.name + ').');
      }
    } else if (a.type === 'search') {
      unsearchedNear(s, c).forEach(([x, y]) => markSearched(s, x, y, c));
    } else if (a.type === 'lift') {
      const v = s.victims.find(x => x.id === a.target);
      v.state = 'carried'; v.by = c.id; c.carrying = { kind: 'victim', id: v.id }; c.worked = true;
      if (c.role === 'attack') c.lineFrom = null;
    } else if (a.type === 'package') {
      const o = crewById(s, a.target);
      o.carriedBy = c.id; c.carrying = { kind: 'crew', id: o.id }; c.worked = true;
      log(s, 'mayday', c.name + ' has ' + o.name + ' packaged and is moving.');
    } else if (a.type === 'drop') {
      drop(s, c);
    } else if (a.type === 'bottle') {
      c.air = RULES.airFull; c.lowAir = false; c.lowAirTurns = 0;
      log(s, 'air', c.name + ' changed bottles.');
    }
    checkEnd(s);
    return true;
  }

  // ---------------------------------------------------------------- Auto IC
  // A tiny binary heap for Dijkstra.
  function Heap() { this.a = []; }
  Heap.prototype.push = function (v) {
    const a = this.a; a.push(v);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; const t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
  };
  Heap.prototype.pop = function () {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        const t = a[m]; a[m] = a[i]; a[i] = t; i = m;
      }
    }
    return top;
  };

  // First step on the cheapest path to any cell where goal(x, y) is true.
  function stepToward(s, c, goal) {
    const sk = c.x + ',' + c.y;
    const line = c.role === 'attack' && !c.carrying;
    const dist = {}, first = {}, hose = {};
    dist[sk] = 0;
    hose[sk] = line && c.lineFrom ? hoseLen(s, c.lineFrom.x, c.lineFrom.y, c.x, c.y) : 0;
    const heap = new Heap();
    heap.push([0, c.x, c.y]);
    while (heap.a.length) {
      const [d0, x, y] = heap.pop();
      const k = x + ',' + y;
      if (d0 > dist[k]) continue;
      if (k !== sk && goal(x, y)) return { action: first[k], goal: { x: x, y: y }, cost: d0 };
      for (const dd of DIRS) {
        const nx = x + dd.dx, ny = y + dd.dy;
        if (!inBounds(nx, ny)) continue;
        const e = edgeAt(s, x, y, nx, ny);
        if (!e || e.kind === 'wall') continue;
        if (interior(nx, ny) && s.hazard[ny][nx] === 2) continue;
        let cost = 1, needOpen = false;
        if (e.kind === 'door' && !e.open) { cost += (e.locked || e.heavy) ? 2 : 1; needOpen = true; }
        if (e.kind === 'window') cost += 1;
        if (c.carrying) cost += 1;
        if (!line && interior(nx, ny) && nearFire(s, nx, ny)) cost += 2;
        if (!line && interior(nx, ny) && s.rooms[room(nx, ny)].rollover) cost += 8;
        let h = 0;
        if (line) {
          h = interior(nx, ny) ? (interior(x, y) ? hose[k] + 1 : 1) : 0;
          if (h > RULES.hoseReach) continue;
        }
        const nk = nx + ',' + ny, nd = d0 + cost;
        if (dist[nk] === undefined || nd < dist[nk]) {
          dist[nk] = nd; hose[nk] = h;
          first[nk] = k === sk ? (needOpen ? { type: 'door', dir: dd.k } : { type: 'move', dir: dd.k }) : first[k];
          heap.push([nd, nx, ny]);
        }
      }
    }
    return null;
  }

  const isOutside = (x, y) => !interior(x, y);

  function fireBehindDoor(s, c) {
    for (const d of DIRS) {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      if (!interior(nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = edgeAt(s, c.x, c.y, nx, ny);
      if (e && e.kind === 'door' && !e.open) return { type: 'door', dir: d.k };
    }
    return null;
  }
  function canHitFireFrom(s, x, y) {
    if (interior(x, y) && s.hazard[y][x] === 2) return false;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (!interior(nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = edgeAt(s, x, y, nx, ny);
      if (e && e.kind !== 'wall') return true;
    }
    return false;
  }
  function bestWater(s, c, minH) {
    const acts = legalActions(s, c.id).filter(a => a.type === 'water');
    const level = a => {
      if (a.dir === 'here') return s.hazard[c.y][c.x];
      const d = DIR[a.dir];
      return s.hazard[c.y + d.dy][c.x + d.dx];
    };
    let best = null;
    for (const a of acts) { const l = level(a); if (l >= minH && (!best || l > level(best))) best = a; }
    return best;
  }
  function waterInto(s, c, rooms) {
    return legalActions(s, c.id).find(a => {
      if (a.type !== 'water' || a.dir === 'here') return false;
      const d = DIR[a.dir], x = c.x + d.dx, y = c.y + d.dy;
      return s.hazard[y][x] === 2 && rooms.indexOf(room(x, y)) >= 0;
    }) || null;
  }
  function canHitRoom(s, x, y, rooms) {
    if (interior(x, y) && s.hazard[y][x] === 2) return false;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (!interior(nx, ny) || s.hazard[ny][nx] !== 2 || rooms.indexOf(room(nx, ny)) < 0) continue;
      const e = edgeAt(s, x, y, nx, ny);
      if (e && e.kind !== 'wall' && !(e.kind === 'door' && !e.open)) return true;
    }
    return false;
  }
  function doorControl(s, c) {
    const attack = s.crews.find(o => o.role === 'attack' && !o.down && !o.out);
    for (const d of DIRS) {
      const nx = c.x + d.dx, ny = c.y + d.dy;
      if (!interior(nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = edgeAt(s, c.x, c.y, nx, ny);
      if (!e || e.kind !== 'door' || !e.open || e.burned) continue;
      if (attack && Math.abs(attack.x - nx) + Math.abs(attack.y - ny) <= 2) continue;
      return { type: 'door', dir: d.k };
    }
    return null;
  }

  function choose(s, c, policy) {
    const coordinated = policy !== 'independent';
    const inside = interior(c.x, c.y);
    const behave = (!coordinated && c.role === 'ric') ? 'search' : c.role;

    if (c.carrying) { const st = stepToward(s, c, isOutside); return st ? st.action : null; }
    if (inside && (c.lowAir || (coordinated && s.damage >= RULES.collapseAt * 0.85))) {
      const st = stepToward(s, c, isOutside); return st ? st.action : null;
    }
    if (!inside && c.air <= RULES.airFull * 0.6) return c.ap >= 2 ? { type: 'bottle' } : null;
    // Rollover comes first. The line crew cools it, from the doorway when it can;
    // everyone else gets out of that room.
    const rolling = Object.keys(s.rooms).filter(k => s.rooms[k].rollover && roomCells(k).some(([x, y]) => s.hazard[y][x] === 2));
    if (behave === 'attack' && !c.carrying && rolling.length) {
      const w = waterInto(s, c, rolling);
      if (w) return w;
      // Reach a spot that can hit the rollover room, staying out of it if possible.
      const hits = (x, y) => canHitRoom(s, x, y, rolling);
      let st = stepToward(s, c, (x, y) => hits(x, y) && rolling.indexOf(room(x, y)) < 0);
      if (!st || st.cost >= c.ap) {
        const st2 = stepToward(s, c, hits);
        if (st2 && st2.cost < c.ap) st = st2;
      }
      if (st && st.cost < c.ap) return st.action;
      // Can't cool it this turn: don't finish the turn inside it.
      if (inside && rolling.indexOf(room(c.x, c.y)) >= 0) {
        const out = stepToward(s, c, (x, y) => rolling.indexOf(room(x, y)) < 0);
        if (out) return out.action;
      }
      if (st && !(rolling.indexOf(room(st.goal.x, st.goal.y)) >= 0)) return st.action;
    }
    if (inside && s.rooms[room(c.x, c.y)].rollover) {
      const here = room(c.x, c.y);
      const st = stepToward(s, c, (x, y) => room(x, y) !== here);
      if (st) return st.action;
    }

    const downed = s.crews.find(o => o.down && !o.carriedBy);
    if (downed) {
      const ric = s.crews.filter(o => o.role === 'ric' && !o.down && !o.out);
      const responder = !coordinated || c.role === 'ric' || ric.length === 0;
      if (responder) {
        if (downed.x === c.x && downed.y === c.y) return c.ap >= 2 ? { type: 'package', target: downed.id } : null;
        const st = stepToward(s, c, (x, y) => x === downed.x && y === downed.y);
        if (st) return st.action;
      }
    }
    if (behave === 'ric') return null;

    if (behave === 'attack' && countHaz(s, 2) > 0) {
      const w = bestWater(s, c, 2); if (w) return w;
      const dr = fireBehindDoor(s, c); if (dr) return dr;
      const st = stepToward(s, c, (x, y) => canHitFireFrom(s, x, y));
      if (st) return st.action;
    }

    // A claim only counts while the crew holding it can still act on it.
    const holds = id => { const o = crewById(s, id); return !!o && !o.down && !o.out && !o.lowAir && !o.carrying; };
    const mine = v => !coordinated || !s.claims[v.id] || s.claims[v.id] === c.id || !holds(s.claims[v.id]);
    const found = s.victims.filter(v => v.state === 'found' && mine(v));
    if (found.length) {
      const here = found.find(v => v.x === c.x && v.y === c.y);
      if (here) return { type: 'lift', target: here.id };
      const st = stepToward(s, c, (x, y) => found.some(v => v.x === x && v.y === y));
      if (st) {
        const v = found.find(q => q.x === st.goal.x && q.y === st.goal.y);
        if (coordinated && v) s.claims[v.id] = c.id;
        return st.action;
      }
    }
    if (coordinated && behave === 'search') { const dc = doorControl(s, c); if (dc) return dc; }
    if (inside && unsearchedNear(s, c).length) return { type: 'search' };

    const roomOk = code => !coordinated || !s.claims[code] || s.claims[code] === c.id || !holds(s.claims[code]);
    const unsearched = (x, y, strict) => interior(x, y) && !s.searched[y][x] && s.hazard[y][x] !== 2 && (!strict || roomOk(room(x, y)));
    let st = stepToward(s, c, (x, y) => unsearched(x, y, true));
    if (!st && coordinated) st = stepToward(s, c, (x, y) => unsearched(x, y, false));
    if (st) {
      if (coordinated) {
        const code = room(st.goal.x, st.goal.y);
        Object.keys(s.claims).forEach(k => { if (s.claims[k] === c.id && k.length === 1) delete s.claims[k]; });
        s.claims[code] = c.id;
      }
      return st.action;
    }
    if (behave === 'attack') {
      const w = bestWater(s, c, 1); if (w) return w;
      const st2 = stepToward(s, c, (x, y) => canHitFireFrom(s, x, y));
      if (st2) return st2.action;
    }
    return null;
  }

  // Let the Auto IC play the rest of this turn for every crew that still has actions.
  function autoTurn(s, policy) {
    if (s.over) return s;
    const order = ['ric', 'attack', 'search'];
    let guard = 0;
    for (const role of order) {
      for (const c of s.crews.filter(x => x.role === role)) {
        while (!s.over && c.ap > 0 && !c.down && !c.out && guard++ < 300) {
          const a = choose(s, c, policy);
          if (!a || !act(s, c.id, a)) break;
        }
      }
    }
    return s;
  }

  // Play a whole incident with the Auto IC. Used by the model check and the tests.
  function autoPlay(s, policy) {
    let guard = 0;
    while (!s.over && guard++ < RULES.turnLimit + 5) {
      autoTurn(s, policy);
      if (!s.over && policy !== 'independent' && canDeclareAllClear(s) &&
          (countHaz(s, 2) === 0 || s.damage >= RULES.collapseAt * 0.7)) declareAllClear(s);
      if (!s.over) endTurn(s);
    }
    return s;
  }

  function runBenchmark(opts) {
    opts = opts || {};
    const games = opts.games || 100, policy = opts.policy || 'coordinated', seed0 = opts.seed || 1;
    const r = { policy: policy, games: games, outcomes: {}, victims: 0, rescued: 0, lost: 0, maydays: 0, turns: 0, unfinished: 0 };
    Object.keys(OUTCOMES).forEach(k => { r.outcomes[k] = 0; });
    for (let i = 0; i < games; i++) {
      const s = autoPlay(newGame({ seed: seed0 + i }), policy);
      if (!s.over) { r.unfinished++; continue; }
      r.outcomes[s.over.outcome]++;
      r.victims += s.victims.length; r.rescued += s.stats.rescued; r.lost += s.stats.lost;
      r.maydays += s.stats.maydays; r.turns += s.over.turn;
    }
    r.avgTurns = Math.round(10 * r.turns / Math.max(1, games - r.unfinished)) / 10;
    return r;
  }

  // ---------------------------------------------------------------- after-action review
  function afterAction(s) {
    const st = s.stats, k = counts(s);
    const lines = [], lessons = [];
    lines.push('Outcome: ' + (s.over ? s.over.label : 'incident still running') + ', minute ' + s.turn + '.');
    lines.push('First water on the fire: ' + (st.firstWater ? 'minute ' + st.firstWater : 'never') + '.');
    lines.push('Primary search: ' + (st.searchDone ? 'complete at minute ' + st.searchDone : k.search.done + ' of 48 areas checked') + '.');
    lines.push('Occupants: ' + k.victims.total + ' inside (dispatch reported ' + s.reported + '). Rescued ' + k.victims.rescued +
      ', lost ' + k.victims.lost + (k.victims.hidden ? ', never found ' + k.victims.hidden : '') + '.');
    const a2 = s.secondAlarm || {};
    lines.push('Second alarm: ' + (a2.arrived ? 'Engine 3 on scene at minute ' + a2.arrived + (a2.handover ? ', took over RIC at minute ' + a2.handover : ', RIC handover not completed') : 'not on scene yet') + '.');
    lines.push('Maydays: ' + st.maydays + (st.maydays ? ' (' + st.maydaysResolved + ' resolved)' : '') +
      '. Flashovers: ' + st.flashovers + '. Doors burned through: ' + st.burnThrough + '. Door control: ' + st.doorControl + '.');

    if (!st.firstWater || st.firstWater > 6) {
      lessons.push({ topic: 'Fire attack', text: 'Water reached the fire ' + (st.firstWater ? 'at minute ' + st.firstWater : 'never') +
        '. Getting the first line on the fire early is what keeps rooms tenable for search.' });
    }
    if (st.flashovers) lessons.push({ topic: 'Flashover', text: 'The game warned of rollover before each flashover. Use that turn to knock it down, close the door on it, or get out.' });
    if (st.burnThrough && !st.doorControl) lessons.push({ topic: 'Door control', text: 'Fire burned through doors, and no crew closed a door on the fire. A closed door holds fire and smoke back for several minutes.' });
    const overstay = s.crews.filter(c => c.lowAirTurns > 1);
    if (overstay.length) lessons.push({ topic: 'Air management', text: overstay.map(c => c.name).join(', ') + ' stayed inside after the low-air alarm. The reserve is for getting out.' });
    if (st.maydays) {
      lessons.push({ topic: 'RIC and two-in, two-out', text: st.maydays + ' mayday(s). Keep the RIC staged outside with full air, and keep two out while two are in. OSHA 29 CFR 1910.134(g)(4) sets the two-in, two-out rule.' });
    }
    if (s.victims.some(v => v.lostHidden)) lessons.push({ topic: 'Search priorities', text: 'A victim was lost before anyone reached them. Search the most likely places first: bedrooms, then near exits and along hallways.' });
    if (s.victims.some(v => v.state === 'lost' && !v.lostHidden)) lessons.push({ topic: 'Removal', text: 'A victim was found but did not make it out. Shorten the path out: use the nearest door or window.' });
    if (!lessons.length) lessons.push({ topic: 'Good operation', text: 'Early water, a complete search and everyone out. Try a harder incident: more occupants, or a fire in the garage.' });
    return { lines: lines, lessons: lessons };
  }

  return {
    W: W, H: H, RULES: RULES, LAYOUT: LAYOUT, ROOM_NAMES: ROOM_NAMES, OUTCOMES: OUTCOMES, DIRS: DIRS,
    interior: interior, room: room, edgeAt: edgeAt, ekey: ekey, parseKey: parseKey, canPass: canPass, spreads: spreads,
    newGame: newGame, legalActions: legalActions, act: act, endTurn: endTurn, firePhase: firePhase,
    autoTurn: autoTurn, autoPlay: autoPlay, runBenchmark: runBenchmark, declareAllClear: declareAllClear,
    canDeclareAllClear: canDeclareAllClear, counts: counts, searchProgress: searchProgress, afterAction: afterAction,
  };
}));
