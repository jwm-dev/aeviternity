// Native-DPI geometric multiscale renderer for Aeviternity 2.0.
// Shares one archival visual grammar across Galaxy, Basin (isometric relief), and Network views.
const PAL = {
  paper: '#f3efe6',
  card: '#fbf9f3',
  ink: '#142b24',
  muted: '#5d736c',
  rule: '#cfc6b6',
  teal: '#1c7774',
  tealLt: '#86c4bf',
  tealSoft: '#d7ebe9',
  ochre: '#b56822',
  ochreLt: '#e3b882',
  ochreSoft: '#f3e5d2',
  danger: '#b23f35',
  dangerLt: '#e09a91',
  slate: '#495a5d',
  aqua: '#6eb5b8',
  aquaDeep: '#2e7d8a',
  moss: '#5f9a6e',
  sand: '#dfd1b3',
  rock: '#9b9180',
};

const TIER_NAMES = [
  'Bare',
  'RAF closed',
  'Replicators',
  'Cooperation',
  'Predictive',
  'Cultural',
  'Off-world',
];
const TIER_COLORS = [
  '#b7ae9c',
  '#b56822',
  '#cc933f',
  '#4f9674',
  '#1c7774',
  '#1d5466',
  '#142b24',
];

function lerpCol(a, b, t) {
  const k = clamp(t);
  const p = parseInt(a.slice(1), 16);
  const q = parseInt(b.slice(1), 16);
  const r = Math.round(((p >> 16) & 255) * (1 - k) + ((q >> 16) & 255) * k);
  const g = Math.round(((p >> 8) & 255) * (1 - k) + ((q >> 8) & 255) * k);
  const bl = Math.round((p & 255) * (1 - k) + (q & 255) * k);
  return (
    '#' +
    r.toString(16).padStart(2, '0') +
    g.toString(16).padStart(2, '0') +
    bl.toString(16).padStart(2, '0')
  );
}

// Draw delicate diagonal cartographic hatching inside a circle (for unobservable Aevum wells).
function drawHatchedCircle(ctx, x, y, r, color) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.85;
  for (let d = -r * 2; d <= r * 2; d += 3.5) {
    ctx.beginPath();
    ctx.moveTo(x + d - r, y - r);
    ctx.lineTo(x + d + r, y + r);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

// Concentric precision well glyph shared between Galaxy and Mini-GHZ overview.
function drawWellGlyph(ctx, x, y, w, r, options = {}) {
  const { focused, selected, relayFrom, obs, nowSec = 0, mini = false } = options;

  // Unobservable (CMB fog or beyond particle horizon) in Aevum Record mode.
  if (obs && !obs.observable) {
    if (mini) {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = '#ddd6c6';
      ctx.fill();
    } else {
      drawHatchedCircle(ctx, x, y, r * 0.95, '#b7ae9c');
    }
    return;
  }

  // Supernova shock ring on recent sterilization.
  if (!mini && w.sterilizedAt >= 0 && options.tick - w.sterilizedAt <= 14) {
    const age = (options.tick - w.sterilizedAt) / 14;
    ctx.beginPath();
    ctx.arc(x, y, r + 4 + age * 22, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(178,63,53,${(1 - age) * 0.65})`;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // In Aevum mode, non-live wells appear strictly as fossil traces or silent outlines.
  if (obs && !obs.detectedLive) {
    if (obs.fossilTrace) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      const s = r * 0.85;
      ctx.strokeStyle = PAL.ochre;
      ctx.fillStyle = PAL.ochreSoft;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2.5, r * 0.65), 0, Math.PI * 2);
      ctx.strokeStyle = '#aba392';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    return;
  }

  // Outer metallicity halo ring.
  if (!mini && w.Z > 0.01) {
    const haloR = r + 2.5 + w.Z * 5.5;
    ctx.beginPath();
    ctx.arc(x, y, haloR, 0, Math.PI * 2);
    ctx.strokeStyle = w.hasRocky ? 'rgba(181,104,34,0.28)' : 'rgba(130,122,108,0.22)';
    ctx.lineWidth = 1 + w.Z * 1.4;
    ctx.stroke();
  }

  // Core disc: fill blends by freeEnergy and tier.
  const coreColor = w.tier >= 2 ? TIER_COLORS[w.tier] : w.hasSolvent ? PAL.aqua : w.hasRocky ? PAL.ochreLt : '#c5bdb0';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = coreColor;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = PAL.card;
  ctx.stroke();

  // Concentric segmented tier collar (0..6 arcs).
  if (!mini && w.tier > 0) {
    const ringR = r + 3.6;
    const seg = (Math.PI * 2) / 6;
    for (let k = 0; k < w.tier; k++) {
      ctx.beginPath();
      ctx.arc(x, y, ringR, -Math.PI / 2 + k * seg + 0.08, -Math.PI / 2 + (k + 1) * seg - 0.08);
      ctx.strokeStyle = k >= 4 ? PAL.ink : k >= 2 ? PAL.teal : PAL.ochre;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }

  // Loud/Grabby expansion pulse ring.
  if (!mini && w.tier >= 6 && w.policy === 'loud') {
    const phase = (nowSec * 0.55 + w.id * 0.17) % 1;
    ctx.beginPath();
    ctx.arc(x, y, r + 5 + phase * 11, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(28,119,116,${(1 - phase) * 0.45})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Orbiting population pips (up to 4).
  if (!mini && w.pop >= 20) {
    const pips = Math.min(4, Math.ceil(w.pop / 45));
    for (let k = 0; k < pips; k++) {
      const a = nowSec * 0.35 + (k * Math.PI * 2) / pips + w.id;
      const pr = r + 7.5;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * pr, y + Math.sin(a) * pr, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = PAL.teal;
      ctx.fill();
    }
  }

  // Focal well drafting crosshair bracket.
  if (focused || selected || relayFrom) {
    const br = r + (mini ? 3 : 10);
    ctx.strokeStyle = relayFrom ? PAL.ochre : selected ? PAL.teal : PAL.ink;
    ctx.lineWidth = mini ? 1.4 : 1.5;
    if (!mini) {
      for (let q = 0; q < 4; q++) {
        const a0 = q * (Math.PI / 2) + 0.35;
        ctx.beginPath();
        ctx.arc(x, y, br, a0, a0 + Math.PI / 2 - 0.7);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.arc(x, y, br, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

// ---------- VIEW 1: GALAXY ANNULUS ----------
function renderGalaxy(ctx, W, H, state, record, cam, ui, nowSec) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2 + cam.panX;
  const isCompact = Math.min(W, H) < 420;
  const cy = H / 2 + cam.panY - (isCompact ? 12 : 0);
  const Rmax = Math.min(W, H) * (isCompact ? 0.34 : 0.41) * cam.zoom;
  const toScreen = (x, y) => [cx + (x / 16.5) * Rmax, cy + (y / 16.5) * Rmax];

  // Subtle architectural drafting paper grid.
  ctx.strokeStyle = 'rgba(180,170,152,0.22)';
  ctx.lineWidth = 0.75;
  const step = 48;
  for (let gx = (cx % step); gx < W; gx += step) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
  }
  for (let gy = (cy % step); gy < H; gy += step) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
  }

  // Pre-recombination cooling plate (elegant radiant harmonic rings, zero gaudy fire).
  const cmbBlend = clamp((state.cosmos.Tcmb - 2200) / 4500);
  if (cmbBlend > 0.02) {
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Rmax * 1.15);
    grad.addColorStop(0, `rgba(214,132,54,${0.36 * cmbBlend})`);
    grad.addColorStop(0.45, `rgba(181,104,34,${0.18 * cmbBlend})`);
    grad.addColorStop(1, 'rgba(243,239,230,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, Rmax * 1.15, 0, Math.PI * 2);
    ctx.fill();

    for (let k = 1; k <= 8; k++) {
      const rr = (k / 8) * Rmax * (0.94 + 0.04 * Math.sin(nowSec * 0.7 + k));
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(181,104,34,${0.18 * cmbBlend * (1 - k / 10)})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Inner GHZ supernova hazard wash (r < 5.5 kpc).
  const snR = (5.5 / 16.5) * Rmax;
  const snGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, snR);
  snGrad.addColorStop(0, `rgba(178,63,53,${0.16 * clamp(state.params.snHazard, 0.3, 1.8)})`);
  snGrad.addColorStop(1, 'rgba(178,63,53,0)');
  ctx.fillStyle = snGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, snR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle green-teal GHZ band (6..11 kpc).
  ctx.beginPath();
  ctx.arc(cx, cy, (11 / 16.5) * Rmax, 0, Math.PI * 2);
  ctx.arc(cx, cy, (6 / 16.5) * Rmax, 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(28,119,116,0.055)';
  ctx.fill();

  // Ruled astronomical compass rings (4, 8, 12, 16 kpc) with paper-backed non-overlapping labels.
  ctx.font = '10px "Cascadia Mono", Consolas, monospace';
  ctx.textAlign = 'center';
  for (const rKpc of [4, 8, 12, 16]) {
    const rr = (rKpc / 16.5) * Rmax;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = rKpc === 8 || rKpc === 12 ? 'rgba(28,119,116,0.28)' : 'rgba(140,132,118,0.28)';
    ctx.lineWidth = rKpc === 16 ? 1.1 : 0.8;
    if (rKpc === 12) ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!isCompact || rKpc === 8 || rKpc === 16) {
      const lx = cx;
      const ly = cy + rr;
      const lbl = rKpc + ' kpc';
      const lw = ctx.measureText(lbl).width + 6;
      ctx.fillStyle = PAL.paper;
      ctx.fillRect(lx - lw / 2, ly - 6, lw, 12);
      ctx.fillStyle = PAL.muted;
      ctx.fillText(lbl, lx, ly + 3.5);
    }
  }
  ctx.textAlign = 'left';

  // Causal observational horizon ring in Aevum Record mode.
  const isAevum = ui.lens === 'aevum' && record;
  if (isAevum && !record.opaqueCmb) {
    const obs = state.wells[record.observerWellId];
    const [ox, oy] = toScreen(obs.x, obs.y);
    const hr = (record.horizonKpc / 16.5) * Rmax;
    ctx.beginPath();
    ctx.arc(ox, oy, hr, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(181,104,34,0.6)';
    ctx.lineWidth = 1.3;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Galactic center marker.
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = PAL.danger;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(178,63,53,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Sparse edges (shown brighter when connected wells have life or off-world links).
  for (const e of state.edges) {
    const a = state.wells[e.from];
    const b = state.wells[e.to];
    if (isAevum && (!record.visibleWells[e.from].observable || !record.visibleWells[e.to].observable)) continue;
    const [ax, ay] = toScreen(a.x, a.y);
    const [bx, by] = toScreen(b.x, b.y);
    const bothOwned = a.owner !== null && b.owner !== null;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    if (!e.open) {
      ctx.strokeStyle = 'rgba(178,63,53,0.22)';
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 0.8;
    } else if (bothOwned && (!isAevum || (record.visibleWells[e.from].detectedLive && record.visibleWells[e.to].detectedLive))) {
      ctx.strokeStyle = 'rgba(28,119,116,0.42)';
      ctx.lineWidth = 1.3;
    } else {
      ctx.strokeStyle = 'rgba(155,145,128,0.22)';
      ctx.lineWidth = 0.7;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Light-cone delayed in-flight payloads as curved Bézier arcs.
  for (const f of state.inFlight) {
    if (isAevum) continue;
    const a = state.wells[f.from];
    const b = state.wells[f.to];
    if (!a || !b) continue;
    const [ax, ay] = toScreen(a.x, a.y);
    const [bx, by] = toScreen(b.x, b.y);
    const mx = (ax + bx) / 2 - (by - ay) * 0.16;
    const my = (ay + by) / 2 + (bx - ax) * 0.16;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx, my, bx, by);
    ctx.strokeStyle = f.manual ? PAL.ochre : 'rgba(20,43,36,0.38)';
    ctx.lineWidth = f.manual ? 1.8 : 1.1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    const u = clamp((state.tick - f.departT) / Math.max(1, f.arriveT - f.departT));
    const px = (1 - u) * (1 - u) * ax + 2 * (1 - u) * u * mx + u * u * bx;
    const py = (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * my + u * u * by;
    ctx.beginPath();
    ctx.arc(px, py, f.manual ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fillStyle = f.manual ? PAL.ochre : PAL.ink;
    ctx.fill();
  }

  // Wells + hit map.
  const hits = [];
  for (const w of state.wells) {
    const [sx, sy] = toScreen(w.x, w.y);
    const scale = isCompact ? 0.58 : 1;
    const r = (4.0 + w.baseFlux * 2.9 + (w.tier >= 5 ? 1.6 : 0)) * scale * Math.max(0.75, Math.min(1.3, cam.zoom));
    drawWellGlyph(ctx, sx, sy, w, r, {
      focused: w.id === state.focal.wellId,
      selected: ui.selectedWell === w.id,
      relayFrom: ui.relayFrom === w.id,
      obs: isAevum ? record.visibleWells[w.id] : null,
      tick: state.tick,
      nowSec,
      mini: isCompact && r < 4.5,
    });
    hits.push({ kind: 'well', id: w.id, x: sx, y: sy, r: r + 8 });
  }

  // Relay preview line if user is routing click-to-click.
  if (ui.relayFrom !== null && ui.pointer) {
    const src = state.wells[ui.relayFrom];
    if (src) {
      const [ax, ay] = toScreen(src.x, src.y);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ui.pointer.x, ui.pointer.y);
      ctx.strokeStyle = PAL.ochre;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // CMB opaque badge centered cleanly while T > 3000K.
  if (state.cosmos.Tcmb > 3000) {
    ctx.textAlign = 'center';
    ctx.font = '600 12px "Cascadia Mono", Consolas, monospace';
    ctx.fillStyle = PAL.ink;
    ctx.fillText(`T = ${Math.round(state.cosmos.Tcmb).toLocaleString()} K · Recombination at ~3,000 K`, cx, cy + Rmax * 0.56);
    ctx.textAlign = 'left';
  }
  return hits;
}

// ---------- VIEW 2: BASIN (ISOMETRIC ARCHITECTURAL RELIEF SLAB) ----------
function drawIsoTop(ctx, x, y, tw, th, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x, y - th / 2);
  ctx.lineTo(x + tw / 2, y);
  ctx.lineTo(x, y + th / 2);
  ctx.lineTo(x - tw / 2, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}

function drawIsoSide(ctx, x, y, tw, th, h, side, fill) {
  ctx.beginPath();
  if (side === 'left') {
    ctx.moveTo(x - tw / 2, y);
    ctx.lineTo(x, y + th / 2);
    ctx.lineTo(x, y + th / 2 + h);
    ctx.lineTo(x - tw / 2, y + h);
  } else {
    ctx.moveTo(x + tw / 2, y);
    ctx.lineTo(x, y + th / 2);
    ctx.lineTo(x, y + th / 2 + h);
    ctx.lineTo(x + tw / 2, y + h);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function renderBasin(ctx, W, H, state, cam, ui, nowSec) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(0, 0, W, H);

  const w = state.wells[state.focal.wellId];
  const g = state.focal.grid;
  const n = 8;
  const span = Math.min(W * 0.78, H * 0.74) * cam.zoom;
  const tw = span / n;
  const th = tw * 0.5;
  const cx = W / 2 + cam.panX;
  const cy = H * 0.34 + cam.panY;
  const elevScale = tw * 0.14;
  const proj = (ix, iy, z) => [cx + (ix - iy) * (tw / 2), cy + (ix + iy) * (th / 2) - z * elevScale];

  // Soft architectural base shadow beneath floating relief slab.
  ctx.beginPath();
  const baseDrop = tw * 0.72;
  const sN = proj(0, 0, 0);
  const sE = proj(n, 0, 0);
  const sS = proj(n, n, 0);
  const sW = proj(0, n, 0);
  ctx.moveTo(sN[0], sN[1] + baseDrop + 8);
  ctx.lineTo(sE[0], sE[1] + baseDrop + 8);
  ctx.lineTo(sS[0], sS[1] + baseDrop + 8);
  ctx.lineTo(sW[0], sW[1] + baseDrop + 8);
  ctx.closePath();
  ctx.fillStyle = 'rgba(20,43,36,0.06)';
  ctx.fill();

  const compsByCell = new Map();
  for (const c of state.focal.compartments) {
    if (!compsByCell.has(c.cell)) compsByCell.set(c.cell, []);
    compsByCell.get(c.cell).push(c);
  }

  const hits = [];
  const layer = ui.basinLayer || 'habitat';
  const linColors = ['#1c7774', '#b56822', '#3a668a', '#7c5c8c', '#5b8f55', '#b23f35'];

  // Painter's order from back (0,0) to front (7,7).
  for (let d = 0; d < n * 2 - 1; d++) {
    for (let ix = 0; ix < n; ix++) {
      const iy = d - ix;
      if (iy < 0 || iy >= n) continue;
      const i = iy * n + ix;
      const z = g.z[i];
      const m = g.moist[i];
      const food = g.food[i];
      const tox = g.tox[i];
      const [px, py] = proj(ix, iy, z);

      // Compute step drop vs south/east neighbors.
      const zE = ix < n - 1 ? g.z[iy * n + (ix + 1)] : 0;
      const zS = iy < n - 1 ? g.z[(iy + 1) * n + ix] : 0;
      const hE = Math.max(ix === n - 1 ? tw * 0.42 : 0, (z - zE) * elevScale + (ix === n - 1 ? tw * 0.25 : 0));
      const hS = Math.max(iy === n - 1 ? tw * 0.42 : 0, (z - zS) * elevScale + (iy === n - 1 ? tw * 0.25 : 0));

      // Top diamond fill strictly maps to real simulation state!
      let fill;
      if (!w.hasRocky) {
        fill = lerpCol('#d4b996', '#b8682f', clamp((state.cosmos.Tcmb - 300) / 3000));
      } else if (layer === 'water') {
        fill = lerpCol('#e4d5b7', PAL.aquaDeep, m);
      } else if (layer === 'food') {
        fill = lerpCol('#e3d6be', '#2f7a53', food);
      } else if (layer === 'tox') {
        fill = lerpCol('#e9e3d5', PAL.danger, clamp(tox * 2.2 + w.reservoir * 0.45));
      } else if (layer === 'lineage') {
        const list = compsByCell.get(i);
        fill = list ? linColors[list[0].lineageId % linColors.length] : '#e4dfd2';
      } else {
        // Habitat composite: ochre dry rock -> aqua moisture -> moss living canopy -> subtle reservoir tint.
        fill = w.hasSolvent ? lerpCol(PAL.sand, PAL.aqua, clamp(m * 0.72)) : PAL.rock;
        if (w.hasSolvent && food > 0.25) fill = lerpCol(fill, PAL.moss, clamp((food - 0.25) * 0.9));
        if (w.reservoir > 0.5) fill = lerpCol(fill, PAL.ochreLt, (w.reservoir - 0.5) * 0.5);
      }

      // Stratified cutaway rock / aquifer / byproduct sides on exposed faces.
      if (hS > 0.5) {
        drawIsoSide(ctx, px, py, tw, th, hS, 'left', ix === 0 || iy === n - 1 ? '#8a7e6d' : '#a89a85');
        if (iy === n - 1 && w.hasSolvent) {
          const aqH = Math.min(hS * 0.35, hS * Math.max(0.12, m * 0.5));
          drawIsoSide(ctx, px, py + hS - aqH - 3, tw, th, aqH, 'left', '#3b8c94');
          if (w.reservoir > 0.08) {
            drawIsoSide(ctx, px, py + 3, tw, th, Math.max(2, hS * w.reservoir * 0.16), 'left', '#c4833e');
          }
        }
      }
      if (hE > 0.5) {
        drawIsoSide(ctx, px, py, tw, th, hE, 'right', '#6e6456');
        if (ix === n - 1 && w.hasSolvent) {
          const aqH = Math.min(hE * 0.35, hE * Math.max(0.12, m * 0.5));
          drawIsoSide(ctx, px, py + hE - aqH - 3, tw, th, aqH, 'right', '#296c75');
          if (w.reservoir > 0.08) {
            drawIsoSide(ctx, px, py + 3, tw, th, Math.max(2, hE * w.reservoir * 0.16), 'right', '#9b6229');
          }
        }
      }

      const stroke = ui.selectedCell === i ? PAL.ink : 'rgba(20,43,36,0.18)';
      drawIsoTop(ctx, px, py, tw, th, fill, stroke);
      if (ui.selectedCell === i) {
        drawIsoTop(ctx, px, py, tw * 0.86, th * 0.86, 'rgba(255,255,255,0.2)', PAL.ink);
      }

      // Sculpted architectural pass barrier wall seated cleanly along both seam directions.
      if (!g.barrierOpen) {
        const wallH = Math.max(6, tw * 0.22);
        if (ix < n - 1 && g.west[i] !== g.west[iy * n + (ix + 1)]) {
          ctx.beginPath();
          ctx.moveTo(px + tw * 0.5, py);
          ctx.lineTo(px, py + th * 0.5);
          ctx.lineTo(px, py + th * 0.5 - wallH);
          ctx.lineTo(px + tw * 0.5, py - wallH);
          ctx.closePath();
          ctx.fillStyle = PAL.danger;
          ctx.fill();
        }
        if (iy < n - 1 && g.west[i] !== g.west[(iy + 1) * n + ix]) {
          ctx.beginPath();
          ctx.moveTo(px - tw * 0.5, py);
          ctx.lineTo(px, py + th * 0.5);
          ctx.lineTo(px, py + th * 0.5 - wallH);
          ctx.lineTo(px - tw * 0.5, py - wallH);
          ctx.closePath();
          ctx.fillStyle = '#9e352d';
          ctx.fill();
        }
      }

      // Nested geometric compartment glyph sitting cleanly on the diamond!
      const list = compsByCell.get(i);
      if (list && list.length) {
        const c = list[0];
        const gy = py - 3;
        const gr = Math.max(4, Math.min(tw * 0.26, 4 + c.N * 1.9));
        if (c.coop) {
          ctx.beginPath();
          ctx.arc(px, gy, gr, 0, Math.PI * 2);
          ctx.fillStyle = PAL.card;
          ctx.fill();
          ctx.strokeStyle = PAL.teal;
          ctx.lineWidth = 1.9;
          ctx.stroke();
          // Energy fill inner core.
          ctx.beginPath();
          ctx.arc(px, gy, gr * clamp(c.energy / 1.2, 0.25, 0.72), 0, Math.PI * 2);
          ctx.fillStyle = PAL.teal;
          ctx.fill();
        } else {
          // Hollow spiky diamond for cheater compartment.
          ctx.save();
          ctx.translate(px, gy);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = PAL.card;
          ctx.strokeStyle = PAL.danger;
          ctx.lineWidth = 1.7;
          ctx.fillRect(-gr * 0.85, -gr * 0.85, gr * 1.7, gr * 1.7);
          ctx.strokeRect(-gr * 0.85, -gr * 0.85, gr * 1.7, gr * 1.7);
          ctx.restore();
        }
        // Predictive memory crosshair pip.
        if (c.memBits > 0) {
          const pulse = 0.75 + 0.25 * Math.sin(nowSec * 3.2 + c.id);
          ctx.beginPath();
          ctx.arc(px, gy, 2.1 * pulse, 0, Math.PI * 2);
          ctx.fillStyle = state.focal.scrambledCues ? PAL.danger : PAL.ochre;
          ctx.fill();
        }
        // Cumulative knowledge orbit pip.
        if (w.knowledge >= 1.2) {
          const a = nowSec * 1.1 + c.id;
          ctx.beginPath();
          ctx.arc(px + Math.cos(a) * (gr + 3.2), gy + Math.sin(a) * (gr + 3.2) * 0.6, 1.4, 0, Math.PI * 2);
          ctx.fillStyle = PAL.ink;
          ctx.fill();
        }
        // Eigen error-stress fracture line.
        if (w.errRatio > 0.9) {
          ctx.beginPath();
          ctx.moveTo(px - gr, gy - gr * 0.6);
          ctx.lineTo(px + gr * 0.4, gy + gr * 0.8);
          ctx.strokeStyle = PAL.danger;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        hits.push({ kind: 'comp', id: c.id, cell: i, x: px, y: gy, r: gr + 6 });
      }
      hits.push({ kind: 'cell', id: i, x: px, y: py, r: th * 0.55 });
    }
  }

  // Clear environmental banner if well has no solvent yet.
  if (!w.hasSolvent) {
    ctx.fillStyle = '#fbf9f3ee';
    ctx.strokeStyle = PAL.rule;
    ctx.lineWidth = 1;
    const bw = 278;
    ctx.fillRect(W / 2 - bw / 2, H - 56, bw, 32);
    ctx.strokeRect(W / 2 - bw / 2, H - 56, bw, 32);
    ctx.fillStyle = PAL.ink;
    ctx.textAlign = 'center';
    ctx.font = '550 11.5px "Cascadia Mono", Consolas, monospace';
    const msg = !w.hasRocky
      ? `Awaiting Z ≥ 0.09 (now ${w.Z.toFixed(3)})`
      : `Outside liquid window (T = ${Math.round(w.temp)} K)`;
    ctx.fillText(msg, W / 2, H - 36);
    ctx.textAlign = 'left';
  }
  return hits;
}

// ---------- VIEW 3: NETWORK (RAF CLOSURE + COOPERATION/KNOWLEDGE GRAPH) ----------
function renderNetwork(ctx, W, H, state, nowSec) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(0, 0, W, H);

  const w = state.wells[state.focal.wellId];
  const leftCx = W * 0.28;
  const rightCx = W * 0.72;
  const cy = H * 0.52;
  const rad = Math.min(W * 0.19, H * 0.30);

  // Subtle vertical divider rule.
  ctx.strokeStyle = PAL.rule;
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(W / 2, 54); ctx.lineTo(W / 2, H - 48); ctx.stroke();

  // Panel headers.
  ctx.font = '600 10.5px "Cascadia Mono", Consolas, monospace';
  ctx.fillStyle = PAL.muted;
  ctx.textAlign = 'center';
  ctx.fillText(`RAF REACTION CLOSURE (${w.rafSize} ACTIVE)`, leftCx, 62);
  ctx.fillText(`COMPARTMENT COOPERATION (N=${w.pop}, K=${w.knowledge.toFixed(1)})`, rightCx, 62);

  // --- Left: RAF Bipartite Reaction Ring ---
  const spPos = [];
  for (let s = 0; s < 8; s++) {
    const a = -Math.PI + (s / 8) * Math.PI * 2;
    spPos.push([leftCx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  const rxSet = new Set(w.rafReactions || []);
  const maskSet = new Set(state.focal.rafMask || []);
  // Subtle food-to-product input arcs showing how closed RAF cycles are food-generated.
  for (const r of REACTIONS) {
    if (!rxSet.has(r.id)) continue;
    for (const fi of r.in) {
      if (fi > 1) continue;
      ctx.beginPath();
      ctx.moveTo(spPos[fi][0], spPos[fi][1]);
      ctx.quadraticCurveTo(leftCx, cy, spPos[r.out][0], spPos[r.out][1]);
      ctx.strokeStyle = 'rgba(181,104,34,0.22)';
      ctx.lineWidth = 1.0;
      ctx.stroke();
    }
  }
  for (const r of REACTIONS) {
    const inRaf = rxSet.has(r.id);
    const catalyzed = maskSet.has(r.id);
    const pOut = spPos[r.out];
    const pCat = spPos[r.cat];
    ctx.beginPath();
    ctx.moveTo(pCat[0], pCat[1]);
    ctx.quadraticCurveTo(leftCx, cy, pOut[0], pOut[1]);
    if (inRaf) {
      ctx.strokeStyle = PAL.teal;
      ctx.lineWidth = 2.0;
    } else if (catalyzed) {
      ctx.strokeStyle = 'rgba(181,104,34,0.4)';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.1;
    } else {
      ctx.strokeStyle = 'rgba(180,170,152,0.22)';
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 0.8;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (let s = 0; s < 8; s++) {
    const [x, y] = spPos[s];
    const isFood = s < 2;
    const conc = isFood ? 1 : w.speciesConc[s] || 0;
    const inRaf = (w.rafSpecies || []).includes(s);
    if (isFood) {
      ctx.fillStyle = PAL.ochreSoft;
      ctx.strokeStyle = PAL.ochre;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x - 10, y - 10, 20, 20);
      ctx.strokeRect(x - 10, y - 10, 20, 20);
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 10 + conc * 5, 0, Math.PI * 2);
      ctx.fillStyle = inRaf ? lerpCol(PAL.card, PAL.teal, 0.25 + conc * 0.65) : PAL.card;
      ctx.fill();
      ctx.strokeStyle = inRaf ? PAL.teal : PAL.rule;
      ctx.lineWidth = inRaf ? 1.8 : 1.1;
      ctx.stroke();
    }
    ctx.fillStyle = inRaf && conc > 0.5 && !isFood ? '#fff' : PAL.ink;
    ctx.font = '600 9.5px "Cascadia Mono", Consolas, monospace';
    ctx.fillText(isFood ? `F${s}` : `S${s}`, x, y + 3.5);
  }

  // --- Right: Compartment Cooperation & Horizontal Knowledge Graph ---
  const comps = state.focal.compartments.slice(0, 24);
  if (!comps.length) {
    ctx.fillStyle = PAL.muted;
    ctx.font = '12px "Cascadia Mono", Consolas, monospace';
    ctx.fillText('No active compartments yet', rightCx, cy);
  } else {
    const severed = !state.focal.grid.barrierOpen;
    const cPos = new Array(comps.length);
    if (severed) {
      const westIdx = [];
      const eastIdx = [];
      comps.forEach((c, i) => (state.focal.grid.west[c.cell] ? westIdx : eastIdx).push(i));
      const layoutHalf = (list, cxHalf) => {
        const rr = Math.min(rad * 0.44, 18 + list.length * 4.5);
        list.forEach((ci, k) => {
          const a = -Math.PI / 2 + (k / Math.max(1, list.length)) * Math.PI * 2;
          cPos[ci] = [cxHalf + Math.cos(a) * rr, cy + Math.sin(a) * rr];
        });
      };
      layoutHalf(westIdx, rightCx - rad * 0.62);
      layoutHalf(eastIdx, rightCx + rad * 0.62);
      // Draw crisp vermilion dashed barrier dividing the two isolated communities.
      ctx.beginPath();
      ctx.moveTo(rightCx, cy - rad * 0.92);
      ctx.lineTo(rightCx, cy + rad * 0.92);
      ctx.strokeStyle = 'rgba(178,63,53,0.55)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = PAL.danger;
      ctx.font = '600 9px "Cascadia Mono", Consolas, monospace';
      ctx.fillText(`WEST (${westIdx.length})`, rightCx - rad * 0.62, cy + rad * 0.92);
      ctx.fillText(`EAST (${eastIdx.length})`, rightCx + rad * 0.62, cy + rad * 0.92);
    } else {
      comps.forEach((c, idx) => {
        const a = -Math.PI / 2 + (idx / comps.length) * Math.PI * 2;
        cPos[idx] = [rightCx + Math.cos(a) * rad * 0.94, cy + Math.sin(a) * rad * 0.94];
      });
    }
    const decaying = w.Neff < state.activity.Nc;
    for (let i = 0; i < comps.length; i++) {
      for (let j = i + 1; j < comps.length; j++) {
        const sameHalf = state.focal.grid.west[comps[i].cell] === state.focal.grid.west[comps[j].cell];
        if (!state.focal.grid.barrierOpen && !sameHalf) continue;
        if ((i + j) % 3 !== 0 && j !== i + 1) continue;
        ctx.beginPath();
        ctx.moveTo(cPos[i][0], cPos[i][1]);
        ctx.lineTo(cPos[j][0], cPos[j][1]);
        ctx.strokeStyle = decaying ? 'rgba(178,63,53,0.2)' : 'rgba(28,119,116,0.28)';
        ctx.lineWidth = decaying ? 0.8 : 1.1;
        ctx.stroke();
        if (!decaying && w.knowledge > 0.6 && (i + j) % 5 === 0) {
          const u = (nowSec * 0.45 + i * 0.2) % 1;
          ctx.beginPath();
          ctx.arc(lerp(cPos[i][0], cPos[j][0], u), lerp(cPos[i][1], cPos[j][1], u), 1.8, 0, Math.PI * 2);
          ctx.fillStyle = PAL.ochre;
          ctx.fill();
        }
      }
    }
    for (let i = 0; i < comps.length; i++) {
      const c = comps[i];
      const [x, y] = cPos[i];
      const r = 4.5 + c.N * 1.4;
      if (c.coop) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = PAL.teal;
        ctx.fill();
        ctx.strokeStyle = PAL.card;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = PAL.card;
        ctx.strokeStyle = PAL.danger;
        ctx.lineWidth = 1.8;
        ctx.fillRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
        ctx.strokeRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
        ctx.restore();
      }
      if (c.memBits > 0) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fillStyle = state.focal.scrambledCues ? PAL.danger : '#fff';
        ctx.fill();
      }
    }
  }
  ctx.textAlign = 'left';
  return [];
}

// Render miniature Galaxy GHZ overview when inside Basin or Network views.
function renderMiniGalaxy(canvas, state, record, lens) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth || 118;
  const h = canvas.clientHeight || 118;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const Rmax = Math.min(w, h) * 0.43;

  ctx.beginPath();
  ctx.arc(cx, cy, (11 / 16.5) * Rmax, 0, Math.PI * 2);
  ctx.arc(cx, cy, (6 / 16.5) * Rmax, 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(28,119,116,0.12)';
  ctx.fill();

  const hits = [];
  for (const well of state.wells) {
    const sx = cx + (well.x / 16.5) * Rmax;
    const sy = cy + (well.y / 16.5) * Rmax;
    drawWellGlyph(ctx, sx, sy, well, 2.5, {
      focused: well.id === state.focal.wellId,
      obs: lens === 'aevum' && record ? record.visibleWells[well.id] : null,
      mini: true,
    });
    hits.push({ id: well.id, x: sx, y: sy });
  }
  return hits;
}

// Render crisp Bret Victor Ladder SVG comparing active branch vs paired fork.
function renderLadder(svg, history, otherHistory, metricKey, currentTick, onPick) {
  const W = 640;
  const H = 76;
  const allPts = history.concat(otherHistory || []);
  if (!allPts.length) {
    svg.innerHTML = '';
    return;
  }
  const maxTick = Math.max(10, ...allPts.map((p) => p.tick));
  const minTick = Math.min(...allPts.map((p) => p.tick));
  const spanTick = Math.max(1, maxTick - minTick);

  const vals = allPts.map((p) => Number(p[metricKey]) || 0);
  let yMin = Math.min(0, ...vals);
  let yMax = Math.max(...vals);
  if (metricKey === 'maxTier') { yMin = 0; yMax = 6; }
  if (metricKey === 'coopFrac') { yMin = 0; yMax = 1; }
  if (yMax - yMin < 0.05) yMax = yMin + 1;

  const px = (t) => 38 + ((t - minTick) / spanTick) * (W - 48);
  const py = (v) => H - 15 - ((v - yMin) / (yMax - yMin)) * (H - 25);
  const pathOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${px(p.tick).toFixed(1)},${py(Number(p[metricKey]) || 0).toFixed(1)}`).join(' ');

  let html = `<line x1="38" y1="${H - 15}" x2="${W - 10}" y2="${H - 15}" stroke="#cfc6b6" stroke-width="1"/>`;
  html += `<line x1="38" y1="10" x2="${W - 10}" y2="10" stroke="#e2dbd0" stroke-width="0.8" stroke-dasharray="3 3"/>`;
  html += `<text x="34" y="14" text-anchor="end" font-family="Consolas,monospace" font-size="9" fill="#5d736c">${yMax.toFixed(yMax <= 1 ? 2 : 0)}</text>`;
  html += `<text x="34" y="${H - 12}" text-anchor="end" font-family="Consolas,monospace" font-size="9" fill="#5d736c">${yMin.toFixed(yMin < 0 ? 2 : 0)}</text>`;
  html += `<text x="38" y="${H - 3}" font-family="Consolas,monospace" font-size="8.5" fill="#5d736c">t=${minTick}</text>`;
  html += `<text x="${W - 10}" y="${H - 3}" text-anchor="end" font-family="Consolas,monospace" font-size="8.5" fill="#5d736c">t=${maxTick}</text>`;

  if (otherHistory && otherHistory.length > 1) {
    html += `<path d="${pathOf(otherHistory)}" fill="none" stroke="#b56822" stroke-width="1.6" stroke-dasharray="4 3"/>`;
  }
  if (history.length > 1) {
    html += `<path d="${pathOf(history)}" fill="none" stroke="#142b24" stroke-width="2"/>`;
  }
  const last = history.at(-1);
  if (last) {
    html += `<circle cx="${px(last.tick)}" cy="${py(Number(last[metricKey]) || 0)}" r="3.2" fill="#142b24"/>`;
  }
  if (currentTick !== null) {
    const cx = px(currentTick);
    html += `<line x1="${cx}" y1="6" x2="${cx}" y2="${H - 15}" stroke="#1c7774" stroke-width="1" stroke-dasharray="2 2"/>`;
  }
  svg.innerHTML = html;
  svg.onclick = (e) => {
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const t = Math.round(minTick + clamp((x - 38) / (W - 48)) * spanTick);
    onPick(t);
  };
}
