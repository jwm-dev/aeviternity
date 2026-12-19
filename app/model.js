// Each tick is half a model month. All random draws are keyed rather than consumed in sequence.
const N = 34,
  L = N * N,
  clamp = (v, l = 0, h = 1) => Math.min(h, Math.max(l, v)),
  TAU = Math.PI * 2;
function rand(a, b = 0, c = 0, d = 0) {
  let h =
    Math.imul(a + 1023, 0x9e3779b1) ^
    Math.imul(b + 421, 0x85ebca6b) ^
    Math.imul(c + 51, 0xc2b2ae35) ^
    Math.imul(d + 7, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const adj = Array.from({ length: L }, (_, i) =>
  [i - N, i + N, i % N ? i - 1 : -1, i % N < N - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < L),
);
const flat = () => new Float32Array(L);
function terrain(seed) {
  const z = flat(),
    wood = flat(),
    order = [],
    bank = flat(),
    west = new Uint8Array(L);
  const r = (k) => rand(seed, k);
  const dx = (r(5) - 0.5) * 0.12,
    dy = (r(6) - 0.5) * 0.15;
  const noise = (u, v, f) => {
    let a = u * f,
      b = v * f,
      x = Math.floor(a),
      y = Math.floor(b);
    let p = a - x,
      q = b - y,
      s = (x, y) => rand(seed, x, y, f) - 0.5;
    return (
      (s(x, y) * (1 - p) + s(x + 1, y) * p) * (1 - q) +
      (s(x, y + 1) * (1 - p) + s(x + 1, y + 1) * p) * q
    );
  };
  for (let i = 0; i < L; i++) {
    const x = i % N,
      y = (i / N) | 0,
      u = (x - y) / N,
      v = (x + y + 1) / N - 1;
    const hill = (a, b, w, h, t) => t * (1 - Math.hypot((u - a) / w, (v - b) / h));
    let shape = Math.max(
      hill(-0.285 + dx, -0.073, 0.42, 0.62, 6.7),
      hill(0.32 + dx, -0.025 + dy, 0.395, 0.49, 5.6),
      hill(-0.11, 0.41, 0.23, 0.28, 2.6),
      hill(0.34, 0.35, 0.16, 0.19, 1.75),
      hill(-0.57, 0.17, 0.15, 0.16, 1.4),
    );
    west[i] = Number(u - 0.025 + 0.082 * Math.sin(v * 6) < 0);
    let cut = 1.0 + Math.abs(u - 0.025 + 0.082 * Math.sin(v * 6)) * 17 - Math.abs(v - 0.06) * 6;
    let rough = noise(u, v, 5) * 1.95 + noise(u, v, 10) * 1.45 + noise(u, v, 24) * 0.72;
    let m = Math.min(shape, cut) + rough;
    m += Math.max(
      0,
      hill(-0.325 + dx, -0.248, 0.214, 0.27, 12.9),
      hill(-0.14 + dx, -0.36, 0.19, 0.24, 11.2),
      hill(0.325 + dx, -0.21 + dy, 0.195, 0.23, 8.2),
    );
    m = Math.min(m, (Math.min(x, y, N - 1 - x, N - 1 - y) - 1.3) * 1.65);
    z[i] = Math.round((m + Math.max(0, m - 6) * noise(u, v, 18) * 0.42) * 5) / 5;
    wood[i] = noise(u, v, 6) + noise(u, v, 12) * 0.43 + rand(seed, i, 66) * 0.5;
    bank[i] = rand(i, seed, 89);
    order.push(i);
  }
  order.sort((i, j) => z[j] - z[i]);
  return { z, wood, order, bank, seed, west };
}
const normal = { rain: 100, temp: 0, sea: 0 };
const ground = (map, w, i) => map.z[i] > Math.fround(w.env.sea);
const open = (map, w, i) => ground(map, w, i) && map.z[i] < 7.2;
function fresh(m) {
  const w = {
    t: 0,
    moist: flat(),
    grass: flat(),
    flow: flat(),
    temp: flat(),
    herd: [],
    env: { ...normal },
    born: 0,
    dead: 0,
  };
  const sites = [];
  for (let i = 0; i < L; i++) {
    if (!open(m, w, i)) continue;
    w.moist[i] = 0.42 + m.bank[i] * 0.42;
    w.grass[i] = 0.45 + 0.55 * rand(m.seed, i, 80);
    if (m.z[i] > 1 && m.wood[i] < 0.32) sites.push(i);
  }
  sites.sort((a, b) => rand(m.seed, a) - rand(m.seed, b));
  for (let k = 0; k < 18; k++) {
    let i = sites[k];
    w.herd.push({
      i,
      prev: i,
      age: Math.floor(rand(m.seed, k, 21) * 32),
      e: 2.3 + rand(m.seed, k, 11) * 3,
      coat: 0.15 + rand(m.seed, k, 1) * 0.7,
      id: k + 1,
      root: k + 1,
      g: 0,
    });
  }
  climate(m, w);
  return w;
}
function climate(m, w) {
  const f = w.t / 24,
    sun = Math.sin(TAU * f);
  w.rain =
    ((0.129 + 0.046 * Math.cos(TAU * f) + 0.104 * (rand(m.seed, w.t, 12) - 0.5)) * w.env.rain) / 100;
  w.low = 11 + sun * 8 + w.env.temp + (rand(m.seed, w.t, 20) - 0.5) * 3;
  for (let i = 0; i < L; i++) w.temp[i] = w.low - 1.75 * m.z[i];
}
function advance(m, w) {
  w.t++;
  climate(m, w);
  const { moist, grass, flow, temp, env } = w;
  flow.fill(0);
  for (const i of m.order) {
    if (!ground(m, w, i)) {
      moist[i] = 0;
      grass[i] = 0;
      continue;
    }
    let water = moist[i] + w.rain * (0.82 + 0.36 * rand(m.seed, w.t, i, 42)) + flow[i];
    const loss = Math.max(0, 0.044 + temp[i] * 0.0045 + 0.049 * grass[i]);
    water = Math.max(0, water - loss);
    const cap = clamp(0.87 - 0.055 * m.z[i] + 0.18 * m.bank[i], 0.22, 1);
    const out = Math.max(0, water - cap) + 0.036 * Math.min(water, cap);
    let min = i;
    for (const j of adj[i]) if (m.z[j] < m.z[min]) min = j;
    if (min !== i) {
      flow[min] += out;
      water -= out;
    }
    moist[i] = Math.min(water, cap);
    if (!open(m, w, i)) continue;
    const growth =
      0.145 * clamp((temp[i] + 2) / 12) * clamp((34 - temp[i]) / 12) * clamp((moist[i] - 0.045) / 0.42);
    const coverage = (0.14 + grass[i]) * (1 - grass[i]);
    grass[i] = clamp(
      grass[i] +
        growth * coverage -
        grass[i] * (0.012 + 0.11 * (moist[i] < 0.1) + 0.019 * (temp[i] < 0)),
    );
  }
  const herd = [],
    used = new Uint8Array(L);
  const cost = (a, i) => 0.228 + 0.029 * a.coat + 0.00158 * (temp[i] - (17 - 23 * a.coat)) ** 2;
  const pool = w.herd.slice().sort((a, b) => rand(m.seed, w.t, a.id) - rand(m.seed, w.t, b.id));
  for (const a of pool) {
    let best = -Infinity,
      dest = -1;
    for (const i of [a.i, ...adj[a.i]]) {
      if (!open(m, w, i) || used[i] || (w.barrier && m.west[i] !== m.west[a.i])) continue;
      const score =
        grass[i] * 1.18 + 0.23 * rand(m.seed, a.id, w.t, i) - cost(a, i) * 0.75 - 0.032 * (i !== a.i);
      if (score > best) {
        best = score;
        dest = i;
      }
    }
    if (dest === -1) {
      w.dead++;
      continue;
    }
    const eaten = Math.min(grass[dest], 0.32);
    grass[dest] -= eaten;
    const b = {
      ...a,
      prev: a.i,
      i: dest,
      e: Math.min(7, a.e + eaten * 1.55 - cost(a, dest) - 0.022 * (a.i !== dest)),
      age: a.age + 1,
    };
    if (b.e <= 0 || b.age > 72 + rand(m.seed, a.id, 79) * 48) {
      w.dead++;
      continue;
    }
    used[dest] = 1;
    herd.push(b);
    if (b.e > 5.3 && b.age >= 18 && rand(m.seed, w.t, a.id, 89) < 0.32) {
      const site = adj[dest].find(
        (j) =>
          open(m, w, j) && !used[j] && grass[j] > 0.15 && (!w.barrier || m.west[j] === m.west[dest]),
      );
      if (site !== undefined) {
        used[site] = 1;
        b.e -= 3.05;
        w.born++;
        const change = (rand(m.seed, a.id, w.t, 43) + rand(m.seed, a.id, w.t, 44) - 1) * 0.145;
        herd.push({
          i: site,
          prev: dest,
          e: 2.48,
          age: 0,
          id: Math.floor(rand(m.seed, w.t, a.id, 73) * 2147483647),
          root: a.root,
          g: a.g + 1,
          coat: clamp(a.coat + change),
        });
      }
    }
  }
  w.herd = herd;
}
function census(m, w) {
  const n = w.herd.length;
  let green = 0,
    land = 0,
    coat = 0;
  for (let i = 0; i < L; i++)
    if (open(m, w, i)) {
      land++;
      green += w.grass[i];
    }
  for (const a of w.herd) coat += a.coat;
  return {
    n,
    green: land ? green / land : 0,
    coat: n ? coat / n : null,
    roots: new Set(w.herd.map((a) => a.root)).size,
  };
}

// One increasing physical clock. u = log(a). No epochs are inputs to the integrator.
const PI = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  pow = Math.pow,
  R = rand,
  sat = clamp;
const expansion = [],
  omegaM = 0.315,
  omegaR = 0.000092,
  omegaL = 1 - omegaM - omegaR;
const H = (67.4 * 31557600) / 3.08567758e19;
function hubble(a) {
  return H * Math.sqrt(omegaR / a ** 4 + omegaM / a ** 3 + omegaL);
}
{
  let age = 0,
    formed = 0,
    du = 0.002;
  for (let k = 0; k <= 16001; k++) {
    const u = (k - 16000) * du,
      a = Math.exp(u),
      dt = du / hubble(Math.exp(u - du / 2));
    age += dt;
    const z = 1 / a - 1;
    // Empirical Madau & Dickinson curve only where applicable, taper outside fit.
    let rate = ((0.015 * (1 + z) ** 2.7) / (1 + ((1 + z) / 2.9) ** 5.6)) * sat((25 - z) / 17);
    formed += dt * rate;
    expansion.push({ age, a, z, T: 2.7255 / a, rate, formed });
  }
}
const NOW = expansion.at(-2).age;
function cosmos(yr) {
  let a = 0,
    b = expansion.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (expansion[m].age > yr) b = m;
    else a = m;
  }
  const f = sat((yr - expansion[a].age) / (expansion[b].age - expansion[a].age)),
    v = {};
  for (const k in expansion[a]) v[k] = expansion[a][k] * (1 - f) + expansion[b][k] * f;
  return v;
}
// A spatial resource-competition model conditional on replication already existing.
// Each occupied site consumes local nutrient and can reproduce into empty sites.
function poolRun(seed, n) {
  const frames = [],
    W = 76,
    H = 54,
    S = W * H;
  let cells = new Uint8Array(S),
    nutrients = new Float32Array(S).fill(1),
    oxygen = 0;
  for (let j = 0; j < 6; j++)
    cells[(14 + ((R(seed, j) * 25) | 0)) * W + 20 + ((R(seed, j, 4) * 37) | 0)] = (j % 3) + 1;
  for (let k = 0; k <= n; k++) {
    let pop = 0,
      sources = 0,
      total = 0,
      counts = [0, 0, 0, 0],
      future = cells.slice(),
      stock = nutrients.slice();
    for (let i = 0; i < S; i++) {
      const type = cells[i],
        nb = [
          (i + W) % S,
          (i + S - W) % S,
          i % W === 0 ? i + W - 1 : i - 1,
          i % W === W - 1 ? i - W + 1 : i + 1,
        ];
      let avg = 0;
      for (const j of nb) avg += nutrients[j] * 0.25;
      const light = 0.35 + 0.65 * (1 - i / S);
      const use = type ? Math.min(nutrients[i], 0.05 + 0.02 * type) : 0;
      stock[i] = sat(nutrients[i] + (avg - nutrients[i]) * 0.24 + 0.035 * (1 - nutrients[i]) - use);
      counts[type]++;
      total += nutrients[i];
      if (type) {
        pop++;
        if (type === 3) sources += light * use;
        if (R(seed, k, i, 29) < 0.024 + 0.44 * (use < 0.045)) future[i] = 0;
      } else {
        const parent = cells[nb[Math.floor(4 * R(seed, k, i, 33))]];
        if (parent && R(seed, k, i, 31) < nutrients[i] * (parent === 3 ? light : 0.57))
          future[i] = parent;
      }
    }
    frames.push({ cells, pop, oxygen, nutrients, counts });
    oxygen = Math.max(0, oxygen * 0.98 + (sources - 2) / S);
    cells = future;
    nutrients = stock;
  }
  return frames;
}
const pool = poolRun(814, 168);
// Local population and water observations. The logistic learner makes an out-of-sample
// prediction before the label is revealed, then updates its weights by log-loss gradient.
const land = terrain(814),
  surveys = [],
  weights = [0, 0, 0, 0, 0, 0];
const dotp = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const predict = (a, b) => 1 / (1 + Math.exp(-dotp(a, b)));
{
  let w = fresh(land),
    previous = 0,
    correct = 0,
    loss = 0,
    naive = 0;
  for (let i = 0; i < 480; i++) {
    const q = census(land, w),
      f = [1, cos((i * TAU) / 24), sin((i * TAU) / 24), q.green, w.low / 20, previous];
    const prob = predict(weights, f),
      prior = w.rain > 0.13;
    const before = {
      ...w,
      grass: w.grass.slice(),
      moist: w.moist.slice(),
      temp: w.temp.slice(),
      q,
      prob,
      weights: weights.slice(),
      correct,
      naive,
      loss,
    };
    previous = w.rain;
    advance(land, w);
    const y = +(w.rain > 0.13);
    correct += Number(prob > 0.5 === Boolean(y));
    naive += Number(prior === Boolean(y));
    loss += (prob - y) ** 2;
    for (let k = 0; k < f.length; k++) weights[k] += 0.18 * (y - prob) * f[k];
    surveys.push(before);
  }
}
// Illustrative settlement dynamics using forage as a productivity proxy, not human demographics.
const villages = [];
{
  let sites = Array.from({ length: 28 }, (_, i) => ({
    i,
    x: R(1, i),
    y: R(3, i),
    stores: 0,
    households: 2,
    soil: 0.6 + 0.4 * R(891, i),
    links: 0,
  }));
  for (let t = 0; t < 480; t++) {
    const q = surveys[t].q;
    let trade = 0;
    sites = sites.map((s) => {
      const gain = (0.46 + 1.55 * q.green) * s.soil * 9 * (0.75 + R(22, t, s.i) * 0.45);
      const stocks = Math.min(50, Math.max(0, s.stores * 0.9 + gain - s.households));
      return {
        ...s,
        stores: stocks,
        links: 0,
        households: Math.max(
          1,
          s.households +
            (stocks > 12 && R(99, t, s.i) < 0.27 ? 1 : 0) -
            (stocks < 1 && s.households > 1 ? 1 : 0),
        ),
      };
    });
    for (const a of sites)
      for (const b of sites)
        if (a.stores > 8 && b.stores < 2 && Math.hypot(a.x - b.x, a.y - b.y) < 0.27) {
          a.stores -= 2;
          b.stores += 1.8;
          a.links++;
          b.links++;
          trade += 1.8;
        }
    villages.push({
      sites,
      trade,
      pop: sites.reduce((s, a) => s + a.households, 0),
      stored: sites.reduce((s, a) => s + a.stores, 0),
    });
  }
}
// Conditional thought experiment. A single self-maintaining habitat can send physical
// payloads with a copy of its local predictor. One step is ten hypothetical years.
// Distance in ly, energy in PJ, mass in kg. No remote synchronization.
const SPEED = 0.005,
  DT = 10,
  MASS = 1000000,
  C = 299792458;
const Eflight = (MASS * (SPEED * C) ** 2) / 1e15 / 0.4;
function createGarden(seed, checkpoint) {
  const nodes = Array.from({ length: 104 }, (_, i) => {
    const angle = R(seed, i, 8) * TAU,
      r = i ? Math.sqrt(4.25 ** 2 + R(seed, i, 12) * 38 ** 2) : 0;
    return {
      i,
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      power: 0.46 + R(seed, i, 421) * 0.88,
      site: i === 0 || R(seed, i, 3) > 0.17,
    };
  });
  for (const a of nodes)
    a.links = nodes
      .map((b) => ({ i: b.i, d: Math.hypot(a.x - b.x, a.y - b.y) }))
      .filter((l) => l.d > 0 && l.d <= 10 && nodes[l.i].site)
      .sort((a, b) => a.d - b.d);
  let active = new Map(),
    flights = [],
    arrivals = [],
    launches = 0,
    lost = 0,
    failures = 0,
    kept = 0,
    extinct = 0;
  function install(i, heritage, origin, step) {
    active.set(i, {
      i,
      biomass: 0.72,
      water: 0.69,
      reserve: 0,
      age: 0,
      w: heritage.slice(),
      origin,
      previous: 0.1,
      sent: new Set(),
    });
    arrivals.push({ i, origin, step });
  }

  let k = 0;
  if (checkpoint) {
    ({ k, flights, arrivals, launches, lost, failures, kept, extinct } = checkpoint);
    active = new Map(checkpoint.habitats.map((h) => [h.i, { ...h, sent: new Set(h.sent) }]));
  } else install(0, weights, -1, 0);
  function save() {
    return {
      k,
      flights,
      arrivals,
      launches,
      lost,
      failures,
      kept,
      extinct,
      habitats: Array.from(active.values(), (h) => ({ ...h, sent: [...h.sent] })),
    };
  }
  function launch(h, dest, request) {
    flights.push({
      from: h.i,
      to: dest.i,
      depart: k,
      due: k + Math.ceil(dest.d / SPEED / DT),
      d: dest.d,
      w: h.w.slice(),
      request,
    });
    h.sent.add(dest.i);
    launches++;
    h.reserve -= Eflight;
  }
  function step(orders = []) {
    k++;
    for (const order of orders) {
      if (order.result || order.due > k) continue;
      const source = active.get(order.from);
      const dest = nodes[order.from].links.find((l) => l.i === order.to);
      if (!source) order.result = 'Source lost';
      else if (!dest) order.result = 'Out of range';
      else if (source.reserve < Eflight) order.result = 'Low reserve';
      else if (flights.some((f) => f.to === order.to)) order.result = 'Already in flight';
      else {
        launch(source, dest, order.id);
        order.result = 'Launched';
        order.eta = flights.at(-1).due;
      }
    }
    if (k) {
      const arrived = flights.filter((f) => f.due === k);
      flights = flights.filter((f) => f.due !== k);
      for (const f of arrived) {
        const request = orders.find((o) => o.id === f.request);
        if (R(seed, f.to, 6, k) < 0.17) {
          if (request) request.result = 'Landing failed';
          failures++;
          continue;
        }
        if (request) request.result = active.has(f.to) ? 'Resupplied' : 'Founded';
        // A requested delivery that finds a living garden replenishes its
        // dimensionless water stock. This fraction is a scenario assumption.
        if (f.request && active.has(f.to)) {
          const h = active.get(f.to);
          h.water = sat(h.water + 0.4);
        }
        if (!active.has(f.to)) install(f.to, f.w, f.from, k);
      }
      for (const [i, h] of active) {
        const star = nodes[i];
        h.age += DT;
        // Twelve synthetic seasonal observations per long step, not a faster clock on Earth.
        let cost = 0;
        for (let month = 0; month < 12; month++) {
          const m = k * 12 + month,
            theta = (TAU * m) / 12 + R(seed, i) * TAU;
          const f = [1, cos(theta), sin(theta), h.biomass, (11 + 8 * sin(theta)) / 20, h.previous];
          const p = predict(h.w, f);
          const water = 0.13 + 0.05 * cos(theta + TAU / 12) + 0.13 * (R(seed, m, i, 233) - 0.5);
          const pump = (1 - p) * 0.125;
          h.water = sat(h.water + water + pump - 0.132 - 0.086 * h.biomass);
          h.biomass = sat(
            h.biomass +
              0.18 * h.biomass * (1 - h.biomass) * sat(h.water / 0.4) -
              (0.019 + 0.14 * (h.water < 0.09)) * h.biomass,
          );
          cost += pump;
          h.previous = water;
          for (let j = 0; j < h.w.length; j++) h.w[j] += 0.09 * (+(water > 0.13) - p) * f[j];
        }
        h.reserve += DT * (star.power * 56 * h.biomass - 14 - cost * 8);
        if (h.reserve < -160 || h.biomass < 0.06 || R(seed, k, i, 876) < 0.0005) {
          active.delete(i);
          lost++;
          if (i === 0) extinct = k;
          continue;
        }
        if (h.reserve > Eflight) {
          const dest = star.links.find((l) => l.i !== h.origin && !h.sent.has(l.i));
          if (dest) launch(h, dest, null);
        }
      }
    }
    for (const h of active.values()) kept += h.biomass * DT;
  }
  function frame() {
    let total = 0,
      desc = 0,
      maxDist = 0;
    const states = [];
    for (let [i, h] of active) {
      total += h.biomass;
      desc += Number(i !== 0);
      maxDist = Math.max(maxDist, Math.hypot(nodes[i].x, nodes[i].y));
      states.push({
        i,
        m: +h.biomass.toFixed(4),
        age: h.age,
        reserve: Math.floor(h.reserve),
        water: +h.water.toFixed(3),
      });
    }
    return {
      k,
      states,
      flights: flights.map(({ from, to, depart, due, request }) => ({
        from,
        to,
        depart,
        due,
        request,
      })),
      total,
      desc,
      maxDist,
      lost,
      failures,
      launches,
      kept,
      extinct,
      arrived: arrivals.length,
    };
  }
  return { nodes, step, save, frame };
}

if (typeof module !== 'undefined')
  module.exports = { createGarden, cosmos, NOW, Eflight, DT, weights, surveys, pool };
