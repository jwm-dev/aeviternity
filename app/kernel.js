const SCHEMA = 'aevum/4';
const TAU = Math.PI * 2;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, u) => a + (b - a) * u;

// Deterministic 32-bit keyed hash -> [0, 1).
function rand(a, b = 0, c = 0, d = 0) {
  let h =
    Math.imul((a | 0) + 1023, 0x9e3779b1) ^
    Math.imul((b | 0) + 421, 0x85ebca6b) ^
    Math.imul((c | 0) + 51, 0xc2b2ae35) ^
    Math.imul((d | 0) + 7, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Flat Lambda-CDM cosmological integrator: u = ln(a).
const OMEGA_M = 0.315;
const OMEGA_R = 0.000092;
const OMEGA_L = 1 - OMEGA_M - OMEGA_R;
const H0_BASE = (67.4 * 31557600) / 3.08567758e19; // yr^-1
const EXP_TABLE = (() => {
  const rows = [];
  let age = 0;
  const du = 0.004;
  for (let k = 0; k <= 8000; k++) {
    const u = (k - 8000) * du;
    const a = Math.exp(u);
    const aMid = Math.exp(u - du / 2);
    const H = H0_BASE * Math.sqrt(OMEGA_R / aMid ** 4 + OMEGA_M / aMid ** 3 + OMEGA_L);
    if (k > 0) age += du / H;
    const z = 1 / a - 1;
    const sfr = ((0.015 * (1 + z) ** 2.7) / (1 + ((1 + z) / 2.9) ** 5.6)) * clamp((25 - z) / 17);
    rows.push({ age, a, z, Tcmb: 2.7255 / a, sfr, H });
  }
  return rows;
})();
const COSMIC_NOW = EXP_TABLE.at(-1).age;

function sampleCosmos(tYears, expansionScale = 1) {
  const eff = Math.max(0, tYears * expansionScale);
  if (eff >= COSMIC_NOW) {
    const last = EXP_TABLE.at(-1);
    const extra = eff - COSMIC_NOW;
    const a = last.a * Math.exp(last.H * extra);
    const z = Math.max(-0.99, 1 / a - 1);
    return {
      a,
      z,
      Tcmb: 2.7255 / a,
      H: last.H,
      sfr: last.sfr * Math.exp(-extra / 8e9),
    };
  }
  let lo = 0;
  let hi = EXP_TABLE.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (EXP_TABLE[mid].age > eff) hi = mid;
    else lo = mid;
  }
  const f = clamp((eff - EXP_TABLE[lo].age) / Math.max(1e-9, EXP_TABLE[hi].age - EXP_TABLE[lo].age));
  const A = EXP_TABLE[lo];
  const B = EXP_TABLE[hi];
  return {
    a: lerp(A.a, B.a, f),
    z: lerp(A.z, B.z, f),
    Tcmb: lerp(A.Tcmb, B.Tcmb, f),
    H: lerp(A.H, B.H, f),
    sfr: lerp(A.sfr, B.sfr, f),
  };
}

// Mass in solar masses before accretion. After that we track a small accessible
// mineral stock in cargo units, separate from the bulk rock. Dates are cosmic years.
const W = 96,
  H = 64,
  Myr = 1e6;
function event(s, kind, title, detail, subject, parent = null) {
  const basis = ['birth', 'clear'].includes(kind)
    ? 'Expansion approximation'
    : ['change'].includes(kind)
      ? 'Intervention'
      : ['life', 'forest', 'sense', 'village'].includes(kind)
        ? 'Conditional starting assumption'
        : [
              'autonomy',
              'orbit',
              'launch',
              'land',
              'mutual',
              'care',
              'lost',
              'return',
              'dark',
              'restore',
              'weave',
              'renew',
            ].includes(kind)
          ? 'Speculative model'
          : 'Simulated observation';
  const e = {
    id: s.events.length + 1,
    kind,
    title,
    detail,
    subject,
    parent,
    basis,
    year: s.year,
    tick: s.tick,
  };
  s.events.push(e);
  return e.id;
}
const first = (s, kind) => s.events.find((e) => e.kind === kind);
function once(s, kind, ...args) {
  return first(s, kind)?.id || event(s, kind, ...args);
}
function createState(seed = 814, options = {}) {
  const clouds = Array.from({ length: 32 }, (_, i) => {
    const r = i === 0 ? 0 : 4 + 31 * Math.sqrt(rand(seed, i, 12)),
      angle = TAU * rand(seed, i, 24);
    return {
      i,
      x: r ? r * Math.cos(angle) : 0,
      y: r ? r * Math.sin(angle) : 0,
      gas: 60,
      ash: 0,
      locked: 0,
      density: 0.48 + 0.52 * rand(seed, i, 33),
      collapse: 0,
      star: null,
      metal: 0,
      rocks: 0,
      source: null,
    };
  });
  const s = {
    schema: SCHEMA,
    seed,
    options: { zYield: 1, origin: true, ...options },
    year: 0,
    tick: 0,
    dt: 0,
    cosmos: sampleCosmos(0),
    clouds,
    events: [],
    world: null,
    host: null,
    bursts: 0,
    nodes: [],
    flights: [],
    messages: [],
    traces: [],
    deliveries: [],
    receipts: {},
    losses: 0,
    returns: 0,
    ledger: { mined: 0, refined: 0, work: 0, spent: 0, waste: 0, lost: 0 },
    flags: {},
    ended: false,
  };
  event(
    s,
    'birth',
    'First light is still trapped',
    'An expanding hot medium. This is the earliest modeled state.',
    'sky',
  );
  return s;
}
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function stellar(s) {
  const c = s.cosmos,
    dt = s.dt / Myr;
  if (c.Tcmb < 3000)
    once(
      s,
      'clear',
      'The fog clears',
      'Radiation escapes. Slight differences in density grow.',
      'sky',
      1,
    );
  if (c.sfr <= 0) return;
  for (const a of s.clouds) {
    if (a.star && a.star.end <= s.year + 0.00001) {
      const mass = a.star.mass;
      a.star = null;
      a.locked += mass * 0.18;
      s.bursts++;
      const metal = mass * 0.065 * clamp(s.options.zYield);
      a.gas += mass * 0.82 - metal;
      const parent = once(
        s,
        'enrich',
        'A star returns its matter',
        'Stellar ejecta disperse into neighboring clouds.',
        'c' + a.i,
        first(s, 'ignite').id,
      );
      const peers = s.clouds.filter((b) => distance(a, b) < 11);
      for (const b of peers) {
        b.metal += metal / peers.length;
        if (metal > 0 && !b.source) b.source = { cloud: a.i, year: s.year, event: parent };
      }
      a.ash = s.year;
    }
    if (!a.star && !a.sun && a.gas > 13) {
      a.collapse += dt * a.density * (0.00036 + 0.029 * c.sfr);
      if (a.collapse >= 1) {
        a.collapse = 0;
        if (a.metal >= 0.27 && a.gas >= 1.1) {
          const m = 0.86 + rand(s.seed, a.i, 35) * 0.23;
          a.gas -= m;
          a.sun = { mass: m, born: s.year, end: s.year + 10e9 / m ** 2.5 };
          a.water = 0.22 + 0.65 * rand(s.seed, a.i, 68);
          a.orbit = 0.91 + 0.18 * rand(s.seed, a.i, 67);
          if (s.host === null) {
            s.host = a.i;
            event(
              s,
              'disk',
              'Dust takes orbit',
              'A new star inherits metals from cloud ' +
                a.source.cloud +
                '. Its disk is still gathering rock.',
              'c' + a.i,
              a.source.event,
            );
          }
        } else {
          a.star = { mass: 12, end: s.year + (7 + rand(s.seed, a.i, s.bursts, 8) * 19) * Myr };
          a.gas -= 12;
          once(
            s,
            'ignite',
            'Gravity lights the first stars',
            'Dense clouds lose gas to short-lived stars.',
            'c' + a.i,
            first(s, 'clear')?.id,
          );
        }
      }
    }
    if (a.sun && s.year > a.sun.born && a.rocks < 0.15) {
      const amount = Math.min(a.metal, 0.15 - a.rocks, dt * 0.0045 * (0.6 + a.density));
      a.metal -= amount;
      a.rocks += amount;
      if (a.i === s.host && a.rocks >= 0.12 && !s.world) {
        const parent = event(
          s,
          'planet',
          'A molten shore',
          'Rock and volatiles concentrate around star ' +
            a.i +
            '. The surface must cool before water can collect.',
          'coast',
          first(s, 'disk').id,
        );
        s.world = {
          born: s.year,
          parent,
          temp: 1380,
          water: a.water,
          ice: 0,
          air: 1.2,
          oxygen: 0,
          sink: 0.17,
          ash: 0,
          stock: Math.floor(a.rocks * 1600),
          gradient: 0,
          mat: [],
          round: 0,
          sediment: {},
          family: 0,
          fossils: [],
          forest: {},
          carbon: 0,
          animals: [],
          towns: [],
          archive: [],
          next: 1,
          tide: 0,
          memory: 0,
          insight: 0,
          adapt: 0,
          trace: null,
          waterLoss: 0,
        };
      }
    }
  }
}
function mass(s) {
  return s.clouds.reduce(
    (sum, a) => sum + a.gas + a.metal + a.locked + a.rocks + (a.sun?.mass || 0) + (a.star?.mass || 0),
    0,
  );
}
// An immutable relief map. Only its seed enters checkpoints. Tide, vegetation,
// sediment, inhabitants and works are live state, keyed by actual grid index.
const maps = new Map();
function terrain(seed) {
  if (maps.has(seed)) return maps.get(seed);
  const elevation = [],
    tidal = [],
    land = [],
    shore = [],
    basin = [],
    neighbors = [];
  const phase = rand(seed, 600) * TAU;
  for (let i = 0; i < W * H; i++) {
    const x = i % W,
      y = (i / W) | 0,
      u = (x - 48) / 41,
      v = (y - 32) / 27;
    const inlet = Math.abs(x - 48 - Math.sin(y * 0.14) * 4);
    const valley = 2.25 * Math.exp(-((inlet / 7) ** 2)) * clamp((y - 12) / 12);
    const hills =
      0.4 * Math.sin(x * 0.21 + y * 0.08 + phase) +
      0.32 * Math.cos(y * 0.32 - x * 0.08) +
      0.21 * Math.sin(x * 0.38 + y * 0.29);
    const z = 2.05 - 2.68 * (u * u + v * v) + hills + 0.14 * rand(seed, i, 18) - valley;
    elevation.push(z);
    const inner = inlet < 12 && y > 18 && y < 43;
    basin.push(inner);
    if (z > -0.47 && z < 0.55) tidal.push(i);
    if (z > 0.48 && z < 1.8) land.push(i);
    if (z > 0.38 && z < 0.76) shore.push(i);
    neighbors.push(
      [i - W, i + W, x ? i - 1 : -1, x < W - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < W * H),
    );
  }
  const m = { elevation, tidal, land, shore, basin, neighbors };
  if (maps.size >= 8) maps.delete(maps.keys().next().value);
  maps.set(seed, m);
  return m;
}
function position(i) {
  return [i % W, Math.floor(i / W)];
}
function separation(a, b) {
  const [x, y] = position(a),
    [u, v] = position(b);
  return Math.hypot(x - u, y - v);
}
function nearest(ids, i) {
  return ids.reduce((a, b) => (separation(i, a) <= separation(i, b) ? a : b));
}
function climate(s) {
  const w = s.world,
    a = s.clouds[s.host];
  const lum = a.sun.mass ** 3.45 * (0.82 + 0.43 * clamp((s.year - a.sun.born) / 9e9));
  const albedo = 0.27 + 0.35 * w.ice;
  const solar = 278 * ((lum * (1 - albedo)) / a.orbit ** 2) ** 0.25;
  const equilibrium = solar + 18 + 21 * Math.log(1 + w.air * 2.1) - w.ash * 32;
  w.temp = equilibrium + 1080 * Math.exp(-(s.year - w.born) / 49e6);
  const rate = Math.min(1, s.dt / 35e6);
  w.ice = clamp(w.ice + rate * (w.temp < 262 ? 0.17 : w.temp > 272 ? -0.21 : 0));
  w.air = clamp(w.air + rate * (0.012 + 0.027 * w.ice - 0.017 * w.oxygen), 0.03, 4);
  w.ash *= 0.64;
  if (w.temp > 385 && s.year - w.born > 350e6) {
    const lost = Math.min(w.water, rate * 0.04);
    w.water -= lost;
    w.waterLoss += lost;
  }
  if (w.temp < 370 && w.water > 0.1) {
    once(
      s,
      'ocean',
      'Water settles into basins',
      'The lowest cells now exchange water with the sea. Follow the narrow inlet.',
      'coast',
      w.parent,
    );
  }
  if (w.ice > 0.7)
    once(
      s,
      'ice',
      'Ice closes over the inlet',
      'The exposed coast loses light. Volcanic gases continue to accumulate.',
      'coast',
      w.parent,
    );
  return w.temp > 250 && w.temp < 370 && w.ice < 0.88 && w.water > 0.1;
}
function introduce(s, m) {
  const w = s.world;
  if (!s.options.origin || first(s, 'life')) return;
  w.gradient += (s.dt / 1e8) * w.water * (1 - w.ice) * (0.5 + rand(s.seed, s.tick, 45));
  if (w.gradient < 1.4 + rand(s.seed, 5) * 2) return;
  const pool = m.tidal.filter((i) => m.basin[i]);
  if (!pool.length) return;
  // Explicit hypothesis. Starting replicators are supplied, never inferred from temperature.
  for (let k = 0; k < 12; k++) {
    const i = pool[Math.floor((pool.length * (k + 0.5)) / 12)];
    if (!w.mat.some((a) => a.i === i))
      w.mat.push({
        i,
        id: w.next++,
        root: k + 1,
        g: 0,
        trait: k % 3,
        energy: 2.6,
        estimate: 0,
        last: 0,
        producer: k % 4 === 0,
      });
  }
  w.family = w.mat.length;
  w.lineage = w.mat.map((a) => ({ root: a.root, patch: a.i, born: s.year }));
  event(
    s,
    'life',
    'A copy survives',
    'Origin hypothesis · a founding population enters a mineral-rich inlet. Color distinguishes its tidal behavior.',
    'lineage',
    first(s, 'ocean').id,
  );
}
function tide(s, m) {
  const w = s.world,
    n = ++w.round;
  const phase = n * 0.74;
  const signal = Math.sin(phase) * 0.38;
  w.tide = signal;
  const next = [],
    used = new Set(w.mat.map((a) => a.i));
  let produced = 0;
  for (const a of w.mat) {
    const isolated = Boolean(s.flags.closed && m.basin[a.i]);
    const level = isolated ? -0.22 + 0.07 * Math.sin(n * 0.13) : signal;
    const env = level - m.elevation[a.i],
      wet = env > -0.15;
    const cue = s.flags.scramble ? rand(s.seed, a.i, n, 15) - 0.5 : Math.sin(phase + 0.74) * 0.38;
    // Reactive, rhythmic or locally learned response. Metabolic cost for memory.
    const shut =
      a.trait === 0 ? !wet : a.trait === 1 ? cue < m.elevation[a.i] - 0.15 : a.estimate < -0.12;
    const gain = wet ? (shut ? 0.16 : 0.61) : shut ? -0.04 : -0.56;
    a.energy = Math.min(
      4,
      a.energy + gain - 0.13 - 0.021 * a.trait - (isolated ? 0.095 : 0) - w.ash * 0.4,
    );
    a.estimate = 0.48 * a.estimate + 0.52 * (env + (env - a.last) * 0.55);
    a.last = env;
    a.shut = shut;
    if (a.energy <= 0 || rand(s.seed, a.id, n, 7) < 0.016) {
      used.delete(a.i);
      w.sediment[a.i] = (w.sediment[a.i] || 0) + 1;
      if (!w.fossils.some((r) => r.root === a.root) && rand(s.seed, a.id, 132) > 0.26) {
        w.fossils.push({ root: a.root, i: a.i, year: s.year, g: a.g });
        once(
          s,
          'fossil',
          'A band remains',
          'A colony died. Its mineral trace can survive the population that made it.',
          'fossil',
          first(s, 'life').id,
        );
      }
      continue;
    }
    if (a.producer && wet && !shut) produced += 0.0014 * (1 - w.ice);
    next.push(a);
    if (a.energy > 2.25 && w.mat.length < 480) {
      const dest = m.neighbors[a.i].filter(
        (j) =>
          !used.has(j) &&
          Math.abs(m.elevation[j]) < 0.55 &&
          (!s.flags.closed || m.basin[j] === m.basin[a.i]),
      );
      if (dest.length) {
        const i = dest[Math.floor(rand(s.seed, a.id, n) * dest.length)];
        used.add(i);
        a.energy *= 0.55;
        next.push({
          ...a,
          i,
          id: w.next++,
          parent: a.id,
          g: a.g + 1,
          trait: rand(a.id, s.seed, n, 9) < 0.06 ? (a.trait + 1) % 3 : a.trait,
          energy: a.energy * 0.78,
        });
      }
    }
  }
  w.mat = next;
  w.source = produced;
  const sink = Math.min(produced, w.sink);
  w.sink -= sink;
  w.oxygen = clamp(w.oxygen + produced - sink - 0.0013 * w.oxygen);
  if (!next.length && first(s, 'life'))
    once(
      s,
      'die',
      'The last mat dries',
      'Silence reaches the inlet. Its sediment remains.',
      'coast',
      first(s, 'life').id,
    );
  if (w.oxygen > 0.16)
    once(
      s,
      'air',
      'The rocks stop absorbing all the oxygen',
      'Living producers have filled the mineral sink. The atmosphere begins to change.',
      'air',
      first(s, 'life').id,
    );
}

function ecology(s, m) {
  const w = s.world;
  // Each update samples one local foraging season inside the enclosing interval.
  // Habitat changes propagate through biomass, food, mortality, learning and contact.
  const viable = w.oxygen > 0.16 && w.temp > 255 && w.temp < 344 && w.water > 0.14 && !s.flags.sterile;
  const capacity = clamp((w.oxygen - 0.16) * 2) * (1 - w.ash) * (1 - w.ice);
  if (viable && w.mat.length > 8) {
    w.adapt += Math.min(1, s.dt / 30e6) * capacity * 0.09;
    if (w.adapt > 0.6) {
      for (let k = 0; k < 65; k++) {
        const i = m.land[Math.floor(rand(s.seed, k, s.tick, 18) * m.land.length)];
        if (!w.forest[i]) w.forest[i] = 0.15;
      }
      once(
        s,
        'forest',
        'A canopy climbs the shore',
        'The early atmosphere now supports a hypothetical terrestrial food web.',
        'forest',
        first(s, 'air').id,
      );
    }
  }
  let total = 0;
  for (const cell in w.forest) {
    const b = w.forest[cell];
    const g = viable ? 0.28 * capacity * (1 - b) - 0.014 - w.ash * 0.32 : -0.18;
    if (b + g < 0.015) delete w.forest[cell];
    else {
      w.forest[cell] = clamp(b + g);
      total += w.forest[cell];
    }
  }
  w.biomass = total;
  const burial = Math.min(w.air - 0.025, total * 0.000004 * Math.min(1, s.dt / 1e6));
  w.air -= burial;
  w.carbon += burial;
  if (total > 120 && w.mat.length && w.adapt > 1.02 && !first(s, 'sense')) {
    const ids = Object.keys(w.forest).map(Number);
    const root = w.mat[0]?.root || w.fossils[0]?.root;
    for (let k = 0; k < 22; k++) {
      const i = ids[Math.floor(rand(s.seed, k, 475) * ids.length)];
      w.animals.push({
        id: w.next++,
        i,
        prev: i,
        root,
        age: 0,
        food: 4,
        learn: k % 2,
        route: i,
        trust: 0,
        g: 0,
        teacher: null,
      });
    }
    event(
      s,
      'sense',
      'A grazer remembers a patch',
      'A new modeled body plan. Compare the cost of memory with the food it finds.',
      'animal',
      first(s, 'forest').id,
    );
  }
  const survivors = [];
  for (const a of w.animals) {
    let best = a.i,
      score = -1e6;
    const choices = [a.i, ...m.neighbors[a.i]];
    for (const j of choices) {
      if (m.elevation[j] < 0.24) continue;
      const smell = (w.forest[j] || 0) * 0.6 + rand(s.seed, j, a.id, s.tick) * 0.55;
      const value = smell + (a.learn && j === a.route ? a.trust * 0.4 : 0);
      if (value > score) {
        score = value;
        best = j;
      }
    }
    a.prev = a.i;
    a.i = best;
    a.age++;
    const food = Math.min(w.forest[best] || 0, 0.34);
    if (food > 0) w.forest[best] -= food;
    a.food = Math.min(9, a.food + food * 2 - 0.32 - 0.026 * a.learn - 0.61 * w.ash);
    if (a.food <= 0 || a.age > 32 + rand(s.seed, a.id, 3) * 18) continue;
    if (a.learn && food > 0.24) {
      a.route = best;
      a.trust = clamp(a.trust + 0.19);
    }
    const tutor = w.animals.find((b) => b !== a && b.trust > 0.58 && separation(a.i, b.i) < 3);
    if (
      !s.flags.isolated &&
      tutor &&
      a.trust < 0.35 &&
      a.learn &&
      (!s.flags.closed || m.basin[a.i] === m.basin[tutor.i])
    ) {
      a.teacher = tutor.id;
      a.trust = 0.45;
      a.route = tutor.route;
      w.insight += 1;
      w.lastLesson = { from: tutor.id, to: a.id, patch: tutor.route, year: s.year };
      once(
        s,
        'teach',
        'One route outlives its finder',
        'Two grazers met. A younger learner copied a feeding route.',
        'animal',
        first(s, 'sense').id,
      );
    }
    survivors.push(a);
    if (a.food > 5.5 && a.age >= 6 && w.animals.length + survivors.length < 116) {
      a.food -= 2.4;
      survivors.push({
        ...a,
        age: 0,
        id: w.next++,
        parent: a.id,
        g: a.g + 1,
        food: 2.5,
        trust: 0,
        teacher: null,
        learn: rand(s.seed, a.id, s.tick, 83) < 0.17 ? 1 - a.learn : a.learn,
      });
    }
  }
  w.animals = survivors.slice(0, 84);
  w.memory = w.animals.filter((a) => a.trust > 0.5).length;
  if (w.insight >= 5 && w.memory >= 5 && total > 130 && !first(s, 'village')) {
    // Settlement is a conditional model of surplus and copying, not a species prophecy.
    const founders = w.animals.filter((a) => a.trust > 0.55);
    for (const a of founders) {
      if (w.towns.some((t) => separation(t.i, a.i) < 5)) continue;
      w.towns.push({
        i: a.i,
        founder: a.id,
        root: a.root,
        food: 5,
        families: 2,
        tools: 0,
        ore: 0,
        practice: false,
        contact: 0,
      });
      if (w.towns.length === 7) break;
    }
    if (w.towns.length)
      event(
        s,
        'village',
        'A harvest can be saved',
        'Settlements begin around remembered routes. Surplus pays for tools and teaching.',
        'town',
        first(s, 'teach').id,
      );
  }
}
function train(device, row) {
  const { x, y } = row,
    weights = device.weights;
  const estimate = clamp(
    weights.reduce((a, v, i) => a + v * x[i], 0),
    -0.6,
    0.6,
  );
  device.error += Math.abs(y - estimate);
  device.naive += Math.abs(y - row.prev);
  device.n++;
  for (let k = 0; k < x.length; k++) weights[k] += 0.16 * (y - estimate) * x[k];
  device.forecast = estimate;
}
function culture(s, m) {
  const w = s.world;
  if (!w.towns.length) {
    if (w.device) w.device.online = false;
    return;
  }
  const year = s.year;
  const row = {
    x: [1, Math.sin(w.round * 0.74), Math.cos(w.round * 0.74), s.flags.closed ? 1 : 0],
    y: s.flags.closed ? -0.22 + 0.07 * Math.sin(w.round * 0.13) : w.tide,
    prev: w.archive.at(-1)?.y || 0,
    year,
  };
  const towns = w.towns;
  for (const t of towns) {
    const local = [t.i, ...m.neighbors[t.i]];
    let harvest = 0;
    for (const i of local) {
      const crop = Math.min(w.forest[i] || 0, 0.11);
      if (crop > 0) w.forest[i] -= crop;
      harvest += crop * 7;
    }
    const flood = Math.abs(row.y) > 0.31 && m.elevation[t.i] < 0.85;
    const trained = w.device?.online && w.device.error < w.device.naive;
    t.food = Math.max(0, t.food * 0.94 + harvest * (flood && !trained ? 0.2 : 1) - t.families * 0.39);
    if (t.food > 9 && t.families < 16) {
      t.food -= 3;
      t.families++;
    }
    if (t.food < 0.5) t.families = Math.max(0, t.families - 1);
    if (!t.families) continue;
    if (t.food > 2) {
      t.food -= 0.7;
      t.tools += 0.55;
      if (t.tools > 2 && w.stock > 0) {
        t.ore++;
        w.stock--;
        s.ledger.mined++;
      }
    }
    if (
      !s.flags.noTeachers &&
      !t.practice &&
      t.tools > 1.5 &&
      w.fossils.length &&
      separation(
        nearest(
          w.fossils.map((f) => f.i),
          t.i,
        ),
        t.i,
      ) < 24
    ) {
      t.practice = true;
      w.trace = w.fossils.find(
        (f) =>
          f.i ===
          nearest(
            w.fossils.map((f) => f.i),
            t.i,
          ),
      );
      once(
        s,
        'trace',
        'The buried shore is found',
        'A surviving mineral band from family ' + w.trace.root + ' anchors a flood gauge.',
        'fossil',
        first(s, 'fossil').id,
      );
    }
    t.contact = 0;
    for (const b of towns) {
      if (
        s.flags.isolated ||
        t === b ||
        !b.families ||
        separation(t.i, b.i) > 28 ||
        (s.flags.closed && b.i % W < 48 !== t.i % W < 48)
      )
        continue;
      if (t.food > 4 && b.food < 2) {
        t.food--;
        b.food += 0.88;
      }
      if (t.practice && b.tools > 0.8) b.practice = true;
      t.contact++;
    }
  }
  for (const t of towns) if (!t.families) s.ledger.lost += t.ore;
  w.towns = towns.filter((t) => t.families);
  w.population = w.towns.reduce((n, t) => n + t.families, 0);
  const keeper = w.towns.find((t) => (t.practice || w.archive.length > 0) && t.tools >= 3 && t.ore > 0);
  if (keeper && !s.flags.archiveLost) {
    if (!first(s, 'archive')) {
      keeper.ore--;
      s.ledger.refined++;
      event(
        s,
        'archive',
        'A record outlives its teachers',
        'Flood heights are now stored outside a living brain.',
        'archive',
        first(s, 'trace').id,
      );
    }
    w.archive.push(row);
    if (w.archive.length > 64) w.archive.shift();
  }
  const industrial = w.towns.filter((t) => t.tools > 5 && t.families >= 2);
  if (industrial.length) {
    const fuel = s.flags.solar ? 0 : Math.min(0.004 * industrial.length, w.carbon);
    w.carbon -= fuel;
    w.air += fuel;
    w.array = (w.array || 0) + Math.min(0.18, industrial.length * 0.04) * (s.flags.solar ? 1.45 : 1);
    const work = fuel * 200 + Math.min(6, w.array) * (1 - w.ash) * (1 - w.ice);
    w.power = (w.power || 0) + work;
    s.ledger.work += work;
    once(
      s,
      'industry',
      'Light crosses the valley',
      'Stored carbon and collectors supply a grid. Manufacturing competes with local repair.',
      'town',
      first(s, 'village').id,
    );
  }
  if (w.power >= 6 && w.archive.length >= 8 && keeper && keeper.ore >= 2 && !w.device) {
    keeper.ore -= 2;
    s.ledger.refined += 2;
    w.power -= 6;
    s.ledger.spent += 6;
    w.device = {
      built: year,
      source: keeper.i,
      weights: [0, 0, 0, 0],
      n: 0,
      error: 0,
      naive: 0,
      online: true,
      health: 1,
      repairs: 0,
      calibration: w.trace.root,
      owner: keeper.founder,
    };
    for (const r of w.archive) train(w.device, r);
    event(
      s,
      'machine',
      'A tide gauge learns',
      'Stored observations train a predictor. Each forecast is scored before the weights change.',
      'device',
      first(s, 'archive').id,
    );
  } else if (w.device && w.power >= 0.3 && w.device.health > 0) {
    w.device.online = true;
    w.power -= 0.3;
    s.ledger.spent += 0.3;
    if (keeper && !s.flags.archiveLost) train(w.device, row);
  } else if (w.device) w.device.online = false;
  const d = w.device;
  if (!d?.online) return;
  // Estimate wear from a measured change. Compare two plans over the
  // maintenance lead time, including the power cost of a service call.
  const before = d.health;
  d.health -= 0.038 + 0.012 * w.ash;
  d.wear = (d.wear ?? before - d.health) * 0.8 + (before - d.health) * 0.2;
  d.deferred = d.health - 7.5 * d.wear;
  d.serviced = 1 - 7.5 * d.wear;
  d.reserve = w.power - 1;
  if (d.n > 12 && d.error < d.naive && d.deferred < 0.44 && d.serviced > 0.44 && d.reserve > 0) {
    d.health = 1;
    d.repairs++;
    w.power--;
    s.ledger.spent++;
    once(
      s,
      'autonomy',
      'A machine schedules its own repair',
      'The controller projected its own wear, compared waiting with repair and paid for service. This is a self-model. Subjective experience remains unknown.',
      'device',
      first(s, 'machine').id,
    );
  }
  if (!s.nodes.length && d.repairs && w.power > 15 && w.population > 5 && w.mat.length) {
    const metal = w.towns.reduce((n, t) => n + t.ore, 0);
    if (metal < 9) return;
    for (const t of w.towns) t.ore = 0;
    const mat = w.mat.pop();
    if (w.towns.some((t) => t.practice) || w.archive.length)
      w.lastCarrier = { root: mat.root, archive: d.calibration, founder: d.owner };
    w.power -= 15;
    s.ledger.spent += 15;
    s.ledger.refined += 4;
    const home = habitat(s, s.host, null, d, mat, metal - 4);
    home.anchor = event(
      s,
      'orbit',
      'A garden enters orbit',
      'An orbital nursery carries family ' + mat.root + ' and a copy of the coastal forecast.',
      'n' + s.host,
      first(s, 'autonomy').id,
    );
    s.nodes.push(home);
  }
}
function habitat(s, site, from, controller, mat, ore) {
  return {
    site,
    from,
    born: s.year,
    ore,
    energy: 0,
    cover: 0.78,
    water: 0.68,
    alive: true,
    root: mat.root,
    controller: {
      weights: controller.weights.slice(),
      n: 0,
      error: 0,
      naive: 0,
      calibration: controller.calibration,
    },
    sent: [],
    lastService: s.year,
    resilience: 0,
    helpedBy: null,
    service: 0,
    received: 0,
    replied: false,
    cycles: 0,
  };
}
module.exports = {
  SCHEMA,
  rand,
  TAU,
  clamp,
  lerp,
  sampleCosmos,
  W,
  H,
  Myr,
  createState,
  event,
  first,
  once,
  stellar,
  mass,
  terrain,
  position,
  separation,
  climate,
  introduce,
  tide,
  ecology,
  culture,
  train,
  habitat,
  distance,
};
