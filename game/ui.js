/*
 * Fireground (beta): browser interface. Original code by Sodaro Holdings, 2026.
 * Needs engine.js loaded first. No inline scripts, so it runs under a strict CSP.
 */
(function () {
  'use strict';
  const E = window.FireEngine;
  const $ = id => document.getElementById(id);
  const canvas = $('ff-map');
  if (!E || !canvas) return;
  const ctx = canvas.getContext('2d');
  const CELL = 64;                                // drawing units; the canvas itself is sized to the screen
  const FRAME_MS = 80;                            // about 12 frames a second, only while something moves
  const LOCATE_MS = 1400;
  const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reduce = !!(motion && motion.matches);
  const ROLE = {
    attack: { color: '#ff5a3c', label: 'Attack line' },
    search: { color: '#ffd23c', label: 'Primary search' },
    ric: { color: '#4ea3ff', label: 'RIC (rapid intervention)' },
  };
  const SAVE_KEY = 'fireground-save-v4';          // bump with SAVE_VERSION in engine.js
  const OLD_SAVES = ['fireground-save-v2', 'fireground-save-v3'];
  let s, selected = 'E1', shownEnd = false, frame = 0;
  let L = null;                                   // the building being played
  let view = null;                                // where each floor sits on the canvas, in cells
  let raf = 0, timer = 0, tokenScale = 1, scale = 1;   // drawing (scale: screen pixels per drawing unit)
  let locateId = null, locateUntil = 0;           // crew being pointed out on the map
  let dismissed = 0;                              // minute the two-in, two-out warning was last closed
  let announced = 0;                              // events already read out

  // ------------------------------------------------------------ setup
  function start(opts) { play(E.newGame(opts)); }
  // Show a game: a new one, or one loaded from this browser.
  function play(game, resumed) {
    s = game; L = E.layoutOf(s);
    selected = 'E1'; shownEnd = false; locateId = null; dismissed = 0;
    announced = resumed ? Math.max(0, s.events.length - 1) : 0;
    $('ff-seed').value = s.seed;
    $('ff-layout').value = s.layout; fillOrigins();
    $('ff-origin').value = s.setup.origin || ''; $('ff-occ').value = s.setup.occupants;
    $('ff-share').textContent = shareText();
    canvas.closest('.ff-game').classList.toggle('has-stairs', L.stairs.length > 0);
    canvas.setAttribute('aria-label', 'Top-down map of a ' + L.about + (L.floors.length > 1 ? ', one plan for each floor,' : '') +
      ' with the fire, smoke, crews and victims. Select a crew, then click a cell next to it or use the arrow keys or the move pad to move.');
    closeReview();
    sizeCanvas();
    update();
  }
  function opts() {
    return { layout: $('ff-layout').value, seed: $('ff-seed').value.trim(), origin: $('ff-origin').value || null, occupants: $('ff-occ').value };
  }
  function option(value, text) { const o = el('option', '', text); o.value = value; return o; }
  // The rooms a fire can start in depend on the building.
  function fillOrigins() {
    const box = $('ff-origin'), pickL = E.LAYOUTS[$('ff-layout').value], was = box.value;
    box.textContent = ''; box.appendChild(option('', 'Random room'));
    pickL.origins.slice().sort((p, q) => pickL.rooms[p].localeCompare(pickL.rooms[q])).forEach(c => box.appendChild(option(c, pickL.rooms[c])));
    box.value = pickL.origins.indexOf(was) >= 0 ? was : '';
  }
  // Everything someone else needs to run the same incident.
  function shareText() {
    const o = s.setup;
    return 'Fireground: ' + L.name + ', seed ' + s.seed + ', fire starts in: ' + (o.origin ? L.rooms[o.origin] : 'Random room') +
      ', occupants: ' + (o.occupants === 'random' ? 'Random' : o.occupants);
  }

  // ------------------------------------------------------------ drawing
  // Floors are drawn side by side, or on a narrow screen one above the other with the
  // top floor on top. Everything on the map goes through view, so taps and drawing agree.
  function makeView() {
    const box = canvas.closest('.ff-panel'), sideways = window.matchMedia && window.matchMedia('(max-height:500px) and (orientation:landscape)').matches;
    const stack = L.floors.length > 1 && box.clientWidth < 500 && !sideways;
    const v = { W: 0, H: 0, floors: [] };
    (stack ? L.floors.slice().reverse() : L.floors).forEach(f => {
      // The empty row under an upper floor is wasted space when floors are stacked.
      const h = stack && !L.map[L.H - 1].slice(f.x, f.x + f.w).trim() ? L.H - 1 : L.H;
      v.floors.push({ f: f, x: stack ? 0 : v.W, y: stack ? v.H : 0, h: h });
      if (stack) { v.W = Math.max(v.W, f.w); v.H += h; } else { v.W += f.w; v.H = L.H; }
    });
    return v;
  }
  // Grid cell to canvas cell, and back (null when there's nothing there).
  function toView(x, y) { const p = view.floors.find(q => x >= q.f.x && x < q.f.x + q.f.w); return [x - p.f.x + p.x, y + p.y]; }
  function fromView(vx, vy) {
    const p = view.floors.find(q => vx >= q.x && vx < q.x + q.f.w && vy >= q.y && vy < q.y + q.h);
    return p ? [vx - p.x + p.f.x, vy - p.y] : null;
  }
  function at(x, y) { const v = toView(x, y); return [v[0] * CELL, v[1] * CELL]; }
  function mid(x, y) { const p = at(x, y); return [p[0] + CELL / 2, p[1] + CELL / 2]; }
  function cellRect(x, y) { const p = at(x, y); return [p[0], p[1], CELL, CELL]; }
  const FLOOR = { L: '#3a3226', K: '#3b3a2c', A: '#2f3340', B: '#2f3340', C: '#2f3340', H: '#383028', D: '#33302a', G: '#2c2c2c', T: '#2b3a3d', U: '#30302a',
    E: '#2f3340', F: '#33302a', J: '#383028', P: '#2b3a3d', W: '#2b3a3d' };

  function draw() {
    const now = performance.now();
    frame = Math.floor(now * 0.06);               // 60 per second, whatever the real redraw rate
    ctx.clearRect(0, 0, view.W * CELL, view.H * CELL);
    // yard and street, and the air around an upper floor
    view.floors.forEach(p => {
      for (let y = 0; y < p.h; y++) for (let x = p.f.x; x < p.f.x + p.f.w; x++) {
        if (E.interior(s, x, y)) continue;
        ctx.fillStyle = L.map[y][x] === ' ' ? '#12161b' : y === 0 ? '#22262b' : '#1b2a1d';
        ctx.fillRect(...cellRect(x, y));
      }
    });
    const small = Math.min(18, Math.max(11, 9 / scale));      // side and floor names stay readable on small screens
    ctx.fillStyle = '#8c949c'; ctx.font = small + 'px system-ui, sans-serif';
    view.floors.forEach(p => {
      const x0 = p.x * CELL, y0 = p.y * CELL, w = p.f.w * CELL, h = p.h * CELL;
      const ground = p.f === L.floors[0], base = y0 + small + 3;
      ctx.textAlign = 'left';
      if (ground) ctx.fillText('SIDE A: street', x0 + 6, base);
      if (L.floors.length > 1) { ctx.textAlign = 'right'; ctx.fillText(p.f.name.toUpperCase(), x0 + w - 8, base); }
      if (!ground) return;
      ctx.textAlign = 'center';
      ctx.save(); ctx.translate(x0 + w - small - 5, y0 + h / 2); ctx.rotate(Math.PI / 2); ctx.fillText('SIDE B', 0, 0); ctx.restore();
      ctx.fillText('SIDE C: rear', x0 + w / 2, y0 + h - 6);
      ctx.save(); ctx.translate(x0 + small - 1, y0 + h / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('SIDE D', 0, 0); ctx.restore();
    });

    // floors, search marks, hazards
    L.interior.forEach(([x, y]) => {
      const [px, py] = at(x, y);
      ctx.fillStyle = FLOOR[E.room(s, x, y)] || '#33302a';
      ctx.fillRect(...cellRect(x, y));
      if (s.searched[y][x]) {
        ctx.strokeStyle = 'rgba(120,220,140,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px + 20, py + 8); ctx.lineTo(px + 8, py + 8); ctx.lineTo(px + 8, py + 20); ctx.stroke();
      }
      if (s.second[y][x]) {
        ctx.strokeStyle = 'rgba(120,220,140,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(px + CELL - 20, py + CELL - 8); ctx.lineTo(px + CELL - 8, py + CELL - 8); ctx.lineTo(px + CELL - 8, py + CELL - 20); ctx.stroke();
      }
      const h = s.hazard[y][x];
      if (h === 1) { ctx.fillStyle = 'rgba(150,150,150,.55)'; ctx.fillRect(...cellRect(x, y)); }
      if (h === 2) {
        const f = reduce ? 0 : Math.sin(frame / 6 + x * 1.7 + y) * 0.08;
        ctx.fillStyle = 'rgba(255,' + (90 + (s.burn[y][x] > 4 ? 0 : 40)) + ',20,' + (0.78 + f) + ')';
        ctx.fillRect(...cellRect(x, y));
        ctx.fillStyle = 'rgba(255,220,120,.85)'; ctx.font = '22px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('🔥', px + CELL / 2, py + CELL / 2 + 8);
      } else if (s.wet[y][x]) {                   // water is holding this area for the rest of the minute
        ctx.strokeStyle = '#5ab4ff'; ctx.lineWidth = 3; ctx.strokeRect(px + 6, py + 6, CELL - 12, CELL - 12);
      }
    });
    L.stairs.forEach(([x1, y1, x2, y2]) => { drawStairs(x1, y1, 'UP'); drawStairs(x2, y2, 'DOWN'); });
    // rollover warning
    Object.keys(s.rooms).forEach(code => {
      if (!s.rooms[code].rollover) return;
      const pulse = reduce ? 1 : 0.5 + 0.5 * Math.abs(Math.sin(frame / 10));
      ctx.strokeStyle = 'rgba(255,170,0,' + pulse + ')'; ctx.lineWidth = 4;
      L.roomCells[code].forEach(([x, y]) => { const [px, py] = at(x, y); ctx.strokeRect(px + 3, py + 3, CELL - 6, CELL - 6); });
    });
    Object.keys(L.rooms).forEach(drawRoomName);
    // edges: walls, doors, windows
    for (const k in s.edges) {
      const e = s.edges[k];
      if (e.yard || e.kind === 'open') continue;
      const [a, b] = E.parseKey(k);
      const [px, py] = at(a[0], a[1]);              // a is always the left or upper cell
      let x1 = px, y1 = py, x2 = px + CELL, y2 = py + CELL;
      if (a[0] !== b[0]) x1 = x2; else y1 = y2;
      ctx.setLineDash([]);
      if (e.kind === 'wall') { ctx.strokeStyle = '#d9d4c7'; ctx.lineWidth = e.exterior ? 6 : 4; line(x1, y1, x2, y2); continue; }
      ctx.strokeStyle = '#d9d4c7'; ctx.lineWidth = e.exterior ? 6 : 4;
      const ix = (x2 - x1) * 0.2, iy = (y2 - y1) * 0.2;
      line(x1, y1, x1 + ix, y1 + iy); line(x2 - ix, y2 - iy, x2, y2);
      if (e.kind === 'window') {
        ctx.strokeStyle = e.broken ? 'rgba(140,200,255,.5)' : '#8cc8ff'; ctx.lineWidth = 4;
        if (e.broken) ctx.setLineDash([4, 5]);
        line(x1 + ix, y1 + iy, x2 - ix, y2 - iy); ctx.setLineDash([]);
      } else if (!e.open) {
        ctx.strokeStyle = e.locked ? '#c0392b' : '#a0703c'; ctx.lineWidth = 6;
        line(x1 + ix, y1 + iy, x2 - ix, y2 - iy);
      } else if (e.burned) {
        ctx.strokeStyle = 'rgba(40,20,10,.9)'; ctx.lineWidth = 3; ctx.setLineDash([2, 4]);
        line(x1 + ix, y1 + iy, x2 - ix, y2 - iy); ctx.setLineDash([]);
      }
    }
    // hose line
    const atk = s.crews.find(c => c.role === 'attack');
    if (atk && atk.lineFrom && !atk.out) {
      ctx.strokeStyle = 'rgba(255,240,200,.65)'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
      const from = [atk.lineFrom.x, atk.lineFrom.y], to = [atk.x, atk.y];
      // The line goes up the stairs: draw the part on each floor.
      const flight = E.floorOf(s, from[0]) === E.floorOf(s, to[0]) ? null : L.stairs[0];
      if (flight) { line(...mid(...from), ...mid(flight[0], flight[1])); line(...mid(flight[2], flight[3]), ...mid(...to)); }
      else line(...mid(...from), ...mid(...to));
      ctx.setLineDash([]);
    }
    // victims
    s.victims.forEach(v => {
      if (v.state !== 'found' && v.state !== 'lost') return;
      if (v.state === 'lost' && v.lostHidden) return;
      const [cx, my] = mid(v.x, v.y), cy = my + 16;
      ctx.fillStyle = v.state === 'lost' ? '#555' : '#ffffff';
      ctx.beginPath(); ctx.ellipse(cx, cy, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx - 18, cy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.font = '700 9px system-ui, sans-serif'; ctx.fillText('VIC', cx, cy + 3);
    });
    drawCrews(now);
  }

  function drawStairs(x, y, word) {
    const [px, py] = at(x, y);
    ctx.setLineDash([]); ctx.strokeStyle = 'rgba(232,234,237,.4)'; ctx.lineWidth = 2;
    for (let i = 1; i < 6; i++) line(px + 12, py + i * 10 + 2, px + CELL - 12, py + i * 10 + 2);
    const size = Math.min(17, Math.max(11, 9 / scale));
    ctx.font = '700 ' + size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
    const w = ctx.measureText(word).width + 8;
    ctx.fillStyle = 'rgba(15,18,22,.85)'; ctx.fillRect(px + (CELL - w) / 2, py + CELL - size - 7, w, size + 4);
    ctx.fillStyle = '#ffe27a'; ctx.fillText(word, px + CELL / 2, py + CELL - 7);
  }
  // Room names go along the top of the room. They grow on small screens, break onto a
  // second line in narrow rooms, and are left out where they'd be too small to read.
  function drawRoomName(code) {
    const [x, y] = L.roomCells[code][0], words = L.rooms[code].toUpperCase();
    let run = 1; while (E.room(s, x + run, y) === code) run++;
    const wide = (run > 3 ? 2 : run) * CELL - 8, want = Math.min(22, Math.max(11, 9 / scale));
    const font = size => { ctx.font = '600 ' + size + 'px system-ui, sans-serif'; };
    const fit = list => { font(want); return Math.min(want, want * wide / Math.max(...list.map(t => ctx.measureText(t).width))); };
    const two = words.split(' ');
    let lines = [words], size = fit(lines);
    if (size < want && two.length > 1 && fit(two) > size) { lines = two; size = fit(two); }
    if (size * scale < 5.5) return;
    const [px, py] = at(x, y);
    font(size); ctx.fillStyle = 'rgba(232,234,237,.75)'; ctx.textAlign = 'center';
    lines.forEach((t, i) => ctx.fillText(t, px + (wide + 8) / 2, py + size + 3 + i * (size + 1)));
  }

  // A crew that is out with EMS leaves the map while the incident is running.
  function onMap(c) { return !(c.out && !E.interior(s, c.x, c.y) && !c.down && s.over === null); }
  function drawCrews(now) {
    const big = tokenScale, r = 13 * big;
    const shown = s.crews.filter(onMap), stack = {}, placed = {};
    shown.forEach(c => {
      const key = c.x + ',' + c.y, mates = shown.filter(o => o.x === c.x && o.y === c.y).length;
      const n = stack[key] = (stack[key] || 0) + 1;
      // Spread a stack across the cell without spilling into the next one.
      const step = mates > 1 ? Math.min(16, Math.max(0, CELL - 10 - 2 * r) / (mates - 1)) : 0;
      const [px, py] = at(c.x, c.y);
      placed[c.id] = [px + 5 + r + (n - 1) * step, py + Math.min(40, CELL - r - 2) - (n - 1) * (big > 1.5 ? 0 : 6)];
    });
    // The selected crew is drawn last, so it is always on top of a stack.
    shown.filter(c => c.id !== selected).concat(shown.filter(c => c.id === selected)).forEach(c => {
      const [cx, cy] = placed[c.id];
      if (c.id === selected) {
        ring(cx, cy, r + 3, '#111', 6 * big);
        ring(cx, cy, r + 3, '#ffffff', 3 * big);
      }
      ctx.fillStyle = c.out ? '#666' : ROLE[c.role].color;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = '700 ' + (big > 1.5 ? 12 : 10) * big + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(c.id, cx, cy + 4 * big);
      if (c.down && (reduce || frame % 30 < 20)) {
        ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 3; line(cx - 12, cy - 12, cx + 12, cy + 12); line(cx + 12, cy - 12, cx - 12, cy + 12);
      }
      if (c.carrying) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + 12, cy - 12, 5, 0, Math.PI * 2); ctx.fill(); }
      if (c.lowAir && (reduce || frame % 20 < 10)) ring(cx, cy, r + 6, '#ff2020', 2);
      if (c.id === locateId && now < locateUntil) {
        const grow = reduce ? 6 : 12 * Math.abs(Math.sin((locateUntil - now) / 220));
        ring(cx, cy, r + 9 + grow, '#111', 8);
        ring(cx, cy, r + 9 + grow, '#ffe27a', 5);
      }
    });
    drawStackCounts(stack);
  }
  // On a small screen stacked markers overlap, so show how many crews are in the cell.
  function drawStackCounts(stack) {
    if (tokenScale < 1.2) return;
    Object.keys(stack).forEach(key => {
      if (stack[key] < 2) return;
      const [px, py] = at(...key.split(',').map(Number)), cx = px + CELL - 10, cy = py + CELL - 12;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('' + stack[key], cx, cy + 5);
    });
  }
  function ring(x, y, r, color, width) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
  function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

  // Redraw only when something changed. While fire, rollover or an alarm is on the
  // map, keep a slow animation going; otherwise the page sits idle.
  function animating() {
    if (reduce) return false;
    return performance.now() < locateUntil || s.hazard.some(row => row.indexOf(2) >= 0) ||
      Object.keys(s.rooms).some(code => s.rooms[code].rollover) ||
      s.crews.some(c => (c.down || c.lowAir) && onMap(c));
  }
  function requestDraw() {
    if (raf || document.hidden) return;
    raf = window.requestAnimationFrame(() => { raf = 0; draw(); schedule(); });
  }
  function schedule() {
    window.clearTimeout(timer); timer = 0;
    if (document.hidden) return;
    const left = locateUntil - performance.now();
    if (animating()) timer = window.setTimeout(requestDraw, FRAME_MS);
    else if (left > 0) timer = window.setTimeout(requestDraw, left + 20);   // take the static highlight off again
  }
  function pauseDrawing() {
    window.clearTimeout(timer); timer = 0;
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
  }
  // Match the canvas to the screen's real pixels. Taps are mapped from the CSS size, so they are unaffected.
  function sizeCanvas() {
    if (!s) return;
    view = makeView();
    const ratio = view.W / view.H, box = canvas.parentElement;
    canvas.style.aspectRatio = view.W + ' / ' + view.H;
    box.style.setProperty('--ff-ratio', ratio);              // phones held sideways fit the map to the height
    const css = canvas.clientWidth; if (!css) return;
    const w = Math.min(2048, Math.round(css * (window.devicePixelRatio || 1))), h = Math.round(w / ratio);
    const cell = css / view.W;
    scale = cell / CELL;
    tokenScale = Math.min(cell < 28 ? 2 : 1.5, Math.max(1, 56 / cell));   // bigger crew markers on small screens
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.setTransform(w / (view.W * CELL), 0, 0, h / (view.H * CELL), 0, 0);
    draw(); schedule();
  }

  // ------------------------------------------------------------ panels
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

  function renderCrews() {
    const box = $('ff-crews');
    const had = box.contains(document.activeElement) ? document.activeElement.dataset.crew : null;
    box.textContent = '';
    s.crews.forEach(c => {
      const b = el('button', 'ff-crew' + (c.id === selected ? ' is-on' : ''));
      b.type = 'button'; b.dataset.crew = c.id; b.setAttribute('aria-pressed', c.id === selected);
      const dot = el('span', 'ff-dot'); dot.style.background = ROLE[c.role].color; b.appendChild(dot);
      const t = el('span', 'ff-crew-t');
      t.appendChild(el('strong', '', c.name));
      t.appendChild(el('small', '', ROLE[c.role].label + (L.floors.length > 1 && !c.out ? ' · ' + where(c) : '')));
      b.appendChild(t);
      const st = el('span', 'ff-crew-s');
      st.appendChild(el('b', c.down ? 'ff-bad' : '', crewStatus(c)));
      const air = el('span', 'ff-air'); const fill = el('i');
      fill.style.width = Math.max(0, 100 * c.air / E.rulesFor(s).airFull) + '%';
      if (c.lowAir) fill.className = 'low';
      air.appendChild(fill); air.title = 'Air: ' + c.air + ' of ' + E.rulesFor(s).airFull; st.appendChild(air);
      b.appendChild(st);
      box.appendChild(b);
      if (had === c.id) b.focus({ preventScroll: true });   // rebuilding the list must not lose keyboard focus
    });
    const a2 = s.secondAlarm;
    if (a2 && !a2.arrived) box.appendChild(el('p', 'ff-muted', 'Engine 3 (second alarm) is due at minute ' + a2.at + '. It takes over as RIC, then Engine 2 joins the search.'));
  }

  function renderActions() {
    const box = $('ff-actions');
    if (box.contains(document.activeElement)) box.focus({ preventScroll: true });   // keep keyboard focus here through the rebuild
    box.textContent = '';
    const c = s.crews.find(x => x.id === selected);
    const acts = E.legalActions(s, selected);
    if (s.over) { box.appendChild(el('p', 'ff-muted', 'The incident is over. Read the review, or start a new incident.')); return; }
    if (!acts.length) {
      box.appendChild(el('p', 'ff-muted', c.down ? c.name + ' is down. Send the RIC.' : c.out ? c.name + ' is out with EMS.' : c.name + ' has no actions left this turn.'));
      return;
    }
    acts.forEach((a, i) => {
      const risky = leavesNoRic(c, a);
      const b = el('button', 'ff-act ff-act-' + a.type + (risky ? ' ff-act-risky' : ''), a.label + (a.cost ? '  ·  ' + a.cost + ' AP' : '') + (risky ? '  ·  ⚠ no RIC outside' : ''));
      b.type = 'button'; b.dataset.act = i; box.appendChild(b);
    });
    box._acts = acts;
  }

  // Would this move take the crew inside with no RIC left outside?
  function leavesNoRic(c, a) {
    if (a.type !== 'move' || E.interior(s, c.x, c.y)) return false;
    const n = E.near(s, c.x, c.y).find(q => q.k === a.dir);
    return E.interior(s, n.x, n.y) && E.breaksTwoOut(s, c);
  }
  // The warning stays up while the rule is broken. Closing it hides it for the rest of the minute. It never blocks play.
  function renderWarning() {
    const list = s.stats.twoOut, last = list[list.length - 1];
    const show = !s.over && list.length > 0 && dismissed !== s.turn && (last === s.turn || E.twoOutBroken(s));
    $('ff-warn').hidden = !show;
    if (show) $('ff-warn-text').textContent = 'No RIC is outside while crews are inside. Violation recorded, minute ' + last + ' (' + list.length + ' so far, ' + E.SCORE.twoOut + ' points each). Bring the RIC back out, or pull everyone out.';
  }

  // What an arrow does: move if the crew can, otherwise work the door on that side.
  function stepAction(dir) {
    const acts = E.legalActions(s, selected);
    return acts.find(q => q.type === 'move' && q.dir === dir) || acts.find(q => q.type === 'door' && q.dir === dir) || null;
  }
  function crew(id) { return s.crews.find(c => c.id === id); }
  function crewStatus(c) { return c.out ? 'Out (EMS)' : c.down ? 'MAYDAY' : c.ap + ' AP'; }
  function where(c) { return E.interior(s, c.x, c.y) ? L.floors[E.floorOf(s, c.x)].name : 'Outside'; }
  const DIR_NAME = { N: 'North', E: 'East', S: 'South', W: 'West', UP: 'Up the stairs', DOWN: 'Down the stairs' };
  // 'UP' or 'DOWN' when the crew is standing at one end of a flight of stairs.
  function stairsHere(c) { const n = E.near(s, c.x, c.y).find(q => q.rise); return n ? n.k : null; }

  function renderPad() {
    const c = crew(selected), flight = stairsHere(c);
    $('ff-pad-stairs').dataset.dir = flight || 'UP';
    $('ff-pad').querySelectorAll('[data-dir]').forEach(b => {
      const a = stepAction(b.dataset.dir);
      // aria-disabled, not disabled: a disabled button would drop keyboard focus.
      b.setAttribute('aria-disabled', a ? 'false' : 'true');
      b.setAttribute('aria-label', DIR_NAME[b.dataset.dir] + ': ' + (a ? a.label + ', ' + a.cost + ' AP' + (leavesNoRic(c, a) ? ', warning: no RIC outside' : '') : 'not available'));
      if (b.id === 'ff-pad-stairs') { b.querySelector('small').textContent = flight === 'DOWN' ? 'Down' : flight ? 'Up' : 'Stairs'; return; }
      b.querySelector('small').textContent = a && a.type === 'door' ? 'Door' : '';
    });
    $('ff-pad-dot').style.background = ROLE[c.role].color;
    $('ff-pad-name').textContent = c.name;
    $('ff-pad-ap').textContent = crewStatus(c);
    $('ff-pad-end').disabled = !!s.over;
  }

  function renderStatus() {
    const k = E.counts(s);
    $('ff-turn').textContent = s.turn;
    $('ff-fire').textContent = k.fire;
    $('ff-smoke').textContent = k.smoke;
    $('ff-search').textContent = k.search.done + ' / ' + k.search.total;
    $('ff-vic').textContent = k.victims.rescued + ' out · ' + (k.victims.found + k.victims.carried) + ' found inside · ' + k.victims.lost + ' lost · Secondary search ' + k.secondary + ' / ' + k.search.total;
    $('ff-reported').textContent = s.reported;
    const bar = $('ff-damage'); bar.style.width = k.damagePct + '%'; bar.className = k.damagePct >= 60 ? 'warn' : '';
    $('ff-damage-t').textContent = k.damagePct + '%';
    $('ff-allclear').disabled = !E.canDeclareAllClear(s);
    $('ff-end').disabled = !!s.over; $('ff-auto').disabled = !!s.over;
  }

  function renderLog() {
    const box = $('ff-log'); box.textContent = '';
    s.events.slice(-40).reverse().forEach(e => {
      const li = el('li', 'ff-ev ff-ev-' + e.type);
      li.appendChild(el('span', 'ff-ev-t', 'Min ' + e.turn));
      li.appendChild(document.createTextNode(' ' + e.text));
      box.appendChild(li);
    });
    const fresh = s.events.slice(announced);
    announced = s.events.length;
    if (fresh.length) say(fresh.map(e => e.text).join(' '));
  }
  function say(text) { $('ff-live').textContent = text; }

  function update() {
    closeChooser(false);
    renderCrews(); renderActions(); renderPad(); renderStatus(); renderWarning(); renderLog();
    requestDraw();
    if (s.over && !shownEnd) { shownEnd = true; showReview(); }
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
  }

  // ------------------------------------------------------------ dialogs
  let returnTo = null;
  function openDialog(box, first) {
    returnTo = document.activeElement;
    box.hidden = false;
    first.focus();
  }
  function closeDialog(box) {
    if (box.hidden) return;
    box.hidden = true;
    const ok = returnTo && returnTo !== document.body && document.contains(returnTo) && !returnTo.disabled && returnTo.getClientRects().length;
    (ok ? returnTo : canvas).focus({ preventScroll: true });
    returnTo = null;
  }
  function trapTab(ev, box) {
    const list = Array.from(box.querySelectorAll('a[href], button:not([disabled])'));
    const first = list[0], last = list[list.length - 1], at = document.activeElement;
    if (!box.contains(at) || (ev.shiftKey && at === first)) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); }
    else if (!ev.shiftKey && at === last) { ev.preventDefault(); first.focus(); }
  }
  function openHelp() { closeChooser(false); openDialog($('ff-help'), $('ff-help-close')); }
  function closeHelp() { closeDialog($('ff-help')); }

  // ------------------------------------------------------------ after-action review
  function showReview() {
    const r = E.afterAction(s);
    const box = $('ff-review-body'); box.textContent = '';
    box.appendChild(el('h3', s.over && s.over.success ? 'ff-good' : 'ff-bad', s.over ? s.over.label : 'Incident running'));
    box.appendChild(el('p', 'ff-score', 'Score: ' + r.score.total + ' of 100'));
    if (r.score.off.length) { const off = el('ul', 'ff-off'); r.score.off.forEach(o => off.appendChild(el('li', '', o.text + ': −' + o.points))); box.appendChild(off); }
    const ul = el('ul'); r.lines.forEach(t => ul.appendChild(el('li', '', t))); box.appendChild(ul);
    box.appendChild(el('h4', '', 'Lessons'));
    const ol = el('ul', 'ff-lessons');
    r.lessons.forEach(l => { const li = el('li'); li.appendChild(el('strong', '', l.topic + ': ')); li.appendChild(document.createTextNode(l.text)); ol.appendChild(li); });
    box.appendChild(ol);
    box.appendChild(el('p', 'ff-muted', 'This is a training game, not official guidance. Check every lesson with your instructor and your department\'s SOGs.'));
    openDialog($('ff-review'), $('ff-review-close'));
    box.parentNode.scrollTop = 0;                 // the focused button is at the bottom; start at the outcome
  }
  function closeReview() { closeDialog($('ff-review')); }

  // ------------------------------------------------------------ selecting and finding crews
  function select(id) {
    selected = id; update();
    const c = crew(id);
    say(c.name + ' selected, ' + crewStatus(c) + (L.floors.length > 1 && !c.out ? ', ' + where(c).toLowerCase() : '') + '.');
  }
  function locate(id) {
    const c = crew(id);
    if (!onMap(c)) return;
    // On a phone the map may be scrolled away: bring the crew's cell back into view, and no further.
    const r = canvas.getBoundingClientRect(), ch = r.height / view.H, top = r.top + toView(c.x, c.y)[1] * ch, bottom = top + ch;
    const pad = $('ff-pad').getBoundingClientRect(), floor = pad.height ? pad.top : window.innerHeight;
    const by = top < 8 ? top - 8 : bottom > floor - 8 ? bottom - floor + 8 : 0;
    if (by) window.scrollBy({ top: by, behavior: reduce ? 'auto' : 'smooth' });
    locateId = id; locateUntil = performance.now() + LOCATE_MS;
    requestDraw();
  }

  // Several crews in one cell: list them, so nobody has to hit a 6-pixel target.
  function openChooser(x, y, here) {
    const box = $('ff-choose'); box.textContent = '';
    here.forEach(c => {
      const b = el('button', 'ff-btn' + (c.id === selected ? ' is-on' : ''));
      b.type = 'button'; b.dataset.crew = c.id; b.setAttribute('aria-pressed', c.id === selected);
      const dot = el('span', 'ff-dot'); dot.style.background = ROLE[c.role].color;
      b.appendChild(dot); b.appendChild(el('span', '', c.name + ' · ' + crewStatus(c)));
      box.appendChild(b);
    });
    box.hidden = false;
    const cw = canvas.clientWidth / view.W, ch = canvas.clientHeight / view.H, [vx, vy] = toView(x, y);
    const left = Math.max(4, Math.min((vx + 0.5) * cw - box.offsetWidth / 2, canvas.clientWidth - box.offsetWidth - 4));
    const top = vy < view.H / 2 ? (vy + 1) * ch + 4 : vy * ch - box.offsetHeight - 4;
    box.style.left = left + 'px'; box.style.top = Math.max(4, top) + 'px';
    (box.querySelector('.is-on') || box.firstChild).focus({ preventScroll: true });
  }
  function closeChooser(refocus) {
    const box = $('ff-choose'); if (box.hidden) return;
    const had = box.contains(document.activeElement);
    box.hidden = true;
    if (refocus || had) canvas.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ input
  function doAct(a) {
    if (E.act(s, selected, a)) update();
  }
  function endTurn() {
    if (s.over) return;
    const before = s.events.length;
    E.endTurn(s); update();
    if (s.events.length === before) say('Minute ' + s.turn + '. No new reports.');
  }
  $('ff-actions').addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const a = $('ff-actions')._acts[+b.dataset.act]; if (a) doAct(a);
  });
  $('ff-crews').addEventListener('click', ev => {
    const b = ev.target.closest('[data-crew]'); if (!b) return;
    select(b.dataset.crew); locate(selected);
  });
  $('ff-choose').addEventListener('click', ev => {
    const b = ev.target.closest('[data-crew]'); if (b) select(b.dataset.crew);
  });
  document.addEventListener('pointerdown', ev => {
    if (!ev.target.closest('#ff-choose, #ff-map')) closeChooser(false);
  });
  $('ff-pad').addEventListener('click', ev => {
    const b = ev.target.closest('[data-dir]'); if (!b || s.over) return;
    const a = stepAction(b.dataset.dir);
    if (a) doAct(a); else say(crew(selected).name + (b.id === 'ff-pad-stairs' && !stairsHere(crew(selected)) ? ' isn\'t at the stairs.' : ' can\'t go ' + DIR_NAME[b.dataset.dir].toLowerCase() + '.'));
  });
  canvas.addEventListener('click', ev => {
    if (!s || s.over) return;
    if (!$('ff-choose').hidden) { closeChooser(true); return; }   // a tap outside the list only closes it
    const r = canvas.getBoundingClientRect();
    const cell = fromView(Math.floor((ev.clientX - r.left) / r.width * view.W), Math.floor((ev.clientY - r.top) / r.height * view.H));
    if (!cell) return;
    const [x, y] = cell;
    const here = s.crews.filter(c => c.x === x && c.y === y && !c.out);
    if (here.length > 1) { openChooser(x, y, here); return; }
    if (here.length) { select(here[0].id); return; }
    const c = crew(selected);
    const d = E.near(s, c.x, c.y).find(q => q.x === x && q.y === y);   // the other end of the stairs counts as next to it
    if (!d) return;
    const a = stepAction(d.k) || E.legalActions(s, selected).find(q => q.type === 'water' && q.dir === d.k);
    if (a) doAct(a);
  });
  document.addEventListener('keydown', ev => {
    if (!s) return;
    const dialog = [$('ff-help'), $('ff-review')].find(b => !b.hidden);
    if (dialog) {
      if (ev.key === 'Escape') { ev.preventDefault(); closeDialog(dialog); }
      else if (ev.key === 'Tab') trapTab(ev, dialog);
      return;
    }
    if (ev.key === 'Escape') { closeChooser(true); return; }
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest('input, select, textarea')) return;   // leave browser shortcuts alone
    if (ev.key === '?') { ev.preventDefault(); openHelp(); return; }
    const map = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W', w: 'N', d: 'E', s: 'S', a: 'W' };
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    const dir = k === 'u' ? stairsHere(crew(selected)) : map[k];
    if (dir && document.activeElement && document.activeElement.closest('.ff-game')) {
      const a = stepAction(dir);
      if (a) { ev.preventDefault(); doAct(a); }
    } else if (/^[1-4]$/.test(k) && s.crews[+k - 1]) select(s.crews[+k - 1].id);
    else if (k === 'e') endTurn();
  });
  $('ff-end').addEventListener('click', endTurn);
  $('ff-pad-end').addEventListener('click', endTurn);
  $('ff-help-open').addEventListener('click', openHelp);
  $('ff-pad-help').addEventListener('click', openHelp);
  $('ff-help-close').addEventListener('click', closeHelp);
  $('ff-help').addEventListener('click', ev => { if (ev.target === $('ff-help')) closeHelp(); });
  $('ff-pad-toggle').addEventListener('click', () => {
    const on = $('ff-pad').classList.toggle('is-on');
    $('ff-pad-toggle').setAttribute('aria-pressed', on);
  });
  $('ff-auto').addEventListener('click', () => { E.autoTurn(s, 'coordinated'); update(); });
  $('ff-warn-close').addEventListener('click', () => { dismissed = s.turn; renderWarning(); canvas.focus({ preventScroll: true }); });
  $('ff-allclear').addEventListener('click', () => { if (E.declareAllClear(s)) update(); });
  $('ff-new').addEventListener('click', () => start(opts()));
  $('ff-random').addEventListener('click', () => { $('ff-seed').value = ''; start(opts()); });
  $('ff-review-close').addEventListener('click', closeReview);
  $('ff-layout').addEventListener('change', fillOrigins);
  $('ff-review-again').addEventListener('click', () => start({ layout: s.layout, seed: s.seed, origin: s.setup.origin, occupants: s.setup.occupants }));
  $('ff-export').addEventListener('click', () => {
    // A compact brief for an AI incident commander or after-action reviewer.
    const brief = {
      game: 'Fireground beta', incident: shareText(), seed: s.seed, turn: s.turn, over: s.over, counts: E.counts(s), score: E.score(s), twoOutViolations: s.stats.twoOut, allClear: s.stats.allClear, rules: E.rulesFor(s),
      building: { id: L.id, name: L.name, map: L.map, rooms: L.rooms, floors: L.floors, stairs: L.stairs },
      crews: s.crews.map(c => ({ id: c.id, role: c.role, x: c.x, y: c.y, ap: c.ap, air: c.air, lowAir: c.lowAir, down: c.down, out: c.out, carrying: c.carrying, actions: E.legalActions(s, c.id) })),
      knownVictims: s.victims.filter(v => v.state !== 'hidden').map(v => ({ id: v.id, x: v.x, y: v.y, state: v.state })),
      hazard: s.hazard, searched: s.searched, secondarySearched: s.second, events: s.events.slice(-20),
    };
    const txt = JSON.stringify(brief, null, 1);
    const out = $('ff-export-out'); out.hidden = false; out.value = txt; out.select();
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => { $('ff-live').textContent = 'Game state copied for an AI reviewer.'; }, () => {});
  });

  // ------------------------------------------------------------ screen and motion changes
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseDrawing(); else requestDraw(); });
  if (motion) {
    const changed = () => { reduce = motion.matches; requestDraw(); };
    if (motion.addEventListener) motion.addEventListener('change', changed); else motion.addListener(changed);
  }
  window.addEventListener('resize', () => { closeChooser(false); sizeCanvas(); });
  if (window.ResizeObserver) new ResizeObserver(sizeCanvas).observe(canvas);

  // ------------------------------------------------------------ start
  // The help overlay shows the same map key as the page, which phones hide to save space.
  const key = $('ff-legend').cloneNode(true);
  key.removeAttribute('id'); key.removeAttribute('aria-hidden'); $('ff-help-legend').appendChild(key);
  Object.keys(E.LAYOUTS).forEach(id => $('ff-layout').appendChild(option(id, E.LAYOUTS[id].name)));
  // Saves from an older version don't fit this one, so they are cleared and a new game starts.
  let saved = null;
  try { OLD_SAVES.forEach(k => localStorage.removeItem(k)); saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { saved = null; }
  if (E.canResume(saved) && !saved.over) play(saved, true);
  else start({});
}());
