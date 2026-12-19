const { TAU, rand, clamp, first, terrain, position, Myr } = require('./kernel');
const { filterRecord } = require('./record');
const { alive } = require('./clock');
const PI = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  R = rand,
  sat = clamp;
const art = document.getElementById('stage'),
  canvas = art.getContext('2d');
// Pixel atlas. Each drawing primitive lands on an integer, including the 2:1 ground diamonds.
let pen;
const box = (x, y, w, h, c) => {
  pen.fillStyle = c;
  pen.fillRect(Math.round(x), Math.round(y), w, h);
};
const dot = (x, y, c) => box(x, y, 1, 1, c);
function oval(x, y, rx, ry, c) {
  for (let a = -ry; a <= ry; a++) {
    let w = Math.round(rx * Math.sqrt(1 - (a / (ry + 0.18)) ** 2));
    box(x - w, y + a, 2 * w + 1, 1, c);
  }
}
function diamond(x, y, c, r = 4) {
  for (let a = 0; a < r; a++) {
    box(x - 2 * (a + 1), y - r + a, 4 * (a + 1), 1, c);
    box(x - 2 * (a + 1), y + r - 1 - a, 4 * (a + 1), 1, c);
  }
}
function mix(a, b, f) {
  const k = clamp(f),
    p = parseInt(a.slice(1), 16),
    q = parseInt(b.slice(1), 16);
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
function sprite(x, y, s, p, flip = false) {
  s.forEach((row, j) => {
    for (let k = 0; k < row.length; k++)
      if (p[row[k]]) dot(x + (flip ? row.length - 1 - k : k), y + j, p[row[k]]);
  });
}
const pikaArt = [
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
function pika(x, y, coat = 0.5, flip = false, hop = 0, baby = false, blink = false) {
  const pal = {
    '#': '#47332b',
    h: mix('#b96634', '#fff3d2', coat),
    r: '#e19176',
    o: mix('#8b492b', '#ddba8c', coat),
    s: mix('#6b4335', '#ad8461', coat),
    w: '#fff4d5',
    p: '#f09b77',
  };
  x = Math.round(x);
  y = Math.round(y);
  oval(x, y, 6, 1, '#243e3c65');
  const art = baby
    ? [
        '   ##  ##    ',
        '  #hr##rh#   ',
        '  #whhhhho#  ',
        ' #whhhhhho#  ',
        ' #h#hhhh#ho# ',
        ' #p#hwwh#po# ',
        ' #ppw##wppo##',
        ' #owwwwwwoo#w',
        '  #oowwwos## ',
        '   ##  ##    ',
      ]
    : pikaArt;
  sprite(x - (baby ? 6 : 8), y - (baby ? 9 : 12) - hop, art, pal, flip);
  if (blink && !baby) box(x + (flip ? -2 : -4), y - 6 - hop, 6, 1, pal.h);
}
function fir(x, y, s, snow = 0, hue = 0) {
  x = Math.round(x);
  y = Math.round(y);
  let p =
    hue > 0.5
      ? ['#163e39', '#235746', '#387657', '#689445', '#b4c952']
      : ['#153e40', '#1e5751', '#257266', '#4a9770', '#92bb64'];
  oval(x + 2, y, 6, 2, '#193b3459');
  box(x - 1, y - 9, 3, 10, '#503733');
  box(x - 1, y - 6, 1, 6, '#ad6641');
  let h = 13 + s * 3;
  for (let j = 0; j < 4; j++) {
    const r = Math.floor(5 + s * 0.64 - j * 0.91);
    const b = y - 3 - Math.floor((j * (h - 3)) / 4),
      t = j === 3 ? y - h - 3 : b - r - 2;
    for (let k = b; k >= t; k--) {
      let w = Math.round(r * ((k - t) / (b - t)) ** 1.38);
      let v = rand(x, k, j);
      if (k === b) {
        box(x - w + 1, k, 2 * w - 1, 1, p[0]);
        continue;
      }
      box(x - w - 1, k, w * 2 + 2, 1, p[0]);
      box(x - w, k, 2 * w + 1, 1, p[1]);
      box(x - w, k, w + 1, 1, p[2]);
      if (w > 0) {
        box(x - w, k, Math.ceil(w * 0.62), 1, p[3]);
        if (v < 0.64) dot(x + 1, k, p[2]);
      }
      if (k > t + 1 && v > 0.57) dot(x - w - 1, k, p[3]);
      if (k === t || v < 0.23) dot(x - w, k, p[4]);
      if (snow > 0.35 && k < b - 1) {
        box(x - w - 1, k, w + 2, 1, '#fffbe4');
        box(x + 1, k, w, 1, '#bedbd8');
      }
    }
  }
}
function shrub(x, y, s, hue, autumn = 0) {
  const p =
    autumn > 0.55
      ? ['#704637', '#aa6433', '#de8132', '#f5aa37', '#ffda60']
      : hue > 0.45
        ? ['#385234', '#547530', '#84a237', '#b6c940', '#e4e968']
        : ['#21513d', '#35774b', '#60a04e', '#8cc858', '#cae569'];
  const r = 4 + s;
  oval(x + 2, y, r, 2, '#29422655');
  box(x - 1, y - 7, 3, 8, '#573e2d');
  box(x - 1, y - 5, 1, 5, '#b16e41');
  for (const [dx, dy, h] of [
    [2, 0, 0],
    [-3, -1, 1],
    [0, -4, 2],
  ]) {
    const a = x + dx,
      b = y - 5 - s + dy;
    oval(a, b, r, r, p[0]);
    oval(a, b - 1, r - 1, r - 1, p[1]);
    oval(a - 1, b - 2, r - 2, r - 2, p[2]);
    oval(a - 2, b - 3, r - 3, r - 3, p[3]);
    for (let j = 0; j < 9; j++) {
      const u = Math.floor(rand(x, y, h, j) * (2 * r - 1)) - r + 1;
      const v = Math.floor(rand(y, x, h, j) * r) - r + 1;
      if (u * u + v * v <= r * r) box(a + u, b + v, 2, 1, p[clamp(3 + Math.sign(-u) - (j % 2), 0, 4)]);
    }
  }
}
function rock(x, y, size = 2) {
  oval(x + 1, y, size + 1, 1, '#28393566');
  oval(x, y - 1, size, size - 1, '#475653');
  oval(x - 1, y - 2, size - 1, Math.max(0, size - 2), '#8b9584');
  box(x - size + 1, y - size, size, 1, '#efe2bf');
}
function herbs(x, y, r, flowers = true) {
  const c = r > 0.55 ? '#ea7343' : r > 0.22 ? '#ffd243' : '#fff7df';
  box(x, y - 3, 1, 4, '#4a7e36');
  box(x - 2, y - 2, 2, 1, '#6c9227');
  dot(x + 1, y - 1, '#397039');
  if (flowers) {
    box(x - 1, y - 4, 3, 2, c);
    dot(x, y - 4, '#fff6a2');
  }
}
function bird(x, y, t) {
  for (let d of [-1, 1]) {
    box(x + d, y - 1, 2, 1, '#405455');
    box(x + 3 * d, y - 2 + Math.round(Math.sin(t) * 1.4), 2, 1, '#405455');
  }
  box(x, y, 2, 1, '#304c50');
}
// All art is plotted on a low-resolution pixel grid.
const W = 600,
  B = 360,
  X = 373,
  Y = 175,
  gold = '#ffcf79',
  milk = '#fff1c4',
  sea = '#7eecd2';
const buf = (w = W, h = B) => Object.assign(document.createElement('canvas'), { width: w, height: h });
function stamp(c, src, x = 0, y = 0) {
  c.drawImage(src, Math.round(x), Math.round(y));
}
function line(x, y, b, d, col) {
  let steps = Math.ceil(Math.max(Math.abs(x - b), Math.abs(y - d)));
  if (steps === 0) {
    dot(x, y, col);
    return;
  }
  for (let j = 0; j <= steps; j++) dot(x + ((b - x) * j) / steps, y + ((d - y) * j) / steps, col);
}
function orbit(cx, cy, a, b, phi, t, col, s = 0, end = TAU, skip = 1) {
  const n = Math.ceil(a * (end - s) * 1.22);
  for (let i = 0; i < n; i += skip) {
    const q = s + (i * (end - s)) / n + t,
      u = a * cos(q),
      v = b * sin(q);
    dot(cx + cos(phi) * u - sin(phi) * v, cy + cos(phi) * v + sin(phi) * u, col);
  }
}
function glow(x, y, r, c, f = 1) {
  const g = pen.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, c);
  g.addColorStop(0.3, c + '70');
  g.addColorStop(1, c + '00');
  pen.save();
  pen.globalCompositeOperation = 'lighter';
  pen.globalAlpha = sat(f);
  pen.fillStyle = g;
  pen.fillRect(x - r, y - r, 2 * r, 2 * r);
  pen.restore();
}
function sunstar(x, y, r = 3, c = milk) {
  glow(x, y, r * 3, c, 0.32);
  box(x - r, y, r * 2 + 1, 1, c);
  box(x, y - r - 1, 1, r * 2 + 3, c);
  if (r >= 3) box(x - 1, y - 1, 3, 3, '#fffce1');
}
const field = Float32Array.from({ length: 256 * 256 }, (_, i) => R(i, 23));
function grain(x, y) {
  const a = Math.floor(x),
    b = Math.floor(y);
  let u = x - a,
    v = y - b;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const f = (x, y) => field[(x & 255) + ((y & 255) << 8)];
  return (
    (1 - v) * ((1 - u) * f(a, b) + u * f(a + 1, b)) + v * ((1 - u) * f(a, b + 1) + u * f(a + 1, b + 1))
  );
}
function neb(x, y) {
  return (
    grain(x, y) * 0.47 +
    grain(x * 2 + 9, y * 2 + 11) * 0.26 +
    grain(x * 4, y * 4) * 0.14 +
    grain(x * 8, y * 8) * 0.08 +
    grain(x * 16, y * 16) * 0.05
  );
}
function pal(seq, n = 150) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const q = (i / n) * (seq.length - 1),
      j = Math.floor(q);
    return mix(seq[j], seq[Math.min(j + 1, seq.length - 1)], q - j);
  });
}
const ocean = pal(['#0c1830', '#1c4763', '#198693', '#4cbdb0', '#96e0c3']);
const continent = pal(['#172934', '#35544a', '#6f965b', '#bfc46e', '#f6d18c']);
const rockcolor = pal(['#231934', '#4e2932', '#984035', '#c86938', '#fea751']);
function house(x, y, tall, n, s) {
  const w = 4 + Math.floor(R(n, 21) * 3),
    h = 5 + tall;
  diamond(x + 1, y + 1, '#2b343168', 4);
  box(x - w, y - h, w + 1, h, '#ffdfa4');
  box(x + 1, y - h, w, h, '#b87950');
  box(x - w + 1, y - 4, 2, 4, '#5a433a');
  for (let t = 3; t < h; t += 4) {
    box(x - 2, y - t - 1, 2, 2, '#734637');
    box(x + 2, y - t - 1, 2, 2, '#fed371');
  }
  for (let i = 0; i < w; i++) {
    box(x - w - 1 + i, y - h - i, w + 1 - i, 1, i % 2 ? '#eb7041' : '#ff9952');
    box(x, y - h - i, w + 2 - i, 1, i === 0 ? '#6b3c3a' : '#9f4432');
  }
  if (n % 3 === 0)
    for (let i = 0; i < 6; i++) {
      let a = (i + s * 4) % 7;
      box(x + 1 + sin(s + n + a) * 1.5, y - h - w - a, 2, 2, '#fffde589');
    }
}
// The path is evaluated from one floating-point playhead. A single world-to-screen
// transform keeps successive points of interest on the camera axis across scales.
const smooth = (a, b, v) => {
  const x = sat((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const lerp = (a, b, u) => a + (b - a) * u,
  geo = (a, b, u) => a * (b / a) ** u;
let halfW = 360,
  halfH = 220,
  unit = 1,
  pan = [0, 0],
  zoom = 1,
  followed = null,
  hover = [],
  planetAxis = 0;
const beads = Array.from({ length: 11800 }, (_, k) => {
  const r = R(k, 24),
    d = R(k, 6) * TAU;
  const x = R(k, 25) * 940 - 470,
    y = R(k, 18) * 680 - 340;
  const v = grain(x / 61, y / 61);
  return {
    r,
    theta: r * 6.6 + ((k % 3) * TAU) / 3 + (R(k, 92) - 0.5) * (0.43 + R(k, 50) ** 2 * 3),
    d,
    x,
    y,
    s: (R(k, 42) - 0.5) * 12,
    brightness: R(k, 13),
    fx: x + 94 * (v - 0.5),
    fy: y + 109 * (grain(x / 62 + 3, y / 60) - 0.5),
    v,
  };
});
const dust = Array.from({ length: 5900 }, (_, i) => [
  R(i, 842),
  R(i, 101) * 6.283,
  (R(i, 54) - 0.5) * 9,
]);
const skyMap = buf(980, 680),
  skyPen = skyMap.getContext('2d');
function deepSky() {
  const d = skyPen.createImageData(980, 680);
  const colors = pal(['#020816', '#071325', '#13233f', '#273957', '#30636e', '#9c6170', '#edb580']);
  const rgb = colors.map((c) => parseInt(c.slice(1), 16));
  for (let y = 0; y < 680; y++)
    for (let x = 0; x < 980; x++) {
      const rid = neb(x / 153 + 43, y / 150 - 21),
        m = neb(x / 85 + 5 * rid, y / 72 + rid * 3);
      const band = 1 - sat(Math.abs(y - 340 + (x - 490) * 0.4 + 238 * (rid - 0.5)) / 208);
      const j = 4 * (y * 980 + x),
        color =
          rgb[
            Math.round(
              150 * sat(0.04 + (m - 0.23) * (0.3 + band ** 1.55 * 1.16) + 0.06 * (R(x, y, 27) - 0.5)),
            )
          ];
      d.data[j] = color >> 16;
      d.data[j + 1] = (color >> 8) & 255;
      d.data[j + 2] = color & 255;
      d.data[j + 3] = 255;
    }
  skyPen.putImageData(d, 0, 0);
  for (let i = 0; i < 4500; i++) {
    skyPen.fillStyle = i % 9 ? '#bde0fb75' : '#ffdfacb0';
    skyPen.fillRect(Math.round(R(i, 46) * 980), Math.round(R(i, 75) * 680), 1, 1);
  }
}
deepSky();
const skyWarm = buf(880, 590);
function earlySky() {
  const im = skyWarm.getContext('2d'),
    d = im.createImageData(880, 590);
  const colors = pal(['#080e23', '#241a35', '#5e2846', '#ba4240', '#f08036', '#ffc76a', '#ffedac']);
  const rgb = colors.map((c) => parseInt(c.slice(1), 16));
  for (let y = 0; y < 590; y++)
    for (let x = 0; x < 880; x++) {
      const u = x - 440,
        v = y - 295,
        r = Math.hypot(u, v);
      const a = neb(u / 120 + 12, v / 100 + 7),
        b = neb(u / 61 + a * 5, v / 70 + a * 4);
      const n = neb(u / 56 + 3 * b, v / 45 + 2 * b);
      const hot = sat(1.33 - r / 227);
      const j = 4 * (y * 880 + x),
        q =
          rgb[
            Math.round(
              150 *
                sat(
                  0.03 +
                    0.36 * hot +
                    0.3 * b +
                    0.14 * n +
                    0.54 * (1 - Math.abs(2 * a - 1)) ** 4 * hot +
                    0.34 * (n - 0.5) +
                    0.21 * (b - 0.5) +
                    R(x, y, 178) * 0.042,
                ),
            )
          ];
      d.data[j] = q >> 16;
      d.data[j + 1] = (q >> 8) & 255;
      d.data[j + 2] = q & 255;
      d.data[j + 3] = 255;
    }
  im.putImageData(d, 0, 0);
}
earlySky();
function sky(s, p) {
  const a = 1 + smooth(0, 4, p) * 0.19;
  const w = (2 * halfW) / unit,
    h = (2 * halfH) / unit;
  pen.drawImage(skyMap, (-w * a) / 2 - 16, (-h * a) / 2 - 16, w * a + 32, h * a + 32);
  if (p < 2.8) {
    const b = 1 + smooth(0, 2.8, p) * 0.52;
    pen.globalAlpha = 1 - smooth(0.05, 2.12, p);
    pen.drawImage(skyWarm, (-w * b) / 2 - 3, (-h * b) / 2 - 3, w * b + 6, h * b + 6);
    pen.globalAlpha = 1;
  }
  for (let k = 0; k < 148; k++) {
    let u = 0.65 + 0.35 * sin(k * 31 + s * 0.52),
      x = R(k, 306) * 880 - 440,
      y = R(k, 560) * 560 - 280;
    if (k % 6 === 0 && p > 1.55) sunstar(x, y, 1 + Math.round(1.5 * u), k % 2 ? '#f7c678' : '#daf8ff');
    else dot(x, y, k % 2 ? '#e9e4b9a0' : '#fbe4ffa0');
  }
}
function spiral(s, p) {
  const contraction = smooth(0.79, 3.35, p),
    rot = p * 0.52 + 0.03 * sin(s * 0.4),
    scale = geo(1, 31, smooth(3.32, 4.32, p)),
    focus = smooth(3.24, 4.15, p),
    ca = cos(-0.38),
    sa = sin(-0.38);
  const tx = cos(rot + 3.38) * 86,
    ty = sin(rot + 3.38) * 45;
  const shiftX = -focus * scale * (ca * tx - sa * ty),
    shiftY = -focus * scale * (sa * tx + ca * ty);
  const offset = [shiftX + (ca * tx - sa * ty) * scale, shiftY + (sa * tx + ca * ty) * scale];
  const vis = 1 - smooth(3.96, 4.48, p);
  if (vis <= 0) return offset;
  const hot = 1 - smooth(0.05, 1.95, p);
  if (hot > 0) {
    const rad = 116 + 22 * sin(p * 1.52);
    glow(0, 0, 232, '#ff7b1b', hot * 0.49);
    pen.globalAlpha = hot;
    for (let i = 0; i < 4; i++)
      orbit(0, 0, rad + 14 * i, rad + 14 * i, 0, 0.03 * s, '#ffdb8677', 0, TAU, i % 2 ? 5 : 1);
    for (let i = 0; i < 360; i++) {
      let theta = (i * TAU) / 360 + 0.07 * p;
      if (i % 4 === 0)
        line(
          cos(theta) * (rad + 28),
          sin(theta) * (rad + 28),
          cos(theta) * (rad + (i % 20 === 0 ? 36 : 31)),
          sin(theta) * (rad + (i % 20 === 0 ? 36 : 31)),
          '#ffedac8b',
        );
    }
    pen.globalAlpha = 1;
  }
  const heat = ['#ffb349b0', '#ffde86d9', '#fcc67499', '#ffefb2ce', '#fff4ab', '#ffaa5c9a'];
  const cool = ['#8cc4dedd', '#d8bbcdaf', '#72abeacc', '#9385c798', '#ffe3abca', '#eaa6b5b0'];
  const phase = smooth(0.5, 2, p);
  const swatches = heat.map(
    (c, i) => mix(c.slice(0, 7), cool[i].slice(0, 7), phase) + cool[i].slice(7),
  );
  const b0 = smooth(2.26, 3.44, p);
  if (b0 > 0.001 && scale < 6) glow(shiftX, shiftY, 126 * scale, '#7050ab', 0.5 * b0);
  pen.globalAlpha = vis;
  for (let k = 0; k < beads.length; k++) {
    const z = beads[k];
    let x = z.fx + sin(z.y * 0.06 + s * 0.19 + p) * 6,
      y = z.fy + cos(z.x * 0.04 + s * 0.15) * 7;
    const rr = z.r ** 1.33 * 194;
    const a = z.theta + rot;
    const gx = cos(a) * rr,
      gy = sin(a) * rr * 0.54 + z.s;
    const dx = lerp(x, ca * gx - sa * gy, contraction) * scale + shiftX,
      dy = lerp(y, sa * gx + ca * gy, contraction) * scale + shiftY;
    if (Math.abs(dx) > 570 || Math.abs(dy) > 380) continue;
    if (k % 313 === 0 && contraction > 0.15 && z.r > 0.18)
      sunstar(dx, dy, 1 + Math.round(1.6 * z.brightness), k % 2 ? milk : '#b3e8ff');
    else dot(dx, dy, swatches[k % 6]);
  }
  pen.globalAlpha = 1;
  if (b0 > 0 && scale < 6) {
    glow(shiftX, shiftY, 66 * scale, '#ff9454', b0 * vis);
    glow(shiftX, shiftY, 31 * scale, '#ffeda5', b0 * vis);
  }
  if (hot > 0.001) {
    const r = 87 + smooth(0, 1.3, p) * 48;
    for (let i = 0; i < 3500; i++) {
      const z = beads[i],
        theta = z.d + 0.015 * s;
      const d = (0.33 + z.r * 0.68) * (r + 38 * sin(theta * 3 + p) + 10 * sin(theta * 8 + s * 0.3));
      pen.globalAlpha = hot;
      dot(d * cos(theta), d * sin(theta), i % 4 ? gold : milk);
    }
    pen.globalAlpha = 1;
    glow(0, 0, 82, '#ff5c12', hot * 0.8);
    glow(0, 0, 33, '#ffca65', hot * 0.9);
  }
  return offset;
}
function solar(s, p, sun) {
  const zoomIn = smooth(4.42, 5.28, p),
    phase = geo(0.002, 1, smooth(3.45, 4.19, p)),
    radius = geo(1, 14, zoomIn);
  const a0 = -0.29,
    c = cos(a0),
    e = sin(a0);
  const angle = (p, i) =>
    0.38 + i * 2.57 + (Math.min(p, 5.29) - 4.6) * (4.8 - i * 0.66) + 0.055 * sin(s * 0.55);
  const place = (i) => {
    const r = (50 + i * 36) * radius * phase,
      a = angle(p, i);
    const dx = r * cos(a),
      dy = r * 0.37 * sin(a);
    return [dx * c - dy * e, dx * e + dy * c];
  };
  const [px, py] = place(2),
    x = sun[0] - px * zoomIn,
    y = sun[1] - py * zoomIn;
  if (p < 5.28) {
    const opacity = smooth(3.22, 3.67, p);
    pen.save();
    pen.translate(x, y);
    pen.globalAlpha = opacity;
    const len = phase * radius;
    for (const [r0, theta, z] of dust) {
      const r = (16 + r0 * 198) * len,
        q = theta + (Math.min(5, p) * 2.5) / (0.6 + r0) + s * 0.039;
      const dx = r * cos(q),
        dy = r * 0.37 * sin(q) + z * len;
      if (r0 > 1 - smooth(4.19, 5.12, p) * 0.99) continue;
      dot(c * dx - e * dy, e * dx + c * dy, z < 1 ? '#efb977a9' : '#d8793c9a');
    }
    if (phase > 0.12) {
      for (let k = 0; k < 5; k++) {
        let [xx, yy] = place(k);
        const r = (50 + k * 36) * len;
        orbit(0, 0, r, r * 0.37, a0, 0, '#ffdd9858', 0, TAU, r < 450 ? 1 : 4);
        if (k !== 2) {
          const d = Math.round((k + 2) * len * smooth(3.9, 4.56, p));
          if (d) {
            oval(xx, yy, d, d, '#412945');
            oval(xx - 1, yy - 1, d - 1, d - 1, ['#f9be72', '#ee8e56', '', '#da7855', '#e2ac84'][k]);
          }
        }
      }
    }
    pen.restore();
    if (Math.abs(x) < 650) {
      glow(x, y, Math.min(155, 10 + 64 * len), '#ff7b28', opacity * 0.92);
      glow(x, y, Math.min(85, 3 + 33 * len), '#ffe563', opacity);
      if (phase > 0.08) oval(x, y, Math.round(10 * len), Math.round(10 * len), milk);
    }
  }
  return [x + px, y + py];
}
// Hemisphere texture, centered on the same patch of ocean as the ground model.
let globeKey = '',
  planet = buf(261, 261);
function drawEarth(x, y, r, p, s, state) {
  if (r < 0.5) return;
  const spin = 0.72 + smooth(4.28, 5.29, p) * 1.6 + smooth(11, 12.3, p) * 0.5,
    wet = smooth(4.95, 5.62, p) * clamp((state.world?.water || 0) * 2.6);
  const key =
    Math.floor(spin * 110) +
    '_' +
    Math.floor(wet * 50) +
    '_' +
    Math.floor((state.world?.ice || 0) * 10) +
    '_' +
    Math.floor((state.world?.oxygen || 0) * 6) +
    '_' +
    state.seed;
  if (key !== globeKey) {
    globeKey = key;
    const c = planet.getContext('2d'),
      image = c.createImageData(261, 261),
      d = image.data;
    for (let yy = -128; yy <= 128; yy++)
      for (let xx = -128; xx <= 128; xx++) {
        const dist = (xx * xx + yy * yy) / 16384;
        if (dist > 1) continue;
        const z = Math.sqrt(1 - dist),
          lat = Math.asin(yy / 128),
          lng = Math.atan2(xx / 128, z) + spin;
        const xn = cos(lng) * cos(lat) * 4,
          zn = sin(lng) * cos(lat) * 4;
        const n =
          neb(xn + 12 + (state.seed % 49) + zn * 0.31, zn * 0.64 + lat * 4 + 21) -
          0.37 * sat(1 - dist * 48);
        const daylight = sat(0.24 + 0.75 * ((-xx * 0.76) / 128 - (yy * 0.25) / 128 + z * 0.64));
        const clouds = grain(xn + lat * 3 + zn * 0.25, lat * 12 + zn * 0.8 + 4 * n);
        let landColor =
          n > 0.515
            ? continent[Math.round(sat(n * 0.86 + 0.55 * daylight - 0.22) * 150)]
            : ocean[Math.round(sat(n * 0.96 + 0.42 * daylight - 0.1) * 150)];
        if ((clouds > 0.74 && dist > 0.035) || Math.abs(lat) > 1.16 + 0.28 * n)
          landColor = clouds > 0.79 ? '#fff8d9' : '#c9e0d5';
        const lava =
          Math.abs(n - 0.49) < 0.019
            ? '#ffad38'
            : rockcolor[Math.round(sat(n * 0.78 + daylight * 0.45) * 150)];
        if (n > 0.515 && clouds < 0.74)
          landColor = mix('#ae8563', landColor, clamp((state.world?.biomass || 0) / 170));
        if (Math.abs(lat) > 1.55 - (state.world?.ice || 0) * 1.6) landColor = '#e1f4f9';
        let v = wet === 1 ? landColor : mix(lava, landColor, wet);
        if (daylight < 0.73) v = mix(v, '#09142b', Math.round((1 - daylight / 0.73) * 11) / 12);
        if (z < 0.16 && daylight > 0.4) v = wet > 0.5 ? '#e1f5d2' : '#ffcf83';
        const i = ((yy + 130) * 261 + xx + 130) * 4,
          col = parseInt(v.slice(1), 16);
        d[i] = col >> 16;
        d[i + 1] = (col >> 8) & 255;
        d[i + 2] = col & 255;
        d[i + 3] = 255;
      }
    c.putImageData(image, 0, 0);
  }
  if (r < 360) glow(x, y, r * 1.55, wet > 0.55 ? '#279dad' : '#dd5421', 0.65);
  pen.drawImage(planet, x - r * 1.02, y - r * 1.02, r * 2.04, r * 2.04);
  if (r > 18 && r < 360) orbit(x, y, r * 1.014, r * 1.014, 0, 0, '#9af5e8a0');
}

// Framing only. Each zoom is anchored to a solved process or an actual
// historical event. None of these coordinates feed back into the solver.
function framing(s) {
  const a = s.clouds[s.host],
    w = s.world;
  if (!first(s, 'clear')) return 1.45 * sat(Math.log10(1 + s.year * 1e5) / 10.6);
  if (!first(s, 'ignite')) return 1.45 + 1.56 * sat(Math.log(s.year / 380000) / 8.4);
  if (!a) return 3.08 + 0.24 * sat(s.bursts / 22);
  if (!w) return 3.38 + 1.35 * sat(a.rocks / 0.12);
  if (!first(s, 'ocean')) return 4.75 + 0.69 * sat((1380 - w.temp) / 1020);
  if (!first(s, 'life')) return 5.49 + 0.62 * sat(w.gradient / 2.1);
  if (!first(s, 'air')) return 6.2 + 0.7 * sat((0.17 - w.sink + w.oxygen) / 0.33);
  if (!first(s, 'forest')) return 7 + 0.95 * sat(w.adapt / 0.6);
  if (!first(s, 'sense')) return 8.05 + 0.41 * sat(w.biomass / 230);
  if (!first(s, 'village')) return 8.55 + 0.52 * sat(w.insight / 6);
  if (!w.device) return 9.17 + 0.86 * sat(w.archive.length / 8);
  if (!s.nodes.length) return 10.14 + 0.55 * sat(w.device.n / 18);
  if (!first(s, 'launch')) return 10.75 + 0.65 * sat((s.year - s.nodes[0].born) / 225);
  return 11.5 + 1.3 * sat((s.year - first(s, 'launch').year) / 970) + 0.65 * sat(s.nodes.length / 26);
}
let filtered = false;
const hits = [],
  mark = (id, x, y, r, title, text, parent, cell) =>
    hits.push({ id, x, y, r, title, text, parent, cell });
const grid = (i, z = 0) => {
  const [x, y] = position(i);
  return [(x - y - 16) * 3, (x + y - 79) * 1.5 - z];
};
const wetColors = pal(['#0d2849', '#145777', '#138391', '#35b4aa', '#86e6c2', '#ffec99']);
const soilColors = pal(['#dca967', '#a17551', '#846751', '#725851', '#ac9482', '#ffdec2']);
const leaves = pal(['#86a450', '#78a84c', '#488542', '#377040', '#244948']);
const figures = Array.from({ length: 96 * 64 }, (_, i) => i).sort(
  (a, b) => (a % 96) + Math.floor(a / 96) - ((b % 96) + Math.floor(b / 96)),
);
const band = (p, f) => Math.round(sat(f) * 150);
function surface(s, time, p) {
  let w = s.world;
  if (!w) return;
  if (filtered)
    w = {
      ...w,
      mat: [],
      animals: [],
      towns: [],
      device: null,
      forest: {},
      sediment: Object.fromEntries(filterRecord(s).fossils.map((f) => [f.i, 1])),
    };
  const m = terrain(s.seed),
    appear = smooth(5.4, 5.97, p) * (1 - smooth(10.62, 11.14, p));
  if (!appear) return;
  const dive = smooth(5.68, 6.2, p) * (1 - smooth(6.8, 8.05, p));
  const mag = geo(0.003, 1, appear) * geo(1, 4, dive);
  const shift = 10 * dive,
    night = smooth(9.25, 10.37, p);
  const project = (i, h = 0) => {
    const [x, y] = grid(i, h);
    return [x * mag, (y - shift) * mag];
  };
  const ground = (i) => Math.max(0, Math.round(m.elevation[i] * 9));
  const anchor = (id, i, r, title, text, parent, h = ground(i)) => {
    const [x, y] = project(i, h);
    mark(id, x, y, r * mag, title, text, parent, i);
  };
  pen.save();
  pen.scale(mag, mag);
  pen.translate(0, -shift);
  const tideHeight = (i) => (s.flags.closed && m.basin[i] ? -0.22 : w.tide);
  const colorWet = w.oxygen > 0.1 ? '#bafee469' : '#ffd98966';
  const dark = clamp(0.58 * night + w.ash * 0.59);
  for (const i of figures) {
    const [x, y] = grid(i);
    if (Math.abs(x * mag) > 610 || Math.abs((y - shift) * mag) > 385) continue;
    const z = m.elevation[i],
      water = tideHeight(i),
      h = ground(i),
      q = R(i, s.seed, 86);
    const shore = z < water;
    const wall = i % 96 === 95 || Math.floor(i / 96) === 63;
    if (wall) {
      box(x - 3, y, 6, 9, '#29354a');
      box(x - 3, y + 2, 6, 4, '#45515b');
      box(x - 3, y + 4, 6, 1, '#937263');
      dot(x, y + 7, '#74716c');
    }
    if (h > 1) box(x - 3, y - h, 6, h, '#73533e');
    let col;
    if (shore) col = wetColors[band(0, 0.7 + z * 0.165 + q * 0.105 + 0.024 * sin(i + time * 1.3))];
    else if (w.forest[i]) col = leaves[band(0, w.forest[i] * 0.68 + q * 0.31)];
    else col = soilColors[band(0, z * 0.29 + 0.14 * q)];
    if (s.flags.closed && m.basin[i] && Math.floor(i / 96) >= 40) col = '#c39b6c';
    if (w.ice > q * 0.99 + 0.01) col = '#d0e7df';
    const y0 = y - h;
    diamond(x, y0, col, 1);
    box(x - 3, y0, 6, 1, col);
    box(x - 2, y0 - 1, 4, 1, col);
    if (shore && q > 0.81) box(x - 1, y0, 2, 1, colorWet);
    if (!shore && q > 0.79 && !w.forest[i]) dot(x, y0 - 1, '#ffce8078');
    if (w.sediment[i]) box(x - 2, y0 - 1, 4, 1, '#ffbd67');
    if (w.forest[i] > 0.43 && q > 0.74 && w.ice < 0.6) {
      if (z > 1.15) fir(x, y0, Math.floor(q * 2), w.ice, R(i, 809));
      else shrub(x, y0, 1, R(i, 34), w.ash);
    }
  }
  if (w.carbon > 0.01) {
    for (let i = 0; i < 96; i++) {
      const [x, y] = grid(i + 63 * 96);
      if (R(s.seed, i, 66) < 0.84) box(x - 3, y + 4, 6, 1 + Math.round(w.carbon * 4), '#10141f');
    }
  }
  for (const a of w.mat) {
    const [x, y] = grid(a.i, ground(a.i));
    const c = ['#ffba64', '#7cfadb', '#ece78b'][a.trait];
    box(x - 1, y - 1, 3, 2, '#173645');
    box(x - 1, y - 1, a.shut ? 1 : 3, 1, c);
    if (a.producer && !a.shut) dot(x + 1, y - 2, milk);
    if (dive > 0.5 && a.id % 3 === 0) {
      orbit(x, y - 1, 2.1, 1.45, sin(a.i + time * 0.23) * 0.4, 0, c);
      if (!a.shut) dot(x - 2, y - 1 + sin(time * 2 + a.i), milk);
    }
    anchor(
      'm' + a.id,
      a.i,
      1.6,
      'Family ' + a.root + ' · G' + a.g,
      ['Reactive', 'Rhythmic', 'Learning'][a.trait] +
        ' · ' +
        (a.shut ? 'closed' : 'feeding') +
        ' · ' +
        a.energy.toFixed(2) +
        ' energy' +
        (a.producer ? ' · oxygen producer' : ''),
      first(s, 'life')?.id,
    );
  }
  for (const f of w.fossils) {
    const [x, y] = grid(f.i, ground(f.i));
    box(x - 2, y + 1, 4, 1, gold);
    anchor(
      'f' + f.root,
      f.i,
      2,
      'Mineral band · family ' + f.root,
      'A trace of generation ' +
        f.g +
        ' remains here. ' +
        (w.trace?.root === f.root ? 'A gauge was calibrated from this band.' : ''),
      first(s, 'fossil')?.id,
    );
  }
  for (const a of w.animals) {
    const [x, y] = grid(a.i, ground(a.i)),
      [bx, by] = grid(a.prev, ground(a.prev)),
      u = smooth(0, 0.73, progress);
    const xx = lerp(bx, x, u),
      yy = lerp(by, y, u);
    pika(
      xx,
      yy,
      a.learn ? 0.85 : 0.25,
      xx < bx,
      Math.round(2 * sin(PI * u)),
      a.age < 6,
      sin(time * 4 + a.id) > 0.98,
    );
    const [ax, ay] = project(a.i, ground(a.i) + 5);
    mark(
      'a' + a.id,
      ax,
      ay,
      6 * mag,
      'Grazer ' + a.id + ' · G' + a.g,
      (a.learn ? 'Remembers patch ' + a.route : 'Follows local forage') +
        (a.teacher ? ' · taught by ' + a.teacher : '') +
        ' · stores ' +
        a.food.toFixed(1),
      first(s, 'sense').id,
      a.i,
    );
  }
  for (const t of w.towns) {
    const [x, y] = grid(t.i, ground(t.i));
    for (const b of w.towns)
      if (
        !s.flags.isolated &&
        b.i < t.i &&
        separationForArt(t.i, b.i) < 28 &&
        (!s.flags.closed || t.i % 96 < 48 === b.i % 96 < 48)
      ) {
        const [xx, yy] = grid(b.i, ground(b.i));
        line(x, y, xx, yy, '#ecce8eaa');
        const k = (time * 0.17 + t.i * 0.09) % 1;
        box(lerp(x, xx, k), lerp(y, yy, k), 2, 2, milk);
      }
  }
  for (const t of w.towns) {
    const [x, y] = grid(t.i, ground(t.i));
    house(x, y, Math.round(t.families * 1.23), t.i, time);
    if (t.tools > 3) house(x + 10, y + 4, 2, t.i + 2, time);
    if (t.tools > 6) house(x - 9, y + 5, 6, t.i + 7, time);
    anchor(
      't' + t.i,
      t.i,
      10,
      'Settlement ' + t.i,
      t.families +
        ' families · founder ' +
        t.founder +
        ' · ' +
        t.contact +
        ' trade links' +
        (t.practice ? ' · flood gauge' : ''),
      first(s, 'village').id,
      ground(t.i) + 6,
    );
  }
  pen.globalAlpha = dark;
  pen.fillStyle = '#061028';
  pen.beginPath();
  pen.moveTo(-48, -121);
  pen.lineTo(238, 23);
  pen.lineTo(48, 129);
  pen.lineTo(-238, -14);
  pen.closePath();
  pen.fill();
  pen.globalAlpha = 1;
  if (w.power > 0)
    for (const t of w.towns) {
      const [x, y] = grid(t.i, ground(t.i) + 3);
      glow(x, y, 12 + t.families, gold, 0.56);
      for (let k = 0; k < t.families; k++)
        box(x + (R(t.i, k) * 14 - 7), y - R(t.i, k, 46) * 10, 1, 2, milk);
    }
  if (w.device) {
    const d = w.device,
      [x, y] = grid(d.source, ground(d.source) + 13);
    const center = [0, -61];
    if (d.online) {
      for (const t of w.towns.filter((t) => t.practice)) {
        const [a, b] = grid(t.i, ground(t.i) + 8);
        line(a, b, ...center, '#81ebcfac');
        const k = (time * 0.43 + t.i * 0.045) % 1;
        box(lerp(a, 0, k), lerp(b, -61, k), 2, 2, '#b5ffda');
      }
      line(x, y, ...center, '#ffcf83');
      for (let j = 0; j < 4; j++) {
        const a = (j * PI) / 2 + time * 0.27,
          r = 17 + 36 * Math.abs(d.weights[j]);
        const cx = cos(a) * r,
          cy = -61 + sin(a) * r * 0.6;
        orbit(cx, cy, 10, 6, a, 0, '#88f1cb');
        line(0, -61, cx, cy, '#ffda7e90');
        sunstar(cx, cy, 2, sea);
      }
      glow(0, -61, 31, gold, 0.68);
      sunstar(0, -61, 4);
    }
    mark(
      'device',
      0,
      (-61 - shift) * mag,
      22,
      'Forecast archive',
      d.n +
        ' predictions · mean error ' +
        (d.error / d.n).toFixed(3) +
        ' vs ' +
        (d.naive / d.n).toFixed(3) +
        ' repeating the last tide · ' +
        d.repairs +
        ' autonomous repairs · gauge from family ' +
        d.calibration +
        ' · projected health ' +
        Math.round(d.deferred * 100) +
        '% waiting / ' +
        Math.round(d.serviced * 100) +
        '% after service',
      first(s, 'machine').id,
    );
  }
  if (w.ash > 0.12)
    for (let k = 0; k < w.ash * 760; k++)
      dot(R(k, 600) * 420 - 210, ((time * 17 + R(k, 68) * 280) % 280) - 140, '#ffb16b99');
  pen.restore();
  if (!filtered)
    mark(
      'coast',
      0,
      0,
      110 * mag,
      'The inlet',
      w.mat.length +
        ' occupied cells · ' +
        Object.keys(w.sediment).length +
        ' sediment patches · ' +
        (s.flags.closed ? 'separated' : 'open to the tide'),
      w.parent,
    );
}
function separationForArt(a, b) {
  const [x, y] = position(a),
    [u, v] = position(b);
  return Math.hypot(x - u, y - v);
}
function weave(s, p, time, r, lens) {
  if (!s.nodes.length || p < 10.9) return;
  const a = s.clouds[s.host],
    mag = geo(40, 4.15, smooth(11.2, 12.88, p));
  const dr = smooth(11.47, 12.85, p);
  const place = (i) => [
    (s.clouds[i].x - a.x * (1 - dr)) * mag,
    (s.clouds[i].y - a.y * (1 - dr)) * mag * 0.86,
  ];
  const [x0, y0] = place(s.host);
  if (r > 3 && !lens) {
    for (let k = 0; k < 3; k++) {
      orbit(0, 0, r * (1.25 + 0.15 * k), r * 0.39, -0.44 + k * 0.38, 0, '#ffdc8d88');
      const q = time * 0.22 + k * 2.5;
      const x = r * (1.25 + 0.15 * k) * cos(q),
        y = r * 0.39 * sin(q);
      sunstar(
        x * cos(-0.44 + k * 0.38) - y * sin(-0.44 + k * 0.38),
        y * cos(-0.44 + k * 0.38) + x * sin(-0.44 + k * 0.38),
        2,
        gold,
      );
    }
    if (r > 70) return;
  }
  const signals = filterRecord(s).signals;
  // Every filament in the mantle is a policy that restored a circulation loop.
  // Its endpoints stay at their physical sites as the view draws back.
  if (!lens) {
    for (const n of s.nodes) {
      if (!n.renewed || !n.alive) continue;
      const [x, y] = place(n.aidSource),
        [u, v] = place(n.site);
      const d = Math.hypot(u - x, v - y),
        dx = (u - x) / d,
        dy = (v - y) / d;
      const pulse = (time * 0.19 + n.site * 0.37) % 1;
      for (let i = 0; i < d; i++) {
        const phase = i / d,
          rise = sin(PI * phase),
          bend = rise * (4 + sin(time * 0.45 + n.site) * 2);
        for (const side of [-1, 1]) {
          const a = x + i * dx - side * dy * bend,
            b = y + i * dy + side * dx * bend;
          dot(a, b, side > 0 ? '#ffe69cbc' : '#ffad686e');
          if (Math.abs(phase - pulse) < 0.035) glow(a, b, 3, gold, 0.43);
        }
      }
      const echo = 8 + ((time * 0.15 + n.site * 0.13) % 1) * 19;
      orbit(u, v, echo, echo, 0, 0, '#fed18c62', 0, TAU, 3);
      glow(u, v, 34, '#f39057', 0.29);
    }
  }
  for (const cloud of s.clouds) {
    if (!cloud.sun) continue;
    const [x, y] = place(cloud.i);
    if (Math.abs(x) > 490 || Math.abs(y) > 360) continue;
    box(x - 1, y - 1, 2, 2, '#b4ced6');
    const n = alive(s, cloud.i),
      sig = signals.find((b) => b.site === cloud.i);
    const seen = lens ? sig : n;
    if (seen && !(cloud.i === s.host && r > 7)) {
      const col =
        cloud.i === s.host || (!lens && n?.renewed) ? gold : !lens && n?.water < 0.3 ? '#ff9671' : sea;
      const radius = 3 + seen.cover * 6;
      glow(x, y, radius * 2.6, col, 0.37);
      for (let k = 0; k < 6; k++) {
        const q = (k * PI) / 3 + time * 0.06 + cloud.i;
        orbit(
          x + cos(q) * radius * 0.62,
          y + sin(q) * radius * 0.62,
          radius * 0.73,
          radius * 0.37,
          q,
          0,
          col + 'd5',
        );
      }
      sunstar(x, y, 2, col);
    }
    const detail = lens
      ? sig
        ? 'Emission received · family ' +
          sig.root +
          ' · signal age ' +
          Math.round(s.year - sig.sent) +
          ' years'
        : 'No recent signal has arrived.'
      : n
        ? 'Family ' +
          n.root +
          ' · ' +
          n.energy.toFixed(1) +
          ' work · ' +
          n.ore +
          ' cargo · ' +
          n.received +
          ' returns · gauge family ' +
          n.controller.calibration +
          ' · ' +
          n.service +
          ' remote repairs' +
          (n.renewed ? ' · relayed by S' + n.aidSource : '')
        : cloud.rocks >= 0.12
          ? 'Rocky world · no active garden'
          : 'No rocky landing site';
    mark(
      'n' + cloud.i,
      x,
      y,
      10,
      'S' + cloud.i + (cloud.i === s.host ? ' · Origin' : ''),
      detail,
      lens ? null : n?.renewAnchor || n?.restoration || n?.anchor,
    );
  }
  if (!lens) {
    for (const q of s.deliveries) {
      line(...place(q.from), ...place(q.to), '#68dbc66e');
    }
    for (const f of [...s.flights, ...s.messages]) {
      const [x, y] = place(f.from),
        [u, v] = place(f.to);
      const departure = f.depart ?? f.year;
      const t = sat((s.year - departure) / (f.due - departure)),
        col = f.kind ? '#9df9e3' : gold;
      const xx = lerp(x, u, t),
        yy = lerp(y, v, t);
      line(x, y, u, v, col + '76');
      glow(xx, yy, 6, col, 0.8);
      box(xx, yy, 3, 2, milk);
      mark(
        'v' + f.from + '-' + f.to,
        xx,
        yy,
        5,
        f.kind ? 'Signal' : 'Carrier · family ' + f.root,
        'S' + f.from + ' → S' + f.to + ' · ' + Math.ceil(f.due - s.year) + ' years remaining',
        f.anchor,
      );
    }
    for (const n of s.nodes.filter((n) => n.helpedBy != null)) {
      const [x, y] = place(n.site),
        [u, v] = place(n.helpedBy),
        q = (time * 0.12 + n.site * 0.1) % 1;
      line(x, y, u, v, '#ffd883a4');
      dot(lerp(x, u, q), lerp(y, v, q), milk);
    }
  }
  if (r < 7) orbit(x0, y0, 12, 12, 0, 0, gold);
}
let progress = 1;
function resize() {
  art.width = Math.max(300, Math.round(innerWidth / 2));
  art.height = Math.round((innerHeight * art.width) / innerWidth);
  halfW = art.width / 2;
  halfH = art.height / 2;
  unit = Math.min(halfW / 275, halfH / 224);
}
resize();
window.addEventListener('resize', resize);
function paint(s, p, t, view, phase) {
  hits.length = 0;
  progress = phase;
  filtered = view.lens;
  zoom = view.zoom;
  pan = view.pan;
  pen = canvas;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.imageSmoothingEnabled = false;
  box(0, 0, art.width, art.height, '#030b1c');
  pen.translate(halfW, halfH);
  pen.scale(unit, unit);
  sky(t, p);
  pen.translate(...pan);
  pen.scale(zoom, zoom);
  const starPos = p < 4.45 ? spiral(t, p) : [0, 0];
  if (p < 3.85 && p > 1.4 && !view.lens) {
    for (const a of s.clouds) {
      if (!a.star && !a.ash && !a.sun) continue;
      const x = a.x * 4.7,
        y = a.y * 3.6;
      if (a.ash && s.year - a.ash < 32 * Myr) {
        const age = (s.year - a.ash) / (32 * Myr);
        orbit(x, y, age * 35 + 4, age * 35 + 4, 0, 0, '#ffa86777', 0, TAU, 2);
        glow(x, y, 16, gold, 0.7 * (1 - age));
      }
      if (a.star || a.sun) sunstar(x, y, 2, a.star ? '#cbf4ff' : gold);
      mark(
        'c' + a.i,
        x,
        y,
        8,
        'Cloud ' + a.i,
        a.metal.toFixed(3) + ' solar masses of enriched material',
        a.source?.event || first(s, 'ignite')?.id,
      );
    }
  }
  if (p < 3.5 && !view.lens)
    mark(
      'sky',
      0,
      0,
      245,
      'Background radiation',
      s.cosmos.Tcmb.toPrecision(3) + ' K · ' + s.bursts + ' stellar deaths',
      1,
    );
  const earthPos = p >= 3.23 && p < 5.28 ? solar(t, p, starPos) : [0, 0];
  const r =
    geo(0.01, 3.4, smooth(3.89, 4.37, p)) *
    geo(1, 34, smooth(4.42, 5.34, p)) *
    geo(1, 7.7, smooth(5.41, 5.97, p) * (1 - smooth(10.6, 11.14, p))) *
    geo(1, 0.001, smooth(11.32, 12.07, p));
  if (p > 3.8 && p < 12.14) {
    drawEarth(earthPos[0], earthPos[1], r, p, t, s);
    if (r < 250 && p < 11.5 && !view.lens)
      mark(
        'globe',
        ...earthPos,
        Math.max(r, 14),
        s.nodes.length ? 'The home world' : 'The forming world',
        s.world
          ? Math.round(s.world.temp) + ' K · ' + Math.round(s.world.water * 100) + ' water units'
          : 'Minerals gathering from cloud ' + s.host,
        first(s, 'disk')?.id,
      );
    if (r > 270) {
      pen.globalAlpha = smooth(270, 675, r);
      const grad = pen.createRadialGradient(-62, -44, 55, 0, 0, 490);
      grad.addColorStop(0, '#58b8aa');
      grad.addColorStop(0.56, '#236981');
      grad.addColorStop(1, '#081d39');
      pen.fillStyle = grad;
      pen.fillRect(-1700, -1500, 3400, 3000);
      for (let j = 0; j < 950; j++)
        box(
          R(j, 372) * 1120 - 560 + sin(j + t * 0.37) * 4,
          R(j, 128) * 700 - 350,
          1 + (j % 5),
          1,
          '#adfff13a',
        );
      pen.globalAlpha = 1;
    }
    surface(s, t, p);
  }
  weave(s, p, t, r, view.lens);
  const target = hits.find((h) => h.id === view.focus);
  if (target) {
    const rr = Math.min(21, target.r + 4);
    orbit(target.x, target.y, rr, rr, 0, t * 0.06, '#fff5c1', 0, TAU, 2);
  }
  pen.setTransform(1, 0, 0, 1, 0, 0);
  return target;
}
function pick(x, y) {
  const u = (((x / innerWidth) * art.width - halfW) / unit - pan[0]) / zoom;
  const v = (((y / innerHeight) * art.height - halfH) / unit - pan[1]) / zoom;
  return hits
    .map((h) => ({ ...h, d: Math.hypot(h.x - u, h.y - v) }))
    .filter((h) => h.d < Math.max(6 / zoom, h.r))
    .sort((a, b) => a.d + Math.min(a.r, 120) * 0.5 - b.d - Math.min(b.r, 120) * 0.5)[0];
}
module.exports = { paint, framing, pick };
