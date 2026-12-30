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
    smokeSpread: 0.6,      // chance each turn that fire fills a clear area next to it with smoke
    smokeDrift: 0.3,       // chance each turn that smoke drifts into a clear area next to it
    igniteBase: 0.16,      // chance each turn that smoke next to fire ignites...
    ignitePerVent: 0.07,   // ...plus this for every opening to the outside...
    igniteMax: 0.45,       // ...up to this
    waterHolds: 1,         // fire phases an area can't ignite after water is put on it: 1 = this minute only (a flashover still takes it)
    secondaryCost: 2,      // actions for the secondary search of one room
    // Stairs (game assumptions). Heat and smoke rise, so up is fast and down is slow.
    stairCost: 2,          // actions to climb or come down one flight
    stairSmokeUp: 0.9,     // chance each turn that smoke or fire below puts smoke at the top of the stairs
    stairSmokeDown: 0.1,   // the same, going down
    stairIgniteUp: 1.5,    // multiplies the ignition chance going up
    stairIgniteDown: 0.5,  // multiplies the ignition chance going down
  };

  // ---------------------------------------------------------------- buildings
  // Everything the rules need to know about a building lives in its layout.
  //   map       the whole grid, one string per row. A letter is a room, '.' is ground
  //             outside, and a space is nothing (the air around an upper floor).
  //   floors    each floor is a block of columns in that one grid (x = first column,
  //             w = width), lowest floor first. The screen may draw them anywhere.
  //   stairs    [x, y, x, y]: the bottom and the top of a flight. The two cells act as neighbors.
  //   openings  archways between rooms, with no door
  //   doors     interior doors, named after the room they lead to unless a name is given
  //   exterior  outside doors and windows. a = inside cell, b = outside cell.
  //             On an upper floor b is a space, so nobody can use that window to get in or out.
  //   likely    rooms where occupants are most often placed; others = the rest
  //   origins   rooms where the fire can start; sides = what dispatch calls that side
  //   rules     RULES values that differ in this building
  // Side A is the street side (top). Facing the building from the street, B is on the
  // left (the right edge of the map), C is the rear and D is on the right.
  // Rows and lists are read in order when the game rolls dice: reordering them changes every seed.
  const LAYOUTS = {
    ranch: {
      name: 'Ranch home', about: 'single-story ranch home',
      map: [
        '..........',
        '.LLKKAABB.',
        '.LLKKAABB.',
        '.HHHHHHHH.',
        '.DDGGTTCC.',
        '.DDGGTTCC.',
        '.DDGGUUCC.',
        '..........',
      ],
      floors: [{ name: 'Ground floor', x: 0, w: 10 }],
      stairs: [],
      rooms: {
        L: 'Living room', K: 'Kitchen', A: 'Bedroom 1', B: 'Bedroom 2', H: 'Hallway',
        D: 'Den', G: 'Garage', T: 'Bathroom', C: 'Bedroom 3', U: 'Utility room',
      },
      hall: ['H'],
      openings: [[2, 1, 3, 1], [2, 2, 3, 2], [1, 2, 1, 3], [2, 2, 2, 3]],
      doors: [
        [3, 2, 3, 3], // kitchen - hallway
        [5, 2, 5, 3], // bedroom 1
        [7, 2, 7, 3], // bedroom 2
        [1, 3, 1, 4], // den
        [3, 3, 3, 4], // garage - hallway
        [5, 3, 5, 4], // bathroom
        [7, 3, 7, 4], // bedroom 3
        [4, 6, 5, 6], // garage - utility room
      ],
      exterior: [
        { a: [1, 1], b: [1, 0], kind: 'door', name: 'Front door', side: 'A', locked: true },
        { a: [4, 1], b: [4, 0], kind: 'door', name: 'Kitchen door', side: 'A' },
        { a: [6, 6], b: [6, 7], kind: 'door', name: 'Back door', side: 'C' },
        { a: [3, 6], b: [3, 7], kind: 'door', name: 'Garage door', side: 'C', heavy: true },
        { a: [5, 1], b: [5, 0], kind: 'window', name: 'Bedroom 1 window', side: 'A' },
        { a: [8, 1], b: [9, 1], kind: 'window', name: 'Bedroom 2 window', side: 'B' },
        { a: [8, 5], b: [9, 5], kind: 'window', name: 'Bedroom 3 window', side: 'B' },
        { a: [1, 5], b: [0, 5], kind: 'window', name: 'Den window', side: 'D' },
      ],
      staging: { E1: [2, 0], L1: [3, 0], E2: [1, 0], E3: [0, 0] },
      likely: ['A', 'B', 'C'], others: ['L', 'K', 'H', 'D', 'T', 'U'],
      origins: ['K', 'A', 'B', 'C', 'D', 'G', 'L'],
      sides: { L: 'A', K: 'A', A: 'A', B: 'B', C: 'B', D: 'D', G: 'C' },
      harder: 'a fire in the garage',
      rules: {},
    },

    // Single-wide: one hallway along the rear wall, bedrooms at both ends and both
    // outside doors on the street side. The bedroom windows are the short way in.
    mobile: {
      name: 'Mobile home', about: 'single-wide mobile home',
      map: [
        '................',
        '.AAATLLLKKCCBBB.',
        '.AAATLLLKKCCBBB.',
        '.AAATLLLKKCCBBB.',
        '.WWATLLLKKCCBUU.',
        '.WWHHHHHHHHHHUU.',
        '................',
      ],
      floors: [{ name: 'Ground floor', x: 0, w: 16 }],
      stairs: [],
      rooms: {
        A: 'Bedroom 1', W: 'Master bath', T: 'Hall bath', L: 'Living room', K: 'Kitchen',
        C: 'Bedroom 3', B: 'Bedroom 2', U: 'Utility room', H: 'Hallway',
      },
      hall: ['H'],
      openings: [[7, 1, 8, 1], [7, 2, 8, 2], [7, 3, 8, 3], [5, 4, 5, 5], [6, 4, 6, 5], [7, 4, 7, 5]],
      doors: [
        [3, 4, 3, 5],   // bedroom 1
        [2, 3, 2, 4, 'Master bath door'],
        [4, 4, 4, 5],   // hall bath
        [10, 4, 10, 5], // bedroom 3
        [12, 4, 12, 5], // bedroom 2
        [12, 5, 13, 5], // utility room
      ],
      exterior: [
        { a: [6, 1], b: [6, 0], kind: 'door', name: 'Front door', side: 'A', locked: true },
        { a: [9, 1], b: [9, 0], kind: 'door', name: 'Kitchen door', side: 'A' },
        { a: [5, 1], b: [5, 0], kind: 'window', name: 'Living room window', side: 'A' },
        { a: [10, 1], b: [10, 0], kind: 'window', name: 'Bedroom 3 window', side: 'A' },
        { a: [14, 3], b: [15, 3], kind: 'window', name: 'Bedroom 2 window', side: 'B' },
        { a: [1, 3], b: [0, 3], kind: 'window', name: 'Bedroom 1 window', side: 'D' },
      ],
      staging: { E1: [7, 0], L1: [8, 0], E2: [6, 0], E3: [4, 0] },
      likely: ['A', 'B', 'C'], others: ['L', 'K', 'H', 'T', 'U', 'W'],
      origins: ['K', 'L', 'A', 'B', 'C', 'U'],
      sides: { K: 'A', L: 'A', A: 'D', B: 'B', C: 'A', U: 'B' },
      harder: 'a fire in the living room, between the two bedroom ends',
      // Lighter construction and a heavier fire load for its size: all game assumptions.
      rules: { smokeSpread: 0.7, smokeDrift: 0.4, igniteBase: 0.22, igniteMax: 0.55, doorBurnThrough: 3, windowFails: 2, collapseAt: 130 },
    },

    // Two floors joined by one open stairwell in the middle of the house. The bedrooms are upstairs.
    twostory: {
      name: 'Two-story home', about: 'two-story home',
      map: [
        '.........         ',
        '.LLLHDDD. AAAJBBB ',
        '.LLLHDDD. AAAJBBB ',
        '.LLLHKKK. AAAJPPP ',
        '.FFFHKKK. CCCJEEE ',
        '.FFFTKKK. CCCJEEE ',
        '.........         ',
      ],
      floors: [{ name: 'First floor', x: 0, w: 9 }, { name: 'Second floor', x: 9, w: 9, say: ' on the second floor' }],
      stairs: [[4, 3, 13, 3]],
      rooms: {
        L: 'Living room', H: 'Front hall', D: 'Dining room', K: 'Kitchen', F: 'Family room', T: 'Half bath',
        A: 'Bedroom 1', J: 'Upstairs hall', B: 'Bedroom 2', P: 'Upstairs bath', C: 'Bedroom 3', E: 'Bedroom 4',
      },
      hall: ['H', 'J'],
      openings: [[3, 2, 4, 2], [4, 2, 5, 2], [6, 2, 6, 3], [2, 3, 2, 4]],
      doors: [
        [4, 4, 5, 4],     // kitchen - front hall
        [3, 4, 4, 4],     // family room - front hall
        [4, 4, 4, 5],     // half bath
        [12, 2, 13, 2],   // bedroom 1
        [13, 2, 14, 2],   // bedroom 2
        [13, 3, 14, 3],   // upstairs bath
        [12, 4, 13, 4],   // bedroom 3
        [13, 4, 14, 4],   // bedroom 4
      ],
      exterior: [
        { a: [4, 1], b: [4, 0], kind: 'door', name: 'Front door', side: 'A', locked: true },
        { a: [6, 5], b: [6, 6], kind: 'door', name: 'Back door', side: 'C' },
        { a: [2, 1], b: [2, 0], kind: 'window', name: 'Living room window', side: 'A' },
        { a: [7, 1], b: [8, 1], kind: 'window', name: 'Dining room window', side: 'B' },
        { a: [7, 4], b: [8, 4], kind: 'window', name: 'Kitchen window', side: 'B' },
        { a: [1, 5], b: [0, 5], kind: 'window', name: 'Family room window', side: 'D' },
        { a: [10, 2], b: [9, 2], kind: 'window', name: 'Bedroom 1 window', side: 'D' },
        { a: [16, 1], b: [17, 1], kind: 'window', name: 'Bedroom 2 window', side: 'B' },
        { a: [10, 5], b: [9, 5], kind: 'window', name: 'Bedroom 3 window', side: 'D' },
        { a: [16, 5], b: [17, 5], kind: 'window', name: 'Bedroom 4 window', side: 'B' },
      ],
      staging: { E1: [4, 0], L1: [5, 0], E2: [3, 0], E3: [1, 0] },
      likely: ['A', 'B', 'C', 'E'], others: ['L', 'D', 'K', 'F', 'H', 'T', 'J', 'P'],
      origins: ['K', 'L', 'D', 'F', 'A', 'B', 'C', 'E'],
      sides: { K: 'B', L: 'A', D: 'A', F: 'D', A: 'D', B: 'B', C: 'D', E: 'B' },
      harder: 'a fire on the first floor with everyone upstairs',
      rules: {},
    },
  };

  const DIRS = [
    { k: 'N', dx: 0, dy: -1, name: 'north' },
    { k: 'E', dx: 1, dy: 0, name: 'east' },
    { k: 'S', dx: 0, dy: 1, name: 'south' },
    { k: 'W', dx: -1, dy: 0, name: 'west' },
  ];
  // Stairs work like two more directions, but only from the cells at each end of a flight.
  const UP = { k: 'UP', name: 'up the stairs', rise: 1 }, DOWN = { k: 'DOWN', name: 'down the stairs', rise: -1 };

  // Work out once per building what the rules look up all the time.
  function prepare(id, L) {
    L.id = id;
    L.W = L.map[0].length; L.H = L.map.length;
    L.cells = L.map.map(row => row.split('').map(ch => (L.rooms[ch] ? ch : null)));
    L.roomCells = {}; L.total = 0; L.interior = [];
    Object.keys(L.rooms).forEach(code => { L.roomCells[code] = []; });
    L.near = L.map.map(row => row.split('').map(() => []));
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      if (L.map[y][x] === ' ') continue;
      const code = L.cells[y][x];
      if (code) { L.roomCells[code].push([x, y]); L.interior.push([x, y]); L.total++; }
      for (const d of DIRS) {
        const nx = x + d.dx, ny = y + d.dy;
        if (nx < 0 || nx >= L.W || ny < 0 || ny >= L.H || L.map[ny][nx] === ' ') continue;
        L.near[y][x].push({ k: d.k, name: d.name, rise: 0, x: nx, y: ny, key: ekey(x, y, nx, ny) });
      }
    }
    L.stairs.forEach(([ax, ay, bx, by]) => {
      const key = ekey(ax, ay, bx, by);
      L.near[ay][ax].push({ k: UP.k, name: UP.name, rise: 1, x: bx, y: by, key: key });
      L.near[by][bx].push({ k: DOWN.k, name: DOWN.name, rise: -1, x: ax, y: ay, key: key });
    });
    L.allRules = Object.assign({}, RULES, L.rules);
  }
  Object.keys(LAYOUTS).forEach(id => prepare(id, LAYOUTS[id]));

  const SAVE_VERSION = 4;   // bump this, and SAVE_KEY in ui.js, whenever the state changes shape

  const OUTCOMES = {
    controlled: { label: 'Fire under control', success: true },
    all_clear: { label: 'All clear: searches complete, defensive operations', success: true },
    collapse: { label: 'Collapse: the building was lost', success: false },
    lodd: { label: 'Firefighter lost', success: false },
    extended: { label: 'Extended operations: time limit reached', success: false },
  };

  // Points off a score of 100 in the after-action review (game assumptions).
  const SCORE = { twoOut: 10, firefighter: 40, mayday: 10, victim: 10, collapse: 20, extended: 20, noSearch: 10, lowAir: 5 };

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
  function hasLayout(id) { return Object.prototype.hasOwnProperty.call(LAYOUTS, id); }
  function layoutOf(s) { return LAYOUTS[s.layout]; }
  function rulesFor(s) { return layoutOf(s).allRules; }
  function roomName(s, code) { return layoutOf(s).rooms[code]; }
  function floorOf(s, x) { return layoutOf(s).floors.findIndex(f => x >= f.x && x < f.x + f.w); }
  function grid(L, v) { return L.map.map(() => new Array(L.W).fill(v)); }
  function room(s, x, y) { const row = layoutOf(s).cells[y]; return (row && row[x]) || null; }
  function interior(s, x, y) { return room(s, x, y) !== null; }
  function roomCells(s, code) { return layoutOf(s).roomCells[code]; }
  // The cells next to this one, stairs included: { k: direction, name, rise, x, y, key: edge key }.
  function near(s, x, y) { return layoutOf(s).near[y][x]; }
  function ekey(x1, y1, x2, y2) {
    return (y1 < y2 || (y1 === y2 && x1 < x2))
      ? x1 + ',' + y1 + '|' + x2 + ',' + y2
      : x2 + ',' + y2 + '|' + x1 + ',' + y1;
  }
  function parseKey(k) { return k.split('|').map(p => p.split(',').map(Number)); }
  function edgeAt(s, x1, y1, x2, y2) { return s.edges[ekey(x1, y1, x2, y2)]; }
  function canPass(e) { return !!e && !e.upper && (e.kind === 'open' || (e.kind === 'door' && e.open) || e.kind === 'window'); }
  function spreads(e) { return !!e && (e.kind === 'open' || (e.kind === 'door' && e.open) || (e.kind === 'window' && e.broken)); }
  function crewById(s, id) { return s.crews.find(c => c.id === id); }
  function lname(n) { return n.charAt(0).toLowerCase() + n.slice(1); }
  function log(s, type, text) { s.events.push({ turn: s.turn, type: type, text: text }); }

  function buildEdges(s) {
    const L = layoutOf(s), edges = {};
    const opening = {}, door = {}, ext = {};
    L.openings.forEach(p => { opening[ekey(p[0], p[1], p[2], p[3])] = true; });
    L.doors.forEach(p => { door[ekey(p[0], p[1], p[2], p[3])] = p; });
    L.exterior.forEach(e => { ext[ekey(e.a[0], e.a[1], e.b[0], e.b[1])] = e; });
    for (let y = 0; y < L.H; y++) {
      for (let x = 0; x < L.W; x++) {
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx >= L.W || ny >= L.H) continue;
          const k = ekey(x, y, nx, ny);
          const ra = room(s, x, y), rb = room(s, nx, ny);
          const air = L.map[y][x] === ' ' || L.map[ny][nx] === ' ';
          let e;
          if (!ra && !rb) {
            if (air) continue;
            e = { kind: 'open', yard: true };
          } else if (ra && rb) {
            if (ra === rb || opening[k]) e = { kind: 'open' };
            else if (door[k]) {
              const named = L.hall.indexOf(ra) >= 0 ? rb : ra;
              e = { kind: 'door', open: rand(s) < 0.6, name: door[k][4] || L.rooms[named] + ' door' };
            } else e = { kind: 'wall' };
          } else {
            const d = ext[k];
            if (!d) e = { kind: 'wall', exterior: true };
            else if (d.kind === 'door') {
              e = { kind: 'door', open: false, exterior: true, name: d.name, side: d.side, locked: !!d.locked, heavy: !!d.heavy };
            } else {
              e = { kind: 'window', broken: false, exterior: true, name: d.name, side: d.side };
              if (air) e.upper = true;   // lets air in and smoke out, but there's no ground to stand on
            }
          }
          e.fireTurns = 0;
          edges[k] = e;
        }
      }
    }
    L.stairs.forEach(p => { edges[ekey(p[0], p[1], p[2], p[3])] = { kind: 'open', stairs: true, fireTurns: 0 }; });
    return edges;
  }

  function countHaz(s, h) {
    let n = 0;
    for (const [x, y] of layoutOf(s).interior) if (s.hazard[y][x] === h) n++;
    return n;
  }
  function countVents(s) {
    let n = 0;
    for (const k in s.edges) { const e = s.edges[k]; if (e.exterior && spreads(e)) n++; }
    return n;
  }
  function searchProgress(s) {
    let done = 0;
    for (const [x, y] of layoutOf(s).interior) if (s.searched[y][x]) done++;
    return { done: done, total: layoutOf(s).total };
  }
  function searchDone(s) { const p = searchProgress(s); return p.done === p.total; }
  // For the all clear, an area on fire counts as done: nobody can search it, and nobody in it is
  // alive. If the fire there is knocked down later, the area has to be searched after all.
  function doneExceptFire(s, g) { return layoutOf(s).interior.every(([x, y]) => g[y][x] || s.hazard[y][x] === 2); }
  function searchesDone(s) { return doneExceptFire(s, s.searched) && doneExceptFire(s, s.second); }
  function accountedFor(s) { return s.victims.every(v => v.state === 'rescued' || v.state === 'lost'); }
  // Areas of this room that still need the secondary search. The primary has to come first.
  function secondaryLeft(s, code) {
    const open = roomCells(s, code).filter(([x, y]) => s.hazard[y][x] !== 2);
    return open.every(([x, y]) => s.searched[y][x]) ? open.filter(([x, y]) => !s.second[y][x]) : [];
  }
  function victimsInside(s) { return s.victims.filter(v => v.state === 'found' || v.state === 'carried').length; }
  function anyDown(s) { return s.crews.some(c => c.down); }
  function nearFire(s, x, y) {
    for (const n of near(s, x, y)) {
      const nx = n.x, ny = n.y;
      if (!interior(s, nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = s.edges[n.key];
      if (e && e.kind !== 'wall' && !(e.kind === 'door' && !e.open)) return true;
    }
    return false;
  }
  function counts(s) {
    const v = { total: s.victims.length, hidden: 0, found: 0, carried: 0, rescued: 0, lost: 0 };
    s.victims.forEach(x => { v[x.state]++; });
    return {
      fire: countHaz(s, 2), smoke: countHaz(s, 1), search: searchProgress(s),
      secondary: layoutOf(s).interior.filter(([x, y]) => s.second[y][x]).length,
      damage: s.damage, damagePct: Math.min(100, Math.round(100 * s.damage / rulesFor(s).collapseAt)), victims: v,
    };
  }

  // ---------------------------------------------------------------- setup
  function makeCrew(s, id, name, role) {
    const at = layoutOf(s).staging[id];
    return {
      id: id, name: name, role: role, x: at[0], y: at[1], prev: null, ap: rulesFor(s).apPerTurn, air: rulesFor(s).airFull,
      lowAir: false, lowAirTurns: 0, worked: false, down: false, downWhy: null, downTurns: 0,
      carriedBy: null, carrying: null, lineFrom: null, out: false,
    };
  }

  function newGame(opts) {
    opts = opts || {};
    const seed = (opts.seed !== undefined && opts.seed !== null && opts.seed !== '' && !isNaN(+opts.seed))
      ? (+opts.seed >>> 0) : (Math.floor(Math.random() * 2147483647) >>> 0);
    const layout = opts.layout || 'ranch';
    if (!hasLayout(layout)) throw new Error('Unknown building: ' + layout);
    const L = LAYOUTS[layout];
    const s = {
      version: SAVE_VERSION, layout: layout, setup: { origin: null, occupants: 'random' }, seed: seed, rng: seed, turn: 0, over: null,
      secondAlarm: { at: L.allRules.secondAlarmAt, arrived: null, handover: null },
      hazard: grid(L, 0), burn: grid(L, 0), searched: grid(L, false), second: grid(L, false), wet: grid(L, 0),
      victims: [], crews: [], rooms: {}, claims: {}, damage: 0, events: [], structWarned: false,
      stats: {
        firstWater: null, searchDone: null, allClear: null, twoOut: [], found: 0, rescued: 0, lost: 0, maydays: 0, maydaysResolved: 0,
        lowAir: 0, doorControl: 0, flashovers: 0, burnThrough: 0, retreats: 0,
      },
    };
    s.edges = buildEdges(s);
    Object.keys(L.rooms).forEach(code => { s.rooms[code] = { rollover: false, flashed: false, cooled: false }; });

    // Where the fire starts
    if (opts.origin && L.origins.indexOf(opts.origin) >= 0) s.setup.origin = opts.origin;
    const origin = s.setup.origin || pick(s, L.origins);
    const start = pick(s, roomCells(s, origin));
    s.hazard[start[1]][start[0]] = 2;
    s.origin = origin;

    // Occupants: the likely rooms (bedrooms) come up most often, but they aren't the only ones.
    let n;
    if (opts.occupants !== undefined && opts.occupants !== null && opts.occupants !== 'random' && opts.occupants !== '') {
      n = s.setup.occupants = Math.max(0, Math.min(4, Math.floor(+opts.occupants) || 0));
    } else {
      const r = rand(s);
      n = r < 0.15 ? 0 : r < 0.5 ? 1 : r < 0.8 ? 2 : 3;
    }
    const used = {};
    used[start[0] + ',' + start[1]] = true;
    for (let i = 0; i < n; i++) {
      let cell, tries = 0;
      do {
        const code = rand(s) < 0.6 ? pick(s, L.likely) : pick(s, L.others);
        cell = pick(s, roomCells(s, code));
        tries++;
      } while (used[cell[0] + ',' + cell[1]] && tries < 50);
      used[cell[0] + ',' + cell[1]] = true;
      s.victims.push({ id: 'V' + (i + 1), x: cell[0], y: cell[1], state: 'hidden', ten: rulesFor(s).victimTenability, by: null, lostAt: null, foundAt: null });
    }
    // What dispatch says can be wrong. Search everything anyway.
    const rr = rand(s);
    s.reported = rr < 0.15 ? 'unknown' : rr < 0.75 ? String(n) : String(Math.max(0, n + (rand(s) < 0.5 ? -1 : 1)));

    s.crews.push(makeCrew(s, 'E1', 'Engine 1', 'attack'));
    s.crews.push(makeCrew(s, 'L1', 'Ladder 1', 'search'));
    s.crews.push(makeCrew(s, 'E2', 'Engine 2', 'ric'));

    for (let i = 0; i < rulesFor(s).preburn; i++) firePhase(s, true);
    s.turn = 1;
    const floor = L.floors[floorOf(s, start[0])];
    log(s, 'dispatch', 'Structure fire, ' + L.about + ', Pearl River County. Smoke showing, fire visible in the ' +
      lname(roomName(s, origin)) + (floor.say || '') + ' (Side ' + L.sides[origin] + '). Occupants reported: ' + s.reported + '.');
    log(s, 'dispatch', 'Engine 1 has the attack line, Ladder 1 has primary search, Engine 2 is the rapid intervention crew (RIC). Second alarm requested: Engine 3 due at minute ' + rulesFor(s).secondAlarmAt + '.');
    return s;
  }

  // ---------------------------------------------------------------- fire phase
  function down(s, c, why) {
    if (c.down || c.out) return;
    c.down = true; c.downWhy = why; c.downTurns = 0; c.ap = 0;
    if (c.carrying) drop(s, c);
    s.stats.maydays++;
    log(s, 'mayday', 'MAYDAY: ' + c.name + ' ' + why + ' in the ' + lname(roomName(s, room(s, c.x, c.y)) || 'yard') + '. RIC, go.');
  }

  function firePhase(s, pre) {
    const hz = s.hazard;
    const next = hz.map(row => row.slice());

    // Doors and windows exposed to fire
    for (const k in s.edges) {
      const e = s.edges[k];
      if (e.kind !== 'door' && e.kind !== 'window') continue;
      const [a, b] = parseKey(k);
      const hot = (interior(s, a[0], a[1]) && hz[a[1]][a[0]] === 2) || (interior(s, b[0], b[1]) && hz[b[1]][b[0]] === 2);
      if (!hot) { e.fireTurns = 0; continue; }
      e.fireTurns++;
      if (e.kind === 'door' && !e.open && e.fireTurns >= rulesFor(s).doorBurnThrough) {
        e.open = true; e.burned = true; e.locked = false; s.stats.burnThrough++;
        log(s, 'fire', 'Fire burned through the ' + lname(e.name) + '.');
      }
      if (e.kind === 'window' && !e.broken && e.fireTurns >= rulesFor(s).windowFails) {
        e.broken = true;
        log(s, 'fire', 'Heat failed the ' + lname(e.name) + '. The fire is getting more air.');
      }
    }

    // Growth. Only interior cells can burn, and smoke next to fire can ignite.
    const R = rulesFor(s);
    const held = {};                       // areas that would have caught fire without water on them
    const pIgnite = Math.min(R.igniteMax, R.igniteBase + R.ignitePerVent * countVents(s));
    for (const [x, y] of layoutOf(s).interior) {
      const h = hz[y][x];
      if (h === 0) continue;
      if (h === 2) { s.burn[y][x]++; s.damage++; }
      for (const n of near(s, x, y)) {
        const nx = n.x, ny = n.y;
        if (!interior(s, nx, ny) || !spreads(s.edges[n.key])) continue;
        // Up a stairwell is fast, down is slow, and everything on one floor is the same.
        const smoke = flat => (n.rise > 0 ? R.stairSmokeUp : n.rise < 0 ? R.stairSmokeDown : flat);
        const ignite = n.rise > 0 ? pIgnite * R.stairIgniteUp : n.rise < 0 ? pIgnite * R.stairIgniteDown : pIgnite;
        if (h === 2) {
          if (hz[ny][nx] === 0 && rand(s) < smoke(R.smokeSpread)) next[ny][nx] = Math.max(next[ny][nx], 1);
          else if (hz[ny][nx] === 1 && rand(s) < ignite) { if (s.wet[ny][nx]) held[nx + ',' + ny] = true; else next[ny][nx] = 2; }
        } else if (hz[ny][nx] === 0 && rand(s) < smoke(R.smokeDrift)) {
          next[ny][nx] = Math.max(next[ny][nx], 1);
        }
      }
    }

    // Crews whose cell is about to ignite
    if (!pre) {
      for (const c of s.crews) {
        if (c.out || c.down || !interior(s, c.x, c.y)) continue;
        if (c.role === 'attack' && held[c.x + ',' + c.y]) log(s, 'fire', 'Water on its own area kept the fire off ' + c.name + '.');
        if (next[c.y][c.x] !== 2 || hz[c.y][c.x] === 2) continue;
        if (c.prev && canPass(edgeAt(s, c.x, c.y, c.prev.x, c.prev.y)) &&
                   (!interior(s, c.prev.x, c.prev.y) || next[c.prev.y][c.prev.x] !== 2)) {
          c.x = c.prev.x; c.y = c.prev.y; c.prev = null; s.stats.retreats++;
          log(s, 'fire', 'Heat drove ' + c.name + ' back.');
        } else {
          down(s, c, 'was caught by fire');
        }
      }
    }

    // Flashover: a warning (rollover) first, then the whole room lights up.
    for (const code of Object.keys(s.rooms)) {
      const cells = roomCells(s, code);
      let fires = 0, maxBurn = 0;
      cells.forEach(([x, y]) => { if (next[y][x] === 2) fires++; maxBurn = Math.max(maxBurn, s.burn[y][x]); });
      const st = s.rooms[code];
      const risky = fires * 2 >= cells.length && maxBurn >= 3 && fires < cells.length;
      if (!risky) { st.rollover = false; st.cooled = false; continue; }
      if (st.cooled) {
        // Water into the hot gas layer this turn: the rollover stops (gas cooling).
        if (st.rollover && !pre) log(s, 'attack', 'Gas cooling in the ' + lname(roomName(s, code)) + ' stopped the rollover.');
        st.rollover = false; st.cooled = false; continue;
      }
      if (!st.rollover) {
        st.rollover = true;
        if (!pre) log(s, 'warn', 'Rollover seen in the ' + lname(roomName(s, code)) + '. Flashover is close.');
        continue;
      }
      cells.forEach(([x, y]) => { next[y][x] = 2; });
      st.rollover = false; st.flashed = true; s.stats.flashovers++;
      log(s, 'fire', 'FLASHOVER in the ' + lname(roomName(s, code)) + '.');
      if (!pre) s.crews.forEach(c => { if (!c.out && !c.down && room(s, c.x, c.y) === code) down(s, c, 'was caught in the flashover'); });
    }
    s.hazard = next;
    layoutOf(s).interior.forEach(([x, y]) => { s.wet[y][x] = next[y][x] === 2 ? 0 : Math.max(0, s.wet[y][x] - 1); });

    // Victims
    for (const v of s.victims) {
      if (v.state !== 'hidden' && v.state !== 'found' && v.state !== 'carried') continue;
      const carrier = v.state === 'carried' ? crewById(s, v.by) : null;
      const x = carrier ? carrier.x : v.x, y = carrier ? carrier.y : v.y;
      if (!interior(s, x, y)) continue;
      const h = next[y][x];
      if (h === 1) v.ten--;
      if (h === 2 || v.ten <= 0) {
        const wasHidden = v.state === 'hidden';
        if (carrier) { carrier.carrying = null; v.x = x; v.y = y; }
        v.state = 'lost'; v.lostAt = s.turn; v.lostHidden = wasHidden; s.stats.lost++;
        if (!wasHidden) log(s, 'victim', 'A victim in the ' + lname(roomName(s, room(s, x, y))) + ' did not survive.');
      }
    }
    // Downed crews in a burning cell lose time faster
    if (!pre) s.crews.forEach(c => { if (c.down && interior(s, c.x, c.y) && next[c.y][c.x] === 2) c.downTurns++; });

    if (!s.structWarned && s.damage >= rulesFor(s).collapseAt * 0.6) {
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
    if (s.crews.some(c => c.down && c.downTurns > rulesFor(s).maydayLimit)) { end(s, 'lodd'); return; }
    if (s.damage >= rulesFor(s).collapseAt) {
      const inside = s.crews.filter(c => !c.out && interior(s, c.x, c.y)).length;
      end(s, 'collapse', inside ? '(' + inside + ' crew inside)' : '');
      return;
    }
    if (s.stats.allClear === null && allClearReady(s)) {
      const left = countHaz(s, 2);
      s.stats.allClear = s.turn;
      log(s, 'search', 'ALL CLEAR: primary and secondary searches complete, everyone accounted for.' +
        (left ? ' The fire is not out: ' + left + (left === 1 ? ' area is' : ' areas are') + ' still burning.' : ''));
    }
    if (countHaz(s, 2) === 0 && searchDone(s) && victimsInside(s) === 0 && !anyDown(s)) { end(s, 'controlled'); return; }
    if (s.turn > rulesFor(s).turnLimit) end(s, 'extended');
  }

  // A search milestone, not fire control: it can come while the fire still burns.
  function allClearReady(s) { return searchesDone(s) && accountedFor(s) && !anyDown(s); }
  function canDeclareAllClear(s) { return !s.over && allClearReady(s); }
  function declareAllClear(s) {
    if (!canDeclareAllClear(s)) return false;
    end(s, countHaz(s, 2) === 0 ? 'controlled' : 'all_clear');
    return true;
  }

  // Two in, two out: while anyone is inside, a RIC stands by outside.
  function ricOutside(s, except) { return s.crews.some(c => c !== except && c.role === 'ric' && !c.down && !c.out && !interior(s, c.x, c.y)); }
  // Would this crew going in leave no RIC outside? Going in for a mayday is the RIC's job,
  // and anyone may go if there's no RIC left to send.
  function breaksTwoOut(s, c) {
    if (ricOutside(s, c)) return false;
    return !(anyDown(s) && (c.role === 'ric' || !s.crews.some(o => o.role === 'ric' && !o.down && !o.out)));
  }
  // Crews are inside with no RIC outside right now. During a mayday the RIC is where it should be.
  function twoOutBroken(s) { return !anyDown(s) && !ricOutside(s) && s.crews.some(c => !c.out && interior(s, c.x, c.y)); }
  // Counted once a minute, for every minute it goes on. It never blocks the player.
  function violation(s, what) {
    if (s.stats.twoOut.indexOf(s.turn) >= 0) return;
    s.stats.twoOut.push(s.turn);
    log(s, 'violation', 'TWO IN, TWO OUT: ' + what + ' with no RIC outside. Recorded as a violation.');
  }

  function endTurn(s) {
    if (s.over) return s;
    if (twoOutBroken(s)) violation(s, 'crews are inside');
    firePhase(s, false);
    for (const c of s.crews) {
      if (c.out) continue;
      if (c.down) { if (!c.carriedBy) c.downTurns++; continue; }
      if (interior(s, c.x, c.y)) {
        c.air -= 1 + (c.worked ? 1 : 0);
        if (c.lowAir) c.lowAirTurns++;
        if (!c.lowAir && c.air <= rulesFor(s).lowAir) {
          c.lowAir = true; s.stats.lowAir++;
          log(s, 'air', c.name + ': low-air alarm (' + Math.max(0, c.air) + ' of ' + rulesFor(s).airFull + '). Time to get out.');
        }
        if (c.air <= 0) { c.air = 0; down(s, c, 'ran out of air'); }
      }
      c.worked = false;
      if (!c.down) c.ap = rulesFor(s).apPerTurn;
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
      s.crews.push(makeCrew(s, 'E3', 'Engine 3', 'ric'));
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
  // Shortest stretch of hose from the point of entry, counted in interior cells.
  function hoseLen(s, fromX, fromY, toX, toY) {
    const d = hoseMap(s, fromX, fromY)[toX + ',' + toY];
    return d === undefined ? Infinity : d;
  }
  // The same for every cell the line can reach, by 'x,y'. Ground outside costs no reach,
  // so those cells go to the front of the queue: the first visit is always the shortest.
  function hoseMap(s, fromX, fromY) {
    const len = {}, q = [[fromX, fromY, 0]];
    while (q.length) {
      const [x, y, d] = q.shift(), k = x + ',' + y;
      if (len[k] !== undefined) continue;
      len[k] = d;
      for (const n of near(s, x, y)) {
        if (len[n.x + ',' + n.y] !== undefined || !canPass(s.edges[n.key])) continue;
        if (interior(s, n.x, n.y)) q.push([n.x, n.y, d + 1]); else q.unshift([n.x, n.y, d]);
      }
    }
    return len;
  }

  function unsearchedNear(s, c) {
    const out = [];
    const r = room(s, c.x, c.y);
    if (!r) return out;
    for (const n of near(s, c.x, c.y)) {
      const nx = n.x, ny = n.y;
      if (room(s, nx, ny) !== r || s.searched[ny][nx] || s.hazard[ny][nx] === 2) continue;
      out.push([nx, ny]);
    }
    return out;
  }

  function legalActions(s, id) {
    const c = crewById(s, id), out = [];
    if (!c || s.over || c.out || c.down) return out;
    const inside = interior(s, c.x, c.y);
    const hands = !c.carrying;
    for (const n of near(s, c.x, c.y)) {
      const nx = n.x, ny = n.y;
      const e = s.edges[n.key];
      if (!e || e.kind === 'wall') continue;
      if (e.kind === 'door') {
        if (!e.open) {
          const forced = e.locked || e.heavy;
          out.push({ type: 'door', dir: n.k, cost: forced ? 2 : 1, label: (e.locked ? 'Force the ' : 'Open the ') + lname(e.name) + ' (' + n.name + ')' });
        } else if (!e.burned) {
          out.push({ type: 'door', dir: n.k, cost: 1, label: 'Close the ' + lname(e.name) + ' (' + n.name + ')' });
        }
      }
      if (canPass(e) && !(interior(s, nx, ny) && s.hazard[ny][nx] === 2)) {
        const cost = (n.rise ? rulesFor(s).stairCost : 1) + (e.kind === 'window' ? 1 : 0) + (c.carrying ? 1 : 0);
        const lineOk = !(c.role === 'attack' && c.lineFrom && interior(s, nx, ny) &&
          hoseLen(s, c.lineFrom.x, c.lineFrom.y, nx, ny) > rulesFor(s).hoseReach);
        if (lineOk) {
          out.push({ type: 'move', dir: n.k, cost: cost, label: e.kind === 'window' ? 'Go through the ' + lname(e.name) : 'Move ' + n.name });
        }
      }
      if (c.role === 'attack' && hands && interior(s, nx, ny) && s.hazard[ny][nx] > 0 && canPass(e)) {
        out.push({ type: 'water', dir: n.k, cost: 1, label: (s.hazard[ny][nx] === 2 ? 'Knock down fire ' : 'Clear smoke ') + n.name });
      }
    }
    if (c.role === 'attack' && hands && inside && s.hazard[c.y][c.x] === 1) out.push({ type: 'water', dir: 'here', cost: 1, label: 'Clear smoke here' });
    if (inside && unsearchedNear(s, c).length) out.push({ type: 'search', cost: 1, label: 'Search around you (' + lname(roomName(s, room(s, c.x, c.y))) + ')' });
    if (inside && hands && secondaryLeft(s, room(s, c.x, c.y)).length) out.push({ type: 'secondary', cost: rulesFor(s).secondaryCost, label: 'Secondary search (' + lname(roomName(s, room(s, c.x, c.y))) + ')' });
    const v = s.victims.find(x => x.state === 'found' && x.x === c.x && x.y === c.y);
    if (v && hands) out.push({ type: 'lift', target: v.id, cost: 1, label: 'Pick up the victim' });
    const dn = s.crews.find(o => o !== c && o.down && !o.carriedBy && o.x === c.x && o.y === c.y);
    if (dn && hands) out.push({ type: 'package', target: dn.id, cost: 2, label: 'Package ' + dn.name + ' (mayday)' });
    if (c.carrying) out.push({ type: 'drop', cost: 0, label: 'Put down' });
    if (!inside && c.air < rulesFor(s).airFull) out.push({ type: 'bottle', cost: 2, label: 'Change air bottle' });
    return out.filter(a => a.cost <= c.ap);
  }

  function markSearched(s, x, y, c) {
    if (!interior(s, x, y) || s.searched[y][x]) return;
    s.searched[y][x] = true;
    for (const v of s.victims) {
      if (v.state === 'hidden' && v.x === x && v.y === y) {
        v.state = 'found'; v.foundAt = s.turn; s.stats.found++;
        log(s, 'victim', c.name + ' found a victim in the ' + lname(roomName(s, room(s, x, y))) + '.');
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
    const to = near(s, c.x, c.y).find(n => n.k === a.dir);
    if (a.type === 'move') {
      const nx = to.x, ny = to.y, e = s.edges[to.key];
      if (e.kind === 'window' && !e.broken) { e.broken = true; log(s, 'vent', c.name + ' took the ' + lname(e.name) + '. It is now open to air.'); }
      const wasIn = interior(s, c.x, c.y), nowIn = interior(s, nx, ny);
      if (c.role === 'attack' && !wasIn && nowIn && !c.lineFrom && !c.carrying) {
        c.lineFrom = { x: c.x, y: c.y };
        log(s, 'attack', c.name + ' stretched the line in through the ' + lname(e.name || 'opening') + '.');
      }
      if (c.role === 'attack' && wasIn && !nowIn) c.lineFrom = null;
      if (!wasIn && nowIn && breaksTwoOut(s, c)) violation(s, c.name + ' went in');
      c.prev = { x: c.x, y: c.y };
      c.x = nx; c.y = ny;
      if (c.carrying) {
        c.worked = true;
        if (c.carrying.kind === 'crew') { const o = crewById(s, c.carrying.id); o.x = nx; o.y = ny; }
        if (!nowIn) deliver(s, c);
      }
      if (nowIn) markSearched(s, nx, ny, c);
    } else if (a.type === 'door') {
      const nx = to.x, ny = to.y, e = s.edges[to.key];
      if (e.open) {
        e.open = false;
        const other = interior(s, nx, ny) && s.hazard[ny][nx] === 2;
        const mine = interior(s, c.x, c.y) && s.hazard[c.y][c.x] === 2;
        if (other || mine) { s.stats.doorControl++; log(s, 'door', c.name + ' closed the ' + lname(e.name) + ' on the fire (door control).'); }
      } else {
        if (e.locked) { e.locked = false; log(s, 'door', c.name + ' forced the ' + lname(e.name) + '.'); }
        e.open = true;
        if (legal.cost > 1) c.worked = true;
      }
    } else if (a.type === 'water') {
      let tx = c.x, ty = c.y;
      if (a.dir !== 'here') {
        tx = to.x; ty = to.y;
        const e = s.edges[to.key];
        if (e.kind === 'window' && !e.broken) e.broken = true;
      }
      const was = s.hazard[ty][tx];
      s.hazard[ty][tx] = was === 2 ? 1 : 0;
      s.wet[ty][tx] = rulesFor(s).waterHolds;
      if (was === 2) s.rooms[room(s, tx, ty)].cooled = true;
      c.worked = true;
      if (was === 2 && s.stats.firstWater === null) {
        s.stats.firstWater = s.turn;
        log(s, 'attack', 'Water on the fire (' + c.name + ').');
      }
    } else if (a.type === 'search') {
      unsearchedNear(s, c).forEach(([x, y]) => markSearched(s, x, y, c));
    } else if (a.type === 'secondary') {
      const code = room(s, c.x, c.y);
      secondaryLeft(s, code).forEach(([x, y]) => { s.second[y][x] = true; });
      log(s, 'search', c.name + ' finished the secondary search of the ' + lname(roomName(s, code)) + '.');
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
      c.air = rulesFor(s).airFull; c.lowAir = false; c.lowAirTurns = 0;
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
  // For Engine 1 the hose counts too: a cell's stretch is the shorter of the way there and
  // the line already laid (backing out along the line takes up hose), and a dearer path that
  // uses less hose is kept, because it may reach further.
  function stepToward(s, c, goal) {
    const sk = c.x + ',' + c.y;
    const line = c.role === 'attack' && !c.carrying;
    const laid = line && c.lineFrom ? hoseMap(s, c.lineFrom.x, c.lineFrom.y) : {};
    const best = {};                       // least hose used so far to reach each cell
    const heap = new Heap();
    heap.push([0, c.x, c.y, laid[sk] || 0, null, 0]);
    while (heap.a.length) {
      const node = heap.pop(), [d0, x, y, h0] = node, k = x + ',' + y;
      if (best[k] !== undefined && best[k] <= h0) continue;
      best[k] = h0;
      if (k !== sk && goal(x, y)) {
        const steps = [];                  // cost of each step along the way, in order
        let q = node;
        for (; q[4][4]; q = q[4]) steps.unshift(q[5]);
        steps.unshift(q[5]);
        return { action: q[6], goal: { x: x, y: y }, cost: d0, steps: steps };
      }
      for (const n of near(s, x, y)) {
        const nx = n.x, ny = n.y, nk = nx + ',' + ny;
        const e = s.edges[n.key];
        if (!e || e.kind === 'wall') continue;
        const into = interior(s, nx, ny);
        if (into && s.hazard[ny][nx] === 2) continue;
        let cost = n.rise ? rulesFor(s).stairCost : 1, needOpen = false;
        if (e.kind === 'door' && !e.open) { cost += (e.locked || e.heavy) ? 2 : 1; needOpen = true; }
        if (e.kind === 'window') cost += 1;
        if (c.carrying) cost += 1;
        if (!line && into && nearFire(s, nx, ny)) cost += 2;
        if (!line && into && s.rooms[room(s, nx, ny)].rollover) cost += 8;
        let h = 0;
        if (line && into) {
          h = interior(s, x, y) ? h0 + 1 : 1;
          if (laid[nk] < h) h = laid[nk];
          if (h > rulesFor(s).hoseReach) continue;
        }
        if (best[nk] !== undefined && best[nk] <= h) continue;
        heap.push([d0 + cost, nx, ny, h, node, cost, { type: needOpen ? 'door' : 'move', dir: n.k }]);
      }
    }
    return null;
  }

  const isOutside = s => (x, y) => !interior(s, x, y);

  // How many times the turn ends with the crew still inside, if it takes these steps in order.
  function turnsInside(s, c, steps) {
    let ap = c.ap, n = 0;
    steps.forEach(cost => { if (cost > ap) { n++; ap = rulesFor(s).apPerTurn; } ap -= cost; });
    return n;
  }
  // Is there enough air to carry someone out from here? Carrying uses 2 a turn.
  function airToCarry(s, c) {
    if (!interior(s, c.x, c.y)) return true;
    const st = stepToward(s, Object.assign({}, c, { carrying: { kind: 'victim' } }), isOutside(s));
    return !st || c.air > 2 * turnsInside(s, c, [1].concat(st.steps));
  }

  function fireBehindDoor(s, c) {
    for (const n of near(s, c.x, c.y)) {
      const nx = n.x, ny = n.y;
      if (!interior(s, nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = s.edges[n.key];
      if (e && e.kind === 'door' && !e.open) return { type: 'door', dir: n.k };
    }
    return null;
  }
  function canHitFireFrom(s, x, y) {
    if (interior(s, x, y) && s.hazard[y][x] === 2) return false;
    for (const n of near(s, x, y)) {
      const nx = n.x, ny = n.y;
      if (!interior(s, nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = s.edges[n.key];
      if (e && e.kind !== 'wall') return true;
    }
    return false;
  }
  function bestWater(s, c, minH) {
    const acts = legalActions(s, c.id).filter(a => a.type === 'water');
    const level = a => {
      if (a.dir === 'here') return s.hazard[c.y][c.x];
      const n = near(s, c.x, c.y).find(q => q.k === a.dir);
      return s.hazard[n.y][n.x];
    };
    let best = null;
    for (const a of acts) { const l = level(a); if (l >= minH && (!best || l > level(best))) best = a; }
    return best;
  }
  function waterInto(s, c, rooms) {
    return legalActions(s, c.id).find(a => {
      if (a.type !== 'water' || a.dir === 'here') return false;
      const n = near(s, c.x, c.y).find(q => q.k === a.dir);
      return s.hazard[n.y][n.x] === 2 && rooms.indexOf(room(s, n.x, n.y)) >= 0;
    }) || null;
  }
  function canHitRoom(s, x, y, rooms) {
    if (interior(s, x, y) && s.hazard[y][x] === 2) return false;
    for (const n of near(s, x, y)) {
      const nx = n.x, ny = n.y;
      if (!interior(s, nx, ny) || s.hazard[ny][nx] !== 2 || rooms.indexOf(room(s, nx, ny)) < 0) continue;
      const e = s.edges[n.key];
      if (e && e.kind !== 'wall' && !(e.kind === 'door' && !e.open)) return true;
    }
    return false;
  }
  // Rough distance ignoring walls. Between floors, count to the stairs and from the stairs.
  function walk(s, ax, ay, bx, by) {
    const flat = (x1, y1, x2, y2) => Math.abs(x1 - x2) + Math.abs(y1 - y2);
    const fa = floorOf(s, ax), fb = floorOf(s, bx);
    if (fa === fb) return flat(ax, ay, bx, by);
    return Math.min(Infinity, ...layoutOf(s).stairs.map(([x1, y1, x2, y2]) => {
      if (floorOf(s, x1) === fa && floorOf(s, x2) === fb) return flat(ax, ay, x1, y1) + 1 + flat(x2, y2, bx, by);
      if (floorOf(s, x2) === fa && floorOf(s, x1) === fb) return flat(ax, ay, x2, y2) + 1 + flat(x1, y1, bx, by);
      return Infinity;
    }));
  }
  function doorControl(s, c) {
    const attack = s.crews.find(o => o.role === 'attack' && !o.down && !o.out);
    for (const n of near(s, c.x, c.y)) {
      const nx = n.x, ny = n.y;
      if (!interior(s, nx, ny) || s.hazard[ny][nx] !== 2) continue;
      const e = s.edges[n.key];
      if (!e || e.kind !== 'door' || !e.open || e.burned) continue;
      if (attack && walk(s, attack.x, attack.y, nx, ny) <= 2) continue;
      return { type: 'door', dir: n.k };
    }
    return null;
  }

  function choose(s, c, policy) {
    const coordinated = policy !== 'independent';
    const inside = interior(s, c.x, c.y);
    const behave = (!coordinated && c.role === 'ric') ? 'search' : c.role;

    if (c.carrying) { const st = stepToward(s, c, isOutside(s)); return st ? st.action : null; }
    if (inside && (c.lowAir || (coordinated && s.damage >= rulesFor(s).collapseAt * 0.85))) {
      const st = stepToward(s, c, isOutside(s));
      if (st || behave !== 'attack') return st ? st.action : null;
      // Fire is in the way: put water on it, moving up to it if need be.
      const w = bestWater(s, c, 2), hit = w ? null : stepToward(s, c, (x, y) => canHitFireFrom(s, x, y));
      return w || (hit ? hit.action : null);
    }
    if (coordinated && inside && twoOutBroken(s)) { const st = stepToward(s, c, isOutside(s)); if (st) return st.action; }
    if (!inside && c.air <= rulesFor(s).airFull * 0.6) return c.ap >= 2 ? { type: 'bottle' } : null;
    // Rollover comes first. The line crew cools it, from the doorway when it can;
    // everyone else gets out of that room.
    const rolling = Object.keys(s.rooms).filter(k => s.rooms[k].rollover && roomCells(s, k).some(([x, y]) => s.hazard[y][x] === 2));
    // Last action of the turn, in smoke next to fire: put water on our own area so it can't ignite.
    if (behave === 'attack' && inside && c.ap === 1 && s.hazard[c.y][c.x] === 1 && !s.wet[c.y][c.x] &&
        nearFire(s, c.x, c.y) && rolling.every(k => s.rooms[k].cooled)) return { type: 'water', dir: 'here' };
    if (behave === 'attack' && !c.carrying && rolling.length) {
      const w = waterInto(s, c, rolling);
      if (w) return w;
      // Reach a spot that can hit the rollover room, staying out of it if possible.
      const hits = (x, y) => canHitRoom(s, x, y, rolling);
      let st = stepToward(s, c, (x, y) => hits(x, y) && rolling.indexOf(room(s, x, y)) < 0);
      if (!st || st.cost >= c.ap) {
        const st2 = stepToward(s, c, hits);
        if (st2 && st2.cost < c.ap) st = st2;
      }
      if (st && st.cost < c.ap) return st.action;
      // Can't cool it this turn: don't finish the turn inside it.
      if (inside && rolling.indexOf(room(s, c.x, c.y)) >= 0) {
        const out = stepToward(s, c, (x, y) => rolling.indexOf(room(s, x, y)) < 0);
        if (out) return out.action;
      }
      if (st && !(rolling.indexOf(room(s, st.goal.x, st.goal.y)) >= 0)) return st.action;
    }
    if (inside && s.rooms[room(s, c.x, c.y)].rollover) {
      const here = room(s, c.x, c.y);
      const st = stepToward(s, c, (x, y) => room(s, x, y) !== here);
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
      if (here && airToCarry(s, c)) return { type: 'lift', target: here.id };
      if (here && inside) { const st = stepToward(s, c, isOutside(s)); if (st) return st.action; }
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
    const unsearched = (x, y, strict) => interior(s, x, y) && !s.searched[y][x] && s.hazard[y][x] !== 2 && (!strict || roomOk(room(s, x, y)));
    let st = stepToward(s, c, (x, y) => unsearched(x, y, true));
    if (!st && coordinated) st = stepToward(s, c, (x, y) => unsearched(x, y, false));
    if (st) {
      if (coordinated) {
        const code = room(s, st.goal.x, st.goal.y);
        Object.keys(s.claims).forEach(k => { if (s.claims[k] === c.id && k.length === 1) delete s.claims[k]; });
        s.claims[code] = c.id;
      }
      return st.action;
    }
    if (behave === 'search' && countHaz(s, 2) > 0) {
      if (inside && secondaryLeft(s, room(s, c.x, c.y)).length) return c.ap >= rulesFor(s).secondaryCost ? { type: 'secondary' } : null;
      const st2 = stepToward(s, c, (x, y) => interior(s, x, y) && secondaryLeft(s, room(s, x, y)).length > 0);
      if (st2) return st2.action;
    }
    if (behave === 'attack') {
      const w = bestWater(s, c, 1); if (w) return w;
      const st2 = stepToward(s, c, (x, y) => canHitFireFrom(s, x, y));
      if (st2) return st2.action;
    }
    return null;
  }

  function goesIn(s, c, dir) {
    const n = near(s, c.x, c.y).find(q => q.k === dir);
    return !interior(s, c.x, c.y) && interior(s, n.x, n.y);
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
          // The coordinated IC holds a crew outside rather than leave nobody out.
          if (a && a.type === 'move' && policy !== 'independent' && goesIn(s, c, a.dir) && breaksTwoOut(s, c)) break;
          if (!a || !act(s, c.id, a)) break;
        }
      }
    }
    return s;
  }

  // Play a whole incident with the Auto IC. Used by the model check and the tests.
  function autoPlay(s, policy) {
    let guard = 0;
    while (!s.over && guard++ < rulesFor(s).turnLimit + 5) {
      autoTurn(s, policy);
      if (!s.over && policy !== 'independent' && canDeclareAllClear(s) &&
          (countHaz(s, 2) === 0 || s.damage >= rulesFor(s).collapseAt * 0.7)) declareAllClear(s);
      if (!s.over) endTurn(s);
    }
    return s;
  }

  function runBenchmark(opts) {
    opts = opts || {};
    const games = opts.games || 100, policy = opts.policy || 'coordinated', layout = opts.layout || 'ranch', seed0 = opts.seed || 1;
    const r = { layout: layout, policy: policy, games: games, outcomes: {}, victims: 0, rescued: 0, lost: 0, maydays: 0, twoOut: 0, turns: 0, unfinished: 0 };
    Object.keys(OUTCOMES).forEach(k => { r.outcomes[k] = 0; });
    for (let i = 0; i < games; i++) {
      const s = autoPlay(newGame({ seed: seed0 + i, layout: layout }), policy);
      if (!s.over) { r.unfinished++; continue; }
      r.outcomes[s.over.outcome]++;
      r.victims += s.victims.length; r.rescued += s.stats.rescued; r.lost += s.stats.lost;
      r.maydays += s.stats.maydays; r.twoOut += s.stats.twoOut.length; r.turns += s.over.turn;
    }
    r.avgTurns = Math.round(10 * r.turns / Math.max(1, games - r.unfinished)) / 10;
    return r;
  }

  // Can this saved state be played by this version of the game?
  function canResume(s) {
    if (!s || s.version !== SAVE_VERSION || !hasLayout(s.layout) || !s.edges || !s.rooms || !Array.isArray(s.crews)) return false;
    const L = LAYOUTS[s.layout];
    return [s.hazard, s.burn, s.searched, s.second, s.wet].every(g => Array.isArray(g) && g.length === L.H && g.every(row => row.length === L.W));
  }

  // ---------------------------------------------------------------- after-action review
  function minutes(list) { return (list.length > 1 ? 'minutes ' : 'minute ') + list.join(', '); }
  // 100, less the points in SCORE. Every deduction is listed so a class can argue about it.
  function score(s) {
    const st = s.stats, off = [], over = s.over ? s.over.outcome : null;
    const take = (n, each, text) => { if (n) off.push({ points: n * each, text: text }); };
    take(st.twoOut.length, SCORE.twoOut, 'Two in, two out broken (' + minutes(st.twoOut) + ')');
    take(over === 'lodd' ? 1 : 0, SCORE.firefighter, 'Firefighter lost');
    take(st.maydays, SCORE.mayday, 'Maydays: ' + st.maydays);
    take(st.lost, SCORE.victim, 'Occupants lost: ' + st.lost);
    take(over === 'collapse' ? 1 : 0, SCORE.collapse, 'Building collapsed');
    take(over === 'extended' ? 1 : 0, SCORE.extended, 'Time limit reached');
    take(over && !st.searchDone && !st.allClear ? 1 : 0, SCORE.noSearch, 'Primary search not completed');
    const late = s.crews.filter(c => c.lowAirTurns > 1).length;
    take(late, SCORE.lowAir, 'Crews that stayed in after the low-air alarm: ' + late);
    return { total: Math.max(0, 100 - off.reduce((n, o) => n + o.points, 0)), off: off };
  }

  function afterAction(s) {
    const st = s.stats, k = counts(s);
    const lines = [], lessons = [];
    lines.push('Incident: ' + layoutOf(s).name + ', seed ' + s.seed + '.');
    lines.push('Outcome: ' + (s.over ? s.over.label : 'incident still running') + ', minute ' + s.turn + '.');
    lines.push('First water on the fire: ' + (st.firstWater ? 'minute ' + st.firstWater : 'never') + '.');
    lines.push('Primary search: ' + (st.searchDone ? 'complete at minute ' + st.searchDone : k.search.done + ' of ' + k.search.total + ' areas checked') + '.');
    lines.push('Secondary search: ' + k.secondary + ' of ' + k.search.total + ' areas checked.');
    lines.push('All clear: ' + (st.allClear ? 'minute ' + st.allClear : 'not reached') + '.');
    lines.push('Two in, two out: ' + (st.twoOut.length ? 'VIOLATION, no RIC outside in ' + minutes(st.twoOut) : 'kept') + '.');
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
    if (st.twoOut.length) {
      lessons.push({ topic: 'Two in, two out', text: 'Crews were inside with no RIC outside in ' + minutes(st.twoOut) +
        '. Hold the RIC outside, or keep everyone out until one is staged. OSHA 29 CFR 1910.134(g)(4) sets the rule.' });
    }
    if (s.victims.some(v => v.lostHidden)) lessons.push({ topic: 'Search priorities', text: 'A victim was lost before anyone reached them. Search the most likely places first: bedrooms, then near exits and along hallways.' });
    if (s.victims.some(v => v.state === 'lost' && !v.lostHidden)) lessons.push({ topic: 'Removal', text: 'A victim was found but did not make it out. Shorten the path out: use the nearest door or window.' });
    if (!lessons.length) lessons.push({ topic: 'Good operation', text: 'Early water, a complete search and everyone out. Try a harder incident: more occupants, or ' + layoutOf(s).harder + '.' });
    return { lines: lines, lessons: lessons, score: score(s) };
  }

  return {
    RULES: RULES, SCORE: SCORE, LAYOUTS: LAYOUTS, score: score, twoOutBroken: twoOutBroken, breaksTwoOut: breaksTwoOut, OUTCOMES: OUTCOMES, SAVE_VERSION: SAVE_VERSION, canResume: canResume,
    layoutOf: layoutOf, rulesFor: rulesFor, floorOf: floorOf, near: near,
    interior: interior, room: room, edgeAt: edgeAt, ekey: ekey, parseKey: parseKey, canPass: canPass, spreads: spreads,
    newGame: newGame, legalActions: legalActions, act: act, endTurn: endTurn, firePhase: firePhase,
    autoTurn: autoTurn, autoPlay: autoPlay, runBenchmark: runBenchmark, declareAllClear: declareAllClear,
    canDeclareAllClear: canDeclareAllClear, counts: counts, searchProgress: searchProgress, afterAction: afterAction,
  };
}));
