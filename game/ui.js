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
  const CELL = 64;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ROLE = {
    attack: { color: '#ff5a3c', label: 'Attack line' },
    search: { color: '#ffd23c', label: 'Primary search' },
    ric: { color: '#4ea3ff', label: 'RIC (rapid intervention)' },
  };
  const SAVE_KEY = 'fireground-save-v2';
  let s, selected = 'E1', shownEnd = false, frame = 0;

  // ------------------------------------------------------------ setup
  function start(opts) {
    s = E.newGame(opts);
    selected = 'E1'; shownEnd = false;
    $('ff-seed').value = s.seed;
    closeReview();
    update();
  }
  function opts() {
    return { seed: $('ff-seed').value.trim(), origin: $('ff-origin').value || null, occupants: $('ff-occ').value };
  }

  // ------------------------------------------------------------ drawing
  function cellRect(x, y) { return [x * CELL, y * CELL, CELL, CELL]; }
  const FLOOR = { L: '#3a3226', K: '#3b3a2c', A: '#2f3340', B: '#2f3340', C: '#2f3340', H: '#383028', D: '#33302a', G: '#2c2c2c', T: '#2b3a3d', U: '#30302a' };

  function draw() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // yard and street
    for (let y = 0; y < E.H; y++) for (let x = 0; x < E.W; x++) {
      if (E.interior(x, y)) continue;
      ctx.fillStyle = y === 0 ? '#22262b' : '#1b2a1d';
      ctx.fillRect(...cellRect(x, y));
    }
    ctx.fillStyle = '#8c949c'; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('SIDE A: street', 6, 14);
    ctx.save(); ctx.translate(E.W * CELL - 16, E.H * CELL / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('SIDE B', 0, 0); ctx.restore();
    ctx.textAlign = 'center'; ctx.fillText('SIDE C: rear', E.W * CELL / 2, E.H * CELL - 6);
    ctx.save(); ctx.translate(10, E.H * CELL / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('SIDE D', 0, 0); ctx.restore();

    // floors, search marks, hazards
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) {
      const r = E.room(x, y);
      ctx.fillStyle = FLOOR[r];
      ctx.fillRect(...cellRect(x, y));
      if (s.searched[y][x]) {
        ctx.strokeStyle = 'rgba(120,220,140,.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x * CELL + 8, y * CELL + 8); ctx.lineTo(x * CELL + 20, y * CELL + 8); ctx.moveTo(x * CELL + 8, y * CELL + 8); ctx.lineTo(x * CELL + 8, y * CELL + 20); ctx.stroke();
      }
      const h = s.hazard[y][x];
      if (h === 1) { ctx.fillStyle = 'rgba(150,150,150,.55)'; ctx.fillRect(...cellRect(x, y)); }
      if (h === 2) {
        const f = reduce ? 0 : Math.sin(frame / 6 + x * 1.7 + y) * 0.08;
        ctx.fillStyle = 'rgba(255,' + (90 + (s.burn[y][x] > 4 ? 0 : 40)) + ',20,' + (0.78 + f) + ')';
        ctx.fillRect(...cellRect(x, y));
        ctx.fillStyle = 'rgba(255,220,120,.85)'; ctx.font = '22px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('🔥', x * CELL + CELL / 2, y * CELL + CELL / 2 + 8);
      }
    }
    // rollover warning
    Object.keys(s.rooms).forEach(code => {
      if (!s.rooms[code].rollover) return;
      const pulse = reduce ? 1 : 0.5 + 0.5 * Math.abs(Math.sin(frame / 10));
      ctx.strokeStyle = 'rgba(255,170,0,' + pulse + ')'; ctx.lineWidth = 4;
      for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) if (E.room(x, y) === code) ctx.strokeRect(x * CELL + 3, y * CELL + 3, CELL - 6, CELL - 6);
    });
    // room labels
    ctx.fillStyle = 'rgba(232,234,237,.75)'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    const done = {};
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) {
      const r = E.room(x, y); if (done[r]) continue; done[r] = true;
      ctx.fillText(E.ROOM_NAMES[r].toUpperCase(), x * CELL + CELL, y * CELL + 14);
    }
    // edges: walls, doors, windows
    for (const k in s.edges) {
      const e = s.edges[k];
      if (e.yard || e.kind === 'open') continue;
      const [a, b] = E.parseKey(k);
      let x1, y1, x2, y2;
      if (a[0] !== b[0]) { const X = Math.max(a[0], b[0]) * CELL; x1 = X; x2 = X; y1 = a[1] * CELL; y2 = y1 + CELL; }
      else { const Y = Math.max(a[1], b[1]) * CELL; y1 = Y; y2 = Y; x1 = a[0] * CELL; x2 = x1 + CELL; }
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
      line(atk.lineFrom.x * CELL + CELL / 2, atk.lineFrom.y * CELL + CELL / 2, atk.x * CELL + CELL / 2, atk.y * CELL + CELL / 2);
      ctx.setLineDash([]);
    }
    // victims
    s.victims.forEach(v => {
      if (v.state !== 'found' && v.state !== 'lost') return;
      if (v.state === 'lost' && v.lostHidden) return;
      const cx = v.x * CELL + CELL / 2, cy = v.y * CELL + CELL / 2 + 16;
      ctx.fillStyle = v.state === 'lost' ? '#555' : '#ffffff';
      ctx.beginPath(); ctx.ellipse(cx, cy, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx - 18, cy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = '700 9px system-ui, sans-serif'; ctx.fillText('VIC', cx, cy + 3);
    });
    // crews
    const stack = {};
    s.crews.forEach(c => {
      if (c.out && !E.interior(c.x, c.y) && c.down === false && s.over === null && c.out) return;
      const key = c.x + ',' + c.y, n = stack[key] = (stack[key] || 0) + 1;
      const cx = c.x * CELL + 18 + (n - 1) * 16, cy = c.y * CELL + 40 - (n - 1) * 6;
      if (c.id === selected) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 16, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = c.out ? '#666' : ROLE[c.role].color;
      ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(c.id, cx, cy + 4);
      if (c.down && (reduce || frame % 30 < 20)) {
        ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 3; line(cx - 12, cy - 12, cx + 12, cy + 12); line(cx + 12, cy - 12, cx - 12, cy + 12);
      }
      if (c.carrying) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + 12, cy - 12, 5, 0, Math.PI * 2); ctx.fill(); }
      if (c.lowAir && !reduce && frame % 20 < 10) { ctx.strokeStyle = '#ff2020'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, 19, 0, Math.PI * 2); ctx.stroke(); }
    });
  }
  function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function loop() { draw(); if (!reduce) window.requestAnimationFrame(loop); }

  // ------------------------------------------------------------ panels
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

  function renderCrews() {
    const box = $('ff-crews'); box.textContent = '';
    s.crews.forEach(c => {
      const b = el('button', 'ff-crew' + (c.id === selected ? ' is-on' : ''));
      b.type = 'button'; b.dataset.crew = c.id; b.setAttribute('aria-pressed', c.id === selected);
      const dot = el('span', 'ff-dot'); dot.style.background = ROLE[c.role].color; b.appendChild(dot);
      const t = el('span', 'ff-crew-t');
      t.appendChild(el('strong', '', c.name));
      t.appendChild(el('small', '', ROLE[c.role].label));
      b.appendChild(t);
      const st = el('span', 'ff-crew-s');
      const status = c.out ? 'Out (EMS)' : c.down ? 'MAYDAY' : c.ap + ' AP';
      st.appendChild(el('b', c.down ? 'ff-bad' : '', status));
      const air = el('span', 'ff-air'); const fill = el('i');
      fill.style.width = Math.max(0, 100 * c.air / E.RULES.airFull) + '%';
      if (c.lowAir) fill.className = 'low';
      air.appendChild(fill); air.title = 'Air: ' + c.air + ' of ' + E.RULES.airFull; st.appendChild(air);
      b.appendChild(st);
      box.appendChild(b);
    });
    const a2 = s.secondAlarm;
    if (a2 && !a2.arrived) box.appendChild(el('p', 'ff-muted', 'Engine 3 (second alarm) is due at minute ' + a2.at + '. It takes over as RIC, then Engine 2 joins the search.'));
  }

  function renderActions() {
    const box = $('ff-actions'); box.textContent = '';
    const c = s.crews.find(x => x.id === selected);
    const acts = E.legalActions(s, selected);
    if (s.over) { box.appendChild(el('p', 'ff-muted', 'The incident is over. Read the review, or start a new incident.')); return; }
    if (!acts.length) {
      box.appendChild(el('p', 'ff-muted', c.down ? c.name + ' is down. Send the RIC.' : c.out ? c.name + ' is out with EMS.' : c.name + ' has no actions left this turn.'));
      return;
    }
    acts.forEach((a, i) => {
      const b = el('button', 'ff-act ff-act-' + a.type, a.label + (a.cost ? '  ·  ' + a.cost + ' AP' : ''));
      b.type = 'button'; b.dataset.act = i; box.appendChild(b);
    });
    box._acts = acts;
  }

  function renderStatus() {
    const k = E.counts(s);
    $('ff-turn').textContent = s.turn;
    $('ff-fire').textContent = k.fire;
    $('ff-smoke').textContent = k.smoke;
    $('ff-search').textContent = k.search.done + ' / ' + k.search.total;
    $('ff-vic').textContent = k.victims.rescued + ' out · ' + (k.victims.found + k.victims.carried) + ' found inside · ' + k.victims.lost + ' lost';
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
    const last = s.events[s.events.length - 1];
    if (last) $('ff-live').textContent = last.text;
  }

  function update() {
    renderCrews(); renderActions(); renderStatus(); renderLog();
    if (reduce) draw();
    if (s.over && !shownEnd) { shownEnd = true; showReview(); }
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* storage off */ }
  }

  // ------------------------------------------------------------ after-action review
  function showReview() {
    const r = E.afterAction(s);
    const box = $('ff-review-body'); box.textContent = '';
    box.appendChild(el('h3', s.over && s.over.success ? 'ff-good' : 'ff-bad', s.over ? s.over.label : 'Incident running'));
    const ul = el('ul'); r.lines.forEach(t => ul.appendChild(el('li', '', t))); box.appendChild(ul);
    box.appendChild(el('h4', '', 'Lessons'));
    const ol = el('ul', 'ff-lessons');
    r.lessons.forEach(l => { const li = el('li'); li.appendChild(el('strong', '', l.topic + ': ')); li.appendChild(document.createTextNode(l.text)); ol.appendChild(li); });
    box.appendChild(ol);
    box.appendChild(el('p', 'ff-muted', 'This is a training game, not official guidance. Check every lesson with your instructor and your department\'s SOGs.'));
    $('ff-review').hidden = false;
    $('ff-review-close').focus();
  }
  function closeReview() { $('ff-review').hidden = true; }

  // ------------------------------------------------------------ input
  function doAct(a) {
    if (E.act(s, selected, a)) update();
  }
  $('ff-actions').addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const a = $('ff-actions')._acts[+b.dataset.act]; if (a) doAct(a);
  });
  $('ff-crews').addEventListener('click', ev => {
    const b = ev.target.closest('[data-crew]'); if (!b) return;
    selected = b.dataset.crew; update();
  });
  canvas.addEventListener('click', ev => {
    if (!s || s.over) return;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / r.width * E.W), y = Math.floor((ev.clientY - r.top) / r.height * E.H);
    const here = s.crews.filter(c => c.x === x && c.y === y && !c.out);
    if (here.length) {
      const i = here.findIndex(c => c.id === selected);
      selected = here[(i + 1) % here.length].id; update(); return;
    }
    const c = s.crews.find(q => q.id === selected);
    const d = E.DIRS.find(q => c.x + q.dx === x && c.y + q.dy === y);
    if (!d) return;
    const acts = E.legalActions(s, selected);
    const a = acts.find(q => q.type === 'move' && q.dir === d.k) || acts.find(q => q.type === 'door' && q.dir === d.k) ||
      acts.find(q => q.type === 'water' && q.dir === d.k);
    if (a) doAct(a);
  });
  document.addEventListener('keydown', ev => {
    if (!s || ev.target.closest('input, select, textarea')) return;
    if (!$('ff-review').hidden) { if (ev.key === 'Escape') closeReview(); return; }
    const map = { ArrowUp: 'N', ArrowRight: 'E', ArrowDown: 'S', ArrowLeft: 'W', w: 'N', d: 'E', s: 'S', a: 'W' };
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (map[k] && document.activeElement && document.activeElement.closest('.ff-game')) {
      const acts = E.legalActions(s, selected);
      const a = acts.find(q => q.type === 'move' && q.dir === map[k]) || acts.find(q => q.type === 'door' && q.dir === map[k]);
      if (a) { ev.preventDefault(); doAct(a); }
    } else if (/^[1-4]$/.test(k) && s.crews[+k - 1]) { selected = s.crews[+k - 1].id; update(); }
    else if (k === 'e' && !s.over) { E.endTurn(s); update(); }
  });
  $('ff-end').addEventListener('click', () => { E.endTurn(s); update(); });
  $('ff-auto').addEventListener('click', () => { E.autoTurn(s, 'coordinated'); update(); });
  $('ff-allclear').addEventListener('click', () => { if (E.declareAllClear(s)) update(); });
  $('ff-new').addEventListener('click', () => start(opts()));
  $('ff-random').addEventListener('click', () => { $('ff-seed').value = ''; start(opts()); });
  $('ff-review-close').addEventListener('click', closeReview);
  $('ff-review-again').addEventListener('click', () => { const seed = s.seed; closeReview(); start({ seed: seed, origin: $('ff-origin').value || null, occupants: $('ff-occ').value }); });
  $('ff-export').addEventListener('click', () => {
    // A compact brief for an AI incident commander or after-action reviewer.
    const brief = {
      game: 'Fireground beta', seed: s.seed, turn: s.turn, over: s.over, counts: E.counts(s), rules: E.RULES,
      crews: s.crews.map(c => ({ id: c.id, role: c.role, x: c.x, y: c.y, ap: c.ap, air: c.air, lowAir: c.lowAir, down: c.down, out: c.out, carrying: c.carrying, actions: E.legalActions(s, c.id) })),
      knownVictims: s.victims.filter(v => v.state !== 'hidden').map(v => ({ id: v.id, x: v.x, y: v.y, state: v.state })),
      hazard: s.hazard, searched: s.searched, events: s.events.slice(-20),
    };
    const txt = JSON.stringify(brief, null, 1);
    const out = $('ff-export-out'); out.hidden = false; out.value = txt; out.select();
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => { $('ff-live').textContent = 'Game state copied for an AI reviewer.'; }, () => {});
  });

  // ------------------------------------------------------------ start
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { saved = null; }
  if (saved && saved.version === 2 && !saved.over && saved.edges) { s = saved; $('ff-seed').value = s.seed; update(); }
  else start({});
  loop();
}());
