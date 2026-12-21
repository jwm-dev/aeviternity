//   Space #060C18 · Cold gas #7BB9CD · White-hot #FFF1CF · Mineral #BA7046
//   Ocean #126477 · Shallows #7DD6BC · Moss #91AC58 · Deep canopy #234F40
//   Forecast (in-world agent) #F4B563 · Chalk (UI & player preview) #F3EEDD
const { TAU, GRID_W, GRID_H, clamp, lerp, rand, firstEvent } = require('../core');
const { terrain } = require('../biosphere');
const { observeFrom } = require('../record');
const { previewGasCapture, previewGrazingOrbit } = require('../cosmos');
const { primaryWorld } = require('../sim');

const { disk, ancestry } = require('../galaxy');
const SPACE = '#060c18';
const GAS = '#7bb9cd';
const HOT = '#fff1cf';
const MINERAL = '#ba7046';
const OCEAN = '#126477';
const SHALLOWS = '#7dd6bc';
const MOSS = '#91ac58';
const CANOPY = '#234f40';
const FORECAST = '#f4b563';
const CHALK = '#f3eedd';
const GHOST = '#95aab5';

let pen;
let stage;
let ctx;
let lw = 640;
let lh = 360;
let hits = [];

// Smooth deterministic value noise (for organic plasma, gas wisps, continents, and terrain!)
function vNoise(x, y, seed = 1) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = rand(ix, iy, seed, 17);
  const b = rand(ix + 1, iy, seed, 17);
  const c = rand(ix, iy + 1, seed, 17);
  const d = rand(ix + 1, iy + 1, seed, 17);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm(x, y, seed = 1) {
  return (
    vNoise(x, y, seed) * 0.55 +
    vNoise(x * 2.07 + 7.1, y * 2.03 + 3.4, seed + 3) * 0.3 +
    vNoise(x * 4.13 - 2.9, y * 4.09 + 5.7, seed + 9) * 0.15
  );
}

const box = (x, y, w, h, c) => {
  pen.fillStyle = c;
  pen.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
const dot = (x, y, c) => {
  pen.fillStyle = c;
  pen.fillRect(Math.round(x), Math.round(y), 1, 1);
};

function mixHex(a, b, t) {
  const k = clamp(t);
  const p = parseInt(a.slice(1), 16);
  const q = parseInt(b.slice(1), 16);
  const r = Math.round(((p >> 16) & 255) * (1 - k) + ((q >> 16) & 255) * k);
  const g = Math.round(((p >> 8) & 255) * (1 - k) + ((q >> 8) & 255) * k);
  const bl = Math.round((p & 255) * (1 - k) + (q & 255) * k);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

function pLine(x0, y0, x1, y1, col, dash = 0, phase = 0) {
  let ax = Math.round(x0);
  let ay = Math.round(y0);
  const bx = Math.round(x1);
  const by = Math.round(y1);
  const dx = Math.abs(bx - ax);
  const dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx - dy;
  let step = phase;
  pen.fillStyle = col;
  for (let i = 0; i < 1200; i++) {
    if (!dash || step % (dash * 2) < dash) pen.fillRect(ax, ay, 1, 1);
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      ax += sx;
    }
    if (e2 < dx) {
      err += dx;
      ay += sy;
    }
    step++;
  }
}

function pCurve(pts, col, dash = 0) {
  for (let i = 0; i < pts.length - 1; i++) {
    pLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], col, dash, i * 2);
  }
}

function pQuad(x0, y0, cx, cy, x1, y1, col, dash = 0, frac = 1) {
  const n = Math.max(12, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.4));
  const limit = Math.floor(n * clamp(frac, 0, 1));
  pen.fillStyle = col;
  for (let i = 0; i <= limit; i++) {
    if (dash && i % (dash * 2) >= dash) continue;
    const u = i / n;
    const v = 1 - u;
    const x = v * v * x0 + 2 * v * u * cx + u * u * x1;
    const y = v * v * y0 + 2 * v * u * cy + u * u * y1;
    pen.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  const lu = limit / n;
  const lv = 1 - lu;
  return [lv * lv * x0 + 2 * lv * lu * cx + lu * lu * x1, lv * lv * y0 + 2 * lv * lu * cy + lu * lu * y1];
}

function pEllipse(cx, cy, rx, ry, col, dash = 0, rot = 0) {
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const n = Math.max(24, Math.ceil(TAU * Math.max(rx, ry) * 1.25));
  pen.fillStyle = col;
  for (let i = 0; i < n; i++) {
    if (dash && i % (dash * 2) >= dash) continue;
    const a = (i / n) * TAU;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pen.fillRect(Math.round(cx + lx * cr - ly * sr), Math.round(cy + lx * sr + ly * cr), 1, 1);
  }
}

// Signature mark #1: Open ivory focus ring with clean top gap
function drawOpenRing(cx, cy, r, col = CHALK) {
  const n = Math.max(36, Math.ceil(TAU * r * 1.8));
  pen.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    let diff = a + Math.PI / 2;
    while (diff > Math.PI) diff -= TAU;
    while (diff < -Math.PI) diff += TAU;
    if (Math.abs(diff) < 0.24) continue;
    pen.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
  }
  box(cx, cy - r - 1, 1, 1, col);
}

// Signature mark #2: Player preview square endpoint
function drawPlayerTip(x, y, filled = true) {
  if (filled) {
    box(x - 1, y - 1, 3, 3, CHALK);
  } else {
    box(x - 2, y - 2, 5, 1, CHALK);
    box(x - 2, y + 2, 5, 1, CHALK);
    box(x - 2, y - 2, 1, 5, CHALK);
    box(x + 2, y - 2, 1, 5, CHALK);
    box(x - 1, y - 1, 3, 3, SPACE);
  }
}

// Signature mark #3: Agent endogenous forecast — hollow joint + warm #F4B563 arcs + blunt ends
function drawAgentForecast(fx, fy, cAx, cAy, eAx, eAy, cBx, cBy, eBx, eBy, t, chosenA = true) {
  const pulse = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(t * 2.2));
  const colA = chosenA ? FORECAST : '#cf9246';
  const colB = !chosenA ? FORECAST : '#cf9246';
  const tipA = pQuad(fx, fy, cAx, cAy, eAx, eAy, colA, chosenA ? 0 : 2, chosenA ? 1 : 0.94);
  const tipB = pQuad(fx, fy, cBx, cBy, eBx, eBy, colB, !chosenA ? 0 : 2, !chosenA ? 1 : 0.94);
  box(fx - 2, fy - 2, 5, 5, FORECAST);
  box(fx - 1, fy - 1, 3, 3, SPACE);
  if (pulse > 0.6) {
    box(tipA[0] - 1, tipA[1] - 1, 2, 2, colA);
    box(tipB[0] - 1, tipB[1] - 1, 2, 2, colB);
  }
}

function pixelHalo(cx, cy, r, col, alpha = 0.35, seed = 1) {
  const rr = Math.ceil(r);
  pen.save();
  pen.fillStyle = col;
  for (let dy = -rr; dy <= rr; dy++) {
    for (let dx = -rr; dx <= rr; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const f = (1 - d / r) ** 2 * alpha;
      if (rand(Math.round(cx + dx), Math.round(cy + dy), seed, 77) < f) {
        pen.fillRect(Math.round(cx + dx), Math.round(cy + dy), 1, 1);
      }
    }
  }
  pen.restore();
}

function starburstKnot(cx, cy, r, coreCol = HOT, armCol = '#f2c88d') {
  const x = Math.round(cx);
  const y = Math.round(cy);
  const n = Math.max(2, Math.round(r));
  for (let i = -n; i <= n; i++) {
    const fade = 1 - Math.abs(i) / (n + 1);
    if (fade > 0.25) {
      dot(x + i, y, fade > 0.65 ? coreCol : armCol);
      dot(x, y + i, fade > 0.65 ? coreCol : armCol);
    }
  }
  box(x - 1, y - 1, 3, 3, coreCol);
}

function drawBackdrop(s) {
  box(0, 0, lw, lh, SPACE);
  const count = 230;
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rand(s.seed, i, 11) * lw);
    const y = Math.floor(rand(s.seed, i, 12) * lh);
    const b = rand(s.seed, i, 13);
    dot(x, y, b > 0.91 ? '#e8e2d0' : b > 0.56 ? '#5c7894' : '#24354c');
  }
}

function addHit(id, x, y, r, kind, title, detail, ref = {}) {
  hits.push({ id, x, y, r, kind, title, detail, ...ref });
}

function regionScreen(r) {
  const sc = Math.min(lw / 560, lh / 315);
  return [lw * 0.5 + r.x * sc, lh * 0.49 + r.y * sc];
}

function renderCosmic(s, t, obs, preview) {
  drawBackdrop(s);
  const early = s.cosmos.Tcmb > 3000;

  if (typeof document !== 'undefined') {
    document.body.classList.toggle('bright', early);
  }

  if (early || s.year < 8e6) {
    pen.save();
    pen.globalAlpha = early ? 1 : clamp(1 - Math.log10(s.year / 380000) / 1.32);
    const grid = s.perturbation?.grid || [];
    const cols = s.perturbation?.cols || 16;
    const rows = s.perturbation?.rows || 10;
    const cellW = lw / cols;
    const cellH = lh / rows;
    for (let y = 0; y < lh; y += 2) {
      for (let x = 0; x < lw; x += 2) {
        const cx = Math.min(cols - 1, Math.floor(x / cellW));
        const cy = Math.min(rows - 1, Math.floor(y / cellH));
        const d = grid[cy * cols + cx] || 0;
        const n = fbm(x * 0.035 + t * 0.08, y * 0.035 - t * 0.04, s.seed);
        const micro = (rand(x, y, s.seed, 19) - 0.5) * 0.08;
        const v = clamp(0.18 + n * 0.78 + d * 0.9 + micro);
        const col =
          v < 0.42
            ? mixHex('#854c2b', '#c78a4a', v / 0.42)
            : v < 0.78
              ? mixHex('#c78a4a', '#ecc88d', (v - 0.42) / 0.36)
              : mixHex('#ecc88d', HOT, (v - 0.78) / 0.22);
        box(x, y, 2, 2, col);
      }
    }
    pen.restore();
    if (early) {
      const pk = regionScreen(s.regions[7]);
      const expandR = 11 + clamp(Math.log10(1 + s.year) / 5.5) * 14;
      drawOpenRing(pk[0], pk[1], expandR, '#22170e');
      addHit(
        'region:7',
        pk[0],
        pk[1],
        22,
        'region',
        s.regions[7].name,
        'Comoving density peak · Tcmb ' + s.cosmos.Tcmb.toPrecision(3) + ' K',
        { regionId: 7 },
      );
      return;
    }
  }

  const isRegionView = obs?.mode === 'region';
  const regionPts = s.regions.map(regionScreen);

  // Subtle deep cosmic haze along the filament spine (replaces noisy post-recombination confetti!)
  const seenEdge = new Set();
  for (const r of s.regions) {
    const p0 = regionPts[r.id];
    for (const nid of r.neighbors) {
      const key = r.id < nid ? r.id + ':' + nid : nid + ':' + r.id;
      if (
        seenEdge.has(key) ||
        (isRegionView && (!obs.regionViews[r.id].visible || !obs.regionViews[nid].visible))
      )
        continue;
      seenEdge.add(key);
      const p1 = regionPts[nid];
      const mx = (p0[0] + p1[0]) * 0.5;
      const my = (p0[1] + p1[1]) * 0.5;
      const nx = -(p1[1] - p0[1]);
      const ny = p1[0] - p0[0];
      const len = Math.max(1, Math.hypot(nx, ny));
      const bend = (rand(s.seed, r.id, nid, 55) - 0.5) * 0.46;
      const cx = mx + (nx / len) * len * bend;
      const cy = my + (ny / len) * len * bend;

      const count = Math.min(340, Math.floor(len * 3.1));
      for (let i = 0; i < count; i++) {
        const u = rand(s.seed, i, r.id, nid, 1);
        const v = 1 - u;
        const bx = v * v * p0[0] + 2 * v * u * cx + u * u * p1[0];
        const by = v * v * p0[1] + 2 * v * u * cy + u * u * p1[1];

        const g1 = rand(s.seed, i, r.id, nid, 2) + rand(s.seed, i, r.id, nid, 5) - 1;
        const g2 = rand(s.seed, i, r.id, nid, 3) + rand(s.seed, i, r.id, nid, 6) - 1;
        const width = 14 + 9 * Math.sin(u * Math.PI);
        const px = bx + g1 * width;
        const py = by + g2 * width * 0.85;
        const br = rand(s.seed, i, r.id, nid, 4);
        const core = Math.abs(g1) + Math.abs(g2) < 0.42;
        const col = core && br > 0.72 ? '#dde7ee' : br > 0.56 ? GAS : br > 0.24 ? '#3d698c' : '#192f4d';
        dot(px, py, col);
      }
    }
  }

  // Knots (nebula halo + diffraction starburst + IR shift)
  for (const r of s.regions) {
    const [kx, ky] = regionPts[r.id];
    const rv = isRegionView ? obs.regionViews[r.id] : null;
    if (isRegionView && !rv?.visible) continue;
    const ir = rv ? rv.irExcess || 0 : r.irExcess || 0;
    const act = rv ? rv.activity || 0 : r.activity || 0;
    const massScale = clamp((rv ? rv.inferredMass : r.mass) / 1.8, 0.55, 1.35);

    const haloCount = Math.round(230 * massScale);
    for (let i = 0; i < haloCount; i++) {
      const a = rand(s.seed, r.id, i, 90) * TAU;
      const rad = rand(s.seed, r.id, i, 91) ** 1.55 * 22 * massScale;
      const px = kx + Math.cos(a) * rad;
      const py = ky + Math.sin(a) * rad * 0.86;
      const warm = act > 0.05 && rand(s.seed, r.id, i, 92) < clamp(ir * 1.1);
      dot(px, py, warm ? (rad < 7 ? FORECAST : MINERAL) : rad < 7 ? HOT : GAS);
    }
    if (r.settlers && !isRegionView) galaxy(s, t, r, null, [kx, ky]);
    if (ir > 0.1) pixelHalo(kx, ky, 15 + ir * 14, MINERAL, clamp(ir * 0.5), r.id + 3);
    starburstKnot(kx, ky, 4 + massScale * 4, act > 0.1 ? '#ffead0' : HOT, ir > 0.2 ? FORECAST : GAS);

    const ageLabel =
      isRegionView && rv && !rv.self
        ? 'Light age ' + rv.ageGyr.toFixed(1) + ' Gyr · inferred mass ' + rv.inferredMass.toFixed(2)
        : r.plannerMode === 'autonomous'
          ? 'Autonomous · IR ' +
            Math.round(ir * 100) +
            '% · ' +
            (r.unbound ? r.comovingDistGly.toFixed(1) + ' Gly' : 'bound cluster')
          : r.plannerMode === 'centralized' && !r.hubAlive
            ? 'Hub lost · collectors active, no new forecasts'
            : (r.unbound ? r.comovingDistGly.toFixed(1) + ' Gly' : 'Bound filament knot') +
              ' · mass ' +
              r.mass.toFixed(2);
    addHit('region:' + r.id, kx, ky, 18, 'region', r.name, ageLabel, { regionId: r.id });
  }

  if (!isRegionView && s.regions[7]?.activity > 0.05) {
    const p7 = regionPts[7];
    const p10 = regionPts[10];
    const p13 = regionPts[13];
    for (const tr of s.transmissions) {
      if (tr.delivered || (tr.kind === 'beacon' && tr.from % 3)) continue;
      const a = regionPts[tr.from];
      const b = regionPts[tr.to];
      const mx = (a[0] + b[0]) * 0.5;
      const my = Math.min(a[1], b[1]) - 18;
      const frac = clamp((s.year - tr.emittedAt) / Math.max(1, tr.arriveAt - tr.emittedAt));
      const tip = pQuad(
        a[0],
        a[1],
        mx,
        my,
        b[0],
        b[1],
        tr.isReply ? SHALLOWS : CHALK,
        tr.canReturn ? 0 : 2,
        frac,
      );
      box(tip[0] - 1, tip[1] - 1, 2, 2, tr.isReply ? SHALLOWS : CHALK);
    }
    if (preview && preview.paths?.length === 2 && preview.title === 'High-gain transmission') {
      pQuad(p7[0], p7[1], (p7[0] + p10[0]) * 0.5, Math.min(p7[1], p10[1]) - 24, p10[0], p10[1], CHALK, 0, 1);
      drawPlayerTip(p10[0], p10[1], true);
      pQuad(p7[0], p7[1], (p7[0] + p13[0]) * 0.5, Math.min(p7[1], p13[1]) - 34, p13[0], p13[1], CHALK, 2, 1);
      drawPlayerTip(p13[0], p13[1], false);
    }
  }

  const parcelActive =
    !isRegionView && s.parcel && !s.parcel.resolved && firstEvent(s, 'clear') && s.host === null;
  if (parcelActive) {
    const [fx, fy] = regionPts[4];
    const [txA, tyA] = regionPts[7];
    const [txB, tyB] = regionPts[1];
    pQuad(fx, fy, (fx + txA) * 0.5, Math.min(fy, tyA) - 24, txA, tyA, CHALK, 0, 1);
    drawPlayerTip(txA, tyA, true);
    pQuad(fx, fy, (fx + txB) * 0.5, fy - 16, txB, tyB, CHALK, 2, 1);
    drawPlayerTip(txB, tyB, false);
    drawOpenRing(fx, fy, 13, CHALK);
    box(fx - 2, fy - 2, 5, 5, CHALK);
    box(fx - 1, fy - 1, 3, 3, SPACE);
    addHit('parcel', fx, fy, 20, 'parcel', 'Gas capture', 'Shear velocity determines capture basin');
  }

  for (const r of s.regions) {
    const fc = isRegionView ? obs.regionViews[r.id]?.forecast : r.forecast;
    if (!fc) continue;
    const [fx, fy] = regionPts[r.id];
    const bend1 = 22 + ((r.id * 7) % 14);
    const bend2 = 16 + ((r.id * 5) % 12);
    const swing = Math.sin(t * 0.35 + r.id) * 3;
    drawAgentForecast(
      fx,
      fy,
      fx + bend1 * 0.65,
      fy - 14 + swing,
      fx + bend1 + 12,
      fy - 4 + swing,
      fx + bend2 * 0.65,
      fy - 4 - swing * 0.5,
      fx + bend2 + 12,
      fy + 16,
      t + r.id,
      fc.chosen === 'A' || fc.chosen === 'near_reply',
    );
  }

  if (isRegionView) {
    const tile = 6;
    const visiblePts = obs.visibleIds.map((id) => regionPts[id]);
    for (let y = 0; y < lh; y += tile) {
      for (let x = 0; x < lw; x += tile) {
        const cx = x + tile * 0.5;
        const cy = y + tile * 0.5;
        let minD = 1e9;
        for (const [vx, vy] of visiblePts) {
          const d = Math.hypot(cx - vx, cy - vy);
          if (d < minD) minD = d;
        }
        const jitter = (rand(x, y, obs.regionId, 808) - 0.5) * 32;
        if (minD + jitter >= 56) {
          const stray = rand(x, y, obs.regionId, 909);
          if (stray > 0.962) {
            box(x, y, tile, tile, '#0e1a2e');
            dot(x + 2, y + 2, stray > 0.985 ? GAS : '#395273');
          } else {
            box(x, y, tile, tile, SPACE);
          }
        }
      }
    }
    const selfPt = regionPts[obs.regionId];
    drawOpenRing(selfPt[0], selfPt[1], 19, CHALK);
  } else if (!parcelActive && s.regions[7]?.activity > 0.05) {
    const fPt = regionPts[7];
    drawOpenRing(fPt[0], fPt[1], 19, CHALK);
  }
}

// 2. LOCAL STELLAR CLUSTER

function renderCluster(s, t) {
  if (typeof document !== 'undefined') document.body.classList.remove('bright');
  drawBackdrop(s);
  const cx = lw * 0.5;
  const cy = lh * 0.5;
  const sc = Math.min(lw, lh) / 86;

  // Dust lanes trace the collapsing clouds. Metal-rich shells scatter warm light.
  for (const cl of s.clouds) {
    const x = cx + cl.x * sc,
      y = cy + cl.y * sc;
    const size = ((cl.sun ? 11 : 21) * sc) / 4;
    const tilt = Math.atan2(cl.y, cl.x);
    for (let i = 0; i < 225; i++) {
      const u = rand(s.seed, cl.i, i, 777);
      const a = (TAU * (i % 3)) / 3 + u * 3.6 + t * 0.035 + rand(i, cl.i, 33) * 0.75;
      const dx = Math.cos(a) * u * size * 1.8,
        dy = Math.sin(a) * u * size * 0.67;
      const hue = rand(i, cl.i, 55);
      dot(
        x + dx * Math.cos(tilt) - dy * Math.sin(tilt),
        y + dx * Math.sin(tilt) + dy * Math.cos(tilt),
        hue > 0.97
          ? cl.metal > 0.1
            ? MINERAL
            : GAS
          : hue > 0.6
            ? cl.sun
              ? '#593f40'
              : '#264967'
            : hue > 0.32
              ? '#192d48'
              : '#102039',
      );
    }
  }

  for (let i = 0; i < s.clouds.length; i += 2) {
    const a = s.clouds[i];
    const b = s.clouds[(i + 5) % s.clouds.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 28) {
      pLine(cx + a.x * sc, cy + a.y * sc, cx + b.x * sc, cy + b.y * sc, '#12263d', 3);
    }
  }

  for (const sh of s.ejectaShells || []) {
    pEllipse(cx + sh.x * sc, cy + sh.y * sc, sh.r * sc, sh.r * sc * 0.92, GAS, 2);
  }
  for (const d of s.deliveries || []) {
    const a = s.clouds[d.from];
    const b = s.clouds[d.to];
    if (a && b) pLine(cx + a.x * sc, cy + a.y * sc, cx + b.x * sc, cy + b.y * sc, '#3d7478');
  }
  for (const f of s.flights || []) {
    const a = s.clouds[f.from];
    const b = s.clouds[f.to];
    if (!a || !b) continue;
    const u = clamp((s.year - f.depart) / Math.max(1, f.due - f.depart));
    const px = lerp(cx + a.x * sc, cx + b.x * sc, u);
    const py = lerp(cy + a.y * sc, cy + b.y * sc, u);
    pLine(cx + a.x * sc, cy + a.y * sc, cx + b.x * sc, cy + b.y * sc, '#4b5a68', 2);
    box(px - 1, py - 1, 3, 2, CHALK);
  }

  for (const cl of s.clouds) {
    const x = cx + cl.x * sc;
    const y = cy + cl.y * sc;
    if (cl.gas > 8 && !cl.sun) pixelHalo(x, y, 8 + cl.density * 6, GAS, 0.28, cl.i + 1);
    if (cl.cavity > 0.2) pEllipse(x, y, 6 + cl.cavity * 5, 5 + cl.cavity * 4, '#1b2c44', 3);
    if (cl.sun?.end <= s.year) {
      box(x - 1, y - 1, 2, 2, GHOST);
      continue;
    }
    if (cl.star) starburstKnot(x, y, 4, '#d9f4ff', GAS);
    else if (cl.sun) {
      const ir = cl.irExcess || 0;
      if (ir > 0.05) {
        pixelHalo(x, y, 10 + ir * 10, MINERAL, 0.45, cl.i + 5);
        pEllipse(x, y, 6 + ir * 3, 3, FORECAST, 2, -0.35);
      }
      starburstKnot(x, y, cl.systemId !== null ? 4 : 3, HOT, ir > 0.15 ? FORECAST : MINERAL);
    } else {
      box(x - 1, y - 1, 2, 2, cl.metal > 0.1 ? '#b89f82' : '#4a6882');
    }
    const label = cl.sun
      ? 'S' + cl.i + (cl.systemId !== null ? ' · planetary system' : '')
      : cl.star
        ? 'Massive star · C' + cl.i
        : 'Cloud ' + cl.i;
    const detail = cl.sun
      ? cl.sun.mass.toFixed(2) +
        ' M☉ · metals ' +
        cl.rocks.toFixed(3) +
        (cl.collectorCoverage > 0 ? ' · collectors ' + Math.round(cl.collectorCoverage * 100) + '%' : '')
      : 'Gas ' + Math.round(cl.gas) + ' · metals ' + cl.metal.toFixed(3);
    addHit('cloud:' + cl.i, x, y, 11, cl.systemId !== null ? 'system' : 'cloud', label, detail, {
      sysId: cl.systemId,
    });
  }

  if (s.parcel && !s.parcel.resolved) {
    const px = cx + s.parcel.x * sc;
    const py = cy + s.parcel.y * sc;
    const preview = previewGasCapture(s);
    if (preview?.paths?.length === 2) {
      pCurve(
        preview.paths[0].points.map(([a, b]) => [cx + a * sc, cy + b * sc]),
        CHALK,
        0,
      );
      const endA = preview.paths[0].points.at(-1);
      drawPlayerTip(cx + endA[0] * sc, cy + endA[1] * sc, true);
      pCurve(
        preview.paths[1].points.map(([a, b]) => [cx + a * sc, cy + b * sc]),
        CHALK,
        2,
      );
      const endB = preview.paths[1].points.at(-1);
      drawPlayerTip(cx + endB[0] * sc, cy + endB[1] * sc, false);
    }
    drawOpenRing(px, py, 10, CHALK);
    box(px - 1, py - 1, 3, 3, CHALK);
    addHit('parcel', px, py, 14, 'parcel', 'Gas parcel', 'Shear velocity determines capture basin');
  }
}

function renderSystem(s, t, sysId) {
  if (typeof document !== 'undefined') document.body.classList.remove('bright');
  drawBackdrop(s);
  const sys = s.systems.find((x) => x.id === sysId) || s.systems[0];
  if (!sys) {
    renderCluster(s, t);
    return;
  }
  const cx = lw * 0.48;
  const cy = lh * 0.5;
  const tilt = -0.34;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const flat = 0.46;
  const baseScale = Math.min(lw, lh) * 0.25;

  const projectOrbit = (a, angle) => {
    const lx = Math.cos(angle) * a * baseScale;
    const ly = Math.sin(angle) * a * baseScale * flat;
    return [cx + lx * ct - ly * st, cy + lx * st + ly * ct];
  };

  pixelHalo(cx, cy, baseScale * 0.72, '#8c4c34', 0.22, sys.id + 10);
  pixelHalo(cx, cy, baseScale * 0.45, '#e8954f', 0.28, sys.id + 11);
  for (let i = 0; i < 1650 * (1 - sys.dustClear * 0.95); i++) {
    const r = 0.3 + rand(s.seed, sys.id, i, 601) * 1.48;
    const ang = rand(s.seed, sys.id, i, 602) * TAU + (t * 0.015) / (r + 0.3);
    const [dx, dy] = projectOrbit(r, ang);
    const b = rand(s.seed, sys.id, i, 603);
    dot(dx, dy + (b - 0.5) * 4, b > 0.86 ? HOT : b > 0.5 ? '#c49f7b' : '#58697f');
  }

  for (const pl of sys.planets) {
    const isTarget = pl.id === 1;
    pEllipse(cx, cy, pl.a * baseScale, pl.a * baseScale * flat, isTarget ? SHALLOWS : '#8e7c6a', 0, tilt);
  }

  const sr = sys.retired ? 2 : 12;
  pixelHalo(cx, cy, sr * 2.1, FORECAST, 0.38, sys.id + 1);
  for (let dy = -sr; dy <= sr; dy++) {
    for (let dx = -sr; dx <= sr; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= sr) dot(cx + dx, cy + dy, d < sr * 0.72 ? HOT : '#f5d089');
    }
  }

  const surfPalette = {
    magma: ['#c95738', '#42201d'],
    stripped: ['#8f8780', '#2b2829'],
    ice: ['#d3eef5', '#345469'],
    steam: ['#d9cba8', '#453e38'],
    ocean: [SHALLOWS, '#0a3347'],
    temperate: [MOSS, '#10353a'],
    rocky: [MINERAL, '#302221'],
  };
  for (const pl of sys.planets) {
    const ang = pl.phase + (t * 0.05) / Math.max(0.4, pl.period);
    const [px, py] = projectOrbit(pl.a, ang);
    const pr = pl.id === 1 ? 5 : 3 + (pl.id % 2);
    const [lit, dark] = surfPalette[pl.surfaceType] || surfPalette.rocky;
    for (let dy = -pr; dy <= pr; dy++) {
      for (let dx = -pr; dx <= pr; dx++) {
        if (dx * dx + dy * dy <= pr * pr) {
          const sunLit = dx * (cx - px) + dy * (cy - py) > -pr * 1.2;
          dot(px + dx, py + dy, sunLit ? lit : dark);
        }
      }
    }
    const detail =
      pl.surfaceType +
      ' · ' +
      Math.round(pl.temp) +
      ' K · water ' +
      Math.round(pl.water * 100) +
      '% · atm ' +
      pl.air.toFixed(2);
    addHit(
      'planet:' + sys.id + ':' + pl.id,
      px,
      py,
      14,
      pl.worldId !== null ? 'world' : 'planet',
      pl.name,
      detail,
      {
        sysId: sys.id,
        worldId: pl.worldId,
        planetId: pl.id,
      },
    );
  }

  const scBody = sys.scattered?.[0];
  if (scBody && !scBody.crossed) {
    const prev = previewGrazingOrbit(s, sys.id, 0);
    const [bx, by] = projectOrbit(scBody.apocenter, -0.35);
    if (prev && prev.paths?.length === 2) {
      const target = sys.planets[1];
      const [tx, ty] = projectOrbit(target.a, 1.85);
      const tipA = pQuad(bx, by, bx + 4, by + 56, tx - 8, ty + 16, CHALK, 0, 1);
      drawPlayerTip(tipA[0], tipA[1], true);
      const tipB = pQuad(bx, by, bx - 16, by + 40, tx - 22, ty + 2, CHALK, 2, 1);
      drawPlayerTip(tipB[0], tipB[1], false);
    }
    drawOpenRing(bx, by, 10, CHALK);
    box(bx - 1, by - 1, 3, 3, HOT);
    addHit(
      'scattered:' + sys.id + ':0',
      bx,
      by,
      14,
      'scattered',
      'Icy body',
      'Right-click to compare grazing speeds (rₚ = u²/(2−u²))',
      { sysId: sys.id },
    );
  }
}

function drawConifer(x, y, h, dim) {
  const c0 = dim ? '#0e201f' : '#14332a';
  const c1 = dim ? '#162f2b' : CANOPY;
  const c2 = dim ? '#204238' : '#3d704a';
  const c3 = dim ? '#315244' : MOSS;
  box(x - 2, y, 7, 2, dim ? '#0a1618' : '#162c25');
  box(x - 1, y - 3, 2, 4, dim ? '#241c1a' : '#4a3529');
  const tiers = 3;
  for (let tier = 0; tier < tiers; tier++) {
    const baseY = y - 2 - tier * Math.floor(h * 0.25);
    const th = Math.floor(h * 0.45);
    const maxW = Math.floor(h * 0.48 - tier * 1.4);
    for (let k = 0; k <= th; k++) {
      const w = Math.max(0, Math.round(maxW * (1 - k / th)));
      const rowY = baseY - k;
      if (w === 0) {
        dot(x, rowY, c3);
        continue;
      }
      box(x - w, rowY, w * 2 + 1, 1, c0);
      box(x - w, rowY, w + 1, 1, c2);
      if (w > 1) box(x - w, rowY, Math.ceil(w * 0.52), 1, c3);
      else dot(x - w, rowY, c1);
    }
  }
}

function drawRockOutcrop(cx, cy, dim) {
  const top = dim ? '#393a40' : '#a1896d';
  const lit = dim ? '#4b4c52' : '#c4aa86';
  const side = dim ? '#202229' : '#594b3e';
  const shade = dim ? '#0d141c' : '#1a2b25';
  box(cx - 19, cy - 8, 38, 15, shade);
  const blocks = [
    [-15, -4, 17, 11, 8],
    [1, -6, 18, 13, 10],
    [-6, 1, 17, 10, 7],
  ];
  for (const [dx, dy, bw, bh, elev] of blocks) {
    box(cx + dx, cy + dy - elev, bw, elev + 4, side);
    box(cx + dx + 1, cy + dy - elev - 2, bw - 2, bh - 2, top);
    box(cx + dx + 2, cy + dy - elev - 2, Math.floor(bw * 0.48), 2, lit);
  }
}

function drawGrazer(x, y, coat, flip, dim) {
  const base = dim ? '#52493f' : coat;
  const hi = dim ? '#706352' : '#f2d89f';
  const leg = dim ? '#2a241f' : '#5c3c28';
  const d = flip ? -1 : 1;
  box(x - 4, y + 1, 9, 1, dim ? '#0e181e' : '#1f322a');
  box(x - 3, y - 3, 7, 3, base);
  box(x - 2, y - 3, 5, 1, hi);
  box(x + d * 3, y - 5, 3, 3, base);
  box(x + d * 3, y - 6, 1, 1, base);
  box(x + d * 5, y - 6, 1, 1, base);
  dot(x + d * 4, y - 4, '#181414');
  box(x - 2, y, 1, 2, leg);
  box(x + 2, y, 1, 2, leg);
}

function drawWorkshop(x, y, hasCombined, dim) {
  const roof = dim ? '#3a3230' : hasCombined ? '#d98a4a' : '#b86c43';
  const wall = dim ? '#403b36' : '#e6d5b2';
  const shade = dim ? '#211f1d' : '#7a5943';
  box(x - 9, y + 2, 18, 3, dim ? '#0d161b' : '#1a2d28');
  box(x - 7, y - 6, 9, 8, wall);
  box(x + 2, y - 6, 5, 8, shade);
  box(x - 3, y - 3, 2, 5, '#3b2c25');
  for (let i = 0; i < 6; i++) {
    box(x - 8 + i, y - 7 - i, 16 - i * 2, 1, i % 2 ? roof : mixHex(roof, HOT, 0.2));
  }
}

function renderSurface(s, t, obs, worldId) {
  if (typeof document !== 'undefined') document.body.classList.remove('bright');
  const w = s.worlds?.[worldId] || primaryWorld(s);
  if (!w) {
    renderSystem(s, t, s.systems[0]?.id);
    return;
  }
  if (w.extinct) {
    globe(s, t, null, s.systems.find((q) => q.id === w.sysId).planets[w.planetId]);
    return;
  }
  const m = terrain(s.seed, w.sysId);
  const isAnimalView = obs?.mode === 'animal';
  const dim = isAnimalView || obs.mode === 'machine';
  const cx = lw * 0.5;
  const cy = lh * 0.52;
  const encounter = w.animals.find((a) => a.focal);
  const factor = encounter ? 1.7 : w.towns.length ? 1.24 : 1;
  const scaleX = Math.min(lw / 48, Math.max(6, lh / 42)) * factor;
  const scaleY = scaleX * 0.66;
  const centerGX = encounter ? 53 : 49;
  const centerGY = encounter ? 33 : 31;
  const growth = clamp(w.biomass / 130);
  const project = (gx, gy) => [cx + (gx - centerGX) * scaleX, cy + (gy - centerGY) * scaleY];
  const unproject = (sx, sy) => [centerGX + (sx - cx) / scaleX, centerGY + (sy - cy) / scaleY];
  const phase = rand(s.seed, w.sysId, 600) * TAU;
  const riverCenter = (gy) => 42 + Math.sin(gy * 0.13 + phase * 0.2) * 3.8 + Math.cos(gy * 0.05) * 1.6;

  const step = 3;
  for (let sy = 0; sy < lh; sy += step) {
    for (let sx = 0; sx < lw; sx += step) {
      const [gx, gy] = unproject(sx, sy);
      const rc = riverCenter(gy);
      const rDist = Math.abs(gx - rc);
      const n = fbm(gx * 0.25, gy * 0.25, s.seed + 5);
      const speck = rand(sx, sy, s.seed, 313);
      const isRiver = rDist < 3.5 + (n - 0.5) * 0.9;
      const isBank = !isRiver && rDist < 4.3;
      const pathY = 33 + Math.sin(gx * 0.12) * 1.5;
      const isTrail =
        w.animals.length > 0 &&
        !isRiver &&
        ((Math.abs(gy - pathY) < 1.8 && Math.abs(gx - 48) < 28) || Math.abs(gx - (rc + 5.2)) < 1.45);

      let col;
      if (isRiver) {
        const edge = rDist > 2.35;
        const ripple = speck > 0.94 && Math.sin(t * 2.2 + gx * 0.8 + gy * 0.9) > 0.2;
        if (dim) {
          col = ripple ? '#2d5364' : edge ? '#1b3a4b' : '#112838';
        } else {
          col = ripple ? '#99e3cf' : edge ? '#288994' : n > 0.52 ? OCEAN : '#0e4c60';
        }
      } else if (isBank) {
        col = dim ? '#1d2d2c' : speck > 0.6 ? '#768d57' : '#4a6b48';
      } else if (isTrail) {
        col = dim ? (speck > 0.6 ? '#2e3338' : '#252930') : speck > 0.68 ? '#cfb382' : '#b89c6f';
      } else {
        col = dim
          ? n > 0.58
            ? '#1c302e'
            : '#142325'
          : n > 0.65
            ? '#7fa355'
            : n > 0.36
              ? '#567e46'
              : '#3e663d';
        if (!dim && speck > 0.93) col = MOSS;
      }
      if (!isRiver && growth < 1) {
        const height = n + 0.05 * Math.sin(gx * 0.9 + gy * 0.4) + 0.06 * speck;
        const wet = height < 0.4 + 0.12 * (w.tide || 0);
        const basalt = wet
          ? speck > 0.97
            ? SHALLOWS
            : height > 0.35
              ? '#226275'
              : '#10374b'
          : height < 0.49
            ? '#b88257'
            : height < 0.55
              ? '#8a5340'
              : height < 0.64
                ? '#533d40'
                : height < 0.68
                  ? '#947367'
                  : '#352e39';
        if (speck >= growth) col = basalt;
      }
      box(sx, sy, step, step, col);
    }
  }

  const drawQueue = [];
  for (const key in w.forest) {
    const gx = key % GRID_W,
      gy = Math.floor(key / GRID_W);
    const [x, y] = project(gx, gy);
    if (
      x < -15 ||
      x > lw + 15 ||
      y < -12 ||
      y > lh + 25 ||
      m.trail[key] ||
      Math.hypot(gx - 53, gy - 33) < 7.5 ||
      rand(+key, 51) > 0.54
    )
      continue;
    const h = 5 + Math.floor(w.forest[key] * 14);
    drawQueue.push({ sortY: y, draw: () => drawConifer(x, y, h, dim) });
  }
  // Map the actual dividing cells. Older strata remain visible along the banks.
  if (!w.animals.length) {
    const [vx, vy] = project(43, 31);
    for (let j = 0; j < 5; j++) {
      const x = vx + j * 5,
        y = vy + Math.sin(j) * 6;
      box(x - 3, y - 5, 7, 8, '#302730');
      box(x - 2, y - 6, 5, 2, MINERAL);
      dot(x, y - 6, HOT);
      for (let k = 0; k < 6; k++) dot(x + Math.sin(t + j + k) * 2, y - 8 - ((k * 5 + t * 6) % 30), GAS);
    }
    addHit(
      'vent',
      vx,
      vy,
      24,
      'vent',
      'Mineral pools',
      w.mat.length + ' cells · ' + w.collectives.length + ' colonies',
      { worldId: w.sysId },
    );
    if (!w.mat.length) drawOpenRing(vx + 8, vy, 19);
    for (const c of w.mat) {
      const [x, y] = project(c.i % GRID_W, Math.floor(c.i / GRID_W));
      const color = c.coop ? '#badd74' : c.g % 2 ? '#53cead' : '#4aae92';
      box(x - 3, y, 6, 4, '#143935');
      box(x - 3, y - 2, 6, 4, color);
      box(x - 2, y - 3, 3, 1, '#fffac2');
      dot(x + 1, y, c.coop ? HOT : CANOPY);
      addHit(
        'cell:' + c.id,
        x,
        y,
        5,
        'cell',
        'Lineage ' + c.root,
        'Generation ' + c.g + ' · ' + (c.coop ? 'shares nutrients' : 'feeds alone'),
        { worldId: w.sysId },
      );
    }
    if (w.oxygen > 0.08)
      for (let i = 0; i < 55; i++) {
        const y = (i * 17 + t * -0.8 + lh) % lh;
        const [x] = project(riverCenter(unproject(0, y)[1]) + Math.sin(i * 7) * 2.8, 0);
        dot(x, y, SHALLOWS);
      }
  }

  for (const f of w.fossils.slice(0, 10)) {
    const [gx, gy] = [f.i % GRID_W, Math.floor(f.i / GRID_W)];
    const [px, py] = project(gx, gy);
    box(px - 2, py, 4, 1, dim ? '#4d463c' : '#d99e57');
  }

  const [rx, ry] = project(m.outcrop.x, m.outcrop.y);
  if (!w.flags?.clearSightline)
    drawQueue.push({
      sortY: ry + 4,
      draw: () => drawRockOutcrop(rx, ry + (w.flags?.clearSightline ? 7 : 0), dim),
    });

  if (encounter)
    addHit(
      'rock',
      rx,
      ry - 6,
      14,
      'rock',
      'Outcrop',
      w.flags?.clearSightline ? 'Clear sightline' : 'Blocks the trail',
      { worldId: w.sysId },
    );
  for (const town of w.towns) {
    const [gx, gy] = [town.i % GRID_W, Math.floor(town.i / GRID_W)];
    const [px, py] = project(gx, gy);
    for (let i = 1; i < town.families; i++) {
      const x = px + Math.cos(i * 2.4) * Math.sqrt(i) * 14,
        y = py + Math.sin(i * 2.4) * Math.sqrt(i) * 10;
      pLine(px, py, x, y, '#a08763');
      drawQueue.push({
        sortY: y,
        draw: () => {
          box(x - 4, y - 6, 9, 6, '#ad7251');
          box(x - 5, y - 8, 11, 3, '#613940');
          box(x - 3, y - 10, 7, 2, '#cb855a');
          box(x, y - 4, 2, 3, w.power > 1 ? HOT : '#502f38');
          if (w.power > 1 && i % 2)
            for (let p = 0; p < 5; p++)
              box(x + 4 + Math.sin(p + t), y - 11 - ((t * 4 + p * 3) % 14), 2, 2, '#9caa9b');
        },
      });
    }
    drawQueue.push({ sortY: py + 4, draw: () => drawWorkshop(px, py, town.combinedApparatus, dim) });
    addHit(
      'town:' + town.id,
      px,
      py,
      14,
      'town',
      town.name,
      'Families ' +
        town.families +
        ' · procedures ' +
        town.procedures.join('/') +
        (town.combinedApparatus ? ' · combined P+V tested' : ''),
      { worldId: w.sysId },
    );
  }
  for (const tr of w.travelers) {
    const [px, py] = project(tr.x, tr.y);
    drawQueue.push({
      sortY: py + 3,
      draw: () => {
        box(px - 1, py - 4, 3, 5, dim ? '#5a5c61' : CHALK);
        dot(px, py - 5, FORECAST);
      },
    });
    addHit(
      'traveler:' + tr.id,
      px,
      py - 2,
      10,
      'traveler',
      'Route specialist',
      'Knows ' + (tr.known.join(', ') || 'nothing yet') + ' · period ' + tr.period,
      { worldId: w.sysId },
    );
  }

  for (const a of w.animals) {
    const [px, py] = project(a.x, a.y);
    if (isAnimalView && a.id !== obs.animalId && !obs.visibleAnimals.some((v) => v.id === a.id)) continue;
    drawQueue.push({
      sortY: py + 2,
      draw: () =>
        drawGrazer(px, py, a.focal ? '#e8bd73' : a.policy === 2 ? '#d9a45f' : '#b86c43', a.x < 46, false),
    });
    addHit(
      'animal:' + w.sysId + ':' + a.id,
      px,
      py - 2,
      a.focal ? 15 : 9,
      'animal',
      a.focal ? 'Grazer ' + a.id + ' (planner)' : 'Grazer ' + a.id,
      ['Reactive', 'Stateful', 'Model-based planner'][a.policy] +
        ' · food ' +
        a.food.toFixed(1) +
        (a.forecast?.evidenceAgeSec != null ? ' · last threat ' + a.forecast.evidenceAgeSec + ' s ago' : ''),
      { worldId: w.sysId, animalId: a.id },
    );
  }
  for (const pr of w.predators) {
    const visibleToAnimal = !isAnimalView || obs.visiblePredators.some((v) => v.id === pr.id);
    if (!visibleToAnimal) continue;
    const [px, py] = project(pr.x, pr.y);
    drawQueue.push({
      sortY: py + 2,
      draw: () => drawGrazer(px, py, '#b84c3a', true, false),
    });
    addHit(
      'predator:' + pr.id,
      px,
      py - 2,
      10,
      'predator',
      'Predator',
      pr.present ? 'Watching the trail' : 'Moved away behind trees',
      { worldId: w.sysId },
    );
  }

  for (const d of w.machines) {
    const [px, py] = project(d.x, d.y);
    drawQueue.push({
      sortY: py + 4,
      draw: () => {
        box(px - 6, py - 8, 12, 9, '#2b3947');
        box(px - 5, py - 7, 10, 7, '#4d6575');
        box(px - 1, py - 11, 2, 4, d.online ? SHALLOWS : '#6b757d');
        if (d.online) dot(px - 2, py - 4, FORECAST);
      },
    });
    addHit(
      'machine:' + w.sysId + ':' + d.id,
      px,
      py - 4,
      14,
      'machine',
      d.name,
      d.n +
        ' forecasts · error ' +
        (d.error / Math.max(1, d.n)).toFixed(3) +
        ' vs naive ' +
        (d.naive / Math.max(1, d.n)).toFixed(3) +
        ' · repairs ' +
        d.repairs,
      { worldId: w.sysId, machineId: d.id },
    );
  }

  drawQueue.sort((a, b) => a.sortY - b.sortY);
  for (const item of drawQueue) item.draw();

  if (isAnimalView) {
    const [ax, ay] = project(obs.x, obs.y);
    pixelHalo(ax, ay, 56, '#9fc29b', 0.16, 44);
    for (const mem of obs.remembered) {
      const [mx, my] = project(mem.x, mem.y);
      pEllipse(mx, my, 16, 7, '#d98c72', 3);
      pEllipse(mx, my, 11, 5, GHOST, 2);
      pEllipse(mx, my, 6, 3, '#e89d80', 2);
      if (Math.sin(t * 2.5) > -0.2) dot(mx, my, '#ffd1b8');
      addHit(
        'memory:' + mem.kind,
        mx,
        my,
        16,
        'memory',
        'Remembered threat',
        'Last detected ' + mem.ageSec + ' s ago (unseen since)',
        { worldId: w.sysId },
      );
    }
  }

  if (dim) {
    const [x, y] = project(obs.x, obs.y);
    const radius = scaleX * obs.senseRange;
    const grad = pen.createRadialGradient(x, y, radius * 0.4, x, y, radius * 1.28);
    grad.addColorStop(0, '#060c1800');
    grad.addColorStop(1, '#060c18ee');
    pen.fillStyle = grad;
    pen.fillRect(0, 0, lw, lh);
    hits = hits.filter((h) => Math.hypot(h.x - x, h.y - y) < radius);
  }
  const focal = encounter;
  if (focal?.forecast && (!dim || obs.animalId === focal.id)) {
    const fc = focal.forecast;
    const [fx, fy] = project(focal.x, focal.y);
    drawOpenRing(fx, fy - 2, 15, CHALK);
    for (const [k, path] of [
      ['direct', fc.pathA],
      ['cover', fc.pathB],
    ]) {
      const points = path.map((p) => project(...p));
      const chosen = fc.chosen === k;
      if (focal.journey && !chosen) continue;
      const cut = focal.journey?.index || 0;
      pCurve([[fx, fy], ...points.slice(cut)], chosen ? FORECAST : '#ca9364', chosen ? 0 : 3);
      const [xx, yy] = points.at(-1);
      box(xx - 2, yy - 2, 4, 4, FORECAST);
    }
  }
  for (const d of w.machines) {
    if (!d.forecast) continue;
    const [fx, fy] = project(d.x + 1, d.y - 1);
    drawAgentForecast(
      fx,
      fy,
      fx + 22,
      fy - 14,
      fx + 44,
      fy - 6,
      fx + 20,
      fy + 10,
      fx + 42,
      fy + 14,
      t + 1,
      d.forecast.chosen === 'service',
    );
  }
}

function renderOrbital(s, t, worldId) {
  if (typeof document !== 'undefined') document.body.classList.remove('bright');
  drawBackdrop(s);
  const w = s.worlds?.[worldId] || primaryWorld(s);
  const cx = lw * 0.5;
  const planetR = lh * 0.88;
  const planetCy = lh * 1.35;

  for (let y = Math.floor(lh * 0.42); y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const dx = x - cx;
      const dy = y - planetCy;
      const d = Math.hypot(dx, dy);
      if (d <= planetR) {
        const rim = d > planetR - 2.2;
        if (rim && Math.abs(dx) < 58) {
          dot(x, y, '#85e8d8');
          continue;
        }
        const n = fbm(x * 0.022, y * 0.032, s.seed + 91);
        const shore = n > 0.55 && n < 0.62;
        const land = n >= 0.55;
        const lit = rand(x, y, s.seed, 99);
        if (shore && lit > 0.86) dot(x, y, '#ffd485');
        else if (land && lit > 0.94) dot(x, y, '#c9a667');
        else if (land) dot(x, y, '#173842');
        else {
          const depth = clamp((planetR - d) / 48);
          dot(x, y, depth < 0.25 ? '#10445e' : depth < 0.65 ? '#0b2d42' : '#081f30');
        }
      }
    }
  }
  pEllipse(cx, planetCy, planetR + 28, planetR + 28, '#558ba6', 0);
  pEllipse(cx, planetCy, planetR + 34, planetR + 34, '#366075', 0);

  for (let i = -16; i <= 16; i++) {
    const ang = -Math.PI / 2 + i * 0.046;
    const mx = cx + Math.cos(ang) * (planetR + 30);
    const my = planetCy + Math.sin(ang) * (planetR + 30);
    if (mx < -10 || mx > lw + 10) continue;
    box(mx - 2, my - 1, 5, 3, '#3c617d');
    dot(mx - 1, my - 1, '#99c4d6');
    dot(mx + 1, my, FORECAST);
  }

  const stX = cx - 18;
  const stY = planetCy - planetR - 30;
  pixelHalo(stX, stY, 26, MINERAL, 0.26, 9);
  box(stX - 18, stY - 4, 36, 9, '#2e4e6e');
  box(stX - 12, stY - 12, 2, 24, HOT);
  box(stX + 10, stY - 12, 2, 24, HOT);
  box(stX - 4, stY - 15, 2, 30, HOT);
  box(stX + 3, stY - 15, 2, 30, HOT);
  box(stX - 8, stY - 4, 16, 8, '#5c7c99');
  drawOpenRing(stX, stY, 22, CHALK);
  drawAgentForecast(
    stX,
    stY,
    stX + 18,
    stY - 16,
    stX + 34,
    stY - 8,
    stX + 14,
    stY + 4,
    stX + 30,
    stY + 14,
    t,
    true,
  );

  const m0 = w?.minds?.[0],
    m1 = w?.minds?.[1];
  addHit(
    'station:' + w.sysId,
    stX,
    stY,
    24,
    'station',
    'Orbital station',
    m0?.forecast?.chosen || 'Charging · ' + Math.floor(w.stations[0]?.energy || 0) + ' of 30',
    { worldId: w.sysId },
  );
  if (!m1) {
    const energy = w.stations[0]?.energy || 0;
    for (let i = 0; i < 30; i++) box(stX - 30 + i * 2, stY + 30, 1, 2, i < energy ? FORECAST : '#455262');
    return;
  }
  const cpX = cx + 22 + Math.min(lw * 0.28, 110) * clamp((s.year - m1.born) / 480);
  const cpY = lh * 0.3;
  pQuad(stX + 12, stY - 12, stX + 60, cpY - 18, cpX, cpY, CHALK, 2, 1);
  starburstKnot(cpX, cpY, 4, HOT, FORECAST);
  drawOpenRing(cpX, cpY, 15, CHALK);
  drawAgentForecast(
    cpX,
    cpY,
    cpX + 18,
    cpY - 16,
    cpX + 36,
    cpY - 8,
    cpX + 20,
    cpY + 6,
    cpX + 34,
    cpY + 18,
    t + 1.4,
    false,
  );

  addHit(
    'mind:' + (w?.sysId ?? 0) + ':M1',
    cpX,
    cpY,
    18,
    'mind',
    'Outbound Copy (M1)',
    m1
      ? 'Last shared state ' +
          Math.round(s.year - m1.lastSharedYear) +
          ' yr ago · ' +
          m1.loadout +
          ' · ' +
          m1.forecast.chosen
      : 'Divergent spacecraft',
    { worldId: w?.sysId ?? 0 },
  );
}

// UNIFORM SQUARE-PIXEL RESIZE (fixes portrait 390x844 squishing!)

function resize() {
  if (!stage) return;
  const pxScale = window.innerWidth < 500 ? 1.5 : 2;
  lw = Math.max(240, Math.round(window.innerWidth / pxScale));
  lh = Math.max(240, Math.round(window.innerHeight / pxScale));
  stage.width = lw;
  stage.height = lh;
}

function init(canvasEl) {
  stage = canvasEl;
  ctx = stage.getContext('2d');
  pen = ctx;
  resize();
  window.addEventListener('resize', resize);
}

// Visible stellar associations. The same coordinates drive the aggregate field,
// the resolved disk, ship positions and the selected settlement's ancestry.
function galaxy(s, t, r, selection, small = null) {
  const sky = disk(s.seed, r.id);
  const cx = small?.[0] ?? lw / 2,
    cy = small?.[1] ?? lh * 0.48;
  const scale = (small ? 27 : Math.min(lw * 0.44, lh * 0.61)) / 47000;
  const point = (b) => [cx + (b.x * 0.96 + b.y * 0.26) * scale, cy + (b.y * 0.53 - b.x * 0.24) * scale];
  const ports = new Map(r.settlers?.map((p) => [p.i, p]) || []);
  const path = ancestry(r, selection);
  if (!small) drawBackdrop(s);
  if (!small) {
    for (let i = 0; i < 18500; i++) {
      const u = rand(i, s.seed, r.id, 1) ** 0.69;
      const a = ((i % 3) * TAU) / 3 + 4 * u + (rand(i, r.id, 13) - 0.5) * (1.4 - u * 0.5);
      const d = u * 47000;
      const [x, y] = point({ x: Math.cos(a) * d, y: Math.sin(a) * d });
      const c = rand(i, r.id, 11);
      dot(x, y, c > 0.987 ? GAS : c > 0.9 ? '#436480' : c > 0.55 ? '#223953' : '#122238');
    }
  }
  for (const b of sky) {
    if (b.born > s.year && b.i) continue;
    const [x, y] = point(b);
    const port = ports.get(b.i);
    const active = port && !port.lost && port.arrival <= s.year;
    const spent = b.i ? s.year > b.end : r.homeEnd && s.year > r.homeEnd;
    const color = spent
      ? '#47556a'
      : active
        ? FORECAST
        : b.m < 0.65
          ? '#a27063'
          : b.m < 1.1
            ? HOT
            : '#acd8ff';
    if (small) {
      dot(x, y, color);
      continue;
    }
    if (!spent) pixelHalo(x, y, active ? 11 : 6, active ? MINERAL : GAS, 0.36, b.i);
    if (active) {
      pEllipse(x, y, 5, 2, FORECAST, 2, -0.3);
      starburstKnot(x, y, 4, HOT, color);
    } else if (spent) {
      pLine(x - 1, y - 1, x + 1, y + 1, color);
      pLine(x - 1, y + 1, x + 1, y - 1, color);
    } else starburstKnot(x, y, Math.max(2, b.m * 3), color, '#4d6a82');
    const label = active ? 'Settlement' : spent ? 'Remnant' : port ? 'Ship approaching' : 'Star group';
    addHit(
      'site:' + r.id + ':' + b.i,
      x,
      y,
      6,
      'site',
      label + ' ' + b.i,
      active ? 'Generation ' + port.generation : '',
      { site: b.i, regionId: r.id },
    );
  }
  if (small) return;
  for (const p of ports.values()) {
    if (p.parent == null) continue;
    const [ax, ay] = point(sky[p.parent]),
      [bx, by] = point(sky[p.i]);
    const followed = path.includes(p);
    if (p.arrival > s.year || followed) {
      const f = clamp((s.year - p.launched) / (p.arrival - p.launched));
      pLine(ax, ay, bx, by, followed ? CHALK : '#778d98', followed ? 0 : 3);
      if (f < 1) box(lerp(ax, bx, f) - 1, lerp(ay, by, f) - 1, 3, 3, HOT);
    }
  }
  const [x, y] = point(sky[selection ?? 0]);
  drawOpenRing(x, y, selection == null ? 11 : 15);
  if (path.length) {
    const p = path[0],
      plan = p.plan;
    if (plan && plan.second != null) {
      for (const i of [plan.best, plan.second]) {
        const [tx, ty] = point(sky[i]);
        pQuad(x, y, (x + tx) * 0.5, (y + ty) * 0.5 - 12, tx, ty, FORECAST, i === plan.best ? 0 : 3);
      }
    }
  }
  if (r.sourceWorld != null) {
    const [ox, oy] = point(sky[0]);
    drawOpenRing(ox, oy, 8, GAS);
  }
}

// Sample a rotating globe in sphere coordinates, with a terminator and
// atmospheric rim. Latitude, cooling, ice, water and inhabited area are separate.
function globe(s, t, w, planet) {
  drawBackdrop(s);
  const cx = lw * 0.5,
    cy = lh * 0.47,
    r = Math.min(lw, lh) * 0.342;
  const seed = s.seed + planet.id * 193 + (w?.sysId || 0) * 961;
  const hot = clamp((planet.temp - 360) / 320);
  const wet = clamp(planet.water, 0, 0.92);
  const life = clamp((w?.biomass || 0) / 650);
  const clouds = clamp(planet.air * 0.24);
  const cities = w?.population || 0;
  const spin = t * 0.035;
  const sc = Math.max(1, Math.round(r / 90));
  for (let dy = -r; dy <= r; dy += sc) {
    const v = dy / r;
    const span = r * Math.sqrt(Math.max(0, 1 - v * v));
    for (let dx = -span; dx <= span; dx += sc) {
      const u = dx / r,
        z = Math.sqrt(Math.max(0, 1 - u * u - v * v));
      const d = u * 0.92 + v * 0.25;
      const lat = Math.asin(clamp(v * 0.96 - u * 0.25, -1, 1));
      const lon = Math.atan2(d, z) + spin;
      const sun = -0.78 * u - 0.46 * v + 0.42 * z;
      const x = lon * 3.3,
        y = lat * 4;
      const n = fbm(x + 3, y + 2, seed);
      const ice = Math.abs(lat) > 1.49 - clamp(planet.ice) * 1.5;
      const ocean = n < 0.34 + 0.31 * wet && planet.water > 0.1;
      const cloud = fbm(x * 1.8 + t * 0.08, y * 3 + Math.sin(x), seed + 99) > 0.78 - clouds * 0.55;
      const forest = n < 0.54 + life * 0.13 && life > 0.02;
      let c = ice
        ? '#c0dfdc'
        : hot > 0.2
          ? n > 0.57
            ? '#f5a250'
            : n > 0.43
              ? '#c44d28'
              : '#582838'
          : ocean
            ? n > 0.48
              ? '#248992'
              : '#155479'
            : forest
              ? '#68984e'
              : n > 0.63
                ? '#8d5946'
                : '#d4aa6e';
      if (cloud && !ice && planet.air > 0.16) c = hot > 0.2 ? '#cc9577' : '#d2dfcc';
      if (sun < 0.12) c = sun < -0.08 ? '#101c34' : mixHex('#0f2841', c, clamp(0.24 + sun * 3));
      if (z < 0.18 && sun > 0.02) c = planet.temp > 460 ? '#fac583' : '#98e5ed';
      if (!ocean && sun < 0.02 && cities && rand(Math.floor(x * 9), Math.floor(y * 10), seed) > 0.955)
        c = FORECAST;
      box(cx + dx, cy + dy, sc, sc, c);
    }
  }
  pEllipse(cx, cy, r + 3, r + 3, planet.temp > 460 ? '#a45236' : '#386782', 2);
  if (w) {
    const x = cx - r * 0.38,
      y = cy - r * 0.15;
    drawOpenRing(x, y, 12);
    addHit('world:' + w.sysId, x, y, r * 0.7, 'world', planet.name, Math.round(planet.temp) + ' K', {
      worldId: w.sysId,
      sysId: w.sysId,
    });
  }
}

function autoScale(s) {
  const w = primaryWorld(s);
  if (s.systems.length && s.systems.every((sys) => sys.retired) && !s.nodes.length) return { mode: 'cosmic' };
  if (s.regions[7].bornAt && s.year - s.regions[7].bornAt > 8e9) return { mode: 'cosmic' };
  if (s.regions[7].bornAt && s.deliveries.length && s.year - s.regions[7].bornAt > 2e7)
    return { mode: 'galaxy', regionId: 7 };
  if (s.nodes.length && s.tick - firstEvent(s, 'copy').tick > 6) return { mode: 'cluster' };
  if (w?.stations.length) return { mode: 'orbital', worldId: w.sysId };
  if (w && firstEvent(s, 'ocean', w.sysId) && !w.extinct && (!firstEvent(s, 'ice', w.sysId) || w.mat.length))
    return { mode: 'surface', worldId: w.sysId };
  if (w && s.tick - w.startTick >= 3) return { mode: 'globe', worldId: w.sysId };
  if (s.systems.length) return { mode: 'system', sysId: w?.sysId ?? s.systems[0].id };
  if (s.host !== null || s.bursts || s.year > 40e6) return { mode: 'cluster' };
  return { mode: 'cosmic' };
}
const levels = { cosmic: 0, galaxy: 1, cluster: 2, system: 3, orbital: 4, globe: 5, surface: 6 };
let previous, flight;
const layer = () => document.createElement('canvas');
let far, near;
function paint(s, t, cameraMode, observerRef, preview, other = null) {
  if (!ctx || !s) return;
  const view = cameraMode || autoScale(s),
    mode = view.mode;
  const w = s.worlds[view.worldId] || primaryWorld(s);
  const obs = observeFrom(s, observerRef);
  function frame(v, context) {
    pen = context;
    hits = [];
    pen.imageSmoothingEnabled = false;
    if (v.mode === 'cosmic') renderCosmic(s, t, obs, preview);
    else if (v.mode === 'galaxy') galaxy(s, t, s.regions[v.regionId ?? 7], v.site);
    else if (v.mode === 'globe' && s.systems.length) {
      const sys = s.systems.find((q) => q.id === (v.sysId ?? v.worldId)) || s.systems[0];
      const pl = sys.planets[v.planetId ?? 1];
      globe(s, t, s.worlds[pl.worldId], pl);
    } else if (v.mode === 'cluster') renderCluster(s, t);
    else if (v.mode === 'system') renderSystem(s, t, v.sysId ?? w?.sysId);
    else if (v.mode === 'surface') renderSurface(s, t, obs, v.worldId ?? w?.sysId);
    else if (v.mode === 'orbital' && w?.stations.length) renderOrbital(s, t, v.worldId ?? w.sysId);
    else renderCosmic(s, t, obs, preview);
    if (other && !observerRef && v.mode === 'surface') {
      const alt = other.worlds[w?.sysId];
      for (const h of hits.filter((h) => h.kind === 'animal')) {
        const a = w.animals.find((a) => a.id === h.animalId);
        const b = alt?.animals.find((b) => b.id === a.id);
        if (!a.focal || !b) continue;
        const sc = Math.min(lw / 48, Math.max(6, lh / 42)) * 1.7;
        const x = h.x + (b.x - a.x) * sc,
          y = h.y + (b.y - a.y) * sc * 0.66;
        if (Math.hypot(x - h.x, y - h.y) > 1) {
          pLine(h.x, h.y, x, y, CHALK, 3);
          drawGrazer(x, y, GHOST, false, true);
        }
        if (b.forecast && b.forecast.chosen !== a.forecast?.chosen) {
          const pts = b.forecast.chosen === 'direct' ? b.forecast.pathA : b.forecast.pathB;
          pCurve(
            pts.map(([x, y]) => [lw * 0.5 + (x - 53) * sc, lh * 0.52 + (y - 33) * sc * 0.66]),
            CHALK,
            2,
          );
        }
      }
    }
    return hits;
  }
  if (previous && mode !== previous.mode && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const inward = levels[previous.mode] < levels[mode];
    flight = { from: inward ? previous : view, to: inward ? view : previous, inward, start: t };
  }
  previous = view;
  if (flight && t - flight.start < 1.65) {
    far ??= layer();
    near ??= layer();
    for (const c of [far, near])
      if (c.width !== lw || c.height !== lh) {
        c.width = lw;
        c.height = lh;
      }
    const outer = frame(flight.from, far.getContext('2d'));
    const inner = frame(flight.to, near.getContext('2d'));
    const id = flight.to.worldId ?? flight.to.sysId ?? w?.sysId;
    const target = {
      cosmic: 'region:' + (flight.to.regionId ?? 7),
      galaxy: 'site:7:0',
      cluster: 'cloud:' + id,
      system: 'planet:' + id + ':1',
    }[flight.from.mode];
    const anchor = outer.find((h) => h.id === target) || { x: lw * 0.5, y: lh * 0.61 };
    const f = (t - flight.start) / 1.65;
    const q = flight.inward ? f : 1 - f,
      u = q * q * (3 - 2 * q);
    const x = lerp(anchor.x, lw / 2, u),
      y = lerp(anchor.y, lh / 2, u);
    const zoom = 1 + u * u * 7,
      r = 5 + Math.hypot(lw, lh) * 0.56 * u ** 1.8;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(far, x - anchor.x * zoom, y - anchor.y * zoom, lw * zoom, lh * zoom);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.clip();
    const scale = 0.1 + 0.9 * u;
    ctx.drawImage(near, x - (lw * scale) / 2, y - (lh * scale) / 2, lw * scale, lh * scale);
    ctx.restore();
    pen = ctx;
    pEllipse(x, y, r, r, GAS);
    hits = u > 0.85 ? inner : u < 0.06 ? outer : [];
  } else {
    flight = null;
    frame(view, ctx);
  }
  pen = ctx;
  return { obs, mode, hits };
}

function pick(clientX, clientY) {
  if (!stage) return null;
  const rect = stage.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * lw;
  const y = ((clientY - rect.top) / rect.height) * lh;
  return (
    hits
      .map((h) => ({ ...h, d: Math.hypot(h.x - x, h.y - y) }))
      .filter((h) => h.d <= Math.max(9, h.r))
      .sort((a, b) => a.d - b.d)[0] || null
  );
}

module.exports = { init, resize, autoScale, paint, pick };
