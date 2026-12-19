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
const proj = (i, z) => [288 + ((i % N) - ((i / N) | 0)) * 8, 32 + ((i % N) + ((i / N) | 0)) * 4 - z];
const colour = (a, b, c, t) => (t < 0.5 ? mix(a, b, 2 * t) : mix(b, c, 2 * t - 1));
const height = (m, w, i) => Math.round(Math.max(0, m.z[i] - w.env.sea) * 5);
const drawOrder = Array.from({ length: L }, (_, i) => i).sort((a, b) => proj(a, 0)[1] - proj(b, 0)[1]);
function scene(ctx, m, w, tm, phase, layer, chosen, follow) {
  pen = ctx;
  pen.clearRect(0, 0, 576, 344);
  const season = (w.t % 24) / 24,
    autumn = clamp(1 - Math.abs(season - 0.59) * 8),
    winter = clamp(1 - Math.abs(season - 0.76) * 6);
  const cells = [],
    animals = new Map(),
    heads = [];
  for (const a of w.herd) animals.set(a.i, a);
  const surf = Math.fround(w.env.sea);
  for (const i of drawOrder) {
    let u = i % N,
      v = (i / N) | 0,
      k = m.bank[i],
      j = rand(i, m.seed, 2),
      z = m.z[i],
      a = z - surf,
      h = height(m, w, i),
      [x, y] = proj(i, h);
    let shade = clamp(((m.z[i + 1] ?? z) - (m.z[i + N] ?? z)) * 0.38, -0.42, 0.42);
    let outside = u === N - 1 || v === N - 1;
    if (outside) {
      for (let q = -8; q < 8; q++) {
        const side = q < 0;
        const base = y + 3 - Math.floor(Math.abs(q + 0.5) / 2);
        const c = side
          ? [
              '#50b4b1',
              '#2a939d',
              '#277e8d',
              '#246474',
              '#365963',
              '#6a5950',
              '#ad8966',
              '#816454',
              '#624d47',
            ]
          : [
              '#328c99',
              '#247789',
              '#216476',
              '#225568',
              '#264555',
              '#493e40',
              '#89664f',
              '#644d45',
              '#473c3f',
            ];
        let wiggle = Math.floor(1.4 * Math.sin((x + q) / 15) + j * 2);
        for (let d = 0; d <= 23; d++) {
          const b =
            d < 2
              ? 0
              : d < 6
                ? 1
                : d < 10
                  ? 2
                  : d < 13
                    ? 3
                    : d < 14
                      ? 4
                      : d < 16 + wiggle
                        ? 5
                        : d < 18 + wiggle
                          ? 6
                          : d < 21 + wiggle
                            ? 7
                            : 8;
          dot(x + q, base + d, c[b]);
        }
      }
    }
    let wet = w.moist[i],
      grass = w.grass[i],
      rocky = z >= 6.4,
      snow = clamp((-w.temp[i] + 1.9) * 0.26);
    if (a <= 0) {
      let c = colour('#82e3cc', '#3ab9b4', '#207e99', clamp(-a * 0.215 + 0.045 * k));
      if (a < -4) c = mix(c, '#22688c', clamp((-a - 4) * 0.19));
      diamond(x, y, c);
      let t = tm * 0.001;
      if (k > 0.42) {
        const f = 0.5 + 0.5 * Math.sin(i + 2 * t);
        box(
          x - 4 + Math.round(Math.sin(j * 21 + t) * 2),
          y,
          2 + ((k * 4) | 0),
          1,
          mix(c, '#cbfff0', 0.08 + f * (0.1 + 0.39 * (k > 0.85))),
        );
        if (k > 0.78) box(x + 2, y - 1, 2, 1, mix(c, '#dbffe7', 0.16 + f * 0.34));
      }
      if (a > -1.3) {
        for (let n = 0; n < 3; n++) dot(x + Math.round(rand(i, n) * 10) - 5, y + n - 1, '#92dfba');
        if (j > 0.92) rock(x, y, 2);
      }
      for (const nb of adj[i])
        if (m.z[nb] > surf) {
          let side = nb === i + 1 || nb === i - N ? 1 : -1,
            top = nb < i ? -1 : 1;
          for (let n = 0; n < 4; n++) {
            let x1 = x + side * (6 - n * 2),
              y1 = y + top * n;
            box(x1, y1, 2, 1, '#daffdf');
            if (Math.sin(t * 2 + j * 6) > 0.2) box(x1 - side * 2, y1, 2, 1, '#a7f2e0');
          }
        }
    } else {
      const sand = a < 0.72,
        glacier = z >= 8.25;
      for (const side of [-1, 1]) {
        let ni = side < 0 ? i + N : i + 1,
          dh = Math.max(0, h - height(m, w, ni));
        if (!dh) continue;
        for (let xx = 0; xx < 8; xx++) {
          let by = y + 3 - (xx >> 1),
            bx = x + (side === 1 ? xx : -xx - 1);
          const dark = side === 1,
            stone = rocky || dh > 6;
          let face = stone ? (dark ? '#535c68' : '#8a877d') : dark ? '#825a46' : '#b68355';
          if (sand) face = dark ? '#be935e' : '#e4bd79';
          box(bx, by, 1, dh + 1, face);
          if (dh > 2) {
            box(
              bx,
              by + 1,
              1,
              1,
              stone ? (dark ? '#727276' : '#bbb19a') : dark ? '#916342' : '#d89c60',
            );
            if ((xx + Math.floor(j * 8)) % 3 === 0)
              box(bx, by + 2, 1, Math.ceil(dh * 0.47), dark ? '#33374860' : '#57382d40');
            if (dh > 4 && z > 8.4)
              box(
                bx,
                by + 1,
                1,
                Math.min(dh - 1, 1 + Math.round(j * 3) + (xx % 3)),
                dark ? '#abbfc2' : '#d8e1d7',
              );
            if (dh > 5) box(bx, by + dh - 2, 1, 2, '#2838454f');
          }
          if (m.z[ni] <= surf) box(bx, by + dh + 1, 1, 1, '#e8ffdf');
        }
      }
      let c = colour('#cb9752', '#c3c74f', '#76af47', clamp(grass * 0.77 + 0.26 * wet));
      c = mix(c, '#d79d42', autumn * 0.28);
      if (sand) c = k > 0.43 ? '#efce82' : '#f5d992';
      if (rocky) c = colour('#8b8d79', '#aaa68e', '#c7bba0', j);
      if (snow > 0 || glacier) c = mix(c, '#f9f8e9', glacier ? 0.99 : snow * 0.94);
      c = mix(c, shade > 0 ? '#fff6b6' : '#214653', Math.abs(shade) * 0.53 + (0.025 + j * 0.045));
      if (layer === 'water') c = colour('#d08848', '#ffdf9d', '#208888', wet);
      if (layer === 'grass') c = colour('#cc945c', '#e8c655', '#287750', grass);
      if (layer === 'cold') c = colour('#8bbac9', '#ffebc0', '#db6e3c', clamp((w.temp[i] + 10) / 38));
      diamond(x, y, c);
      if (layer === 'life') {
        for (let s = 0; s < 6; s++) {
          let dy = ((rand(i, 54, s) * 5) | 0) - 2,
            dx = Math.round((rand(i, 31, s) - 0.5) * (12 - 3 * Math.abs(dy)));
          const cc = s % 2 ? '#fef6b958' : '#27412634';
          box(x + dx, y + dy, s % 3 ? 1 : 2, 1, cc);
          if (!rocky && !sand && s % 2 && grass > 0.42 && k > 0.33 && snow < 0.38) {
            box(x + dx, y + dy - 1, 1, 2, '#49793472');
            dot(x + dx + 1, y + dy - 2, '#ffed7c9e');
          }
        }
        if (rocky && k > 0.45 && snow < 0.4) rock(x + 1, y, k > 0.74 ? 3 : 2);
        else if (sand && k > 0.71) {
          rock(x - 3, y + 1, 2);
          if (k > 0.9) rock(x + 2, y, 2);
        } else if (!rocky && !sand && snow < 0.3 && k < 0.27 && grass > 0.35)
          herbs(x + 2, y, j, k < 0.17);
      }
    }
    cells.push({ x, y, i });
    if (i === chosen) {
      diamond(x, y, '#fffad5');
      diamond(x, y, '#d89d3e', 3);
      diamond(x, y, '#fff9e4', 2);
    }
    let b = animals.get(i);
    if (layer === 'life' && a > 0.9 && z < 6.75) {
      const density = m.wood[i];
      if (density > 0.41) {
        if (z > 2.95 || k > 0.68) fir(x, y, Math.round(j * 3), snow, k);
        else shrub(x, y, Math.round(j * 2), k, autumn);
      } else if (k > 0.87 && snow < 0.25) rock(x, y, 2);
    }
    if (b) heads.push({ a: b, x, y, i, j });
  }
  for (const slot of heads) {
    const { a: b, x, y, i, j } = slot;
    const [bx, by] = proj(b.prev, height(m, w, b.prev)),
      p = phase;
    const xx = Math.round(x * p + bx * (1 - p)),
      yy = Math.round(y * p + by * (1 - p));
    let jump =
      p < 1 && b.prev !== i
        ? Math.round(3 * Math.sin(Math.PI * p))
        : Math.sin(tm / 180 + b.id) > 0.88
          ? 1
          : 0;
    const baby = b.age < 10,
      focus = b.id === follow;
    pika(
      xx,
      yy,
      b.coat,
      x === bx ? j > 0.5 : bx < x,
      jump,
      baby,
      Math.sin(tm / 220 + b.id * 13) > 0.995,
    );
    if (focus) {
      for (let j = 0; j < 4; j++) box(xx - 3 + j, yy - 21 + j, 7 - 2 * j, 1, '#ee5634');
    }
    slot.x = xx;
    slot.y = yy - 6;
  }
  if (w.herd.length)
    for (let i = 0; i < 4; i++) {
      let tx = tm / 380;
      bird(
        Math.round(419 + Math.sin(tx / 11) * 38 + i * 10),
        Math.round(64 + Math.cos(tx / 8) * 10 + Math.abs(i - 1.5) * 5 + i),
        tx + i * 3,
      );
    }
  return { cells, heads };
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
const islandLayer = buf(576, 344),
  islandCtx = islandLayer.getContext('2d');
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
const lots = drawOrder
  .filter(
    (i) =>
      land.z[i] > 0.8 && land.z[i] < 3.8 && land.wood[i] < 0.33 && (i % N) + Math.floor(i / N) > 25,
  )
  .sort((a, b) => R(a, 66) - R(b, 66))
  .slice(0, 28)
  .sort((a, b) => proj(a, 0)[1] - proj(b, 0)[1]);
