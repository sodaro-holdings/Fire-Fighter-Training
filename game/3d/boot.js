/*
 * Fireground 3D panel for the live game (beta, unlisted).
 *
 * Hidden unless you open /ps/fire/play/?3d=1 once on a device (remembered there; ?3d=0 turns it off).
 * Two views: Outside (size-up) and Inside (walk through). Both read the game's own save after every
 * move and draw it. They never write to the game: the engine, its seeds and the benchmark are untouched.
 */
const FLAG = 'fireground-3d', SAVE = 'fireground-save-v4', V = '20261230g', PEOPLE = 'fireground-3d-people';

function peopleChoice() { try { return localStorage.getItem(PEOPLE); } catch (e) { return null; } }
function savePeople(v) { try { localStorage.setItem(PEOPLE, v); } catch (e) { /* storage off */ } }

function wanted() {
  const q = new URLSearchParams(location.search);
  try {
    if (q.get('3d') === '1') localStorage.setItem(FLAG, '1');
    if (q.get('3d') === '0') localStorage.removeItem(FLAG);
    return localStorage.getItem(FLAG) === '1';
  } catch (e) { return q.get('3d') === '1'; }
}

function readSave() {
  try { return localStorage.getItem(SAVE); } catch (e) { return null; }
}

function el(tag, attrs, text) {
  const n = document.createElement(tag);
  if (attrs) for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
  if (text) n.textContent = text;
  return n;
}

function setup() {
  document.head.appendChild(el('link', { rel: 'stylesheet', href: new URL('panel.css?v=' + V, import.meta.url).href }));
  const anchor = document.querySelector('.ff-panel[aria-label="Fireground map"]') || document.querySelector('main') || document.body;
  const box = el('section', { class: 'fg3d', 'aria-label': '3D view (beta)' });
  const head = el('div', { class: 'fg3d-head' });
  const toggle = el('button', { type: 'button', class: 'fg3d-toggle', 'aria-expanded': 'false', 'aria-controls': 'fg3d-body' }, 'Show 3D view (beta)');
  const off = el('a', { href: '?3d=0', class: 'fg3d-off' }, 'Hide this option');
  head.append(toggle, off);
  const body = el('div', { id: 'fg3d-body', class: 'fg3d-body', hidden: '' });
  box.append(head, body);
  anchor.insertAdjacentElement('afterend', box);

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
  const vopts = { still, quality: small ? 0.6 : 1, smokeMax: small ? 1600 : 2600, fireMax: small ? 600 : 900 };
  let mods = null, outside = null, inside = null, walkUI = null, mode = 'out';
  let last = null, timer = null, status = null, cuesBox = null, outWrap = null, inWrap = null, tOut = null, tIn = null;

  async function open() {
    if (mods) { start(); return; }
    body.textContent = 'Loading the 3D view...';
    try {
      const [a, b] = await Promise.all([import('./sizeup3d.js?v=' + V), import('./walk3d.js?v=' + V)]);
      mods = { a, b };
    } catch (e) { body.textContent = 'The 3D view could not load on this device. The map above still works.'; return; }
    if (!mods.a.webglOK()) { body.textContent = 'This device has no WebGL2, so the 3D view is off. The map above still works.'; mods = null; return; }
    body.textContent = '';
    // Content notice, once per device: people in a house fire, firefighters in trouble.
    if (!peopleChoice()) {
      const n = el('div', { class: 'fg3d-notice', role: 'region', 'aria-label': 'Before you look' });
      n.append(el('h4', null, 'Before you look'),
        el('p', null, 'This view shows people at a house fire: occupants found inside, rescued occupants in the yard, and firefighters in trouble (a downed crew is tagged MAYDAY). No injuries, burns or blood are shown, and occupants who did not make it out are never shown.'),
        el('p', null, 'You can show simple figures, or plain markers instead. You can change this any time.'));
      const row = el('div', { class: 'fg3d-bar' });
      const yes = el('button', { type: 'button', class: 'fg3d-toggle' }, 'Show figures');
      const no = el('button', { type: 'button', class: 'fg3d-toggle' }, 'Markers only');
      row.append(yes, no); n.appendChild(row);
      body.appendChild(n);
      yes.focus();
      await new Promise(res => {
        yes.addEventListener('click', () => { savePeople('detailed'); res(); });
        no.addEventListener('click', () => { savePeople('markers'); res(); });
      });
      body.textContent = '';
    }
    vopts.people = peopleChoice() === 'markers' ? 'markers' : 'detailed';
    const tabs = el('div', { class: 'fg3d-tabs', role: 'tablist', 'aria-label': '3D view' });
    tOut = el('button', { type: 'button', role: 'tab', id: 'fg3d-tab-out', 'aria-controls': 'fg3d-out', 'aria-selected': 'true' }, 'Outside: size-up');
    tIn = el('button', { type: 'button', role: 'tab', id: 'fg3d-tab-in', 'aria-controls': 'fg3d-in', 'aria-selected': 'false' }, 'Inside: walk through');
    tabs.append(tOut, tIn);
    const pplL = el('label', { class: 'fg3d-ppl' }, 'People ');
    const ppl = el('select');
    ppl.append(el('option', { value: 'detailed' }, 'Figures (no injuries shown)'), el('option', { value: 'markers' }, 'Markers only'));
    ppl.value = vopts.people;
    pplL.appendChild(ppl);
    tabs.appendChild(pplL);
    ppl.addEventListener('change', () => {
      savePeople(ppl.value); vopts.people = ppl.value;
      if (outside) outside.setPeople(ppl.value);
      if (inside) inside.setPeople(ppl.value);
    });
    outWrap = el('div', { id: 'fg3d-out', role: 'tabpanel', 'aria-labelledby': 'fg3d-tab-out' });
    inWrap = el('div', { id: 'fg3d-in', role: 'tabpanel', 'aria-labelledby': 'fg3d-tab-in', hidden: '' });

    const stage = el('div', { class: 'fg3d-stage' });
    const canvas = el('canvas', { tabindex: '0', 'aria-label': '3D view of the building from outside. Drag to walk around it, pinch or scroll to zoom. The list below says the same thing in words.' });
    const sides = el('div', { class: 'fg3d-sides', role: 'group', 'aria-label': 'Look at side' });
    [['A', 'Side A: the street side'], ['B', 'Side B'], ['C', 'Side C: the rear'], ['D', 'Side D']].forEach(([s, t]) => {
      const b = el('button', { type: 'button', title: t }, s);
      b.addEventListener('click', () => outside && outside.setSide(s));
      sides.appendChild(b);
    });
    stage.append(canvas, sides);
    const bar = el('div', { class: 'fg3d-bar' });
    const insideL = el('label', { class: 'fg3d-chk' });
    const roofOff = el('input', { type: 'checkbox' });
    insideL.append(roofOff, document.createTextNode(' Roof off (see crews inside)'));
    bar.appendChild(insideL);
    cuesBox = el('div', { class: 'fg3d-cues' });
    outWrap.append(stage, bar, cuesBox);

    status = el('p', { class: 'fg3d-status', 'aria-live': 'polite' });
    const note = el('p', { class: 'fg3d-note' }, 'Beta. The pictures are drawn from the game\'s own numbers (smoke or fire in each area, rollover, burn time). They are game art, not a fire model: smoke colour and height are hints, and the thermal camera shows relative surface heat only. Hidden occupants are never shown. The trucks and the family pet in the yard are scenery: the game does not model them yet.');
    body.append(tabs, status, outWrap, inWrap, note);

    outside = new mods.a.SizeUp(canvas, window.FireEngine, vopts);
    roofOff.addEventListener('change', () => outside.setView({ cutaway: roofOff.checked }));
    tOut.addEventListener('click', () => setMode('out'));
    tIn.addEventListener('click', () => setMode('in'));
    last = null;
    start();
  }

  function makeInside() {
    const stage = el('div', { class: 'fg3d-stage' });
    const canvas = el('canvas', { tabindex: '0', 'aria-label': 'First-person view inside the building. Use the keys or the on-screen thumb controls to walk. The text below describes where you are, the smoke and the ways out.' });
    stage.appendChild(canvas);
    inWrap.appendChild(stage);
    inside = new mods.b.WalkView(canvas, window.FireEngine, vopts);
    walkUI = mods.b.walkControls(inside);
    inWrap.appendChild(walkUI.el);
  }

  function setMode(m) {
    mode = m;
    tOut.setAttribute('aria-selected', String(m === 'out'));
    tIn.setAttribute('aria-selected', String(m === 'in'));
    outWrap.hidden = m !== 'out';
    inWrap.hidden = m !== 'in';
    if (m === 'in' && !inside) makeInside();
    stopViews();
    last = null;
    start();
  }

  function current() { return mode === 'in' ? inside : outside; }

  function draw(json) {
    let s;
    try { s = JSON.parse(json); } catch (e) { return; }
    const E = window.FireEngine;
    if (!E || !s || !E.canResume(s)) { status.textContent = 'Start an incident to see it in 3D.'; return; }
    const c = E.counts(s);
    status.textContent = E.layoutOf(s).name + ' · minute ' + s.turn + ' · ' + c.fire + ' areas on fire, ' + c.smoke + ' with smoke' +
      (s.over ? ' · ' + E.OUTCOMES[s.over.outcome].label : '');
    if (mode === 'in') { walkUI.update(s); inside.show(s); return; }
    const cues = outside.show(s);
    cuesBox.textContent = '';
    for (const sd of ['A', 'B', 'C', 'D', 'roof']) {
      const list = cues[sd];
      if (sd === 'roof' && !list.length) continue;
      const h = el('h4', null, sd === 'roof' ? 'Roof' : 'Side ' + sd);
      const ul = el('ul');
      (list.length ? list : ['Nothing showing.']).forEach(t => ul.appendChild(el('li', null, t)));
      cuesBox.append(h, ul);
    }
  }

  function poll() {
    const json = readSave();
    if (json && json !== last) { last = json; draw(json); }
    else if (!json && last !== '') { last = ''; status.textContent = 'Start an incident to see it in 3D.'; }
  }
  function stopViews() { if (outside) outside.stop(); if (inside) inside.stop(); }
  function start() { const v = current(); if (!v) return; v.resize(); v.start(); poll(); if (!timer) timer = setInterval(poll, 400); }
  function stop() { stopViews(); if (timer) { clearInterval(timer); timer = null; } }

  toggle.addEventListener('click', () => {
    const show = body.hidden;
    body.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    toggle.textContent = show ? 'Hide 3D view' : 'Show 3D view (beta)';
    if (show) open(); else stop();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (!body.hidden && mods) start(); });
}

if (wanted()) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
}
