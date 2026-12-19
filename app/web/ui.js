// Narrative, zero-chrome controller for Aeviternity 2.2.
// No drawers, no sidebars, no tables, no sliders — every action is a simple
// left-click or right-click directly on the world or along the Era Timeline.
const $ = (id) => document.getElementById(id);
const offlineMode = location.protocol === 'file:';

const ERAS = [
  { key: 'expansion',    label: 'Genesis', tick: 0,  line: 'Too hot for light to travel. Matter is a bright, even sea.' },
  { key: 'enrichment',   label: 'Stars',   tick: 8,  line: 'First stars burn out and seed heavy dust along the quiet rings.' },
  { key: 'prebiotic',    label: 'Oceans',  tick: 15, line: 'Rocky worlds cool inside the calm band and gather liquid water.' },
  { key: 'raf_closure',  label: 'Spark',   tick: 22, line: 'Warm tidepools lock into self-feeding loops of chemistry.' },
  { key: 'replication',  label: 'Life',    tick: 30, line: 'Cells begin to copy themselves. Too many mistakes erase a lineage.' },
  { key: 'cooperation',  label: 'Tribes',  tick: 40, line: 'Neighbors share risk and build further than lone foragers can.' },
  { key: 'culture',      label: 'Cities',  tick: 52, line: 'Shared memory outlives a single life—if groups stay linked.' },
  { key: 'interstellar', label: 'Apex',    tick: 66, line: 'Distant worlds trade signals and send ships across the dark.' },
];

const ERA_BY_REGIME = {
  expansion: 0,
  enrichment: 1,
  prebiotic: 2,
  raf_closure: 3,
  replication: 4,
  cooperation: 5,
  prediction: 5,
  culture: 6,
  interstellar: 7,
};

const ui = {
  view: 'galaxy',  // galaxy | basin
  lens: 'true',    // true | aevum
  branch: 'main',  // main | fork
  hoveredWell: null,
  sendFrom: null,
  pointer: null,
  overrideLine: null,
  overrideUntil: 0,
  lastRegime: null,
  scrubbing: false,
  islandBounds: null,
};

const cam = { zoom: 1, panX: 0, panY: 0 };
let livePayload = null;
let offlineState = null;
let offlineHist = [];
let offlineSnaps = new Map();
let offlineFork = null;
let offlineForkHist = [];
let offlinePaused = false;
let offlineSpeed = 1;
let hitList = [];
let drag = null;

function fmtYears(y) {
  if (y < 1) return Math.max(1, Math.round(y * 525960)) + ' min';
  if (y < 1e3) return Math.round(y) + ' yr';
  if (y < 1e6) return (y / 1e3).toFixed(0) + ' kyr';
  if (y < 1e9) return (y / 1e6).toFixed(1) + ' Myr';
  return (y / 1e9).toFixed(2) + ' Gyr';
}

function say(line, holdMs = 4200) {
  ui.overrideLine = line;
  ui.overrideUntil = Date.now() + holdMs;
  $('story-line').textContent = line;
}

function eraIndexOf(s) {
  if (!s) return 0;
  return ERA_BY_REGIME[s.regime] ?? 0;
}

function buildEraStrip() {
  const list = $('era-list');
  list.innerHTML = ERAS.map((e, i) => `<button class="era" data-era="${i}" title="${e.label}"><i></i><span>${e.label}</span></button>`).join('');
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

function saveOfflineSnap(s) {
  if (!offlineSnaps.has(s.tick) && offlineSnaps.size < 160) {
    offlineSnaps.set(s.tick, JSON.parse(JSON.stringify(s)));
  }
}

function handleOfflinePost(path, body) {
  const target = () => (ui.branch === 'fork' && offlineFork ? offlineFork : offlineState);
  const histOf = () => (ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist);
  if (path === '/api/intervene') {
    if (body.kind === 'pause') offlinePaused = Boolean(body.params?.paused);
    else if (body.kind === 'speed') offlineSpeed = Math.max(1, Math.min(16, Number(body.params?.speed) || 1));
    else if (body.kind === 'step') {
      const t = target();
      histOf().push(stepSystem(t));
      if (ui.branch === 'main') saveOfflineSnap(t);
    } else if (body.kind === 'fastforward') {
      const t = target();
      const h = histOf();
      for (let i = 0; i < (body.params?.ticks || 20); i++) {
        h.push(stepSystem(t));
        if (ui.branch === 'main') saveOfflineSnap(t);
      }
    } else {
      const t = target();
      const res = applyCommand(t, body);
      refreshSummary(t);
      syncOffline();
      return res || { status: 'applied' };
    }
    syncOffline();
    return { status: 'applied' };
  }
  if (path === '/api/fork') {
    let base = target();
    if (Number.isInteger(body.tick)) {
      if (offlineSnaps.has(body.tick)) {
        base = offlineSnaps.get(body.tick);
      } else {
        const ticks = [...offlineSnaps.keys()].sort((a, b) => a - b);
        const chosen = ticks.filter((x) => x <= body.tick).pop();
        if (chosen !== undefined) base = offlineSnaps.get(chosen);
        else {
          const replay = createState(base.seed, base.params, 'fork');
          if (body.tick > 0) runTicks(replay, Math.min(200, body.tick));
          base = replay;
        }
      }
    }
    offlineFork = JSON.parse(JSON.stringify(base));
    offlineFork.branch = 'fork';
    if (body.kind) {
      applyCommand(offlineFork, { kind: body.kind, params: body.params });
      refreshSummary(offlineFork);
    }
    offlineForkHist = [summarize(offlineFork)];
    ui.branch = 'fork';
    syncOffline();
    return { receipt: { id: 'local-fork', fromTick: offlineFork.tick } };
  }
  if (path === '/api/reset') {
    offlineState = createState(body.seed || 814, {}, 'main');
    offlineHist = [summarize(offlineState)];
    offlineSnaps = new Map();
    saveOfflineSnap(offlineState);
    offlineFork = null;
    offlineForkHist = [];
    ui.branch = 'main';
    ui.view = 'galaxy';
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
    speed: offlineSpeed,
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
  setTimeout(pollState, 700);
}

function updateHud() {
  const s = livePayload?.state;
  if (!s) return;

  const ei = eraIndexOf(s);
  const era = ERAS[ei];
  const fw = s.wells[s.focal.wellId];

  $('btn-back').hidden = ui.view !== 'basin';
  $('title-name').textContent = ui.view === 'basin' ? `World W${fw.id}` : 'Aeviternity';
  $('title-meta').textContent = `${fmtYears(s.tYears)} · ${era.label}`;

  const hasFork = ui.branch === 'fork' || Boolean(livePayload.otherHistory && livePayload.otherHistory.length > 0);
  $('btn-branch').hidden = !hasFork;
  $('btn-branch').textContent = ui.branch === 'fork' ? 'Fork' : 'Main';
  $('btn-branch').classList.toggle('active', ui.branch === 'fork');
  $('btn-lens').classList.toggle('active', ui.lens === 'aevum');
  $('btn-play').textContent = livePayload.paused ? '▶' : 'Ⅱ';
  $('btn-play').setAttribute('aria-label', livePayload.paused ? 'Play' : 'Pause');

  // Smooth narrative Era Timeline progression aligned center-to-center across 18px end padding.
  const pct = Math.max(0, Math.min(100, (ei / (ERAS.length - 1)) * 100));
  const trackW = Math.max(0, ($('era-track').clientWidth || 0) - 36);
  $('rail-fill').style.width = `${(trackW * pct) / 100}px`;
  if (hasFork && livePayload.otherHistory?.length) {
    const oMax = livePayload.otherHistory[livePayload.otherHistory.length - 1].tick || 0;
    const fPct = Math.max(0, Math.min(100, (oMax / 72) * 100));
    $('rail-fork').style.width = `${(trackW * fPct) / 100}px`;
  } else {
    $('rail-fork').style.width = '0px';
  }

  document.querySelectorAll('.era').forEach((el, i) => {
    el.classList.toggle('reached', i <= ei);
    el.classList.toggle('current', i === ei);
  });

  if (ui.lastRegime && ui.lastRegime !== s.regime && Date.now() >= ui.overrideUntil) {
    $('story-line').textContent = era.line;
  } else if (Date.now() >= ui.overrideUntil) {
    $('story-line').textContent = ui.sendFrom !== null
      ? `Click any world to launch a ship from W${ui.sendFrom}. Right-click to cancel.`
      : era.line;
  }
  ui.lastRegime = s.regime;
  stage.classList.toggle('targeting', ui.sendFrom !== null);
}

// Jump cleanly backward (fork at historical checkpoint) or forward (watch eras unfold!).
async function jumpToEra(index) {
  const s = livePayload?.state;
  const targetEra = ERAS[index];
  if (!s || !targetEra || ui.scrubbing) return;
  if (index === 0) {
    await restartGenesis();
    return;
  }
  const curIdx = eraIndexOf(s);
  if (index === curIdx) {
    say(targetEra.line, 3800);
    return;
  }
  if (index < curIdx) {
    // Rewind deterministically via checkpoint cache or exact replay from Genesis.
    const r = await apiPost('/api/fork', { fromBranch: ui.branch, tick: targetEra.tick, rewind: true });
    if (r.receipt) {
      ui.branch = 'fork';
      const landed = ERAS[eraIndexOf(livePayload?.state)] || targetEra;
      say(`Rewound to ${landed.label} on a fresh branch.`, 3800);
      pollState();
    }
    return;
  }
  // Forward: advance in gentle visible bursts until reaching the target epoch (capped at 96 ticks).
  ui.scrubbing = true;
  say(`Moving forward toward ${targetEra.label}…`, 5000);
  let totalAdded = 0;
  while (ui.scrubbing && totalAdded < 96) {
    const cur = livePayload?.state;
    if (cur && eraIndexOf(cur) >= index) break;
    const chunk = cur && cur.tick < targetEra.tick ? Math.min(18, Math.max(6, targetEra.tick - cur.tick)) : 4;
    await apiPost('/api/intervene', { branch: ui.branch, kind: 'fastforward', params: { ticks: chunk } });
    totalAdded += chunk;
    await new Promise((r) => setTimeout(r, offlineMode ? 120 : 280));
  }
  ui.scrubbing = false;
  say((ERAS[eraIndexOf(livePayload?.state)] || targetEra).line, 4400);
}

async function restartGenesis() {
  ui.scrubbing = false;
  ui.sendFrom = null;
  ui.lastRegime = null;
  closeMenus();
  await apiPost('/api/reset', { seed: 814 });
  ui.branch = 'main';
  ui.view = 'galaxy';
  cam.zoom = 1; cam.panX = 0; cam.panY = 0;
  say(ERAS[0].line, 4500);
}

// ---------- Tiny Popover Menus & Floating Story Whispers ----------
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
  const rect = { w: Math.min(230, el.offsetWidth || 204), h: el.offsetHeight || items.length * 32 + 28 };
  el.style.left = Math.max(10, Math.min(innerWidth - rect.w - 10, x)) + 'px';
  el.style.top = Math.max(10, Math.min(innerHeight - rect.h - 16, y)) + 'px';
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
  const rw = Math.min(252, el.offsetWidth || 236);
  const rh = el.offsetHeight || 84;
  el.style.left = Math.max(12, Math.min(innerWidth - rw - 12, x - rw / 2)) + 'px';
  el.style.top = Math.max(14, Math.min(innerHeight - rh - 106, y - rh - 14)) + 'px';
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

// ---------- Canvas Loop & Simple Left/Right Click World Interactions ----------
const stage = $('stage');
function frameLoop(ts) {
  const s = livePayload?.state;
  if (s) {
    hitList = ui.view === 'galaxy'
      ? renderPixelGalaxy(stage, s, livePayload.record, cam, ui, ts / 1000)
      : renderPixelIsland(stage, s, cam, ui, ts / 1000);
  }
  requestAnimationFrame(frameLoop);
}

stage.onwheel = (e) => {
  e.preventDefault();
  cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0011), 0.72, 3.0);
};

stage.onpointerleave = () => {
  $('hover-tip').hidden = true;
  ui.hoveredWell = null;
};

stage.oncontextmenu = (e) => {
  e.preventDefault();
  const s = livePayload?.state;
  if (!s) return;
  if (ui.sendFrom !== null) {
    ui.sendFrom = null;
    say(ERAS[eraIndexOf(s)].line, 2400);
    return;
  }
  const hit = pickHit(e.clientX, e.clientY);
  const opaquePlasma = ui.view === 'galaxy' && s.cosmos.Tcmb > 3200;

  if (ui.view === 'galaxy') {
    if (hit && hit.kind === 'well' && !opaquePlasma) {
      const w = s.wells[hit.id];
      const items = [
        {
          label: 'Visit this world',
          run: async () => {
            await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: w.id });
            ui.view = 'basin';
            cam.zoom = 1; cam.panX = 0; cam.panY = 0;
            say(`Descending into World W${w.id}.`, 3000);
            updateHud();
          },
        },
      ];
      if (w.tier >= 3) {
        items.push({
          label: 'Send ship from here',
          run: () => {
            ui.sendFrom = w.id;
            say(`Click any world to launch a ship from W${w.id}.`, 6000);
            updateHud();
          },
        });
      }
      items.push({
        label: 'Branch timeline here',
        sep: true,
        run: async () => {
          const r = await apiPost('/api/fork', { fromBranch: ui.branch });
          if (r.receipt) { ui.branch = 'fork'; say(`Branched timeline at ${fmtYears(s.tYears)}.`, 3800); pollState(); }
        },
      });
      items.push({
        label: ui.lens === 'aevum' ? 'Show true sky' : 'Switch to finite view',
        run: () => toggleLens(),
      });
      showCtxMenu(e.clientX, e.clientY, `World W${w.id}`, items);
      return;
    }

    // Empty sky right-click menu.
    showCtxMenu(e.clientX, e.clientY, 'The Sky', [
      {
        label: ui.lens === 'aevum' ? 'Show true sky' : 'Switch to finite view',
        run: () => toggleLens(),
      },
      {
        label: s.params.snHazard > 1.2 ? 'Calm the skies' : 'Stir supernovae',
        run: async () => {
          const next = s.params.snHazard > 1.2 ? 0.5 : 1.9;
          await apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { snHazard: next } });
          say(next > 1.2 ? 'Nearby stars flare more often, clearing inner worlds.' : 'The skies grow quiet. Inner worlds breathe again.', 4200);
        },
      },
      {
        label: 'Branch timeline here',
        run: async () => {
          const r = await apiPost('/api/fork', { fromBranch: ui.branch });
          if (r.receipt) { ui.branch = 'fork'; say(`Branched timeline at ${fmtYears(s.tYears)}.`, 3800); pollState(); }
        },
      },
      {
        label: 'Restart at Genesis',
        sep: true,
        run: restartGenesis,
      },
    ]);
    return;
  }

  // Island right-click menu.
  const fw = s.wells[s.focal.wellId];
  showCtxMenu(e.clientX, e.clientY, `World W${fw.id}`, [
    {
      label: s.focal.grid.barrierOpen ? 'Flood the pass' : 'Rebuild the bridge',
      run: () => togglePass(s),
    },
    {
      label: s.focal.scrambledCues ? 'Restore the seasons' : 'Scramble the seasons',
      run: async () => {
        const willScramble = !s.focal.scrambledCues;
        await apiPost('/api/intervene', { branch: ui.branch, kind: 'scramble' });
        say(willScramble ? 'Seasons drift from the sky. Creatures guess blind.' : 'Skies match the seasons again. Predictors recover.', 4400);
      },
    },
    {
      label: 'Enrich the tidepools',
      run: async () => {
        await apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { foodFlux: Math.min(2.0, s.params.foodFlux + 0.35), zYield: Math.min(2.2, s.params.zYield + 0.25) } });
        say('Fresh minerals flow into the coves.', 3600);
      },
    },
    {
      label: s.params.mutRate > 0.08 ? 'Ease mutation storms' : 'Test with storms',
      run: async () => {
        const next = s.params.mutRate > 0.08 ? 0.03 : 0.16;
        await apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { mutRate: next } });
        say(next > 0.08 ? 'Copying errors spike. Fragile lineages unravel.' : 'Quiet skies return and copying steadies.', 4000);
      },
    },
    {
      label: 'Branch timeline here',
      sep: true,
      run: async () => {
        const r = await apiPost('/api/fork', { fromBranch: ui.branch });
        if (r.receipt) { ui.branch = 'fork'; say(`Branched W${fw.id} at ${fmtYears(s.tYears)}.`, 3800); pollState(); }
      },
    },
    {
      label: 'Return to the sky',
      run: () => goSky(),
    },
  ]);
};

async function togglePass(s) {
  const willOpen = !s.focal.grid.barrierOpen;
  await apiPost('/api/intervene', { branch: ui.branch, kind: 'barrier' });
  say(
    willOpen
      ? 'The bridge is rebuilt. Both halves share memory again.'
      : 'The fjord floods the pass. Each half keeps only half the shared memory.',
    4600,
  );
}

function toggleLens() {
  ui.lens = ui.lens === 'true' ? 'aevum' : 'true';
  closeMenus();
  say(
    ui.lens === 'aevum'
      ? 'Finite view: distant worlds fade behind dust, light travel, and lost fossils.'
      : 'True sky restored.',
    4200,
  );
  updateHud();
}

function goSky() {
  closeMenus();
  ui.view = 'galaxy';
  cam.zoom = 1; cam.panX = 0; cam.panY = 0;
  updateHud();
}

stage.onpointerdown = (e) => {
  if (e.button !== 0) return;
  drag = { x: e.clientX, y: e.clientY, px: cam.panX, py: cam.panY };
  stage.classList.add('dragging');
};

stage.onpointermove = (e) => {
  ui.pointer = { x: e.clientX, y: e.clientY };
  if (drag) {
    cam.panX = drag.px + (e.clientX - drag.x);
    cam.panY = drag.py + (e.clientY - drag.y);
    $('hover-tip').hidden = true;
    return;
  }
  const s = livePayload?.state;
  const tip = $('hover-tip');
  const opaquePlasma = ui.view === 'galaxy' && s && s.cosmos.Tcmb > 3200;
  const hit = opaquePlasma ? null : pickHit(e.clientX, e.clientY);
  stage.classList.toggle('pointing', Boolean(hit));
  ui.hoveredWell = hit && hit.kind === 'well' ? hit.id : null;
  if (!hit || !s || !$('ctx-menu').hidden) {
    tip.hidden = true;
    return;
  }
  if (hit.kind === 'well') {
    const w = s.wells[hit.id];
    const obs = ui.lens === 'aevum' ? livePayload.record?.visibleWells[w.id] : null;
    if (ui.sendFrom !== null && hit.id !== ui.sendFrom) tip.textContent = `Launch to W${w.id}`;
    else if (obs && !obs.detectedLive) tip.textContent = obs.fossilTrace ? `W${w.id} · fossil glint` : `W${w.id} · silent`;
    else tip.textContent = `W${w.id} · ${w.tier >= 5 ? 'Settlements' : w.tier >= 2 ? 'Living' : w.rafClosed ? 'Tidepools' : w.hasSolvent ? 'Oceans' : w.hasRocky ? 'Rocky' : 'Young star'}`;
  } else if (hit.kind === 'pass') {
    tip.textContent = s.focal.grid.barrierOpen ? 'Flood the pass' : 'Rebuild the bridge';
  } else if (hit.kind === 'comp') {
    const c = s.focal.compartments.find((a) => a.id === hit.id);
    tip.textContent = c?.coop ? 'Forager' : 'Raider';
  } else if (hit.kind === 'cottage') {
    tip.textContent = 'Settlement';
  } else if (hit.kind === 'pool') {
    tip.textContent = 'Tidepool';
  } else if (hit.kind === 'spire') {
    tip.textContent = 'Launch spire';
  }
  tip.style.left = Math.min(innerWidth - 190, e.clientX + 14) + 'px';
  tip.style.top = Math.max(10, e.clientY - 28) + 'px';
  tip.hidden = false;
};

stage.onpointerup = async (e) => {
  if (e.button !== 0) return;
  stage.classList.remove('dragging');
  if (!drag) return;
  const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  drag = null;
  if (moved > 6) return;

  const s = livePayload?.state;
  if (!s) return;
  const opaquePlasma = ui.view === 'galaxy' && s.cosmos.Tcmb > 3200;
  const hit = opaquePlasma ? null : pickHit(e.clientX, e.clientY);

  // Close open menus on simple click away.
  if (!$('ctx-menu').hidden) {
    $('ctx-menu').hidden = true;
    if (!hit) return;
  }

  // Pending ship launch target selection (simple left-click destination!).
  if (ui.sendFrom !== null) {
    const src = ui.sendFrom;
    ui.sendFrom = null;
    if (hit && hit.kind === 'well' && hit.id !== src) {
      const r = await apiPost('/api/intervene', { branch: ui.branch, kind: 'relay', params: { from: src, to: hit.id } });
      say(r.error || `Ship launched from W${src} to W${hit.id}—crossing the dark.`, 4400);
    } else {
      say(ERAS[eraIndexOf(s)].line, 2400);
    }
    updateHud();
    return;
  }

  if (ui.view === 'galaxy') {
    if (!hit) { $('whisper').hidden = true; return; }
    if (hit.kind === 'well') {
      const w = s.wells[hit.id];
      const obs = ui.lens === 'aevum' ? livePayload.record?.visibleWells[w.id] : null;
      // In Finite View, clicking a distant unconfirmed world invites a quick guess right beside it!
      if (obs && !obs.detectedLive) {
        const answer = w.tier >= 5 ? 'active' : w.tier >= 2 ? 'living' : w.extinctAt >= 0 ? 'extinct' : 'silent';
        const guess = (g) => {
          const hitWord = g === answer ? 'You read it right.' : `Actually ${answer}.`;
          showWhisper(hit.x, hit.y, `World W${w.id}`, `${hitWord} Distance and loss hide what lives now.`, [
            { label: 'Visit anyway', run: async () => { closeMenus(); await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: w.id }); ui.view = 'basin'; cam.zoom = 1; cam.panX = 0; cam.panY = 0; updateHud(); } },
          ]);
        };
        showWhisper(
          hit.x,
          hit.y,
          `World W${w.id}`,
          obs.fossilTrace ? 'Only a fossil glint survives. What is it really?' : 'No live signal arrives here. What is it really?',
          [
            { label: 'Active', run: () => guess('active') },
            { label: 'Living', run: () => guess('living') },
            { label: 'Extinct', run: () => guess('extinct') },
          ],
        );
        return;
      }
      closeMenus();
      await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: w.id });
      ui.view = 'basin';
      cam.zoom = 1; cam.panX = 0; cam.panY = 0;
      say(`World W${w.id} — click the pass to flood or bridge it, or right-click to shape it.`, 4000);
      updateHud();
    }
    return;
  }

  // Island simple left-click interactions!
  if (!hit) {
    if (!$('whisper').hidden) { $('whisper').hidden = true; return; }
    // Clicking the open surrounding sea rises back to the spiral galaxy!
    goSky();
    return;
  }
  if (hit.kind === 'pass') {
    $('whisper').hidden = true;
    await togglePass(s);
  } else if (hit.kind === 'comp') {
    const c = s.focal.compartments.find((a) => a.id === hit.id);
    if (!c) return;
    showWhisper(
      hit.x,
      hit.y,
      c.coop ? 'Forager' : 'Raider',
      c.coop
        ? (s.focal.scrambledCues ? 'Sharing food, though the seasons stopped making sense.' : 'Sharing food and reading the sky ahead.')
        : 'Taking more than it gives back to the cove.',
    );
  } else if (hit.kind === 'cottage') {
    showWhisper(hit.x, hit.y, 'Settlement', s.focal.grid.barrierOpen ? 'Stories and tools pass freely across the ridge.' : 'Cut off by the flooded pass, each shore keeps less.');
  } else if (hit.kind === 'pool') {
    showWhisper(hit.x, hit.y, 'Tidepool', 'Warm minerals circle back into self-feeding loops.');
  } else if (hit.kind === 'spire') {
    showWhisper(hit.x, hit.y, 'Launch spire', 'Sending seeds of life outward from this world.');
  }
};

// Minimal global controls.
$('btn-back').onclick = goSky;
$('btn-lens').onclick = toggleLens;
$('btn-branch').onclick = () => {
  closeMenus();
  ui.branch = ui.branch === 'main' ? 'fork' : 'main';
  pollState();
  if (offlineMode) syncOffline();
};
$('btn-play').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'pause', params: { paused: !livePayload?.paused } });
$('btn-reset').onclick = restartGenesis;

// Right-click on timeline bar for branch/restart/view shortcuts.
$('timeline-bar').oncontextmenu = (e) => {
  e.preventDefault();
  const s = livePayload?.state;
  const items = [
    { label: ui.lens === 'aevum' ? 'Show true sky' : 'Switch to finite view', run: toggleLens },
    {
      label: 'Branch timeline here',
      run: async () => {
        const r = await apiPost('/api/fork', { fromBranch: ui.branch });
        if (r.receipt) { ui.branch = 'fork'; say(`Branched timeline at ${fmtYears(s?.tYears || 0)}.`, 3800); pollState(); }
      },
    },
  ];
  if (ui.branch === 'fork' || livePayload?.otherHistory?.length) {
    items.push({ label: ui.branch === 'fork' ? 'Switch to Main timeline' : 'Switch to Fork timeline', run: () => $('btn-branch').click() });
  }
  items.push({ label: 'Restart at Genesis', sep: true, run: restartGenesis });
  showCtxMenu(e.clientX, e.clientY, 'Timeline', items);
};

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); $('btn-play').click(); }
  if (e.key === 'Escape') {
    if (ui.sendFrom !== null) { ui.sendFrom = null; updateHud(); }
    else if (!$('ctx-menu').hidden || !$('whisper').hidden) closeMenus();
    else if (ui.view === 'basin') goSky();
  }
});

buildEraStrip();
window.addEventListener('resize', () => updateHud());

if (offlineMode) {
  offlineState = createState(814, {}, 'main');
  offlineHist = [summarize(offlineState)];
  saveOfflineSnap(offlineState);
  syncOffline();
  setInterval(() => {
    if (offlinePaused) return;
    for (let i = 0; i < offlineSpeed; i++) {
      offlineHist.push(stepSystem(offlineState));
      saveOfflineSnap(offlineState);
      if (offlineFork) offlineForkHist.push(stepSystem(offlineFork));
    }
    syncOffline();
  }, 1300);
} else {
  pollState();
}
requestAnimationFrame(frameLoop);
