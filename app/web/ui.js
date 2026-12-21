// Interaction controller for Aeviternity 5 ("One gesture, three meanings").
const { ancestry, disk } = require('../galaxy');
const { formatAge, clamp, firstEvent } = require('../core');
const {
  createState,
  stepSystem,
  runTicks,
  apply,
  primaryWorld,
  generateChoices,
  nextDt,
  tape,
} = require('../sim');
const { init, autoScale, paint, pick } = require('./render');
const audio = require('./audio');

const $ = (id) => document.getElementById(id);
const local = location.protocol === 'file:';
const PREFIX = 'aev5.1.';
const params = new URLSearchParams(location.search);

const saved = (k) => {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + k));
  } catch {
    return null;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(PREFIX + k, JSON.stringify(v));
  } catch {}
};

// State
let branch = saved('branch') || 'main';
if (branch === 'preview') branch = 'main';
let meta = null;
let state = null;
let otherMeta = null;
let otherState = null;
let observerRef = null; // null | { kind:'region', id } | { kind:'animal', worldId, id } | { kind:'machine', worldId, id } | { kind:'finite' }
let cameraMode = null; // null (auto) | { mode, sysId?, worldId? }
let preview = null;
let playing = true;
let liveFollow = false;
let online = true;
let at = 0;
let t = 0;
let lastMs = 0;
let accum = 0;
let lastEventId = 0;
let captionTimer = null;
let noticeTimer = null;
let pressTimer = null;
let pressOrigin = null;
let heldTouch = false;
let busy = false;
const snapshots = new Map();
const localRuns = {};

function notice(msg, ms = 3200) {
  const el = $('notice');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (el.hidden = true), ms);
}

function showCaption(title, detail, persist = false) {
  const cap = $('caption');
  $('headline').textContent = title || '';
  $('readout').textContent = detail || '';
  cap.classList.toggle('silent', !title);
  clearTimeout(captionTimer);
  if (title && !persist) {
    captionTimer = setTimeout(() => cap.classList.add('silent'), 6200);
  }
}

function hideMenu() {
  $('menu').hidden = true;
  preview = null;
  $('paths').replaceChildren();
}

function openMenu(x, y, title, desc, items = []) {
  hideMenu();
  const m = $('menu');
  m.replaceChildren();
  const add = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    m.append(el);
    return el;
  };
  const close = add('button', '×', 'close-x');
  close.onclick = hideMenu;
  add('h3', title);
  if (desc) add('p', desc);
  for (const [label, sub, fn] of items) {
    const btn = add('button', '', 'menu-item');
    const left = document.createElement('span');
    left.textContent = label;
    btn.append(left);
    if (sub) {
      const right = document.createElement('small');
      right.textContent = sub;
      btn.append(right);
    }
    btn.onclick = async () => {
      hideMenu();
      try {
        await fn();
      } catch (e) {
        notice(e.message);
      }
    };
  }
  m.hidden = false;
  m.style.left = clamp(x + 12, 10, innerWidth - m.offsetWidth - 10) + 'px';
  m.style.top = clamp(y + 12, 10, innerHeight - m.offsetHeight - 10) + 'px';
}

async function api(path, body) {
  const r = await fetch('/api/' + path, {
    signal: AbortSignal.timeout(15000),
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Observatory unavailable');
  return data;
}

function checkpoint(s) {
  if (s.tick % 40 !== 0) return;
  if (snapshots.size >= 24 && !snapshots.has(s.tick)) {
    snapshots.delete(snapshots.keys().next().value);
  }
  snapshots.set(s.tick, structuredClone(s));
}

function replayTo(m, targetTick, useCache = false) {
  let s = createState(m.seed, m.options || {});
  if (useCache) {
    const cached = Array.from(snapshots.keys())
      .filter((k) => k <= targetTick)
      .sort((a, b) => b - a)[0];
    if (cached !== undefined) s = structuredClone(snapshots.get(cached));
  }
  const cmds = (m.log || []).filter((c) => c.at >= s.tick && c.at <= targetTick);
  for (const c of cmds) {
    while (s.tick < c.at && !s.ended) {
      stepSystem(s);
      if (useCache) checkpoint(s);
    }
    apply(s, c);
  }
  while (s.tick < targetTick && !s.ended) {
    stepSystem(s);
    if (useCache) checkpoint(s);
  }
  return s;
}

function getLocalRun(id, seed = 816, options = {}) {
  if (!localRuns[id]) {
    let m = saved('run.' + id);
    if (!m || m.schema !== 'aevum/5') {
      const s = createState(seed, options);

      runTicks(s, 110);
      localRuns[id] = { s };
      m = tape(s, [], 'browser', false, null);
      save('run.' + id, m);
      const ids = saved('ids') || [];
      if (!ids.includes(id)) save('ids', [...ids, id]);
    }
    localRuns[id] = { m, s: localRuns[id]?.s || replayTo(m, m.tick) };
  }
  return localRuns[id];
}

function commitLocal(id, s, log, parent = null) {
  const m = tape(s, log, 'browser', false, parent);
  localRuns[id] = { m, s };
  save('run.' + id, m);
  const ids = saved('ids') || ['main'];
  if (!ids.includes(id)) save('ids', [...ids, id]);
  return m;
}

async function fetchMeta(id) {
  if (local) return getLocalRun(id).m;
  return api('tape?branch=' + id);
}

async function startFreshRun(seed, options = {}) {
  const id = local
    ? crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    : (await api('new', { seed, options })).branch;
  if (local) {
    const s = createState(seed, options);
    runTicks(s, 110);
    commitLocal(id, s, [], null);
  }
  await enterBranch(id, 0, null);
  cameraMode = null;
  observerRef = null;
  notice('New universe · seed ' + seed);
}

async function forkWithAction(action, label = '') {
  if (!state || !meta) return;
  const from = branch;
  const tick = state.tick;
  let newId;
  if (local) {
    newId = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const s = replayTo(meta, tick);
    const log = (meta.log || []).filter((c) => c.at <= tick);
    if (action?.kind) {
      const cmd = { at: tick, kind: action.kind, params: action.params || {}, id: newId };
      apply(s, cmd);
      log.push(cmd);
    }
    // Continue sibling forward in standalone mode for immediate comparison
    runTicks(s, 22);
    commitLocal(newId, s, log, { name: from, tick });
  } else {
    const res = await api('fork', {
      fromBranch: from,
      tick,
      kind: action?.kind,
      params: action?.params || {},
    });
    newId = res.branch;
  }
  await enterBranch(newId, tick, from);
  notice(label ? 'Forked · ' + label : 'History split. Click lower strand to compare.');
}

async function enterBranch(name, tick = null, pairName = undefined) {
  busy = true;
  try {
    const m = await fetchMeta(name);
    const pair = pairName !== undefined ? pairName : m.parent?.name || null;
    const m2 = pair && pair !== name ? await fetchMeta(pair).catch(() => null) : null;
    branch = name;
    meta = m;
    otherMeta = m2 ? { ...m2, name: pair } : null;
    online = true;
    snapshots.clear();
    state = null;
    otherState = null;
    lastEventId = 0;
    observerRef = null;
    cameraMode = null;
    hideMenu();
    save('branch', name);
    const target = tick !== null ? tick : (saved('pos.' + name) ?? 0);
    seek(target, false);
    playing = true;
  } finally {
    busy = false;
  }
}

function seek(tick, hold = true) {
  if (!meta) return;
  if (hold) {
    playing = false;
    liveFollow = false;
  }
  const target = clamp(Math.round(tick), 0, meta.tick);
  hideMenu();
  if (hold) {
    observerRef = null;
    cameraMode = null;
  }
  if (state && target === state.tick + 1) {
    stepSystem(state);
    for (const c of meta.log) if (c.at === target) apply(state, c);
    checkpoint(state);
  } else state = replayTo(meta, target, true);
  if (
    observerRef?.kind === 'animal' &&
    !state.worlds[observerRef.worldId]?.animals.some((a) => a.id === observerRef.id)
  )
    observerRef = null;
  if (otherMeta) {
    if (!otherState || otherState.year > state.year || target < at) otherState = replayTo(otherMeta, 0);
    while (!otherState.ended && otherState.tick < otherMeta.tick) {
      const within = Object.values(otherState.worlds).some(
        (w) => w.localSec < 72 && w.animals.some((a) => a.focal),
      );
      if (
        within
          ? otherState.year === state.year && otherState.tick >= target
          : otherState.year + nextDt(otherState) > state.year
      )
        break;
      stepSystem(otherState);
      for (const c of otherMeta.log) if (c.at === otherState.tick) apply(otherState, c);
    }
  }
  at = target;
  accum = 0;
  if (at === meta.tick && meta.ended) playing = false;
  if (hold) lastEventId = 0;
  save('pos.' + branch, at);
  updateHud();
}

function scaleLabel() {
  if (!state) return '';
  if (observerRef?.kind === 'region')
    return 'Observed from ' + (state.regions[observerRef.id]?.name || 'region');
  if (observerRef?.kind === 'animal') {
    const w = state.worlds?.[observerRef.worldId];
    const a = w?.animals?.find((x) => x.id === observerRef.id);
    const age = a?.forecast?.evidenceAgeSec;
    return age != null ? 'Last detected ' + age + ' s ago' : 'Animal perspective';
  }
  if (observerRef?.kind === 'machine') return 'Machine sensors';
  if (observerRef?.kind === 'finite') return 'Received light only';
  return null;
}

function updateHud() {
  if (!state || !meta) return;
  $('age').textContent = state.year === 0 ? 't = 0' : formatAge(state.year);
  const badge = $('obs-badge');
  const lbl = scaleLabel();
  if (lbl) {
    badge.textContent = lbl;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
  $('play').innerHTML = playing
    ? '<svg viewBox="0 0 12 12"><rect x="2" y="1" width="3" height="10"/><rect x="7" y="1" width="3" height="10"/></svg>'
    : '<svg viewBox="0 0 12 12"><polygon points="2,1 11,6 2,11"/></svg>';
  $('play').setAttribute('aria-label', playing ? 'Hold observation' : 'Resume observation');
  const edge = $('edge');
  edge.textContent = !online ? 'Reconnecting' : meta.ended ? 'End' : liveFollow ? 'Live' : 'Follow';
  edge.classList.toggle('live', liveFollow || !online);

  describe();
  drawStrand();
}

let inspected = null;
function describe() {
  const w = state.worlds[cameraMode?.worldId] || primaryWorld(state);
  const mode = cameraMode?.mode || autoScale(state).mode;
  const f = w?.animals.find((a) => a.focal);
  const home = state.regions[7];
  const paired = otherState?.worlds[w?.sysId];
  const label = $('comparison');
  label.hidden = !otherMeta;
  if (otherMeta) {
    const describeWorld = (world) =>
      world?.crossing && !world.towns.length
        ? 'travel cost ' + world.crossing.cost
        : world?.animals.find((a) => a.focal)?.forecast?.chosen ||
          (!world
            ? 'no surface'
            : world.stations[0]?.launched
              ? world.minds[1].loadout
              : world.towns.length
                ? world.population + ' residents'
                : world.mat.length + ' cells');
    const describeSignal = (s) =>
      !s.transmissions.some((p) => p.kind === 'survey')
        ? 'charging'
        : s.transmissions.some((p) => p.isReply && p.delivered)
          ? 'reply received'
          : s.transmissions.find((p) => p.kind === 'survey')?.distGly + ' Gly';
    const compareSignal = mode === 'cosmic' && state.transmissions.some((p) => p.kind === 'survey');
    if (mode === 'galaxy')
      label.textContent =
        (state.regions[7].population?.active || 0) +
        ' inhabited / ' +
        (otherState.regions[7].population?.active || 0) +
        ' inhabited  ⇄';
    else if (state.parcel && !w)
      label.textContent =
        'Gas to ' +
        (state.parcel.target ?? state.parcel.destination ?? '…') +
        ' / ' +
        (otherState.parcel?.target ?? otherState.parcel?.destination ?? '…') +
        '  ⇄';
    else
      label.textContent =
        (compareSignal ? describeSignal(state) : describeWorld(w)) +
        '   /   ' +
        (compareSignal ? describeSignal(otherState) : describeWorld(paired)) +
        '   ⇄';
  }
  const ev = state.events.findLast(
    (e) =>
      !e.silent &&
      (e.worldId == null || e.worldId === w?.sysId) &&
      (e.scale === mode ||
        (e.scale === 'interstellar' && mode === 'cluster') ||
        e.kind === 'change' ||
        (mode === 'orbital' && e.kind === 'orbit')),
  );
  inspected = ev;
  if ((mode === 'cluster' || mode === 'cosmic') && state.parcel && !state.parcel.resolved && !observerRef)
    return showCaption('Two clouds pull on the same gas', 'Right-click to compare the trajectories.', true);
  if (mode === 'globe') {
    const sys = state.systems.find((q) => q.id === (cameraMode?.sysId ?? w?.sysId));
    const pl = sys?.planets[cameraMode?.planetId ?? 1];
    if (pl)
      return showCaption(
        pl.name + ' · ' + Math.round(pl.temp) + ' K',
        sys.retired
          ? 'Stellar fuel exhausted.'
          : pl.surfaceType +
              ' · ' +
              (pl.worldId == null ? 'No surface sample' : 'Click the ring to descend.'),
        true,
      );
  }
  if (mode === 'galaxy') {
    const r = state.regions[cameraMode?.regionId ?? 7];
    const id = cameraMode?.site;
    const path = ancestry(r, id);
    if (id != null) {
      const p = path[0],
        star = disk(state.seed, r.id)[id];
      const end = id === 0 && r.homeEnd ? r.homeEnd : star.end;
      const title =
        (end <= state.year ? 'Remnant ' : p?.arrival <= state.year ? 'Settlement ' : 'Star group ') + id;
      return showCaption(
        title,
        p
          ? p.parent == null
            ? 'First launch site. Click again to visit the original cluster.'
            : 'Generation ' +
              p.generation +
              ' · left ' +
              p.parent +
              ' at ' +
              formatAge(p.launched) +
              ' · arrived ' +
              formatAge(p.arrival) +
              '. Click again to follow the parent.'
          : 'Stellar mass ' + star.m.toFixed(2) + ' M☉ · main sequence ends at ' + formatAge(end),
        true,
      );
    }
    const pop = r.population;
    return showCaption(
      r.name,
      pop
        ? pop.active +
            ' inhabited · ' +
            pop.inFlight +
            ' in flight · ' +
            pop.lost +
            ' lost. Click an amber star to trace its origin.'
        : 'No settlements detected.',
      true,
    );
  }
  if (observerRef?.kind === 'region') {
    const r = state.regions[observerRef.id];
    const messages = Object.values(r.observations)
      .filter((o) => o.sourceId !== r.id)
      .sort((a, b) => b.emittedYear - a.emittedYear);
    const o = messages[0];
    return showCaption(
      r.forecast?.chosen === 'A' ? 'Building collectors' : 'Listening',
      o
        ? messages.length +
            ' sources · Last signal from ' +
            o.sourceName +
            ' shows it ' +
            formatAge(state.year - o.emittedYear) +
            ' ago.'
        : 'No light from another transmitter has arrived.',
      true,
    );
  }
  if (mode === 'surface' && f && (!observerRef || observerRef.id === f.id)) {
    const fc = f.forecast;
    $('age').textContent += '  + ' + w.localSec + ' s';
    if (!fc) return showCaption('A clearing', 'Click the pale grazer to see what it remembers.', true);
    const evidence =
      fc.evidenceAgeSec == null ? 'No threat in memory.' : 'Last sighting ' + fc.evidenceAgeSec + ' s ago.';
    if (f.journey)
      return showCaption(
        f.journey.cost === 3 ? 'Under cover' : 'Across the clearing',
        'Travel cost ' + f.journey.cost + ' · Food left ' + f.food.toFixed(1),
        true,
      );
    return showCaption(
      observerRef ? evidence : 'The grazer hesitates',
      observerRef
        ? 'Expected cost · open ' + fc.expectedDirect.toFixed(1) + ' / cover 3.0'
        : w.localSec < 18
          ? 'Click the grazer to look through its eyes.'
          : 'Right-click the rock to change what the grazer can see.',
      true,
    );
  }
  if (mode === 'surface' && w?.machines.length) {
    const d = w.machines[0],
      reading = d.memory.at(-1);
    if (observerRef)
      return showCaption(
        d.forecast?.chosen === 'service' ? 'Repair' : 'Take a reading',
        reading
          ? 'Sensor ' +
              reading.sensor +
              ' · residual ' +
              reading.error.toFixed(3) +
              ' · estimated reliability ' +
              Math.round(reading.trust * 100) +
              '%'
          : 'Wear estimate ' + (100 * d.wear).toFixed(1) + '% per observation',
        true,
      );
  }
  if (mode === 'surface' && w?.travelers[0]?.period === 1)
    return showCaption(
      'One visitor, two workshops',
      'East has a pump design. West makes valves. East runs out of metal first. Right-click to choose a route.',
      true,
    );
  if (mode === 'orbital' && !w?.stations[0]?.launched)
    return showCaption(
      'Room for twelve units',
      'The copy can take its full archive or the tools to make spare parts. Right-click the station.',
      true,
    );
  if (mode === 'cosmic' && home.charge >= 0.65 && home.charge < 0.9 && home.forecast?.kind === 'cosmic_reply')
    return showCaption(
      'One transmission',
      'Right-click to aim the array. The farther signal may arrive too late for a reply.',
      true,
    );
  if (mode === 'cosmic' && home.activity && (!ev || state.tick - ev.tick > 8 || state.ended)) {
    const active = state.regions.filter((r) => r.population?.active);
    const count = active.reduce((tot, r) => tot + r.population.active, 0);
    const lost = active.reduce((tot, r) => tot + r.population.lost, 0);
    return showCaption(
      count.toLocaleString() + ' inhabited star groups',
      lost +
        ' sites have gone dark. Click a region to see the signals it has received. Click it again to visit.',
      true,
    );
  }
  if (mode === 'surface' && w && !w.animals.length && !w.towns.length && w.mat.length) {
    const roots = new Set(w.mat.map((c) => c.root));
    return showCaption(
      w.planetName + ' · ' + w.mat.length + ' cells',
      roots.size +
        ' founding lines survive. ' +
        (w.sink > 0
          ? 'Minerals absorb oxygen.'
          : w.oxygen > 0.16
            ? 'Oxygen is accumulating in the air.'
            : 'Oxygen production competes with volcanic gases.'),
      true,
    );
  }
  if (ev && lastEventId !== ev.id) {
    lastEventId = ev.id;
    showCaption(ev.title, ev.detail);
    if (['false_alarm', 'self_model', 'copy', 'plurality'].includes(ev.kind))
      audio.chimeAgent(0, 0.75, 0.022);
  } else if (!ev) showCaption('', '');
}
// Hairline bottom ivory time strand (with hollow gaps for unobserved intervals & sibling fork split!).
const strand = $('strand');
function mapTick(k) {
  const max = Math.max(1, meta?.tick || 1);
  return Math.log1p(k / 36) / Math.log1p(max / 36);
}
function tickFromFrac(f) {
  const max = Math.max(1, meta?.tick || 1);
  return Math.round(36 * Math.expm1(clamp(f) * Math.log1p(max / 36)));
}
function drawStrand() {
  if (!meta) return;
  const cw = strand.clientWidth || 300;
  const ch = 30;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  strand.width = Math.round(cw * dpr);
  strand.height = Math.round(ch * dpr);
  const c = strand.getContext('2d');
  c.scale(dpr, dpr);
  const pad = 6;
  const y0 = otherMeta ? 12 : 16;
  const px = (k) => pad + (cw - pad * 2) * mapTick(k);

  // Baseline hairline
  c.strokeStyle = '#f3eedd42';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(pad, y0);
  c.lineTo(cw - pad, y0);
  c.stroke();

  // Elapsed chalk portion
  c.strokeStyle = '#f3eeddcc';
  c.beginPath();
  c.moveTo(pad, y0);
  c.lineTo(px(at), y0);
  c.stroke();

  // Event nicks & crisp tiny diamonds
  let lastX = -10;
  for (const ev of meta.events || []) {
    if (ev.tick > meta.tick) continue;
    const x = px(ev.tick);
    if (x - lastX < 5) continue;
    lastX = x;
    const major = [
      'clear',
      'ignite',
      'planet',
      'life',
      'sense',
      'false_alarm',
      'village',
      'machine',
      'orbit',
      'copy',
      'plurality',
      'transmission',
      'reply',
      'hub_lost',
    ].includes(ev.kind);
    if (major) {
      c.save();
      c.translate(x, y0);
      c.rotate(Math.PI / 4);
      c.fillStyle = ev.tick <= at ? '#f3eedd' : '#f3eedd66';
      c.fillRect(-2, -2, 4, 4);
      c.restore();
    } else {
      c.strokeStyle = ev.tick <= at ? '#f3eedd99' : '#f3eedd40';
      c.beginPath();
      c.moveTo(x, y0 - 2.5);
      c.lineTo(x, y0 + 2.5);
      c.stroke();
    }
  }

  if (otherMeta) {
    const splitX = px(meta.parent?.tick || 0);
    const y1 = 22;
    c.strokeStyle = '#7bb9cd99';
    c.beginPath();
    c.moveTo(splitX, y0);
    c.lineTo(splitX + 8, y1);
    c.lineTo(px(Math.min(otherMeta.tick, meta.tick)), y1);
    c.stroke();
  }

  const curX = px(at);
  c.fillStyle = '#f3eedd';
  c.beginPath();
  c.arc(curX, y0, 3.2, 0, Math.PI * 2);
  c.fill();
}

function strandHit(e) {
  const rect = strand.getBoundingClientRect();
  const frac = (e.clientX - rect.left - 6) / Math.max(1, rect.width - 12);
  const alt = Boolean(otherMeta && e.clientY - rect.top > 18);
  const targetMeta = alt ? otherMeta : meta;
  const tick = clamp(tickFromFrac(frac), 0, targetMeta.tick);
  const nearest = (targetMeta.events || []).reduce(
    (best, ev) => (!best || Math.abs(ev.tick - tick) < Math.abs(best.tick - tick) ? ev : best),
    null,
  );
  const snapped = nearest && Math.abs(mapTick(nearest.tick) - frac) * rect.width < 8 ? nearest : null;
  return { alt, tick: snapped ? snapped.tick : tick, event: snapped };
}

// "ONE GESTURE, THREE MEANINGS": Click / Right-click / Empty space

function handleLeftClick(x, y) {
  if (preview || !$('menu').hidden) {
    hideMenu();
    return;
  }
  const hit = pick(x, y);
  if (!hit) {
    if (observerRef) {
      observerRef = null;
      updateHud();
      return;
    }
    const curMode = cameraMode?.mode || autoScale(state).mode;
    const withdraw = {
      orbital: 'globe',
      surface: 'globe',
      globe: 'system',
      system: 'cluster',
      cluster: 'cosmic',
      galaxy: 'cosmic',
    }[curMode];
    if (withdraw) {
      cameraMode = {
        mode: withdraw,
        sysId: cameraMode?.sysId ?? cameraMode?.worldId ?? primaryWorld(state)?.sysId,
        worldId: cameraMode?.worldId ?? primaryWorld(state)?.sysId,
      };
      updateHud();
    }
    return;
  }
  const curMode = cameraMode?.mode || autoScale(state).mode;
  if (hit.kind === 'site') {
    const r = state.regions[hit.regionId];
    const site = r.settlers?.find((p) => p.i === hit.site);
    const again = cameraMode?.site === hit.site;
    if (again && hit.site === 0 && hit.regionId === 7) {
      const source = r.sourceWorld;
      const birth = state.events.find((e) => e.kind === 'copy' && e.worldId === source);
      if (birth && state.year >= r.homeEnd) seek(birth.tick);
      cameraMode = { mode: 'cluster' };
    } else
      cameraMode = {
        mode: 'galaxy',
        site: again && site?.parent != null ? site.parent : hit.site,
        regionId: hit.regionId,
      };
    playing = false;
  } else if (hit.kind === 'region') {
    if (observerRef?.kind === 'region' && observerRef.id !== hit.regionId) {
      notice(hit.detail);
      return;
    }
    if (observerRef?.kind === 'region' && observerRef.id === hit.regionId) {
      observerRef = null;
      cameraMode = { mode: 'galaxy', regionId: hit.regionId };
    } else if (state.regions[hit.regionId]?.activity > 0.05) {
      observerRef = { kind: 'region', id: hit.regionId };
      showCaption(
        'Observed from ' + state.regions[hit.regionId].name,
        'Light-cone reconstruction · unknown regions hidden',
        false,
      );
    } else if (state.year > 1e9 && hit.regionId !== 7) {
      cameraMode = { mode: 'galaxy', regionId: hit.regionId };
    } else if (hit.regionId === 7 && (state.clouds.some((c) => c.sun || c.star) || state.bursts > 0)) {
      cameraMode = { mode: 'cluster' };
    } else {
      notice(hit.title + ' · ' + hit.detail);
    }
  } else if (hit.kind === 'cloud' || hit.kind === 'system') {
    if (hit.sysId !== null && hit.sysId !== undefined) {
      cameraMode = { mode: 'system', sysId: hit.sysId };
    } else {
      notice(hit.title + ' · ' + hit.detail);
    }
  } else if (hit.kind === 'planet' || hit.kind === 'world') {
    if (curMode === 'system') {
      cameraMode = { mode: 'globe', worldId: hit.worldId, sysId: hit.sysId, planetId: hit.planetId };
    } else if (hit.worldId != null) {
      cameraMode = { mode: 'surface', worldId: hit.worldId };
    } else {
      notice(hit.title + ' · ' + hit.detail);
    }
  } else if (hit.kind === 'animal') {
    observerRef = { kind: 'animal', worldId: hit.worldId, id: hit.animalId };
    audio.chimePreview();
  } else if (hit.kind === 'machine') {
    observerRef = { kind: 'machine', worldId: hit.worldId, id: hit.machineId };
    showCaption('Sensor readings', hit.detail, true);
  } else if (hit.kind === 'station' || hit.kind === 'mind') {
    if (curMode !== 'orbital') cameraMode = { mode: 'orbital', worldId: hit.worldId };
    else notice(hit.title + ' · ' + hit.detail);
  } else if (hit.kind === 'memory') {
    notice(hit.title + ' · ' + hit.detail);
  } else if (hit.kind === 'parcel' || hit.kind === 'scattered') {
    handleRightClick(x, y);
  } else {
    notice(hit.title + ' · ' + hit.detail);
  }
  updateHud();
}

async function handleRightClick(x, y) {
  if (!state) return;
  playing = false;
  liveFollow = false;
  if (preview) {
    hideMenu();
    lastEventId = 0;
    updateHud();
    return;
  }
  const hit = pick(x, y);
  hideMenu();
  const position = at,
    name = branch;
  const target = hit ? { kind: hit.kind, sysId: hit.sysId, worldId: hit.worldId } : null;
  try {
    const choice = local
      ? generateChoices(state, target)
      : (await api('preview', { branch, tick: position, target })).choice;
    if (position !== at || name !== branch || playing) return;
    if (!choice?.paths.length) {
      notice('That path is settled. Step back on the timeline.');
      updateHud();
      return;
    }
    preview = choice;
    audio.chimePreview();
    updateHud();
    const el = $('paths');
    const dx = x < innerWidth * 0.5 ? 1 : -1;
    const end = clamp(x + dx * Math.min(innerWidth * 0.24, 185), 102, innerWidth - 102);
    const group = clamp(y, 130, innerHeight - 140);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', innerWidth);
    svg.setAttribute('height', innerHeight);
    el.append(svg);
    for (const [i, p] of choice.paths.entries()) {
      const yy = group + (i ? 62 : -62);
      const line = document.createElementNS(svg.namespaceURI, 'path');
      line.setAttribute('d', 'M' + x + ' ' + y + ' Q ' + x + ' ' + yy + ' ' + end + ' ' + yy);
      line.setAttribute('stroke', '#fff5de');
      line.setAttribute('stroke-width', 2);
      line.setAttribute('fill', 'none');
      if (i) line.setAttribute('stroke-dasharray', '5 4');
      svg.append(line);
      const btn = document.createElement('button');
      btn.textContent = (i ? '◇  ' : '◆  ') + p.label;
      btn.style.left = end + 'px';
      btn.style.top = yy + 'px';
      btn.onclick = async () => {
        if (at !== position || branch !== name) return hideMenu();
        hideMenu();
        try {
          if (p.action) await forkWithAction(p.action, p.label);
          else playing = true;
        } catch (e) {
          notice(e.message);
        }
        updateHud();
      };
      el.append(btn);
    }
    showCaption(
      choice.title || choice.label,
      choice.paramLabel || 'Choose either path. Click elsewhere to cancel.',
      true,
    );
  } catch (e) {
    notice(e.message);
  }
}

// Wire DOM events
function wire() {
  init($('stage'));
  const stageEl = $('stage');
  stageEl.addEventListener('pointerdown', (e) => {
    audio.unlock();
    pressOrigin = { x: e.clientX, y: e.clientY };
    heldTouch = false;
    if (e.pointerType === 'touch') {
      pressTimer = setTimeout(() => {
        heldTouch = true;
        handleRightClick(e.clientX, e.clientY);
      }, 450);
    }
  });
  stageEl.addEventListener('pointermove', (e) => {
    if (pressOrigin && Math.hypot(e.clientX - pressOrigin.x, e.clientY - pressOrigin.y) > 8) {
      clearTimeout(pressTimer);
    }
    if (!$('menu').hidden) {
      $('float').hidden = true;
      return;
    }
    const h = pick(e.clientX, e.clientY);
    const fl = $('float');
    if (h) {
      fl.textContent = h.title;
      fl.style.left = clamp(e.clientX + 12, 8, innerWidth - 180) + 'px';
      fl.style.top = clamp(e.clientY - 26, 8, innerHeight - 40) + 'px';
      fl.hidden = false;
      stageEl.style.cursor = 'pointer';
    } else {
      fl.hidden = true;
      stageEl.style.cursor = 'crosshair';
    }
  });
  stageEl.addEventListener('pointerup', (e) => {
    clearTimeout(pressTimer);
    if (heldTouch || e.button !== 0 || !state) return;
    handleLeftClick(e.clientX, e.clientY);
  });
  stageEl.addEventListener('pointerleave', () => {
    clearTimeout(pressTimer);
    $('float').hidden = true;
  });
  stageEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    handleRightClick(e.clientX, e.clientY);
  });

  // Strand interaction
  strand.addEventListener('pointermove', (e) => {
    if (!meta) return;
    const h = strandHit(e);
    const fl = $('float');
    fl.textContent = h.event?.title || (h.alt ? 'Sibling · ' : '') + 'Obs ' + h.tick;
    fl.style.left = clamp(e.clientX + 10, 8, innerWidth - 180) + 'px';
    fl.style.top = clamp(e.clientY - 28, 8, innerHeight - 42) + 'px';
    fl.hidden = false;
  });
  strand.addEventListener('pointerleave', () => ($('float').hidden = true));
  strand.addEventListener('click', async (e) => {
    if (!meta) return;
    const h = strandHit(e);
    if (h.alt && otherMeta) {
      await enterBranch(otherMeta.name, h.tick, branch);
      playing = false;
      updateHud();
    } else {
      seek(h.tick, true);
    }
  });

  $('comparison').onclick = async () => {
    if (otherMeta && otherState) {
      await enterBranch(otherMeta.name, otherState.tick, branch);
      playing = false;
      updateHud();
    }
  };
  $('brand').onclick = () => {
    observerRef = null;
    cameraMode = cameraMode ? null : { mode: 'cosmic' };
    updateHud();
  };
  $('obs-badge').onclick = () => {
    observerRef = null;
    updateHud();
  };
  $('play').onclick = () => {
    if (!meta) return;
    hideMenu();
    if (at >= meta.tick && meta.ended) seek(0, true);
    playing = !playing;
    if (!playing) liveFollow = false;
    updateHud();
  };
  $('edge').onclick = () => {
    if (!meta) return;
    liveFollow = true;
    seek(meta.tick, false);
    playing = true;
    updateHud();
  };
  $('caption-btn').onclick = () => {
    if (!state) return;
    const ev = inspected;
    if (!ev) return;
    playing = false;
    const prev = state.events.find((e) => e.id === ev.parent);
    const items = [];
    if (prev) items.push([prev.title, 'Earlier cause', () => seek(prev.tick)]);
    const next = meta.events.find((e) => e.parent === ev.id);
    if (next) items.push([next.title, 'Consequence', () => seek(next.tick)]);
    items.push(['Return to this observation', formatAge(ev.year), () => seek(ev.tick)]);
    openMenu(24, innerHeight - 280, ev.title, ev.basis + ' · ' + ev.detail, items);
    updateHud();
  };
  $('audio-btn').onclick = () => {
    const on = audio.setEnabled(!audio.isEnabled());
    $('audio-btn').setAttribute('aria-pressed', String(on));
    $('audio-wave').setAttribute('opacity', on ? '1' : '0.25');
  };
  $('help-btn').onclick = () => $('guide').showModal();
  $('guide-close').onclick = () => $('guide').close();
  $('act-ref').onclick = async () => {
    $('guide').close();
    await startFreshRun(816, {});
  };
  $('act-sterile').onclick = async () => {
    $('guide').close();
    await startFreshRun(816, { origin: false });
  };
  $('act-nometal').onclick = async () => {
    $('guide').close();
    await startFreshRun(816, { zYield: 0 });
  };
  $('act-central').onclick = async () => {
    $('guide').close();
    await startFreshRun(816, { centralized: true });
  };
  $('act-new').onclick = async () => {
    $('guide').close();
    await startFreshRun(Math.floor(Math.random() * 1e6), {});
  };
  $('act-csv').onclick = () => {
    if (!meta) return;
    const csv = [
      'tick,year,event,subject,parent,scale,basis',
      ...meta.events.map((e) =>
        [e.tick, e.year, e.kind, e.subject, e.parent ?? '', e.scale, e.basis].join(','),
      ),
    ].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'aeviternity-' + branch + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('act-runs').onclick = async () => {
    $('guide').close();
    const ids = local ? saved('ids') || ['main'] : await api('runs');
    openMenu(
      innerWidth * 0.5 - 140,
      90,
      'Saved histories',
      'Select any branch to inspect or compare.',
      ids.map((id) => [
        id === 'main' ? 'Origin' : 'Branch ' + id.slice(0, 5),
        id === branch ? 'current' : '',
        () => enterBranch(id),
      ]),
    );
  };

  $('curtain').addEventListener('click', () => {
    audio.unlock();
    $('curtain').classList.add('fade');
  });

  document.addEventListener('keydown', (e) => {
    if ($('guide').open) return;
    if (e.key === 'Escape') {
      hideMenu();
      observerRef = null;
      updateHud();
    } else if (e.code === 'Space') {
      e.preventDefault();
      $('play').click();
    } else if (e.key === 'm' || e.key === 'M') {
      $('audio-btn').click();
    } else if (e.shiftKey && e.key === 'ArrowRight' && meta) {
      const next = meta.events.find((ev) => ev.tick > at);
      if (next) seek(next.tick, true);
    } else if (e.shiftKey && e.key === 'ArrowLeft' && meta) {
      const prev = meta.events.findLast((ev) => ev.tick < at);
      if (prev) seek(prev.tick, true);
    } else if (e.key === 'ArrowRight') {
      seek(at + 1, true);
    } else if (e.key === 'ArrowLeft') {
      seek(at - 1, true);
    }
  });

  window.addEventListener('resize', drawStrand);
}

async function sync() {
  if (busy) return;
  try {
    if (!meta) {
      const seedParam = params.has('seed') ? Number(params.get('seed')) : 816;
      const opts = {};
      if (params.get('central') === '1') opts.centralized = true;
      if (params.get('sterile') === '1') opts.origin = false;
      if (params.get('nometal') === '1') opts.zYield = 0;

      if (
        local &&
        (params.has('tick') ||
          params.has('central') ||
          params.has('sterile') ||
          params.has('nometal') ||
          params.has('seed'))
      ) {
        const s = createState(seedParam, opts);
        runTicks(s, 450);
        meta = tape(s, [], 'browser', false, null);
        branch = 'preview';
        localRuns[branch] = { m: meta, s };
        seek(params.has('tick') ? Number(params.get('tick')) : 0, params.has('tick'));
      } else {
        try {
          await enterBranch(branch, params.has('tick') ? Number(params.get('tick')) : 0);
        } catch (e) {
          if (branch === 'main') throw e;
          await enterBranch('main', 0);
        }
      }

      if (params.has('scale')) cameraMode = { mode: params.get('scale') };
      if (params.get('obs') === 'region') {
        observerRef = { kind: 'region', id: Number(params.get('region') || 7) };
      } else if (params.get('obs') === 'animal') {
        const w = primaryWorld(state);
        const f = w?.animals?.find((a) => a.focal) || w?.animals?.[0];
        if (w && f) observerRef = { kind: 'animal', worldId: w.sysId, id: f.id };
      }
      if (params.has('tick') || params.has('scale') || params.has('obs')) {
        $('curtain').classList.add('fade');
        playing = false;
      } else {
        // Auto-open curtain after a dark instant denoting the modeled boundary
        setTimeout(() => $('curtain').classList.add('fade'), 650);
      }
      updateHud();
      return;
    }

    if (local) {
      for (const id of [branch, otherMeta?.name].filter(Boolean)) {
        const run = getLocalRun(id);
        if (!run.s.ended) {
          runTicks(run.s, 12);
          commitLocal(id, run.s, run.m.log, run.m.parent);
        }
      }
    }
    if (otherMeta && !otherMeta.ended)
      otherMeta = { ...(await fetchMeta(otherMeta.name)), name: otherMeta.name };
    {
      const current = branch;
      const m = await fetchMeta(current);
      if (branch !== current) return;
      online = true;
      meta = m;
      if (liveFollow && m.tick > at && playing && $('menu').hidden && !$('guide').open) {
        seek(m.tick, false);
      }
      updateHud();
    }
  } catch {
    online = false;
    updateHud();
  }
}

function loop(ms) {
  const dt = lastMs ? Math.min(0.1, (ms - lastMs) / 1000) : 0;
  lastMs = ms;
  t += dt;
  if (state && meta) {
    const mode = cameraMode?.mode || autoScale(state).mode;
    const w = primaryWorld(state);
    const stepDur =
      mode === 'surface'
        ? w?.travelers[0]?.period === 1
          ? 5
          : w?.animals.some((a) => a.focal)
            ? 1.45
            : 0.88
        : mode === 'orbital'
          ? 1
          : mode === 'galaxy'
            ? state.dt === 0
              ? 0.09
              : 0.45
            : mode === 'cluster' && state.nodes.length
              ? 0.26
              : mode === 'cosmic' && state.regions[7].activity
                ? state.regions[7].forecast?.kind === 'cosmic_reply'
                  ? 1.05
                  : 0.24
                : 0.53;
    if (playing && $('menu').hidden && !$('guide').open && at < meta.tick) {
      accum += dt;
      if (accum >= stepDur) {
        accum = 0;
        seek(at + 1, false);
      }
    }
    paint(state, t, cameraMode, observerRef, preview, otherState);
  }
  requestAnimationFrame(loop);
}

wire();
sync();
setInterval(sync, local ? 450 : 1100);
requestAnimationFrame(loop);
