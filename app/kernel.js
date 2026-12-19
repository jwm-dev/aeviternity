// Unified multi-scale simulation kernel for Aeviternity (schema: aevum-kernel/2.0).
// Pure deterministic logic using keyed hashing so forked counterfactual branches
// share identical cosmic, weather, and supernova draws.
const SCHEMA = 'aevum-kernel/2.0';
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
  for (let k = 0; k <= 4000; k++) {
    const u = (k - 4000) * du;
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

// Chemical network definition for RAF (Reflexively Autocatalytic, Food-generated) closure.
// Species 0, 1 are external food molecules; 2..7 are synthesized catalysts/polymers.
const NUM_SPECIES = 8;
const FOOD_SET = [0, 1];
const REACTIONS = [
  { id: 0, in: [0, 1], out: 2, cat: 3 },
  { id: 1, in: [0, 0], out: 3, cat: 2 },
  { id: 2, in: [1, 2], out: 4, cat: 5 },
  { id: 3, in: [0, 3], out: 5, cat: 4 },
  { id: 4, in: [2, 3], out: 6, cat: 7 },
  { id: 5, in: [4, 5], out: 7, cat: 6 },
  { id: 6, in: [1, 3], out: 2, cat: 6 },
  { id: 7, in: [0, 2], out: 3, cat: 5 },
  { id: 8, in: [2, 4], out: 5, cat: 2 },
  { id: 9, in: [3, 5], out: 4, cat: 3 },
  { id: 10, in: [1, 4], out: 7, cat: 3 },
  { id: 11, in: [0, 5], out: 6, cat: 2 },
];

// Deterministic catalysis edge mask per well, scaled by metallicity Z and freeEnergy.
function catalysisMask(seed, wellId, Z, freeEnergy) {
  const p = clamp(0.12 + Z * 2.1 + freeEnergy * 0.28, 0, 0.96);
  const active = [];
  for (const r of REACTIONS) {
    // Base self-catalysis likelihood scales monotonically with p.
    const draw = rand(seed, wellId, r.id, 307);
    if (draw < p) active.push(r.id);
  }
  return active;
}

// Polynomial-time Hordijk-Steel maximal RAF solver.
// Returns { closed, reactions, species } where every reaction is catalyzed by
// a species already generated from FOOD_SET within the subset.
function solveRAF(activeReactionIds) {
  let set = activeReactionIds.slice();
  while (set.length > 0) {
    const made = new Set(FOOD_SET);
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of set) {
        const rx = REACTIONS[id];
        if (!made.has(rx.out) && rx.in.every((s) => made.has(s))) {
          made.add(rx.out);
          changed = true;
        }
      }
    }
    const next = set.filter((id) => {
      const rx = REACTIONS[id];
      return made.has(rx.cat) && rx.in.every((s) => made.has(s));
    });
    if (next.length === set.length) {
      const species = [...made].sort((a, b) => a - b);
      return {
        closed: next.length >= 2,
        reactions: next,
        species,
      };
    }
    set = next;
  }
  return { closed: false, reactions: [], species: [...FOOD_SET] };
}

// Build an 8x8 spatial watershed basin for a well.
const BN = 8;
const BL = BN * BN;
const ADJ8 = Array.from({ length: BL }, (_, i) => {
  const x = i % BN;
  const y = (i / BN) | 0;
  return [
    y > 0 ? i - BN : -1,
    y < BN - 1 ? i + BN : -1,
    x > 0 ? i - 1 : -1,
    x < BN - 1 ? i + 1 : -1,
  ].filter((j) => j >= 0);
});

function buildBasin(seed, wellId) {
  const z = [];
  const moist = [];
  const food = [];
  const tox = [];
  const west = [];
  for (let i = 0; i < BL; i++) {
    const x = i % BN;
    const y = (i / BN) | 0;
    const u = (x - 3.5) / 3.5;
    const v = (y - 3.5) / 3.5;
    const ridge = Math.abs(u - 0.12 * Math.sin(v * 2.3));
    const peakW = 4.6 * Math.max(0, 1 - Math.hypot(u + 0.55, v + 0.35) / 1.15);
    const peakE = 3.8 * Math.max(0, 1 - Math.hypot(u - 0.55, v - 0.25) / 1.1);
    const valley = Math.min(peakW, peakE) * 0.55 + Math.max(peakW, peakE) * 0.45 + ridge * 1.4;
    const edgeDrop = Math.min(x + 0.8, y + 0.8, BN - x - 0.2, BN - y - 0.2) * 0.9;
    const elev = Math.max(0.2, Math.min(valley, edgeDrop) + (rand(seed, wellId, i, 19) - 0.4) * 0.65);
    z.push(Number(elev.toFixed(2)));
    moist.push(0.45);
    food.push(0.35);
    tox.push(0.0);
    west.push(u - 0.12 * Math.sin(v * 2.3) < 0 ? 1 : 0);
  }
  return { z, moist, food, tox, west, barrierOpen: true };
}

// Compute connected effective population inside the focal basin (respecting pass barrier).
function effectivePop(focal) {
  if (!focal.compartments.length) return { Neff: 0, westN: 0, eastN: 0 };
  let westN = 0;
  let eastN = 0;
  for (const c of focal.compartments) {
    if (focal.grid.west[c.cell]) westN += c.N;
    else eastN += c.N;
  }
  return {
    Neff: focal.grid.barrierOpen ? westN + eastN : Math.max(westN, eastN),
    westN,
    eastN,
  };
}

// Logistic prediction helper for minimal sensory/predictive control.
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -12, 12)));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

const DEFAULT_PARAMS = {
  expansionScale: 1.0,   // scales cosmic expansion clock
  snHazard: 1.0,         // multiplier on inner-galaxy supernova sterilization rate
  zYield: 1.0,           // multiplier on stellar metallicity enrichment
  foodFlux: 1.0,         // multiplier on solvent-well gradient/food inflow
  mutRate: 0.035,        // base replication error rate mu
  coopBenefit: 3.2,      // b/c ratio lever (benefit b given c=1)
  graphDegree: 2.2,      // average local interaction degree k
  noiseAmp: 0.55,        // environmental fluctuation amplitude
  noiseRho: 0.82,        // lag-1 autocorrelation (predictability of seasons)
  memUpkeep: 0.045,      // metabolic upkeep per memory bit
  socNoise: 0.28,        // cultural transmission error rate
  launchPolicy: 0.62,    // continuation probability P (Landis percolation)
  loudMode: false,       // Hanson grabby expansion mode (higher s & P, higher visibility)
};

// Generate 64 star-system wells across the Lineweaver GHZ radial annulus (2..16 kpc).
const WELL_COUNT = 64;
function createState(seed = 814, overrides = {}, branch = 'main') {
  const params = { ...DEFAULT_PARAMS, ...overrides };
  const wells = [];
  for (let i = 0; i < WELL_COUNT; i++) {
    const frac = (i + 0.5) / WELL_COUNT;
    const rKpc = 2.1 + Math.sqrt(frac) * 13.8; // denser in middle-outer annulus
    const arm = (i % 3) * (TAU / 3);
    const theta = arm + rKpc * 0.42 + (rand(seed, i, 7) - 0.5) * 0.72;
    const baseFlux = clamp(0.42 + rand(seed, i, 13) * 0.68, 0.2, 1.2);
    const snBase = Math.exp(-(rKpc - 2) / 2.6); // strong inner-galaxy sterilization (Lineweaver GHZ)
    const zWeight = clamp(1.15 * Math.exp(-rKpc / 7.6), 0.08, 1.0); // steep enough for outer metallicity floor
    wells.push({
      id: i,
      rKpc: Number(rKpc.toFixed(2)),
      theta: Number(theta.toFixed(4)),
      x: Number((Math.cos(theta) * rKpc).toFixed(2)),
      y: Number((Math.sin(theta) * rKpc).toFixed(2)),
      baseFlux: Number(baseFlux.toFixed(3)),
      snBase: Number(snBase.toFixed(3)),
      zWeight: Number(zWeight.toFixed(3)),
      freeEnergy: 0,
      Z: 0,
      reservoir: 0,
      temp: 1e8,
      hasRocky: false,
      hasSolvent: false,
      rafClosed: false,
      rafSize: 0,
      rafReactions: [],
      rafSpecies: [0, 1],
      speciesConc: [1, 1, 0, 0, 0, 0, 0, 0],
      tier: 0, // 0:bare 1:RAF 2:replicator 3:coop 4:predictive 5:cultural 6:offworld
      pop: 0,
      coopFrac: 0,
      avgL: 0,
      avgMem: 0,
      errRatio: 0,
      bcThreshold: 2.2,
      knowledge: 0,
      Neff: 0,
      owner: null, // null | wellId (origin lineage)
      policy: 'quiet',
      sterilizedAt: -1,
      launches: 0,
      foundedAt: -1,
      extinctAt: -1,
      lastCue: 0,
      lastRain: 0,
      viability: 0,
      semInfo: 0,
      energyMargin: 0,
      novelAlive: 0,
      coarseSeed: i + 1,
    });
  }

  // Sparse geometric edge graph (nearest habitable-range neighbors within ~4.5 kpc).
  const edges = [];
  const edgeKeys = new Set();
  for (let i = 0; i < WELL_COUNT; i++) {
    const near = wells
      .filter((w) => w.id !== i)
      .map((w) => ({ id: w.id, d: Math.hypot(wells[i].x - w.x, wells[i].y - w.y) }))
      .filter((n) => n.d <= 4.8)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    for (const n of near) {
      const key = i < n.id ? `${i}:${n.id}` : `${n.id}:${i}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({
        from: i,
        to: n.id,
        distLy: Number((n.d * 3.1).toFixed(2)), // scaled neighborhood metric for playability
        delayTicks: Math.max(1, Math.round(n.d * 1.4)),
        lossProb: Number(clamp(0.08 + n.d * 0.045, 0.05, 0.48).toFixed(3)),
        costEnergy: Number((0.42 + n.d * 0.09).toFixed(3)),
        open: true,
      });
    }
  }

  // Pick a balanced mid-annulus default focal well (~7.8 kpc, GHZ sweet spot) guaranteed in liquid window.
  const focalWell = wells
    .slice()
    .filter((w) => {
      const eqT = 210 + w.baseFlux * 105 - w.rKpc * 1.4;
      return eqT >= 262 && eqT <= 325;
    })
    .sort((a, b) => Math.abs(a.rKpc - 8.0) - Math.abs(b.rKpc - 8.0))[0]?.id ??
    wells.slice().sort((a, b) => Math.abs(a.rKpc - 8.0) - Math.abs(b.rKpc - 8.0))[0].id;

  const cosmos0 = sampleCosmos(180 / 31557600, params.expansionScale);
  return {
    schema: SCHEMA,
    seed,
    branch,
    parent: null,
    tick: 0,
    tYears: 180 / 31557600, // 3 minutes post-Big Bang
    dtYears: 200000,
    regime: 'expansion',
    params,
    cosmos: { ...cosmos0, supernovae: 0, Zmean: 0 },
    wells,
    edges,
    focal: {
      wellId: focalWell,
      grid: buildBasin(seed, focalWell),
      compartments: [],
      driftErr: 0,
      driftCheckedAt: 0,
      scrambledCues: false,
      prevEnv: 0,
      curEnv: 0,
      lastCue: 0,
      rafMask: [],
    },
    inFlight: [],
    events: [], // compact ring of key transition / catastrophe / dispatch events
    interventions: [],
    unlocked: {
      stars: false,
      chemistry: false,
      replication: false,
      cooperation: false,
      prediction: false,
      culture: false,
      offworld: false,
    },
    activity: {
      maxTier: 0,
      maxRafSize: 0,
      occupiedWells: 0,
      activeWells: 0,
      energyMargin: 0,
      coopFrac: 0,
      semInfo: 0,
      knowledge: 0,
      novelPersistent: 0,
      percolationRatio: 0,
      meanErrRatio: 0,
      bcRatio: params.coopBenefit,
      bcNeed: params.graphDegree,
      Neff: 0,
      Nc: 32,
      infoGain: 0,
      memUpkeep: params.memUpkeep,
      supernovaeTotal: 0,
      launches: 0,
      failures: 0,
      extinctions: 0,
    },
    // Track paired control metrics lazily for live semantic-information & archive comparisons
    nextCompId: 1,
    nextLineageId: 1,
    rngCounter: 0,
    archiveMarks: [], // { tick, tYears, kind, wellId, preserved, label }
  };
}

function logEvent(state, kind, wellId, label) {
  state.events.push({ tick: state.tick, tYears: state.tYears, kind, wellId, label });
  if (state.events.length > 64) state.events.splice(0, state.events.length - 64);
  // Taphonomic / observational record sampling at the moment an event happens.
  let pKeep = 0.35;
  if (state.cosmos.Tcmb > 3000) pKeep = 0; // opaque pre-recombination fog
  else if (kind === 'transition') pKeep = 0.55;
  else if (kind === 'extinction' || kind === 'sterilized') {
    const w = state.wells[wellId];
    pKeep = w && w.rKpc >= 6 && w.rKpc <= 11 ? 0.24 : 0.05; // Signor-Lipps & habitat bias
  } else if (kind === 'launch' || kind === 'founded') {
    pKeep = 0.65;
  } else if (kind === 'collapse' || kind === 'error_catastrophe') {
    pKeep = 0.14;
  }
  const preserved = rand(state.seed, state.tick, wellId, state.events.length + 511) < pKeep;
  state.archiveMarks.push({ tick: state.tick, tYears: state.tYears, kind, wellId, preserved, label });
  if (state.archiveMarks.length > 180) state.archiveMarks.splice(0, state.archiveMarks.length - 180);
}

// Derive adaptive cosmological step size based on current physical regime so t=0 -> 14+ Gyr
// plays smoothly in a few minutes without hiding real phase transitions.
function nextDtYears(state) {
  const t = state.tYears;
  if (t < 3.8e5) return Math.max(25000, t * 0.9);
  if (t < 1.2e8) return Math.max(3e6, t * 0.45);
  if (t < 1.5e9) return 1.1e8;
  if (t < 5.5e9) return 2.2e8;
  if (state.activity.maxTier >= 6) return 1.2e8;
  return 2.6e8;
}

// Compute local environmental signal (structured seasons + stochastic noise) for a tick.
function nextEnvironment(seed, wellId, tick, prevEnv, noiseAmp, noiseRho) {
  const season = Math.sin((tick * TAU) / 14 + rand(seed, wellId, 17) * TAU);
  const shock = (rand(seed, wellId, tick, 81) - 0.5) * 2;
  const raw = noiseRho * prevEnv + (1 - noiseRho) * season + (1 - noiseRho * 0.6) * shock * noiseAmp;
  return clamp(raw, -1.5, 1.5);
}

// Focus a well: lift coarse well state into the 8x8 spatial focal basin.
function liftWellToFocal(state, wellId) {
  const w = state.wells[wellId];
  if (!w) return;
  const grid = buildBasin(state.seed, wellId);
  const comps = [];
  const mask = catalysisMask(state.seed, wellId, w.Z, w.freeEnergy);
  if (w.tier >= 2 && w.pop > 0) {
    const count = clamp(Math.round(w.pop / 3), 4, 24);
    for (let k = 0; k < count; k++) {
      const cell = Math.floor(rand(state.seed, wellId, state.tick, k + 201) * BL);
      const isCoop = rand(state.seed, wellId, state.tick, k + 233) < w.coopFrac;
      const hasMem = w.tier >= 4 && rand(state.seed, wellId, state.tick, k + 257) < 0.78;
      comps.push({
        id: state.nextCompId++,
        lineageId: w.owner ?? (state.nextLineageId++),
        cell,
        N: clamp(Math.round(w.pop / count), 1, 4),
        L: Math.max(2, w.avgL || 4),
        mu: state.params.mutRate * (isCoop ? 0.65 : 1.0),
        coop: isCoop ? 1 : 0,
        share: w.tier >= 5 ? 0.65 : 0.25,
        memBits: hasMem ? Math.max(1, Math.round(w.avgMem || 2)) : 0,
        weights: [0.1, hasMem ? 0.8 * state.params.noiseRho : 0, hasMem ? 0.5 : 0, 0],
        energy: 0.72,
        dispersal: w.tier >= 6 ? 0.45 : 0.12,
        birthTick: state.tick,
        novelTag: state.tick + '-' + k,
      });
    }
  }
  state.focal = {
    wellId,
    grid,
    compartments: comps,
    driftErr: state.focal.driftErr || 0,
    driftCheckedAt: state.tick,
    scrambledCues: state.focal.scrambledCues || false,
    prevEnv: w.lastRain || 0,
    curEnv: w.lastRain || 0,
    lastCue: w.lastCue || 0,
    rafMask: mask,
  };
}

// Restrict focal micro-state back down into the parent well summary (Kevrekidis M operator).
function restrictFocalToWell(state) {
  const f = state.focal;
  const w = state.wells[f.wellId];
  if (!w) return;
  const totalN = f.compartments.reduce((s, c) => s + c.N, 0);
  if (totalN === 0) {
    if (w.tier >= 2) {
      w.pop = 0;
      w.coopFrac = 0;
      w.avgMem = 0;
      w.avgL = 0;
      w.tier = w.rafClosed ? 1 : 0;
      w.Neff = 0;
    }
    return;
  }
  const coopN = f.compartments.reduce((s, c) => s + (c.coop ? c.N : 0), 0);
  const memN = f.compartments.reduce((s, c) => s + c.memBits * c.N, 0);
  const lN = f.compartments.reduce((s, c) => s + c.L * c.N, 0);
  const eff = effectivePop(f);
  w.pop = totalN;
  w.coopFrac = coopN / totalN;
  w.avgMem = memN / totalN;
  w.avgL = lN / totalN;
  w.Neff = eff.Neff;
  w.novelAlive = f.compartments.filter((c) => state.tick - c.birthTick >= 4).length;
}

// One micro step inside the focal 8x8 basin (RAF chemistry + compartments + Eigen + Nowak + prediction + Henrich).
function stepFocalMicro(state, dtFrac = 1) {
  const f = state.focal;
  const w = state.wells[f.wellId];
  const p = state.params;
  if (!w) return;

  // 1. Update structured environment & cue (Kolchinsky-Wolpert scramble severs cue correlation).
  const envNext = nextEnvironment(state.seed, w.id, state.tick, f.curEnv, p.noiseAmp, p.noiseRho);
  const cue = f.scrambledCues
    ? (rand(state.seed, w.id, state.tick, 991) - 0.5) * 2
    : clamp(f.curEnv * 0.85 + (rand(state.seed, w.id, state.tick, 997) - 0.5) * 0.35, -1.5, 1.5);
  f.prevEnv = f.curEnv;
  f.curEnv = envNext;
  f.lastCue = cue;
  w.lastRain = envNext;
  w.lastCue = cue;

  // 2. Basin hydrology, food, and byproduct reservoir.
  const rain = clamp(0.18 + envNext * 0.09, 0.02, 0.42) * p.foodFlux;
  for (let i = 0; i < BL; i++) {
    const g = f.grid;
    const toxDrain = 0.055;
    if (w.hasSolvent) {
      g.moist[i] = clamp(g.moist[i] * 0.82 + rain * (0.7 + g.z[i] * 0.05), 0.02, 1);
      g.food[i] = clamp(g.food[i] * 0.86 + g.moist[i] * w.freeEnergy * 0.24 * p.foodFlux, 0, 1);
      g.tox[i] = clamp(g.tox[i] * (1 - toxDrain) + (w.tier >= 2 ? 0.008 * Math.min(1, w.pop / 90) : 0), 0, 1);
    } else {
      g.moist[i] = 0;
      g.food[i] = 0;
      g.tox[i] = clamp(g.tox[i] * 0.9, 0, 1);
    }
  }

  // Downhill runoff redistribution (top-down simple pass).
  const order = Array.from({ length: BL }, (_, i) => i).sort((a, b) => f.grid.z[b] - f.grid.z[a]);
  for (const i of order) {
    let low = i;
    for (const nb of ADJ8[i]) {
      if (f.grid.z[nb] < f.grid.z[low]) low = nb;
    }
    if (low !== i && f.grid.moist[i] > 0.45) {
      const shift = (f.grid.moist[i] - 0.45) * 0.35;
      f.grid.moist[i] -= shift;
      f.grid.moist[low] = clamp(f.grid.moist[low] + shift, 0, 1);
    }
  }

  // 3. RAF reaction closure & concentration update.
  if (w.hasRocky && w.hasSolvent && w.freeEnergy > 0.14) {
    f.rafMask = catalysisMask(state.seed, w.id, w.Z, w.freeEnergy * p.foodFlux);
    const raf = solveRAF(f.rafMask);
    const wasClosed = w.rafClosed;
    w.rafClosed = raf.closed && w.reservoir < 0.88;
    w.rafSize = raf.reactions.length;
    w.rafReactions = raf.reactions;
    w.rafSpecies = raf.species;
    for (let s = 2; s < NUM_SPECIES; s++) {
      const inRaf = raf.closed && raf.species.includes(s);
      w.speciesConc[s] = clamp(w.speciesConc[s] * 0.8 + (inRaf ? 0.22 * w.freeEnergy * p.foodFlux : 0), 0, 1);
    }
    if (w.rafClosed && !wasClosed) {
      state.unlocked.chemistry = true;
      if (w.tier < 1) w.tier = 1;
      logEvent(state, 'transition', w.id, `RAF closure (${raf.reactions.length} rx)`);
    } else if (!w.rafClosed && wasClosed) {
      logEvent(state, 'collapse', w.id, 'RAF collapsed');
    }
  } else {
    w.rafClosed = false;
    w.rafSize = 0;
    w.rafReactions = [];
    w.rafSpecies = [...FOOD_SET];
    for (let s = 2; s < NUM_SPECIES; s++) w.speciesConc[s] *= 0.6;
  }

  // 4. Spontaneous seeding of initial replicators when RAF stays closed.
  if (w.rafClosed && f.compartments.length === 0 && w.tier >= 1 && w.reservoir < 0.82) {
    const seedP = clamp(0.18 + w.rafSize * 0.04, 0, 0.72);
    if (rand(state.seed, w.id, state.tick, 419) < seedP) {
      const lin = state.nextLineageId++;
      // Initial seeding uses compartment size 3 (aligned to coarse scale 0..180).
      for (let k = 0; k < 5; k++) {
        const cell = Math.floor(rand(state.seed, w.id, state.tick, k + 431) * BL);
        f.compartments.push({
          id: state.nextCompId++,
          lineageId: lin,
          cell,
          N: 3,
          L: 3,
          mu: p.mutRate,
          coop: k < 3 ? 1 : 0,
          share: 0.15,
          memBits: 0,
          weights: [0, 0, 0, 0],
          energy: 0.65,
          dispersal: 0.08,
          birthTick: state.tick,
          novelTag: 'r0-' + k,
        });
      }
      w.owner = w.owner ?? w.id;
      w.foundedAt = w.foundedAt < 0 ? state.tick : w.foundedAt;
      w.tier = Math.max(w.tier, 2);
      state.unlocked.replication = true;
      logEvent(state, 'transition', w.id, 'Replicators crossed threshold');
    }
  }

  // 5. Evolve compartments: Eigen error threshold, Nowak cooperation, predictive control.
  const bOverC = p.coopBenefit;
  const kDeg = p.graphDegree;
  const repeatW = clamp(0.28 + p.noiseRho * 0.52, 0.12, 0.92);
  const groupCount = Math.max(1, f.compartments.length);
  const avgSize = f.compartments.length
    ? f.compartments.reduce((s, c) => s + c.N, 0) / f.compartments.length
    : 8;
  const bcNeed = Math.min(kDeg, 1 / repeatW, 1 + avgSize / Math.max(2, groupCount));
  w.bcThreshold = bcNeed;
  const coopFavored = bOverC > bcNeed;
  const targetWet = envNext > 0 ? 1 : 0;

  // Mutual information / cue reliability proxy for UI display.
  const infoGain = f.scrambledCues ? 0 : clamp(p.noiseRho * p.noiseAmp * 0.36, 0, 0.45);
  state.activity.infoGain = infoGain;
  state.activity.bcRatio = bOverC;
  state.activity.bcNeed = bcNeed;

  const survivors = [];
  const nextBorn = [];
  let sumErrRatio = 0;

  for (const c of f.compartments) {
    const localFood = f.grid.food[c.cell] || 0.05;
    const localTox = f.grid.tox[c.cell] || 0;
    const sigma = 1.45 + 0.55 * localFood + (c.coop ? 0.55 : 0); // selective advantage
    const effMu = c.mu * (c.coop && coopFavored ? 0.62 : 1.0);
    const errLimit = Math.log(Math.max(1.1, sigma));
    const errRatio = (c.L * effMu) / errLimit;
    sumErrRatio += errRatio;

    // Predictive agent allocates energy ahead of next-tick rain/fluctuation.
    let predBonus = 0;
    if (c.memBits > 0) {
      const feat = [1, cue, f.prevEnv, c.energy];
      const predProb = sigmoid(dot(c.weights, feat));
      const hit = (predProb >= 0.5 ? 1 : 0) === targetWet;
      // Gain comes strictly from prediction accuracy; no direct flag check on scrambledCues!
      predBonus = (hit ? 1.55 : -0.75) * Math.max(0.05, p.noiseAmp * 0.34);
      // Online log-loss gradient update.
      for (let j = 0; j < 4; j++) c.weights[j] = clamp(c.weights[j] + 0.22 * (targetWet - predProb) * feat[j], -4, 4);
    }

    // Pay metabolic upkeep, memory upkeep, and cooperation cost vs. collective benefit.
    const coopDelta = c.coop ? (coopFavored ? 0.08 * (bOverC - bcNeed) * 0.4 : -0.15) : coopFavored ? -0.05 : 0.09;
    const memCost = c.memBits * p.memUpkeep;
    const harvest = localFood * 0.26 * (1 - localTox * 0.55) * (0.75 + 0.25 * w.freeEnergy);
    const seasonalSwing = envNext < 0 ? -0.22 * p.noiseAmp : 0; // symmetric dry-trough cost for all compartments
    c.energy = clamp(c.energy + (harvest + predBonus + coopDelta + seasonalSwing - memCost - 0.1) * dtFrac, 0, 1.4);

    // Eigen error catastrophe: L*mu > ln(sigma) strips information length & drains energy.
    if (errRatio > 1.0) {
      c.L = Math.max(1, c.L - 1.2);
      c.memBits = Math.max(0, c.memBits - 1);
      c.energy -= 0.18;
      if (!w.errTriggered) {
        w.errTriggered = true;
        logEvent(state, 'error_catastrophe', w.id, `Error catastrophe (Lμ/lnσ=${errRatio.toFixed(2)})`);
      }
    } else if (errRatio < 0.72) {
      w.errTriggered = false;
    }

    // Growth / death (compartment size 0..4 so max 48x4=192 aligns with coarse well scale 0..180).
    if (c.energy > 0.34 && errRatio <= 1.15) {
      c.N = clamp(Math.round(c.N + (c.energy - 0.35) * 2.4), 0, 4);
    } else {
      c.N = Math.max(0, c.N - 1);
    }

    if (c.N >= 1 && c.energy > 0.08) {
      survivors.push(c);
      // Reproduce / bud into adjacent cell (respecting the valley pass barrier!).
      // Under carrying capacity, fitter offspring can displace the lowest-energy incumbent.
      if (c.energy > 0.64 && rand(state.seed, c.id, state.tick, 601) < 0.48) {
        const nbs = ADJ8[c.cell].filter(
          (j) => f.grid.barrierOpen || f.grid.west[j] === f.grid.west[c.cell],
        );
        const dest = nbs.length ? nbs[Math.floor(rand(state.seed, c.id, state.tick, 613) * nbs.length)] : c.cell;
        const mutDraw = rand(state.seed, c.id, state.tick, 617);
        const flipCoop = rand(state.seed, c.id, state.tick, 619) < p.mutRate * 1.4;
        const memDelta = mutDraw < 0.28 ? 1 : mutDraw > 0.88 ? -1 : 0;
        const lDelta = rand(state.seed, c.id, state.tick, 631) < 0.3 ? 1 : 0;
        c.energy -= 0.26;
        nextBorn.push({
          id: state.nextCompId++,
          lineageId: c.lineageId,
          cell: dest,
          N: Math.max(1, Math.min(3, Math.ceil(c.N * 0.5))),
          L: clamp(c.L + lDelta, 2, 12),
          mu: clamp(p.mutRate * (0.85 + 0.3 * rand(state.seed, c.id, state.tick, 641)), 0.008, 0.25),
          coop: flipCoop ? (c.coop ? 0 : 1) : c.coop,
          share: clamp(c.share + (c.coop ? 0.05 : -0.05), 0, 1),
          memBits: clamp(c.memBits + memDelta, 0, 4),
          weights: c.weights.slice(),
          energy: 0.56,
          dispersal: clamp(c.dispersal + (c.memBits >= 2 ? 0.06 : 0), 0.05, 1),
          birthTick: state.tick,
          novelTag: `${c.lineageId}:${c.memBits}:${c.coop}:${Math.round(c.L)}`,
        });
      }
    }
  }
  // Competitive exclusion at carrying capacity: keep the 48 highest-energy compartments.
  // When the valley pass is severed, each isolated half holds at most 24 compartments (true local cap).
  const pool = survivors.concat(nextBorn);
  const byFitness = (a, b) => b.energy - a.energy || b.N - a.N || a.id - b.id;
  if (!f.grid.barrierOpen) {
    const west = pool.filter((c) => f.grid.west[c.cell]).sort(byFitness).slice(0, 24);
    const east = pool.filter((c) => !f.grid.west[c.cell]).sort(byFitness).slice(0, 24);
    f.compartments = west.concat(east);
  } else {
    pool.sort(byFitness);
    if (pool.length > 48) pool.length = 48;
    f.compartments = pool;
  }
  w.errRatio = f.compartments.length ? sumErrRatio / f.compartments.length : 0;

  // Reservoir feedback (excess biomass waste builds up; detoxified slowly or by cooperators).
  const popNow = f.compartments.reduce((s, c) => s + c.N, 0);
  const coopRate = popNow ? f.compartments.reduce((s, c) => s + (c.coop ? c.N : 0), 0) / popNow : 0;
  w.reservoir = clamp(w.reservoir * 0.9 + (popNow / 240) * (1 - coopRate * 0.48), 0, 1);

  // 6. Cultural cumulative knowledge (Henrich Collective Brain + Tasmanian threshold).
  const { Neff } = effectivePop(f);
  w.Neff = Neff;
  const Nc = Math.round(105 + p.socNoise * 185); // default socNoise=0.28 -> Nc=157; splitting basin triggers decay!
  state.activity.Nc = Nc;
  if (Neff > 0 && w.tier >= 3) {
    const innov = Math.log(1 + Neff / 38) * 0.24 * (0.6 + coopRate * 0.6);
    const loss = p.socNoise * 0.72 + (Neff < Nc ? 0.55 * (1 - Neff / Nc) : 0);
    w.knowledge = clamp(w.knowledge + (innov - loss) * dtFrac, 0, 10);
  } else {
    w.knowledge = clamp(w.knowledge - 0.25, 0, 10);
  }

  // 7. Compute viability & semantic-information estimate (Kolchinsky-Wolpert).
  const memFrac = popNow ? f.compartments.reduce((s, c) => s + (c.memBits > 0 ? c.N : 0), 0) / popNow : 0;
  const predictedGain = f.scrambledCues ? -memFrac * p.memUpkeep * 2 : memFrac * (infoGain - p.memUpkeep * 0.55);
  w.semInfo = Number(predictedGain.toFixed(4));
  w.viability = clamp(popNow / 140, 0, 1);
  w.energyMargin = clamp(
    (f.compartments.reduce((s, c) => s + c.energy * c.N, 0) / Math.max(1, popNow)) - 0.3,
    -0.5,
    1,
  );

  // Derive focal well tier dynamically from actual live state (never hardcoded dates!).
  const prevTier = w.tier;
  if (!w.rafClosed && popNow === 0) w.tier = 0;
  else if (popNow === 0) w.tier = 1;
  else if (coopRate >= 0.45 && bOverC > bcNeed && popNow >= 18) {
    if (w.knowledge >= 1.6 && Neff >= Nc && memFrac >= 0.35) {
      w.tier = w.launches > 0 || w.knowledge >= 3.2 ? 6 : 5;
    } else if (memFrac >= 0.25 && infoGain > p.memUpkeep * 0.4) {
      w.tier = 4;
    } else {
      w.tier = 3;
    }
  } else {
    w.tier = 2;
  }

  if (w.tier > prevTier) {
    if (w.tier === 3 && !state.unlocked.cooperation) {
      state.unlocked.cooperation = true;
      logEvent(state, 'transition', w.id, `Cooperation stabilized (b/c=${bOverC.toFixed(1)})`);
    }
    if (w.tier === 4 && !state.unlocked.prediction) {
      state.unlocked.prediction = true;
      logEvent(state, 'transition', w.id, 'Predictive control active');
    }
    if (w.tier === 5 && !state.unlocked.culture) {
      state.unlocked.culture = true;
      logEvent(state, 'transition', w.id, `Cumulative culture (Neff=${Neff})`);
    }
    if (w.tier === 6 && !state.unlocked.offworld) {
      state.unlocked.offworld = true;
      logEvent(state, 'transition', w.id, 'Off-world launch threshold reached');
    }
  } else if (prevTier >= 5 && w.tier < 5) {
    logEvent(state, 'collapse', w.id, `Cultural regression (Neff=${Neff}<${Nc})`);
  }

  restrictFocalToWell(state);
}

// Compute a single coarse step for a background well (used by Equation-Free CPI).
function stepWellCoarse(state, w, mult = 1) {
  const p = state.params;
  const c = state.cosmos;

  // Star formation & metallicity enrichment (GHZ: outer Z floor vs inner SN sterilization).
  const starRate = c.sfr * 8.5 * (0.45 + w.zWeight);
  w.Z = clamp(w.Z + starRate * w.zWeight * p.zYield * 0.015 * mult * (state.dtYears / 2e8), 0, 1);

  // Free energy gradient: hot plasma fades, replaced by stellar photon/redox flux.
  const stellarFlux = c.Tcmb < 3000 ? clamp(0.18 + w.baseFlux * Math.min(1, w.Z * 5.2 + starRate * 0.65), 0, 1.2) : 0;
  w.freeEnergy = stellarFlux * p.foodFlux;

  // Local planet temperature relaxes from CMB toward habitable liquid window once Z >= 0.08.
  w.temp = c.Tcmb > 350 ? c.Tcmb : 210 + w.baseFlux * 105 - w.rKpc * 1.4;
  w.hasRocky = w.Z >= 0.09 && c.Tcmb < 3000;
  w.hasSolvent = w.hasRocky && w.temp >= 255 && w.temp <= 338;

  // Supernova sterilization hazard (inner GHZ annulus takes the brunt).
  const snProb = clamp(w.snBase * p.snHazard * c.sfr * 0.42 * mult * (state.dtYears / 2e8), 0, 0.65);
  if (w.hasRocky && rand(state.seed, w.id, state.tick, 709) < snProb) {
    state.activity.supernovaeTotal++;
    w.sterilizedAt = state.tick;
    w.pop = 0;
    w.rafClosed = false;
    w.knowledge = 0;
    w.coopFrac = 0;
    w.avgMem = 0;
    w.tier = 0;
    w.reservoir = 0;
    if (w.owner !== null) {
      w.extinctAt = state.tick;
      state.activity.extinctions++;
      w.owner = null;
      logEvent(state, 'sterilized', w.id, `SN sterilized ${w.rKpc.toFixed(1)} kpc`);
    }
    if (w.id === state.focal.wellId) {
      state.focal.compartments = [];
    }
    return;
  }

  // Skip focal well micro-evolution here (handled in stepFocalMicro).
  if (w.id === state.focal.wellId) return;

  // Background well RAF + Eigen + Nowak + prediction + Henrich coarse dynamics.
  if (w.hasSolvent && w.freeEnergy > 0.16 && w.reservoir < 0.85) {
    const mask = catalysisMask(state.seed, w.id, w.Z, w.freeEnergy);
    const raf = solveRAF(mask);
    w.rafClosed = raf.closed;
    w.rafSize = raf.reactions.length;
    w.rafReactions = raf.reactions;
    w.rafSpecies = raf.species;
    if (w.rafClosed && w.tier === 0) w.tier = 1;
  } else {
    w.rafClosed = false;
    w.rafSize = 0;
  }

  if (w.tier >= 1 && w.rafClosed && w.pop === 0) {
    if (rand(state.seed, w.id, state.tick, 733) < 0.08 * mult) {
      w.tier = 2;
      w.pop = 24;
      w.avgL = 3.2;
      w.coopFrac = 0.48;
      w.owner = w.owner ?? w.id;
      w.foundedAt = state.tick;
    }
  } else if (w.tier >= 2) {
    const bcNeed = Math.min(p.graphDegree, 1 / clamp(0.28 + p.noiseRho * 0.52, 0.12, 0.92), 2.3);
    w.bcThreshold = bcNeed;
    const coopOk = p.coopBenefit > bcNeed;
    const errRatio = (w.avgL * p.mutRate * (coopOk ? 0.65 : 1)) / Math.log(1.65);
    w.errRatio = errRatio;
    const deltaPop = (coopOk ? 18 : -10) + (errRatio > 1 ? -14 : 6) + (w.freeEnergy - 0.5) * 16 - w.reservoir * 12;
    w.pop = clamp(Math.round(w.pop + deltaPop * 0.35 * mult), 0, 180);
    w.coopFrac = clamp(w.coopFrac + (coopOk ? 0.08 : -0.1) * mult, 0, 1);
    w.reservoir = clamp(w.reservoir * 0.88 + w.pop / 290 * (1 - w.coopFrac * 0.45), 0, 1);
    w.Neff = w.pop;
    if (w.pop === 0) {
      w.tier = w.rafClosed ? 1 : 0;
      if (w.owner !== null) {
        w.extinctAt = state.tick;
        state.activity.extinctions++;
        w.owner = null;
      }
      return;
    }
    const infoGain = clamp(p.noiseRho * p.noiseAmp * 0.36, 0, 0.45);
    if (coopOk && w.pop >= 28) {
      w.avgMem = clamp(w.avgMem + (infoGain > p.memUpkeep * 0.45 ? 0.4 : -0.3) * mult, 0, 3);
      w.avgL = clamp(w.avgL + (errRatio < 0.85 ? 0.4 : -0.6) * mult, 2, 10);
      const Nc = Math.round(105 + p.socNoise * 185);
      const dK = Math.log(1 + w.Neff / 38) * 0.24 - p.socNoise * 0.72 - (w.Neff < Nc ? 0.55 * (1 - w.Neff / Nc) : 0);
      w.knowledge = clamp(w.knowledge + dK * mult, 0, 10);
      w.tier = w.knowledge >= 3.2 && w.avgMem >= 1 ? 6 : w.knowledge >= 1.6 && w.Neff >= Nc ? 5 : w.avgMem >= 0.8 ? 4 : 3;
      w.semInfo = Number((w.avgMem > 0 ? infoGain - p.memUpkeep * 0.4 : 0).toFixed(4));
      w.energyMargin = clamp(w.freeEnergy * 0.7 - w.reservoir * 0.4 + 0.15, -0.5, 1);
    } else {
      w.tier = 2;
      w.knowledge = clamp(w.knowledge - 0.25 * mult, 0, 10);
    }
  }
}

// Interstellar light-cone queue + Landis percolation + Hanson loud/quiet policy.
function stepInterstellar(state) {
  const p = state.params;
  const landed = [];
  const stillFlying = [];
  for (const f of state.inFlight) {
    if (state.tick >= f.arriveT) landed.push(f);
    else stillFlying.push(f);
  }
  state.inFlight = stillFlying;

  for (const f of landed) {
    const dest = state.wells[f.to];
    if (!dest) continue;
    const edge = state.edges.find(
      (e) => (e.from === f.from && e.to === f.to) || (e.from === f.to && e.to === f.from),
    );
    const loss = edge ? edge.lossProb : 0.22;
    if (rand(state.seed, f.from, f.to, f.arriveT) < loss || !dest.hasRocky) {
      state.activity.failures++;
      if (f.receipt) f.result = 'Landing failed';
      logEvent(state, 'launch_failed', dest.id, `Payload lost → W${dest.id}`);
      continue;
    }
    dest.owner = f.owner;
    dest.policy = f.policy;
    dest.tier = Math.max(dest.tier, Math.min(6, f.tier));
    dest.pop = Math.max(dest.pop, 36);
    dest.coopFrac = Math.max(dest.coopFrac, 0.72);
    dest.knowledge = Math.max(dest.knowledge, f.knowledge * 0.85);
    dest.avgMem = Math.max(dest.avgMem, 1.5);
    dest.foundedAt = dest.foundedAt < 0 ? state.tick : dest.foundedAt;
    if (dest.id === state.focal.wellId && state.focal.compartments.length === 0) {
      liftWellToFocal(state, dest.id);
    }
    logEvent(state, 'founded', dest.id, `W${f.from} seeded W${dest.id}`);
  }

  // Autonomous propagation governed by continuation probability P (Landis percolation).
  const P = p.loudMode ? clamp(p.launchPolicy + 0.26, 0, 0.96) : p.launchPolicy;
  const speedBoost = p.loudMode ? 0.55 : 1.0;
  for (const w of state.wells) {
    if (w.tier < 6 || w.freeEnergy < 0.25) continue;
    const launchChance = P * 0.14;
    if (rand(state.seed, w.id, state.tick, 859) >= launchChance) continue;
    const adjEdges = state.edges.filter((e) => e.open && (e.from === w.id || e.to === w.id));
    if (!adjEdges.length) continue;
    const candidates = adjEdges
      .map((e) => ({ e, to: e.from === w.id ? e.to : e.from }))
      .filter((c) => state.wells[c.to].hasRocky && state.wells[c.to].owner === null && !state.inFlight.some((f) => f.to === c.to));
    if (!candidates.length) continue;
    const pick = candidates[Math.floor(rand(state.seed, w.id, state.tick, 863) * candidates.length)];
    const delay = Math.max(1, Math.round(pick.e.delayTicks * speedBoost));
    state.inFlight.push({
      id: `auto-${state.tick}-${w.id}-${pick.to}`,
      from: w.id,
      to: pick.to,
      departT: state.tick,
      arriveT: state.tick + delay,
      owner: w.owner ?? w.id,
      policy: p.loudMode ? 'loud' : 'quiet',
      tier: w.tier,
      knowledge: w.knowledge,
      manual: false,
    });
    w.launches++;
    state.activity.launches++;
    state.unlocked.offworld = true;
    logEvent(state, 'launch', w.id, `W${w.id} → W${pick.to}`);
  }
}

// Apply player interventions at the start of a tick (deterministic & replayable).
function applyCommand(state, cmd) {
  if (!cmd || !cmd.kind) return null;
  state.interventions.push({ tick: state.tick, kind: cmd.kind, target: cmd.target ?? null, params: cmd.params ?? null });
  if (state.interventions.length > 128) state.interventions.splice(0, state.interventions.length - 128);

  if (cmd.kind === 'perturb' && cmd.params) {
    for (const [k, v] of Object.entries(cmd.params)) {
      if (k in DEFAULT_PARAMS) {
        state.params[k] = typeof DEFAULT_PARAMS[k] === 'boolean' ? Boolean(v) : Number(v);
      }
    }
    return { applied: 'perturb', params: cmd.params };
  }
  if (cmd.kind === 'barrier') {
    state.focal.grid.barrierOpen = cmd.params?.open ?? !state.focal.grid.barrierOpen;
    logEvent(state, 'intervention', state.focal.wellId, state.focal.grid.barrierOpen ? 'Corridor opened' : 'Pass severed');
    return { applied: 'barrier', open: state.focal.grid.barrierOpen };
  }
  if (cmd.kind === 'scramble') {
    state.focal.scrambledCues = cmd.params?.scrambled ?? !state.focal.scrambledCues;
    logEvent(state, 'intervention', state.focal.wellId, state.focal.scrambledCues ? 'Cues scrambled' : 'Cues restored');
    return { applied: 'scramble', scrambled: state.focal.scrambledCues };
  }
  if (cmd.kind === 'focus' && Number.isInteger(cmd.target) && state.wells[cmd.target]) {
    restrictFocalToWell(state);
    liftWellToFocal(state, cmd.target);
    return { applied: 'focus', wellId: cmd.target };
  }
  if (cmd.kind === 'edge' && Number.isInteger(cmd.params?.from) && Number.isInteger(cmd.params?.to)) {
    const e = state.edges.find(
      (x) => (x.from === cmd.params.from && x.to === cmd.params.to) || (x.from === cmd.params.to && x.to === cmd.params.from),
    );
    if (e) {
      e.open = cmd.params.open ?? !e.open;
      return { applied: 'edge', from: e.from, to: e.to, open: e.open };
    }
  }
  if (cmd.kind === 'relay' && Number.isInteger(cmd.params?.from) && Number.isInteger(cmd.params?.to)) {
    const src = state.wells[cmd.params.from];
    const dest = state.wells[cmd.params.to];
    if (!src || !dest || src.id === dest.id || src.tier < 3) return { error: 'Origin not ready to launch' };
    const dist = Math.hypot(src.x - dest.x, src.y - dest.y);
    const delay = Math.max(1, Math.round(dist * 1.3));
    const id = cmd.id || `rel-${state.tick}-${src.id}-${dest.id}`;
    state.inFlight.push({
      id,
      from: src.id,
      to: dest.id,
      departT: state.tick,
      arriveT: state.tick + delay,
      owner: src.owner ?? src.id,
      policy: state.params.loudMode ? 'loud' : 'quiet',
      tier: Math.max(4, src.tier),
      knowledge: src.knowledge,
      manual: true,
    });
    src.launches++;
    state.activity.launches++;
    state.unlocked.offworld = true;
    logEvent(state, 'launch', src.id, `Relay W${src.id} → W${dest.id}`);
    return { applied: 'relay', id, from: src.id, to: dest.id, arriveT: state.tick + delay };
  }
  if (cmd.kind === 'unlock') {
    for (const k of Object.keys(state.unlocked)) state.unlocked[k] = true;
    return { applied: 'unlock' };
  }
  return null;
}

// Recompute aggregate orthogonal observables (avoiding Chaisson's single-metric trap).
function refreshSummary(state) {
  let maxTier = 0;
  let maxRaf = 0;
  let occupied = 0;
  let active = 0;
  let eMargin = 0;
  let coopSum = 0;
  let semSum = 0;
  let knowMax = 0;
  let stars = 0;
  let zSum = 0;
  let errSum = 0;
  let errCnt = 0;

  for (const w of state.wells) {
    if (w.Z > 0.01) stars++;
    zSum += w.Z;
    if (w.tier > maxTier) maxTier = w.tier;
    if (w.rafSize > maxRaf) maxRaf = w.rafSize;
    if (w.owner !== null) occupied++;
    if (w.tier >= 2) {
      active++;
      eMargin += w.energyMargin;
      coopSum += w.coopFrac;
      semSum += w.semInfo;
      errSum += w.errRatio;
      errCnt++;
    }
    if (w.knowledge > knowMax) knowMax = w.knowledge;
  }

  if (stars > 0 && state.cosmos.Tcmb < 3000) state.unlocked.stars = true;
  if (maxRaf >= 2) state.unlocked.chemistry = true;
  if (maxTier >= 2) state.unlocked.replication = true;
  if (maxTier >= 3) state.unlocked.cooperation = true;
  if (maxTier >= 4) state.unlocked.prediction = true;
  if (maxTier >= 5) state.unlocked.culture = true;
  if (maxTier >= 6 || state.activity.launches > 0) state.unlocked.offworld = true;
  state.cosmos.Zmean = zSum / WELL_COUNT;

  const fw = state.wells[state.focal.wellId];
  const novelPersistent = state.focal.compartments.filter((c) => state.tick - c.birthTick >= 4).length;
  const p = state.params;
  const P = p.loudMode ? clamp(p.launchPolicy + 0.26, 0, 0.96) : p.launchPolicy;
  const Pc = 0.48; // approximate percolation threshold on sparse degree-3..4 graph

  state.activity = {
    ...state.activity,
    maxTier,
    maxRafSize: maxRaf,
    occupiedWells: occupied,
    activeWells: active,
    energyMargin: active ? Number((eMargin / active).toFixed(3)) : 0,
    coopFrac: active ? Number((coopSum / active).toFixed(3)) : 0,
    semInfo: active ? Number((semSum / active).toFixed(4)) : 0,
    knowledge: Number(knowMax.toFixed(2)),
    novelPersistent,
    percolationRatio: Number((P / Pc).toFixed(2)),
    meanErrRatio: errCnt ? Number((errSum / errCnt).toFixed(2)) : 0,
    Neff: fw ? fw.Neff : 0,
    supernovaeTotal: state.activity.supernovaeTotal,
  };

  if (state.cosmos.Tcmb > 3000) state.regime = 'expansion';
  else if (maxTier === 0 && state.cosmos.Zmean < 0.08) state.regime = 'enrichment';
  else if (maxTier === 0) state.regime = 'prebiotic';
  else if (maxTier === 1) state.regime = 'raf_closure';
  else if (maxTier === 2) state.regime = 'replication';
  else if (maxTier === 3) state.regime = 'cooperation';
  else if (maxTier === 4) state.regime = 'prediction';
  else if (maxTier === 5) state.regime = 'culture';
  else state.regime = 'interstellar';
}

// Compact frame snapshot for history / Ladder plots / CSV export.
function summarize(state) {
  const a = state.activity;
  return {
    tick: state.tick,
    tYears: Number(state.tYears.toExponential(4)),
    regime: state.regime,
    Tcmb: Number(state.cosmos.Tcmb.toPrecision(4)),
    Zmean: Number(state.cosmos.Zmean.toFixed(3)),
    maxTier: a.maxTier,
    maxRafSize: a.maxRafSize,
    activeWells: a.activeWells,
    occupiedWells: a.occupiedWells,
    energyMargin: a.energyMargin,
    coopFrac: a.coopFrac,
    semInfo: a.semInfo,
    knowledge: a.knowledge,
    novelPersistent: a.novelPersistent,
    Neff: a.Neff,
    driftErr: Number((state.focal.driftErr || 0).toFixed(4)),
  };
}

function csvHeader() {
  return 'schema,seed,branch,tick,t_years,regime,T_cmb_K,Z_mean,max_tier,raf_size,active_wells,occupied_wells,energy_margin,coop_frac,sem_info,knowledge,novel_persistent,N_eff,drift_err';
}

function csvRow(state, frame = summarize(state)) {
  return [
    state.schema,
    state.seed,
    state.branch,
    frame.tick,
    frame.tYears,
    frame.regime,
    frame.Tcmb,
    frame.Zmean,
    frame.maxTier,
    frame.maxRafSize,
    frame.activeWells,
    frame.occupiedWells,
    frame.energyMargin,
    frame.coopFrac,
    frame.semInfo,
    frame.knowledge,
    frame.novelPersistent,
    frame.Neff,
    frame.driftErr,
  ].join(',');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SCHEMA,
    COSMIC_NOW,
    WELL_COUNT,
    BN,
    BL,
    FOOD_SET,
    REACTIONS,
    DEFAULT_PARAMS,
    clamp,
    lerp,
    rand,
    sampleCosmos,
    catalysisMask,
    solveRAF,
    effectivePop,
    createState,
    liftWellToFocal,
    restrictFocalToWell,
    stepFocalMicro,
    stepWellCoarse,
    stepInterstellar,
    nextDtYears,
    applyCommand,
    refreshSummary,
    summarize,
    csvHeader,
    csvRow,
  };
}
