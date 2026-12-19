// Handcrafted sunlit pixel-art renderer for Aeviternity 2.1.
// Extends v1 Kestrel Sound's painted pixel craft across every scale on a full-bleed
// aspect-correct pixel buffer: Bayer-dithered plasma -> 2-arm spiral nebula sky ->
// rich 32x32 isometric islands driven strictly by live aevum-kernel/2.0 state.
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

function pSprite(x, y, rows, pal, flip = false) {
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j];
    for (let k = 0; k < row.length; k++) {
      const col = pal[row[k]];
      if (col) pDot(x + (flip ? row.length - 1 - k : k), y + j, col);
    }
  }
}

function drawCover(ctx, src, dw, dh, pad = 0) {
  const sw = src.width;
  const sh = src.height;
  const scale = Math.max((dw + pad * 2) / sw, (dh + pad * 2) / sh);
  const rw = (dw + pad * 2) / scale;
  const rh = (dh + pad * 2) / scale;
  ctx.drawImage(src, (sw - rw) / 2, (sh - rh) / 2, rw, rh, -pad, -pad, dw + pad * 2, dh + pad * 2);
}

// Smooth value noise for coastlines, dust lanes, nebulae, and primordial plasma.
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

// ---------- Offscreen Pixel Buffers for Skies & Waters ----------
const SKY_W = 540;
const SKY_H = 324;
const skyCanvas = document.createElement('canvas');
skyCanvas.width = SKY_W;
skyCanvas.height = SKY_H;
const plasmaCanvas = document.createElement('canvas');
plasmaCanvas.width = SKY_W;
plasmaCanvas.height = SKY_H;

function buildSkyTextures() {
  // Deep midnight-indigo cosmos with a sweeping 2-arm logarithmic spiral galaxy,
  // warm barred core, dusty rose-ochre lanes, and cool teal-cyan star-forming spurs.
  const spacePal = pRamp(['#060d18', '#0a1829', '#11253a', '#1a3850', '#2b4f63', '#615060', '#a9675c', '#df9866', '#f7d89c'], 64);
  const coolPal = pRamp(['#132a40', '#1d4c66', '#337d8c', '#69c2be', '#b8f0ea'], 32);
  const sCtx = skyCanvas.getContext('2d');
  const img = sCtx.createImageData(SKY_W, SKY_H);
  for (let y = 0; y < SKY_H; y++) {
    for (let x = 0; x < SKY_W; x++) {
      const dx = (x - SKY_W / 2) / 145;
      const dy = (y - SKY_H / 2) / 122;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = fbm(dx * 2.1 + 4, dy * 2.1 - 3);
      const logR = Math.log(r + 0.12);
      // Graceful 2-arm log spiral + delicate secondary spur modulation
      const major = Math.pow(0.5 + 0.5 * Math.cos(2 * (ang - 2.35 * logR + warp * 0.55)), 1.9);
      const spur = Math.pow(0.5 + 0.5 * Math.cos(4 * (ang - 2.65 * logR - warp * 0.38)), 2.8);
      const bar = Math.exp(-((dx * 0.9 + dy * 0.42) ** 2) * 3.8 - ((dy * 0.9 - dx * 0.42) ** 2) * 18);
      const disc = Math.exp(-r * r * 0.72);
      const halo = Math.exp(-r * r * 0.25);
      const dust = fbm(dx * 4.5 + 8, dy * 4.5 + 2);
      const bayer = (BAYER4[(x & 3) + ((y & 3) << 2)] / 16 - 0.5) * 0.068;

      const warmV = clamp(
        0.04 +
        halo * 0.11 +
        disc * (0.14 + major * 0.28 + spur * 0.09) +
        bar * 0.34 +
        Math.exp(-r * r * 8.5) * 0.48 -
        dust * disc * 0.16 +
        bayer,
      );
      let col = parseInt(spacePal[Math.round(warmV * 64)].slice(1), 16);
      // Blend cool cyan-teal glow smoothly all the way to zero along outer spiral arms.
      const cyanMix = clamp((major * 0.6 + spur * 0.4) * Math.exp(-((r - 0.65) ** 2) * 1.9) * (0.45 + dust * 0.72) * 0.56);
      if (cyanMix > 0.005) {
        const cc = parseInt(coolPal[Math.round(clamp(major * 0.7 + dust * 0.35) * 32)].slice(1), 16);
        const cr = Math.round(((col >> 16) & 255) * (1 - cyanMix) + ((cc >> 16) & 255) * cyanMix);
        const cg = Math.round(((col >> 8) & 255) * (1 - cyanMix) + ((cc >> 8) & 255) * cyanMix);
        const cb = Math.round((col & 255) * (1 - cyanMix) + (cc & 255) * cyanMix);
        col = (cr << 16) | (cg << 8) | cb;
      }
      const idx = (y * SKY_W + x) * 4;
      img.data[idx] = col >> 16;
      img.data[idx + 1] = (col >> 8) & 255;
      img.data[idx + 2] = col & 255;
      img.data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(img, 0, 0);
  // Crisp distant stars clustered lightly along the spiral arms.
  for (let i = 0; i < 820; i++) {
    const sx = Math.floor(rand(i, 19) * SKY_W);
    const sy = Math.floor(rand(i, 41) * SKY_H);
    sCtx.fillStyle = i % 13 === 0 ? '#ffe5aa' : i % 6 === 0 ? '#b7ecff' : i % 3 === 0 ? '#ffd4c288' : '#8db0cc77';
    sCtx.fillRect(sx, sy, 1, 1);
  }
  // Tiny luminous spiral knots.
  for (let i = 0; i < 90; i++) {
    const arm = i % 2 ? Math.PI : 0;
    const t = 0.25 + rand(i, 7) * 1.15;
    const a = arm + 2.35 * Math.log(t + 0.12) + (rand(i, 13) - 0.5) * 0.45;
    const px = Math.round(SKY_W / 2 + Math.cos(a) * t * 145);
    const py = Math.round(SKY_H / 2 + Math.sin(a) * t * 122);
    if (px < 0 || py < 0 || px >= SKY_W || py >= SKY_H) continue;
    sCtx.fillStyle = i % 4 === 0 ? '#ffcf8caa' : '#96f0e588';
    sCtx.fillRect(px, py, 1, 1);
    if (i % 7 === 0) sCtx.fillRect(px + 1, py, 1, 1);
  }

  // Luminous sunlit amber-peach Bayer-dithered primordial plasma (t = 0).
  const hotPal = pRamp(['#2b172d', '#6b2a41', '#ae473e', '#e27b43', '#f6b15c', '#ffe299', '#fff8de'], 64);
  const pCtx = plasmaCanvas.getContext('2d');
  const pImg = pCtx.createImageData(SKY_W, SKY_H);
  for (let y = 0; y < SKY_H; y++) {
    for (let x = 0; x < SKY_W; x++) {
      const dx = (x - SKY_W / 2) / 160;
      const dy = (y - SKY_H / 2) / 130;
      const r = Math.hypot(dx, dy);
      const n1 = fbm(dx * 2.1 + 3, dy * 1.9 + 11);
      const n2 = fbm(dx * 3.8 + n1 * 2.2, dy * 3.4 - n1 * 1.8);
      const glow = clamp(1.16 - r * 0.68);
      const bayer = (BAYER4[(x & 3) + ((y & 3) << 2)] / 16 - 0.5) * 0.07;
      const v = clamp(glow * 0.52 + n2 * 0.42 + Math.exp(-r * r * 5.2) * 0.34 + bayer);
      const col = parseInt(hotPal[Math.round(v * 64)].slice(1), 16);
      const idx = (y * SKY_W + x) * 4;
      pImg.data[idx] = col >> 16;
      pImg.data[idx + 1] = (col >> 8) & 255;
      pImg.data[idx + 2] = col & 255;
      pImg.data[idx + 3] = 255;
    }
  }
  pCtx.putImageData(pImg, 0, 0);
}
buildSkyTextures();

// ---------- Hand-Crafted Kestrel-Sound-Grade Pixel Sprites ----------
const PIKA_ROWS = [
  '    ###  ##     ',
  '   #hoh##ho#    ',
  '   #hrrhhro#    ',
  '   #whhhhhhh#   ',
  '  #whhhhhhhho#  ',
  ' #whhhhhhhhhho# ',
  ' #hh#hhhh#hhho# ',
  ' #hh#hwwh#hhho# ',
  ' #ppww##wwppho##',
  ' #owwwwwwwhhoo#w',
  '  #owwwwwwooos##',
  '   ##ssoosss##  ',
  '    ##   ##     ',
];
const RAIDER_ROWS = [
  '  #   ##  ##  # ',
  ' #r# #hh##hh##r#',
  '  ###hrrhhrrh## ',
  '   #hh#hhhh#h#  ',
  '  #hhh#eeee#hh# ',
  ' #hohhhhhhhhhoh#',
  ' #ooh#w####w#oo#',
  '  #oowwwwwwwwo# ',
  '   ##ss####ss## ',
  '    ##      ##  ',
];

function drawPika(x, y, coat, coop, flip, hop, blink) {
  x = Math.round(x);
  y = Math.round(y);
  pOval(x, y, 6, 1, '#243e3c66');
  if (coop) {
    const pal = {
      '#': '#47332b',
      h: pMix('#b96634', '#fff3d2', coat),
      r: '#e19176',
      o: pMix('#8b492b', '#ddba8c', coat),
      s: pMix('#6b4335', '#ad8461', coat),
      w: '#fff4d5',
      p: '#f09b77',
    };
    pSprite(x - 8, y - 12 - hop, PIKA_ROWS, pal, flip);
    if (blink) pBox(x + (flip ? -2 : -4), y - 6 - hop, 5, 1, pal.h);
  } else {
    const pal = {
      '#': '#2b1318',
      h: '#7a2c2f',
      r: '#c94c42',
      e: '#ffe184',
      o: '#521e25',
      s: '#3b151c',
      w: '#f0b89e',
    };
    pSprite(x - 8, y - 9 - hop, RAIDER_ROWS, pal, flip);
  }
}

function drawFir(x, y, s, snow = 0, hue = 0) {
  x = Math.round(x);
  y = Math.round(y);
  const p = hue > 0.5
    ? ['#163e39', '#235746', '#387657', '#689445', '#b4c952']
    : ['#153e40', '#1e5751', '#257266', '#4a9770', '#92bb64'];
  pOval(x + 2, y, 6, 2, '#193b3455');
  pBox(x - 1, y - 9, 3, 10, '#503733');
  pBox(x - 1, y - 6, 1, 6, '#ad6641');
  const h = 13 + s * 3;
  for (let j = 0; j < 4; j++) {
    const r = Math.floor(5 + s * 0.64 - j * 0.9);
    const b = y - 3 - Math.floor((j * (h - 3)) / 4);
    const t = j === 3 ? y - h - 3 : b - r - 2;
    for (let k = b; k >= t; k--) {
      const w = Math.round(r * ((k - t) / Math.max(1, b - t)) ** 1.38);
      const v = rand(x, k, j);
      if (k === b) {
        pBox(x - w + 1, k, Math.max(1, 2 * w - 1), 1, p[0]);
        continue;
      }
      pBox(x - w - 1, k, w * 2 + 2, 1, p[0]);
      pBox(x - w, k, w * 2 + 1, 1, p[1]);
      pBox(x - w, k, w + 1, 1, p[2]);
      if (w > 0) {
        pBox(x - w, k, Math.ceil(w * 0.62), 1, p[3]);
        if (v < 0.64) pDot(x + 1, k, p[2]);
      }
      if (k > t + 1 && v > 0.57) pDot(x - w - 1, k, p[3]);
      if (k === t || v < 0.23) pDot(x - w, k, p[4]);
      if (snow > 0.35 && k < b - 1) {
        pBox(x - w - 1, k, w + 2, 1, '#fffbe4');
        pBox(x + 1, k, w, 1, '#bedbd8');
      }
    }
  }
}

function drawShrub(x, y, s, hue = 0, autumn = 0) {
  x = Math.round(x);
  y = Math.round(y);
  const p = autumn > 0.55
    ? ['#704637', '#aa6433', '#de8132', '#f5aa37', '#ffda60']
    : hue > 0.45
      ? ['#385234', '#547530', '#84a237', '#b6c940', '#e4e968']
      : ['#21513d', '#35774b', '#60a04e', '#8cc858', '#cae569'];
  const r = 4 + s;
  pOval(x + 2, y, r, 2, '#29422650');
  pBox(x - 1, y - 7, 3, 8, '#573e2d');
  pBox(x - 1, y - 5, 1, 5, '#b16e41');
  for (const [dx, dy, h] of [[2, 0, 0], [-3, -1, 1], [0, -4, 2]]) {
    const a = x + dx;
    const b = y - 5 - s + dy;
    pOval(a, b, r, r, p[0]);
    pOval(a, b - 1, r - 1, r - 1, p[1]);
    pOval(a - 1, b - 2, r - 2, r - 2, p[2]);
    pOval(a - 2, b - 3, Math.max(1, r - 3), Math.max(1, r - 3), p[3]);
    for (let j = 0; j < 7; j++) {
      const u = Math.floor(rand(x, y, h, j) * (2 * r - 1)) - r + 1;
      const v = Math.floor(rand(y, x, h, j) * r) - r + 1;
      if (u * u + v * v <= r * r) pBox(a + u, b + v, 2, 1, p[clamp(3 + Math.sign(-u) - (j % 2), 0, 4)]);
    }
  }
}

function drawRock(x, y, size = 2, icy = false) {
  pOval(x + 1, y, size + 1, 1, '#28393560');
  pOval(x, y - 1, size, Math.max(1, size - 1), icy ? '#51758a' : '#475653');
  pOval(x - 1, y - 2, Math.max(1, size - 1), Math.max(0, size - 2), icy ? '#9cc2d4' : '#8b9584');
  pBox(x - size + 1, y - size, size, 1, icy ? '#eef9ff' : '#efe2bf');
}

function drawHerbs(x, y, r) {
  const c = r > 0.55 ? '#ea7343' : r > 0.22 ? '#ffd243' : '#fff7df';
  pBox(x, y - 3, 1, 4, '#4a7e36');
  pBox(x - 2, y - 2, 2, 1, '#6c9227');
  pDot(x + 1, y - 1, '#397039');
  pBox(x - 1, y - 4, 3, 2, c);
  pDot(x, y - 4, '#fff6a2');
}

function drawCottage(x, y, tall, lit, smokeT) {
  const w = 5;
  const h = 5 + tall;
  pOval(x, y + 1, 6, 2, '#1f2e2855');
  pBox(x - w, y - h, w + 1, h, '#ffe2a6');
  pBox(x + 1, y - h, w, h, '#bc7d50');
  pBox(x - 2, y - 4, 3, 4, '#543c31');
  if (lit) {
    pBox(x + 2, y - h + 2, 2, 2, '#ffe88a');
    pBox(x - 4, y - h + 2, 2, 2, '#ffe88a');
  }
  for (let i = 0; i <= w; i++) {
    pBox(x - w - 1 + i, y - h - i, w + 1 - i, 1, i % 2 ? '#df663e' : '#f5914e');
    pBox(x, y - h - i, w + 2 - i, 1, i === 0 ? '#6e342d' : '#a84434');
  }
  if (lit) {
    for (let k = 0; k < 3; k++) {
      const a = (smokeT * 2.1 + k * 2.1) % 7;
      pDot(x + 1 + Math.sin(smokeT + k) * 1.4, y - h - w - a, '#fff9df99');
    }
  }
}

function drawSpire(x, y, t) {
  pOval(x, y + 1, 6, 2, '#182b2e66');
  pBox(x - 4, y - 5, 8, 5, '#dfd9c3');
  pBox(x + 1, y - 5, 4, 5, '#918d7e');
  pBox(x - 2, y - 13, 5, 8, '#f6edd1');
  pBox(x, y - 13, 3, 8, '#c5b492');
  pBox(x - 1, y - 19, 3, 6, '#ffd272');
  const pulse = 0.5 + 0.5 * Math.sin(t * 4);
  if (pulse > 0.25) pOval(x, y - 20, pulse > 0.7 ? 2 : 1, 1, '#fff8cf');
  if (pulse > 0.65) pRing(x, y - 20, 5 + ((t * 6) % 6), '#ffda8899', 2);
}

function drawBird(x, y, t) {
  const flap = Math.round(Math.sin(t) * 1.3);
  pBox(x, y, 2, 1, '#304c50');
  pBox(x - 2, y - 1, 2, 1, '#405455');
  pBox(x + 2, y - 1, 2, 1, '#405455');
  pDot(x - 3, y - 1 + flap, '#405455');
  pDot(x + 4, y - 1 + flap, '#405455');
}

function drawSparkle(x, y, r, c) {
  pBox(x - r, y, r * 2 + 1, 1, c);
  pBox(x, y - r, 1, r * 2 + 1, c);
  pDot(x, y, '#fffbe6');
}

// Compute crisp integer-proportional pixel dimensions with NO aspect distortion.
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

// ---------- VIEW 1: FULL-BLEED PIXEL COSMOS & SPIRAL GALAXY ----------
function renderPixelGalaxy(canvas, state, record, cam, ui, nowSec) {
  const vw0 = canvas.clientWidth || innerWidth;
  const { vw, vh, targetW, targetH } = fitBuffer(canvas, vw0 < 720 ? 1.85 : 2.5);
  const ctx = canvas.getContext('2d');
  pxCtx = ctx;
  ctx.imageSmoothingEnabled = false;

  drawCover(ctx, skyCanvas, targetW, targetH, 0);

  // Luminous cooling crossfade from sunlit amber primordial plasma (t = 0).
  const cmbAlpha = clamp((state.cosmos.Tcmb - 1600) / 5200);
  if (cmbAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = cmbAlpha;
    const drift = Math.sin(nowSec * 0.2) * 6;
    ctx.translate(drift, Math.cos(nowSec * 0.16) * 4);
    drawCover(ctx, plasmaCanvas, targetW, targetH, 12);
    ctx.restore();
  }

  const cx = Math.round(targetW / 2 + cam.panX * 0.4);
  const cy = Math.round(targetH / 2 + cam.panY * 0.4);
  const Rmax = Math.min(targetW, targetH) * 0.42 * cam.zoom;
  const toPx = (x, y) => [cx + (x / 16.5) * Rmax, cy + (y / 16.5) * Rmax];

  // Twinkling ambient background stars (faded during opaque plasma).
  if (cmbAlpha < 0.72) {
    for (let i = 0; i < 46; i++) {
      const bx = Math.floor(rand(i, 91) * targetW);
      const by = Math.floor(rand(i, 103) * targetH);
      const tw = Math.sin(nowSec * 2.1 + i * 1.7);
      if (tw > 0.62) drawSparkle(bx, by, tw > 0.9 ? 2 : 1, i % 3 ? '#cbeeff88' : '#ffe4a188');
    }
  }

  // Soft galactic bulge glow — ONLY fades in after primordial plasma clears!
  const coreFade = clamp(1 - cmbAlpha * 1.6);
  if (coreFade > 0.04) {
    const coreR = Math.max(7, Math.round(Rmax * 0.12));
    ctx.save();
    ctx.globalAlpha = coreFade;
    pOval(cx, cy, coreR + 6, Math.round((coreR + 6) * 0.75), '#d46a4a24');
    pOval(cx, cy, coreR, Math.round(coreR * 0.75), '#f5a85b35');
    pOval(cx, cy, Math.max(3, Math.round(coreR * 0.4)), Math.max(2, Math.round(coreR * 0.34)), '#ffda88aa');
    pOval(cx, cy, 2, 2, '#fff9df');
    ctx.restore();
  }

  // Subtle astrolabe ticks marking the habitable GHZ annulus.
  if (cmbAlpha < 0.5) {
    pRing(cx, cy, (6.0 / 16.5) * Rmax, '#7ee3cb24', 4, nowSec * 0.015);
    pRing(cx, cy, (11.2 / 16.5) * Rmax, '#7ee3cb24', 5, -nowSec * 0.012);
  }

  // Active light-cone horizon ring in Observer (Aevum) lens mode.
  const isAevum = ui.lens === 'aevum' && record;
  if (isAevum && !record.opaqueCmb) {
    const obs = state.wells[record.observerWellId];
    const [ox, oy] = toPx(obs.x, obs.y);
    pRing(ox, oy, (record.horizonKpc / 16.5) * Rmax, '#ffcf7288', 3, nowSec * 0.06);
  }

  // Subtle glowing connection filaments between active worlds.
  for (const e of state.edges) {
    const a = state.wells[e.from];
    const b = state.wells[e.to];
    if (a.owner === null || b.owner === null) continue;
    if (isAevum && (!record.visibleWells[e.from].detectedLive || !record.visibleWells[e.to].detectedLive)) continue;
    const [ax, ay] = toPx(a.x, a.y);
    const [bx, by] = toPx(b.x, b.y);
    pLine(ax, ay, bx, by, e.open ? '#7ee3cb44' : '#f06e5c30', 2);
  }

  // Glowing curved comet trails for delayed interstellar flights.
  if (!isAevum) {
    for (const f of state.inFlight) {
      const a = state.wells[f.from];
      const b = state.wells[f.to];
      if (!a || !b) continue;
      const [ax, ay] = toPx(a.x, a.y);
      const [bx, by] = toPx(b.x, b.y);
      const mx = (ax + bx) / 2 - (by - ay) * 0.2;
      const my = (ay + by) / 2 + (bx - ax) * 0.2;
      const u = clamp((state.tick - f.departT) / Math.max(1, f.arriveT - f.departT));
      for (let s = 0; s < 14; s++) {
        const q = clamp(u - s * 0.04);
        const px = (1 - q) * (1 - q) * ax + 2 * (1 - q) * q * mx + q * q * bx;
        const py = (1 - q) * (1 - q) * ay + 2 * (1 - q) * q * my + q * q * by;
        pDot(px, py, s === 0 ? '#fffbe2' : f.manual ? '#ffcf72bb' : '#7ee3cb77');
      }
    }
  }

  // Draw all 64 crisp pixel-art star systems.
  const hits = [];
  for (const w of state.wells) {
    const [sx, sy] = toPx(w.x, w.y);
    const obs = isAevum ? record.visibleWells[w.id] : null;
    if (cmbAlpha > 0.72) continue;
    hits.push({ kind: 'well', id: w.id, x: (sx / targetW) * vw, y: (sy / targetH) * vh, r: 16 });

    if (!isAevum && w.sterilizedAt >= 0 && state.tick - w.sterilizedAt <= 14) {
      const age = (state.tick - w.sterilizedAt) / 14;
      pRing(sx, sy, 4 + age * 16, age < 0.5 ? '#ff9d69' : '#f06e5c88', 2);
    }

    if (obs && !obs.observable) {
      if (Math.sin(nowSec + w.id) > -0.15) pDot(sx, sy, '#3c536688');
      continue;
    }
    if (obs && !obs.detectedLive) {
      if (obs.fossilTrace) {
        pDiamond(sx, sy, 2, '#ffcf72aa');
        pDot(sx, sy, '#fff5cf');
      } else {
        pDot(sx, sy, '#6e8ea077');
      }
      continue;
    }

    if (w.tier >= 5) {
      const pr = w.tier >= 6 ? 4 : 3;
      pOval(sx, sy, pr + 2, pr + 2, w.tier >= 6 ? '#ffcf7230' : '#7ee3cb26');
      pOval(sx, sy, pr, pr, w.tier >= 6 ? '#1f646b' : '#256b64');
      pOval(sx - 1, sy - 1, pr - 1, pr - 1, '#58c9b5');
      pDot(sx + 1, sy, '#ffe58f');
      pDot(sx - 1, sy + 1, '#ffe58f');
      if (w.tier >= 6) drawSparkle(sx, sy, Math.sin(nowSec * 3 + w.id) > 0.2 ? 5 : 4, '#ffcf725a');
    } else if (w.tier >= 2) {
      pOval(sx, sy, 4, 4, '#7ee3cb26');
      pOval(sx, sy, 3, 3, '#1f6d6c');
      pOval(sx - 1, sy - 1, 2, 2, '#78d4a4');
      pDot(sx - 1, sy - 1, '#e8ffd8');
    } else if (w.rafClosed) {
      pOval(sx, sy, 3, 3, '#3c9e9544');
      pOval(sx, sy, 2, 2, '#2d8d88');
      pDot(sx, sy, '#a6fff0');
    } else if (w.hasSolvent) {
      pOval(sx, sy, 2, 2, '#2d8ca3');
      pDot(sx - 1, sy - 1, '#a9f2ff');
    } else if (w.hasRocky) {
      pOval(sx, sy, 2, 2, w.rKpc < 6 ? '#b85b3f' : '#c28c57');
      pDot(sx - 1, sy - 1, '#f0cb8d');
    } else if (w.Z > 0.01) {
      pDot(sx, sy, '#ffe2a6cc');
      if (Math.sin(nowSec * 2 + w.id) > 0.6) pDot(sx + 1, sy, '#fff6dc77');
    } else {
      // Quiet proto-star glints so all 64 wells populate the disc gracefully.
      pDot(sx, sy, '#a4c4d888');
    }

    if (w.id === state.focal.wellId || w.id === ui.hoveredWell || w.id === ui.relayFrom) {
      const b = w.tier >= 5 ? 7 : 6;
      const col = w.id === ui.relayFrom ? '#ffcf72' : '#fff5cf';
      pBox(sx - b, sy - b, 2, 1, col); pBox(sx - b, sy - b, 1, 2, col);
      pBox(sx + b - 1, sy - b, 2, 1, col); pBox(sx + b, sy - b, 1, 2, col);
      pBox(sx - b, sy + b, 2, 1, col); pBox(sx - b, sy + b - 1, 1, 2, col);
      pBox(sx + b - 1, sy + b, 2, 1, col); pBox(sx + b, sy + b - 1, 1, 2, col);
    }
  }

  if (ui.dragRelayFrom !== null && ui.pointer) {
    const src = state.wells[ui.dragRelayFrom];
    if (src) {
      const [ax, ay] = toPx(src.x, src.y);
      const bx = (ui.pointer.x / vw) * targetW;
      const by = (ui.pointer.y / vh) * targetH;
      pLine(ax, ay, bx, by, '#ffcf72dd', 2);
      drawSparkle(bx, by, 2, '#fff5cf');
    }
  }

  if (isAevum && record.opaqueCmb) {
    for (let y = 0; y < targetH; y += 2) {
      for (let x = (y % 4 === 0 ? 0 : 1); x < targetW; x += 2) pDot(x, y, '#0c162444');
    }
  }

  return hits;
}

// ---------- VIEW 2: KESTREL-SOUND-GRADE FULL-BLEED PIXEL ISLAND ----------
function sample8(arr, u, v) {
  const fx = clamp(u, 0, 1) * 7;
  const fy = clamp(v, 0, 1) * 7;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(7, x0 + 1);
  const y1 = Math.min(7, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const a = arr[y0 * 8 + x0];
  const b = arr[y0 * 8 + x1];
  const c = arr[y1 * 8 + x0];
  const d = arr[y1 * 8 + x1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

function moLava(v) {
  return v > 0.7 ? '#ffd26b' : v > 0.56 ? '#e85d38' : '#4a3d45';
}

function renderPixelIsland(canvas, state, cam, ui, nowSec) {
  const vw0 = canvas.clientWidth || innerWidth;
  // Match Kestrel Sound's ~576x344 sunlit pixel crispness!
  const { vw, vh, targetW, targetH } = fitBuffer(canvas, vw0 < 720 ? 1.8 : 2.15);
  const ctx = canvas.getContext('2d');
  pxCtx = ctx;
  ctx.imageSmoothingEnabled = false;

  const w = state.wells[state.focal.wellId];
  const g = state.focal.grid;
  const scrambled = state.focal.scrambledCues;
  const hot = !w.hasRocky || w.temp > 338;
  const cold = w.hasRocky && w.temp < 255;
  const autumn = w.reservoir > 0.58 ? clamp((w.reservoir - 0.52) * 2.2) : 0;

  // Smooth Bayer-dithered sunlit sky-sea backdrop (ZERO rigid stripes!).
  const seaPal = hot
    ? pRamp(['#3c1e2a', '#5f282f', '#8e3d33', '#bf5e3c'], 16)
    : cold
      ? pRamp(['#13263a', '#1e3c57', '#2f5d78', '#518aa3'], 16)
      : scrambled
        ? pRamp(['#23333c', '#334852', '#47616b', '#5d7a82'], 16)
        : pRamp(['#18667d', '#218194', '#2ea1a8', '#52c4bd'], 16);
  for (let y = 0; y < targetH; y += 2) {
    const f = y / targetH;
    for (let x = 0; x < targetW; x += 2) {
      const bayer = (BAYER4[((x >> 1) & 3) + (((y >> 1) & 3) << 2)] / 16 - 0.5) * 0.14;
      const idx = Math.round(clamp(f * 0.92 + Math.sin(x * 0.015) * 0.04 + bayer) * 16);
      pBox(x, y, 2, 2, seaPal[idx]);
    }
  }
  // Sparkling sunlit water flecks (or drifting polar stars/aurora on cold worlds).
  for (let i = 0; i < 190; i++) {
    const wx = (rand(i, 31) * targetW + Math.sin(nowSec * 0.65 + i) * 5 + targetW) % targetW;
    const wy = rand(i, 59) * targetH;
    if (cold && wy < targetH * 0.25 && i % 3 === 0) {
      pDot(wx, wy, Math.sin(nowSec * 2 + i) > 0.2 ? '#e9f7ffbb' : '#8fd8ff66');
    } else {
      const col = hot ? '#ffa86644' : cold ? '#c4ecff44' : '#d2fff566';
      pBox(wx, wy, 2 + (i % 4), 1, col);
    }
  }
  // Soft aurora ribbons on icy worlds.
  if (cold) {
    for (let x = 0; x < targetW; x += 3) {
      const ay = 26 + Math.sin(x * 0.02 + nowSec * 0.4) * 10;
      pBox(x, ay, 3, 6, '#7ee3cb1e');
      pBox(x, ay + 6, 3, 4, '#6aa9ff16');
    }
  }
  // Gentle birds over living worlds.
  if (w.hasSolvent && w.tier >= 2) {
    for (let i = 0; i < 5; i++) {
      const bx = ((targetW * 0.5 + nowSec * (8 + i * 1.2) + i * 32) % (targetW + 30)) - 15;
      const by = targetH * 0.14 + Math.sin(nowSec * 0.9 + i * 1.4) * 8 + i * 5;
      drawBird(bx, by, nowSec * 5 + i * 2);
    }
  }

  // Build crisp 32x32 island heightfield blending real 8x8 basin data with alpine peaks + pass fjord!
  const M = 32;
  const cx = Math.round(targetW / 2 + cam.panX * 0.45);
  const stepX = (vw0 < 720 ? 5.2 : 6.4) * cam.zoom;
  const stepY = stepX * 0.5;
  const diamR = Math.max(3, Math.round(stepY));
  const cy = Math.round(targetH * 0.49 - (M - 1) * stepY * 0.96 + cam.panY * 0.45);
  const hScale = 5.4 * cam.zoom;

  const Z = new Float32Array(M * M);
  const M_MOIST = new Float32Array(M * M);
  const M_FOOD = new Float32Array(M * M);
  const SEAM = new Uint8Array(M * M);
  const COAST = new Uint8Array(M * M);

  for (let iy = 0; iy < M; iy++) {
    for (let ix = 0; ix < M; ix++) {
      const k = iy * M + ix;
      const u = ix / (M - 1);
      const v = iy / (M - 1);
      const edge = Math.min(ix, iy, M - 1 - ix, M - 1 - iy);
      const islandMask = clamp((edge - 0.6) / 3.2);
      // Sculpted twin-peak island framing lush green meadows and a scenic central pass.
      const westRidge = Math.exp(-(((u - 0.25) / 0.17) ** 2) - ((v - 0.31) / 0.20) ** 2) * 2.85;
      const eastRidge = Math.exp(-(((u - 0.74) / 0.18) ** 2) - ((v - 0.34) / 0.21) ** 2) * 2.35;
      const meadowBase = Math.exp(-(((u - 0.5) / 0.45) ** 2) - ((v - 0.56) / 0.39) ** 2) * 1.15;
      const kernelZ = sample8(g.z, u, v) * 0.38;
      const detail = (fbm(u * 5.2 + w.id * 0.7, v * 5.2) - 0.48) * 1.1;
      // Crisp central pass running down u ≈ 0.50 (matching kernel west/east split!).
      const passDist = Math.abs(u - 0.5 + Math.sin(v * 6 + w.id) * 0.03);
      const inPass = passDist < 0.068;
      const nearPass = passDist < 0.105;
      SEAM[k] = inPass ? 1 : 0;

      // Carve bays at north & south ends of the pass; flood whole pass when barrier is severed!
      const bayCarve = (!g.barrierOpen && nearPass)
        ? 4.2
        : inPass
          ? (v < 0.22 || v > 0.74 ? 2.4 : 0.65)
          : 0;
      let rawZ = (kernelZ + westRidge + eastRidge + meadowBase + detail) * islandMask - bayCarve;
      if (cold) rawZ += Math.max(0, fbm(u * 7.5 + 2, v * 7.5) - 0.44) * 2.2 * islandMask;
      if (hot) rawZ += Math.max(0, fbm(u * 6.5 + 5, v * 6.5) - 0.4) * 2.2 * islandMask;
      if (edge <= 1) rawZ = -0.35;
      Z[k] = rawZ;
      M_MOIST[k] = sample8(g.moist, u, v);
      M_FOOD[k] = sample8(g.food, u, v);
      COAST[k] = rawZ > 0.22 ? 1 : 0;
    }
  }

  const proj = (ix, iy, z) => [cx + (ix - iy) * stepX, cy + (ix + iy) * stepY - Math.max(0, z) * hScale];
  const props = []; // Depth-sorted trees, cottages, boulders, spire, and creatures!
  const seamMid = [];

  for (let d = 0; d < M * 2 - 1; d++) {
    for (let ix = 0; ix < M; ix++) {
      const iy = d - ix;
      if (iy < 0 || iy >= M) continue;
      const k = iy * M + ix;
      const z = Z[k];
      const moist = M_MOIST[k];
      const food = M_FOOD[k];
      const isPass = SEAM[k] === 1;
      const u = ix / (M - 1);
      const v = iy / (M - 1);
      const [px, py] = proj(ix, iy, z);
      const isBorder = ix === M - 1 || iy === M - 1;

      // Stratified geological cutaway block matching Kestrel Sound.
      if (isBorder) {
        const drop = Math.round(18 * cam.zoom);
        const half = Math.ceil(stepX);
        for (let q = -half; q < half; q++) {
          const right = q >= 0;
          const base = py + diamR - 1 - Math.floor(Math.abs(q + 0.5) / 2);
          for (let h = 0; h <= drop; h++) {
            let c;
            if (hot) c = h < 3 ? (right ? '#7e3128' : '#a84734') : h < 8 ? (right ? '#4e3536' : '#6e4944') : (right ? '#312329' : '#432f33');
            else if (cold) c = h < 3 ? (right ? '#3c7794' : '#5aa0b8') : h < 8 ? (right ? '#284a61' : '#3a667d') : (right ? '#303b4a' : '#445261');
            else {
              c = h < 2 ? (right ? '#328c99' : '#50b4b1')
                : h < 5 ? (right ? '#247789' : '#2a939d')
                  : h < 9 ? (right ? '#216476' : '#277e8d')
                    : h < 12 ? (right ? '#493e40' : '#6a5950')
                      : h < 15 ? (w.reservoir > 0.3 ? (right ? '#a37148' : '#c9945f') : (right ? '#89664f' : '#ad8966'))
                        : (right ? '#473c3f' : '#624d47');
            }
            pDot(px + q, base + h, c);
          }
        }
      }

      // Directional sunlight slope shading.
      const zE = ix < M - 1 ? Z[k + 1] : z;
      const zS = iy < M - 1 ? Z[k + M] : z;
      const shade = clamp((zE - zS) * 0.32, -0.32, 0.32);

      // Terrain color palette strictly anchored to live physics!
      let topC;
      if (z <= 0.22) {
        const shim = 0.5 + 0.5 * Math.sin(nowSec * 2.5 + ix * 0.6 + iy * 0.5);
        if (hot) topC = pMix('#853227', '#ff8c42', shim * 0.45);
        else if (cold) topC = pMix('#356c8a', '#7dc7de', shim * 0.35);
        else if (!g.barrierOpen && isPass) topC = shim > 0.6 ? '#76f2df' : '#2fa6b5';
        else topC = pMix('#2f9ca8', '#6ce0d2', shim * 0.28 + (rand(ix, iy, 2) > 0.85 ? 0.25 : 0));
      } else if (hot) {
        const lf = fbm(u * 9, v * 9 + nowSec * 0.14);
        topC = z > 2.2 ? pMix('#463a40', '#705e60', clamp(0.5 - shade)) : moLava(lf);
      } else if (cold) {
        topC = z > 2.6 ? '#f4fbff' : z > 1.3 ? pMix('#83b2c9', '#d2ebf5', clamp(0.5 - shade)) : pMix('#4c7c96', '#76abc2', clamp(0.5 - shade));
      } else {
        const sand = z < 0.65;
        const rock = z > 2.25;
        const snow = z > 3.05;
        if (snow) topC = pMix('#ddebe9', '#fffce8', clamp(0.62 - shade));
        else if (rock) topC = pMix('#808880', '#c9c7b7', clamp(0.55 - shade));
        else if (sand) topC = pMix('#dab872', '#f5e1a8', clamp(0.55 - shade));
        else {
          const lush = pMix('#98be62', '#4c9858', clamp(food * 0.7 + moist * 0.42));
          topC = autumn > 0.1 ? pMix(lush, '#d1984d', autumn * 0.55) : lush;
          topC = shade < 0 ? pMix(topC, '#e8eea0', -shade * 0.55) : pMix(topC, '#295742', shade * 0.72);
        }
      }

      // Bioluminescent jade RAF pools in damp lowlands when chemistry closes!
      if (w.rafClosed && w.hasSolvent && !hot && !cold && z > 0.24 && z < 1.15 && moist > 0.48 && rand(ix, iy, w.id) > 0.72) {
        topC = Math.sin(nowSec * 3 + ix + iy) > 0 ? '#76ffe3' : '#2dc2b3';
      }

      // Draw soil/stone/snow cliff risers cleanly ONLY on exposed SW/SE faces BEFORE top diamond!
      const zFaceS = iy < M - 1 ? Math.max(0, Z[k + M]) : 0;
      const zFaceE = ix < M - 1 ? Math.max(0, Z[k + 1]) : 0;
      const half = Math.ceil(stepX);
      if (!isBorder && z > 0.2) {
        const isSnowTop = !hot && !cold && z > 3.05;
        const isRockTop = !hot && !cold && z > 2.25;
        const leftCol = hot ? '#6b4744' : cold ? (z > 2.6 ? '#b8d7e6' : '#6390ab') : isSnowTop ? '#c9dbdb' : isRockTop ? '#8f9691' : '#b2875b';
        const rightCol = hot ? '#402c30' : cold ? (z > 2.6 ? '#85aac0' : '#40657d') : isSnowTop ? '#97b2b5' : isRockTop ? '#606b6b' : '#78573f';
        if (z > zFaceS + 0.12) {
          const chS = Math.min(20, Math.ceil((z - zFaceS) * hScale + 3));
          for (let q = -half; q < 0; q++) {
            const topY = py + diamR - Math.floor(Math.abs(q + 0.5) / 2) - 1;
            pBox(px + q, topY, 1, chS, leftCol);
          }
        }
        if (z > zFaceE + 0.12) {
          const chE = Math.min(20, Math.ceil((z - zFaceE) * hScale + 3));
          for (let q = 0; q < half; q++) {
            const topY = py + diamR - Math.floor(Math.abs(q + 0.5) / 2) - 1;
            pBox(px + q, topY, 1, chE, rightCol);
          }
        }
      }

      pDiamond(px, py, diamR, topC);

      // Coastal white foam flecks along water edges.
      if (z <= 0.22 && (ix > 0 && COAST[k - 1] || iy > 0 && COAST[k - M] || ix < M - 1 && COAST[k + 1] || iy < M - 1 && COAST[k + M])) {
        if (Math.sin(nowSec * 2.8 + ix * 1.1 + iy * 0.7) > -0.25 && !hot) {
          pBox(px - 2, py, 3, 1, cold ? '#eef9ffaa' : '#eafff9cc');
        }
      }

      if (isPass && iy > 6 && iy < M - 7) seamMid.push([px, py, z]);

      // Wooden bridge connecting east/west halves when open; two shoreline beacons when severed!
      if (iy === 15 && isPass && z > 0.1 && g.barrierOpen && w.tier >= 4) {
        pBox(px - 5, py - 1, 10, 2, '#9e6b43');
        pBox(px - 5, py - 2, 10, 1, '#e8c488');
      }
      if (!g.barrierOpen && iy === 15 && (ix === 12 || ix === 20) && z > 0.15) {
        props.push({ y: py + 4, fn: () => { pBox(px - 2, py - 9, 5, 9, '#9e322a'); pBox(px - 2, py - 9, 5, 2, '#e2745e'); pBox(px - 1, py - 11, 3, 2, '#ffe98a'); } });
      }

      // Queue depth-sorted trees, wildflowers, rocks, and cottages!
      if (!hot && !cold && w.hasSolvent && z > 0.72 && !isPass) {
        const r1 = rand(ix, iy, w.id + 5);
        if (z > 1.75 && z < 3.45 && r1 > 0.76) {
          props.push({ y: py, fn: () => drawFir(px, py - 1, Math.floor(rand(ix, iy, 3) * 2), z > 2.9 ? 0.65 : 0, rand(ix, iy, 9)) });
        } else if (z > 0.85 && z <= 1.75 && food > 0.25 && r1 > 0.79) {
          props.push({ y: py, fn: () => drawShrub(px, py - 1, Math.floor(rand(ix, iy, 4) * 2), rand(ix, iy, 11), autumn) });
        } else if (r1 > 0.66 && r1 <= 0.71 && z > 0.8 && z < 2.2) {
          props.push({ y: py, fn: () => drawHerbs(px, py, rand(ix, iy, 14)) });
        } else if (r1 > 0.62 && r1 <= 0.65 && z > 1.1) {
          props.push({ y: py, fn: () => drawRock(px, py, 2 + (ix % 2), false) });
        }
        // Cozy lit cottages tucked into sunny clearings!
        if (w.tier >= 5 && z > 0.8 && z < 2.1 && rand(ix, iy, w.id + 77) > 0.962) {
          const lit = w.knowledge >= 2;
          props.push({ y: py + 1, fn: () => drawCottage(px, py - 1, Math.floor(w.knowledge / 4), lit, nowSec + ix) });
        }
      } else if (cold && z > 0.65 && !isPass && rand(ix, iy, w.id + 33) > 0.92) {
        props.push({ y: py, fn: () => drawRock(px, py, 2 + (iy % 2), true) });
      }
    }
  }

  // Tier-6 brass launch spire on the western alpine ridge + rising rocket!
  if (w.tier >= 6) {
    const sxI = 9;
    const syI = 9;
    const [sx, sy] = proj(sxI, syI, Math.max(0.5, Z[syI * M + sxI]));
    props.push({
      y: sy + 2,
      fn: () => {
        drawSpire(sx, sy - 2, nowSec);
        const rPhase = (nowSec * 0.24) % 1;
        if (rPhase < 0.72) {
          const rx = sx + rPhase * 16;
          const ry = sy - 22 - rPhase * rPhase * 150;
          if (ry > -10) {
            pBox(rx - 1, ry - 2, 2, 4, '#fff8de');
            pDot(rx, ry + 3, '#ff9848');
            if (Math.sin(nowSec * 40 + rPhase * 100) > -0.2) pDot(rx - 1, ry + 5, '#ffd77888');
          }
        }
      },
    });
  }

  // Place live cooperators/raiders STRICTLY on dry inland tiles (capped at 16 for clean readability!).
  const hits = [];
  const visibleComps = state.focal.compartments.slice(0, 16);
  for (const c of visibleComps) {
    const gx = (c.cell % 8) / 7;
    const gy = ((c.cell / 8) | 0) / 7;
    let ix = clamp(Math.round(5 + gx * (M - 11)), 4, M - 5);
    const iy = clamp(Math.round(5 + gy * (M - 11)), 4, M - 5);
    let cz = Z[iy * M + ix];
    if (cz <= 0.35 || SEAM[iy * M + ix]) {
      // Shift inland onto a solid meadow/ridge tile away from the water channel.
      const step = ix < M / 2 ? -1 : 1;
      let found = false;
      for (let d = 1; d <= 6; d++) {
        const tx = clamp(ix + step * d, 4, M - 5);
        if (Z[iy * M + tx] > 0.45 && !SEAM[iy * M + tx]) {
          ix = tx;
          cz = Z[iy * M + tx];
          found = true;
          break;
        }
      }
      if (!found) continue;
    }
    const [px, py] = proj(ix, iy, cz);
    const hop = Math.sin(nowSec * 4.5 + c.id * 1.7) > 0.85 ? 1 : 0;
    const blink = Math.sin(nowSec * 1.8 + c.id * 7) > 0.96;
    props.push({
      y: py + 1.5,
      fn: () => {
        drawPika(px, py, clamp(c.energy / 1.1), Boolean(c.coop), c.id % 2 === 0, hop, blink);
        if (c.memBits > 0) {
          const my = py - 15 - Math.round(Math.sin(nowSec * 3 + c.id));
          pDot(px, my, scrambled ? '#f06e5c' : '#ffcf72');
        }
      },
    });
    hits.push({ kind: 'comp', id: c.id, x: (px / targetW) * vw, y: ((py - 5) / targetH) * vh, r: 16 });
  }

  props.sort((a, b) => a.y - b.y);
  for (const pr of props) pr.fn();

  // Clickable central pass seam!
  if (seamMid.length) {
    const mid = seamMid[Math.floor(seamMid.length / 2)];
    hits.push({ kind: 'pass', x: (mid[0] / targetW) * vw, y: (mid[1] / targetH) * vh, r: 36 });
  }

  if (hot) {
    for (let i = 0; i < 26; i++) {
      const ex = rand(i, 4) * targetW;
      const ey = targetH - ((nowSec * 18 + i * 29) % targetH);
      pDot(ex, ey, i % 2 ? '#ffb95e' : '#f06e5c');
    }
  } else if (cold) {
    for (let i = 0; i < 34; i++) {
      const sx = (rand(i, 8) * targetW + nowSec * 6) % targetW;
      const sy = (nowSec * 14 + i * 31) % targetH;
      pDot(sx, sy, '#eef7ffaa');
    }
  }

  return hits;
}

// ---------- Compact Lab Drawer Visualizations (Ladder SVG + RAF/Coop Mini-Canvas) ----------
function renderMiniNetwork(canvas, state) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = (canvas.width = canvas.clientWidth * 2 || 620);
  const H = (canvas.height = canvas.clientHeight * 2 || 316);
  ctx.clearRect(0, 0, W, H);
  const w = state.wells[state.focal.wellId];
  const lCx = W * 0.27;
  const rCx = W * 0.73;
  const cy = H * 0.52;
  const rad = Math.min(W * 0.19, H * 0.34);

  const sp = [];
  for (let s = 0; s < 8; s++) {
    const a = -Math.PI + (s / 8) * Math.PI * 2;
    sp.push([lCx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  // Honest sync: only highlight reaction arcs when RAF is currently populated/closed.
  const rxSet = new Set(w.rafSize > 0 ? w.rafReactions || [] : []);
  for (const r of REACTIONS) {
    const on = rxSet.has(r.id);
    ctx.beginPath();
    ctx.moveTo(sp[r.cat][0], sp[r.cat][1]);
    ctx.quadraticCurveTo(lCx, cy, sp[r.out][0], sp[r.out][1]);
    ctx.strokeStyle = on ? '#7ee3cb' : '#ffffff22';
    ctx.lineWidth = on ? 2.4 : 1;
    ctx.stroke();
  }
  for (let s = 0; s < 8; s++) {
    ctx.beginPath();
    ctx.arc(sp[s][0], sp[s][1], s < 2 ? 9 : 11, 0, Math.PI * 2);
    ctx.fillStyle = s < 2 ? '#ffcf72' : w.rafSize > 0 && (w.rafSpecies || []).includes(s) ? '#1f7a76' : '#1d313d';
    ctx.fill();
  }
  ctx.fillStyle = '#dbe7e4';
  ctx.font = 'bold 18px Consolas,monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`RAF ${w.rafSize} rx`, lCx, 28);
  ctx.fillText(state.focal.grid.barrierOpen ? `Coop N=${w.pop}` : `Split N_eff=${w.Neff}`, rCx, 28);

  const comps = state.focal.compartments.slice(0, 20);
  if (!comps.length) return;
  const severed = !state.focal.grid.barrierOpen;
  const pos = new Array(comps.length);
  if (severed) {
    const west = [];
    const east = [];
    comps.forEach((c, i) => (state.focal.grid.west[c.cell] ? west : east).push(i));
    west.forEach((ci, k) => {
      const a = (k / Math.max(1, west.length)) * Math.PI * 2;
      pos[ci] = [rCx - rad * 0.56 + Math.cos(a) * rad * 0.36, cy + Math.sin(a) * rad * 0.36];
    });
    east.forEach((ci, k) => {
      const a = (k / Math.max(1, east.length)) * Math.PI * 2;
      pos[ci] = [rCx + rad * 0.56 + Math.cos(a) * rad * 0.36, cy + Math.sin(a) * rad * 0.36];
    });
    ctx.strokeStyle = '#f06e5c88';
    ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(rCx, cy - rad); ctx.lineTo(rCx, cy + rad); ctx.stroke();
    ctx.setLineDash([]);
  } else {
    comps.forEach((c, i) => {
      const a = (i / comps.length) * Math.PI * 2;
      pos[i] = [rCx + Math.cos(a) * rad * 0.9, cy + Math.sin(a) * rad * 0.9];
    });
  }
  for (let i = 0; i < comps.length; i++) {
    ctx.beginPath();
    ctx.arc(pos[i][0], pos[i][1], 7, 0, Math.PI * 2);
    ctx.fillStyle = comps[i].coop ? '#7ee3cb' : '#f06e5c';
    ctx.fill();
  }
}

function renderLadder(svg, history, otherHistory, metricKey, onPick) {
  if (!svg) return;
  const W = 320;
  const H = 74;
  const all = history.concat(otherHistory || []);
  if (!all.length) { svg.innerHTML = ''; return; }
  const tMin = Math.min(...all.map((p) => p.tick));
  const tMax = Math.max(tMin + 10, ...all.map((p) => p.tick));
  const vals = all.map((p) => Number(p[metricKey]) || 0);
  let yMin = Math.min(0, ...vals);
  let yMax = Math.max(...vals);
  if (metricKey === 'maxTier') { yMin = 0; yMax = 6; }
  if (metricKey === 'coopFrac') { yMin = 0; yMax = 1; }
  if (yMax - yMin < 0.05) yMax = yMin + 1;
  const px = (t) => 28 + ((t - tMin) / (tMax - tMin)) * (W - 36);
  const py = (v) => H - 14 - ((v - yMin) / (yMax - yMin)) * (H - 22);
  const pathOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${px(p.tick).toFixed(1)},${py(Number(p[metricKey]) || 0).toFixed(1)}`).join(' ');
  let html = `<line x1="28" y1="${H - 14}" x2="${W - 8}" y2="${H - 14}" stroke="#ffffff22"/>`;
  if (otherHistory && otherHistory.length > 1) {
    html += `<path d="${pathOf(otherHistory)}" fill="none" stroke="#ffcf72" stroke-width="1.6" stroke-dasharray="4 3"/>`;
  }
  if (history.length > 1) {
    html += `<path d="${pathOf(history)}" fill="none" stroke="#7ee3cb" stroke-width="2"/>`;
  }
  html += `<text x="24" y="13" text-anchor="end" font-family="Consolas,monospace" font-size="8.5" fill="#9eb5bc">${yMax.toFixed(yMax <= 1 ? 2 : 0)}</text>`;
  html += `<text x="24" y="${H - 11}" text-anchor="end" font-family="Consolas,monospace" font-size="8.5" fill="#9eb5bc">${yMin.toFixed(yMin < 0 ? 2 : 0)}</text>`;
  html += `<text x="28" y="${H - 3}" font-family="Consolas,monospace" font-size="8" fill="#9eb5bc">t=${tMin}</text>`;
  html += `<text x="${W - 8}" y="${H - 3}" text-anchor="end" font-family="Consolas,monospace" font-size="8" fill="#9eb5bc">t=${tMax}</text>`;
  svg.innerHTML = html;
  svg.onclick = (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    onPick(Math.round(tMin + clamp((x - 28) / (W - 36)) * (tMax - tMin)));
  };
}
