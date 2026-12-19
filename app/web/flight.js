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
const beads = Array.from({ length: 19400 }, (_, k) => {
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
function drawEarth(x, y, r, p, s) {
  if (r < 0.5) return;
  const spin = 0.72 + smooth(4.28, 5.29, p) * 1.6 + smooth(11, 12.3, p) * 0.5,
    wet = smooth(4.95, 5.62, p);
  const key = Math.floor(spin * 110) + '_' + Math.floor(wet * 50);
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
        const n = neb(xn + 12 + zn * 0.31, zn * 0.64 + lat * 4 + 21) - 0.37 * sat(1 - dist * 48);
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
function orbital(s, p, r) {
  if (r > 260 || r < 3) return;
  const start = smooth(10.76, 11.38, p);
  for (let j = 0; j < 4; j++) {
    let d = r * (1.24 + j * 0.15),
      a = j * 0.32 - 0.75;
    orbit(0, 0, d, d * 0.34, a, 0, '#f8c8779c', 0, start * PI, 1);
    for (let i = 0; i < 18 * start; i++) {
      let q = (i * 0.54 + s * 0.056 + j) % PI;
      if (q > start * PI) continue;
      const u = d * cos(q),
        v = d * 0.34 * sin(q);
      let x = u * cos(a) - v * sin(a),
        y = u * sin(a) + v * cos(a);
      box(x - 3, y - 1, 7, 2, '#dea24b');
      box(x - 1, y - 2, 2, 4, milk);
    }
  }
}
function microLife(s, p, b, mag) {
  const z = smooth(5.72, 6.13, p) * (1 - smooth(7.5, 7.97, p));
  if (!z) return;
  const lens = geo(0.01, 1, z);
  pen.save();
  pen.scale(lens, lens);
  const frame = pool[Math.round(168 * sat((p - 6) * 0.5))];
  glow(0, 0, 232, '#20b68e', 0.3);
  for (let i = 0; i < frame.cells.length; i++) {
    const u = i % 76,
      v = (i / 76) | 0,
      x = (u - 38) * 6,
      y = (v - 27) * 6;
    const live = frame.cells[i];
    const xx = x + sin(i + s) * 0.9,
      yy = y + cos(i * 3 + s * 0.7) * 0.9;
    if (!live) {
      dot(xx, yy, '#89d8c967');
      continue;
    }
    const c = ['', '#bcffbf', '#f7a570', '#fff16b'][live];
    oval(xx, yy, 3, 2, c);
    oval(xx, yy, 2, 1, '#184856');
    dot(xx, yy, c);
    if (i % 15 === 0 || frame.pop < 32) {
      const r = frame.pop < 32 ? 8 : 4;
      oval(xx, yy, r + 1, r, '#17484c');
      orbit(xx, yy, r + 1, r, 0, 0, c);
      oval(xx - 1, yy, 2, 2, c);
      dot(xx, yy, milk);
      for (let k = 0; k < 8; k++) dot(xx + r + 1 + k, yy + sin(s * 2 + k / 2) * 2, c);
    }
  }
  pen.restore();
}
const islandWood = land.wood.slice();
function surface(s, p, b, r) {
  const q = smooth(5.35, 5.85, p) * (1 - smooth(10.55, 11.1, p));
  if (!q) return;
  const dive = smooth(5.7, 6.16, p) * (1 - smooth(7.38, 8.13, p));
  const mag = geo(0.002, 1, q) * geo(1, 15, dive);
  const cy = lerp(170, 232, dive),
    cx = 288;
  const view = sat((p - 8) / 2.75);
  const urban = smooth(9, 9.72, p);
  const city = villages[Math.floor(479 * view)];
  const life = smooth(7.51, 8.1, p);
  const tick = 479 * view;
  const w = surveys[Math.floor(tick)],
    v = { ...w };
  if (life < 1) {
    for (let j = 0; j < L; j++) land.wood[j] = islandWood[j] - (1 - life) * 1.13;
    v.grass = Float32Array.from(w.grass, (x) => x * life);
    v.herd = w.herd.filter((a) => R(a.id) < life);
  } else land.wood.set(islandWood);
  const c = pen;
  const frame = scene(islandCtx, land, v, s * 1000, sat((tick % 1) * 1.38), 'life', -1, -1);
  const lit = smooth(9.7, 10.45, p);
  const towns = [];
  if (urban > 0) {
    for (const i of lots) {
      const [x, y] = proj(i, height(land, w, i)),
        site = city.sites[towns.length];
      if (urban > R(i, 130) * 0.92)
        house(x, y, Math.floor(site.households * 0.91 * urban + lit * 9 * R(i, 24)), site.i, s);
      towns.push({ x, y, site, i });
    }
    if (lit > 0.001) {
      pen.fillStyle = 'rgba(8,19,51,' + lit * 0.56 + ')';
      pen.globalCompositeOperation = 'source-atop';
      pen.fillRect(0, 0, 576, 344);
      pen.globalCompositeOperation = 'source-over';
      for (const a of towns) {
        if (a.site.stores < 2) continue;
        const x = a.x,
          y = a.y - 5;
        glow(x, y, 12, '#ffc245', lit * 0.7);
        if (lit > R(a.i, 884)) box(x - 1, y - 2, 2, 2, milk);
      }
    }
  }
  pen = c;
  pen.save();
  pen.scale(mag, mag);
  pen.drawImage(islandLayer, -cx, -cy);
  if (p > 9.85) {
    const wires = smooth(9.85, 10.46, p);
    pen.globalAlpha = wires;
    const activity = surveys[Math.floor(479 * view)];
    for (let j = 0; j < 6; j++) {
      const t = towns[2 + j * 4];
      let x = t.x - cx,
        y = t.y - cy - 12,
        z = activity.weights[j];
      const col = z > 0 ? '#85efd8' : '#ffac6a';
      const h = 28 + Math.abs(z) * 21;
      let theta = s * 0.24 + (j * TAU) / 6;
      const ex = sin(theta) * 40,
        ey = cos(theta) * 15 - 53;
      line(x, y, x, y - h, col + '83');
      line(x, y - h, ex, ey, col + '86');
      glow(x, y - h, 14, col, 0.45);
      sunstar(x, y - h, 2, col);
      const phase = (s * 0.5 + j / 6) % 1;
      box(lerp(x, ex, phase), lerp(y - h, ey, phase), 2, 2, milk);
      line(ex, ey, 0, -53, '#ffebb585');
    }
    glow(0, -53, 26, '#ffb752', activity.prob);
    sunstar(0, -53, 3 + Math.round(activity.prob * 3));
  }
  pen.restore();
  if (p >= 8 && p < 9)
    hover = frame.heads.map((a) => ({ x: (a.x - cx) * mag, y: (a.y - cy) * mag, a: a.a }));
  if (dive > 0) {
    // Micro-organisms are attached to the same sheltered tidal cell on both passes.
    const q = smooth(0.18, 0.85, dive);
    pen.globalAlpha = q;
    for (let k = 0; k < 400; k++) {
      const x = (R(k, 22) - 0.5) * 760,
        y = (R(k, 76) - 0.5) * 460;
      box(x + 4 * sin(s + k), y + 2 * cos(s / 3 + k), 1 + (k % 4), 1, '#bcfff78c');
    }
    pen.globalAlpha = 1;
    microLife(s, p, b, mag);
  }
}
function spread(s, p, b, r) {
  const f = b.g,
    t = b.f,
    run = network;
  const mag = geo(48, 4.6, smooth(11.32, 12.42, p));
  const screen = (i) => [run.nodes[i].x * mag, run.nodes[i].y * mag * 0.9];
  const reveal = smooth(11.22, 11.67, p);
  if (reveal <= 0) return;
  pen.save();
  pen.globalAlpha = reveal;
  hover = [];
  for (const n of run.nodes) {
    const [x, y] = screen(n.i);
    if (Math.abs(x) > 550 || Math.abs(y) > 390) continue;
    if (n.i !== 0) box(x - 1, y - 1, 2, 2, n.site ? '#d7d8af' : '#816b6d');
    hover.push({ x, y, n });
  }
  for (const h of run.arrivals) {
    if (h.step > t) break;
    if (h.origin < 0) continue;
    const [x, y] = screen(h.origin),
      [u, v] = screen(h.i);
    const age = t - h.step;
    line(x, y, u, v, age < 80 ? '#ffcf6fab' : '#67c1a57e');
    if (age < 45) orbit(u, v, 3 + age * 0.4, 3 + age * 0.4, 0, 0, '#ceffe774', 0, TAU, 2);
  }
  for (const a of f.states) {
    const [x, y] = screen(a.i);
    if (Math.abs(x) > 540 || Math.abs(y) > 360) continue;
    const color = a.i === 0 ? gold : sea;
    const radius = 2 + Math.min(8, a.age / 860);
    if (a.i === 0 && r > 7) continue;
    glow(x, y, 8 + a.m * 12, color, 0.28);
    for (let j = 0; j < 5; j++) {
      const theta = (j * TAU) / 5 + s * 0.04 + a.i;
      orbit(
        x + radius * 0.6 * cos(theta),
        y + radius * 0.6 * sin(theta),
        radius * 0.65,
        radius * 0.3,
        theta,
        0,
        color + 'a0',
      );
    }
    sunstar(x, y, 1 + Math.floor(2 * a.m), color);
  }
  for (const h of f.flights) {
    const [x, y] = screen(h.from),
      [u, v] = screen(h.to);
    let d = sat((t - h.depart) / (h.due - h.depart));
    line(x, y, u, v, h.request ? '#ff967a' : '#ffbf693e');
    glow(lerp(x, u, d), lerp(y, v, d), 6, '#ffb854', 0.6);
    box(lerp(x, u, d) - 1, lerp(y, v, d) - 1, 3, 2, milk);
  }
  if (r <= 7) orbit(0, 0, 9, 9, 0, 0, gold);
  pen.restore();
}
function take(s, b) {
  pen = canvas;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.imageSmoothingEnabled = false;
  box(0, 0, art.width, art.height, '#071226');
  pen.translate(halfW, halfH);
  pen.scale(unit, unit);
  sky(s, position);
  pen.translate(pan[0], pan[1]);
  pen.scale(zoom, zoom);
  hover = [];
  let pos = position;
  const starPos = pos < 4.45 ? spiral(s, pos) : [0, 0];
  const earthPos = pos >= 3.23 && pos < 5.28 ? solar(s, pos, starPos) : [0, 0];
  const earthRadius =
    geo(0.01, 3.4, smooth(3.89, 4.37, pos)) *
    geo(1, 34, smooth(4.42, 5.34, pos)) *
    geo(1, 7.7, smooth(5.41, 5.97, pos) * (1 - smooth(10.6, 11.14, pos))) *
    geo(1, 0.001, smooth(11.32, 12.07, pos));
  if (pos > 3.8 && pos < 12.14) {
    drawEarth(earthPos[0], earthPos[1], earthRadius, pos, s);
    if (earthRadius > 270) {
      const skyBlend = smooth(270, 675, earthRadius);
      pen.globalAlpha = skyBlend;
      const grad = pen.createRadialGradient(-62, -44, 55, 0, 0, 480);
      grad.addColorStop(0, '#5bada8');
      grad.addColorStop(0.58, '#26758b');
      grad.addColorStop(1, '#113854');
      pen.fillStyle = grad;
      pen.fillRect(-820, -820, 1640, 1640);
      for (let j = 0; j < 1140; j++) {
        let x = R(j, 372) * 1120 - 560,
          y = R(j, 128) * 700 - 350;
        box(x + sin(j + s * 0.37) * 4, y, Math.round(2 + R(j, 73) * 7), 1, '#adfff136');
      }
      pen.globalAlpha = 1;
    }
    if (pos > 10.75) orbital(s, pos, earthRadius);
    if (pos > 5.34 && pos < 11.12) surface(s, pos, b, earthRadius);
  }
  if (pos >= 11.2) spread(s, pos, b, earthRadius);
  pen.setTransform(1, 0, 0, 1, 0, 0);
}
