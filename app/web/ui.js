// Aeviternity 2.0 interactive controller (progressive disclosure, CMV, Aevum guess-and-reveal).
const $ = (id) => document.getElementById(id);
const offlineMode = location.protocol === 'file:';

const ui = {
  view: 'galaxy',      // galaxy | basin | network
  lens: 'true',        // true | aevum
  branch: 'main',      // main | fork
  basinLayer: 'habitat',
  metric: 'maxTier',
  showAll: false,
  selectedWell: null,
  selectedCell: null,
  relayMode: false,
  relayFrom: null,
  pointer: null,
  quizGuess: null,
  quizRevealedFor: null,
  activeStudyId: null,
  studyPoll: null,
};

const cam = { zoom: 1, panX: 0, panY: 0 };
let livePayload = null;
let offlineState = null;
let offlineHist = [];
let offlineFork = null;
let offlineForkHist = [];
let offlinePaused = false;
let offlineSpeed = 1;
let hitList = [];
let miniHits = [];
let drag = null;
let lastSidebarKey = '';
let toastTimer = null;

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

function fmtYears(y) {
  if (y < 1) return Math.max(1, Math.round(y * 525960)) + ' min';
  if (y < 1e3) return Math.round(y) + ' yr';
  if (y < 1e6) return (y / 1e3).toFixed(0) + ' kyr';
  if (y < 1e9) return (y / 1e6).toFixed(1) + ' Myr';
  return (y / 1e9).toFixed(2) + ' Gyr';
}

function fmtRegime(r) {
  return ({
    expansion: 'Expansion',
    enrichment: 'Enrichment',
    prebiotic: 'Prebiotic',
    raf_closure: 'RAF closure',
    replication: 'Replicators',
    cooperation: 'Cooperation',
    prediction: 'Prediction',
    culture: 'Culture',
    interstellar: 'Interstellar',
  })[r] || r;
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

function handleOfflinePost(path, body) {
  if (path === '/api/intervene') {
    if (body.kind === 'pause') offlinePaused = Boolean(body.params?.paused);
    else if (body.kind === 'speed') offlineSpeed = Math.max(1, Math.min(16, Number(body.params?.speed) || 1));
    else if (body.kind === 'step') {
      const target = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
      const f = stepSystem(target);
      (ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist).push(f);
    } else if (body.kind === 'fastforward') {
      const target = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
      const hist = ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist;
      for (let i = 0; i < (body.params?.ticks || 35); i++) hist.push(stepSystem(target));
    } else {
      const target = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
      applyCommand(target, body);
      refreshSummary(target);
    }
    syncOfflinePayload();
    return { id: 'local', status: 'applied' };
  }
  if (path === '/api/fork') {
    offlineFork = JSON.parse(JSON.stringify(offlineState));
    offlineFork.branch = 'fork';
    if (body.kind) { applyCommand(offlineFork, { kind: body.kind, params: body.params }); refreshSummary(offlineFork); }
    offlineForkHist = [summarize(offlineFork)];
    ui.branch = 'fork';
    syncOfflinePayload();
    return { receipt: { id: 'local-fork', status: 'forked' } };
  }
  if (path === '/api/reset') {
    offlineState = createState(body.seed || 814, {}, 'main');
    offlineHist = [summarize(offlineState)];
    offlineFork = null;
    offlineForkHist = [];
    ui.branch = 'main';
    syncOfflinePayload();
    return { status: 'reset' };
  }
  return { error: 'Batch studies require the cluster worker pool' };
}

function syncOfflinePayload() {
  const s = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
  const h = ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist;
  const oh = ui.branch === 'fork' && offlineFork ? offlineHist : offlineForkHist;
  livePayload = {
    replica: 'local-browser',
    branch: ui.branch,
    owner: 'browser',
    updated: Date.now(),
    paused: offlinePaused,
    speed: offlineSpeed,
    frame: summarize(s),
    state: s,
    record: filterRecord(s),
    history: h,
    otherHistory: oh,
  };
  updateChrome();
}

async function pollState() {
  if (offlineMode) return;
  try {
    const res = await fetch('/api/state?branch=' + ui.branch, { signal: AbortSignal.timeout(4000) });
    if (res.status === 404 && ui.branch === 'fork') {
      ui.branch = 'main';
      setTimeout(pollState, 100);
      return;
    }
    if (!res.ok) throw Error('HTTP ' + res.status);
    livePayload = await res.json();
    $('status-dot').className = 'live';
    $('status-text').textContent = `${fmtYears(livePayload.frame.tYears)} · ${fmtRegime(livePayload.frame.regime)}`;
    updateChrome();
  } catch {
    $('status-dot').className = 'down';
    $('status-text').textContent = 'Reconnecting';
  }
  setTimeout(pollState, 750);
}

function currentState() { return livePayload?.state || null; }

function updateLegend() {
  const el = $('legend');
  if (ui.view === 'galaxy') {
    el.innerHTML = ui.lens === 'aevum'
      ? `<span class="lg-item"><i class="lg-sw round" style="background:${PAL.teal}"></i>Detected live</span>
         <span class="lg-item"><i class="lg-sw" style="background:${PAL.ochreSoft};border-color:${PAL.ochre};transform:rotate(45deg)"></i>Trace only</span>
         <span class="lg-item"><i class="lg-sw round" style="background:#ddd6c6"></i>Unobservable</span>
         <span class="lg-item"><i class="lg-sw round" style="background:${PAL.danger}"></i>SN core</span>`
      : `<span class="lg-item"><i class="lg-sw round" style="background:${PAL.ochre}"></i>RAF/early</span>
         <span class="lg-item"><i class="lg-sw round" style="background:${PAL.teal}"></i>Coop/pred</span>
         <span class="lg-item"><i class="lg-sw round" style="background:${PAL.ink}"></i>Off-world</span>
         <span class="lg-item"><i class="lg-sw round" style="background:${PAL.danger}"></i>SN hazard</span>`;
  } else if (ui.view === 'basin') {
    el.innerHTML = `<span class="lg-item"><i class="lg-sw round" style="background:${PAL.teal}"></i>Cooperator</span>
       <span class="lg-item"><i class="lg-sw" style="background:#fff;border-color:${PAL.danger};transform:rotate(45deg)"></i>Cheater</span>
       <span class="lg-item"><i class="lg-sw round" style="background:${PAL.ochre}"></i>Predictor</span>
       <span class="lg-item"><i class="lg-sw" style="background:${PAL.danger}"></i>Pass barrier</span>`;
  } else {
    el.innerHTML = `<span class="lg-item"><i class="lg-sw" style="background:${PAL.ochreSoft};border-color:${PAL.ochre}"></i>Food</span>
       <span class="lg-item"><i class="lg-sw round" style="background:${PAL.teal}"></i>Closed RAF / coop</span>
       <span class="lg-item"><i class="lg-sw" style="background:#fff;border-color:${PAL.danger};transform:rotate(45deg)"></i>Cheater</span>`;
  }
}

function updateChrome() {
  const s = currentState();
  if (!s) return;
  const fw = s.wells[s.focal.wellId];
  if (offlineMode) {
    $('status-dot').className = 'live';
    $('status-text').textContent = `${fmtYears(s.tYears)} · Local`;
  }
  $('stage-title').textContent =
    ui.view === 'galaxy'
      ? `Galaxy Annulus · 2–16 kpc (${s.branch})`
      : ui.view === 'basin'
        ? `Basin · Well W${fw.id} (${fw.rKpc.toFixed(1)} kpc)`
        : `Closure & Social Graph · Well W${fw.id}`;
  $('stage-sub').textContent =
    ui.view === 'galaxy'
      ? `${fmtRegime(s.regime)} · T = ${s.cosmos.Tcmb >= 100 ? Math.round(s.cosmos.Tcmb).toLocaleString() : s.cosmos.Tcmb.toFixed(2)} K · ${s.activity.occupiedWells} occupied`
      : ui.view === 'basin'
        ? `${TIER_NAMES[fw.tier]} · pop ${fw.pop} · N_eff ${fw.Neff} · K ${fw.knowledge.toFixed(1)}`
        : `${s.focal.grid.barrierOpen ? 'Corridor open' : 'Pass severed'} · b/c ${s.activity.bcRatio.toFixed(1)} vs ${s.activity.bcNeed.toFixed(1)}`;

  $('basin-layer').hidden = ui.view !== 'basin';
  $('btn-relay-mode').hidden = ui.view !== 'galaxy' || (!s.unlocked.offworld && !ui.showAll);
  $('btn-relay-mode').classList.toggle('active', ui.relayMode);
  $('mini-wrap').hidden = ui.view === 'galaxy';

  $('btn-play').textContent = livePayload.paused ? 'Play' : 'Pause';
  $('btn-speed').textContent = (livePayload.speed || 1) + '×';
  $('drift-val').textContent = (s.focal.driftErr || 0).toFixed(3);
  updateLegend();

  renderLadder($('ladder'), livePayload.history, livePayload.otherHistory, ui.metric, s.tick, async (tick) => {
    const res = await apiPost('/api/fork', { fromBranch: ui.branch, tick });
    if (res.receipt) {
      ui.branch = 'fork';
      toast(`Forked from t=${tick}`);
      lastSidebarKey = '';
    }
  });

  renderSidebar(s, livePayload.record);
}

function sliderHtml(id, label, val, min, max, step, fmt = (v) => v) {
  return `<div class="ctrl">
    <div class="ctrl-row"><span>${label}</span><b id="lbl-${id}">${fmt(val)}</b></div>
    <input type="range" id="rng-${id}" min="${min}" max="${max}" step="${step}" value="${val}">
  </div>`;
}

function barHtml(label, cur, thresh, ratio, ok) {
  const pct = Math.min(100, Math.max(2, ratio * 50));
  return `<div class="bar-wrap">
    <div class="bar-lbl"><span>${label}</span><span>${cur} / ${thresh}</span></div>
    <div class="bar"><i class="${ok ? '' : 'bad'}" style="width:${pct}%"></i><em style="left:50%" title="Threshold"></em></div>
  </div>`;
}

function renderSidebar(s, record) {
  // Throttle DOM rewrites while dragging sliders; rebuild when structural key changes.
  const activeEl = document.activeElement;
  if (activeEl && activeEl.tagName === 'INPUT' && activeEl.closest('#sidebar')) return;

  const u = s.unlocked;
  const fw = s.wells[s.focal.wellId];
  const a = s.activity;
  const show = (k) => ui.showAll || Boolean(u[k]);
  const key = JSON.stringify([
    ui.branch, ui.lens, ui.showAll, ui.selectedWell, ui.selectedCell, ui.quizRevealedFor,
    s.tick >> 0, u, s.focal.wellId, s.focal.grid.barrierOpen, s.focal.scrambledCues, s.params.loudMode,
    s.inFlight.length,
  ]);
  if (key === lastSidebarKey) return;
  lastSidebarKey = key;

  const parts = [];

  // 1. Core compact status readout.
  parts.push(`<div class="card">
    <div class="card-hd">
      <span class="card-title">State · t = ${s.tick}</span>
      <span class="branch-tag ${ui.branch}">${ui.branch === 'fork' ? 'Fork' : 'Main'}${livePayload.otherHistory?.length ? ' · Switch' : ''}</span>
    </div>
    <div class="metrics">
      <div class="kv"><label>Cosmic age</label><span>${fmtYears(s.tYears)}</span></div>
      <div class="kv"><label>T_cmb</label><span>${s.cosmos.Tcmb >= 100 ? Math.round(s.cosmos.Tcmb).toLocaleString() : s.cosmos.Tcmb.toFixed(2)} K</span></div>
      <div class="kv"><label>Max tier</label><span>${a.maxTier} · ${TIER_NAMES[a.maxTier]}</span></div>
      <div class="kv"><label>Occupied</label><span>${a.occupiedWells} / ${s.wells.length}</span></div>
    </div>
    <div class="row">
      ${livePayload.otherHistory?.length || ui.branch === 'fork'
        ? `<button id="btn-switch-branch">View ${ui.branch === 'main' ? 'fork' : 'main'}</button>`
        : ''}
      <button id="btn-toggle-all" class="ghost" style="flex:none">${ui.showAll ? 'Auto-hide' : 'Show all controls'}</button>
    </div>
  </div>`);

  // 2. Aevum Record lens (Signor-Lipps + Nicky Case "Place Your Bets!").
  if (ui.lens === 'aevum' && record) {
    const q = record.quiz;
    parts.push(`<div class="card warn-card">
      <div class="card-hd"><span class="card-title">Aevum Record</span><span class="badge ochre">${record.opaqueCmb ? 'CMB fog' : `r≤${record.horizonKpc} kpc`}</span></div>
      <div class="metrics">
        <div class="kv"><label>Preserved</label><span>${record.preservedCount}</span></div>
        <div class="kv"><label>Dropped</label><span>${record.droppedCount}</span></div>
        <div class="kv"><label>Extinct seen</label><span>${record.visibleExtinctions} / ${record.trueExtinctions}</span></div>
        <div class="kv"><label>Silent alive</label><span>${record.silentAlive}</span></div>
      </div>
      ${q ? `<hr style="border:0;border-top:1px solid var(--rule);margin:8px 0">
        <p class="note"><b>Place a bet:</b> Well W${q.wellId} (${q.distKpc} kpc) shows ${q.fossilTrace ? 'a fossil trace' : 'no trace'} and signal ${q.signalStrength}. What is it really?</p>
        <div class="row">
          <button data-guess="active">Active</button>
          <button data-guess="living">Living</button>
          <button data-guess="extinct">Extinct</button>
        </div>
        ${ui.quizRevealedFor === q.wellId ? `<p class="note" style="margin-top:6px"><b>True state:</b> ${q.trueAnswer}. ${ui.quizGuess === q.trueAnswer ? 'Correct.' : 'Bias fooled the guess.'}</p>` : ''}` : ''}
    </div>`);
  }

  // 3. Selected Well / Cell inspector.
  if (ui.selectedWell !== null && ui.view === 'galaxy') {
    const sw = s.wells[ui.selectedWell];
    const obs = ui.lens === 'aevum' && record ? record.visibleWells[sw.id] : null;
    parts.push(`<div class="card">
      <div class="card-hd"><span class="card-title">Well W${sw.id} · ${sw.rKpc} kpc</span><span class="badge ok">${obs && !obs.detectedLive ? obs.apparentStatus : TIER_NAMES[sw.tier]}</span></div>
      ${obs && !obs.detectedLive
        ? `<p class="note">${obs.reason || `Last seen t=${obs.lastSeenTick ?? 'never'}. Signal ${obs.signalStrength}.`}</p>`
        : `<div class="metrics">
            <div class="kv"><label>Metallicity Z</label><span>${sw.Z.toFixed(3)}</span></div>
            <div class="kv"><label>Temp</label><span>${Math.round(sw.temp)} K</span></div>
            <div class="kv"><label>Pop / K</label><span>${sw.pop} / ${sw.knowledge.toFixed(1)}</span></div>
            <div class="kv"><label>Sem. S</label><span>${sw.semInfo.toFixed(3)}</span></div>
          </div>`}
      <div class="row">
        <button id="btn-focus-well">Open Basin</button>
        ${sw.tier >= 3 ? `<button id="btn-start-relay">Relay from W${sw.id}</button>` : ''}
      </div>
    </div>`);
  }

  // 4. Always-visible Expansion & GHZ controls (the only knobs at t = 0!).
  parts.push(`<div class="card gate">
    <div class="card-hd"><span class="card-title">Expansion & GHZ</span><span class="badge ${u.stars ? 'ok' : ''}">${u.stars ? 'Stars lit' : 'Cooling'}</span></div>
    ${sliderHtml('expansionScale', 'Expansion rate', s.params.expansionScale, 0.5, 2.0, 0.05, (v) => v.toFixed(2) + '×')}
    ${sliderHtml('snHazard', 'SN sterilization', s.params.snHazard, 0.0, 2.5, 0.1, (v) => v.toFixed(1) + '×')}
    ${sliderHtml('zYield', 'Metallicity yield', s.params.zYield, 0.3, 2.2, 0.1, (v) => v.toFixed(1) + '×')}
  </div>`);

  // Progressive disclosure cards unlocked by live state transitions!
  if (show('chemistry')) {
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">RAF Closure</span><span class="badge ${fw.rafClosed ? 'ok' : ''}">${fw.rafSize} rx</span></div>
      ${sliderHtml('foodFlux', 'Gradient / food flux', s.params.foodFlux, 0.3, 2.0, 0.05, (v) => v.toFixed(2) + '×')}
    </div>`);
  }
  if (show('replication')) {
    const errOk = a.meanErrRatio <= 1.0;
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">Eigen Threshold</span><span class="badge ${errOk ? 'ok' : 'bad'}">${errOk ? 'Stable' : 'Catastrophe'}</span></div>
      ${barHtml('Lμ / ln σ', a.meanErrRatio.toFixed(2), '1.00', a.meanErrRatio, errOk)}
      ${sliderHtml('mutRate', 'Mutation rate μ', s.params.mutRate, 0.008, 0.25, 0.005, (v) => Number(v).toFixed(3))}
    </div>`);
  }
  if (show('cooperation')) {
    const cOk = a.bcRatio > a.bcNeed;
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">Cooperation · Nowak</span><span class="badge ${cOk ? 'ok' : 'bad'}">${(a.coopFrac * 100).toFixed(0)}% coop</span></div>
      ${barHtml('b/c vs min(k,1/w,…)', a.bcRatio.toFixed(2), a.bcNeed.toFixed(2), a.bcRatio / Math.max(0.1, a.bcNeed), cOk)}
      ${sliderHtml('coopBenefit', 'Benefit / cost (b/c)', s.params.coopBenefit, 0.8, 5.0, 0.1, (v) => Number(v).toFixed(1))}
      ${sliderHtml('graphDegree', 'Neighbor degree k', s.params.graphDegree, 1.2, 6.0, 0.2, (v) => Number(v).toFixed(1))}
      <div class="row"><button id="btn-barrier" class="${s.focal.grid.barrierOpen ? '' : 'warn'}">${s.focal.grid.barrierOpen ? 'Sever basin pass' : 'Open basin pass'}</button></div>
    </div>`);
  }
  if (show('prediction')) {
    const pOk = a.infoGain > s.params.memUpkeep * 0.45;
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">Semantic Info · S</span><span class="badge ${fw.semInfo > 0 ? 'ok' : 'bad'}">${fw.semInfo.toFixed(3)}</span></div>
      ${barHtml('I(C;E) vs upkeep', a.infoGain.toFixed(2), (s.params.memUpkeep * 0.45).toFixed(2), a.infoGain / Math.max(0.01, s.params.memUpkeep * 0.45), pOk)}
      ${sliderHtml('noiseRho', 'Predictability ρ', s.params.noiseRho, 0.0, 0.96, 0.04, (v) => Number(v).toFixed(2))}
      <div class="row">
        <button id="btn-scramble" class="${s.focal.scrambledCues ? 'warn' : ''}">${s.focal.scrambledCues ? 'Restore cues' : 'Scramble cues'}</button>
        <button id="btn-fork-scramble">Fork + scramble</button>
      </div>
    </div>`);
  }
  if (show('culture')) {
    const kOk = a.Neff >= a.Nc;
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">Collective Brain</span><span class="badge ${kOk ? 'ok' : 'bad'}">K ${fw.knowledge.toFixed(1)}</span></div>
      ${barHtml('N_eff vs N_c', a.Neff, a.Nc, a.Neff / Math.max(1, a.Nc), kOk)}
      ${sliderHtml('socNoise', 'Copy error μ_soc', s.params.socNoise, 0.05, 0.75, 0.02, (v) => Number(v).toFixed(2))}
    </div>`);
  }
  if (show('offworld')) {
    const oOk = a.percolationRatio >= 1;
    parts.push(`<div class="card gate">
      <div class="card-hd"><span class="card-title">Percolation · Landis</span><span class="badge ${oOk ? 'ok' : 'ochre'}">P/Pc ${a.percolationRatio}</span></div>
      ${barHtml('Launch prob P', (s.params.loudMode ? Math.min(0.96, s.params.launchPolicy + 0.26) : s.params.launchPolicy).toFixed(2), '0.48', a.percolationRatio, oOk)}
      ${sliderHtml('launchPolicy', 'Continuation P', s.params.launchPolicy, 0.1, 0.95, 0.05, (v) => Number(v).toFixed(2))}
      <div class="row">
        <button id="btn-loud" class="${s.params.loudMode ? 'active' : ''}">${s.params.loudMode ? 'Policy: Loud' : 'Policy: Quiet'}</button>
        <button id="btn-relay-sb">Relay (${s.inFlight.length})</button>
      </div>
    </div>`);
  }

  // Recent event log (concise telemetry).
  if (s.events.length) {
    parts.push(`<div class="card">
      <div class="card-hd"><span class="card-title">Log</span><span class="badge">${s.events.length}</span></div>
      <div class="ev-list">${s.events.slice(-6).reverse().map((e) => `<div class="ev-item"><span>t=${e.tick}</span><b>${e.label}</b></div>`).join('')}</div>
    </div>`);
  }

  $('sidebar').innerHTML = parts.join('');
  bindSidebarEvents(s);
}

function bindSidebarEvents(s) {
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('btn-toggle-all', () => { ui.showAll = !ui.showAll; lastSidebarKey = ''; updateChrome(); });
  on('btn-switch-branch', () => { ui.branch = ui.branch === 'main' ? 'fork' : 'main'; lastSidebarKey = ''; pollState(); if (offlineMode) syncOfflinePayload(); });
  on('btn-focus-well', async () => {
    await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: ui.selectedWell });
    ui.view = 'basin';
    updateViewTabs();
    toast(`Focused W${ui.selectedWell}`);
  });
  on('btn-start-relay', () => {
    ui.relayMode = true;
    ui.relayFrom = ui.selectedWell;
    toast(`Click a destination well from W${ui.relayFrom}`);
    updateChrome();
  });
  on('btn-barrier', () => apiPost('/api/intervene', { branch: ui.branch, kind: 'barrier' }));
  on('btn-scramble', () => apiPost('/api/intervene', { branch: ui.branch, kind: 'scramble' }));
  on('btn-fork-scramble', async () => {
    const r = await apiPost('/api/fork', { fromBranch: ui.branch, kind: 'scramble', params: { scrambled: true } });
    if (r.receipt) { ui.branch = 'fork'; toast('Forked with scrambled cues'); lastSidebarKey = ''; }
  });
  on('btn-loud', () => apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { loudMode: !s.params.loudMode } }));
  on('btn-relay-sb', () => {
    ui.view = 'galaxy';
    ui.relayMode = true;
    ui.relayFrom = s.focal.wellId;
    updateViewTabs();
    toast(`Click a target well from W${ui.relayFrom}`);
  });

  document.querySelectorAll('[data-guess]').forEach((b) => {
    b.onclick = () => {
      ui.quizGuess = b.dataset.guess;
      ui.quizRevealedFor = livePayload.record.quiz?.wellId;
      lastSidebarKey = '';
      updateChrome();
    };
  });

  document.querySelectorAll('#sidebar input[type="range"]').forEach((inp) => {
    const paramKey = inp.id.replace('rng-', '');
    inp.oninput = () => {
      const lbl = $('lbl-' + paramKey);
      if (lbl) lbl.textContent = inp.value;
    };
    inp.onchange = async () => {
      await apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { [paramKey]: Number(inp.value) } });
      toast(`${paramKey} = ${inp.value}`);
    };
  });
}

function updateViewTabs() {
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === ui.view));
  cam.zoom = 1; cam.panX = 0; cam.panY = 0;
  lastSidebarKey = '';
  updateChrome();
}

// ---------- Canvas sizing & loop ----------
const stage = $('stage');
const ctx = stage.getContext('2d');
function resizeStage() {
  const wrap = $('stage-wrap');
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  stage.width = Math.max(1, Math.round(w * dpr));
  stage.height = Math.max(1, Math.round(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeStage);
resizeStage();

function frameLoop(ts) {
  const nowSec = ts / 1000;
  const s = currentState();
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  if (s && W > 0 && H > 0) {
    if (ui.view === 'galaxy') hitList = renderGalaxy(ctx, W, H, s, livePayload.record, cam, ui, nowSec);
    else if (ui.view === 'basin') hitList = renderBasin(ctx, W, H, s, cam, ui, nowSec);
    else hitList = renderNetwork(ctx, W, H, s, nowSec);

    if (ui.view !== 'galaxy') {
      miniHits = renderMiniGalaxy($('mini'), s, livePayload.record, ui.lens);
    }
  }
  requestAnimationFrame(frameLoop);
}

// Pointer drag / zoom / click-to-focus / click-to-route.
stage.onwheel = (e) => {
  e.preventDefault();
  cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0012), 0.65, 3.8);
};
stage.onpointerdown = (e) => {
  stage.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, px: cam.panX, py: cam.panY };
};
stage.onpointermove = (e) => {
  const rect = stage.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  ui.pointer = { x, y };
  if (drag) {
    cam.panX = drag.px + (e.clientX - drag.x);
    cam.panY = drag.py + (e.clientY - drag.y);
    $('hover-tip').hidden = true;
    return;
  }
  const hit = hitList.find((h) => Math.hypot(h.x - x, h.y - y) <= h.r);
  const tip = $('hover-tip');
  const s = currentState();
  if (hit && s) {
    if (hit.kind === 'well') {
      const w = s.wells[hit.id];
      const obs = ui.lens === 'aevum' ? livePayload.record?.visibleWells[w.id] : null;
      tip.textContent = obs && !obs.detectedLive
        ? `W${w.id} · ${w.rKpc} kpc · ${obs.apparentStatus}`
        : `W${w.id} · ${w.rKpc} kpc · ${TIER_NAMES[w.tier]} · Z=${w.Z.toFixed(2)}`;
    } else if (hit.kind === 'comp') {
      const c = s.focal.compartments.find((a) => a.id === hit.id);
      tip.textContent = c ? `${c.coop ? 'Coop' : 'Cheater'} · N=${c.N} · L=${c.L.toFixed(1)} · mem=${c.memBits}` : '';
    } else {
      const g = s.focal.grid;
      tip.textContent = `Cell ${hit.id} · z=${g.z[hit.id]} · moist=${g.moist[hit.id].toFixed(2)} · food=${g.food[hit.id].toFixed(2)}`;
    }
    tip.style.left = Math.min(innerWidth - 220, e.clientX + 12) + 'px';
    tip.style.top = (e.clientY - 26) + 'px';
    tip.hidden = false;
  } else {
    tip.hidden = true;
  }
};
stage.onpointerup = async (e) => {
  if (!drag) return;
  const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  drag = null;
  if (moved > 5) return;
  const rect = stage.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const hit = hitList.find((h) => Math.hypot(h.x - x, h.y - y) <= h.r);
  if (!hit) { ui.selectedWell = null; ui.selectedCell = null; ui.relayMode = false; ui.relayFrom = null; lastSidebarKey = ''; updateChrome(); return; }

  if (hit.kind === 'well') {
    if ((ui.relayMode || e.shiftKey) && ui.relayFrom !== null && ui.relayFrom !== hit.id) {
      const res = await apiPost('/api/intervene', { branch: ui.branch, kind: 'relay', params: { from: ui.relayFrom, to: hit.id } });
      toast(res.error || `Queued relay W${ui.relayFrom} → W${hit.id} (${res.id})`);
      ui.relayMode = false;
      ui.relayFrom = null;
      return;
    }
    ui.selectedWell = hit.id;
    lastSidebarKey = '';
    updateChrome();
  } else if (hit.kind === 'cell' || hit.kind === 'comp') {
    ui.selectedCell = hit.cell ?? hit.id;
    lastSidebarKey = '';
    updateChrome();
  }
};
stage.onpointerleave = () => { $('hover-tip').hidden = true; };

$('mini').onclick = async (e) => {
  const rect = $('mini').getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const pick = miniHits.map((h) => ({ ...h, d: Math.hypot(h.x - x, h.y - y) })).sort((a, b) => a.d - b.d)[0];
  if (pick && pick.d < 12) {
    await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: pick.id });
    toast(`Focused W${pick.id}`);
  }
};

// Top & bottom buttons.
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { ui.view = b.dataset.view; updateViewTabs(); }; });
document.querySelectorAll('[data-lens]').forEach((b) => {
  b.onclick = () => {
    ui.lens = b.dataset.lens;
    document.querySelectorAll('[data-lens]').forEach((x) => x.classList.toggle('active', x.dataset.lens === ui.lens));
    lastSidebarKey = '';
    updateChrome();
  };
});
document.querySelectorAll('[data-metric]').forEach((b) => {
  b.onclick = () => {
    ui.metric = b.dataset.metric;
    document.querySelectorAll('[data-metric]').forEach((x) => x.classList.toggle('active', x.dataset.metric === ui.metric));
    updateChrome();
  };
});
$('basin-layer').onchange = (e) => { ui.basinLayer = e.target.value; };
$('btn-relay-mode').onclick = () => {
  const s = currentState();
  ui.relayMode = !ui.relayMode;
  ui.relayFrom = ui.relayMode ? (ui.selectedWell ?? s?.focal.wellId ?? null) : null;
  if (ui.relayMode) toast(`Click destination well from W${ui.relayFrom}`);
  updateChrome();
};
$('z-in').onclick = () => { cam.zoom = Math.min(3.8, cam.zoom * 1.25); };
$('z-out').onclick = () => { cam.zoom = Math.max(0.65, cam.zoom / 1.25); };
$('z-fit').onclick = () => { cam.zoom = 1; cam.panX = 0; cam.panY = 0; };
$('btn-play').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'pause', params: { paused: !livePayload?.paused } });
$('btn-step').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'step' });
$('btn-speed').onclick = () => {
  const next = { 1: 4, 4: 16, 16: 1 }[livePayload?.speed || 1] || 1;
  apiPost('/api/intervene', { branch: ui.branch, kind: 'speed', params: { speed: next } });
};
$('btn-reset').onclick = async () => {
  await apiPost('/api/reset', { seed: 814 });
  ui.branch = 'main';
  ui.selectedWell = null;
  ui.selectedCell = null;
  lastSidebarKey = '';
  toast('Reset to t = 0');
};
$('btn-ff').onclick = async () => {
  const r = await apiPost('/api/intervene', { branch: ui.branch, kind: 'fastforward', params: { ticks: 35 } });
  toast(r.id ? `Queued +35 ticks (${r.id})` : 'Stepping');
};
$('btn-fork').onclick = async () => {
  const r = await apiPost('/api/fork', { fromBranch: ui.branch });
  if (r.receipt) { ui.branch = 'fork'; lastSidebarKey = ''; toast(`Forked at t=${r.receipt.fromTick}`); }
};
$('btn-csv').onclick = () => {
  if (offlineMode) {
    const s = currentState();
    const h = livePayload.history;
    const blob = new Blob([[csvHeader(), ...h.map((f) => csvRow(s, f))].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'aeviternity.csv'; a.click();
    return;
  }
  location.href = '/api/csv?branch=' + ui.branch;
};
$('dlg-close').onclick = () => $('dlg').close();

// Model & Limits dialog (single concise honest note + real academic references).
$('btn-model').onclick = () => {
  $('dlg-body').innerHTML = `<h2>Model &amp; Limits</h2>
  <p>Aeviternity is a stylized coupled-systems simulation grounded in published inequalities—not literal astrophysics, real abiogenesis, or a sentience meter. One deterministic checkpoint advances from cosmic cooling through interstellar percolation, with no hardcoded transition dates. Every threshold is reversible.</p>
  <table>
    <tr><th>Gate</th><th>Rule</th><th>Source</th></tr>
    <tr><td>GHZ annulus</td><td>Inner supernova sterilization vs. outer metallicity floor (Z ≥ 0.09)</td><td>Lineweaver et al. (2004)</td></tr>
    <tr><td>Proto-metabolism</td><td>Maximal RAF closed reaction subset from food set {F0, F1}</td><td>Kauffman; Hordijk &amp; Steel; Dittrich COT</td></tr>
    <tr><td>Replication</td><td>L·μ &lt; ln σ; exceeding triggers error catastrophe</td><td>Eigen &amp; Schuster</td></tr>
    <tr><td>Cooperation</td><td>b/c &gt; min(k, 1/w, 1 + n/m); cheaters invade when violated</td><td>Nowak (2006); Szathmáry (2015)</td></tr>
    <tr><td>Semantic info S</td><td>Online prediction gain; scramble cues to measure survival drop</td><td>Donaldson-Matasci (2010); Kolchinsky &amp; Wolpert (2018)</td></tr>
    <tr><td>Culture &amp; archive</td><td>Henrich N_eff vs. N_c decay; Signor–Lipps &amp; horizon bias</td><td>Henrich; Boyd &amp; Richerson; Signor &amp; Lipps</td></tr>
    <tr><td>Interstellar</td><td>Light-cone delay + Landis continuation P vs. P_c + loud/quiet</td><td>Landis (1993); Hanson et al. (2021)</td></tr>
    <tr><td>Multiscale clock</td><td>Focal micro basin + Equation-Free coarse background with drift check</td><td>Kevrekidis &amp; Gear</td></tr>
  </table>`;
  $('dlg').showModal();
};

// Operations & Parallel Batch Study dialog.
async function openOps() {
  let stHtml = '<p class="note">Offline browser session.</p>';
  if (!offlineMode) {
    try {
      const st = await (await fetch('/api/status')).json();
      stHtml = `<div class="metrics">
        <div class="kv"><label>API replica</label><span>${st.replica}</span></div>
        <div class="kv"><label>Study queue</label><span>${st.studyQueue}</span></div>
        <div class="kv"><label>Main worker</label><span>${st.main.worker} (t=${st.main.tick})</span></div>
        <div class="kv"><label>Fork worker</label><span>${st.fork ? `${st.fork.worker} (t=${st.fork.tick})` : 'none'}</span></div>
      </div>`;
    } catch { stHtml = '<p class="note">Status unavailable.</p>'; }
  }
  $('dlg-body').innerHTML = `<h2>Operations &amp; Workers</h2>${stHtml}
    <h3>Batch counterfactual study</h3>
    <p>Queues 24 seeds × 3 treatments (72 jobs) across the Redis worker pool so additional engine replicas accelerate completion.</p>
    <div class="row"><button id="dlg-run-study" class="accent">Launch 24×3 study</button></div>
    <div id="dlg-study-out"></div>`;
  $('dlg-run-study').onclick = launchStudy;
  if (ui.activeStudyId) renderStudyStatus(ui.activeStudyId);
  $('dlg').showModal();
}
$('btn-ops').onclick = openOps;
$('status-pill').onclick = openOps;

async function launchStudy() {
  if (offlineMode) { toast('Studies require Kubernetes workers'); return; }
  const r = await apiPost('/api/study', { seed: 814, count: 24, ticks: 75 });
  if (r.id) {
    ui.activeStudyId = r.id;
    toast(`Queued study ${r.id} (${r.total} jobs)`);
    if (!$('dlg').open) openOps();
    renderStudyStatus(r.id);
  }
}
$('btn-study').onclick = launchStudy;

async function renderStudyStatus(id) {
  clearTimeout(ui.studyPoll);
  const out = $('dlg-study-out');
  if (!out) return;
  try {
    const st = await (await fetch('/api/studies/' + id)).json();
    const avg = (tr, k) => {
      const rows = st.results.filter((r) => r.treatment === tr);
      return rows.length ? (rows.reduce((a, b) => a + b[k], 0) / rows.length).toFixed(2) : '—';
    };
    const workers = new Set(st.results.map((r) => r.worker)).size;
    out.innerHTML = `<p class="note">Study <code>${st.id}</code>: ${st.done} / ${st.total} done across ${workers} worker(s).</p>
      <div class="study-bars">
        <div class="study-col"><b>Control</b><div class="val">${avg('control', 'occupiedWells')}</div><small>avg wells · S=${avg('control', 'semInfo')}</small></div>
        <div class="study-col"><b>Pass severed</b><div class="val">${avg('pass_severed', 'Neff')}</div><small>avg N_eff · K=${avg('pass_severed', 'knowledge')}</small></div>
        <div class="study-col"><b>Cues scrambled</b><div class="val">${avg('cues_scrambled', 'semInfo')}</div><small>avg S · wells=${avg('cues_scrambled', 'occupiedWells')}</small></div>
      </div>`;
    if (st.done < st.total) ui.studyPoll = setTimeout(() => renderStudyStatus(id), 800);
  } catch {}
}

document.addEventListener('keydown', (e) => {
  if ($('dlg').open || e.target.matches('input,select')) return;
  if (e.code === 'Space') { e.preventDefault(); $('btn-play').click(); }
  if (e.key === '1') { ui.view = 'galaxy'; updateViewTabs(); }
  if (e.key === '2') { ui.view = 'basin'; updateViewTabs(); }
  if (e.key === '3') { ui.view = 'network'; updateViewTabs(); }
});

if (offlineMode) {
  offlineState = createState(814, {}, 'main');
  offlineHist = [summarize(offlineState)];
  syncOfflinePayload();
  setInterval(() => {
    if (offlinePaused) return;
    for (let i = 0; i < offlineSpeed; i++) {
      offlineHist.push(stepSystem(offlineState));
      if (offlineFork) offlineForkHist.push(stepSystem(offlineFork));
    }
    syncOfflinePayload();
  }, 1400);
} else {
  pollState();
}
requestAnimationFrame(frameLoop);
