const { paint, framing, pick } = require('./web/render');
const { createState, stepSystem, apply, summarize, alive, routes, cost } = require('./clock');
const { first, clamp, distance } = require('./kernel');
const { filterRecord, tape } = require('./record');
const $ = (id) => document.getElementById(id);
const local = location.protocol === 'file:';
const prefix = 'aev4.';
const saved = (k) => {
  try {
    return JSON.parse(localStorage.getItem(prefix + k));
  } catch {
    return null;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(prefix + k, JSON.stringify(v));
  } catch {}
};
const view = { zoom: 1, pan: [0, 0], focus: null, lens: false };
let branch = saved('branch') || 'main',
  meta,
  state,
  other = null,
  otherMeta = null,
  playing = true,
  latest = false,
  online = false;
let t = 0,
  at = 0,
  frame = 0,
  locus = 0,
  start = 0,
  prior = 0,
  last = 0,
  elapsed = 0,
  wait = 0,
  notice,
  press,
  point,
  held = false,
  busy = false;
let watch = null,
  prediction = saved('prediction'),
  pin = null,
  viewPosition = null;
const snapshots = new Map();
function say(msg, ms = 3600) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(notice);
  notice = setTimeout(() => ($('toast').hidden = true), ms);
}
const fmt = (n) => Math.round(n).toLocaleString('en-US');
function years(y) {
  if (y === 0) return 'Hot origin';
  if (y < 1 / 365) return fmt(y * 525960) + ' min';
  if (y < 1) return fmt(y * 365) + ' days';
  if (y < 1e4) return fmt(y) + ' years';
  if (y < 1e6) return (y / 1e3).toFixed(1) + ' kyr';
  if (y < 1e9) return (y / 1e6).toFixed(2) + ' Myr';
  return (y / 1e9).toFixed(3) + ' Gyr';
}
function date(s) {
  const home = first(s, 'orbit') || first(s, 'village');
  return home
    ? years(home.year) +
        ' · +' +
        fmt(s.year - home.year) +
        ' yr since ' +
        (home.kind === 'orbit' ? 'launch of the nursery' : 'settlement')
    : years(s.year) + (s.year ? ' since the hot origin' : '');
}
function close() {
  $('menu').hidden = true;
  $('float').hidden = true;
}
function menu(x, y, title, desc, rows = []) {
  close();
  const m = $('menu');
  m.replaceChildren();
  const add = (tag, value) => {
    const e = document.createElement(tag);
    e.textContent = value;
    m.append(e);
    return e;
  };
  const b = add('button', '×');
  b.className = 'close';
  b.onclick = close;
  add('h3', title);
  if (desc) add('p', desc);
  for (const [label, run] of rows) {
    const btn = add('button', label);
    btn.onclick = async () => {
      close();
      try {
        await run();
      } catch (e) {
        say(e.message);
      }
    };
  }
  m.hidden = false;
  m.style.left = clamp(x + 14, 12, innerWidth - m.offsetWidth - 12) + 'px';
  m.style.top = clamp(y + 12, 12, innerHeight - m.offsetHeight - 12) + 'px';
}
async function request(path, body) {
  const r = await fetch('/api/' + path, {
    signal: AbortSignal.timeout(15000),
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Waiting for the observatory');
  return data;
}
const localRuns = {};
function checkpoint(s) {
  if (s.tick % 40 !== 0) return;
  if (snapshots.size >= 32 && !snapshots.has(s.tick)) snapshots.delete(snapshots.keys().next().value);
  snapshots.set(s.tick, structuredClone(s));
}
function build(m, tick, cache = false) {
  let s = createState(m.seed);
  if (cache) {
    const index = Array.from(snapshots.keys())
      .filter((x) => x <= tick)
      .sort((a, b) => b - a)[0];
    if (index !== undefined) s = structuredClone(snapshots.get(index));
    else for (const cmd of m.log) if (!cmd.at) apply(s, cmd);
  } else for (const cmd of m.log) if (!cmd.at) apply(s, cmd);
  while (s.tick < tick && !s.ended) {
    advance(s, m);
    if (cache) checkpoint(s);
  }
  return s;
}
function advance(s, m) {
  stepSystem(s);
  for (const c of m.log) if (c.at === s.tick) apply(s, c);
}
function localRun(id) {
  if (!localRuns[id]) {
    let m = saved('run.' + id);
    if (!m) {
      const s = createState(814);
      m = tape(s, [], 'browser', false, null);
    }
    localRuns[id] = { m, s: build(m, m.tick) };
  }
  return localRuns[id];
}
async function get(id) {
  return local ? localRun(id).m : request('tape?branch=' + id);
}
function localCommit(id, s, log, parent) {
  const m = tape(s, log, 'browser', false, parent);
  localRuns[id] = { s, m };
  save('run.' + id, m);
  const ids = saved('ids') || ['main'];
  if (!ids.includes(id)) save('ids', [...ids, id]);
  return m;
}
const short = (id) => (id === 'main' ? 'Origin' : 'Branch ' + id.slice(0, 4));
function release() {
  view.focus = null;
  view.zoom = 1;
  view.pan = [0, 0];
  pin = null;
  viewPosition = null;
  watch = null;
  close();
}
function seek(tick, hold = true, keep = false) {
  if (!meta) return;
  if (hold) {
    playing = false;
    latest = false;
  }
  if (!keep) release();
  const target = clamp(Math.round(tick), 0, meta.tick);
  state = build(meta, target, true);
  other = otherMeta ? build(otherMeta, Math.min(target, otherMeta.tick)) : null;
  if (otherMeta && other.year !== state.year) alignPair();
  at = target;
  locus = framing(state);
  elapsed = 0;
  save('position.' + branch, at);
  hud();
}
function alignPair() {
  if (!otherMeta) return;
  if (!other || other.year > state.year) other = build(otherMeta, 0);
  while (other.tick < otherMeta.tick && !other.ended && other.year < state.year - 0.00000001) {
    const before = other.year;
    const dt = require('./clock').nextDt(other);
    if (before + dt > state.year + 1e-6) break;
    advance(other, otherMeta);
  }
}
async function enter(name, tick, compare) {
  busy = true;
  try {
    const m = await get(name);
    const pair = compare ?? m.parent?.name;
    const m2 = pair && pair !== name ? await get(pair) : null;
    branch = name;
    meta = m;
    otherMeta = m2 ? { ...m2, name: pair } : null;
    online = true;
    latest = false;
    save('branch', name);
    snapshots.clear();
    seek(tick ?? saved('position.' + name) ?? 0, false);
    playing = true;
    if (!start) {
      frame = locus;
      start = 1;
    }
    $('boot').hidden = true;
  } finally {
    busy = false;
  }
}
async function sync() {
  if (busy) return;
  const name = branch;
  try {
    if (!meta) {
      await enter(branch);
      return;
    }
    const m = await get(name);
    const baseline = otherMeta && (await get(otherMeta.name));
    if (name !== branch || busy) return;
    if (baseline) otherMeta = { ...baseline, name: otherMeta.name };
    online = true;
    const changed = m.log.length !== meta.log.length;
    meta = m;
    if (changed) {
      snapshots.clear();
      seek(at, false, true);
    }
    if (otherMeta && other && other.year < state.year) alignPair();
    if (latest && m.tick > at && playing && $('menu').hidden && !$('help').open) {
      while (state.tick < m.tick && !state.ended) {
        advance(state, m);
        checkpoint(state);
      }
      at = state.tick;
      locus = framing(state);
      elapsed = 0;
      save('position.' + branch, at);
      if (otherMeta) alignPair();
    }
    if (prediction && prediction.branch === branch && state.tick > prediction.at) {
      const hit = filterRecord(state).signals.find(
        (a) => a.site === prediction.site && a.sent > prediction.year,
      );
      if (hit) {
        say(
          'A signal arrived from S' +
            hit.site +
            '. Your prediction was ' +
            (prediction.yes ? 'correct.' : 'revised.'),
          5500,
        );
        prediction = null;
        save('prediction', null);
      } else if (state.year > prediction.until) {
        say('No reply within the observation window. The source remains uncertain.', 5500);
        prediction = null;
        save('prediction', null);
      }
    }
    hud();
  } catch (e) {
    online = false;
    if (!meta) {
      $('boot').textContent = 'Reconnecting to the observatory…';
      branch = 'main';
    }
  }
}
function historyMenu() {
  const el = $('runs').getBoundingClientRect();
  const options = [];
  if (otherMeta)
    options.push([
      'View the other history',
      async () => {
        const n = otherMeta.name;
        await enter(n, at, branch);
        playing = false;
      },
    ]);
  if (branch !== 'main') options.push(['Return to origin', () => enter('main')]);
  options.push([
    'Browse saved runs',
    async () => {
      const ids = local ? saved('ids') || ['main'] : await request('runs');
      menu(
        el.x,
        el.y,
        'Saved histories',
        'Every fork keeps its parent intact.',
        ids.map((n) => [short(n) + (n === branch ? ' · current' : ''), () => enter(n)]),
      );
    },
  ]);
  options.push(['New independent universe', () => fork(null, true)]);
  menu(
    el.x,
    el.y,
    short(branch),
    otherMeta
      ? 'Paired with ' + short(otherMeta.name) + ' at the closest earlier observation.'
      : 'Right-click a place to follow an alternative from that moment.',
    options,
  );
}
async function fork(kind, fresh = false) {
  const from = branch,
    tick = state.tick;
  const body = fresh ? { seed: Math.floor(Math.random() * 1e8) } : { fromBranch: branch, tick, kind };
  let id;
  if (local) {
    id = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const s = fresh ? createState(body.seed) : structuredClone(state);
    const log = fresh ? [] : meta.log.filter((c) => c.at <= tick);
    if (kind) {
      const cmd = { kind, at: tick, id };
      apply(s, cmd);
      log.push(cmd);
    }
    localCommit(id, s, log, fresh ? null : { name: branch, tick });
  } else id = (await request(fresh ? 'new' : 'fork', body)).branch;
  await enter(id, fresh ? 0 : tick, fresh ? null : from);
  say(
    fresh
      ? 'A new independent history begins.'
      : 'Both histories continue. Click the second strand to compare.',
  );
}
function witness(e, x, y) {
  if (!e) return;
  const parent = state.events.find((a) => a.id === e.parent);
  const items = [];
  if (parent)
    items.push([
      'Earlier cause · ' + parent.title,
      () => {
        seek(parent.tick);
        witness(parent, x, y);
      },
    ]);
  const child = meta.events.find((a) => a.parent === e.id);
  if (child && !view.lens)
    items.push([
      'Later consequence · ' + child.title,
      () => {
        seek(child.tick);
        witness(child, x, y);
      },
    ]);
  items.push([
    'Follow from here',
    () => {
      seek(e.tick);
      playing = true;
    },
  ]);
  menu(x, y, e.title, dateAt(e) + ' · ' + e.basis + ' · ' + e.detail, items);
}
const dateAt = (e) => years(e.year) + (e.year ? ' after the hot origin' : '');
function inspect(hit, x, y) {
  if (!hit) {
    release();
    return;
  }
  const rows = [];
  if (hit.parent)
    rows.push([
      'Trace its history',
      () =>
        witness(
          state.events.find((e) => e.id === hit.parent),
          x,
          y,
        ),
    ]);
  if (hit.id[0] === 'n' && view.lens)
    rows.push(
      ['Predict a signal', () => predict(+hit.id.slice(1), true)],
      ['Predict silence', () => predict(+hit.id.slice(1), false)],
    );
  if (hit.cell !== undefined || hit.id.startsWith('n') || hit.id === 'device') {
    rows.push([
      'Follow this thread',
      () => {
        pin = hit;
        view.focus = hit.id;
        view.zoom = hit.cell !== undefined ? 2.2 : 1.6;
        view.pan = [-hit.x * view.zoom, -hit.y * view.zoom];
        playing = true;
      },
    ]);
  }
  if (hit.id === 'globe' || hit.id === 'coast')
    rows.push([
      'Look closer',
      () => {
        view.zoom = 2;
        view.pan = [-hit.x * 2, -hit.y * 2];
      },
    ]);
  rows.push(['Compare a change', () => context(x, y, hit)]);
  playing = false;
  latest = false;
  menu(x, y, hit.title, hit.text, rows);
}
function predict(site, yes) {
  prediction = { branch, site, yes, at, year: state.year, until: state.year + 450 };
  save('prediction', prediction);
  playing = true;
  say('Listening for the next 450 years at S' + site);
}
async function dispatch(kind, from, to) {
  if (!latest && at !== meta.tick) {
    say('Join the live edge to send a physical request.');
    return;
  }
  if (local) {
    const cmd = { kind, params: { from, to }, id: crypto.randomUUID().slice(0, 12), at };
    const run = localRun(branch);
    apply(run.s, cmd);
    localCommit(branch, run.s, [...meta.log, cmd], meta.parent);
    say(run.s.receipts[cmd.id].status + ' · ' + run.s.receipts[cmd.id].detail);
  } else {
    const res = await request('intervene', { kind, branch, params: { from, to } });
    say('Request queued · ' + res.id);
    const check = async () => {
      try {
        const rec = await request('receipts/' + res.id);
        if (rec.status === 'queued') setTimeout(check, 1200);
        else say(rec.status + ' · ' + rec.detail);
      } catch {
        say('No acknowledgement. Check the live record.');
      }
    };
    setTimeout(check, 1500);
  }
  playing = true;
  latest = true;
  await sync();
}
function sendMenu(x, y, from) {
  const n = alive(state, from);
  if (!n) return;
  const r = routes(state, from);
  menu(
    x,
    y,
    'Carrier from S' + from,
    fmt(n.energy) +
      ' work available · ' +
      cost +
      ' needed. Each payload spends one unit of ore and living cover.',
    r.map((v) => [
      'S' + v.i + ' · ' + (alive(state, v.i) ? 'resupply' : 'seed') + ' · ' + fmt(v.d / 0.005) + ' yr',
      () => dispatch('relay', from, v.i),
    ]),
  );
}
function context(x, y, hit) {
  if (view.lens) {
    say('Return to model view to compare conditions.');
    return;
  }
  const w = state.world;
  const list = [];
  const item = (label, k) => list.push([label, () => fork(k)]);
  if (state.ended) {
    list.push(
      ['Revisit the beginning', () => seek(0)],
      ['New independent universe', () => fork(null, true)],
    );
  } else if (!w) {
    if (state.host === null) item('Without stellar enrichment', 'dust');
    list.push(['Fork the current moment', () => fork(null)]);
  } else if (state.nodes.length) {
    const n = hit?.id.startsWith('n') ? +hit.id.slice(1) : state.host;
    if (!meta.ended && (latest || at === meta.tick) && !view.lens && alive(state, n)) {
      list.push(['Send a carrier from S' + n, () => sendMenu(x, y, n)]);
      if (n !== state.host)
        list.push(['Send calibration home', () => dispatch('message', n, state.host)]);
    } else if (at < meta.tick) list.push(['Start a live fork here', () => fork(null)]);
    item(state.flags.quiet ? 'Restore beacons' : 'Let the network fall silent', 'silence');
    item(state.flags.hold ? 'Resume autonomous travel' : 'Reserve the launch energy', 'reserve');
  } else if (w.towns.length) {
    if (!state.flags.noTeachers) item('Remove the gauge keepers', 'teachers');
    if (!state.flags.archiveLost) item('Lose the external records', 'archive');
    item(state.flags.isolated ? 'Restore exchange' : 'Cut trade and teaching', 'isolate');
    item('Change the energy mix', 'preserve');
    item('Compare an impact winter', 'impact');
  } else if (first(state, 'life')) {
    item(state.flags.closed ? 'Reopen the inlet' : 'Close the inlet', 'inlet');
    if (w.animals.length)
      item(state.flags.isolated ? 'Resume teaching' : 'Interrupt teaching', 'isolate');
    item(state.flags.scramble ? 'Restore the tidal cue' : 'Scramble the tidal cue', 'scramble');
    item(
      w.animals.length ? 'Compare an impact winter' : 'Remove the founding mat',
      w.animals.length ? 'impact' : 'sterile',
    );
  } else {
    item('Compare a colder orbit', 'cold');
    item('Compare a hotter orbit', 'orbit');
  }
  menu(
    x,
    y,
    hit?.title || 'Follow another history',
    'Comparisons start a fork here. Physical requests use the live network.',
    list,
  );
}

function live() {
  if (!meta) return;
  seek(meta.tick, false);
  playing = true;
  latest = true;
  hud();
}
function hud() {
  if (!state) return;
  const s = state,
    w = s.world,
    last = s.events.at(-1),
    n = summarize(s);
  let title = last.title,
    stat = 'Radiation ' + s.cosmos.Tcmb.toPrecision(3) + ' K';
  if (first(s, 'ignite')) stat = s.bursts + ' stellar deaths · ' + n.rocky + ' rocky worlds';
  if (s.host !== null)
    stat =
      'S' +
      s.host +
      ' · ' +
      s.clouds[s.host].sun.mass.toFixed(2) +
      ' solar masses · ' +
      Math.round((s.clouds[s.host].rocks / 0.15) * 100) +
      '% accreted';
  if (w)
    stat =
      Math.round(w.temp) +
      ' K · ' +
      Math.round(w.water * 100) +
      ' water units · ' +
      Math.round(w.ice * 100) +
      '% ice';
  if (first(s, 'life'))
    stat =
      n.mat +
      ' colonies · ' +
      n.families +
      ' families · ' +
      (w.oxygen * 100).toFixed(1) +
      ' oxygen units';
  if (w?.animals.length)
    stat = n.animals + ' grazers · ' + w.memory + ' remember routes · ' + w.insight + ' lessons';
  if (w?.towns.length)
    stat =
      n.population +
      ' households · ' +
      n.records +
      ' tide records · ' +
      fmt(w.power || 0) +
      ' work stored';
  if (w?.device)
    stat = w.device.n + ' forecasts · ' + w.device.repairs + ' repairs · ' + fmt(w.power) + ' work';
  if (s.nodes.length)
    stat = n.gardens + ' gardens · ' + n.flights + ' in transit · ' + n.returns + ' replies';
  if (first(s, 'renew') && ['return', 'weave', 'restore', 'renew'].includes(last.kind)) {
    title = 'A chain of care outlives its makers';
    stat =
      n.gardens +
      ' gardens · ' +
      s.nodes.filter((a) => a.renewed).length +
      ' repaired by a relayed copy · ' +
      n.returns +
      ' replies';
  }
  if (view.lens) {
    const r = filterRecord(s);
    title = r.opaque
      ? 'No light has escaped'
      : s.nodes.length
        ? 'What light has reached us?'
        : r.fossils.length
          ? 'A coastline remembered'
          : 'Light from an earlier sky';
    stat = r.opaque
      ? 'No sources visible'
      : s.nodes.length
        ? r.signals.length + ' signals received recently · click a star to predict a reply'
        : r.fossils.length + ' mineral traces · ' + s.bursts + ' stellar deaths';
  }
  if (other && !view.lens) {
    const b = summarize(other);
    const key = s.nodes.length
      ? 'gardens'
      : w?.towns.length
        ? 'population'
        : w?.animals.length
          ? 'animals'
          : first(s, 'life')
            ? 'mat'
            : 'rocky';
    stat +=
      ' · ' +
      short(otherMeta.name) +
      ' ' +
      b[key] +
      ' ' +
      ({ mat: 'colonies', rocky: 'rocky worlds', population: 'households', animals: 'grazers' }[key] ||
        key) +
      (Math.abs(other.year - state.year) > 1 ? ' at ' + years(other.year) : '');
  }
  $('date').textContent = date(s);
  if (view.lens && s.cosmos.Tcmb > 3000) stat = 'No signals received';
  $('headline').textContent = title;
  $('readout').textContent = stat;
  $('clock').textContent =
    meta.ended && at === meta.tick
      ? 'History archived'
      : at < meta.tick
        ? 'Recorded history'
        : 'Following the frontier';
  $('branch').textContent = branch === 'main' ? 'Histories' : short(branch);
  $('edge').textContent = !online ? 'Retrying' : meta.ended ? 'Latest' : local ? 'Local' : 'Live';
  $('play').innerHTML =
    '<svg viewBox="0 0 24 24"><path d="' +
    (playing ? 'M6 5h3v14H6zM15 5h3v14h-3z' : 'M7 4l12 8-12 8z') +
    '"/></svg>';
  $('play').setAttribute('aria-label', playing ? 'Pause observation' : 'Resume observation');
  $('eye').setAttribute('aria-pressed', String(view.lens));
  rail();
}
const railCanvas = $('track');
function mapTick(k) {
  // Give early history enough room even after a long unattended run.
  return Math.log1p(k / 140) / Math.log1p(Math.max(1, meta.tick) / 140);
}
function fromX(f) {
  return 140 * Math.expm1(clamp(f) * Math.log1p(Math.max(1, meta.tick) / 140));
}
function rail() {
  const cw = railCanvas.clientWidth,
    h = 66;
  railCanvas.width = cw * 2;
  railCanvas.height = h * 2;
  const ctx = railCanvas.getContext('2d');
  ctx.scale(2, 2);
  const pos = (x) => 8 + (cw - 16) * mapTick(x);
  const stroke = (x, y, u, v, c, thick = 1) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  };
  for (let i = 0; i < 90; i++) {
    const x = 8 + (i * (cw - 16)) / 89;
    stroke(x, 29, x, 35, '#ebeff74a');
  }
  stroke(8, 32, cw - 8, 32, '#b7cbd889');
  stroke(8, 32, pos(at), 32, '#ffcd78', 2);
  function marks(m, y, c) {
    if (!m) return;
    let prev = -10;
    for (const e of m.events) {
      if (e.tick > meta.tick || view.lens) continue;
      const x = pos(e.tick);
      if (x - prev < 6) continue;
      prev = x;
      const big = [
        'life',
        'village',
        'orbit',
        'ignite',
        'air',
        'planet',
        'sense',
        'machine',
        'mutual',
        'care',
        'renew',
      ].includes(e.kind);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = e.tick <= at ? c : '#85929e';
      ctx.fillRect(big ? -3 : -1.6, big ? -3 : -1.6, big ? 6 : 3.2, big ? 6 : 3.2);
      ctx.restore();
    }
  }
  if (otherMeta) {
    stroke(8, 47, pos(Math.min(otherMeta.tick, meta.tick)), 47, '#83d8d3');
    marks(otherMeta, 47, '#81dfc6');
  }
  marks(meta, 32, '#ffda9d');
  const x = pos(at);
  ctx.fillStyle = '#fff6d4';
  ctx.shadowBlur = 12;
  ctx.shadowColor = '#ffc478';
  ctx.beginPath();
  ctx.arc(x, 32, 5, 0, Math.PI * 2);
  ctx.fill();
}
function trackPoint(e) {
  const rect = railCanvas.getBoundingClientRect();
  const fraction = (e.clientX - rect.left - 8) / (rect.width - 16);
  const alt = otherMeta && e.clientY - rect.top > 41;
  const m = alt ? otherMeta : meta;
  const tick = clamp(Math.round(fromX(fraction)), 0, m.tick);
  const nearest = m.events
    .filter((a) => !view.lens || a.tick <= at)
    .reduce((a, b) => (Math.abs(b.tick - tick) < Math.abs(a.tick - tick) ? b : a), m.events[0]);
  if (view.lens) return { alt, tick, event: null };
  const selected = Math.abs(mapTick(nearest.tick) - fraction) * (rect.width - 16) < 7 ? nearest : null;
  return { alt, tick: selected ? nearest.tick : tick, event: selected };
}
function tip(x, y, msg) {
  const f = $('float');
  f.hidden = !msg;
  if (msg) {
    f.textContent = msg;
    f.style.left = clamp(x + 10, 8, innerWidth - f.offsetWidth - 10) + 'px';
    f.style.top = clamp(y - 42, 6, innerHeight - 60) + 'px';
  }
}
railCanvas.onpointermove = (e) => {
  if (!meta) return;
  const p = trackPoint(e);
  tip(e.clientX, e.clientY, p.event?.title || 'Observation ' + p.tick);
};
railCanvas.onpointerleave = () => tip();
railCanvas.onclick = async (e) => {
  if (!meta) return;
  const p = trackPoint(e);
  if (p.alt) await enter(otherMeta.name, p.tick, branch);
  seek(p.tick);
};
function pickAt(e) {
  return pick(e.clientX, e.clientY);
}
const stage = $('stage');
stage.onpointermove = (e) => {
  if (point && Math.hypot(e.clientX - point.x, e.clientY - point.y) > 8) clearTimeout(press);
  if (!$('menu').hidden) return;
  const hit = pickAt(e);
  tip(e.clientX, e.clientY, hit?.title);
  stage.style.cursor = hit ? 'pointer' : 'crosshair';
};
stage.onpointerleave = () => {
  clearTimeout(press);
  tip();
};
stage.onpointerdown = (e) => {
  if (!state) return;
  point = { x: e.clientX, y: e.clientY };
  held = false;
  if (e.pointerType === 'touch')
    press = setTimeout(() => {
      held = true;
      context(point.x, point.y, pickAt(e));
    }, 490);
};
stage.onpointercancel = () => clearTimeout(press);
stage.oncontextmenu = (e) => {
  e.preventDefault();
  if (state) context(e.clientX, e.clientY, pickAt(e));
};
stage.onpointerup = (e) => {
  clearTimeout(press);
  if (held || e.button !== 0 || !state) return;
  if (!$('menu').hidden) {
    close();
    return;
  }
  inspect(pickAt(e), e.clientX, e.clientY);
};
$('play').onclick = () => {
  if (!meta) return;
  if (at === meta.tick && meta.ended) seek(0);
  playing = !playing;
  if (!playing) latest = false;
  close();
  hud();
};
$('runs').onclick = () => {
  if (meta) historyMenu();
};
$('edge').onclick = live;
$('inspect').onclick = () => {
  if (!state) return;
  if (view.lens) {
    say('Only received light and preserved traces are marked.');
    return;
  }
  playing = false;
  hud();
  witness(
    !view.lens && $('headline').textContent === 'A chain of care outlives its makers'
      ? state.events.findLast((e) => e.kind === 'renew')
      : state.events.at(-1),
    innerWidth * 0.04,
    innerHeight * 0.45,
  );
};
$('eye').onclick = () => {
  view.lens = !view.lens;
  release();
  hud();
  say(
    view.lens
      ? 'Received evidence · silent sources are unresolved'
      : 'Model view · all simulated sources',
  );
};
$('guide').onclick = () => {
  close();
  $('help').showModal();
};
$('csv').onclick = () => {
  if (!meta) return;
  const data = [
    'tick,year,event,subject,parent',
    ...meta.events.map((e) => [e.tick, e.year, e.kind, e.subject, e.parent].join(',')),
  ].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }));
  a.download = 'aeviternity-' + branch + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
$('in').onclick = () => (view.zoom = Math.min(5, view.zoom * 1.35));
$('out').onclick = () => (view.zoom = Math.max(0.5, view.zoom / 1.35));
$('center').onclick = release;
window.addEventListener('resize', () => {
  if (meta) hud();
});
document.onkeydown = (e) => {
  if ($('help').open) return;
  if (e.key === 'Escape') release();
  if (e.code === 'Space') {
    e.preventDefault();
    $('play').click();
  }
  if (!meta) return;
  if (e.shiftKey && !view.lens && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    const moment =
      e.key === 'ArrowLeft'
        ? meta.events.findLast((a) => a.tick < at)
        : meta.events.find((a) => a.tick > at);
    if (moment) seek(moment.tick);
    else say('No further event has been recorded in this direction.');
    return;
  }
  if (e.key === 'ArrowLeft') seek(at - 1);
  if (e.key === 'ArrowRight') seek(at + 1);
};
function loop(ms) {
  const dt = last ? Math.min(0.18, (ms - last) / 1000) : 0;
  last = ms;
  if (state) {
    const step = state.nodes.length
      ? 0.28
      : state.world?.animals.length
        ? 0.84
        : state.world?.mat.length
          ? 0.54
          : 0.46;
    if (playing && $('menu').hidden && !$('help').open) {
      t += dt;
      elapsed = Math.min(elapsed + dt, step * 1.25);
      if (elapsed >= step && at < meta.tick) {
        prior = locus;
        advance(state, meta);
        at = state.tick;
        if (otherMeta) alignPair();
        checkpoint(state);
        locus = framing(state);
        elapsed = 0;
        save('position.' + branch, at);
        hud();
      }
      if (meta.ended && at === meta.tick) {
        playing = false;
        hud();
      }
    }
    const target = viewPosition ?? locus;
    frame += clamp(target - frame, -2.5, 2.5) * (1 - Math.exp(-dt * 4.4));
    if (Math.abs(frame - target) < 0.00025) frame = target;
    const found = paint(state, frame, t, view, clamp(elapsed / step));
    if (pin) {
      if (found) {
        view.pan[0] += (-found.x * view.zoom - view.pan[0]) * 0.2;
        view.pan[1] += (-found.y * view.zoom - view.pan[1]) * 0.2;
      } else {
        const id = Number(pin.id.slice(1)),
          prefix = pin.id[0];
        const child = (
          prefix === 'm' ? state.world?.mat : prefix === 'a' ? state.world?.animals : []
        )?.find((a) => a.parent === id);
        if (child) {
          view.focus = prefix + child.id;
          pin = { id: view.focus };
          say('Following descendant ' + child.id);
        } else {
          release();
          say('The trace ends here. Its earlier history remains on the strand.');
        }
      }
    }
  }
  requestAnimationFrame(loop);
}
if (local)
  setInterval(() => {
    for (const [id, run] of Object.entries(localRuns)) {
      if (!run.s.ended) {
        stepSystem(run.s);
        localCommit(id, run.s, run.m.log, run.m.parent);
      }
    }
  }, 1200);
async function poll() {
  await sync();
  setTimeout(poll, 1150);
}
poll();
requestAnimationFrame(loop);
