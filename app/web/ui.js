// Ultra-clean full-bleed controller for Aeviternity 2.1.
// Zero sidebar clutter by default; all controls, graphs, RAF/coop diagram, study,
// ops, CSV, and model notes live inside the collapsible Lab drawer.
const $ = (id) => document.getElementById(id);
const offlineMode = location.protocol === 'file:';

const REGIME_WORDS = {
  expansion: 'Cooling',
  enrichment: 'First Stars',
  prebiotic: 'Young Worlds',
  raf_closure: 'Tidepool Chemistry',
  replication: 'Early Life',
  cooperation: 'Cooperation',
  prediction: 'Prediction',
  culture: 'Settlements',
  interstellar: 'Starfaring',
};

const ui = {
  view: 'galaxy', // galaxy | basin
  lens: 'true',   // true | aevum
  branch: 'main', // main | fork
  labOpen: false,
  labTab: 'controls',
  metric: 'maxTier',
  hoveredWell: null,
  dragRelayFrom: null,
  relayFrom: null,
  pointer: null,
  quizGuess: null,
  quizRevealedFor: null,
  activeStudyId: null,
  studyPoll: null,
  lastRegime: null,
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
let drag = null;
let toastTimer = null;
let labKey = '';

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
      (ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist).push(stepSystem(target));
    } else if (body.kind === 'fastforward') {
      const target = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
      const hist = ui.branch === 'fork' && offlineFork ? offlineForkHist : offlineHist;
      for (let i = 0; i < (body.params?.ticks || 35); i++) hist.push(stepSystem(target));
    } else {
      const target = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
      applyCommand(target, body);
      refreshSummary(target);
    }
    syncOffline();
    return { id: 'local', status: 'applied' };
  }
  if (path === '/api/fork') {
    offlineFork = JSON.parse(JSON.stringify(offlineState));
    offlineFork.branch = 'fork';
    if (body.kind) { applyCommand(offlineFork, { kind: body.kind, params: body.params }); refreshSummary(offlineFork); }
    offlineForkHist = [summarize(offlineFork)];
    ui.branch = 'fork';
    syncOffline();
    return { receipt: { id: 'local-fork', status: 'forked', fromTick: offlineFork.tick } };
  }
  if (path === '/api/reset') {
    offlineState = createState(body.seed || 814, {}, 'main');
    offlineHist = [summarize(offlineState)];
    offlineFork = null;
    offlineForkHist = [];
    ui.branch = 'main';
    ui.view = 'galaxy';
    syncOffline();
    return { status: 'reset' };
  }
  return { error: 'Batch studies run on the cluster workers' };
}

function syncOffline() {
  const s = ui.branch === 'fork' && offlineFork ? offlineFork : offlineState;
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
    updateHud();
  } catch {
    $('conn-dot').className = 'dot down';
  }
  setTimeout(pollState, 750);
}

function updateHud() {
  const s = livePayload?.state;
  if (!s) return;

  // Gentle transition toast when crossing into a new physical regime!
  if (ui.lastRegime && ui.lastRegime !== s.regime) {
    toast(REGIME_WORDS[s.regime] || s.regime);
  }
  ui.lastRegime = s.regime;

  const fw = s.wells[s.focal.wellId];
  $('btn-back').hidden = ui.view !== 'basin';
  $('title-name').textContent = ui.view === 'basin' ? `World W${fw.id}` : 'Aeviternity';
  $('title-meta').textContent = `${fmtYears(s.tYears)} · ${REGIME_WORDS[s.regime] || s.regime}`;

  const hasFork = ui.branch === 'fork' || (livePayload.otherHistory && livePayload.otherHistory.length > 0);
  $('btn-branch').hidden = !hasFork;
  $('btn-branch').textContent = ui.branch === 'fork' ? 'Fork' : 'Main';
  $('btn-branch').classList.toggle('active', ui.branch === 'fork');

  $('btn-lens').classList.toggle('active', ui.lens === 'aevum');
  $('btn-lab').classList.toggle('active', ui.labOpen);

  $('btn-play').textContent = livePayload.paused ? '▶' : 'Ⅱ';
  $('btn-speed').textContent = (livePayload.speed || 1) + '×';

  updateBetCard(s, livePayload.record);
  if (ui.labOpen) renderLab(s, livePayload.record);
}

function updateBetCard(s, rec) {
  const el = $('bet-card');
  if (ui.lens !== 'aevum' || !rec || ui.labOpen) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const q = rec.quiz;
  el.innerHTML = `<h4>Observer Lens</h4>
    <p>${rec.opaqueCmb ? 'Plasma is opaque before recombination.' : `${rec.preservedCount} traces kept · ${rec.droppedCount} lost · ${rec.silentAlive} silent worlds.`}</p>
    ${q ? `<p>W${q.wellId} (${q.distKpc} kpc): ${q.fossilTrace ? 'fossil glint' : 'no trace'}. Real status?</p>
      <div class="row">
        <button data-g="active">Active</button>
        <button data-g="living">Living</button>
        <button data-g="extinct">Extinct</button>
      </div>
      ${ui.quizRevealedFor === q.wellId ? `<p style="margin-top:6px;color:var(--gold)">Actual: <b>${q.trueAnswer}</b>${ui.quizGuess === q.trueAnswer ? ' — nailed it.' : ' — horizon fooled you.'}</p>` : ''}` : ''}`;
  el.querySelectorAll('[data-g]').forEach((b) => {
    b.onclick = () => {
      ui.quizGuess = b.dataset.g;
      ui.quizRevealedFor = q.wellId;
      updateBetCard(s, rec);
    };
  });
}

function sliderRow(key, label, val, min, max, step, fmt) {
  return `<div class="ctrl"><div class="ctrl-row"><span>${label}</span><b id="lv-${key}">${fmt(val)}</b></div><input type="range" id="li-${key}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
}

function barRow(ratio, bad) {
  return `<div class="bar"><i class="${bad ? 'bad' : ''}" style="width:${Math.min(100, Math.max(2, ratio * 50))}%"></i><em></em></div>`;
}

function renderLab(s, rec) {
  const active = document.activeElement;
  if (active && active.tagName === 'INPUT' && active.closest('#lab-drawer')) return;
  const key = JSON.stringify([ui.labTab, ui.branch, ui.metric, s.tick, s.focal.wellId, s.focal.grid.barrierOpen, s.focal.scrambledCues, s.params.loudMode, ui.activeStudyId]);
  if (key === labKey && ui.labTab !== 'ops') return;
  labKey = key;

  const body = $('lab-body');
  const fw = s.wells[s.focal.wellId];
  const a = s.activity;

  if (ui.labTab === 'controls') {
    body.innerHTML = `
      <div class="grp">
        <div class="grp-hd"><span>Cosmic &amp; GHZ</span><span class="tag">${a.occupiedWells} worlds</span></div>
        ${sliderRow('expansionScale', 'Expansion rate', s.params.expansionScale, 0.5, 2.0, 0.05, (v) => v.toFixed(2) + '×')}
        ${sliderRow('snHazard', 'Supernova rate', s.params.snHazard, 0, 2.5, 0.1, (v) => v.toFixed(1) + '×')}
        ${sliderRow('zYield', 'Heavy elements Z', s.params.zYield, 0.3, 2.2, 0.1, (v) => v.toFixed(1) + '×')}
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Chemistry &amp; Error</span><span class="tag">RAF ${fw.rafSize}</span></div>
        ${sliderRow('foodFlux', 'Food / gradient', s.params.foodFlux, 0.3, 2.0, 0.05, (v) => v.toFixed(2) + '×')}
        ${barRow(a.meanErrRatio, a.meanErrRatio > 1)}
        ${sliderRow('mutRate', 'Mutation μ (Lμ/lnσ=' + a.meanErrRatio.toFixed(2) + ')', s.params.mutRate, 0.008, 0.25, 0.005, (v) => Number(v).toFixed(3))}
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Cooperation &amp; Pass</span><span class="tag">${(a.coopFrac * 100).toFixed(0)}% coop</span></div>
        ${barRow(a.bcRatio / Math.max(0.1, a.bcNeed), a.bcRatio <= a.bcNeed)}
        ${sliderRow('coopBenefit', 'b/c (need > ' + a.bcNeed.toFixed(2) + ')', s.params.coopBenefit, 0.8, 5.0, 0.1, (v) => Number(v).toFixed(1))}
        ${sliderRow('graphDegree', 'Neighbor degree k', s.params.graphDegree, 1.2, 6.0, 0.2, (v) => Number(v).toFixed(1))}
        <div class="btn-row"><button id="l-barrier" class="${s.focal.grid.barrierOpen ? '' : 'warn'}">${s.focal.grid.barrierOpen ? 'Sever island pass' : 'Reopen island pass'}</button></div>
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Semantic Info &amp; Culture</span><span class="tag">S=${fw.semInfo.toFixed(3)}</span></div>
        ${sliderRow('noiseRho', 'Season predictability ρ', s.params.noiseRho, 0, 0.96, 0.04, (v) => Number(v).toFixed(2))}
        ${barRow(a.Neff / Math.max(1, a.Nc), a.Neff < a.Nc)}
        ${sliderRow('socNoise', 'Copy noise (N_eff ' + a.Neff + '/' + a.Nc + ')', s.params.socNoise, 0.05, 0.75, 0.02, (v) => Number(v).toFixed(2))}
        <div class="btn-row">
          <button id="l-scramble" class="${s.focal.scrambledCues ? 'warn' : ''}">${s.focal.scrambledCues ? 'Restore cues' : 'Scramble cues'}</button>
          <button id="l-fork-scr">Fork + scramble</button>
        </div>
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Starfaring</span><span class="tag">P/Pc ${a.percolationRatio}</span></div>
        ${sliderRow('launchPolicy', 'Launch prob P', s.params.launchPolicy, 0.1, 0.95, 0.05, (v) => Number(v).toFixed(2))}
        <div class="btn-row">
          <button id="l-loud" class="${s.params.loudMode ? 'active' : ''}">${s.params.loudMode ? 'Policy: Loud' : 'Policy: Quiet'}</button>
          <button id="l-csv">Export CSV</button>
        </div>
      </div>`;
    bindControlEvents(s);
  } else if (ui.labTab === 'graphs') {
    body.innerHTML = `
      <div class="grp">
        <div class="grp-hd"><span>Main vs. Fork Trajectory</span><span class="tag">t=${s.tick}</span></div>
        <div class="m-tabs">
          ${[['maxTier','Tier'],['occupiedWells','Worlds'],['energyMargin','Energy'],['semInfo','Sem S'],['knowledge','Culture'],['coopFrac','Coop']].map(([k, lbl]) => `<button data-m="${k}" class="${ui.metric === k ? 'active' : ''}">${lbl}</button>`).join('')}
        </div>
        <svg id="ladder" viewBox="0 0 320 74" preserveAspectRatio="none"></svg>
        <p class="small-note">Click any tick on the chart to fork directly from that checkpoint.</p>
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Focal W${fw.id} · RAF &amp; Split Graph</span><span class="tag">drift ${(s.focal.driftErr || 0).toFixed(3)}</span></div>
        <canvas id="net-mini"></canvas>
      </div>
      <div class="grp">
        <div class="grp-hd"><span>Live Readout</span><span class="tag">${REGIME_WORDS[s.regime]}</span></div>
        <div class="kv-grid">
          <div class="kv"><label>T_cmb</label><span>${s.cosmos.Tcmb >= 100 ? Math.round(s.cosmos.Tcmb).toLocaleString() : s.cosmos.Tcmb.toFixed(2)} K</span></div>
          <div class="kv"><label>Metallicity Z</label><span>${s.cosmos.Zmean.toFixed(3)}</span></div>
          <div class="kv"><label>Knowledge K</label><span>${fw.knowledge.toFixed(1)}</span></div>
          <div class="kv"><label>In flight</label><span>${s.inFlight.length}</span></div>
        </div>
      </div>`;
    renderLadder($('ladder'), livePayload.history, livePayload.otherHistory, ui.metric, async (tick) => {
      const r = await apiPost('/api/fork', { fromBranch: ui.branch, tick });
      if (r.receipt) { ui.branch = 'fork'; toast(`Forked from t=${tick}`); labKey = ''; }
    });
    renderMiniNetwork($('net-mini'), s);
    body.querySelectorAll('[data-m]').forEach((b) => {
      b.onclick = () => { ui.metric = b.dataset.m; labKey = ''; renderLab(s, rec); };
    });
  } else if (ui.labTab === 'ops') {
    body.innerHTML = `<div class="grp"><div class="grp-hd"><span>Cluster &amp; Workers</span><span class="tag">${livePayload.replica}</span></div><div id="ops-meta" class="small-note">Loading…</div></div>
      <div class="grp"><div class="grp-hd"><span>Parallel Study (24×3)</span><span class="tag">72 runs</span></div>
      <p class="small-note">Queues 72 independent counterfactual seeds across the Kubernetes worker pool.</p>
      <div class="btn-row"><button id="l-study">Run Study 24×3</button><button id="l-csv2">CSV</button></div>
      <div id="l-study-out" class="small-note"></div></div>`;
    $('l-study').onclick = launchStudy;
    $('l-csv2').onclick = downloadCsv;
    loadOps();
    if (ui.activeStudyId) pollStudy(ui.activeStudyId);
  } else {
    body.innerHTML = `<div class="grp"><div class="grp-hd"><span>Model &amp; Limits</span></div>
      <p class="small-note">Aeviternity models structural dynamics grounded in published inequalities—not literal astrophysics, abiogenesis, or consciousness. Every threshold can collapse or reverse. The Observer lens simulates horizon masking, inverse-square attenuation, and Signor–Lipps fossil bias.</p>
      <table class="tbl">
        <tr><th>Gate</th><th>Source</th></tr>
        <tr><td>GHZ annulus (SN vs Z)</td><td>Lineweaver et al. (2004)</td></tr>
        <tr><td>RAF closure</td><td>Kauffman; Hordijk &amp; Steel; Dittrich</td></tr>
        <tr><td>Error threshold L·μ &lt; ln σ</td><td>Eigen &amp; Schuster</td></tr>
        <tr><td>Cooperation b/c rule</td><td>Nowak (2006); Szathmáry (2015)</td></tr>
        <tr><td>Semantic info S</td><td>Donaldson-Matasci; Kolchinsky &amp; Wolpert</td></tr>
        <tr><td>Collective Brain N_eff</td><td>Henrich; Boyd &amp; Richerson</td></tr>
        <tr><td>Percolation &amp; loud/quiet</td><td>Landis (1993); Hanson et al. (2021)</td></tr>
        <tr><td>Multiscale drift</td><td>Kevrekidis &amp; Gear</td></tr>
      </table></div>`;
  }
}

function bindControlEvents(s) {
  $('lab-body').querySelectorAll('input[type="range"]').forEach((inp) => {
    const k = inp.id.replace('li-', '');
    inp.oninput = () => { const el = $('lv-' + k); if (el) el.textContent = inp.value; };
    inp.onchange = async () => { await apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { [k]: Number(inp.value) } }); };
  });
  $('l-barrier').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'barrier' });
  $('l-scramble').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'scramble' });
  $('l-fork-scr').onclick = async () => {
    const r = await apiPost('/api/fork', { fromBranch: ui.branch, kind: 'scramble', params: { scrambled: true } });
    if (r.receipt) { ui.branch = 'fork'; labKey = ''; toast('Forked with scrambled cues'); }
  };
  $('l-loud').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'perturb', params: { loudMode: !s.params.loudMode } });
  $('l-csv').onclick = downloadCsv;
}

async function loadOps() {
  const el = $('ops-meta');
  if (!el) return;
  if (offlineMode) { el.textContent = 'Running locally inside the browser.'; return; }
  try {
    const st = await (await fetch('/api/status')).json();
    el.innerHTML = `<div class="kv-grid">
      <div class="kv"><label>API replica</label><span>${st.replica.slice(-5)}</span></div>
      <div class="kv"><label>Study queue</label><span>${st.studyQueue}</span></div>
      <div class="kv"><label>Main worker</label><span>${st.main.worker.slice(-5)} · t=${st.main.tick}</span></div>
      <div class="kv"><label>Fork worker</label><span>${st.fork ? st.fork.worker.slice(-5) + ' · t=' + st.fork.tick : '—'}</span></div>
    </div>`;
  } catch { el.textContent = 'Status unavailable'; }
}

async function launchStudy() {
  if (offlineMode) { toast('Studies run on the cluster'); return; }
  const r = await apiPost('/api/study', { seed: 814, count: 24, ticks: 70 });
  if (r.id) { ui.activeStudyId = r.id; toast(`Queued study ${r.id}`); pollStudy(r.id); }
}

async function pollStudy(id) {
  clearTimeout(ui.studyPoll);
  const out = $('l-study-out');
  if (!out) return;
  try {
    const st = await (await fetch('/api/studies/' + id)).json();
    const avg = (tr, k) => {
      const rows = st.results.filter((x) => x.treatment === tr);
      return rows.length ? (rows.reduce((a, b) => a + b[k], 0) / rows.length).toFixed(2) : '—';
    };
    const workers = new Set(st.results.map((r) => r.worker)).size;
    out.innerHTML = `Study ${st.id}: ${st.done}/${st.total} across ${workers} worker(s).<br>Control N_eff=${avg('control', 'Neff')} · Severed N_eff=${avg('pass_severed', 'Neff')} · Scrambled S=${avg('cues_scrambled', 'semInfo')}`;
    if (st.done < st.total) ui.studyPoll = setTimeout(() => pollStudy(id), 800);
  } catch {}
}

function downloadCsv() {
  if (offlineMode) {
    const s = livePayload.state;
    const blob = new Blob([[csvHeader(), ...livePayload.history.map((f) => csvRow(s, f))].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'aeviternity.csv'; a.click();
    return;
  }
  location.href = '/api/csv?branch=' + ui.branch;
}

// ---------- Full-Bleed Canvas Loop & Direct Manipulation ----------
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

stage.onwheel = (e) => {
  e.preventDefault();
  cam.zoom = clamp(cam.zoom * Math.exp(-e.deltaY * 0.0012), 0.7, 3.2);
};

stage.onpointerleave = () => {
  $('hover-tip').hidden = true;
  ui.hoveredWell = null;
};

stage.onpointerdown = (e) => {
  stage.setPointerCapture(e.pointerId);
  const hit = pickHit(e.clientX, e.clientY);
  const s = livePayload?.state;
  if (ui.view === 'galaxy' && hit && hit.kind === 'well' && e.shiftKey && s && s.wells[hit.id].tier >= 3) {
    ui.dragRelayFrom = hit.id;
    ui.relayFrom = hit.id;
    return;
  }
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
  const hit = pickHit(e.clientX, e.clientY);
  const s = livePayload?.state;
  const tip = $('hover-tip');
  const opaquePlasma = ui.view === 'galaxy' && s && s.cosmos.Tcmb > 3200;
  stage.classList.toggle('pointing', Boolean(hit && !opaquePlasma));
  ui.hoveredWell = hit && hit.kind === 'well' && !opaquePlasma ? hit.id : null;
  if (hit && s && !opaquePlasma) {
    if (hit.kind === 'well') {
      const w = s.wells[hit.id];
      const obs = ui.lens === 'aevum' ? livePayload.record?.visibleWells[w.id] : null;
      tip.textContent = obs && !obs.detectedLive
        ? `W${w.id} · ${obs.apparentStatus}`
        : `W${w.id} · ${w.rKpc} kpc · ${w.tier >= 5 ? 'Settlements' : w.tier >= 2 ? 'Living' : w.hasSolvent ? 'Ocean' : w.hasRocky ? 'Rocky' : 'Proto'} · click to visit`;
    } else if (hit.kind === 'pass') {
      tip.textContent = s.focal.grid.barrierOpen ? 'Click to sever pass' : 'Click to reopen pass';
    } else {
      const c = s.focal.compartments.find((a) => a.id === hit.id);
      tip.textContent = c ? `${c.coop ? 'Cooperator' : 'Raider'} · mem ${c.memBits}` : '';
    }
    tip.style.left = Math.min(innerWidth - 230, e.clientX + 14) + 'px';
    tip.style.top = Math.max(10, e.clientY - 26) + 'px';
    tip.hidden = false;
  } else {
    tip.hidden = true;
  }
};

stage.onpointerup = async (e) => {
  stage.classList.remove('dragging');
  if (ui.dragRelayFrom !== null) {
    const src = ui.dragRelayFrom;
    ui.dragRelayFrom = null;
    ui.relayFrom = null;
    const hit = pickHit(e.clientX, e.clientY, 'well');
    if (hit && hit.id !== src) {
      const r = await apiPost('/api/intervene', { branch: ui.branch, kind: 'relay', params: { from: src, to: hit.id } });
      toast(r.error || `Launched W${src} → W${hit.id}`);
    }
    return;
  }
  if (!drag) return;
  const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
  drag = null;
  if (moved > 6) return;
  const hit = pickHit(e.clientX, e.clientY);
  if (!hit) return;
  if (hit.kind === 'well') {
    $('hover-tip').hidden = true;
    ui.hoveredWell = null;
    await apiPost('/api/intervene', { branch: ui.branch, kind: 'focus', target: hit.id });
    ui.view = 'basin';
    cam.zoom = 1; cam.panX = 0; cam.panY = 0;
    updateHud();
  } else if (hit.kind === 'pass') {
    await apiPost('/api/intervene', { branch: ui.branch, kind: 'barrier' });
    const open = !livePayload.state.focal.grid.barrierOpen;
    labKey = '';
    toast(open ? 'Pass reopened' : 'Pass severed');
  }
};

// Top & bottom buttons.
$('btn-back').onclick = () => { $('hover-tip').hidden = true; ui.hoveredWell = null; ui.view = 'galaxy'; cam.zoom = 1; cam.panX = 0; cam.panY = 0; updateHud(); };
$('btn-lens').onclick = () => { $('hover-tip').hidden = true; ui.lens = ui.lens === 'true' ? 'aevum' : 'true'; updateHud(); };
$('btn-branch').onclick = () => { ui.branch = ui.branch === 'main' ? 'fork' : 'main'; labKey = ''; pollState(); if (offlineMode) syncOffline(); };
$('btn-fork').onclick = async () => {
  const r = await apiPost('/api/fork', { fromBranch: ui.branch });
  if (r.receipt) { ui.branch = 'fork'; labKey = ''; toast(`Forked at t=${r.receipt.fromTick}`); }
};
$('btn-lab').onclick = () => { $('hover-tip').hidden = true; ui.labOpen = !ui.labOpen; $('lab-drawer').hidden = !ui.labOpen; labKey = ''; updateHud(); };
document.querySelectorAll('[data-ltab]').forEach((b) => {
  b.onclick = () => {
    ui.labTab = b.dataset.ltab;
    document.querySelectorAll('[data-ltab]').forEach((x) => x.classList.toggle('active', x.dataset.ltab === ui.labTab));
    labKey = '';
    if (livePayload?.state) renderLab(livePayload.state, livePayload.record);
  };
});
$('btn-play').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'pause', params: { paused: !livePayload?.paused } });
$('btn-step').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'step' });
$('btn-speed').onclick = () => {
  const next = { 1: 4, 4: 16, 16: 1 }[livePayload?.speed || 1] || 1;
  apiPost('/api/intervene', { branch: ui.branch, kind: 'speed', params: { speed: next } });
};
$('btn-ff').onclick = () => apiPost('/api/intervene', { branch: ui.branch, kind: 'fastforward', params: { ticks: 35 } });
$('btn-reset').onclick = async () => {
  ui.lastRegime = null;
  $('hover-tip').hidden = true;
  await apiPost('/api/reset', { seed: 814 });
  ui.branch = 'main';
  ui.view = 'galaxy';
  cam.zoom = 1; cam.panX = 0; cam.panY = 0;
  toast('Back to the beginning');
};
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input,select')) return;
  if (e.code === 'Space') { e.preventDefault(); $('btn-play').click(); }
  if (e.key === 'Escape' && ui.view === 'basin') $('btn-back').click();
});

if (offlineMode) {
  offlineState = createState(814, {}, 'main');
  offlineHist = [summarize(offlineState)];
  syncOffline();
  setInterval(() => {
    if (offlinePaused) return;
    for (let i = 0; i < offlineSpeed; i++) {
      offlineHist.push(stepSystem(offlineState));
      if (offlineFork) offlineForkHist.push(stepSystem(offlineFork));
    }
    syncOffline();
  }, 1300);
} else {
  pollState();
}
requestAnimationFrame(frameLoop);
