// Aeviternity 3.0 — Eight Nested Real-Scale Pixel-Art Dioramas (Polished).
// Every era renders its actual physical scale driven strictly by live state.story:
//   0 Genesis (plasma) -> 1 Stars (nebula filaments + SN) -> 2 Disk (accretion + comets) ->
//   3 Vents (deep-sea magma + chimneys + protocells) -> 4 Oxygen (stromatolites + Snowball) ->
//   5 Life (lush continent + coal strata + impacts) -> 6 Lights (rotating 3D pixel globe) ->
//   7 Apex (3D hero world + orbital ring + local stars / dead world).
let pxCtx;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const pBox = (x, y, w, h, c) => {
  pxCtx.fillStyle = c;
  pxCtx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
const pDot = (x, y, c) => pBox(x, y, 1, 1, c);

function pOval(x, y, rx, ry, c) {
  for (let a = -ry; a <= ry; a++) {
    const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (a / (ry + 0.2)) ** 2)));
    pBox(x - w, y + a, 2 * w + 1, 1, c);
  }
}

function pRing(cx, cy, r, c, skip = 1, phase = 0) {
  const n = Math.max(8, Math.ceil(r * Math.PI * 2));
  for (let i = 0; i < n; i += skip) {
    const a = (i / n) * Math.PI * 2 + phase;
    pDot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c);
  }
}

function pLine(x0, y0, x1, y1, c, skip = 1) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= steps; i += skip) {
    const u = i / steps;
    pDot(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, c);
  }
}

function pDiamond(x, y, r, c) {
  for (let a = 0; a < r; a++) {
    const w = 2 * (a + 1);
    pBox(x - w, y - r + a, w * 2, 1, c);
    pBox(x - w, y + r - 1 - a, w * 2, 1, c);
  }
}

function pMix(a, b, f) {
  const k = clamp(f);
  const p = parseInt(a.slice(1), 16);
  const q = parseInt(b.slice(1), 16);
  return (
    '#' +
    [16, 8, 0]
      .map((j) =>
        Math.round(((p >> j) & 255) * (1 - k) + ((q >> j) & 255) * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function pRamp(seq, n = 64) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const q = (i / n) * (seq.length - 1);
    const j = Math.floor(q);
    return pMix(seq[j], seq[Math.min(j + 1, seq.length - 1)], q - j);
  });
}

function drawSparkle(x, y, r, c) {
  pBox(x - r, y, r * 2 + 1, 1, c);
  pBox(x, y - r, 1, r * 2 + 1, c);
  pDot(x, y, '#fffbe6');
}

const N_TAB = Float32Array.from({ length: 128 * 128 }, (_, i) => rand(i, 71, 3));
function vNoise(x, y) {
  const a = Math.floor(x);
  const b = Math.floor(y);
  let u = x - a;
  let v = y - b;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const f = (ix, iy) => N_TAB[(ix & 127) + ((iy & 127) << 7)];
  return (1 - v) * ((1 - u) * f(a, b) + u * f(a + 1, b)) + v * ((1 - u) * f(a, b + 1) + u * f(a + 1, b + 1));
}
function fbm(x, y) {
  return vNoise(x, y) * 0.52 + vNoise(x * 2 + 11, y * 2 + 7) * 0.28 + vNoise(x * 4 + 3, y * 4 + 19) * 0.2;
}

function fitBuffer(canvas, pxTarget) {
  const vw = canvas.clientWidth || innerWidth;
  const vh = canvas.clientHeight || innerHeight;
  const targetW = Math.max(180, Math.round(vw / pxTarget));
  const targetH = Math.max(180, Math.round(vh / pxTarget));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  return { vw, vh, targetW, targetH };
}

function fillDitherSky(w, h, pal, warp = 0) {
  const maxI = pal.length - 1;
  for (let y = 0; y < h; y += 2) {
    const f = y / h;
    for (let x = 0; x < w; x += 2) {
      const b = (BAYER4[((x >> 1) & 3) + (((y >> 1) & 3) << 2)] / 16 - 0.5) * 0.14;
      const idx = Math.round(clamp(f * 0.94 + Math.sin(x * 0.025) * warp + b) * maxI);
      pBox(x, y, 2, 2, pal[idx]);
    }
  }
}

// Precomputed offscreen pixel buffers for silky 60fps Era 0 plasma & Era 1 cosmic web!
const BUF_W = 480;
const BUF_H = 288;
const plasmaCanvas = document.createElement('canvas');
plasmaCanvas.width = BUF_W;
plasmaCanvas.height = BUF_H;
const webCanvas = document.createElement('canvas');
webCanvas.width = BUF_W;
webCanvas.height = BUF_H;

(() => {
  // Era 0: Sunlit amber-peach-cream recombination plasma.
  const hotPal = pRamp(['#2c162b', '#6d2a40', '#b2483e', '#e57c43', '#f7b25c', '#ffe39a', '#fff8e0'], 64);
  const pCtx = plasmaCanvas.getContext('2d');
  const pImg = pCtx.createImageData(BUF_W, BUF_H);
  // Era 1: Painterly ridged cosmic-web nebula filaments (zero wireframes!).
  const webPal = pRamp(['#040812', '#091529', '#132a47', '#214d6b', '#417185', '#9d605d', '#e59a64', '#fff0c4'], 64);
  const wCtx = webCanvas.getContext('2d');
  const wImg = wCtx.createImageData(BUF_W, BUF_H);
  for (let y = 0; y < BUF_H; y++) {
    for (let x = 0; x < BUF_W; x++) {
      const dx = (x - BUF_W / 2) / 145;
      const dy = (y - BUF_H / 2) / 118;
      const r = Math.hypot(dx, dy);
      const bayer = (BAYER4[(x & 3) + ((y & 3) << 2)] / 16 - 0.5) * 0.07;

      const n1 = fbm(dx * 2.2 + 3, dy * 2.0 + 11);
      const n2 = fbm(dx * 3.9 + n1 * 2.1, dy * 3.5 - n1 * 1.7);
      const vp = clamp(clamp(1.15 - r * 0.66) * 0.52 + n2 * 0.42 + Math.exp(-r * r * 5.0) * 0.34 + bayer);
      const pc = parseInt(hotPal[Math.round(vp * 64)].slice(1), 16);

      // Ridged noise creates organic cosmic-web filaments & dark voids!
      const warpX = dx * 2.1 + fbm(dx * 1.4 + 2, dy * 1.4 + 7) * 1.4;
      const warpY = dy * 2.1 + fbm(dx * 1.4 + 9, dy * 1.4 - 3) * 1.4;
      const ridge1 = 1 - Math.abs(fbm(warpX + 1.2, warpY - 2.3) * 2 - 1);
      const ridge2 = 1 - Math.abs(fbm(warpX * 1.9 - 3, warpY * 1.9 + 5) * 2 - 1);
      const fil = Math.pow(clamp(ridge1 * 0.7 + ridge2 * 0.45), 2.7);
      const vw = clamp(0.05 + fil * (0.48 + Math.exp(-r * r * 0.9) * 0.42) + Math.exp(-r * r * 4.5) * 0.24 + bayer * 0.8);
      const wc = parseInt(webPal[Math.round(vw * 64)].slice(1), 16);

      const idx = (y * BUF_W + x) * 4;
      pImg.data[idx] = pc >> 16; pImg.data[idx + 1] = (pc >> 8) & 255; pImg.data[idx + 2] = pc & 255; pImg.data[idx + 3] = 255;
      wImg.data[idx] = wc >> 16; wImg.data[idx + 1] = (wc >> 8) & 255; wImg.data[idx + 2] = wc & 255; wImg.data[idx + 3] = 255;
    }
  }
  pCtx.putImageData(pImg, 0, 0);
  wCtx.putImageData(wImg, 0, 0);
})();

function drawCover(ctx, src, dw, dh, pad = 0) {
  const scale = Math.max((dw + pad * 2) / src.width, (dh + pad * 2) / src.height);
  const rw = (dw + pad * 2) / scale;
  const rh = (dh + pad * 2) / scale;
  ctx.drawImage(src, (src.width - rw) / 2, (src.height - rh) / 2, rw, rh, -pad, -pad, dw + pad * 2, dh + pad * 2);
}

// ---------- ERA 0: GENESIS (380 kyr Recombination Plasma & Acoustic Ripples) ----------
function renderGenesis(ctx, vw, vh, w, h, st, now) {
  const coolFrac = clamp((3050 - st.surfaceT) / 2950);
  pBox(0, 0, w, h, '#060c18');
  ctx.save();
  ctx.globalAlpha = clamp(1 - coolFrac * 0.78, 0.22, 1);
  ctx.translate(Math.sin(now * 0.22) * 5, Math.cos(now * 0.17) * 4);
  drawCover(ctx, plasmaCanvas, w, h, 10);
  ctx.restore();

  const nRip = Math.round(3 + st.ripples * 5);
  for (let i = 0; i < nRip; i++) {
    const rx = (0.18 + rand(i, 17, 2) * 0.64) * w;
    const ry = (0.2 + rand(i, 31, 4) * 0.6) * h;
    const phase = ((now * 16 + i * 24) % 95) * (0.65 + st.ripples * 0.55);
    pRing(rx, ry, phase, coolFrac > 0.6 ? '#8ea8d944' : '#fff6d84c', 3, now * 0.1);
    pOval(rx, ry, 2 + Math.round(st.ripples * 2), 2 + Math.round(st.ripples * 2), coolFrac > 0.55 ? '#5974ad33' : '#fff4cf38');
  }
  return [{ kind: 'plasma', x: vw / 2, y: vh / 2, r: 999 }];
}

// ---------- ERA 1: STARS (Painterly Collapsing Cosmic Web & Supernovae) ----------
function renderStars(ctx, vw, vh, w, h, s, st, now) {
  pBox(0, 0, w, h, '#040812');
  // Subtle gravitational zoom inward as st.collapse advances!
  const zoom = 1.0 + st.collapse * 0.24;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(zoom, zoom);
  ctx.rotate(now * 0.008);
  ctx.translate(-w / 2, -h / 2);
  drawCover(ctx, webCanvas, w, h, 26);
  ctx.restore();

  // Warm rose-gold dust tint shifting brighter as supernovae enrich heavyZ!
  if (st.heavyZ > 0.05) {
    ctx.fillStyle = `rgba(214, 118, 66, ${(st.heavyZ * 0.14).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Scattered blue-white Population III star clusters blooming inside dense web ridges!
  const hits = [];
  for (let i = 0; i < 42; i++) {
    const sx = (0.08 + rand(s.seed, i, 19) * 0.84) * w;
    const sy = (0.08 + rand(s.seed, i, 41) * 0.84) * h;
    const tw = Math.sin(now * 3.1 + i * 1.9);
    if (i < 16 && (st.collapse > 0.08 || i < 8)) {
      pOval(sx, sy, 6, 5, i % 3 ? '#7ac8ff1e' : '#ffcf881e');
      drawSparkle(sx, sy, tw > 0.35 ? 3 : 2, i % 3 ? '#bfe8ff' : '#fff0c4');
      hits.push({ kind: 'knot', id: i, x: (sx / w) * vw, y: (sy / h) * vh, r: 22 });
    } else {
      pDot(sx, sy, i % 5 === 0 ? '#ffe5b0cc' : '#a8d5ffaa');
    }
  }

  // Luminous layered supernova blast wave!
  if (st.snBurst > 0) {
    const bi = st.snCount % 16;
    const bx = (0.18 + rand(s.seed, bi, 19) * 0.64) * w;
    const by = (0.2 + rand(s.seed, bi, 41) * 0.6) * h;
    const prog = (14 - Math.min(14, st.snBurst)) / 14;
    const rr = 10 + prog * 88;
    pOval(bx, by, Math.round(28 * (1 - prog * 0.6)), Math.round(24 * (1 - prog * 0.6)), '#ff9d5433');
    pOval(bx, by, Math.max(2, Math.round(11 * (1 - prog * 0.8))), Math.max(2, Math.round(11 * (1 - prog * 0.8))), '#fff8e0');
    pRing(bx, by, rr, '#ffd07acc', 2);
    pRing(bx, by, rr + 4, '#e66c4c99', 3);
    pRing(bx, by, rr * 0.72, '#8eeaffbb', 3);
  }
  return hits;
}

// ---------- ERA 2: DISK (Protoplanetary Accretion Disk & Icy Comets) ----------
function renderDisk(ctx, vw, vh, w, h, s, st, now) {
  fillDitherSky(w, h, pRamp(['#050a14', '#0b1424', '#131d2e'], 10), 0.01);
  for (let i = 0; i < 180; i++) {
    pDot(rand(i, 23) * w, rand(i, 53) * h, i % 9 === 0 ? '#ffe5b499' : '#9bbbd155');
  }
  const cx = Math.round(w / 2);
  const cy = Math.round(h * 0.49);
  const tilt = 0.42;
  const maxR = Math.min(w * 0.42, h * 0.72);
  const diskPal = pRamp(['#3c2128', '#753930', '#b8683a', '#e8a258', '#ffd98e'], 16);
  const gapR = (0.34 + (st.orbitAu - 0.8) * 0.25) * maxR;
  for (let i = 0; i < 1300; i++) {
    const u = 0.14 + Math.pow(rand(i, 12, 5), 0.78) * 0.86;
    const r = u * maxR;
    if (st.diskAccretion > 0.25 && Math.abs(r - gapR) < 6 + st.diskAccretion * 10 && i % 5 !== 0) continue;
    const ang = rand(i, 29, 8) * Math.PI * 2 + now * (0.28 / (0.25 + u));
    const heat = clamp((1 - u) * 1.15 - (1 - st.heavyZ) * 0.2);
    pDot(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * tilt, diskPal[Math.round(heat * 16)] + (u > 0.78 ? '77' : 'cc'));
  }
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    pDot(cx + Math.cos(a) * maxR * 0.62, cy + Math.sin(a) * maxR * 0.62 * tilt, '#8ad9ff3a');
  }
  const starR = Math.round(10 + st.starMass * 8);
  const starCore = st.starMass > 1.05 ? '#fff8e2' : st.starMass < 0.92 ? '#ffd28e' : '#ffebb0';
  pOval(cx, cy, starR + 14, Math.round((starR + 14) * 0.85), '#f59e4c1a');
  pOval(cx, cy, starR + 6, Math.round((starR + 6) * 0.85), '#ffba6644');
  pOval(cx, cy, starR, Math.round(starR * 0.88), starCore);
  pOval(cx, cy, Math.max(3, Math.round(starR * 0.55)), Math.max(3, Math.round(starR * 0.48)), '#ffffff');

  const hits = [];
  const bodies = [
    { name: 'inner', r: maxR * 0.24, ang: now * 0.75 + 1.1, size: 3, col: '#b85b3f', hi: '#f2a46d' },
    { name: 'home',  r: gapR,        ang: now * 0.42 + 0.4, size: Math.round(5 + st.diskAccretion * 3), col: st.water > 0.35 ? '#2b86a8' : '#a84b36', hi: st.water > 0.35 ? '#9cecff' : '#ffb86b' },
    { name: 'outer', r: maxR * 0.72, ang: now * 0.2 + 2.7,  size: 8, col: '#c9a678', hi: '#f2dfc2' },
    { name: 'ice',   r: maxR * 0.9,  ang: now * 0.13 + 4.9, size: 5, col: '#5c9eb8', hi: '#c2f0ff' },
  ];
  for (const b of bodies) {
    const px = cx + Math.cos(b.ang) * b.r;
    const py = cy + Math.sin(b.ang) * b.r * tilt;
    pOval(px, py, b.size, b.size, b.col);
    pOval(px - 1, py - 1, Math.max(1, b.size - 2), Math.max(1, b.size - 2), b.hi);
    if (b.name === 'home') {
      pRing(px, py, b.size + 4, '#ffcf72bb', 2, now * 0.4);
      hits.push({ kind: 'proto', x: (px / w) * vw, y: (py / h) * vh, r: 28 });
    }
  }
  const nComets = Math.round(2 + st.cometFlux * 4);
  for (let i = 0; i < nComets; i++) {
    const prog = (now * 0.35 + i * 0.31) % 1;
    const ang0 = i * 1.9 + 0.5;
    const r = lerp(maxR * 0.98, gapR, prog);
    const kx = cx + Math.cos(ang0 + prog * 0.4) * r;
    const ky = cy + Math.sin(ang0 + prog * 0.4) * r * tilt;
    pLine(kx, ky, kx + Math.cos(ang0) * 14, ky + Math.sin(ang0) * 6, '#9cf0ffaa', 1);
    pOval(kx, ky, 2, 2, '#eefcff');
  }
  return hits;
}

// ---------- ERA 3: VENTS (Abyssal Cutaway, Swirling Magma & Organic Chimneys) ----------
function renderVents(ctx, vw, vh, w, h, s, st, now) {
  fillDitherSky(w, h, pRamp(['#13526c', '#0b364d', '#062033', '#03111f', '#020a14'], 20), 0.02);

  // Shimmering ocean surface strip & smooth gentle underwater light shafts.
  for (let x = 0; x < w; x += 2) {
    const wy = 9 + Math.round(Math.sin(x * 0.055 + now * 1.9) * 2);
    pBox(x, 0, 2, wy, '#2e95ad');
    pBox(x, wy, 2, 2, '#8ef5ebaa');
  }
  for (let i = 0; i < 60; i++) {
    const sx = (rand(i, 11) * w + Math.sin(now * 0.4 + i) * 8 + w) % w;
    const sy = (rand(i, 29) * h * 0.72 + now * (4 + (i % 4))) % (h * 0.74);
    pDot(sx, sy, '#b2e4eb44');
  }

  // Sculpted seabed crust + organic 2D fbm molten magma chamber (NO barcode stripes!).
  const floorY = Math.round(h * 0.72);
  const magmaPal = pRamp(['#231317', '#541e1d', '#9e3824', '#e36e30', '#ffc45e'], 12);
  for (let y = floorY - 10; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const fy = floorY + Math.round(fbm(x * 0.025, 1.4) * 14) - 6;
      if (y < fy) continue;
      const depth = y - fy;
      if (depth < 6) pBox(x, y, 2, 2, (x + y) % 8 === 0 ? '#4c5960' : '#323f45');
      else if (depth < 16) {
        const crack = fbm(x * 0.08, y * 0.08);
        pBox(x, y, 2, 2, crack > 0.62 - st.coreHeat * 0.14 ? '#9e3a28' : '#212930');
      } else {
        const m = clamp(fbm(x * 0.035 + now * 0.08, y * 0.055) * (0.65 + st.coreHeat * 0.55));
        pBox(x, y, 2, 2, magmaPal[Math.round(m * 12)]);
      }
    }
  }

  // Three organic craggy sulfide hydrothermal chimneys + layered soft billowing plumes!
  const vents = [
    { x: Math.round(w * 0.28), tall: 56, base: 20 },
    { x: Math.round(w * 0.50), tall: 74, base: 24 },
    { x: Math.round(w * 0.72), tall: 50, base: 18 },
  ];
  const hits = [];
  for (let vi = 0; vi < vents.length; vi++) {
    const v = vents[vi];
    const vy = floorY + 2;
    const plumeCount = Math.round(18 + st.ventFlux * 28);
    for (let k = 0; k < plumeCount; k++) {
      const life = (now * (0.38 + st.ventFlux * 0.32) + k * 0.085 + vi * 0.3) % 1;
      const px = v.x + Math.sin(now * 1.9 + k * 1.3 + vi) * (6 + life * 28);
      const py = vy - v.tall - life * (h * 0.55);
      const pr = Math.round(4 + life * 16);
      const pCol = life < 0.18 ? '#ffcf8044' : life < 0.5 ? '#5edbc928' : '#3d8ea618';
      pOval(px, py, pr, Math.round(pr * 0.7), pCol);
    }
    for (let y = 0; y < v.tall; y += 2) {
      const u = y / v.tall;
      const rw = Math.round(lerp(v.base, 6, u) + (fbm(y * 0.12 + vi, vi * 3) - 0.5) * 6);
      for (let q = -rw; q < rw; q += 2) {
        const shade = (q / Math.max(1, rw));
        const n = fbm((v.x + q) * 0.14, (vy - y) * 0.14);
        const col = shade < -0.25 ? (n > 0.55 ? '#667570' : '#4a5656') : shade > 0.35 ? '#262e33' : '#374245';
        pBox(v.x + q, vy - y, 2, 2, u > 0.8 && Math.abs(q) < 4 ? '#9ae8d8' : col);
      }
    }
    pOval(v.x, vy - v.tall, 5, 2, st.coreHeat > 0.55 ? '#ffcf72' : '#7ee3cb');
    hits.push({ kind: 'vent', id: vi, x: (v.x / w) * vw, y: ((vy - v.tall * 0.7) / h) * vh, r: 30 });
  }

  const nCells = Math.round(st.protocells * 18);
  for (let i = 0; i < nCells; i++) {
    const v = vents[i % vents.length];
    const cy = (floorY - v.tall - ((now * (10 + (i % 5)) + i * 27) % (h * 0.56)));
    const cx = v.x + Math.sin(now * 1.1 + i * 2.1) * (16 + (i % 4) * 11);
    pRing(cx, cy, 4, '#7ee3cbcc', 1);
    pOval(cx, cy, 2, 2, '#1f646b88');
    pDot(cx + Math.round(Math.cos(now * 4 + i)), cy + Math.round(Math.sin(now * 4 + i)), '#ffe48f');
    if (i < 6) hits.push({ kind: 'cell', id: i, x: (cx / w) * vw, y: (cy / h) * vh, r: 16 });
  }
  return hits;
}

// ---------- ERA 4: OXYGEN (Organic Stromatolites -> Great Oxidation -> Snowball Earth) ----------
function renderOxygen(ctx, vw, vh, w, h, s, st, now) {
  const hz = Math.round(h * 0.48);
  const methaneSky = ['#5c2f24', '#8f4d30', '#c77c44', '#e8af6d'];
  const oxygenSky = ['#1c4f82', '#3a84bd', '#79c2e8', '#c8ecfa'];
  const snowSky = ['#6d8ba3', '#9fbcd1', '#d6e7f2', '#f2f8fc'];
  const skyRamp = pRamp(
    methaneSky.map((mc, i) => pMix(pMix(mc, oxygenSky[i], clamp(st.o2 * 1.45)), snowSky[i], clamp(st.iceFrac * 0.85))),
    14,
  );
  fillDitherSky(w, hz, skyRamp, 0.015);

  const sunX = Math.round(w * 0.72);
  const sunY = Math.round(hz * 0.34);
  pOval(sunX, sunY, 20, 20, '#fff2c226');
  pOval(sunX, sunY, 10, 10, st.iceFrac > 0.6 ? '#eef7ff' : '#fff5d1');

  const seaPal = pRamp(
    ['#1d5d6b', '#144454', '#0d2d3b', '#081b26'].map((c) => pMix(c, '#2b6f94', st.o2 * 0.45)),
    12,
  );
  for (let y = hz; y < h; y += 2) {
    pBox(0, y, w, 2, seaPal[Math.round(clamp((y - hz) / (h - hz)) * 12)]);
  }
  for (let x = 0; x < w; x += 2) {
    const sy = hz + Math.round(Math.sin(x * 0.07 + now * 2.1) * 1.2);
    pBox(x, sy, 2, 2, st.iceFrac > 0.2 ? '#e9f7ff' : '#c4f7ffaa');
  }

  // Seabed + Banded Iron Formation rust stripes!
  const bedY = Math.round(h * 0.8);
  for (let x = 0; x < w; x += 2) {
    const by = bedY + Math.round(fbm(x * 0.04, 2.2) * 8);
    pBox(x, by, 2, 4, st.oxidized ? '#7d3a2f' : '#3d4c49');
    pBox(x, by + 4, 2, 6, '#363b3e');
    if (st.o2 > 0.15) pBox(x, by + 10, 2, Math.round(st.o2 * 8), '#8f392c');
    pBox(x, by + 10 + Math.round(st.o2 * 8), 2, h - by, '#23282e');
  }

  // Rounded organic mossy stromatolite mounds (no zebra stripes!).
  const hits = [];
  for (let i = 0; i < 6; i++) {
    const mx = Math.round((0.14 + i * 0.145) * w);
    const mh = 18 + (i % 3) * 7;
    const mr = 14 + (i % 2) * 4;
    const my = bedY + 3;
    for (let y = 0; y < mh; y += 2) {
      const f = y / mh;
      const rw = Math.round(mr * Math.sqrt(Math.max(0.05, 1 - f * f * 0.92)));
      for (let q = -rw; q < rw; q += 2) {
        const light = clamp(0.5 - q / Math.max(1, rw * 1.6) + f * 0.35 + (fbm((mx + q) * 0.15, (my - y) * 0.15) - 0.5) * 0.35);
        pBox(mx + q, my - y, 2, 2, pMix('#1e4a44', '#7fd18a', light));
      }
    }
    const nB = Math.round(2 + st.o2 * st.photosynthRate * 9);
    for (let b = 0; b < nB; b++) {
      const life = (now * 0.45 + b * 0.19 + i * 0.11) % 1;
      const bx = mx + Math.sin(now * 2.5 + b + i) * 5 + (b - nB / 2) * 2;
      const by = my - mh - life * (bedY - mh - hz - 2);
      pRing(bx, by, b % 3 === 0 ? 2 : 1, '#c9fbffdd', 1);
    }
    hits.push({ kind: 'strom', id: i, x: (mx / w) * vw, y: ((my - mh / 2) / h) * vh, r: 22 });
  }

  // Craggy volcanic seamount grounded firmly on the seabed, punching straight through Snowball ice!
  if (st.snowballActive || st.ashSky > 0.15) {
    const vx = Math.round(w * 0.49);
    const vTop = hz - 34;
    for (let y = bedY + 4; y >= vTop; y -= 2) {
      const f = (bedY + 4 - y) / (bedY + 4 - vTop);
      const rw = Math.round(lerp(56, 7, Math.pow(f, 0.85)) + (fbm(y * 0.12, 3) - 0.5) * 6);
      for (let q = -rw; q < rw; q += 2) {
        const sub = y > hz;
        const lit = clamp(0.45 - q / Math.max(1, rw * 1.4));
        const rock = sub ? pMix('#1a2b36', '#334c57', lit) : pMix('#2a2830', '#5a5054', lit);
        const col = f > 0.91 && Math.abs(q) < 6 ? '#f0743a' : rock;
        pBox(vx + q, y, 2, 2, col);
      }
    }
    if (st.ashSky > 0.12) {
      for (let k = 0; k < 22; k++) {
        const life = (now * 0.5 + k * 0.06) % 1;
        pOval(vx + Math.sin(now * 1.8 + k) * (4 + life * 40), vTop - life * 62, Math.round(4 + life * 12), Math.round(3 + life * 7), life < 0.18 ? '#ff9d4a66' : '#4a474e55');
      }
    }
    hits.push({ kind: 'volcano', x: (vx / w) * vw, y: (hz / h) * vh, r: 28 });
  }

  // Creeping Snowball Earth glaciers with organic jagged undersides!
  if (st.iceFrac > 0.04) {
    const reach = Math.round((w * 0.52) * st.iceFrac);
    const thick = Math.round(6 + st.iceFrac * 20);
    for (let side of [0, 1]) {
      const x0 = side === 0 ? 0 : w - reach;
      for (let x = x0; x < x0 + reach; x += 2) {
        const keel = thick + Math.round(fbm(x * 0.08, 7) * 7);
        pBox(x, hz - 3, 2, keel, '#c7e3f0');
        pBox(x, hz - 5, 2, 5, '#f6fcff');
        pBox(x, hz + keel - 4, 2, 4, '#6aa6c2');
      }
    }
  }
  return hits;
}

// ---------- ERA 5: LIFE (Lush Carboniferous Continent + Coal Seam + Impacts) ----------
function renderFir(x, y, s, snow = 0) {
  const p = ['#153e40', '#1e5751', '#257266', '#4a9770', '#92bb64'];
  pOval(x + 1, y, 5, 1, '#193b3450');
  pBox(x - 1, y - 8, 2, 9, '#4c332c');
  const h = 11 + s * 3;
  for (let j = 0; j < 3; j++) {
    const r = Math.max(2, 4 + s - j);
    const b = y - 2 - j * 3;
    const t = b - Math.round(h * 0.45);
    for (let k = b; k >= t; k--) {
      const w = Math.round(r * ((k - t) / Math.max(1, b - t)) ** 1.15);
      pBox(x - w, k, w * 2 + 1, 1, k === b ? p[0] : p[1]);
      if (w > 0) pBox(x - w, k, w, 1, p[2]);
      if (snow > 0.4 && k <= t + 1) pBox(x - w, k, w + 1, 1, '#fffbe6');
    }
  }
}

function renderBroadleaf(x, y, s) {
  const r = 3 + s;
  pOval(x + 1, y, r, 1, '#1f3a2650');
  pBox(x - 1, y - 6, 2, 7, '#573d2c');
  pOval(x, y - 6, r, r - 1, '#22523e');
  pOval(x - 1, y - 7, Math.max(1, r - 1), Math.max(1, r - 2), '#488d4e');
  pDot(x - 2, y - 8, '#a0d163');
}

function renderLife(ctx, vw, vh, w, h, s, st, now) {
  const smoky = st.ashSky > 0.22;
  const cold = st.iceFrac > 0.45;
  const seaPal = smoky
    ? pRamp(['#2c2a2e', '#453e3d', '#615049', '#7d6250'], 14)
    : cold
      ? pRamp(['#234057', '#35607c', '#5386a1', '#88b8cc'], 14)
      : pRamp(['#17657d', '#218194', '#2ea1a8', '#52c4bd'], 14);
  fillDitherSky(w, h, seaPal, 0.02);

  for (let i = 0; i < 120; i++) {
    pBox((rand(i, 31) * w + Math.sin(now * 0.6 + i) * 4 + w) % w, rand(i, 59) * h, 2 + (i % 3), 1, smoky ? '#f5b57d33' : '#d2fff555');
  }

  const M = 28;
  const stepX = vw < 720 ? 5.6 : 6.6;
  const stepY = stepX * 0.5;
  const diamR = Math.max(3, Math.round(stepY) + 1); // +1 overlap eliminates hairline gaps!
  const cx = Math.round(w / 2);
  const cy = Math.round(h * 0.49 - (M - 1) * stepY * 0.94);
  const hScale = 4.6;
  const g = s.focal.grid;
  const openPass = g.barrierOpen;

  const Z = new Float32Array(M * M);
  const SEAM = new Uint8Array(M * M);
  for (let iy = 0; iy < M; iy++) {
    for (let ix = 0; ix < M; ix++) {
      const k = iy * M + ix;
      const u = ix / (M - 1);
      const v = iy / (M - 1);
      const edge = Math.min(ix, iy, M - 1 - ix, M - 1 - iy);
      const mask = clamp((edge - 0.5) / 3);
      const r1 = Math.exp(-(((u - 0.25) / 0.19) ** 2) - ((v - 0.32) / 0.22) ** 2) * 2.8;
      const r2 = Math.exp(-(((u - 0.74) / 0.20) ** 2) - ((v - 0.34) / 0.22) ** 2) * 2.2;
      const base = Math.exp(-(((u - 0.5) / 0.45) ** 2) - ((v - 0.56) / 0.39) ** 2) * 1.15;
      const passDist = Math.abs(u - 0.5 + Math.sin(v * 6) * 0.03);
      const inPass = passDist < 0.068;
      SEAM[k] = inPass ? 1 : 0;
      const cut = !openPass && passDist < 0.105 ? 4.2 : inPass ? (v < 0.22 || v > 0.74 ? 2.4 : 0.55) : 0;
      Z[k] = edge <= 1 ? -0.35 : (r1 + r2 + base + (fbm(u * 5.2 + 2, v * 5.2) - 0.48)) * mask - cut;
    }
  }
  const proj = (ix, iy, z) => [cx + (ix - iy) * stepX, cy + (ix + iy) * stepY - Math.max(0, z) * hScale];
  const coalThick = Math.round(st.coal * 6);
  const seamMid = [];
  const props = [];
  const hits = [];

  for (let d = 0; d < M * 2 - 1; d++) {
    for (let ix = 0; ix < M; ix++) {
      const iy = d - ix;
      if (iy < 0 || iy >= M) continue;
      const k = iy * M + ix;
      const z = Z[k];
      const [px, py] = proj(ix, iy, z);
      const isBorder = ix === M - 1 || iy === M - 1;

      if (isBorder) {
        const half = Math.ceil(stepX);
        for (let q = -half; q < half; q++) {
          const right = q >= 0;
          const base = py + diamR - 2 - Math.floor(Math.abs(q + 0.5) / 2);
          for (let hy = 0; hy <= 20; hy++) {
            let c;
            if (hy < 4) c = right ? '#26788a' : '#3ea4a8';
            else if (hy < 7) c = right ? '#7d5f47' : '#a8825d';
            else if (coalThick > 0 && hy >= 9 && hy < 9 + coalThick) c = right ? '#14161b' : '#282b33';
            else if (st.scars.some((sc) => sc.kind === 'impact') && hy === 8) c = '#9e4b3a';
            else c = right ? '#473e3e' : '#63534d';
            pDot(px + q, base + hy, c);
          }
        }
        if (coalThick > 1 && iy === M - 1 && ix === 14) {
          hits.push({ kind: 'coal', x: (px / w) * vw, y: ((py + 12) / h) * vh, r: 28 });
        }
      }

      let topC;
      if (z <= 0.22) topC = cold ? '#84b9d1' : pMix('#2f9ca8', '#6ce0d2', 0.2 + 0.2 * Math.sin(now * 2 + ix));
      else if (cold || z > 2.95) topC = '#eef7f7';
      else if (z > 2.15) topC = '#969c92';
      else if (z < 0.62) topC = '#e9cb84';
      else topC = smoky ? '#736552' : pMix('#8fbc5b', '#398451', clamp(st.canopy * 0.9 + 0.15));

      if (!isBorder && z > 0.2) {
        const half = Math.ceil(stepX);
        const zS = iy < M - 1 ? Math.max(0, Z[k + M]) : 0;
        const zE = ix < M - 1 ? Math.max(0, Z[k + 1]) : 0;
        if (z > zS + 0.12) for (let q = -half; q < 0; q++) pBox(px + q, py + diamR - Math.floor(Math.abs(q + 0.5) / 2) - 2, 1, Math.ceil((z - zS) * hScale + 4), z > 2.95 ? '#c4d8d8' : '#a88158');
        if (z > zE + 0.12) for (let q = 0; q < half; q++) pBox(px + q, py + diamR - Math.floor(Math.abs(q + 0.5) / 2) - 2, 1, Math.ceil((z - zE) * hScale + 4), z > 2.95 ? '#96aeb2' : '#73543d');
      }
      pDiamond(px, py, diamR, topC);

      if (SEAM[k] && iy > 6 && iy < M - 6) seamMid.push([px, py]);
      if (iy === 13 && SEAM[k] && z > 0.1 && openPass) pBox(px - 5, py - 1, 10, 2, '#9e6b43');

      if (!SEAM[k] && z > 0.7 && z < 2.9 && st.canopy > 0.12 && rand(ix, iy, 5) > 0.93 - st.canopy * 0.34) {
        if (z > 1.75) props.push({ y: py, fn: () => renderFir(px, py - 1, rand(ix, iy, 3) > 0.5 ? 1 : 0, cold || z > 2.45 ? 0.6 : 0) });
        else props.push({ y: py, fn: () => renderBroadleaf(px, py - 1, rand(ix, iy, 7) > 0.5 ? 1 : 0) });
      }
      if (!SEAM[k] && z > 0.7 && z < 1.8 && st.fauna > 0.15 && rand(ix, iy, 89) > 0.955) {
        const hop = Math.sin(now * 3.5 + ix + iy) > 0.75 ? 1 : 0;
        props.push({
          y: py + 1,
          fn: () => {
            pBox(px - 2, py - 2 - hop, 4, 2, '#69442c');
            pDot(px + 2, py - 3 - hop, '#a1704d');
            pDot(px - 2, py - hop, '#332218');
            pDot(px + 1, py - hop, '#332218');
          },
        });
        hits.push({ kind: 'fauna', x: (px / w) * vw, y: (py / h) * vh, r: 16 });
      }
    }
  }
  props.sort((a, b) => a.y - b.y);
  for (const pr of props) pr.fn();
  if (seamMid.length) {
    const mid = seamMid[Math.floor(seamMid.length / 2)];
    hits.push({ kind: 'pass', x: (mid[0] / w) * vw, y: (mid[1] / h) * vh, r: 34 });
  }
  if (smoky || cold) {
    for (let i = 0; i < 42; i++) pDot((rand(i, 12) * w + now * 12) % w, (rand(i, 18) * h + now * 18) % h, smoky ? '#c4a488aa' : '#f0f8ffcc');
  }
  return hits;
}

// ---------- ERA 6: LIGHTS (Crisp 1px Rotating 3D Night-Side Pixel Globe!) ----------
function renderLights(ctx, vw, vh, w, h, s, st, now) {
  fillDitherSky(w, h, pRamp(['#040710', '#070f1e', '#0d192c'], 10), 0.01);
  for (let i = 0; i < 240; i++) {
    pDot(rand(i, 17) * w, rand(i, 43) * h, i % 10 === 0 ? '#ffe7b3aa' : i % 4 === 0 ? '#b7e5ff88' : '#7b99b555');
  }

  const cx = Math.round(w / 2);
  const cy = Math.round(h * 0.47);
  const R = Math.round(Math.min(w, h) * 0.34);
  const spin = now * 0.14;
  const smog = clamp((st.co2 - 0.55) / 1.1);
  const rimCol = pMix('#64c8ff', '#eb8d44', smog);
  pOval(cx, cy, R + 9, R + 9, rimCol + '14');
  pOval(cx, cy, R + 4, R + 4, rimCol + '28');

  const sunX = -0.82;
  const sunY = -0.22;
  const sunZ = 0.52;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const r2 = dx * dx + dy * dy;
      if (r2 > R * R) continue;
      const nx = dx / R;
      const ny = dy / R;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lon = Math.atan2(nx, nz) + spin;
      const lat = Math.asin(clamp(ny, -1, 1));
      const elev = fbm(Math.cos(lon) * 1.45 + 3.2, Math.sin(lon) * 1.45 + lat * 2.1 + 1.7);
      const isIce = Math.abs(lat) > 1.24 - st.iceFrac * 1.2;
      const isLand = elev > 0.52;
      const dotSun = nx * sunX + ny * sunY + nz * sunZ;
      const lit = clamp((dotSun + 0.14) / 0.58);
      const limb = Math.pow(1 - nz, 3);

      let col;
      if (isIce) col = pMix('#15283b', '#eef8fc', lit);
      else if (isLand) {
        const day = elev > 0.68 ? '#9c9e8d' : '#4a8e58';
        col = pMix('#08131d', smog > 0.45 ? pMix(day, '#a88459', 0.4) : day, lit);
      } else {
        col = pMix('#050b16', '#1f70a1', lit);
      }
      // Subtle translucent blue/amber atmospheric scattering along the curved edge!
      if (limb > 0.35 && lit > 0.1) col = pMix(col, rimCol, limb * lit * 0.55);

      // Pinpoint constellation city lights on night-side coastlines!
      if (dotSun < 0.08 && isLand && !isIce && st.pop > 0.05) {
        const coast = elev < 0.585 ? 1 : 0.45;
        const westHalf = Math.sin(lon) < 0;
        const active = st.gridLinked || westHalf ? st.pop : st.pop * 0.25;
        const city = vNoise(lon * 16, lat * 16) * coast;
        if (city > 0.62 - active * 0.24 && rand(dx, dy, 9) > 0.42) {
          col = st.solarShare > 0.62 ? '#fff6d6' : '#ffbf5e';
        }
      }
      if (lit > 0.25 && fbm(lon * 2.4 - now * 0.04, lat * 3.1) > 0.7) {
        col = pMix(col, smog > 0.5 ? '#edd7b8' : '#ebf7fc', 0.42 * lit);
      }
      pDot(cx + dx, cy + dy, col);
    }
  }
  if (st.solarShare > 0.42) {
    const nSat = Math.round(st.solarShare * 10);
    for (let i = 0; i < nSat; i++) {
      const a = now * 0.55 + (i / nSat) * Math.PI * 2;
      pDot(cx + Math.cos(a) * (R + 10), cy + Math.sin(a) * (R * 0.34 + 6), '#9ef5ff');
    }
  }
  return [{ kind: 'globe', x: (cx / w) * vw, y: (cy / h) * vh, r: (R / w) * vw + 14 }];
}

// ---------- ERA 7: APEX (3D Hero Planet + Symmetrical Orbital Ring + Local Stars) ----------
function renderApex(ctx, vw, vh, w, h, s, record, ui, st, now) {
  fillDitherSky(w, h, pRamp(['#040812', '#091426', '#0e2036'], 14), 0.015);
  for (let i = 0; i < 240; i++) {
    pDot(rand(i, 19) * w, rand(i, 41) * h, i % 11 === 0 ? '#ffe6a8aa' : i % 6 === 0 ? '#b7e9ff88' : '#6f8ea84c');
  }

  const cx = Math.round(w / 2);
  const cy = Math.round(h * 0.48);
  const Rmax = Math.min(w, h) * 0.44;
  const dead = st.outcome === 'snowball' || st.outcome === 'greenhouse' || st.outcome === 'overshoot' || st.outcome === 'impact';
  const isAevum = ui.lens === 'aevum' && record;

  const hits = [];
  for (const wl of s.wells) {
    const sx = cx + (wl.x / 16.5) * Rmax * 1.15;
    const sy = cy + (wl.y / 16.5) * Rmax * 0.85;
    if (sx < 14 || sx > w - 14 || sy < 14 || sy > h - 14 || Math.hypot(sx - cx, sy - cy) < 58) continue;
    const obs = isAevum ? record.visibleWells[wl.id] : null;
    hits.push({ kind: 'well', id: wl.id, x: (sx / w) * vw, y: (sy / h) * vh, r: 16 });
    if (obs && !obs.detectedLive) {
      if (obs.fossilTrace) drawSparkle(sx, sy, 1, '#ffcf7288');
      else pDot(sx, sy, '#5b768c55');
      continue;
    }
    if (wl.tier >= 5 && !dead) drawSparkle(sx, sy, 2, '#9cf5dfbb');
    else if (wl.tier >= 2) pOval(sx, sy, 1, 1, '#78d4a4aa');
    else pDot(sx, sy, '#b2cfe077');
  }

  if (isAevum) pRing(cx, cy, Math.min(Rmax * 1.12, (record.horizonKpc / 16.5) * Rmax), '#ffcf7266', 3, now * 0.04);

  if (!dead && !isAevum) {
    for (const f of s.inFlight.slice(0, 12)) {
      const a = s.wells[f.from];
      const b = s.wells[f.to];
      if (!a || !b) continue;
      const ax = cx + (a.x / 16.5) * Rmax * 1.15;
      const ay = cy + (a.y / 16.5) * Rmax * 0.85;
      const bx = cx + (b.x / 16.5) * Rmax * 1.15;
      const by = cy + (b.y / 16.5) * Rmax * 0.85;
      const u = clamp((s.tick - f.departT) / Math.max(1, f.arriveT - f.departT));
      pLine(ax, ay, lerp(ax, bx, u), lerp(ay, by, u), '#ffcf7288', 2);
      pDot(lerp(ax, bx, u), lerp(ay, by, u), '#fff9de');
    }
  }

  // Symmetrical rotating golden orbital ring + crisp 3D hero globe!
  const pR = 34;
  const rx = pR + 24;
  const ry = Math.round(rx * 0.34);
  if (!dead) {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2 + now * 0.16;
      if (Math.sin(a) < 0) {
        const built = (i % 12) / 12 < clamp(0.35 + st.ringBuilt * 0.65);
        pDot(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, built ? '#f2bc64' : '#ffffff30');
      }
    }
  }

  // 3D hero marble shading matching the actual outcome!
  pOval(cx, cy, pR + 5, pR + 5, dead ? '#3d4c5c18' : '#58c0ff24');
  for (let dy = -pR; dy <= pR; dy++) {
    for (let dx = -pR; dx <= pR; dx++) {
      if (dx * dx + dy * dy > pR * pR) continue;
      const nx = dx / pR;
      const ny = dy / pR;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lon = Math.atan2(nx, nz) + now * 0.1;
      const lat = Math.asin(clamp(ny, -1, 1));
      const lit = clamp((nx * -0.78 + ny * -0.22 + nz * 0.58 + 0.14) / 0.58);
      const elev = fbm(Math.cos(lon) * 1.6 + 2, Math.sin(lon) * 1.6 + lat * 2);
      let col;
      if (st.outcome === 'snowball') col = pMix('#1e3242', '#e9f6fc', lit);
      else if (st.outcome === 'greenhouse') col = pMix('#2c1812', elev > 0.55 ? '#e69d55' : '#ad5432', lit);
      else if (dead) col = pMix('#10141c', elev > 0.54 ? '#636870' : '#35404d', lit);
      else {
        col = elev > 0.53 ? pMix('#09141d', '#549c62', lit) : pMix('#060f1c', '#227ba8', lit);
        if (lit < 0.25 && elev > 0.53 && rand(dx, dy, 4) > 0.9) col = '#ffcf72';
      }
      pDot(cx + dx, cy + dy, col);
    }
  }

  if (!dead) {
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2 + now * 0.16;
      if (Math.sin(a) >= 0) {
        const built = (i % 12) / 12 < clamp(0.35 + st.ringBuilt * 0.65);
        pDot(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, i % 16 === 0 && built ? '#fff9de' : built ? '#ffcf72' : '#ffffff38');
      }
    }
    if (st.broadcast) pRing(cx, cy, rx + 14 + ((now * 28) % 85), '#7ee3cb66', 3);
  }
  hits.push({ kind: 'ring', x: (cx / w) * vw, y: (cy / h) * vh, r: pR + 12 });
  return hits;
}

function renderDiorama(canvas, state, record, cam, ui, nowSec) {
  const vw0 = canvas.clientWidth || innerWidth;
  const st = state.story || { eraIdx: 0, surfaceT: 3000, ripples: 0.35 };
  const idx = ui.eraOverride !== null ? ui.eraOverride : st.eraIdx;
  const { vw, vh, targetW, targetH } = fitBuffer(canvas, vw0 < 720 ? 1.85 : 2.35);
  const ctx = canvas.getContext('2d');
  pxCtx = ctx;
  ctx.imageSmoothingEnabled = false;

  if (idx === 0) return renderGenesis(ctx, vw, vh, targetW, targetH, st, nowSec);
  if (idx === 1) return renderStars(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  if (idx === 2) return renderDisk(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  if (idx === 3) return renderVents(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  if (idx === 4) return renderOxygen(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  if (idx === 5) return renderLife(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  if (idx === 6) return renderLights(ctx, vw, vh, targetW, targetH, state, st, nowSec);
  return renderApex(ctx, vw, vh, targetW, targetH, state, record, ui, st, nowSec);
}
