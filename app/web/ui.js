// Zero-chrome narrative controller for Aeviternity 3.0 (Nested Real-Scale Dioramas).
// One causal physical ledger flows across 8 distinct eras on the bottom timeline.
// Every interaction is a simple left-click or right-click right on the scene.
const $ = (id) => document.getElementById(id);
const offlineMode = location.protocol === 'file:';

const ui = {
  lens: 'true',       // true | aevum
  branch: 'main',     // main | fork
  eraOverride: null,
  lastEraIdx: 0,
  hoveredWell: null,
  sendFrom: null,
  pointer: null,
  overrideLine: null,
  overrideUntil: 0,
  scrubbing: false,
};

const cam = { zoom: 1, panX: 0, panY: 0 };
let livePayload = null;
let offlineState = null;
let offlineHist = [];
let offlineSnaps = new Map();
let offlineFork = null;
let offlineForkHist = [];
let offlinePaused = false;
let hitList = [];

function storyOf(s) {
  return s?.story || {
    eraIdx: 0,
    ageLabel: '380 kyr',
    phaseLabel: 'Recombination',
    eventLine: 'Electrons bind to protons. A 3,000 K fog snaps clear into dark space.',
    scars: [],
  };
}

function say(line, holdMs = 4600) {
  ui.overrideLine = line;
  ui.overrideUntil = Date.now() + holdMs;
  $('story-line').textContent = line;
}

function flashTransition() {
  const v = $('fade-veil');
  v.classList.add('on');
  setTimeout(() => v.classList.remove('on'), 220);
}

function buildEraStrip() {
  const list = $('era-list');
  list.innerHTML = ERA_META.map((e, i) => `<button class="era" data-era="${i}" title="${e.label}"><i></i><span>${e.label}</span></button>`).join('');
  list.querySelectorAll('.era').forEach((btn) => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      closeMenus();
      jumpToEra(Number(btn.dataset.era));
    };
  });
}

async function apiPost(path, body) {
  if (offlineMode) return handleOfflinePost(path, body);
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return res.json();
}

function saveSnap(s) {
  if (!offlineSnaps.has(s.tick) && offlineSnaps.size < 220) {
    offlineSnaps.set(s.tick, JSON.parse(JSON.stringify(s)));
  }
}

function handleOfflinePost(path, body) {
  const target = () => (ui.branch === 'fork' && offlineFork ? offlineFork : offlineState);
  const histOf = () => (ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist);
  if (path === '/api/intervene') {
    if (body.kind === 'pause') offlinePaused = Boolean(body.params?.paused);
    else if (body.kind === 'fastforward') {
      const t = target();
      const h = histOf();
      for (let i = 0; i < (body.params?.ticks || 10); i++) {
        h.push(stepSystem(t));
        if (ui.branch === 'main') saveSnap(t);
      }
    } else {
      const t = target();
      if (!t.story) t.story = createStory(t.seed);
      const handled = applyStoryCommand(t, body);
      if (!handled) applyCommand(t, body);
      stepStory(t);
      refreshSummary(t);
    }
    syncOffline();
    return { status: 'applied' };
  }
  if (path === '/api/fork') {
    let base = target();
    if (Number.isInteger(body.tick)) {
      if (offlineSnaps.has(body.tick)) base = offlineSnaps.get(body.tick);
      else {
        const replay = createState(base.seed, base.params, 'fork');
        replay.story = createStory(base.seed);
        if (body.tick > 0) runTicks(replay, Math.min(200, body.tick));
        base = replay;
      }
    }
    offlineFork = JSON.parse(JSON.stringify(base));
    offlineFork.branch = 'fork';
    if (body.kind) {
      const handled = applyStoryCommand(offlineFork, { kind: body.kind, params: body.params });
      if (!handled) applyCommand(offlineFork, { kind: body.kind, params: body.params });
      stepStory(offlineFork);
      refreshSummary(offlineFork);
    }
    offlineForkHist = [summarize(offlineFork)];
    ui.branch = 'fork';
    syncOffline();
    return { receipt: { id: 'local-fork', fromTick: offlineFork.tick } };
  }
  if (path === '/api/reset') {
    offlineState = createState(body.seed || 814, {}, 'main');
    offlineState.story = createStory(body.seed || 814);
    offlineHist = [summarize(offlineState)];
    offlineSnaps = new Map();
    saveSnap(offlineState);
    offlineFork = null;
    offlineForkHist = [];
    ui.branch = 'main';
    ui.sendFrom = null;
    syncOffline();
    return { status: 'reset' };
  }
  return {};
}

function syncOffline() {
  const s = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
  livePayload = {
    replica: 'local',
    branch: ui.branch,
    owner: 'local',
    updated: Date.now(),
    paused: offlinePaused,
    speed: 1,
    frame: summarize(s),
    state: s,
    record: filterRecord(s),
    history: ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist,
    otherHistory: ui.branch === 'fork' && offlineFork ? offlineHist : offlineForkHist,
  };
  updateHud();
}

async function pollState() {
  if (offlineMode) return;
  try {
    const res = await fetch('/api/state?branch=' + ui.branch, { signal: AbortSignal.timeout(4000) });
    if (res.status === 404 && ui.branch === 'fork') {
      ui.branch = 'main';
      setTimeout(pollState, 120);
      return;
    }
    if (!res.ok) throw Error();
    livePayload = await res.json();
    $('conn-dot').className = 'dot';
    $('conn-dot').title = 'Connected';
    updateHud();
  } catch {
    $('conn-dot').className = 'dot down';
    $('conn-dot').title = 'Reconnecting…';
  }
  setTimeout(pollState, 650);
}

function updateHud() {
  const s = livePayload?.state;
  if (!s) return;
  const st = storyOf(s);
  const ei = st.eraIdx;

  if (ei !== ui.lastEraIdx) {
    ui.overrideUntil = 0;
    ui.overrideLine = null;
    flashTransition();
    ui.lastEraIdx = ei;
  }

  $('title-name').textContent = 'Aeviternity';
  $('title-meta').textContent = `${st.ageLabel} · ${st.phaseLabel}`;

  const hasFork = ui.branch === 'fork' || Boolean(livePayload.otherHistory && livePayload.otherHistory.length > 0);
  $('btn-branch').hidden = !hasFork;
  $('btn-branch').textContent = ui.branch === 'fork' ? 'Fork' : 'Main';
  $('btn-branch').classList.toggle('active', ui.branch === 'fork');
  $('btn-lens').classList.toggle('active', ui.lens === 'aevum');
  $('btn-lens').hidden = ei < 7;
  $('btn-play').textContent = livePayload.paused ? '▶' : 'Ⅱ';
  $('btn-play').setAttribute('aria-label', livePayload.paused ? 'Play' : 'Pause');

  const trackW = Math.max(0, ($('era-track').clientWidth || 0) - 36);
  const pct = Math.max(0, Math.min(100, (ei / (ERA_META.length - 1)) * 100));
  $('rail-fill').style.width = `${(trackW * pct) / 100}px`;
  if (hasFork && livePayload.otherHistory?.length) {
    const oMax = Math.min(92, livePayload.otherHistory[livePayload.otherHistory.length - 1].tick || 0);
    $('rail-fork').style.width = `${(trackW * (oMax / 92))}px`;
  } else {
    $('rail-fork').style.width = '0px';
  }

  document.querySelectorAll('.era').forEach((el, i) => {
    el.classList.toggle('reached', i <= ei);
    el.classList.toggle('current', i === ei);
  });

  if (Date.now() >= ui.overrideUntil) {
    $('story-line').textContent = ui.sendFrom !== null
      ? `Click any neighboring star to send a ship from W${ui.sendFrom}. Right-click to cancel.`
      : st.eventLine;
  }
  stage.classList.toggle('targeting', ui.sendFrom !== null);
}

async function jumpToEra(index) {
  const s = livePayload?.state;
  const meta = ERA_META[index];
  if (!s || !meta || ui.scrubbing) return;
  if (index === 0) {
    await restartGenesis();
    return;
  }
  const curIdx = storyOf(s).eraIdx;
  if (index === curIdx) {
    say(storyOf(s).eventLine, 3800);
    return;
  }
  if (index < curIdx) {
    ui.overrideUntil = 0;
    ui.overrideLine = null;
    flashTransition();
    const r = await apiPost('/api/fork', { fromBranch: ui.branch, tick: meta.tick + 1, rewind: true });
    if (r.receipt) {
      ui.branch = 'fork';
      say(`Rewound to ${meta.label} on a fresh branch.`, 3600);
      pollState();
    }
    return;
  }
  ui.overrideUntil = 0;
  ui.overrideLine = null;
  ui.scrubbing = true;
  flashTransition();
  const targetTick = index === 5 ? meta.tick + 9 : index === 6 ? meta.tick + 9 : meta.tick + 5;
  const need = Math.max(1, targetTick - s.tick);
  await apiPost('/api/intervene', { branch: ui.branch, kind: 'fastforward', params: { ticks: need } });
  // Poll promptly on live cluster until worker drains the burst.
  if (!offlineMode) {
    for (let k = 0; k < 20; k++) {
      await new Promise((r) => setTimeout(r, 180));
      const res = await fetch('/api/state?branch=' + ui.branch);
      if (res.ok) {
        livePayload = await res.json();
        updateHud();
        if (storyOf(livePayload.state).eraIdx >= index) break;
      }
    }
  }
  ui.scrubbing = false;
  updateHud();
}

async function restartGenesis() {
  ui.scrubbing = false;
  ui.sendFrom = null;
  ui.lens = 'true';
  closeMenus();
  flashTransition();
  await apiPost('/api/reset', { seed: 814 });
  ui.branch = 'main';
  say('Electrons bind to protons. A 3,000 K fog snaps clear into dark space.', 4500);
}

// ---------- Popover Menus & Floating Notes ----------
function closeMenus() {
  $('ctx-menu').hidden = true;
  $('whisper').hidden = true;
  $('hover-tip').hidden = true;
  ui.hoveredWell = null;
}

function showCtxMenu(x, y, heading, items) {
  $('whisper').hidden = true;
  $('hover-tip').hidden = true;
  const el = $('ctx-menu');
  el.innerHTML = `<div class="ctx-head">${heading}</div>` +
    items.map((it, i) => `<button data-ci="${i}" class="${it.sep ? 'sep' : ''}">${it.label}</button>`).join('');
  el.hidden = false;
  const rw = Math.min(244, el.offsetWidth || 214);
  const rh = el.offsetHeight || items.length * 32 + 28;
  el.style.left = Math.max(10, Math.min(innerWidth - rw - 10, x)) + 'px';
  el.style.top = Math.max(10, Math.min(innerHeight - rh - 16, y)) + 'px';
  el.querySelectorAll('[data-ci]').forEach((b) => {
    b.onclick = async (ev) => {
      ev.stopPropagation();
      el.hidden = true;
      await items[Number(b.dataset.ci)].run();
    };
  });
}

function showWhisper(x, y, title, text, buttons) {
  $('ctx-menu').hidden = true;
  $('hover-tip').hidden = true;
  const el = $('whisper');
  el.innerHTML = `<strong>${title}</strong><p>${text}</p>` +
    (buttons ? `<div class="w-btns">${buttons.map((b, i) => `<button data-wi="${i}">${b.label}</button>`).join('')}</div>` : '');
  el.hidden = false;
  const rw = Math.min(264, el.offsetWidth || 248);
  const rh = el.offsetHeight || 88;
  el.style.left = Math.max(12, Math.min(innerWidth - rw - 12, x - rw / 2)) + 'px';
  el.style.top = Math.max(14, Math.min(innerHeight - rh - 108, y - rh - 14)) + 'px';
  if (buttons) {
    el.querySelectorAll('[data-wi]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        buttons[Number(b.dataset.wi)].run();
      };
    });
  }
}

function pickHit(x, y, kindFilter) {
  let best = null;
  let bestD = Infinity;
  for (const h of hitList) {
    if (kindFilter && h.kind !== kindFilter) continue;
    const d = Math.hypot(h.x - x, h.y - y);
    if (d <= h.r && d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

const stage = $('stage');
function frameLoop(ts) {
  const s = livePayload?.state;
  if (s) {
    hitList = renderDiorama(stage, s, livePayload.record, cam, ui, ts / 1000);
  }
  requestAnimationFrame(frameLoop);
}

stage.onpointerleave = () => {
  $('hover-tip').hidden = true;
  ui.hoveredWell = null;
};

async function act(kind, params, line) {
  await apiPost('/api/intervene', { branch: ui.branch, kind, params });
  if (line) say(line, 4800);
}

// ---------- Era-Specific Right-Click World Menus ----------
stage.oncontextmenu = (e) => {
  e.preventDefault();
  const s = livePayload?.state;
  if (!s) return;
  const st = storyOf(s);
  if (ui.sendFrom !== null) {
    ui.sendFrom = null;
    say(st.eventLine, 2400);
    return;
  }

  const branchItem = {
    label: 'Branch timeline here',
    sep: true,
    run: async () => {
      const r = await apiPost('/api/fork', { fromBranch: ui.branch });
      if (r.receipt) { ui.branch = 'fork'; say(`Branched at ${st.ageLabel}.`, 3600); pollState(); }
    },
  };
  const resetItem = { label: 'Restart at Genesis', run: restartGenesis };

  if (st.eraIdx === 0) {
    showCtxMenu(e.clientX, e.clientY, 'Genesis', [
      { label: 'Stir density ripples', run: () => act('ripples', null, 'Denser plasma ripples seed heavier wells ahead of collapse.') },
      { label: 'Jump to First Stars', run: () => jumpToEra(1) },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 1) {
    showCtxMenu(e.clientX, e.clientY, 'First Stars', [
      { label: 'Trigger supernova', run: () => act('supernova', null, 'A massive star explodes, spraying iron and oxygen into the cloud.') },
      { label: 'Jump to Accretion Disk', run: () => jumpToEra(2) },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 2) {
    showCtxMenu(e.clientX, e.clientY, 'Accretion Disk', [
      { label: 'Drop icy comets', run: () => act('comet', null, 'Icy comets haul water inward from beyond the frost line.') },
      { label: 'Shift orbit closer (hotter)', run: () => act('nudge_orbit', { dir: -1 }) },
      { label: 'Shift orbit farther (colder)', run: () => act('nudge_orbit', { dir: 1 }) },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 3) {
    showCtxMenu(e.clientX, e.clientY, 'Abyssal Vents', [
      { label: 'Boost magma heat', run: () => act('vent_heat', null, 'Fresh magma stokes the vents and mineral plumes.') },
      { label: 'Advance to Great Oxidation', run: () => jumpToEra(4) },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 4) {
    showCtxMenu(e.clientX, e.clientY, st.snowballActive ? 'Snowball Earth' : 'Oxygen Sea', [
      { label: 'Erupt volcano (CO₂ thaw)', run: () => act('volcano', null, st.snowballActive ? 'Volcanoes punch through ice with heat-trapping CO₂.' : 'Flood basalts pour ash and CO₂ into the sky.') },
      { label: st.photosynthRate < 0.65 ? 'Accelerate cyanobacteria' : 'Slow cyanobacteria', run: () => act('slow_o2') },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 5) {
    const passOpen = s.focal.grid.barrierOpen;
    showCtxMenu(e.clientX, e.clientY, 'Biosphere', [
      { label: passOpen ? 'Flood the pass' : 'Rebuild the bridge', run: () => act('barrier', null, passOpen ? 'The fjord divides the continent into two isolated gene pools.' : 'The bridge reconnects both shores.') },
      { label: 'Strike 10-km asteroid', run: () => act('asteroid', null, 'Impact winter darkens the sky; dust cuts photosynthesis.') },
      { label: 'Erupt flood basalt', run: () => act('volcano', null, 'Basalt fissures flood the sky with ash and greenhouse CO₂.') },
      { label: s.focal.scrambledCues ? 'Restore seasons' : 'Scramble seasons', run: () => act('scramble', null, s.focal.scrambledCues ? 'Cues align with rainfall again.' : 'Seasons drift out of phase with sky cues.') },
      branchItem,
      resetItem,
    ]);
  } else if (st.eraIdx === 6) {
    showCtxMenu(e.clientX, e.clientY, 'Planetary Grid', [
      { label: 'Shift load to solar arrays', run: () => act('solar', null, 'Solar and orbital arrays take load off buried coal.') },
      { label: 'Burn buried coal reserve', run: () => act('burn_coal', null, 'Coal brightens the grid while thickening the greenhouse rim.') },
      { label: s.focal.grid.barrierOpen ? 'Fragment continental grid' : 'Link continental grid', run: () => act('barrier', null, s.focal.grid.barrierOpen ? 'Eastern grids dim after isolation.' : 'Continents link across one grid.') },
      { label: 'Strike asteroid', run: () => act('asteroid', null, 'Impact winter cuts sunlight and dims the night side.') },
      branchItem,
      resetItem,
    ]);
  } else {
    const hit = pickHit(e.clientX, e.clientY, 'well');
    const items = [];
    if (hit) {
      items.push({
        label: `Send ship to W${hit.id}`,
        run: async () => {
          const src = s.wells.find((w) => w.tier >= 3)?.id ?? s.focal.wellId;
          const r = await apiPost('/api/intervene', { branch: ui.branch, kind: 'relay', params: { from: src, to: hit.id } });
          say(r.error || `Ship launched toward W${hit.id}. Arrival takes lifetimes.`, 4600);
        },
      });
    }
    items.push({
      label: st.broadcast ? 'Go radio-quiet' : 'Broadcast loudly',
      run: () => act('broadcast'),
    });
    items.push({
      label: ui.lens === 'aevum' ? 'Show true sky' : 'Switch to finite view',
      run: toggleLens,
    });
    items.push(branchItem, resetItem);
    showCtxMenu(e.clientX, e.clientY, st.phaseLabel, items);
  }
};

function toggleLens() {
  ui.lens = ui.lens === 'true' ? 'aevum' : 'true';
  closeMenus();
  say(ui.lens === 'aevum' ? 'Finite view: distant worlds fade behind light travel and lost fossils.' : 'True sky restored.', 4000);
  updateHud();
}

// ---------- Simple Left-Click Inspection & Direct Actions ----------
stage.onpointermove = (e) => {
  ui.pointer = { x: e.clientX, y: e.clientY };
  const s = livePayload?.state;
  const hit = s ? pickHit(e.clientX, e.clientY) : null;
  const tip = $('hover-tip');
  stage.classList.toggle('pointing', Boolean(hit && hit.kind !== 'plasma'));
  if (!hit || hit.kind === 'plasma' || !$('ctx-menu').hidden) {
    tip.hidden = true;
    return;
  }
  const labels = {
    knot: 'Dense gas cloud',
    proto: 'Forming planet',
    vent: 'Alkaline chimney',
    cell: 'Protocell vesicle',
    strom: 'Stromatolite mound',
    volcano: 'Volcanic vent',
    coal: 'Carboniferous coal seam',
    fauna: 'Early land fauna',
    pass: s.focal.grid.barrierOpen ? 'Flood the pass' : 'Rebuild the bridge',
    globe: 'Night-side grid',
    ring: 'Orbital habitat ring',
    well: `Star W${hit.id}`,
  };
  tip.textContent = labels[hit.kind] || '';
  tip.style.left = Math.min(innerWidth - 190, e.clientX + 14) + 'px';
  tip.style.top = Math.max(10, e.clientY - 28) + 'px';
  tip.hidden = !tip.textContent;
};

stage.onpointerup = async (e) => {
  if (e.button !== 0) return;
  const s = livePayload?.state;
  if (!s) return;
  const st = storyOf(s);
  if (!$('ctx-menu').hidden) { closeMenus(); return; }

  const hit = pickHit(e.clientX, e.clientY);
  if (!hit) { $('whisper').hidden = true; return; }

  if (hit.kind === 'pass') {
    const willOpen = !s.focal.grid.barrierOpen;
    await act('barrier', null, willOpen ? 'The bridge reconnects both shores.' : 'The fjord floods the pass and splits the continent.');
    return;
  }
  if (hit.kind === 'plasma') {
    showWhisper(e.clientX, e.clientY, '3,000 K Plasma', `Cooling toward neutral atoms. Ripple amplitude ${Math.round(st.ripples * 100)}%. Right-click to stir ripples.`);
  } else if (hit.kind === 'knot') {
    showWhisper(e.clientX, e.clientY, 'Gas Filament', `Collapse ${Math.round(st.collapse * 100)}% · heavy elements ${Math.round(st.heavyZ * 100)}%. ${st.snCount} supernovae so far.`);
  } else if (hit.kind === 'proto') {
    showWhisper(e.clientX, e.clientY, `${st.orbitAu} AU World`, `Star mass ${st.starMass} M☉ · water inventory ${Math.round(st.water * 100)}%. Right-click to drop comets or nudge orbit.`);
  } else if (hit.kind === 'vent') {
    showWhisper(e.clientX, e.clientY, 'Hydrothermal Chimney', `Alkaline plumes meet cold acid ocean (core heat ${Math.round(st.coreHeat * 100)}%). Right-click to boost magma.`);
  } else if (hit.kind === 'cell') {
    showWhisper(e.clientX, e.clientY, 'Protocell', 'Fatty acid bubble trapping self-feeding mineral loops inside the plume.');
  } else if (hit.kind === 'strom') {
    showWhisper(e.clientX, e.clientY, 'Stromatolite Mound', `O₂ ${Math.round(st.o2 * 100)}% · methane haze ${Math.round(st.ch4 * 100)}% · surface ${Math.round(st.surfaceT - 273)} °C.`);
  } else if (hit.kind === 'volcano') {
    showWhisper(e.clientX, e.clientY, 'Volcanic CO₂ Vent', 'Punches through ice to warm the sky. Right-click to trigger an eruption.');
  } else if (hit.kind === 'coal') {
    showWhisper(e.clientX, e.clientY, 'Black Coal Seam', `${Math.round(st.coal * 100)}% buried carbon—unrotted Carboniferous wood waiting underground.`);
  } else if (hit.kind === 'fauna') {
    showWhisper(e.clientX, e.clientY, 'Land Fauna', `Surface ${Math.round(st.surfaceT - 273)} °C · canopy ${Math.round(st.canopy * 100)}%. ${st.scars.length} extinction scars etched in stone.`);
  } else if (hit.kind === 'globe') {
    showWhisper(e.clientX, e.clientY, `${st.phaseLabel}`, `Coal left ${Math.round(st.coal * 100)}% · solar share ${Math.round(st.solarShare * 100)}% · ${Math.round(st.surfaceT - 273)} °C.`);
  } else if (hit.kind === 'ring') {
    const scarNote = st.scars.length ? `Scars: ${st.scars.slice(-2).map((x) => x.kind).join(', ')}.` : 'Unscarred history.';
    showWhisper(e.clientX, e.clientY, st.phaseLabel, `${st.outcome === 'thriving' ? 'Ring built in orbit.' : st.outcome === 'snowball' ? 'Locked in global ice.' : st.outcome === 'greenhouse' ? 'Oceans boiled away.' : 'Dimmed before orbit.'} ${scarNote}`);
  } else if (hit.kind === 'well') {
    const w = s.wells[hit.id];
    const obs = ui.lens === 'aevum' ? livePayload.record?.visibleWells[w.id] : null;
    if (obs && !obs.detectedLive) {
      const answer = w.tier >= 5 ? 'active' : w.tier >= 2 ? 'living' : 'extinct';
      const guess = (g) => showWhisper(hit.x, hit.y, `Star W${w.id}`, `${g === answer ? 'Correct.' : `Actually ${answer}.`} Light lag hides what lives now.`);
      showWhisper(hit.x, hit.y, `Star W${w.id}`, obs.fossilTrace ? 'Only an old fossil glint arrives. Actual status?' : 'Silent sky. Actual status?', [
        { label: 'Active', run: () => guess('active') },
        { label: 'Living', run: () => guess('living') },
        { label: 'Extinct', run: () => guess('extinct') },
      ]);
    } else {
      showWhisper(hit.x, hit.y, `Star W${w.id}`, `${w.tier >= 5 ? 'Active civilization' : w.tier >= 2 ? 'Living biosphere' : 'Quiet star'} · ${w.rKpc} kpc from core.`);
    }
  }
};

$('btn-lens').onclick = toggleLens;
$('btn-branch').onclick = () => {
  closeMenus();
  ui.branch = ui.branch === 'main' ? 'fork' : 'main';
  pollState();
  if (offlineMode) syncOffline();
};
$('btn-play').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'pause', params: { paused: !livePayload?.paused } });
$('btn-reset').onclick = restartGenesis;
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); $('btn-play').click(); }
  if (e.key === 'Escape') { closeMenus(); ui.sendFrom = null; }
});
window.addEventListener('resize', () => updateHud());

buildEraStrip();

if (offlineMode) {
  offlineState = createState(814, {}, 'main');
  offlineState.story = createStory(814);
  offlineHist = [summarize(offlineState)];
  saveSnap(offlineState);
  syncOffline();
  setInterval(() => {
    if (offlinePaused) return;
    offlineHist.push(stepSystem(offlineState));
    saveSnap(offlineState);
    if (offlineFork) offlineForkHist.push(stepSystem(offlineFork));
    syncOffline();
  }, 1400);
} else {
  pollState();
}
requestAnimationFrame(frameLoop);
